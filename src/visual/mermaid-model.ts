/**
 * Lossless bidirectional parser & serializer between Mermaid text and
 * structured visual form models for SplitModal's Visual editor.
 *
 * Supported diagram families:
 *  - sequenceDiagram (participants, actors, messages, notes, par/alt/opt/loop/and/else/end, autonumber, raw lines)
 *  - flowchart / graph (direction, nodes with shapes, edges with styles/labels, subgraph/end, raw lines)
 *  - stateDiagram / stateDiagram-v2 (transitions, state descriptions, raw lines)
 *  - pie (title, showData, slices, raw lines)
 *
 * Any unrecognized directive or advanced line is preserved verbatim as a `raw` item
 * so round-tripping Visual <-> Code never drops user content.
 */

export type SequenceArrow = '->>' | '-->>' | '->' | '-->' | '-x' | '--x' | '-)' | '--)' ;

export interface SequenceParticipant {
  role: 'participant' | 'actor';
  id: string;
  label: string; // multiline text (serialized as <br/>)
}

export type SequenceStep =
  | {
      type: 'message';
      from: string;
      arrow: SequenceArrow;
      activateMod?: '+' | '-';
      to: string;
      text: string;
    }
  | {
      type: 'note';
      position: 'over' | 'right of' | 'left of';
      target: string;
      text: string;
    }
  | {
      type: 'block';
      keyword: 'par' | 'alt' | 'opt' | 'loop' | 'critical' | 'break' | 'rect';
      label: string;
    }
  | {
      type: 'divider';
      keyword: 'and' | 'else' | 'option';
      label: string;
    }
  | { type: 'end' }
  | { type: 'raw'; text: string };

export interface SequenceDocument {
  kind: 'sequence';
  autonumber: boolean;
  participants: SequenceParticipant[];
  steps: SequenceStep[];
}

export type FlowchartDirection = 'TD' | 'TB' | 'LR' | 'RL' | 'BT';
export type FlowchartNodeShape =
  | 'rect'
  | 'round'
  | 'stadium'
  | 'diamond'
  | 'circle'
  | 'database'
  | 'subroutine'
  | 'hexagon';
export type FlowchartArrow = '-->' | '-.->' | '==>' | '---' | '<-->';

export interface FlowchartNode {
  id: string;
  shape: FlowchartNodeShape;
  label: string;
}

export type FlowchartItem =
  | {
      type: 'edge';
      from: string;
      arrow: FlowchartArrow;
      label: string;
      to: string;
    }
  | { type: 'subgraph'; header: string }
  | { type: 'end' }
  | { type: 'raw'; text: string };

export interface FlowchartDocument {
  kind: 'flowchart';
  keyword: 'flowchart' | 'graph';
  direction: FlowchartDirection;
  nodes: FlowchartNode[];
  items: FlowchartItem[];
}

export type StateItem =
  | { type: 'transition'; from: string; to: string; label: string }
  | { type: 'description'; state: string; text: string }
  | { type: 'raw'; text: string };

export interface StateDocument {
  kind: 'state';
  header: 'stateDiagram-v2' | 'stateDiagram';
  items: StateItem[];
}

export interface PieSlice {
  label: string;
  value: string;
}

export interface PieDocument {
  kind: 'pie';
  showData: boolean;
  title: string;
  slices: PieSlice[];
  rawLines: string[];
}

export interface EmptyDocument {
  kind: 'empty';
}

export interface UnsupportedDocument {
  kind: 'unsupported';
  detectedType: string;
  rawCode: string;
}

export type VisualDocument =
  | SequenceDocument
  | FlowchartDocument
  | StateDocument
  | PieDocument
  | EmptyDocument
  | UnsupportedDocument;

export const SEQUENCE_ARROWS: readonly { value: SequenceArrow; label: string }[] = [
  { value: '->>', label: 'Solid arrow (->>)' },
  { value: '-->>', label: 'Dashed reply (-->>)' },
  { value: '->', label: 'Solid line (->)' },
  { value: '-->', label: 'Dashed line (-->)' },
  { value: '-)', label: 'Async (-))' },
  { value: '--)', label: 'Dashed async (--))' },
  { value: '-x', label: 'Cross (-x)' },
  { value: '--x', label: 'Dashed cross (--x)' },
];

export const FLOWCHART_SHAPES: readonly { value: FlowchartNodeShape; label: string }[] = [
  { value: 'rect', label: 'Rectangle [ ]' },
  { value: 'round', label: 'Rounded ( )' },
  { value: 'diamond', label: 'Decision { }' },
  { value: 'stadium', label: 'Stadium ([ ])' },
  { value: 'circle', label: 'Circle (( ))' },
  { value: 'database', label: 'Database [( )]' },
  { value: 'subroutine', label: 'Subroutine [[ ]]' },
  { value: 'hexagon', label: 'Hexagon {{ }}' },
];

export const FLOWCHART_ARROWS: readonly { value: FlowchartArrow; label: string }[] = [
  { value: '-->', label: 'Solid (-->)' },
  { value: '-.->', label: 'Dashed (-.->)' },
  { value: '==>', label: 'Thick (==>)' },
  { value: '---', label: 'Line (---)' },
  { value: '<-->', label: 'Bidirectional (<-->)' },
];

function brToNewline(s: string): string {
  return s.replace(/<br\s*\/?>/gi, '\n');
}

function newlineToBr(s: string): string {
  return s.replace(/\r?\n/g, '<br/>');
}

// ─── Main entry points ─────────────────────────────────────────

export function parseMermaidToVisual(code: string): VisualDocument {
  const trimmed = code.trim();
  if (!trimmed) return { kind: 'empty' };

  const rawLines = code.replace(/\r\n/g, '\n').split('\n');
  let headerIdx = -1;
  for (let i = 0; i < rawLines.length; i++) {
    const t = rawLines[i].trim();
    if (!t || t.startsWith('%%')) continue;
    headerIdx = i;
    break;
  }
  if (headerIdx === -1) {
    return { kind: 'unsupported', detectedType: 'custom', rawCode: code };
  }

  const headerLine = rawLines[headerIdx].trim();

  if (/^sequenceDiagram\b/.test(headerLine)) {
    return parseSequence(rawLines, headerIdx);
  }
  if (/^(flowchart|graph)\b/.test(headerLine)) {
    return parseFlowchart(rawLines, headerIdx);
  }
  if (/^stateDiagram(?:-v2)?\b/.test(headerLine)) {
    return parseState(rawLines, headerIdx);
  }
  if (/^pie\b/.test(headerLine)) {
    return parsePie(rawLines, headerIdx);
  }

  const firstWord = headerLine.split(/\s+/)[0] || 'diagram';
  return { kind: 'unsupported', detectedType: firstWord, rawCode: code };
}

export function serializeVisualToMermaid(doc: VisualDocument): string {
  switch (doc.kind) {
    case 'empty':
      return '';
    case 'unsupported':
      return doc.rawCode;
    case 'sequence':
      return serializeSequence(doc);
    case 'flowchart':
      return serializeFlowchart(doc);
    case 'state':
      return serializeState(doc);
    case 'pie':
      return serializePie(doc);
  }
}

export function createStarterDocument(kind: 'sequence' | 'flowchart' | 'state' | 'pie'): VisualDocument {
  switch (kind) {
    case 'sequence':
      return {
        kind: 'sequence',
        autonumber: true,
        participants: [
          { role: 'actor', id: 'U', label: 'User' },
          { role: 'participant', id: 'API', label: 'API Server' },
          { role: 'participant', id: 'DB', label: 'Database' },
        ],
        steps: [
          { type: 'message', from: 'U', arrow: '->>', to: 'API', text: 'Send request' },
          { type: 'message', from: 'API', arrow: '->>', to: 'DB', text: 'Query data' },
          { type: 'message', from: 'DB', arrow: '-->>', to: 'API', text: 'Return result' },
          { type: 'message', from: 'API', arrow: '-->>', to: 'U', text: 'Render response' },
        ],
      };
    case 'flowchart':
      return {
        kind: 'flowchart',
        keyword: 'flowchart',
        direction: 'TD',
        nodes: [
          { id: 'A', shape: 'stadium', label: 'Start' },
          { id: 'B', shape: 'diamond', label: 'Condition?' },
          { id: 'C', shape: 'rect', label: 'Process A' },
          { id: 'D', shape: 'rect', label: 'Process B' },
          { id: 'E', shape: 'stadium', label: 'End' },
        ],
        items: [
          { type: 'edge', from: 'A', arrow: '-->', label: '', to: 'B' },
          { type: 'edge', from: 'B', arrow: '-->', label: 'Yes', to: 'C' },
          { type: 'edge', from: 'B', arrow: '-->', label: 'No', to: 'D' },
          { type: 'edge', from: 'C', arrow: '-->', label: '', to: 'E' },
          { type: 'edge', from: 'D', arrow: '-->', label: '', to: 'E' },
        ],
      };
    case 'state':
      return {
        kind: 'state',
        header: 'stateDiagram-v2',
        items: [
          { type: 'transition', from: '[*]', to: 'Idle', label: '' },
          { type: 'transition', from: 'Idle', to: 'Loading', label: 'fetch' },
          { type: 'transition', from: 'Loading', to: 'Success', label: 'ok' },
          { type: 'transition', from: 'Loading', to: 'Error', label: 'fail' },
          { type: 'transition', from: 'Error', to: 'Idle', label: 'retry' },
          { type: 'transition', from: 'Success', to: '[*]', label: '' },
        ],
      };
    case 'pie':
      return {
        kind: 'pie',
        showData: true,
        title: 'Time Distribution',
        slices: [
          { label: 'Coding', value: '45' },
          { label: 'Review', value: '25' },
          { label: 'Planning', value: '20' },
          { label: 'Docs', value: '10' },
        ],
        rawLines: [],
      };
  }
}

// ─── Sequence Diagram Parser & Serializer ──────────────────────

const SEQ_MSG_RE = /^([^\s:]+?)\s*(-->>|->>|-->|->|--x|-x|--\)|-\))(\+|-)?\s*([^\s:]+)\s*:\s*(.*)$/;
const SEQ_NOTE_RE = /^Note\s+(over|right of|left of)\s+([^:]+)\s*:\s*(.*)$/i;
const SEQ_PARTICIPANT_RE = /^(participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/;
const SEQ_BLOCK_RE = /^(par|alt|opt|loop|critical|break|rect)(?:\s+(.*))?$/;
const SEQ_DIVIDER_RE = /^(and|else|option)(?:\s+(.*))?$/;

function parseSequence(lines: string[], headerIdx: number): SequenceDocument {
  let autonumber = false;
  const participants: SequenceParticipant[] = [];
  const steps: SequenceStep[] = [];

  // Preserve leading comments/directives before sequenceDiagram if any
  for (let i = 0; i < headerIdx; i++) {
    const t = lines[i].trim();
    if (t) steps.push({ type: 'raw', text: t });
  }

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;

    if (t === 'autonumber') {
      autonumber = true;
      continue;
    }

    const pm = t.match(SEQ_PARTICIPANT_RE);
    if (pm) {
      const role = pm[1] as 'participant' | 'actor';
      const id = pm[2];
      const label = pm[3] ? brToNewline(pm[3].trim()) : id;
      participants.push({ role, id, label });
      continue;
    }

    const nm = t.match(SEQ_NOTE_RE);
    if (nm) {
      const posRaw = nm[1].toLowerCase();
      const position: 'over' | 'right of' | 'left of' =
        posRaw === 'right of' ? 'right of' : posRaw === 'left of' ? 'left of' : 'over';
      steps.push({
        type: 'note',
        position,
        target: nm[2].trim(),
        text: brToNewline(nm[3].trim()),
      });
      continue;
    }

    const bm = t.match(SEQ_BLOCK_RE);
    if (bm) {
      steps.push({
        type: 'block',
        keyword: bm[1] as 'par' | 'alt' | 'opt' | 'loop' | 'critical' | 'break' | 'rect',
        label: (bm[2] ?? '').trim(),
      });
      continue;
    }

    const dm = t.match(SEQ_DIVIDER_RE);
    if (dm) {
      steps.push({
        type: 'divider',
        keyword: dm[1] as 'and' | 'else' | 'option',
        label: (dm[2] ?? '').trim(),
      });
      continue;
    }

    if (t === 'end') {
      steps.push({ type: 'end' });
      continue;
    }

    const mm = t.match(SEQ_MSG_RE);
    if (mm) {
      steps.push({
        type: 'message',
        from: mm[1].trim(),
        arrow: mm[2] as SequenceArrow,
        activateMod: (mm[3] === '+' || mm[3] === '-') ? mm[3] : undefined,
        to: mm[4].trim(),
        text: brToNewline(mm[5].trim()),
      });
      continue;
    }

    steps.push({ type: 'raw', text: t });
  }

  return { kind: 'sequence', autonumber, participants, steps };
}

function serializeSequence(doc: SequenceDocument): string {
  const out: string[] = ['sequenceDiagram'];
  if (doc.autonumber) out.push('    autonumber');

  for (const p of doc.participants) {
    const id = p.id.trim();
    if (!id) continue;
    const rawLabel = newlineToBr(p.label.trim());
    if (rawLabel && rawLabel !== id) {
      out.push(`    ${p.role} ${id} as ${rawLabel}`);
    } else {
      out.push(`    ${p.role} ${id}`);
    }
  }

  if (doc.participants.length > 0 && doc.steps.length > 0) {
    out.push('');
  }

  let depth = 1;
  for (const step of doc.steps) {
    if (step.type === 'divider') {
      const pad = '    '.repeat(Math.max(1, depth - 1));
      out.push(step.label ? `${pad}${step.keyword} ${step.label}` : `${pad}${step.keyword}`);
      continue;
    }
    if (step.type === 'end') {
      depth = Math.max(1, depth - 1);
      const pad = '    '.repeat(depth);
      out.push(`${pad}end`);
      continue;
    }

    const pad = '    '.repeat(depth);
    switch (step.type) {
      case 'block':
        out.push(step.label ? `${pad}${step.keyword} ${step.label}` : `${pad}${step.keyword}`);
        depth++;
        break;
      case 'message': {
        const from = step.from.trim() || 'A';
        const to = step.to.trim() || 'B';
        const mod = step.activateMod ?? '';
        const text = newlineToBr(step.text);
        out.push(`${pad}${from}${step.arrow}${mod}${to}: ${text}`);
        break;
      }
      case 'note': {
        const target = step.target.trim() || 'A';
        const text = newlineToBr(step.text);
        out.push(`${pad}Note ${step.position} ${target}: ${text}`);
        break;
      }
      case 'raw':
        if (step.text.trim()) out.push(`${pad}${step.text.trim()}`);
        break;
    }
  }

  return out.join('\n');
}

// ─── Flowchart Parser & Serializer ─────────────────────────────

interface ParsedNodeRef {
  id: string;
  shape?: FlowchartNodeShape;
  label?: string;
}

function parseNodeToken(token: string): ParsedNodeRef | null {
  const s = token.trim();
  if (!s) return null;

  const patterns: Array<[FlowchartNodeShape, RegExp]> = [
    ['stadium', /^([A-Za-z0-9_-]+)\(\[([\s\S]*)\]\)$/],
    ['database', /^([A-Za-z0-9_-]+)\[\(([\s\S]*)\)\]$/],
    ['subroutine', /^([A-Za-z0-9_-]+)\[\[([\s\S]*)\]\]$/],
    ['circle', /^([A-Za-z0-9_-]+)\(\(([\s\S]*)\)\)$/],
    ['hexagon', /^([A-Za-z0-9_-]+)\{\{([\s\S]*)\}\}$/],
    ['rect', /^([A-Za-z0-9_-]+)\[([\s\S]*)\]$/],
    ['round', /^([A-Za-z0-9_-]+)\(([\s\S]*)\)$/],
    ['diamond', /^([A-Za-z0-9_-]+)\{([\s\S]*)\}$/],
  ];

  for (const [shape, re] of patterns) {
    const m = s.match(re);
    if (m) {
      let label = m[2].trim();
      if (label.startsWith('"') && label.endsWith('"') && label.length >= 2) {
        label = label.slice(1, -1);
      }
      return { id: m[1], shape, label: brToNewline(label) };
    }
  }

  const plain = s.match(/^([A-Za-z0-9_-]+)$/);
  if (plain) return { id: plain[1] };

  return null;
}

function formatNodeDeclaration(node: FlowchartNode): string {
  const id = node.id.trim() || 'N';
  const rawLabel = newlineToBr(node.label.trim() || id);
  // Quote labels containing special Mermaid delimiter characters
  const needsQuote = /[\[\](){}|"<>]/.test(rawLabel) && !rawLabel.includes('<br/>');
  const label = needsQuote ? `"${rawLabel.replace(/"/g, '&quot;')}"` : rawLabel;

  switch (node.shape) {
    case 'round': return `${id}(${label})`;
    case 'stadium': return `${id}([${label}])`;
    case 'diamond': return `${id}{${label}}`;
    case 'circle': return `${id}((${label}))`;
    case 'database': return `${id}[(${label})]`;
    case 'subroutine': return `${id}[[${label}]]`;
    case 'hexagon': return `${id}{{${label}}}`;
    case 'rect':
    default:
      return `${id}[${label}]`;
  }
}

// Match single-hop flowchart edge: LeftExpr <arrow> (|label|)? RightExpr
const FLOW_EDGE_RE =
  /^(.+?)\s*(<-->|-\.->|==>|-->|---)\s*(?:\|([^|]*)\|\s*)?(.+)$/;
// Match inline text-on-arrow forms: A -- label --> B  or  A -. label .-> B  or  A == label ==> B
const FLOW_INLINE_EDGE_RE =
  /^(.+?)\s*(?:--\s+(.+?)\s+(-->)|-\.\s+(.+?)\s+(\.->)|==\s+(.+?)\s+(==>))\s*(.+)$/;

function parseFlowchart(lines: string[], headerIdx: number): FlowchartDocument {
  const headerParts = lines[headerIdx].trim().split(/\s+/);
  const keyword: 'flowchart' | 'graph' = headerParts[0] === 'graph' ? 'graph' : 'flowchart';
  const rawDir = (headerParts[1] || 'TD').toUpperCase();
  const direction: FlowchartDirection =
    rawDir === 'LR' || rawDir === 'RL' || rawDir === 'BT' || rawDir === 'TB' || rawDir === 'TD'
      ? rawDir
      : 'TD';

  const nodeMap = new Map<string, FlowchartNode>();
  const nodes: FlowchartNode[] = [];
  const items: FlowchartItem[] = [];

  const registerNode = (ref: ParsedNodeRef) => {
    const existing = nodeMap.get(ref.id);
    if (!existing) {
      const node: FlowchartNode = {
        id: ref.id,
        shape: ref.shape ?? 'rect',
        label: ref.label ?? ref.id,
      };
      nodeMap.set(ref.id, node);
      nodes.push(node);
    } else if (ref.shape && ref.label !== undefined && existing.label === existing.id && existing.shape === 'rect') {
      existing.shape = ref.shape;
      existing.label = ref.label;
    }
  };

  for (let i = 0; i < headerIdx; i++) {
    const t = lines[i].trim();
    if (t) items.push({ type: 'raw', text: t });
  }

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;

    if (/^subgraph\b/.test(t)) {
      items.push({ type: 'subgraph', header: t.slice('subgraph'.length).trim() });
      continue;
    }
    if (t === 'end') {
      items.push({ type: 'end' });
      continue;
    }
    if (/^(style|classDef|class|linkStyle|click|direction|%%)\b/.test(t)) {
      items.push({ type: 'raw', text: t });
      continue;
    }

    // Try inline label edge first (`A -- yes --> B`)
    const inlineMatch = t.match(FLOW_INLINE_EDGE_RE);
    if (inlineMatch) {
      const leftRef = parseNodeToken(inlineMatch[1]);
      const rightRef = parseNodeToken(inlineMatch[8]);
      if (leftRef && rightRef) {
        registerNode(leftRef);
        registerNode(rightRef);
        const label = (inlineMatch[2] ?? inlineMatch[4] ?? inlineMatch[6] ?? '').trim();
        const arrow: FlowchartArrow = inlineMatch[5] ? '-.->' : inlineMatch[7] ? '==>' : '-->';
        items.push({ type: 'edge', from: leftRef.id, arrow, label, to: rightRef.id });
        continue;
      }
    }

    // Try standard single-hop edge (`A[Start] -->|Yes| B{Check}`)
    const edgeMatch = t.match(FLOW_EDGE_RE);
    if (edgeMatch) {
      const leftRef = parseNodeToken(edgeMatch[1]);
      const rightRef = parseNodeToken(edgeMatch[4]);
      // Only accept if both sides parse as clean single nodes (preserves complex chained lines as raw)
      if (leftRef && rightRef) {
        registerNode(leftRef);
        registerNode(rightRef);
        items.push({
          type: 'edge',
          from: leftRef.id,
          arrow: edgeMatch[2] as FlowchartArrow,
          label: (edgeMatch[3] ?? '').trim(),
          to: rightRef.id,
        });
        continue;
      }
    }

    // Try standalone node declaration (`A[Start]`)
    const solo = parseNodeToken(t);
    if (solo && solo.shape) {
      registerNode(solo);
      continue;
    }

    items.push({ type: 'raw', text: t });
  }

  return { kind: 'flowchart', keyword, direction, nodes, items };
}

function serializeFlowchart(doc: FlowchartDocument): string {
  const out: string[] = [`${doc.keyword} ${doc.direction}`];
  const nodeById = new Map<string, FlowchartNode>();
  for (const n of doc.nodes) {
    if (n.id.trim()) nodeById.set(n.id.trim(), n);
  }

  const emittedNodes = new Set<string>();
  const refNode = (id: string): string => {
    const clean = id.trim() || 'A';
    const def = nodeById.get(clean);
    if (def && !emittedNodes.has(clean)) {
      emittedNodes.add(clean);
      return formatNodeDeclaration(def);
    }
    return clean;
  };

  let depth = 1;
  for (const item of doc.items) {
    if (item.type === 'end') {
      depth = Math.max(1, depth - 1);
      out.push(`${'    '.repeat(depth)}end`);
      continue;
    }
    const pad = '    '.repeat(depth);
    if (item.type === 'subgraph') {
      out.push(item.header ? `${pad}subgraph ${item.header}` : `${pad}subgraph`);
      depth++;
      continue;
    }
    if (item.type === 'raw') {
      if (item.text.trim()) out.push(`${pad}${item.text.trim()}`);
      continue;
    }
    const left = refNode(item.from);
    const right = refNode(item.to);
    const lbl = item.label.trim();
    if (lbl) {
      out.push(`${pad}${left} ${item.arrow}|${lbl}| ${right}`);
    } else {
      out.push(`${pad}${left} ${item.arrow} ${right}`);
    }
  }

  // Emit any standalone nodes not yet referenced by an edge
  for (const n of doc.nodes) {
    const id = n.id.trim();
    if (id && !emittedNodes.has(id)) {
      emittedNodes.add(id);
      out.push(`    ${formatNodeDeclaration(n)}`);
    }
  }

  return out.join('\n');
}

// ─── State Diagram Parser & Serializer ─────────────────────────

const STATE_TRANSITION_RE = /^([^\s:]+)\s*-->\s*([^\s:]+)(?:\s*:\s*(.*))?$/;
const STATE_DESC_RE = /^([A-Za-z0-9_-]+)\s*:\s*(.+)$/;

function parseState(lines: string[], headerIdx: number): StateDocument {
  const header: 'stateDiagram-v2' | 'stateDiagram' =
    lines[headerIdx].trim().startsWith('stateDiagram-v2') ? 'stateDiagram-v2' : 'stateDiagram';
  const items: StateItem[] = [];

  for (let i = 0; i < headerIdx; i++) {
    const t = lines[i].trim();
    if (t) items.push({ type: 'raw', text: t });
  }

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;

    const tm = t.match(STATE_TRANSITION_RE);
    if (tm) {
      items.push({
        type: 'transition',
        from: tm[1].trim(),
        to: tm[2].trim(),
        label: (tm[3] ?? '').trim(),
      });
      continue;
    }

    if (!/^(note|state|direction|%%)\b/i.test(t) && t !== '}' && !t.endsWith('{')) {
      const dm = t.match(STATE_DESC_RE);
      if (dm) {
        items.push({ type: 'description', state: dm[1].trim(), text: dm[2].trim() });
        continue;
      }
    }

    items.push({ type: 'raw', text: t });
  }

  return { kind: 'state', header, items };
}

function serializeState(doc: StateDocument): string {
  const out: string[] = [doc.header];
  for (const item of doc.items) {
    switch (item.type) {
      case 'transition': {
        const from = item.from.trim() || '[*]';
        const to = item.to.trim() || '[*]';
        const label = item.label.trim();
        out.push(label ? `    ${from} --> ${to} : ${label}` : `    ${from} --> ${to}`);
        break;
      }
      case 'description':
        if (item.state.trim()) {
          out.push(`    ${item.state.trim()} : ${item.text.trim()}`);
        }
        break;
      case 'raw':
        if (item.text.trim()) out.push(`    ${item.text.trim()}`);
        break;
    }
  }
  return out.join('\n');
}

// ─── Pie Chart Parser & Serializer ─────────────────────────────

const PIE_SLICE_RE = /^"([^"]+)"\s*:\s*([0-9]+(?:\.[0-9]+)?)$/;

function parsePie(lines: string[], headerIdx: number): PieDocument {
  const headerLine = lines[headerIdx].trim();
  const showData = /\bshowData\b/.test(headerLine);
  let title = '';
  const titleInHeader = headerLine.match(/\btitle\s+(.+)$/);
  if (titleInHeader) title = titleInHeader[1].trim();

  const slices: PieSlice[] = [];
  const rawLines: string[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (/^title\s+/.test(t)) {
      title = t.replace(/^title\s+/, '').trim();
      continue;
    }
    const sm = t.match(PIE_SLICE_RE);
    if (sm) {
      slices.push({ label: sm[1], value: sm[2] });
      continue;
    }
    rawLines.push(t);
  }

  return { kind: 'pie', showData, title, slices, rawLines };
}

function serializePie(doc: PieDocument): string {
  const out: string[] = [doc.showData ? 'pie showData' : 'pie'];
  if (doc.title.trim()) out.push(`    title ${doc.title.trim()}`);
  for (const s of doc.slices) {
    const label = s.label.trim().replace(/"/g, "'") || 'Slice';
    const num = parseFloat(s.value);
    const val = Number.isFinite(num) && num >= 0 ? String(num) : '1';
    out.push(`    "${label}" : ${val}`);
  }
  for (const r of doc.rawLines) {
    if (r.trim()) out.push(`    ${r.trim()}`);
  }
  return out.join('\n');
}
