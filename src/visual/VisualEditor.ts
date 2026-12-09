import { setIcon } from 'obsidian';
import {
  VisualDocument,
  SequenceDocument,
  SequenceArrow,
  FlowchartDocument,
  FlowchartDirection,
  FlowchartNodeShape,
  FlowchartArrow,
  StateDocument,
  PieDocument,
  SEQUENCE_ARROWS,
  FLOWCHART_SHAPES,
  FLOWCHART_ARROWS,
  parseMermaidToVisual,
  serializeVisualToMermaid,
  createStarterDocument,
} from './mermaid-model';

export interface VisualEditorOptions {
  onChange: (code: string) => void;
  onSwitchToCode: () => void;
}

/**
 * Dynamic form-based editor for Mermaid diagrams.
 * Hides repetitive syntax punctuation while keeping 100% round-trip fidelity
 * with the raw Mermaid code editor.
 */
export class VisualEditor {
  private container: HTMLElement;
  private options: VisualEditorOptions;
  private doc: VisualDocument = { kind: 'empty' };

  constructor(container: HTMLElement, options: VisualEditorOptions) {
    this.container = container;
    this.options = options;
  }

  /** Parse Mermaid source and re-render the visual form */
  setCode(code: string): VisualDocument {
    this.doc = parseMermaidToVisual(code);
    this.render();
    return this.doc;
  }

  getDocument(): VisualDocument {
    return this.doc;
  }

  private emitChange(): void {
    this.options.onChange(serializeVisualToMermaid(this.doc));
  }

  private render(): void {
    this.container.empty();

    switch (this.doc.kind) {
      case 'empty':
        this.renderEmptyPicker();
        break;
      case 'unsupported':
        this.renderUnsupported(this.doc.detectedType);
        break;
      case 'sequence':
        this.renderSequence(this.doc);
        break;
      case 'flowchart':
        this.renderFlowchart(this.doc);
        break;
      case 'state':
        this.renderState(this.doc);
        break;
      case 'pie':
        this.renderPie(this.doc);
        break;
    }
  }

  // ─── Empty starter picker ─────────────────────────────────────

  private renderEmptyPicker(): void {
    const box = this.container.createDiv({ cls: 'mc-visual-empty' });
    box.createEl('div', { text: 'Start a diagram visually', cls: 'mc-visual-empty-title' });
    box.createEl('p', {
      text: 'Choose a diagram type to fill in structured fields — no Mermaid syntax required.',
      cls: 'mc-visual-empty-desc',
    });

    const grid = box.createDiv({ cls: 'mc-visual-starter-grid' });
    const starters: Array<{ kind: 'sequence' | 'flowchart' | 'state' | 'pie'; icon: string; title: string; desc: string }> = [
      { kind: 'sequence', icon: 'arrow-right-left', title: 'Sequence diagram', desc: 'Actors, services, messages, parallel & alt blocks' },
      { kind: 'flowchart', icon: 'git-branch', title: 'Flowchart', desc: 'Nodes, decision diamonds, arrows & labels' },
      { kind: 'state', icon: 'circle-dot', title: 'State diagram', desc: 'States, start/end markers & event transitions' },
      { kind: 'pie', icon: 'pie-chart', title: 'Pie chart', desc: 'Title and proportional data slices' },
    ];

    for (const s of starters) {
      const card = grid.createEl('button', { cls: 'mc-visual-starter-card' });
      const iconEl = card.createDiv({ cls: 'mc-visual-starter-icon' });
      setIcon(iconEl, s.icon);
      const textWrap = card.createDiv({ cls: 'mc-visual-starter-text' });
      textWrap.createEl('div', { text: s.title, cls: 'mc-visual-starter-name' });
      textWrap.createEl('div', { text: s.desc, cls: 'mc-visual-starter-desc' });
      card.addEventListener('click', () => {
        this.doc = createStarterDocument(s.kind);
        this.render();
        this.emitChange();
      });
    }
  }

  private renderUnsupported(detectedType: string): void {
    const box = this.container.createDiv({ cls: 'mc-visual-empty' });
    box.createEl('div', { text: `Code mode recommended for "${detectedType}"`, cls: 'mc-visual-empty-title' });
    box.createEl('p', {
      text: 'Visual form editing currently supports Sequence, Flowchart, State, and Pie diagrams. You can edit this diagram directly in Code mode with full live preview.',
      cls: 'mc-visual-empty-desc',
    });
    const btn = box.createEl('button', {
      text: 'Switch to Code mode',
      cls: 'mermaid-canvas-btn mermaid-canvas-btn-primary mc-visual-switch-btn',
    });
    btn.addEventListener('click', () => this.options.onSwitchToCode());
  }

  // ─── Sequence Diagram Form ────────────────────────────────────

  private renderSequence(doc: SequenceDocument): void {
    // Header bar
    const bar = this.container.createDiv({ cls: 'mc-visual-bar' });
    bar.createEl('span', { text: 'Sequence diagram', cls: 'mc-visual-badge' });

    const autoLabel = bar.createEl('label', { cls: 'mc-visual-check' });
    const autoCheck = autoLabel.createEl('input', { attr: { type: 'checkbox' } });
    autoCheck.checked = doc.autonumber;
    autoCheck.addEventListener('change', () => {
      doc.autonumber = autoCheck.checked;
      this.emitChange();
    });
    autoLabel.createEl('span', { text: 'Auto-number steps' });

    // Collect all known participant IDs (declared + referenced in messages)
    const knownIds = this.collectSequenceParticipantIds(doc);

    // ── Section 1: Participants & Actors ──
    const pSec = this.createSection('Participants & Actors', `${doc.participants.length}`);
    const pList = pSec.createDiv({ cls: 'mc-visual-list' });

    doc.participants.forEach((p, idx) => {
      const row = pList.createDiv({ cls: 'mc-visual-row mc-seq-participant-row' });

      const roleSel = row.createEl('select', { cls: 'dropdown mc-v-select-sm' });
      roleSel.createEl('option', { text: 'Service', value: 'participant' });
      roleSel.createEl('option', { text: 'Actor', value: 'actor' });
      roleSel.value = p.role;
      roleSel.addEventListener('change', () => {
        p.role = roleSel.value as 'participant' | 'actor';
        this.emitChange();
      });

      const idInput = row.createEl('input', {
        cls: 'mc-v-input mc-v-id',
        attr: { type: 'text', placeholder: 'ID', title: 'Short alias used in steps' },
      });
      idInput.value = p.id;
      idInput.addEventListener('input', () => {
        const oldId = p.id;
        const nextId = idInput.value.replace(/\s+/g, '_');
        p.id = nextId;
        // Keep step references in sync when renaming an alias
        if (oldId && nextId && oldId !== nextId) {
          for (const st of doc.steps) {
            if (st.type === 'message') {
              if (st.from === oldId) st.from = nextId;
              if (st.to === oldId) st.to = nextId;
            }
          }
        }
        this.emitChange();
      });
      idInput.addEventListener('change', () => this.render());

      const labelArea = row.createEl('textarea', {
        cls: 'mc-v-input mc-v-multiline',
        attr: { rows: '1', placeholder: 'Display name (Enter for line break)' },
      });
      labelArea.value = p.label;
      if (p.label.includes('\n')) labelArea.rows = 2;
      labelArea.addEventListener('input', () => {
        p.label = labelArea.value;
        labelArea.rows = p.label.includes('\n') ? Math.min(3, p.label.split('\n').length) : 1;
        this.emitChange();
      });

      this.addRowControls(row, doc.participants, idx);
    });

    const addParticipantRow = pSec.createDiv({ cls: 'mc-visual-actions' });
    this.addActionButton(addParticipantRow, 'plus', 'Add participant', () => {
      const nextNum = doc.participants.length + 1;
      doc.participants.push({ role: 'participant', id: `S${nextNum}`, label: `Service ${nextNum}` });
      this.render();
      this.emitChange();
    });

    // ── Section 2: Flow Steps ──
    const sSec = this.createSection('Interaction Flow', `${doc.steps.length}`);
    const sList = sSec.createDiv({ cls: 'mc-visual-list' });

    let depth = 0;
    doc.steps.forEach((step, idx) => {
      let visualDepth = depth;
      if (step.type === 'divider') visualDepth = Math.max(0, depth - 1);
      if (step.type === 'end') {
        depth = Math.max(0, depth - 1);
        visualDepth = depth;
      }

      const indentClass = visualDepth > 0 ? ` mc-indent-${Math.min(3, visualDepth)}` : '';

      if (step.type === 'message') {
        const row = sList.createDiv({ cls: `mc-visual-row mc-seq-msg-row${indentClass}` });
        const topLine = row.createDiv({ cls: 'mc-seq-msg-endpoints' });

        const fromSel = this.createParticipantSelect(topLine, knownIds, step.from, 'From');
        fromSel.addEventListener('change', () => {
          step.from = fromSel.value;
          this.emitChange();
        });

        const arrowSel = topLine.createEl('select', { cls: 'dropdown mc-v-arrow' });
        for (const a of SEQUENCE_ARROWS) {
          arrowSel.createEl('option', { text: a.label, value: a.value });
        }
        arrowSel.value = step.arrow;
        arrowSel.addEventListener('change', () => {
          step.arrow = arrowSel.value as SequenceArrow;
          this.emitChange();
        });

        const toSel = this.createParticipantSelect(topLine, knownIds, step.to, 'To');
        toSel.addEventListener('change', () => {
          step.to = toSel.value;
          this.emitChange();
        });

        this.addRowControls(topLine, doc.steps, idx);

        const msgArea = row.createEl('textarea', {
          cls: 'mc-v-input mc-v-multiline mc-seq-msg-text',
          attr: { rows: '1', placeholder: 'Message text (Enter for line break)' },
        });
        msgArea.value = step.text;
        if (step.text.includes('\n')) msgArea.rows = 2;
        msgArea.addEventListener('input', () => {
          step.text = msgArea.value;
          msgArea.rows = step.text.includes('\n') ? Math.min(3, step.text.split('\n').length) : 1;
          this.emitChange();
        });
      } else if (step.type === 'note') {
        const row = sList.createDiv({ cls: `mc-visual-row mc-seq-note-row${indentClass}` });
        const topLine = row.createDiv({ cls: 'mc-seq-msg-endpoints' });

        const posSel = topLine.createEl('select', { cls: 'dropdown mc-v-select-sm' });
        posSel.createEl('option', { text: 'Note over', value: 'over' });
        posSel.createEl('option', { text: 'Note right of', value: 'right of' });
        posSel.createEl('option', { text: 'Note left of', value: 'left of' });
        posSel.value = step.position;
        posSel.addEventListener('change', () => {
          step.position = posSel.value as 'over' | 'right of' | 'left of';
          this.emitChange();
        });

        const targetInput = topLine.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Target (e.g. A,B)' },
        });
        targetInput.value = step.target;
        targetInput.addEventListener('input', () => {
          step.target = targetInput.value;
          this.emitChange();
        });

        this.addRowControls(topLine, doc.steps, idx);

        const noteText = row.createEl('textarea', {
          cls: 'mc-v-input mc-v-multiline',
          attr: { rows: '1', placeholder: 'Note text' },
        });
        noteText.value = step.text;
        if (step.text.includes('\n')) noteText.rows = 2;
        noteText.addEventListener('input', () => {
          step.text = noteText.value;
          noteText.rows = step.text.includes('\n') ? Math.min(3, step.text.split('\n').length) : 1;
          this.emitChange();
        });
      } else if (step.type === 'block') {
        const row = sList.createDiv({ cls: `mc-visual-row mc-seq-block-row${indentClass}` });

        const kwSel = row.createEl('select', { cls: 'dropdown mc-v-select-sm' });
        for (const kw of ['par', 'alt', 'opt', 'loop', 'critical', 'break', 'rect']) {
          kwSel.createEl('option', { text: kw.toUpperCase(), value: kw });
        }
        kwSel.value = step.keyword;
        kwSel.addEventListener('change', () => {
          step.keyword = kwSel.value as typeof step.keyword;
          this.emitChange();
        });

        const lblInput = row.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Group title / condition' },
        });
        lblInput.value = step.label;
        lblInput.addEventListener('input', () => {
          step.label = lblInput.value;
          this.emitChange();
        });

        this.addRowControls(row, doc.steps, idx);
        depth++;
      } else if (step.type === 'divider') {
        const row = sList.createDiv({ cls: `mc-visual-row mc-seq-divider-row${indentClass}` });

        const kwSel = row.createEl('select', { cls: 'dropdown mc-v-select-sm' });
        for (const kw of ['and', 'else', 'option']) {
          kwSel.createEl('option', { text: kw.toUpperCase(), value: kw });
        }
        kwSel.value = step.keyword;
        kwSel.addEventListener('change', () => {
          step.keyword = kwSel.value as typeof step.keyword;
          this.emitChange();
        });

        const lblInput = row.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Branch label (optional)' },
        });
        lblInput.value = step.label;
        lblInput.addEventListener('input', () => {
          step.label = lblInput.value;
          this.emitChange();
        });

        this.addRowControls(row, doc.steps, idx);
      } else if (step.type === 'end') {
        const row = sList.createDiv({ cls: `mc-visual-row mc-seq-end-row${indentClass}` });
        row.createEl('span', { text: 'END', cls: 'mc-seq-end-tag' });
        row.createDiv({ cls: 'mc-v-spacer' });
        this.addRowControls(row, doc.steps, idx);
      } else {
        const row = sList.createDiv({ cls: `mc-visual-row mc-raw-row${indentClass}` });
        row.createEl('span', { text: 'RAW', cls: 'mc-raw-tag' });
        const rawInput = row.createEl('input', {
          cls: 'mc-v-input mc-v-mono',
          attr: { type: 'text', placeholder: 'Raw Mermaid line' },
        });
        rawInput.value = step.text;
        rawInput.addEventListener('input', () => {
          step.text = rawInput.value;
          this.emitChange();
        });
        this.addRowControls(row, doc.steps, idx);
      }
    });

    // Quick add buttons for sequence steps
    const stepActions = sSec.createDiv({ cls: 'mc-visual-actions' });
    const defaultFrom = knownIds[0] || 'A';
    const defaultTo = knownIds[1] || knownIds[0] || 'B';

    this.addActionButton(stepActions, 'plus', 'Message', () => {
      doc.steps.push({ type: 'message', from: defaultFrom, arrow: '->>', to: defaultTo, text: 'New message' });
      this.render();
      this.emitChange();
    });
    this.addActionButton(stepActions, 'sticky-note', 'Note', () => {
      doc.steps.push({ type: 'note', position: 'over', target: defaultFrom, text: 'Note text' });
      this.render();
      this.emitChange();
    });
    this.addActionButton(stepActions, 'layers', 'Group (par/alt)', () => {
      doc.steps.push(
        { type: 'block', keyword: 'par', label: 'Parallel tasks' },
        { type: 'message', from: defaultFrom, arrow: '->>', to: defaultTo, text: 'Task 1' },
        { type: 'end' },
      );
      this.render();
      this.emitChange();
    });
    this.addActionButton(stepActions, 'split', 'Branch (and/else)', () => {
      doc.steps.push({ type: 'divider', keyword: 'and', label: '' });
      this.render();
      this.emitChange();
    });
  }

  private collectSequenceParticipantIds(doc: SequenceDocument): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    const add = (id: string) => {
      const clean = id.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        ids.push(clean);
      }
    };
    for (const p of doc.participants) add(p.id);
    for (const s of doc.steps) {
      if (s.type === 'message') {
        add(s.from);
        add(s.to);
      }
    }
    return ids;
  }

  private createParticipantSelect(
    parent: HTMLElement,
    ids: string[],
    current: string,
    ariaLabel: string,
  ): HTMLSelectElement {
    const sel = parent.createEl('select', {
      cls: 'dropdown mc-v-participant-select',
      attr: { 'aria-label': ariaLabel },
    });
    const list = ids.includes(current) || !current ? ids : [current, ...ids];
    for (const id of list) {
      sel.createEl('option', { text: id, value: id });
    }
    if (current) sel.value = current;
    return sel;
  }

  // ─── Flowchart Form ───────────────────────────────────────────

  private renderFlowchart(doc: FlowchartDocument): void {
    const bar = this.container.createDiv({ cls: 'mc-visual-bar' });
    bar.createEl('span', { text: 'Flowchart', cls: 'mc-visual-badge' });

    const dirWrap = bar.createDiv({ cls: 'mc-visual-inline-field' });
    dirWrap.createEl('span', { text: 'Direction', cls: 'mc-visual-muted' });
    const dirSel = dirWrap.createEl('select', { cls: 'dropdown mc-v-select-sm' });
    const dirs: Array<[FlowchartDirection, string]> = [
      ['TD', 'Top → Down (TD)'],
      ['LR', 'Left → Right (LR)'],
      ['BT', 'Bottom → Top (BT)'],
      ['RL', 'Right → Left (RL)'],
    ];
    for (const [val, label] of dirs) {
      dirSel.createEl('option', { text: label, value: val });
    }
    dirSel.value = doc.direction === 'TB' ? 'TD' : doc.direction;
    dirSel.addEventListener('change', () => {
      doc.direction = dirSel.value as FlowchartDirection;
      this.emitChange();
    });

    // ── Nodes section ──
    const nSec = this.createSection('Nodes', `${doc.nodes.length}`);
    const nList = nSec.createDiv({ cls: 'mc-visual-list' });

    doc.nodes.forEach((node, idx) => {
      const row = nList.createDiv({ cls: 'mc-visual-row mc-flow-node-row' });

      const idInput = row.createEl('input', {
        cls: 'mc-v-input mc-v-id',
        attr: { type: 'text', placeholder: 'ID' },
      });
      idInput.value = node.id;
      idInput.addEventListener('input', () => {
        const oldId = node.id;
        const nextId = idInput.value.replace(/[^A-Za-z0-9_-]/g, '');
        node.id = nextId;
        if (oldId && nextId && oldId !== nextId) {
          for (const it of doc.items) {
            if (it.type === 'edge') {
              if (it.from === oldId) it.from = nextId;
              if (it.to === oldId) it.to = nextId;
            }
          }
        }
        this.emitChange();
      });
      idInput.addEventListener('change', () => this.render());

      const shapeSel = row.createEl('select', { cls: 'dropdown mc-v-select-sm' });
      for (const sh of FLOWCHART_SHAPES) {
        shapeSel.createEl('option', { text: sh.label, value: sh.value });
      }
      shapeSel.value = node.shape;
      shapeSel.addEventListener('change', () => {
        node.shape = shapeSel.value as FlowchartNodeShape;
        this.emitChange();
      });

      const lblInput = row.createEl('input', {
        cls: 'mc-v-input',
        attr: { type: 'text', placeholder: 'Node label' },
      });
      lblInput.value = node.label;
      lblInput.addEventListener('input', () => {
        node.label = lblInput.value;
        this.emitChange();
      });

      this.addRowControls(row, doc.nodes, idx);
    });

    const nodeActions = nSec.createDiv({ cls: 'mc-visual-actions' });
    this.addActionButton(nodeActions, 'plus', 'Add node', () => {
      const existing = new Set(doc.nodes.map((n) => n.id));
      let code = 65; // 'A'
      let id = 'A';
      while (existing.has(id)) {
        code++;
        id = code <= 90 ? String.fromCharCode(code) : `N${doc.nodes.length + 1}`;
      }
      doc.nodes.push({ id, shape: 'rect', label: `Step ${id}` });
      this.render();
      this.emitChange();
    });

    // ── Connections section ──
    const eSec = this.createSection('Connections', `${doc.items.length}`);
    const eList = eSec.createDiv({ cls: 'mc-visual-list' });
    const nodeIds = doc.nodes.map((n) => n.id).filter(Boolean);

    let depth = 0;
    doc.items.forEach((item, idx) => {
      let visualDepth = depth;
      if (item.type === 'end') {
        depth = Math.max(0, depth - 1);
        visualDepth = depth;
      }
      const indentClass = visualDepth > 0 ? ` mc-indent-${Math.min(3, visualDepth)}` : '';

      if (item.type === 'edge') {
        const row = eList.createDiv({ cls: `mc-visual-row mc-flow-edge-row${indentClass}` });
        const topLine = row.createDiv({ cls: 'mc-seq-msg-endpoints' });

        const fromSel = this.createParticipantSelect(topLine, nodeIds, item.from, 'From node');
        fromSel.addEventListener('change', () => {
          item.from = fromSel.value;
          this.emitChange();
        });

        const arrowSel = topLine.createEl('select', { cls: 'dropdown mc-v-arrow' });
        for (const a of FLOWCHART_ARROWS) {
          arrowSel.createEl('option', { text: a.label, value: a.value });
        }
        arrowSel.value = item.arrow;
        arrowSel.addEventListener('change', () => {
          item.arrow = arrowSel.value as FlowchartArrow;
          this.emitChange();
        });

        const toSel = this.createParticipantSelect(topLine, nodeIds, item.to, 'To node');
        toSel.addEventListener('change', () => {
          item.to = toSel.value;
          this.emitChange();
        });

        this.addRowControls(topLine, doc.items, idx);

        const lblInput = row.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Edge label (optional)' },
        });
        lblInput.value = item.label;
        lblInput.addEventListener('input', () => {
          item.label = lblInput.value;
          this.emitChange();
        });
      } else if (item.type === 'subgraph') {
        const row = eList.createDiv({ cls: `mc-visual-row mc-seq-block-row${indentClass}` });
        row.createEl('span', { text: 'SUBGRAPH', cls: 'mc-seq-end-tag' });
        const hInput = row.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Subgraph title' },
        });
        hInput.value = item.header;
        hInput.addEventListener('input', () => {
          item.header = hInput.value;
          this.emitChange();
        });
        this.addRowControls(row, doc.items, idx);
        depth++;
      } else if (item.type === 'end') {
        const row = eList.createDiv({ cls: `mc-visual-row mc-seq-end-row${indentClass}` });
        row.createEl('span', { text: 'END', cls: 'mc-seq-end-tag' });
        row.createDiv({ cls: 'mc-v-spacer' });
        this.addRowControls(row, doc.items, idx);
      } else {
        const row = eList.createDiv({ cls: `mc-visual-row mc-raw-row${indentClass}` });
        row.createEl('span', { text: 'RAW', cls: 'mc-raw-tag' });
        const rawInput = row.createEl('input', {
          cls: 'mc-v-input mc-v-mono',
          attr: { type: 'text' },
        });
        rawInput.value = item.text;
        rawInput.addEventListener('input', () => {
          item.text = rawInput.value;
          this.emitChange();
        });
        this.addRowControls(row, doc.items, idx);
      }
    });

    const edgeActions = eSec.createDiv({ cls: 'mc-visual-actions' });
    this.addActionButton(edgeActions, 'plus', 'Add connection', () => {
      const from = nodeIds[0] || 'A';
      const to = nodeIds[1] || nodeIds[0] || 'B';
      doc.items.push({ type: 'edge', from, arrow: '-->', label: '', to });
      this.render();
      this.emitChange();
    });
    this.addActionButton(edgeActions, 'layers', 'Subgraph', () => {
      const from = nodeIds[0] || 'A';
      const to = nodeIds[1] || from;
      doc.items.push(
        { type: 'subgraph', header: 'Group' },
        { type: 'edge', from, arrow: '-->', label: '', to },
        { type: 'end' },
      );
      this.render();
      this.emitChange();
    });
  }

  // ─── State Diagram Form ───────────────────────────────────────

  private renderState(doc: StateDocument): void {
    const bar = this.container.createDiv({ cls: 'mc-visual-bar' });
    bar.createEl('span', { text: 'State diagram', cls: 'mc-visual-badge' });
    bar.createEl('span', { text: 'Use [*] for start or end state', cls: 'mc-visual-muted' });

    const sec = this.createSection('Transitions', `${doc.items.length}`);
    const list = sec.createDiv({ cls: 'mc-visual-list' });

    doc.items.forEach((item, idx) => {
      if (item.type === 'transition') {
        const row = list.createDiv({ cls: 'mc-visual-row mc-state-row' });
        const topLine = row.createDiv({ cls: 'mc-seq-msg-endpoints' });

        const fromInput = topLine.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'From (or [*])' },
        });
        fromInput.value = item.from;
        fromInput.addEventListener('input', () => {
          item.from = fromInput.value;
          this.emitChange();
        });

        topLine.createEl('span', { text: '→', cls: 'mc-visual-arrow-glyph' });

        const toInput = topLine.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'To (or [*])' },
        });
        toInput.value = item.to;
        toInput.addEventListener('input', () => {
          item.to = toInput.value;
          this.emitChange();
        });

        this.addRowControls(topLine, doc.items, idx);

        const lblInput = row.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'Event / trigger label (optional)' },
        });
        lblInput.value = item.label;
        lblInput.addEventListener('input', () => {
          item.label = lblInput.value;
          this.emitChange();
        });
      } else if (item.type === 'description') {
        const row = list.createDiv({ cls: 'mc-visual-row mc-seq-note-row' });
        const topLine = row.createDiv({ cls: 'mc-seq-msg-endpoints' });
        const stInput = topLine.createEl('input', {
          cls: 'mc-v-input mc-v-id',
          attr: { type: 'text', placeholder: 'State' },
        });
        stInput.value = item.state;
        stInput.addEventListener('input', () => {
          item.state = stInput.value;
          this.emitChange();
        });
        const descInput = topLine.createEl('input', {
          cls: 'mc-v-input',
          attr: { type: 'text', placeholder: 'State description' },
        });
        descInput.value = item.text;
        descInput.addEventListener('input', () => {
          item.text = descInput.value;
          this.emitChange();
        });
        this.addRowControls(topLine, doc.items, idx);
      } else {
        const row = list.createDiv({ cls: 'mc-visual-row mc-raw-row' });
        row.createEl('span', { text: 'RAW', cls: 'mc-raw-tag' });
        const rawInput = row.createEl('input', { cls: 'mc-v-input mc-v-mono', attr: { type: 'text' } });
        rawInput.value = item.text;
        rawInput.addEventListener('input', () => {
          item.text = rawInput.value;
          this.emitChange();
        });
        this.addRowControls(row, doc.items, idx);
      }
    });

    const actions = sec.createDiv({ cls: 'mc-visual-actions' });
    this.addActionButton(actions, 'plus', 'Add transition', () => {
      doc.items.push({ type: 'transition', from: 'StateA', to: 'StateB', label: 'event' });
      this.render();
      this.emitChange();
    });
  }

  // ─── Pie Chart Form ───────────────────────────────────────────

  private renderPie(doc: PieDocument): void {
    const bar = this.container.createDiv({ cls: 'mc-visual-bar' });
    bar.createEl('span', { text: 'Pie chart', cls: 'mc-visual-badge' });

    const showLabel = bar.createEl('label', { cls: 'mc-visual-check' });
    const showCheck = showLabel.createEl('input', { attr: { type: 'checkbox' } });
    showCheck.checked = doc.showData;
    showCheck.addEventListener('change', () => {
      doc.showData = showCheck.checked;
      this.emitChange();
    });
    showLabel.createEl('span', { text: 'Show values' });

    const titleSec = this.createSection('Title', '');
    const titleInput = titleSec.createEl('input', {
      cls: 'mc-v-input',
      attr: { type: 'text', placeholder: 'Chart title (optional)' },
    });
    titleInput.value = doc.title;
    titleInput.addEventListener('input', () => {
      doc.title = titleInput.value;
      this.emitChange();
    });

    const sliceSec = this.createSection('Slices', `${doc.slices.length}`);
    const list = sliceSec.createDiv({ cls: 'mc-visual-list' });

    doc.slices.forEach((slice, idx) => {
      const row = list.createDiv({ cls: 'mc-visual-row mc-pie-row' });

      const lblInput = row.createEl('input', {
        cls: 'mc-v-input',
        attr: { type: 'text', placeholder: 'Label' },
      });
      lblInput.value = slice.label;
      lblInput.addEventListener('input', () => {
        slice.label = lblInput.value;
        this.emitChange();
      });

      const valInput = row.createEl('input', {
        cls: 'mc-v-input mc-v-num',
        attr: { type: 'number', min: '0', step: 'any', placeholder: 'Value' },
      });
      valInput.value = slice.value;
      valInput.addEventListener('input', () => {
        slice.value = valInput.value;
        this.emitChange();
      });

      this.addRowControls(row, doc.slices, idx);
    });

    const actions = sliceSec.createDiv({ cls: 'mc-visual-actions' });
    this.addActionButton(actions, 'plus', 'Add slice', () => {
      doc.slices.push({ label: `Item ${doc.slices.length + 1}`, value: '10' });
      this.render();
      this.emitChange();
    });
  }

  // ─── Shared UI Builders ───────────────────────────────────────

  private createSection(title: string, count: string): HTMLElement {
    const sec = this.container.createDiv({ cls: 'mc-visual-section' });
    const head = sec.createDiv({ cls: 'mc-visual-section-head' });
    head.createEl('span', { text: title, cls: 'mc-visual-section-title' });
    if (count) head.createEl('span', { text: count, cls: 'mc-visual-section-count' });
    return sec;
  }

  private addRowControls<T>(row: HTMLElement, arr: T[], idx: number): void {
    const ctrls = row.createDiv({ cls: 'mc-v-row-ctrls' });

    const mkBtn = (icon: string, title: string, disabled: boolean, onClick: () => void) => {
      const btn = ctrls.createEl('button', { cls: 'mc-v-icon-btn', title });
      setIcon(btn, icon);
      if (disabled) btn.disabled = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        onClick();
      });
    };

    mkBtn('chevron-up', 'Move up', idx === 0, () => {
      if (idx <= 0) return;
      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      this.render();
      this.emitChange();
    });

    mkBtn('chevron-down', 'Move down', idx === arr.length - 1, () => {
      if (idx >= arr.length - 1) return;
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      this.render();
      this.emitChange();
    });

    mkBtn('x', 'Remove', false, () => {
      arr.splice(idx, 1);
      this.render();
      this.emitChange();
    });
  }

  private addActionButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
    const btn = parent.createEl('button', { cls: 'mc-v-add-btn' });
    const iconSpan = btn.createEl('span', { cls: 'mc-v-add-icon' });
    setIcon(iconSpan, icon);
    btn.createEl('span', { text: label });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      onClick();
    });
  }
}
