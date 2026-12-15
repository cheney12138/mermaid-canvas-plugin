import { App, Menu, setIcon, MarkdownRenderer, Component, Keymap } from 'obsidian';
import type { PaneType } from 'obsidian';
import { CLASSES, CANVAS_DEFAULTS } from './constants';
import type { DoubleClickAction, PngBackgroundMode, PngExportScale } from './settings';
import {
  CANVAS_THEMES,
  CanvasThemeId,
  buildExportThemeCss,
  getThemeClassName,
  getThemeDefinition,
  getThemePalette,
} from './themes';
import { embedSourceInPngBlob } from './import/diagram-metadata';

export interface CanvasOptions {
  app?: App;
  theme?: CanvasThemeId;
  zoomSensitivity: number;
  doubleClickAction?: DoubleClickAction;
  showDotGrid?: boolean;
  pngBackground?: PngBackgroundMode;
  pngScale?: PngExportScale;
  onThemeChange?: (theme: CanvasThemeId) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onInternalLink?: (linkText: string, newLeaf?: PaneType | boolean) => void;
  getSourceCode?: () => Promise<string>;
  readOnly?: boolean;
  // Editor/reading-view scroll position, so entering/exiting fullscreen doesn't
  // let the height change (during the DOM move + refit) drift the viewport.
  getScroll?: () => number | undefined;
  restoreScroll?: (scroll: number) => void;
}

export interface FitMeasurement {
  scale: number;
  inlineHeight: number | null;
}

/**
 * CanvasView — wraps a rendered mermaid SVG with adaptive sizing,
 * smooth zoom/pan, a control bar, clipboard/file export, and fullscreen support.
 */
export class CanvasView {
  private container: HTMLElement;
  private options: CanvasOptions;

  // DOM
  private wrapper!: HTMLElement;
  private hostBlock: HTMLElement | null = null;
  private wrappedContainer: HTMLElement | null = null;
  private unwrappedSvgParent: HTMLElement | null = null;
  private header!: HTMLElement;
  private viewport!: HTMLElement;
  private content!: HTMLElement;
  private controlBar!: HTMLElement;
  private exportBar!: HTMLElement;
  private zoomLabelEl: HTMLButtonElement | null = null;
  private lastZoomLabel = '';
  private svgEl!: HTMLElement;
  private sourceCode = '';

  // Transform state (kept in memory, not read from DOM)
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private transformRafId: number | null = null;

  // Drag state (document listeners are attached only while dragging)
  private dragging = false;
  private dragMoved = false;
  private suppressClick = false;
  private dragDoc: Document | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartTx = 0;
  private dragStartTy = 0;

  // Deferred visibility observers when block is off-screen / hidden at mount time
  private visibilityObserver: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // Fullscreen state
  private fullscreenOverlay: HTMLElement | null = null;
  private fullscreenDoc: Document | null = null;
  private fullscreenKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private fullscreenOriginalParent: HTMLElement | null = null;
  private fullscreenTimers: ReturnType<typeof setTimeout>[] = [];
  // Saved inline style values to restore on exit (only ever touches properties
  // we ourselves set below, via setCssStyles — never a class toggle, since the
  // wrapper's height may already carry an inline value from fitToCanvas() and
  // a plain assignment is what reliably overrides that).
  private fsSave: Partial<CSSStyleDeclaration> = {};

  // Bound handlers (for cleanup)
  private onWheel: (e: WheelEvent) => void;
  private onMouseDown: (e: MouseEvent) => void;
  private onMouseMove: (e: MouseEvent) => void;
  private onMouseUp: (e: Event) => void;
  private onDblClick: (e: MouseEvent) => void;
  private onClickCapture: (e: MouseEvent) => void;
  private onDragStart: (e: DragEvent) => void;

  // Obsidian component for MarkdownRenderer (used in split modal context)
  private mdComponent: Component | null = null;

  // Render generation counter — prevents stale async renders from overwriting latest
  private renderGen = 0;

  constructor(container: HTMLElement, options?: Partial<CanvasOptions>) {
    this.container = container;
    this.options = {
      theme: 'obsidian',
      zoomSensitivity: CANVAS_DEFAULTS.zoomSensitivity,
      doubleClickAction: 'fit',
      showDotGrid: false,
      pngBackground: 'theme',
      pngScale: 2,
      ...options,
    };

    this.onWheel = this.handleWheel.bind(this);
    this.onMouseDown = this.handleMouseDown.bind(this);
    this.onMouseMove = this.handleMouseMove.bind(this);
    this.onMouseUp = this.handleMouseUp.bind(this);
    this.onDblClick = this.handleDblClick.bind(this);
    this.onClickCapture = this.handleClickCapture.bind(this);
    this.onDragStart = this.handleDragStart.bind(this);
  }

  /** Live-update canvas options (e.g. when user changes plugin settings) */
  updateOptions(partial: Partial<CanvasOptions>): void {
    this.options = { ...this.options, ...partial };
    this.applyAppearanceClasses();
  }

  private applyAppearanceClasses(): void {
    if (!this.wrapper) return;
    const theme = this.options.theme ?? 'obsidian';
    for (const def of CANVAS_THEMES) {
      this.wrapper.classList.remove(getThemeClassName(def.id));
    }
    const isCustomTheme = theme !== 'obsidian';
    this.wrapper.classList.toggle(CLASSES.CANVAS_THEMED, isCustomTheme);
    if (isCustomTheme) {
      this.wrapper.classList.add(getThemeClassName(theme));
    }
    // Blueprint always renders its signature drafting grid; other themes respect showDotGrid
    this.wrapper.classList.toggle(CLASSES.CANVAS_GRID, !!this.options.showDotGrid || theme === 'blueprint');
  }

  // ─── Fullscreen ───────────────────────────────────────────────

  enterFullscreen(): void {
    if (this.fullscreenOverlay || !this.wrapper) return;

    this.clearFullscreenTimers();
    const doc = this.wrapper.ownerDocument;
    this.fullscreenDoc = doc;
    const scroll = this.options.getScroll?.();

    const keys: (keyof CSSStyleDeclaration)[] = [
      'width', 'height', 'maxWidth', 'maxHeight', 'minHeight',
      'margin', 'borderRadius', 'boxShadow',
    ];
    this.fsSave = {};
    for (const k of keys) {
      const prop = String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      (this.fsSave as Record<string, string>)[String(k)] = this.wrapper.style.getPropertyValue(prop);
    }

    const originalParent = this.wrapper.parentElement;
    this.fullscreenOriginalParent = originalParent;

    this.fullscreenOverlay = doc.createElement('div');
    this.fullscreenOverlay.classList.add(CLASSES.FULLSCREEN_OVERLAY);

    // Move the live wrapper into the overlay (no SVG cloning)
    this.fullscreenOverlay.appendChild(this.wrapper);

    // Expand wrapper to fill viewport
    this.wrapper.setCssStyles({
      width: '100vw',
      height: '100vh',
      maxWidth: 'none',
      maxHeight: 'none',
      minHeight: '0',
      margin: '0',
      borderRadius: '0',
      boxShadow: 'none',
    });

    // Close button
    const closeBtn = this.fullscreenOverlay.createEl('button', {
      cls: 'mermaid-canvas-fs-close',
      title: 'Exit fullscreen (Esc)',
    });
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => this.exitFullscreen());

    // Open Obsidian internal links clicked inside fullscreen diagrams
    this.fullscreenOverlay.addEventListener('click', (e) => {
      const link = (e.target as Element | null)?.closest('.internal-link');
      if (!link) return;
      const linkText = link.getAttribute('href') ?? link.textContent?.trim();
      if (!linkText || !this.options.onInternalLink) return;

      e.preventDefault();
      e.stopPropagation();
      const newLeaf = Keymap.isModEvent(e);
      this.exitFullscreen();
      this.options.onInternalLink(linkText, newLeaf);
    });

    // Click on backdrop to close
    this.fullscreenOverlay.addEventListener('click', (e) => {
      if (e.target === this.fullscreenOverlay) this.exitFullscreen();
    });

    // Fullscreen keyboard shortcuts: Esc, +/-, 0 (fit), 1 (100%), Arrow keys (pan)
    this.fullscreenKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const step = e.shiftKey ? 160 : 60;
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          this.exitFullscreen();
          break;
        case '+':
        case '=':
          e.preventDefault();
          this.zoomIn();
          break;
        case '-':
        case '_':
          e.preventDefault();
          this.zoomOut();
          break;
        case '0':
          e.preventDefault();
          this.fitToCanvas();
          break;
        case '1':
          e.preventDefault();
          this.resetToActualSize();
          break;
        case 'ArrowUp':
          e.preventDefault();
          this.panBy(0, step);
          break;
        case 'ArrowDown':
          e.preventDefault();
          this.panBy(0, -step);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          this.panBy(step, 0);
          break;
        case 'ArrowRight':
          e.preventDefault();
          this.panBy(-step, 0);
          break;
      }
    };
    doc.addEventListener('keydown', this.fullscreenKeyDown);

    doc.body.appendChild(this.fullscreenOverlay);

    const fit = () => {
      if (!this.fullscreenOverlay) return;
      this.fitToCanvas();
      if (scroll !== undefined) this.options.restoreScroll?.(scroll);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(fit)));
    this.fullscreenTimers.push(setTimeout(fit, 400));
  }

  exitFullscreen(): void {
    this.clearFullscreenTimers();
    if (!this.fullscreenOverlay) return;
    if (this.fullscreenKeyDown) {
      (this.fullscreenDoc ?? document).removeEventListener('keydown', this.fullscreenKeyDown);
      this.fullscreenKeyDown = null;
    }
    this.fullscreenDoc = null;

    const scroll = this.options.getScroll?.();

    const overlay = this.fullscreenOverlay;
    this.fullscreenOverlay = null;
    if (overlay) overlay.remove();

    const originalParent = this.fullscreenOriginalParent;
    this.fullscreenOriginalParent = null;
    if (!this.wrapper) return;

    if (!originalParent?.isConnected) {
      this.wrapper.remove();
      return;
    }

    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();

    this.wrapper.setCssStyles(this.fsSave);
    this.fsSave = {};

    originalParent.appendChild(this.wrapper);

    const fit = () => {
      if (this.fullscreenOverlay) return;
      this.fitToCanvas();
      if (scroll !== undefined) this.options.restoreScroll?.(scroll);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(fit)));
    this.fullscreenTimers.push(setTimeout(fit, 200));
    this.fullscreenTimers.push(setTimeout(fit, 500));
  }

  private clearFullscreenTimers(): void {
    for (const timer of this.fullscreenTimers) clearTimeout(timer);
    this.fullscreenTimers = [];
  }

  /**
   * Wrap an already-rendered SVG element (inline reading-view / live-preview usage).
   * Pass `deferFit = true` when batch-mounting multiple diagrams to avoid
   * interleaved DOM writes & layout reads, then call measureFit()/applyFit() or observeUntilVisible().
   */
  mount(svgElement: Element, deferFit = false): boolean {
    this.svgEl = svgElement as unknown as HTMLElement;
    const ok = this.buildDOM();
    if (!ok) {
      return false;
    }
    this.applyAppearanceClasses();
    this.bindEvents();

    if (!deferFit) {
      const m = this.measureFit();
      if (m) {
        this.applyFit(m);
      } else {
        this.observeUntilVisible();
      }
    }
    return true;
  }

  /** Render mermaid code to SVG, then mount (split-modal usage) */
  async mountFromCode(code: string, sourcePath: string): Promise<void> {
    this.wrapper = this.container.createDiv({ cls: CLASSES.CANVAS_WRAPPER });
    this.applyAppearanceClasses();
    this.header = this.wrapper.createDiv({ cls: CLASSES.CANVAS_HEADER });
    this.controlBar = this.header.createDiv({ cls: CLASSES.CONTROL_BAR });
    this.exportBar = this.header.createDiv({ cls: CLASSES.EXPORT_BAR });
    this.viewport = this.wrapper.createDiv({ cls: CLASSES.CANVAS_VIEWPORT });
    this.content = this.viewport.createDiv({ cls: CLASSES.CANVAS_CONTENT });
    this.buildControlButtons();
    this.buildExportBar();
    this.bindEvents();

    await this.renderCode(code, sourcePath);
    this.fitToCanvas();
  }

  /** Re-render with new mermaid code */
  async updateCode(code: string, sourcePath: string): Promise<void> {
    await this.renderCode(code, sourcePath);
    this.fitToCanvas();
  }

  private async renderCode(code: string, sourcePath: string): Promise<void> {
    const gen = ++this.renderGen;

    this.content.empty();
    const wrapper = this.content.createDiv();
    wrapper.addClass('mermaid-canvas-render-target');

    if (!code.trim()) {
      wrapper.createEl('p', { text: 'Enter Mermaid code on the left...', cls: 'mermaid-canvas-placeholder' });
      return;
    }

    const mermaidBlock = '```mermaid\n' + code + '\n```';
    if (this.mdComponent) {
      this.mdComponent.unload();
    }
    this.mdComponent = new Component();
    this.mdComponent.load();

    try {
      if (!this.options.app) {
        wrapper.createEl('p', { text: 'Rendering failed — missing Obsidian app context.', cls: 'mermaid-canvas-error' });
        return;
      }
      await MarkdownRenderer.render(this.options.app, mermaidBlock, wrapper, sourcePath, this.mdComponent);

      if (gen !== this.renderGen) return;

      const svg = await this.waitForSvg(wrapper, 3000);
      if (gen !== this.renderGen) return;

      if (svg) {
        this.svgEl = svg as unknown as HTMLElement;
        svg.removeAttribute('width');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        this.applyTransform();
      } else {
        wrapper.createEl('p', { text: 'Rendering failed — check your Mermaid syntax.', cls: 'mermaid-canvas-error' });
      }
    } catch {
      if (gen === this.renderGen) {
        wrapper.createEl('p', { text: 'Rendering error — invalid Mermaid syntax.', cls: 'mermaid-canvas-error' });
      }
    }
  }

  /** Wait for an SVG to appear inside the container using MutationObserver (zero rAF polling) */
  private waitForSvg(el: HTMLElement, timeout: number): Promise<SVGSVGElement | null> {
    const findSvg = (): SVGSVGElement | null => {
      const svgs = el.querySelectorAll<SVGSVGElement>('svg');
      for (let i = 0; i < svgs.length; i++) {
        const s = svgs[i];
        if (!s.classList.contains('svg-icon') && !s.closest('button')) return s;
      }
      return null;
    };

    const existing = findSvg();
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      let settled = false;
      const done = (svg: SVGSVGElement | null) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(svg);
      };

      const observer = new MutationObserver(() => {
        const found = findSvg();
        if (found) done(found);
      });
      observer.observe(el, { childList: true, subtree: true });

      const timer = setTimeout(() => done(findSvg()), timeout);
    });
  }

  /** @returns true if the DOM was successfully built, false if the SVG is not in a recognizable container */
  private buildDOM(): boolean {
    const mermaidContainer = (this.svgEl.closest('.mermaid, .block-language-mermaid')
      || this.svgEl.parentElement) as HTMLElement | null;
    if (!mermaidContainer) return false;

    const insertionPoint = mermaidContainer.parentElement;
    if (!insertionPoint) return false;

    const doc = mermaidContainer.ownerDocument;
    this.wrapper = doc.createElement('div');
    this.wrapper.classList.add(CLASSES.CANVAS_WRAPPER);

    // Non-overlapping slim header row above the diagram viewport
    this.header = doc.createElement('div');
    this.header.classList.add(CLASSES.CANVAS_HEADER);
    this.controlBar = doc.createElement('div');
    this.controlBar.classList.add(CLASSES.CONTROL_BAR);
    this.exportBar = doc.createElement('div');
    this.exportBar.classList.add(CLASSES.EXPORT_BAR);
    this.header.appendChild(this.controlBar);
    this.header.appendChild(this.exportBar);
    this.wrapper.appendChild(this.header);

    this.viewport = doc.createElement('div');
    this.viewport.classList.add(CLASSES.CANVAS_VIEWPORT);
    this.content = doc.createElement('div');
    this.content.classList.add(CLASSES.CANVAS_CONTENT);
    this.viewport.appendChild(this.content);
    this.wrapper.appendChild(this.viewport);

    insertionPoint.insertBefore(this.wrapper, mermaidContainer);
    this.hostBlock =
      this.wrapper.closest<HTMLElement>('.cm-embed-block, .cm-preview-code-block, .cm-lang-mermaid') ??
      this.wrapper.closest<HTMLElement>('.block-language-mermaid');
    this.hostBlock?.addClass('mermaid-canvas-host');

    this.wrappedContainer = mermaidContainer;
    mermaidContainer.addClass('mermaid-canvas-source-hidden');
    if (mermaidContainer.tagName === 'PRE' && this.svgEl) {
      this.unwrappedSvgParent = this.svgEl.parentElement;
      this.content.appendChild(this.svgEl);
      this.content.appendChild(mermaidContainer);
    } else {
      this.unwrappedSvgParent = null;
      this.content.appendChild(mermaidContainer);
    }

    this.buildControlButtons();
    this.buildExportBar();

    return true;
  }

  private buildControlButtons(): void {
    this.controlBar.empty();
    this.zoomLabelEl = null;
    this.lastZoomLabel = '';

    const addIconBtn = (parent: HTMLElement, icon: string, title: string, action: (e: MouseEvent) => void) => {
      const btn = parent.createEl('button', { cls: CLASSES.CONTROL_BTN, title });
      setIcon(btn, icon);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        action(e);
      });
    };

    // Left group: zoom & fit navigation
    addIconBtn(this.controlBar, 'zoom-out', 'Zoom out', () => this.zoomOut());

    this.zoomLabelEl = this.controlBar.createEl('button', {
      cls: `${CLASSES.CONTROL_BTN} ${CLASSES.ZOOM_LABEL}`,
      text: '100%',
      title: 'Reset zoom to 100%',
    });
    this.zoomLabelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetToActualSize();
    });

    addIconBtn(this.controlBar, 'zoom-in', 'Zoom in', () => this.zoomIn());
    addIconBtn(this.controlBar, 'crop', 'Fit to canvas', () => this.fitToCanvas());
    addIconBtn(this.controlBar, 'maximize', 'Fullscreen', () => this.enterFullscreen());
  }

  private buildExportBar(): void {
    this.exportBar.empty();

    const addIconBtn = (icon: string, title: string, action: (e: MouseEvent) => void) => {
      const btn = this.exportBar.createEl('button', { cls: CLASSES.CONTROL_BTN, title });
      setIcon(btn, icon);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        action(e);
      });
    };

    if (this.options.onThemeChange) {
      addIconBtn('palette', 'Switch theme', (e) => this.openThemeMenu(e));
    }

    if (this.options.onEdit) {
      const onEdit = this.options.onEdit;
      addIconBtn('pencil', 'Edit diagram', () => {
        if (this.fullscreenOverlay) this.exitFullscreen();
        onEdit();
      });
    }

    addIconBtn('copy', 'Copy code', () => { void this.copyCode(); });
    addIconBtn('clipboard', 'Copy PNG to clipboard', () => { void this.copyPng(); });
    addIconBtn('image', 'Export PNG', () => { void this.exportPng(); });
    addIconBtn('download', 'Export SVG', () => { void this.exportSvg(); });

    if (!this.options.readOnly) {
      addIconBtn('trash', 'Delete diagram', () => this.deleteBlock());
    }
  }

  private openThemeMenu(evt: MouseEvent): void {
    const current = this.options.theme ?? 'obsidian';
    const menu = new Menu();
    for (const theme of CANVAS_THEMES) {
      menu.addItem((item) =>
        item
          .setTitle(theme.label)
          .setChecked(theme.id === current)
          .onClick(() => {
            this.options.theme = theme.id;
            this.applyAppearanceClasses();
            this.options.onThemeChange?.(theme.id);
            this.showToast(`Theme: ${getThemeDefinition(theme.id).label}`);
          }),
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private bindEvents(): void {
    this.viewport.addEventListener('wheel', this.onWheel, { passive: false });
    this.viewport.addEventListener('mousedown', this.onMouseDown);
    this.viewport.addEventListener('dblclick', this.onDblClick);
    this.viewport.addEventListener('click', this.onClickCapture, true);
    this.viewport.addEventListener('dragstart', this.onDragStart);
  }

  private detachDragListeners(): void {
    if (!this.dragDoc) return;
    this.dragDoc.removeEventListener('mousemove', this.onMouseMove);
    this.dragDoc.removeEventListener('mouseup', this.onMouseUp);
    this.dragDoc.defaultView?.removeEventListener('blur', this.onMouseUp);
    this.dragDoc = null;
  }

  private disconnectVisibilityObservers(): void {
    if (this.visibilityObserver) {
      this.visibilityObserver.disconnect();
      this.visibilityObserver = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  /** Remove all event listeners and observers, restoring wrapped Mermaid DOM intact */
  destroy(): void {
    const restoreParent = this.fullscreenOriginalParent ?? this.wrapper?.parentNode ?? null;
    this.exitFullscreen();
    this.clearFullscreenTimers();
    this.disconnectVisibilityObservers();
    if (this.transformRafId !== null) {
      cancelAnimationFrame(this.transformRafId);
      this.transformRafId = null;
    }
    this.detachDragListeners();
    this.viewport?.removeEventListener('wheel', this.onWheel);
    this.viewport?.removeEventListener('mousedown', this.onMouseDown);
    this.viewport?.removeEventListener('dblclick', this.onDblClick);
    this.viewport?.removeEventListener('click', this.onClickCapture, true);
    this.viewport?.removeEventListener('dragstart', this.onDragStart);
    this.mdComponent?.unload();
    this.mdComponent = null;
    this.hostBlock?.removeClass('mermaid-canvas-host');
    this.hostBlock = null;

    // Losslessly unwrap Obsidian's original mermaid container before removing our wrapper
    // so virtualized/cached sections (or plugin unload) never lose their diagram.
    const wrapped = this.wrappedContainer;
    const svgParent = this.unwrappedSvgParent;
    this.wrappedContainer = null;
    this.unwrappedSvgParent = null;

    if (wrapped) {
      wrapped.removeClass('mermaid-canvas-source-hidden');
      if (svgParent && this.svgEl && this.svgEl.parentNode === this.content) {
        svgParent.appendChild(this.svgEl);
      }
      const wrapperParent = this.wrapper?.parentNode;
      if (wrapperParent) {
        wrapperParent.insertBefore(wrapped, this.wrapper);
      } else if (restoreParent) {
        restoreParent.appendChild(wrapped);
      }
    }

    this.wrapper?.remove();
  }

  // ─── Wheel → Zoom ────────────────────────────────────────────

  private handleWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = this.viewport.getBoundingClientRect();
    const offsetX = e.clientX - (rect.left + rect.width / 2);
    const offsetY = e.clientY - (rect.top + rect.height / 2);

    const zoomDelta = -e.deltaY * this.options.zoomSensitivity;
    const newScale = this.scale * (1 + zoomDelta);
    const clampedScale = Math.max(0.1, Math.min(20, newScale));

    const scaleRatio = clampedScale / this.scale;
    this.tx = this.tx * scaleRatio + offsetX * (1 - scaleRatio);
    this.ty = this.ty * scaleRatio + offsetY * (1 - scaleRatio);
    this.scale = clampedScale;

    this.scheduleTransform();
  }

  // ─── Double-click shortcut ───────────────────────────────────

  private handleDblClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (target?.closest(`.${CLASSES.CONTROL_BAR}, .${CLASSES.EXPORT_BAR}, .${CLASSES.CONTROL_BTN}`)) {
      return;
    }
    const action = this.options.doubleClickAction ?? 'fit';
    if (action === 'none') return;

    e.preventDefault();
    if (action === 'fit') {
      this.fitToCanvas();
    } else if (action === 'fullscreen') {
      if (this.fullscreenOverlay) {
        this.exitFullscreen();
      } else {
        this.enterFullscreen();
      }
    }
  }

  // ─── Zoom & Pan controls ──────────────────────────────────────

  zoomIn(): void {
    const newScale = Math.min(20, this.scale * 1.15);
    const scaleRatio = newScale / this.scale;
    this.tx = this.tx * scaleRatio;
    this.ty = this.ty * scaleRatio;
    this.scale = newScale;
    this.applyTransform();
  }

  zoomOut(): void {
    const newScale = Math.max(0.1, this.scale / 1.15);
    const scaleRatio = newScale / this.scale;
    this.tx = this.tx * scaleRatio;
    this.ty = this.ty * scaleRatio;
    this.scale = newScale;
    this.applyTransform();
  }

  resetToActualSize(): void {
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();
  }

  private panBy(dx: number, dy: number): void {
    this.tx += dx;
    this.ty += dy;
    this.applyTransform();
  }

  // ─── Mouse drag → Pan ─────────────────────────────────────────

  private handleMouseDown(e: MouseEvent): void {
    if (e.button !== 0) return;
    if ((e.target as Element | null)?.closest('.' + CLASSES.CONTROL_BTN)) return;

    this.dragging = true;
    this.dragMoved = false;
    this.suppressClick = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragStartTx = this.tx;
    this.dragStartTy = this.ty;
    this.wrapper.classList.add('dragging');

    const doc = this.wrapper.ownerDocument;
    this.dragDoc = doc;
    doc.addEventListener('mousemove', this.onMouseMove);
    doc.addEventListener('mouseup', this.onMouseUp);
    doc.defaultView?.addEventListener('blur', this.onMouseUp);

    if (!(e.target as Element | null)?.closest('a, .internal-link, .external-link')) {
      e.preventDefault();
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.dragging) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;
    if (!this.dragMoved && Math.hypot(dx, dy) < 3) return;
    this.dragMoved = true;
    this.tx = this.dragStartTx + dx;
    this.ty = this.dragStartTy + dy;
    this.scheduleTransform();
  }

  private handleMouseUp(): void {
    if (!this.dragging) return;
    if (this.dragMoved) {
      this.suppressClick = true;
      setTimeout(() => { this.suppressClick = false; }, 0);
    }
    this.dragging = false;
    this.dragMoved = false;
    this.wrapper?.classList.remove('dragging');
    this.detachDragListeners();
  }

  private handleClickCapture(e: MouseEvent): void {
    if (!this.suppressClick) return;
    this.suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  private handleDragStart(e: DragEvent): void {
    e.preventDefault();
  }

  // ─── Fit to canvas (two-phase read/write to eliminate layout thrashing) ───

  private getNaturalSvgSize(): { width: number; height: number } {
    if (!this.svgEl) return { width: 0, height: 0 };

    const svgRect = this.svgEl.getBoundingClientRect();
    if (svgRect.width > 0 && svgRect.height > 0 && this.scale > 0) {
      return {
        width: svgRect.width / this.scale,
        height: svgRect.height / this.scale,
      };
    }

    let svgW = 0;
    let svgH = 0;
    const vb = this.svgEl.getAttribute('viewBox');
    if (vb) {
      const parts = vb.trim().split(/[\s,]+/);
      if (parts.length === 4) {
        svgW = parseFloat(parts[2]) || 0;
        svgH = parseFloat(parts[3]) || 0;
      }
    }
    if (svgW <= 0) svgW = parseFloat(this.svgEl.getAttribute('width') || '0') || 0;
    if (svgH <= 0) svgH = parseFloat(this.svgEl.getAttribute('height') || '0') || 0;
    return { width: svgW, height: svgH };
  }

  /** Pure DOM read: compute target scale and wrapper height without mutating styles. */
  measureFit(): FitMeasurement | null {
    if (!this.wrapper || !this.viewport || !this.svgEl) return null;

    const isFs = !!this.fullscreenOverlay;
    const viewportRect = this.viewport.getBoundingClientRect();
    const viewW = viewportRect.width;
    const viewH = viewportRect.height;

    if (viewW <= 0) return null;

    const { width: svgW, height: svgH } = this.getNaturalSvgSize();
    if (svgW <= 0 || svgH <= 0) return null;

    const headerH = this.header?.getBoundingClientRect().height || 32;
    const inModal = !!this.wrapper.closest('.' + CLASSES.SPLIT_MODAL);
    let availH: number;
    if (isFs || inModal) {
      if (viewH <= 0) return null;
      availH = viewH;
    } else {
      const winH = this.wrapper.ownerDocument.defaultView?.innerHeight || 900;
      const maxViewportH = Math.max(120, winH * 0.8 - headerH);
      availH = Math.min(maxViewportH, svgH);
    }

    const scaleX = viewW / svgW;
    const scaleY = availH / svgH;
    const scale = Math.max(0.3, Math.min(scaleX, scaleY, 5));
    const inlineHeight = (!isFs && !inModal) ? Math.ceil(svgH * scale + 24 + headerH) : null;

    return { scale, inlineHeight };
  }

  /** Pure DOM write: apply a precomputed FitMeasurement. */
  applyFit(m: FitMeasurement): void {
    if (!this.wrapper || !this.content) return;
    if (this.transformRafId !== null) {
      cancelAnimationFrame(this.transformRafId);
      this.transformRafId = null;
    }
    this.scale = m.scale;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();

    if (m.inlineHeight !== null) {
      this.wrapper.setCssStyles({ height: m.inlineHeight + 'px' });
    }
  }

  /** Scale and center the diagram to fit within the wrapper */
  fitToCanvas(): void {
    const m = this.measureFit();
    if (m) this.applyFit(m);
  }

  /**
   * Defer fitToCanvas when wrapper has zero width at mount time (e.g. off-screen
   * reading section, background tab, or collapsed callout). Pre-fits 800px before
   * entering the viewport or as soon as container acquires width via ResizeObserver.
   */
  observeUntilVisible(): void {
    if (!this.wrapper || this.visibilityObserver || this.resizeObserver) return;

    const tryFit = () => {
      const m = this.measureFit();
      if (m) {
        this.disconnectVisibilityObservers();
        this.applyFit(m);
      }
    };

    this.visibilityObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          tryFit();
        }
      },
      { rootMargin: '800px 0px', threshold: 0 },
    );
    this.visibilityObserver.observe(this.wrapper);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? 0;
        if (width > 0) {
          tryFit();
        }
      });
      this.resizeObserver.observe(this.wrapper);
    }
  }

  // ─── Copy & Export ────────────────────────────────────────────

  async copyCode(): Promise<void> {
    let code = this.sourceCode;
    if (!code && this.options.getSourceCode) {
      code = await this.options.getSourceCode();
      if (code) this.sourceCode = code;
    }
    if (code) {
      navigator.clipboard.writeText(code)
        .then(() => this.showToast('Mermaid code copied'))
        .catch(() => this.showToast('Copy failed', 'warning'));
    } else {
      this.showToast('No code to copy', 'warning');
    }
  }

  private async resolveSourceCodeForExport(): Promise<string> {
    if (this.sourceCode) return this.sourceCode;
    if (this.options.getSourceCode) {
      const code = await this.options.getSourceCode();
      if (code) this.sourceCode = code;
      return code;
    }
    return '';
  }

  private prepareExportSvg(embeddedSource?: string): { svgStr: string; width: number; height: number } | null {
    if (!this.svgEl) return null;
    const nat = this.getNaturalSvgSize();
    const width = Math.max(1, Math.ceil(nat.width || 800));
    const height = Math.max(1, Math.ceil(nat.height || 600));

    const clone = this.svgEl.cloneNode(true) as SVGElement;
    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));

    // Preserve host theme typography/foreground color in standalone SVG/PNG renders
    const doc = this.wrapper?.ownerDocument ?? document;
    const win = doc.defaultView ?? window;
    const isDark = doc.body.classList.contains('theme-dark');
    const computed = win.getComputedStyle(this.svgEl);
    if (!clone.getAttribute('font-family') && computed.fontFamily) {
      clone.setAttribute('font-family', computed.fontFamily);
    }
    if (!clone.getAttribute('color') && computed.color) {
      clone.setAttribute('color', computed.color);
    }

    // Embed lossless Mermaid source inside SVG <metadata> for zero-AI offline re-import
    const srcToEmbed = (embeddedSource ?? this.sourceCode).trim();
    if (srcToEmbed) {
      const metaEl = doc.createElementNS('http://www.w3.org/2000/svg', 'metadata');
      metaEl.setAttribute('data-mermaid-canvas', 'source');
      metaEl.textContent = srcToEmbed;
      clone.insertBefore(metaEl, clone.firstChild);
    }

    // Inject active canvas theme styles into cloned SVG so standalone SVG/PNG exports match screen
    const exportThemeCss = buildExportThemeCss(this.options.theme, isDark);
    if (exportThemeCss) {
      const styleEl = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
      styleEl.textContent = exportThemeCss;
      clone.appendChild(styleEl);
    }

    const svgStr = new XMLSerializer().serializeToString(clone);
    return { svgStr, width, height };
  }

  private resolvePngBackgroundColor(): string | null {
    const mode = this.options.pngBackground ?? 'theme';
    if (mode === 'transparent') return null;
    if (mode === 'white') return '#ffffff';

    const doc = this.wrapper?.ownerDocument ?? document;
    const isDark = doc.body.classList.contains('theme-dark');
    const themePalette = getThemePalette(this.options.theme, isDark);
    if (themePalette) return themePalette.canvasBg;

    const win = doc.defaultView ?? window;
    const themeBg = win.getComputedStyle(doc.body).getPropertyValue('--background-primary').trim();
    if (themeBg) return themeBg;
    return isDark ? '#1e1e1e' : '#ffffff';
  }

  private async renderSvgToPngBlob(): Promise<Blob | null> {
    const src = await this.resolveSourceCodeForExport();
    const prepared = this.prepareExportSvg(src);
    if (!prepared) return null;

    const { svgStr, width, height } = prepared;
    const exportScale = this.options.pngScale ?? 2;
    const bgColor = this.resolvePngBackgroundColor();

    const rawPng = await new Promise<Blob | null>((resolve) => {
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();

      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * exportScale);
        canvas.height = Math.round(height * exportScale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.scale(exportScale, exportScale);
        if (bgColor) {
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        canvas.toBlob((png) => resolve(png), 'image/png');
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };

      img.src = url;
    });

    if (!rawPng) return null;
    // Embed lossless Mermaid source in PNG iTXt chunk for offline re-import
    return src ? embedSourceInPngBlob(rawPng, src) : rawPng;
  }

  async exportSvg(): Promise<void> {
    const src = await this.resolveSourceCodeForExport();
    const prepared = this.prepareExportSvg(src);
    if (!prepared) { this.showToast('No diagram to export', 'warning'); return; }
    this.download('diagram.svg', prepared.svgStr, 'image/svg+xml;charset=utf-8');
    this.showToast('SVG exported');
  }

  async exportPng(): Promise<void> {
    if (!this.svgEl) { this.showToast('No diagram to export', 'warning'); return; }
    const png = await this.renderSvgToPngBlob();
    if (!png) { this.showToast('Export failed', 'warning'); return; }
    this.download('diagram.png', png);
    this.showToast('PNG exported');
  }

  async copyPng(): Promise<void> {
    if (!this.svgEl) { this.showToast('No diagram to copy', 'warning'); return; }
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      this.showToast('Clipboard image copy is not supported here', 'warning');
      return;
    }
    const png = await this.renderSvgToPngBlob();
    if (!png) { this.showToast('Copy PNG failed', 'warning'); return; }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      this.showToast('PNG copied to clipboard');
    } catch {
      this.showToast('Copy PNG failed', 'warning');
    }
  }

  private download(filename: string, content: string | Blob, mimeType?: string): void {
    const doc = this.wrapper?.ownerDocument ?? document;
    const blob = content instanceof Blob
      ? content
      : new Blob([content], { type: mimeType ?? 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url; a.download = filename;
    doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private showToast(message: string, variant?: 'warning'): void {
    const doc = this.wrapper?.ownerDocument ?? document;
    const toast = doc.createElement('div');
    toast.className = 'mermaid-canvas-toast';
    if (variant) toast.classList.add(`mermaid-canvas-toast-${variant}`);
    toast.textContent = message;
    doc.body.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('mermaid-canvas-toast-hide');
      setTimeout(() => toast.remove(), 300);
    }, 1700);
  }

  /** @deprecated Use fitToCanvas() instead */
  reset(): void {
    this.fitToCanvas();
  }

  // ─── Apply CSS transform ──────────────────────────────────────

  private scheduleTransform(): void {
    if (this.transformRafId !== null) return;
    this.transformRafId = requestAnimationFrame(() => {
      this.transformRafId = null;
      this.applyTransform();
    });
  }

  private applyTransform(): void {
    if (!this.content) return;
    this.content.setCssStyles({
      transform: `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`,
    });
    if (this.zoomLabelEl) {
      const label = Math.round(this.scale * 100) + '%';
      if (label !== this.lastZoomLabel) {
        this.lastZoomLabel = label;
        this.zoomLabelEl.textContent = label;
      }
    }
  }

  /** Get the underlying SVG element */
  getSvg(): HTMLElement | null {
    return this.svgEl || null;
  }

  setSourceCode(code: string): void { this.sourceCode = code; }
  getSourceCode(): string { return this.sourceCode; }
  setOnDelete(fn: (() => void) | undefined): void { this.options.onDelete = fn; }
  deleteBlock(): void {
    this.showToast('Diagram deleted', 'warning');
    this.options.onDelete?.();
  }
  getWrapper(): HTMLElement {
    return this.wrapper;
  }
  getTargetContainer(): HTMLElement {
    return this.container;
  }
}
