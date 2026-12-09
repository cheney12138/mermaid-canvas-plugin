import { App, Modal, setIcon } from 'obsidian';
import { CanvasView } from './CanvasView';
import { CLASSES, RENDER_DEBOUNCE, MERMAID_TEMPLATES } from './constants';
import type { DoubleClickAction, PngBackgroundMode, PngExportScale } from './settings';
import type { CanvasThemeId } from './themes';
import { VisualEditor } from './visual/VisualEditor';
import { extractEmbeddedMermaidSource } from './import/diagram-metadata';
import {
  AiVisionConfig,
  ImageImportError,
  convertImageToMermaid,
} from './import/image-to-mermaid';

export type EditorTabMode = 'visual' | 'code';

export interface SplitModalOptions {
  initialCode: string;
  sourcePath: string;
  theme?: CanvasThemeId;
  zoomSensitivity?: number;
  doubleClickAction?: DoubleClickAction;
  showDotGrid?: boolean;
  pngBackground?: PngBackgroundMode;
  pngScale?: PngExportScale;
  onThemeChange?: (theme: CanvasThemeId) => void;
  getAiConfig?: () => AiVisionConfig;
  openSettings?: () => void;
  /** Automatically trigger the image picker right after opening. */
  triggerImagePickerOnOpen?: boolean;
  /** Open in preview-only mode (no code editor). Default: false. */
  startInPreviewOnly?: boolean;
  onSave?: (code: string) => void;
}

/**
 * SplitModal — a split-view modal for editing Mermaid diagrams with live preview.
 * Left: Visual dynamic form editor OR raw Mermaid code editor (seamless round-trip switch).
 * Middle: draggable split resizer.
 * Right: interactive CanvasView with live rendered diagram.
 */
export class SplitModal extends Modal {
  private options: SplitModalOptions;
  private canvasView!: CanvasView;
  private visualEditor!: VisualEditor;
  private visualHost!: HTMLElement;
  private textarea!: HTMLTextAreaElement;
  private mainEl!: HTMLElement;
  private leftPanel!: HTMLElement;
  private rightPanel!: HTMLElement;
  private toggleBtn: HTMLButtonElement | null = null;
  private visualTabBtn: HTMLButtonElement | null = null;
  private codeTabBtn: HTMLButtonElement | null = null;
  private fileInput: HTMLInputElement | null = null;
  private statusBanner: HTMLElement | null = null;
  private dropOverlay: HTMLElement | null = null;
  private editorMode: EditorTabMode = 'visual';
  private importingImage = false;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private splitView = true;
  private saved = false;

  // Resizer & event state
  private resizeDoc: Document | null = null;
  private onResizeMove: ((e: MouseEvent) => void) | null = null;
  private onResizeUp: (() => void) | null = null;
  private onModalKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private onModalPaste: ((e: ClipboardEvent) => void) | null = null;

  constructor(app: App, options: SplitModalOptions) {
    super(app);
    this.options = options;
  }

  onOpen(): void {
    const { contentEl, containerEl } = this;
    contentEl.addClass(CLASSES.SPLIT_MODAL);

    if (this.options.startInPreviewOnly) {
      this.splitView = false;
    }

    const modalEl = containerEl.querySelector('.modal') as HTMLElement | null;
    if (modalEl) {
      modalEl.classList.add('mermaid-modal-large');
    }

    // ── Toolbar ──
    const toolbar = contentEl.createDiv({ cls: CLASSES.SPLIT_TOOLBAR });
    toolbar.createEl('span', { text: 'Mermaid Canvas', cls: 'mermaid-canvas-title' });

    const toolbarActions = toolbar.createDiv({ cls: 'mermaid-canvas-toolbar-actions' });

    if (!this.options.startInPreviewOnly) {
      // Import diagram from screenshot / PNG / SVG
      this.fileInput = toolbarActions.createEl('input', {
        cls: 'mc-hidden-file-input',
        attr: { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml' },
      });
      this.fileInput.addEventListener('change', () => {
        const file = this.fileInput?.files?.[0];
        if (this.fileInput) this.fileInput.value = '';
        if (file) void this.importImageFile(file);
      });

      const importBtn = toolbarActions.createEl('button', {
        cls: CLASSES.CONTROL_BTN + ' mc-import-img-btn',
        title: 'Import diagram from screenshot, PNG, or SVG (or paste with Ctrl/Cmd+V)',
      });
      const importIcon = importBtn.createEl('span', { cls: 'mc-v-add-icon' });
      setIcon(importIcon, 'image');
      importBtn.createEl('span', { text: 'Import image' });
      importBtn.addEventListener('click', () => this.fileInput?.click());

      // Quick template picker
      const templateSelect = toolbarActions.createEl('select', {
        cls: 'dropdown mermaid-canvas-template-select',
        attr: { 'aria-label': 'Insert Mermaid template' },
      });
      templateSelect.createEl('option', { text: 'Insert template...', value: '' });
      for (const tpl of MERMAID_TEMPLATES) {
        templateSelect.createEl('option', { text: tpl.label, value: tpl.id });
      }
      templateSelect.addEventListener('change', () => {
        const selectedId = templateSelect.value;
        templateSelect.value = '';
        if (!selectedId) return;
        const tpl = MERMAID_TEMPLATES.find((t) => t.id === selectedId);
        if (!tpl) return;
        this.insertTemplate(tpl.code);
      });

      this.toggleBtn = toolbarActions.createEl('button', {
        text: 'Preview only',
        cls: CLASSES.CONTROL_BTN,
        title: 'Toggle between split view and preview-only mode',
      });
      this.toggleBtn.addEventListener('click', () => {
        this.splitView = !this.splitView;
        this.applyViewMode();
        requestAnimationFrame(() => this.canvasView?.fitToCanvas());
      });
    }

    // ── Main area ──
    this.mainEl = contentEl.createDiv({ cls: 'mermaid-canvas-main' });

    // Left: Visual form / Code editor + action buttons
    this.leftPanel = this.mainEl.createDiv({ cls: CLASSES.SPLIT_LEFT });

    // Mode tabs (Visual | Code)
    const modeBar = this.leftPanel.createDiv({ cls: 'mc-editor-mode-bar' });
    const segGroup = modeBar.createDiv({ cls: 'mc-editor-segmented' });

    this.visualTabBtn = segGroup.createEl('button', {
      text: 'Visual',
      cls: 'mc-editor-tab',
      title: 'Edit using structured form fields',
    });
    this.visualTabBtn.addEventListener('click', () => this.setEditorMode('visual'));

    this.codeTabBtn = segGroup.createEl('button', {
      text: 'Code',
      cls: 'mc-editor-tab',
      title: 'Edit raw Mermaid syntax',
    });
    this.codeTabBtn.addEventListener('click', () => this.setEditorMode('code'));

    modeBar.createEl('span', {
      text: 'Paste or drop an image to convert',
      cls: 'mc-mode-hint',
    });

    // Status banner for image import progress / results / setup prompt
    this.statusBanner = this.leftPanel.createDiv({ cls: 'mc-import-status is-hidden' });

    // Visual form container
    this.visualHost = this.leftPanel.createDiv({ cls: 'mc-visual-editor' });
    this.visualEditor = new VisualEditor(this.visualHost, {
      onChange: (generatedCode: string) => {
        this.textarea.value = generatedCode;
        this.scheduleRender();
      },
      onSwitchToCode: () => this.setEditorMode('code'),
    });

    // Code textarea
    this.textarea = this.leftPanel.createEl('textarea', { cls: 'mermaid-canvas-textarea' });
    this.textarea.value = this.options.initialCode;
    this.textarea.setAttribute('spellcheck', 'false');
    this.textarea.setAttribute('placeholder', 'Enter Mermaid code here...\n\ne.g.\ngraph TD\n    A-->B\n    B-->C');

    // Tab / Shift+Tab indentation inside textarea
    this.textarea.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        this.handleTabIndent(e.shiftKey);
      }
    });

    if (!this.options.startInPreviewOnly && this.options.onSave) {
      const footer = this.leftPanel.createDiv({ cls: 'mermaid-canvas-left-footer' });

      const cancelBtn = footer.createEl('button', {
        text: 'Cancel',
        cls: CLASSES.CONTROL_BTN,
        title: 'Discard changes',
      });
      cancelBtn.addEventListener('click', () => this.close());

      const saveBtn = footer.createEl('button', {
        text: 'Save',
        cls: CLASSES.CONTROL_BTN + ' mermaid-canvas-btn-primary',
        title: 'Save changes (Ctrl/Cmd+S)',
      });
      saveBtn.addEventListener('click', () => {
        this.saved = true;
        this.close();
      });
    }

    // Middle: draggable resizer
    const resizer = this.mainEl.createDiv({
      cls: CLASSES.SPLIT_RESIZER,
      attr: { title: 'Drag to resize, double-click to reset' },
    });
    this.bindResizer(resizer);

    // Right: preview canvas
    this.rightPanel = this.mainEl.createDiv({ cls: CLASSES.SPLIT_RIGHT });

    this.canvasView = new CanvasView(this.rightPanel, {
      app: this.app,
      theme: this.options.theme,
      zoomSensitivity: this.options.zoomSensitivity,
      doubleClickAction: this.options.doubleClickAction,
      showDotGrid: this.options.showDotGrid,
      pngBackground: this.options.pngBackground,
      pngScale: this.options.pngScale,
      onThemeChange: this.options.onThemeChange,
      onInternalLink: (linkText, newLeaf) => {
        if (this.textarea.value === this.options.initialCode) this.close();
        void this.app.workspace.openLinkText(linkText, this.options.sourcePath, newLeaf);
      },
      getSourceCode: async () => this.textarea?.value ?? '',
      readOnly: true,
    });

    // Drag-and-drop overlay for diagram images
    this.dropOverlay = contentEl.createDiv({ cls: 'mc-drop-overlay is-hidden' });
    this.dropOverlay.createEl('div', {
      text: 'Drop diagram screenshot (PNG / JPG / WebP / SVG) to convert into Mermaid',
      cls: 'mc-drop-overlay-text',
    });
    this.bindImageDropAndPaste();

    void this.canvasView.mountFromCode(this.options.initialCode, this.options.sourcePath);

    this.textarea.addEventListener('input', () => {
      this.scheduleRender();
    });

    // Ctrl/Cmd + S shortcut to save and close (works in both Visual and Code modes)
    this.onModalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (!this.options.startInPreviewOnly && this.options.onSave) {
          e.preventDefault();
          e.stopPropagation();
          this.saved = true;
          this.close();
        }
      }
    };
    contentEl.addEventListener('keydown', this.onModalKeyDown);

    // Initialize visual editor; auto-land in Visual for supported/empty diagrams, Code for unsupported types
    const parsed = this.visualEditor.setCode(this.options.initialCode);
    this.setEditorMode(parsed.kind === 'unsupported' ? 'code' : 'visual');

    this.applyViewMode();

    if (this.options.triggerImagePickerOnOpen && this.fileInput) {
      setTimeout(() => this.fileInput?.click(), 50);
    }
  }

  private bindImageDropAndPaste(): void {
    if (this.options.startInPreviewOnly) return;

    this.onModalPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void this.importImageFile(file);
            return;
          }
        }
      }
    };
    this.contentEl.addEventListener('paste', this.onModalPaste);

    let dragDepth = 0;
    this.contentEl.addEventListener('dragenter', (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth++;
      this.dropOverlay?.classList.remove('is-hidden');
    });
    this.contentEl.addEventListener('dragover', (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    });
    this.contentEl.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) this.dropOverlay?.classList.add('is-hidden');
    });
    this.contentEl.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      dragDepth = 0;
      this.dropOverlay?.classList.add('is-hidden');
      const file = e.dataTransfer?.files?.[0];
      if (file && (file.type.startsWith('image/') || /\.(png|jpe?g|webp|svg)$/i.test(file.name))) {
        void this.importImageFile(file);
      }
    });
  }

  private showImportStatus(
    message: string,
    variant: 'info' | 'success' | 'error',
    showSettingsBtn = false,
  ): void {
    if (!this.statusBanner) return;
    this.statusBanner.empty();
    this.statusBanner.className = `mc-import-status mc-import-status-${variant}`;
    this.statusBanner.createEl('span', { text: message, cls: 'mc-import-status-msg' });

    if (showSettingsBtn && this.options.openSettings) {
      const btn = this.statusBanner.createEl('button', {
        text: 'Open settings',
        cls: 'mc-import-status-btn',
      });
      btn.addEventListener('click', () => {
        this.options.openSettings?.();
      });
    }

    const closeBtn = this.statusBanner.createEl('button', {
      cls: 'mc-v-icon-btn',
      title: 'Dismiss',
    });
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => this.statusBanner?.classList.add('is-hidden'));
  }

  /**
   * Import a diagram image into editable Mermaid:
   *  1) Offline 0ms check for lossless embedded metadata (PNG iTXt / SVG <metadata>)
   *  2) Otherwise convert via user-configured Vision AI provider (OpenAI / Ollama / Gemini / Claude)
   */
  async importImageFile(file: Blob): Promise<void> {
    if (this.importingImage) return;
    this.importingImage = true;

    try {
      this.showImportStatus('Checking image for embedded Mermaid source...', 'info');
      const embedded = await extractEmbeddedMermaidSource(file);
      if (embedded) {
        this.applyImportedCode(embedded);
        this.showImportStatus('Restored exact Mermaid source offline (zero AI used).', 'success');
        return;
      }

      if (!this.options.getAiConfig) {
        this.showImportStatus('AI image conversion is unavailable in this context.', 'error');
        return;
      }

      const aiConfig = this.options.getAiConfig();
      this.showImportStatus(`Converting screenshot with ${aiConfig.model || aiConfig.provider}...`, 'info');
      const code = await convertImageToMermaid(file, aiConfig);
      this.applyImportedCode(code);
      this.showImportStatus('Converted screenshot to Mermaid — review and fine-tune below.', 'success');
    } catch (err) {
      if (err instanceof ImageImportError) {
        this.showImportStatus(err.message, 'error', err.code === 'NOT_CONFIGURED');
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to convert image.';
        this.showImportStatus(msg, 'error');
      }
    } finally {
      this.importingImage = false;
    }
  }

  private applyImportedCode(code: string): void {
    this.textarea.value = code;
    if (!this.splitView) {
      this.splitView = true;
      this.applyViewMode();
    }
    const parsed = this.visualEditor.setCode(code);
    this.setEditorMode(parsed.kind === 'unsupported' ? 'code' : 'visual');
    if (this.renderTimer) clearTimeout(this.renderTimer);
    void this.canvasView.updateCode(code, this.options.sourcePath);
  }

  setEditorMode(mode: EditorTabMode): void {
    this.editorMode = mode;
    if (mode === 'visual') {
      this.visualEditor.setCode(this.textarea.value);
    }

    this.leftPanel.classList.toggle('mc-mode-visual', mode === 'visual');
    this.leftPanel.classList.toggle('mc-mode-code', mode === 'code');
    this.visualTabBtn?.classList.toggle('is-active', mode === 'visual');
    this.codeTabBtn?.classList.toggle('is-active', mode === 'code');

    if (mode === 'code') {
      this.textarea.focus();
    }
  }

  private insertTemplate(code: string): void {
    const existing = this.textarea.value;
    if (!existing.trim()) {
      this.textarea.value = code;
      this.textarea.selectionStart = 0;
      this.textarea.selectionEnd = code.length;
    } else {
      const sep = existing.endsWith('\n') ? '\n' : '\n\n';
      const insertPos = existing.length + sep.length;
      this.textarea.value = existing + sep + code;
      this.textarea.selectionStart = insertPos;
      this.textarea.selectionEnd = this.textarea.value.length;
    }

    if (!this.splitView) {
      this.splitView = true;
      this.applyViewMode();
    }

    // Sync Visual editor if active (or switch to Code if template isn't visually supported)
    if (this.editorMode === 'visual') {
      const parsed = this.visualEditor.setCode(this.textarea.value);
      if (parsed.kind === 'unsupported') {
        this.setEditorMode('code');
      }
    } else {
      this.textarea.focus();
    }

    if (this.renderTimer) clearTimeout(this.renderTimer);
    void this.canvasView.updateCode(this.textarea.value, this.options.sourcePath);
  }

  private handleTabIndent(outdent: boolean): void {
    const el = this.textarea;
    const value = el.value;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const indent = '    ';

    if (!outdent && start === end) {
      el.value = value.slice(0, start) + indent + value.slice(end);
      el.selectionStart = el.selectionEnd = start + indent.length;
      this.scheduleRender();
      return;
    }

    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const selectedChunk = value.slice(lineStart, end);
    const lines = selectedChunk.split('\n');

    let firstLineDelta = 0;
    let totalDelta = 0;
    const updatedLines = lines.map((line, idx) => {
      if (!outdent) {
        totalDelta += indent.length;
        if (idx === 0) firstLineDelta = indent.length;
        return indent + line;
      }
      let removeCount = 0;
      if (line.startsWith('\t')) {
        removeCount = 1;
      } else {
        while (removeCount < indent.length && line[removeCount] === ' ') {
          removeCount++;
        }
      }
      totalDelta -= removeCount;
      if (idx === 0) firstLineDelta = -removeCount;
      return line.slice(removeCount);
    });

    el.value = value.slice(0, lineStart) + updatedLines.join('\n') + value.slice(end);
    el.selectionStart = Math.max(lineStart, start + firstLineDelta);
    el.selectionEnd = Math.max(el.selectionStart, end + totalDelta);
    this.scheduleRender();
  }

  private bindResizer(resizer: HTMLElement): void {
    resizer.addEventListener('dblclick', () => {
      this.leftPanel.setCssStyles({ flex: '1', width: '' });
      requestAnimationFrame(() => this.canvasView?.fitToCanvas());
    });

    resizer.addEventListener('mousedown', (e: MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();

      const doc = resizer.ownerDocument;
      this.resizeDoc = doc;
      this.mainEl.classList.add('resizing');

      const onMove = (ev: MouseEvent) => {
        const rect = this.mainEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        const rawPct = ((ev.clientX - rect.left) / rect.width) * 100;
        const clampedPct = Math.max(20, Math.min(80, rawPct));
        this.leftPanel.setCssStyles({ flex: 'none', width: clampedPct.toFixed(2) + '%' });
      };

      const onUp = () => {
        this.detachResizeListeners();
        this.mainEl?.classList.remove('resizing');
        requestAnimationFrame(() => this.canvasView?.fitToCanvas());
      };

      this.onResizeMove = onMove;
      this.onResizeUp = onUp;
      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('mouseup', onUp);
      doc.defaultView?.addEventListener('blur', onUp);
    });
  }

  private detachResizeListeners(): void {
    if (!this.resizeDoc) return;
    if (this.onResizeMove) this.resizeDoc.removeEventListener('mousemove', this.onResizeMove);
    if (this.onResizeUp) {
      this.resizeDoc.removeEventListener('mouseup', this.onResizeUp);
      this.resizeDoc.defaultView?.removeEventListener('blur', this.onResizeUp);
    }
    this.resizeDoc = null;
    this.onResizeMove = null;
    this.onResizeUp = null;
  }

  private scheduleRender(): void {
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => {
      const code = this.textarea.value;
      void this.canvasView.updateCode(code, this.options.sourcePath);
    }, RENDER_DEBOUNCE);
  }

  private applyViewMode(): void {
    if (!this.mainEl) return;

    if (this.splitView) {
      this.mainEl.classList.remove('preview-only');
      this.mainEl.classList.add('split-view');
    } else {
      this.mainEl.classList.remove('split-view');
      this.mainEl.classList.add('preview-only');
    }
    if (this.toggleBtn) {
      this.toggleBtn.textContent = this.splitView ? 'Preview only' : 'Split view';
    }
  }

  onClose(): void {
    this.detachResizeListeners();
    if (this.onModalKeyDown) {
      this.contentEl.removeEventListener('keydown', this.onModalKeyDown);
      this.onModalKeyDown = null;
    }
    if (this.onModalPaste) {
      this.contentEl.removeEventListener('paste', this.onModalPaste);
      this.onModalPaste = null;
    }
    if (this.saved && this.options.onSave) {
      this.options.onSave(this.textarea?.value ?? this.options.initialCode);
    }
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.canvasView?.destroy();
    this.contentEl.empty();
  }
}
