import {
  Plugin,
  Editor,
  MarkdownView,
  MarkdownRenderChild,
  MarkdownSectionInformation,
  TFile,
} from 'obsidian';
import { SplitModal } from './SplitModal';
import { CanvasView, FitMeasurement } from './CanvasView';
import {
  MermaidCanvasSettingTab,
  PluginSettings,
  DEFAULT_SETTINGS,
} from './settings';
import { CLASSES, ZOOM_SENSITIVITY_MIN, ZOOM_SENSITIVITY_MAX } from './constants';
import type { CanvasThemeId } from './themes';

interface MermaidBlockMatch {
  startOffset: number;
  endOffset: number;
  innerStartOffset: number;
  innerEndOffset: number;
  startLine: number;
  endLine: number;
  code: string;
}

interface EnhanceMeta {
  sourceCode?: string;
  lineStart?: number;
}

/**
 * Per-section lifecycle child registered via MarkdownPostProcessorContext.addChild().
 * Ensures zero-delay interception in Reading View (even when Mermaid renders <svg>
 * asynchronously after the post-processor returns) and automatic CanvasView cleanup
 * when Obsidian unloads or virtualizes out the section.
 */
class MermaidBlockChild extends MarkdownRenderChild {
  private observer: MutationObserver | null = null;
  private ownedViews: Set<CanvasView> = new Set();

  constructor(
    containerEl: HTMLElement,
    private plugin: MermaidCanvasPlugin,
    private sourcePath: string,
    private meta: EnhanceMeta,
  ) {
    super(containerEl);
  }

  onload(): void {
    if (this.containerEl.closest('.' + CLASSES.SPLIT_MODAL)) return;
    if (this.tryEnhanceAll()) return;

    this.observer = new MutationObserver(() => {
      if (this.tryEnhanceAll()) {
        this.observer?.disconnect();
        this.observer = null;
      }
    });
    this.observer.observe(this.containerEl, { childList: true, subtree: true });
  }

  onunload(): void {
    this.observer?.disconnect();
    this.observer = null;
    for (const cv of this.ownedViews) {
      this.plugin.disposeCanvasView(cv);
    }
    this.ownedViews.clear();
  }

  private tryEnhanceAll(): boolean {
    if (this.containerEl.closest('.' + CLASSES.SPLIT_MODAL)) return true;

    const candidates = this.plugin.collectMermaidContainers(this.containerEl);
    if (candidates.length === 0) return false;

    let allReady = true;
    const toMount: HTMLElement[] = [];

    for (const el of candidates) {
      const existing = this.plugin.getTrackedCanvasView(el);
      if (existing) {
        if (this.meta.sourceCode && !existing.getSourceCode()) {
          existing.setSourceCode(this.meta.sourceCode);
          existing.getWrapper()?.setAttribute('data-mermaid-src', this.meta.sourceCode);
          existing.getTargetContainer().setAttribute('data-mermaid-src', this.meta.sourceCode);
        }
        if (this.meta.lineStart !== undefined) {
          existing.getWrapper()?.setAttribute('data-mermaid-line', String(this.meta.lineStart));
          existing.getTargetContainer().setAttribute('data-mermaid-line', String(this.meta.lineStart));
        }
        this.ownedViews.add(existing);
        continue;
      }
      if (this.plugin.findMermaidSvg(el)) {
        toMount.push(el);
      } else {
        allReady = false;
      }
    }

    if (toMount.length > 0) {
      const created = this.plugin.enhancePendingBatch(
        toMount,
        this.sourcePath,
        toMount.length === 1 ? this.meta : undefined,
      );
      for (const cv of created) this.ownedViews.add(cv);
    }

    return allReady;
  }
}

export default class MermaidCanvasPlugin extends Plugin {
  settings!: PluginSettings;
  private canvasViews: Set<CanvasView> = new Set();
  private containerToView: WeakMap<HTMLElement, CanvasView> = new WeakMap();
  private viewObservers: Map<HTMLElement, MutationObserver> = new Map();
  private cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private onDocClickBound!: (evt: MouseEvent) => void;

  private readonly MERMAID_SELECTORS = '.mermaid, .block-language-mermaid, .language-mermaid';
  private readonly LIVE_SELECTORS = '.mermaid, .block-language-mermaid, .cm-lang-mermaid';
  // Keep recently virtualized off-screen CanvasViews alive so scroll-back is instant
  // and preserves zoom/pan; prune only excess detached views beyond this cap.
  private static readonly MAX_DETACHED_CACHE = 24;

  // Fast-path skip list for MutationObserver: inline formatting elements & SVG child shapes
  // can never be or contain a mermaid block container.
  private static readonly SKIP_TAGS = new Set([
    'SPAN', 'A', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'BR', 'HR', 'IMG',
    'INPUT', 'BUTTON', 'LABEL', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'PATH', 'G', 'RECT', 'CIRCLE', 'ELLIPSE', 'LINE', 'POLYLINE', 'POLYGON',
    'TEXT', 'TSPAN', 'MARKER', 'DEFS', 'STYLE', 'FOREIGNOBJECT', 'TITLE',
    'DESC', 'CLIPPATH', 'LINEARGRADIENT', 'RADIALGRADIENT', 'STOP', 'USE',
  ]);

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new MermaidCanvasSettingTab(this.app, this));

    this.addCommand({
      id: 'insert-mermaid-canvas',
      name: 'Mermaid Canvas',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.insertAndEdit(editor, view, false);
      },
    });

    this.addCommand({
      id: 'import-mermaid-from-image',
      name: 'Import diagram from image',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.insertAndEdit(editor, view, true);
      },
    });

    this.registerMarkdownPostProcessor((element, context) => {
      if (element.closest('.' + CLASSES.SPLIT_MODAL)) return;
      if (!this.hasMermaidCandidate(element)) return;

      const meta = this.extractMetaFromContext(element, context.getSectionInfo(element));
      context.addChild(new MermaidBlockChild(element, this, context.sourcePath, meta));
    }, 100);

    this.app.workspace.onLayoutReady(() => {
      this.syncViewObservers(true);
    });

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.syncViewObservers(false);
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeView) this.scanView(activeView);
      }),
    );

    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.cleanupDetached();
        this.syncViewObservers(true);
      }),
    );

    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        this.syncViewObservers(false);
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeView) this.scanView(activeView);
      }),
    );

    // Intercept Obsidian's native edit-block button → open our SplitModal instead
    this.onDocClickBound = (evt: MouseEvent) => this.handleEditButtonClick(evt);
    this.registerDomEvent(document, 'click', this.onDocClickBound, true);
    this.registerEvent(
      this.app.workspace.on('window-open', (_workspaceWindow, win) => {
        this.registerDomEvent(win.document, 'click', this.onDocClickBound, true);
      }),
    );
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  getEffectiveSensitivity(): number {
    const t = (this.settings.zoomSensitivity - 1) / 9;
    return ZOOM_SENSITIVITY_MIN + t * (ZOOM_SENSITIVITY_MAX - ZOOM_SENSITIVITY_MIN);
  }

  /** Update theme, persist to settings, and sync across all live canvases */
  async setTheme(theme: CanvasThemeId): Promise<void> {
    this.settings.theme = theme;
    await this.saveSettings();
    this.applySettingsToOpenViews();
  }

  /** Push updated settings to every live CanvasView without reloading notes */
  applySettingsToOpenViews(): void {
    const opts = this.getSharedCanvasOptions();
    for (const cv of this.canvasViews) {
      cv.updateOptions(opts);
    }
  }

  private getSharedCanvasOptions() {
    return {
      theme: this.settings.theme,
      zoomSensitivity: this.getEffectiveSensitivity(),
      doubleClickAction: this.settings.doubleClickAction,
      showDotGrid: this.settings.showDotGrid,
      pngBackground: this.settings.pngBackground,
      pngScale: this.settings.pngScale,
      onThemeChange: (theme: CanvasThemeId) => {
        void this.setTheme(theme);
      },
    };
  }

  private getAiVisionConfig() {
    return {
      provider: this.settings.aiProvider,
      endpoint: this.settings.aiEndpoint,
      model: this.settings.aiModel,
      apiKey: this.settings.aiApiKey,
    };
  }

  private openPluginSettings(): void {
    const settingApi = (this.app as unknown as {
      setting?: { open: () => void; openTabById: (id: string) => void };
    }).setting;
    settingApi?.open();
    settingApi?.openTabById(this.manifest.id);
  }

  // ─── /mermaid ──────────────────────────────────────────────────

  private insertAndEdit(editor: Editor, view: MarkdownView, triggerImagePicker = false): void {
    new SplitModal(this.app, {
      initialCode: '',
      sourcePath: view.file?.path ?? '',
      ...this.getSharedCanvasOptions(),
      getAiConfig: () => this.getAiVisionConfig(),
      openSettings: () => this.openPluginSettings(),
      triggerImagePickerOnOpen: triggerImagePicker,
      onSave: (code: string) => {
        if (!code.trim()) return;
        editor.replaceRange('\n```mermaid\n' + code + '\n```\n', editor.getCursor());
      },
    }).open();
  }

  // ─── Multi-view MutationObserver management ────────────────────

  private syncViewObservers(scanAll: boolean): void {
    const activeEls = new Set<HTMLElement>();

    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const view = leaf.view;
      const contentEl = view.contentEl;
      if (!contentEl) return;

      activeEls.add(contentEl);
      if (!this.viewObservers.has(contentEl)) {
        this.attachViewObserver(view, contentEl);
        this.scanView(view);
      } else if (scanAll) {
        this.scanView(view);
      }
    });

    for (const [el, observer] of this.viewObservers) {
      if (!activeEls.has(el) || !el.isConnected) {
        observer.disconnect();
        this.viewObservers.delete(el);
      }
    }
  }

  private attachViewObserver(view: MarkdownView, contentEl: HTMLElement): void {
    const observer = new MutationObserver((mutations) => {
      const pending = new Set<HTMLElement>();
      let hasRemovals = false;

      for (let i = 0; i < mutations.length; i++) {
        const mutation = mutations[i];
        if (mutation.removedNodes.length > 0) hasRemovals = true;
        if (mutation.addedNodes.length === 0) continue;

        const target = mutation.target;
        if (target.nodeType !== Node.ELEMENT_NODE) continue;
        const targetEl = target as Element;

        if (
          targetEl.closest('.' + CLASSES.CANVAS_WRAPPER) ||
          targetEl.closest('.' + CLASSES.SPLIT_MODAL)
        ) {
          continue;
        }

        const targetContainer = targetEl.closest<HTMLElement>(this.MERMAID_SELECTORS);
        if (targetContainer) {
          pending.add(targetContainer);
          continue;
        }

        const added = mutation.addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const el = node as Element;

          const tag = el.tagName.toUpperCase();
          if (tag === 'SVG') {
            const mc = el.closest<HTMLElement>(this.MERMAID_SELECTORS);
            if (mc) pending.add(mc);
            continue;
          }

          if (MermaidCanvasPlugin.SKIP_TAGS.has(tag)) continue;
          if (el.classList.contains('cm-line')) continue;
          if (el.classList.contains(CLASSES.CANVAS_WRAPPER)) continue;

          if (el.matches(this.MERMAID_SELECTORS)) {
            pending.add(el as HTMLElement);
          } else if (el.childElementCount > 0) {
            const nested = el.querySelectorAll<HTMLElement>(this.MERMAID_SELECTORS);
            for (let k = 0; k < nested.length; k++) {
              pending.add(nested[k]);
            }
          }
        }
      }

      if (pending.size > 0) {
        this.enhancePendingBatch(pending, view.file?.path ?? '');
      }

      if (hasRemovals) {
        this.scheduleDetachedCleanup();
      }
    });

    observer.observe(contentEl, { childList: true, subtree: true });
    this.viewObservers.set(contentEl, observer);
  }

  private scanView(view: MarkdownView): void {
    const contentEl = view.contentEl;
    if (!contentEl) return;
    const containers = contentEl.querySelectorAll<HTMLElement>(this.MERMAID_SELECTORS);
    if (containers.length === 0) return;
    this.enhancePendingBatch(containers, view.file?.path ?? '');
  }

  // ─── Container & SVG helpers ───────────────────────────────────

  private hasMermaidCandidate(root: HTMLElement): boolean {
    return root.matches(this.MERMAID_SELECTORS) || root.querySelector(this.MERMAID_SELECTORS) !== null;
  }

  collectMermaidContainers(root: HTMLElement): HTMLElement[] {
    const result: HTMLElement[] = [];
    if (root.matches(this.MERMAID_SELECTORS)) {
      result.push(root);
    }
    const nested = root.querySelectorAll<HTMLElement>(this.MERMAID_SELECTORS);
    for (let i = 0; i < nested.length; i++) {
      result.push(nested[i]);
    }
    return result;
  }

  getTrackedCanvasView(container: HTMLElement): CanvasView | undefined {
    const direct = this.containerToView.get(container);
    if (direct) return direct;
    const inner = container.querySelector<HTMLElement>('.mermaid, .block-language-mermaid');
    if (inner) return this.containerToView.get(inner);
    return undefined;
  }

  findMermaidSvg(container: HTMLElement): SVGSVGElement | null {
    const svgs = container.querySelectorAll<SVGSVGElement>('svg');
    for (let i = 0; i < svgs.length; i++) {
      const svg = svgs[i];
      if (svg.classList.contains('svg-icon')) continue;
      if (svg.closest('button, .edit-block-button, .copy-code-button, .code-block-flair')) continue;
      if (svg.closest('.' + CLASSES.CANVAS_WRAPPER)) continue;
      if (this.hasValidSvgSize(svg)) return svg;
    }
    return null;
  }

  private hasValidSvgSize(svg: SVGSVGElement): boolean {
    const vb = svg.getAttribute('viewBox');
    if (vb) {
      const parts = vb.trim().split(/[\s,]+/);
      if (parts.length === 4) {
        const vbW = parseFloat(parts[2]);
        const vbH = parseFloat(parts[3]);
        if (vbW >= 10 || vbH >= 10) return true;
      }
    }
    const w = parseFloat(svg.getAttribute('width') || '0');
    const h = parseFloat(svg.getAttribute('height') || '0');
    if (w >= 10 || h >= 10) return true;
    return svg.childElementCount > 0;
  }

  // ─── Batched Enhance (Zero Layout Thrashing & Zero Mount-Time Doc Scans) ───

  enhancePendingBatch(
    candidates: Iterable<HTMLElement>,
    sourcePath: string,
    meta?: EnhanceMeta,
  ): CanvasView[] {
    const seenTargets = new Set<HTMLElement>();
    const mounted: CanvasView[] = [];
    const sharedOpts = this.getSharedCanvasOptions();

    // Phase 1 (Pure DOM writes): wrap all ready mermaid containers in this batch
    for (const container of candidates) {
      if (!container.isConnected) continue;
      if (container.closest('.' + CLASSES.SPLIT_MODAL)) continue;
      if (container.closest('.' + CLASSES.CANVAS_WRAPPER)) continue;

      const svg = this.findMermaidSvg(container);
      if (!svg) continue;

      const target = svg.closest<HTMLElement>('.mermaid, .block-language-mermaid') ?? container;
      if (seenTargets.has(target)) continue;
      seenTargets.add(target);

      if (!target.isConnected) continue;
      if (this.containerToView.has(target)) continue;
      if (target.closest('.' + CLASSES.CANVAS_WRAPPER)) continue;
      if (target.querySelector('.' + CLASSES.CANVAS_WRAPPER)) continue;
      if (target.closest('.' + CLASSES.SPLIT_MODAL)) continue;

      try {
        const readOnly = !!target.closest('.markdown-preview-view');
        const lineFromDom = target.closest('[data-line]')?.getAttribute('data-line');
        const lineStart = meta?.lineStart ?? (lineFromDom != null ? parseInt(lineFromDom, 10) : undefined);

        let cvRef: CanvasView | null = null;
        const cv = new CanvasView(target, {
          app: this.app,
          ...sharedOpts,
          readOnly,
          onEdit: () => {
            const anchor = cvRef?.getWrapper() ?? target;
            void this.openEditForElement(anchor, sourcePath);
          },
          onInternalLink: (linkText, newLeaf) => {
            void this.app.workspace.openLinkText(linkText, sourcePath, newLeaf);
          },
          getSourceCode: () => this.resolveSourceCodeForElement(cvRef?.getWrapper() ?? target, sourcePath),
          getScroll: () => this.findViewForElement(cvRef?.getWrapper() ?? target)?.currentMode.getScroll(),
          restoreScroll: (scroll) => this.findViewForElement(cvRef?.getWrapper() ?? target)?.currentMode.applyScroll(scroll),
        });
        cvRef = cv;

        if (!cv.mount(svg, true)) continue;

        const wrapper = cv.getWrapper();
        const existingSrc = meta?.sourceCode || target.getAttribute('data-mermaid-src') || '';
        if (existingSrc) {
          cv.setSourceCode(existingSrc);
          wrapper.setAttribute('data-mermaid-src', existingSrc);
          target.setAttribute('data-mermaid-src', existingSrc);
        }
        const existingLine = lineStart !== undefined && !Number.isNaN(lineStart)
          ? lineStart
          : (() => {
              const saved = target.getAttribute('data-mermaid-line');
              const parsed = saved != null ? parseInt(saved, 10) : NaN;
              return Number.isNaN(parsed) ? undefined : parsed;
            })();
        if (existingLine !== undefined) {
          wrapper.setAttribute('data-mermaid-line', String(existingLine));
          target.setAttribute('data-mermaid-line', String(existingLine));
        }

        cv.setOnDelete(() => {
          this.deleteBlockForElement(wrapper, sourcePath);
        });

        this.containerToView.set(target, cv);
        this.canvasViews.add(cv);
        mounted.push(cv);
      } catch (err) {
        console.warn('Mermaid Canvas: enhance failed', err);
      }
    }

    if (mounted.length === 0) return mounted;

    // Phase 2 (Pure DOM reads): single layout pass for all newly mounted diagrams
    const measurements: (FitMeasurement | null)[] = mounted.map((cv) => cv.measureFit());

    // Phase 3 (Pure DOM writes): apply computed scale/height or defer until near viewport
    for (let i = 0; i < mounted.length; i++) {
      const m = measurements[i];
      if (m) {
        mounted[i].applyFit(m);
      } else {
        mounted[i].observeUntilVisible();
      }
    }

    return mounted;
  }

  // ─── Lazy Source Code / Block Resolution (Only on Copy / Edit / Delete) ───

  private extractMetaFromContext(
    element: HTMLElement,
    info: MarkdownSectionInformation | null,
  ): EnhanceMeta {
    if (!info) {
      const lineAttr = element.closest('[data-line]')?.getAttribute('data-line');
      const lineNum = lineAttr != null ? parseInt(lineAttr, 10) : NaN;
      return Number.isNaN(lineNum) ? {} : { lineStart: lineNum };
    }

    const lines = info.text.split('\n');
    const start = Math.max(0, info.lineStart);
    const end = Math.min(lines.length - 1, info.lineEnd);
    let inBlock = false;
    let fenceChar = '';
    let fenceLen = 0;
    const codeLines: string[] = [];

    for (let i = start; i <= end; i++) {
      const stripped = lines[i].replace(/\r$/, '').replace(/^(?:\s*>\s*)+/, '');
      if (!inBlock) {
        const m = stripped.match(/^\s*(`{3,}|~{3,})\s*mermaid\b/i);
        if (m) {
          inBlock = true;
          fenceChar = m[1][0];
          fenceLen = m[1].length;
        }
      } else {
        const closeRe = new RegExp(`^\\s*${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`);
        if (closeRe.test(stripped)) {
          return { sourceCode: codeLines.join('\n').trimEnd(), lineStart: info.lineStart };
        }
        codeLines.push(stripped);
      }
    }

    return { lineStart: info.lineStart };
  }

  private parseMermaidBlocks(text: string): MermaidBlockMatch[] {
    const blocks: MermaidBlockMatch[] = [];
    const lines = text.split('\n');
    let offset = 0;
    let inBlock = false;
    let fenceChar = '';
    let fenceLen = 0;
    let startOffset = 0;
    let innerStartOffset = 0;
    let startLine = 0;
    let codeLines: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const lineLen = rawLine.length + (i < lines.length - 1 ? 1 : 0);
      const stripped = rawLine.replace(/\r$/, '').replace(/^(?:\s*>\s*)+/, '');

      if (!inBlock) {
        const m = stripped.match(/^\s*(`{3,}|~{3,})\s*mermaid\b/i);
        if (m) {
          inBlock = true;
          fenceChar = m[1][0];
          fenceLen = m[1].length;
          startOffset = offset;
          innerStartOffset = offset + lineLen;
          startLine = i;
          codeLines = [];
        }
      } else {
        const closeRe = new RegExp(`^\\s*${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`);
        if (closeRe.test(stripped)) {
          blocks.push({
            startOffset,
            endOffset: offset + rawLine.length,
            innerStartOffset,
            innerEndOffset: offset,
            startLine,
            endLine: i,
            code: codeLines.join('\n').trimEnd(),
          });
          inBlock = false;
        } else {
          codeLines.push(stripped);
        }
      }
      offset += lineLen;
    }

    return blocks;
  }

  private findViewForElement(el: HTMLElement | null): MarkdownView | null {
    if (el) {
      let matched: MarkdownView | null = null;
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (!matched && leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(el)) {
          matched = leaf.view;
        }
      });
      if (matched) return matched;
    }
    return this.app.workspace.getActiveViewOfType(MarkdownView);
  }

  private resolveBlockMatch(
    el: HTMLElement,
    text: string,
    view: MarkdownView | null,
  ): MermaidBlockMatch | null {
    const blocks = this.parseMermaidBlocks(text);
    if (blocks.length === 0) return null;

    // 1. Exact line number (Reading Mode & post-processor sectionInfo — immune to virtualization)
    const lineAttr = this.readElementAttr(el, 'data-mermaid-line') ?? this.readElementAttr(el, 'data-line');
    if (lineAttr != null) {
      const lineNum = parseInt(lineAttr, 10);
      if (!Number.isNaN(lineNum)) {
        const byLine = blocks.find((b) => b.startLine >= lineNum - 1 && b.startLine <= lineNum + 3);
        if (byLine) return byLine;
      }
    }

    // 2. CodeMirror 6 exact document offset / line (Live Preview — immune to virtualization)
    if (view?.editor && el.closest('.cm-content')) {
      const cm = (view.editor as unknown as {
        cm?: {
          posAtDOM?: (node: Node) => number;
          state?: { doc?: { lineAt?: (pos: number) => { number: number } } };
        };
      }).cm;
      if (cm && typeof cm.posAtDOM === 'function') {
        try {
          const anchor =
            el.closest<HTMLElement>('.cm-embed-block, .cm-preview-code-block') ?? el;
          const pos = cm.posAtDOM(anchor);
          const byPos = blocks.find((b) => pos >= b.startOffset - 2 && pos <= b.endOffset + 2);
          if (byPos) return byPos;

          const lineObj = cm.state?.doc?.lineAt?.(pos);
          if (lineObj) {
            const line0 = lineObj.number - 1;
            const byCmLine = blocks.find((b) => line0 >= b.startLine - 2 && line0 <= b.endLine + 2);
            if (byCmLine) return byCmLine;
          }
        } catch {
          // Node is not inside CM6 DOM
        }
      }
    }

    // 3. Cached source code match when unique
    const cachedSrc = this.readElementAttr(el, 'data-mermaid-src') ?? '';
    if (cachedSrc) {
      const matches = blocks.filter((b) => b.code === cachedSrc);
      if (matches.length === 1) return matches[0];
    }

    // 3.5. Rendered SVG text fingerprint match (immune to virtualization & dual-mode DOM)
    if (blocks.length > 1) {
      const bySvg = this.matchBlockBySvgText(el, blocks);
      if (bySvg) return bySvg;
    }

    // 4. DOM index fallback scoped to the active mode pane (never mix Source & Reading subtrees)
    const root =
      el.closest<HTMLElement>('.markdown-preview-view, .markdown-source-view') ??
      view?.contentEl ??
      el.ownerDocument.body;
    const allRoots = [
      ...root.querySelectorAll<HTMLElement>(
        `.${CLASSES.CANVAS_WRAPPER}, ${this.LIVE_SELECTORS}`,
      ),
    ].filter(
      (node) =>
        !node.closest('.' + CLASSES.SPLIT_MODAL) &&
        !node.parentElement?.closest(`.${CLASSES.CANVAS_WRAPPER}, ${this.LIVE_SELECTORS}`),
    );
    const idx = allRoots.findIndex((r) => r === el || r.contains(el) || el.contains(r));
    if (idx >= 0 && idx < blocks.length) return blocks[idx];

    return blocks.length === 1 ? blocks[0] : null;
  }

  /**
   * Match a diagram element to its Markdown source block using visible labels
   * rendered inside its <svg>. Used when line/CM6 offsets are unavailable.
   */
  private matchBlockBySvgText(
    el: HTMLElement,
    blocks: MermaidBlockMatch[],
  ): MermaidBlockMatch | null {
    const scope = el.closest<HTMLElement>(`.${CLASSES.CANVAS_WRAPPER}`) ?? el;
    const svg =
      scope.querySelector<SVGSVGElement>(`.${CLASSES.CANVAS_CONTENT} svg:not(.svg-icon)`) ??
      this.findMermaidSvg(scope);
    if (!svg) return null;

    const snippets = new Set<string>();
    const labelNodes = svg.querySelectorAll(
      'text, tspan, .nodeLabel, .edgeLabel, .cluster-label, .messageText, .noteText, .titleText, .pieTitleText',
    );
    for (let i = 0; i < labelNodes.length; i++) {
      const raw = (labelNodes[i].textContent ?? '').replace(/\s+/g, ' ').trim();
      // Skip pure numbers (e.g. autonumber badges) and 1-char noise
      if (raw.length < 2 || /^\d+$/.test(raw)) continue;
      snippets.add(raw);
      if (snippets.size >= 40) break;
    }
    if (snippets.size === 0) return null;

    const normBlocks = blocks.map((b) => b.code.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' '));
    let bestIdx = -1;
    let bestScore = 0;
    let tied = false;

    for (let i = 0; i < normBlocks.length; i++) {
      let score = 0;
      for (const s of snippets) {
        if (normBlocks[i].includes(s)) score += Math.min(s.length, 24);
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        tied = false;
      } else if (score > 0 && score === bestScore) {
        tied = true;
      }
    }

    return bestIdx >= 0 && bestScore > 0 && !tied ? blocks[bestIdx] : null;
  }

  private readElementAttr(el: HTMLElement, attr: string): string | null {
    return (
      el.getAttribute(attr) ??
      el.closest(`[${attr}]`)?.getAttribute(attr) ??
      el.querySelector(`[${attr}]`)?.getAttribute(attr) ??
      null
    );
  }

  private async readTextForView(view: MarkdownView | null, sourcePath: string): Promise<string> {
    if (view && (!sourcePath || view.file?.path === sourcePath)) {
      const editorVal = view.editor?.getValue?.();
      if (editorVal) return editorVal;
      const viewData = typeof view.getViewData === 'function' ? view.getViewData() : '';
      if (viewData) return viewData;
    }
    const path = sourcePath || view?.file?.path || '';
    if (!path) return '';
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) {
        return await this.app.vault.cachedRead(file);
      }
    } catch {
      // File not readable
    }
    return '';
  }

  private async resolveSourceCodeForElement(el: HTMLElement, sourcePath: string): Promise<string> {
    const cached = this.readElementAttr(el, 'data-mermaid-src');
    if (cached) return cached;

    const view = this.findViewForElement(el);
    const text = await this.readTextForView(view, sourcePath);
    if (!text) return '';

    const match = this.resolveBlockMatch(el, text, view);
    return match?.code ?? '';
  }

  private deleteBlockForElement(el: HTMLElement, sourcePath: string): void {
    const view = this.findViewForElement(el);
    if (!view?.editor) return;

    const text = view.editor.getValue();
    const match = this.resolveBlockMatch(el, text, view);
    if (!match) return;

    const scroll = view.currentMode.getScroll();
    view.editor.replaceRange(
      '',
      view.editor.offsetToPos(match.startOffset),
      view.editor.offsetToPos(match.endOffset),
    );

    const restoreScroll = () => view.currentMode.applyScroll(scroll);
    restoreScroll();
    requestAnimationFrame(() => requestAnimationFrame(restoreScroll));
    setTimeout(restoreScroll, 100);
    setTimeout(restoreScroll, 300);
  }

  // ─── Edit via canvas toolbar button OR native edit-block button ──

  private async openEditForElement(anchorEl: HTMLElement, fallbackSourcePath: string): Promise<void> {
    const view = this.findViewForElement(anchorEl);
    const inEmbed = !!anchorEl.closest('.internal-embed');
    const sourcePath = (inEmbed && fallbackSourcePath)
      ? fallbackSourcePath
      : (view?.file?.path ?? fallbackSourcePath);
    const text = await this.readTextForView(view, sourcePath);
    const match = text ? this.resolveBlockMatch(anchorEl, text, view) : null;
    const srcCode =
      match?.code ??
      this.readElementAttr(anchorEl, 'data-mermaid-src') ??
      '';

    this.openEditModal(srcCode, sourcePath, anchorEl, view, match);
  }

  private handleEditButtonClick(evt: MouseEvent): void {
    const target = evt.target as HTMLElement | null;
    if (!target) return;
    const editBtn = target.closest('.edit-block-button');
    if (!editBtn) return;

    let mermaidEl: HTMLElement | null = editBtn.closest<HTMLElement>(this.LIVE_SELECTORS);
    if (!mermaidEl) {
      const wrapper = editBtn.closest<HTMLElement>('.' + CLASSES.CANVAS_WRAPPER);
      if (wrapper) mermaidEl = wrapper.querySelector<HTMLElement>(this.MERMAID_SELECTORS);
    }
    if (!mermaidEl) return;

    let container: HTMLElement | null;
    if (mermaidEl.matches('.cm-lang-mermaid')) {
      container =
        mermaidEl.querySelector<HTMLElement>('.' + CLASSES.CANVAS_WRAPPER) ??
        mermaidEl.querySelector<HTMLElement>(this.MERMAID_SELECTORS) ??
        mermaidEl;
    } else if (mermaidEl.matches(this.MERMAID_SELECTORS)) {
      container = mermaidEl;
    } else {
      container = mermaidEl.querySelector<HTMLElement>(this.MERMAID_SELECTORS);
    }
    if (!container) return;

    evt.preventDefault();
    evt.stopPropagation();
    evt.stopImmediatePropagation();

    void this.openEditForElement(container, '');
  }

  private openEditModal(
    srcCode: string,
    sourcePath: string,
    anchorEl: HTMLElement,
    view: MarkdownView | null,
    initialMatch: MermaidBlockMatch | null,
  ): void {
    new SplitModal(this.app, {
      initialCode: srcCode,
      sourcePath,
      ...this.getSharedCanvasOptions(),
      getAiConfig: () => this.getAiVisionConfig(),
      openSettings: () => this.openPluginSettings(),
      onSave: (newCode: string) => {
        void this.applyEditedCode(newCode, sourcePath, anchorEl, view, initialMatch);
      },
    }).open();
  }

  private async applyEditedCode(
    newCode: string,
    sourcePath: string,
    anchorEl: HTMLElement,
    view: MarkdownView | null,
    initialMatch: MermaidBlockMatch | null,
  ): Promise<void> {
    const targetView = view ?? this.app.workspace.getActiveViewOfType(MarkdownView);
    const inReadingMode = !!anchorEl.closest('.markdown-preview-view');
    const inEmbed = !!anchorEl.closest('.internal-embed');

    // Prefer editor.replaceRange in Live Preview / Source Mode (preserves undo stack)
    if (targetView?.editor && !inReadingMode && !inEmbed && (!sourcePath || targetView.file?.path === sourcePath)) {
      const editor = targetView.editor;
      const currentText = editor.getValue();
      const liveMatch =
        (anchorEl.isConnected ? this.resolveBlockMatch(anchorEl, currentText, targetView) : null) ??
        initialMatch;

      if (liveMatch) {
        if (!newCode.trim()) {
          editor.replaceRange(
            '',
            editor.offsetToPos(liveMatch.startOffset),
            editor.offsetToPos(liveMatch.endOffset),
          );
        } else {
          const normalized = newCode.endsWith('\n') ? newCode : newCode + '\n';
          editor.replaceRange(
            normalized,
            editor.offsetToPos(liveMatch.innerStartOffset),
            editor.offsetToPos(liveMatch.innerEndOffset),
          );
        }
      }
    } else {
      // Reading mode (or background file): use Obsidian's atomic vault.process()
      const filePath = sourcePath || targetView?.file?.path || '';
      const file = filePath ? this.app.vault.getAbstractFileByPath(filePath) : null;
      if (file instanceof TFile) {
        const scroll = targetView?.currentMode.getScroll();
        await this.app.vault.process(file, (content) => {
          const liveMatch =
            (anchorEl.isConnected ? this.resolveBlockMatch(anchorEl, content, targetView) : null) ??
            initialMatch;
          if (!liveMatch) return content;

          if (!newCode.trim()) {
            return content.slice(0, liveMatch.startOffset) + content.slice(liveMatch.endOffset);
          }
          const normalized = newCode.endsWith('\n') ? newCode : newCode + '\n';
          return (
            content.slice(0, liveMatch.innerStartOffset) +
            normalized +
            content.slice(liveMatch.innerEndOffset)
          );
        });
        if (scroll !== undefined && targetView) {
          requestAnimationFrame(() => targetView.currentMode.applyScroll(scroll));
        }
      }
    }

    setTimeout(() => {
      this.cleanupDetached();
      this.syncViewObservers(false);
      if (targetView && targetView.containerEl.isConnected) {
        (targetView as unknown as { previewMode?: { rerender: (force?: boolean) => void } })
          .previewMode?.rerender(true);
        this.scanView(targetView);
      }
    }, 150);
  }

  // ─── Cleanup ───────────────────────────────────────────────────

  disposeCanvasView(cv: CanvasView): void {
    const target = cv.getTargetContainer();
    if (this.containerToView.get(target) === cv) {
      this.containerToView.delete(target);
    }
    if (!this.canvasViews.has(cv)) return;
    this.canvasViews.delete(cv);
    cv.destroy();
  }

  private scheduleDetachedCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setTimeout(() => {
      this.cleanupTimer = null;
      this.pruneExcessDetached();
    }, 2000);
  }

  private pruneExcessDetached(): void {
    const detached: CanvasView[] = [];
    for (const cv of this.canvasViews) {
      if (!cv.getWrapper()?.isConnected) {
        detached.push(cv);
      }
    }
    const excess = detached.length - MermaidCanvasPlugin.MAX_DETACHED_CACHE;
    for (let i = 0; i < excess; i++) {
      this.disposeCanvasView(detached[i]);
    }
  }

  private cleanupDetached(): void {
    for (const cv of [...this.canvasViews]) {
      if (!cv.getWrapper()?.isConnected) {
        this.disposeCanvasView(cv);
      }
    }
  }

  onunload(): void {
    if (this.cleanupTimer) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const observer of this.viewObservers.values()) {
      observer.disconnect();
    }
    this.viewObservers.clear();
    for (const cv of [...this.canvasViews]) {
      this.disposeCanvasView(cv);
    }
    this.canvasViews.clear();
  }
}
