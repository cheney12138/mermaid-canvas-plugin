export type CanvasThemeId =
  | 'obsidian'
  | 'minimal'
  | 'ocean'
  | 'forest'
  | 'sunset'
  | 'nord'
  | 'blueprint';

export interface ThemePalette {
  canvasBg: string;
  gridDot: string;
  nodeBg: string;
  nodeBorder: string;
  nodeText: string;
  clusterBg: string;
  clusterBorder: string;
  edgeColor: string;
  edgeLabelBg: string;
  noteBg: string;
  noteBorder: string;
  noteText: string;
}

export interface CanvasThemeDefinition {
  id: CanvasThemeId;
  label: string;
  description: string;
  /** CSS palette tokens used for standalone SVG/PNG export parity (null for native Obsidian theme). */
  light: ThemePalette | null;
  dark: ThemePalette | null;
}

export const CANVAS_THEMES: readonly CanvasThemeDefinition[] = [
  {
    id: 'obsidian',
    label: 'Obsidian (Default)',
    description: 'Follows your current Obsidian theme and default Mermaid colors.',
    light: null,
    dark: null,
  },
  {
    id: 'minimal',
    label: 'Minimal Mono',
    description: 'Clean architectural monochrome with crisp ink lines.',
    light: {
      canvasBg: '#fafafa',
      gridDot: 'rgba(15, 23, 42, 0.14)',
      nodeBg: '#ffffff',
      nodeBorder: '#334155',
      nodeText: '#0f172a',
      clusterBg: '#f1f5f9',
      clusterBorder: '#94a3b8',
      edgeColor: '#475569',
      edgeLabelBg: '#fafafa',
      noteBg: '#f8fafc',
      noteBorder: '#64748b',
      noteText: '#1e293b',
    },
    dark: {
      canvasBg: '#16171a',
      gridDot: 'rgba(226, 232, 240, 0.14)',
      nodeBg: '#22242a',
      nodeBorder: '#94a3b8',
      nodeText: '#f1f5f9',
      clusterBg: '#1c1e23',
      clusterBorder: '#475569',
      edgeColor: '#cbd5e1',
      edgeLabelBg: '#16171a',
      noteBg: '#272a30',
      noteBorder: '#64748b',
      noteText: '#e2e8f0',
    },
  },
  {
    id: 'ocean',
    label: 'Ocean Slate',
    description: 'Cool sky-blue nodes with slate borders and high-contrast labels.',
    light: {
      canvasBg: '#f4f8fc',
      gridDot: 'rgba(14, 116, 144, 0.16)',
      nodeBg: '#e0f2fe',
      nodeBorder: '#0284c7',
      nodeText: '#0c4a6e',
      clusterBg: '#eef6ff',
      clusterBorder: '#7dd3fc',
      edgeColor: '#0369a1',
      edgeLabelBg: '#f4f8fc',
      noteBg: '#dbeafe',
      noteBorder: '#3b82f6',
      noteText: '#1e3a8a',
    },
    dark: {
      canvasBg: '#0f172a',
      gridDot: 'rgba(56, 189, 248, 0.18)',
      nodeBg: '#172a45',
      nodeBorder: '#38bdf8',
      nodeText: '#e0f2fe',
      clusterBg: '#132036',
      clusterBorder: '#1d4ed8',
      edgeColor: '#7dd3fc',
      edgeLabelBg: '#0f172a',
      noteBg: '#1e3a5f',
      noteBorder: '#60a5fa',
      noteText: '#dbeafe',
    },
  },
  {
    id: 'forest',
    label: 'Botanical Forest',
    description: 'Calm sage and emerald palette inspired by botanical ink.',
    light: {
      canvasBg: '#f4f9f5',
      gridDot: 'rgba(22, 101, 52, 0.16)',
      nodeBg: '#dcfce7',
      nodeBorder: '#15803d',
      nodeText: '#14532d',
      clusterBg: '#ecfdf5',
      clusterBorder: '#86efac',
      edgeColor: '#166534',
      edgeLabelBg: '#f4f9f5',
      noteBg: '#fef9c3',
      noteBorder: '#ca8a04',
      noteText: '#713f12',
    },
    dark: {
      canvasBg: '#101d16',
      gridDot: 'rgba(74, 222, 128, 0.16)',
      nodeBg: '#183324',
      nodeBorder: '#4ade80',
      nodeText: '#dcfce7',
      clusterBg: '#13271c',
      clusterBorder: '#166534',
      edgeColor: '#86efac',
      edgeLabelBg: '#101d16',
      noteBg: '#2c2917',
      noteBorder: '#eab308',
      noteText: '#fef08a',
    },
  },
  {
    id: 'sunset',
    label: 'Warm Amber',
    description: 'Warm sand and terracotta tones with espresso strokes.',
    light: {
      canvasBg: '#fdf8f3',
      gridDot: 'rgba(180, 83, 9, 0.16)',
      nodeBg: '#ffedd5',
      nodeBorder: '#ea580c',
      nodeText: '#7c2d12',
      clusterBg: '#fff7ed',
      clusterBorder: '#fdba74',
      edgeColor: '#c2410c',
      edgeLabelBg: '#fdf8f3',
      noteBg: '#fef3c7',
      noteBorder: '#d97706',
      noteText: '#78350f',
    },
    dark: {
      canvasBg: '#1f1612',
      gridDot: 'rgba(251, 146, 60, 0.18)',
      nodeBg: '#362219',
      nodeBorder: '#fb923c',
      nodeText: '#ffedd5',
      clusterBg: '#291a14',
      clusterBorder: '#9a3412',
      edgeColor: '#fdba74',
      edgeLabelBg: '#1f1612',
      noteBg: '#3a2a14',
      noteBorder: '#f59e0b',
      noteText: '#fef3c7',
    },
  },
  {
    id: 'nord',
    label: 'Nord Frost',
    description: 'Arctic frost blues and polar slate from the Nord palette.',
    light: {
      canvasBg: '#eceff4',
      gridDot: 'rgba(76, 86, 106, 0.18)',
      nodeBg: '#e5e9f0',
      nodeBorder: '#5e81ac',
      nodeText: '#2e3440',
      clusterBg: '#f4f6f9',
      clusterBorder: '#81a1c1',
      edgeColor: '#4c566a',
      edgeLabelBg: '#eceff4',
      noteBg: '#ebcb8b',
      noteBorder: '#d08770',
      noteText: '#2e3440',
    },
    dark: {
      canvasBg: '#2e3440',
      gridDot: 'rgba(136, 192, 208, 0.18)',
      nodeBg: '#3b4252',
      nodeBorder: '#88c0d0',
      nodeText: '#eceff4',
      clusterBg: '#343b48',
      clusterBorder: '#5e81ac',
      edgeColor: '#81a1c1',
      edgeLabelBg: '#2e3440',
      noteBg: '#434c5e',
      noteBorder: '#ebcb8b',
      noteText: '#eceff4',
    },
  },
  {
    id: 'blueprint',
    label: 'Blueprint',
    description: 'Technical engineering blueprint with cobalt canvas and crisp white linework.',
    light: {
      canvasBg: '#0f294d',
      gridDot: 'rgba(186, 230, 253, 0.24)',
      nodeBg: '#163a6b',
      nodeBorder: '#bae6fd',
      nodeText: '#f0f9ff',
      clusterBg: '#12315b',
      clusterBorder: '#7dd3fc',
      edgeColor: '#e0f2fe',
      edgeLabelBg: '#0f294d',
      noteBg: '#1e4b85',
      noteBorder: '#fde047',
      noteText: '#fef9c3',
    },
    dark: {
      canvasBg: '#0b203d',
      gridDot: 'rgba(186, 230, 253, 0.22)',
      nodeBg: '#12315b',
      nodeBorder: '#bae6fd',
      nodeText: '#f0f9ff',
      clusterBg: '#0e284b',
      clusterBorder: '#7dd3fc',
      edgeColor: '#e0f2fe',
      edgeLabelBg: '#0b203d',
      noteBg: '#1b4275',
      noteBorder: '#fde047',
      noteText: '#fef9c3',
    },
  },
];

export function getThemeDefinition(id: CanvasThemeId | undefined): CanvasThemeDefinition {
  return CANVAS_THEMES.find((t) => t.id === id) ?? CANVAS_THEMES[0];
}

export function getThemePalette(id: CanvasThemeId | undefined, isDark: boolean): ThemePalette | null {
  const def = getThemeDefinition(id);
  return isDark ? def.dark : def.light;
}

export function getThemeClassName(id: CanvasThemeId): string {
  return `mermaid-canvas-theme-${id}`;
}

/**
 * Build an inline <style> block for exported standalone SVG/PNG files so exports
 * preserve the active canvas theme while respecting custom inline node fills.
 */
export function buildExportThemeCss(id: CanvasThemeId | undefined, isDark: boolean): string {
  const p = getThemePalette(id, isDark);
  if (!p) return '';
  return [
    `.node rect:not([style*="fill"]), .node circle:not([style*="fill"]), .node ellipse:not([style*="fill"]), .node polygon:not([style*="fill"]), .node path:not([style*="fill"]), .basic.label-container:not([style*="fill"]) { fill: ${p.nodeBg} !important; stroke: ${p.nodeBorder} !important; }`,
    `.cluster rect:not([style*="fill"]), .cluster polygon:not([style*="fill"]), .labelBox:not([style*="fill"]) { fill: ${p.clusterBg} !important; stroke: ${p.clusterBorder} !important; }`,
    `.nodeLabel, .nodeLabel p, .nodeLabel span, .node text, .cluster-label, .cluster-label span, .cluster-label p, .label text, .label span, .label div, .titleText, .sectionTitle { color: ${p.nodeText} !important; fill: ${p.nodeText} !important; }`,
    `.flowchart-link, .edgePath .path, .edge-pattern-solid, .edge-pattern-dotted, .relation, .transition, .messageLine0, .messageLine1, .actor-line, .loopLine { stroke: ${p.edgeColor} !important; }`,
    `.marker, .marker path, .arrowheadPath, #arrowhead path, #crosshead path, #filled-head path { fill: ${p.edgeColor} !important; stroke: ${p.edgeColor} !important; }`,
    `.edgeLabel, .edgeLabel rect, .edgeLabel span, .edgeLabel p, .labelBkg { background-color: ${p.edgeLabelBg} !important; fill: ${p.edgeLabelBg} !important; color: ${p.nodeText} !important; }`,
    `.edgeLabel span, .edgeLabel p, .messageText, .loopText, .labelText { color: ${p.nodeText} !important; fill: ${p.nodeText} !important; }`,
    `.actor:not([style*="fill"]), .classGroup rect:not([style*="fill"]), .statediagram-state rect:not([style*="fill"]), .er.entityBox:not([style*="fill"]) { fill: ${p.nodeBg} !important; stroke: ${p.nodeBorder} !important; }`,
    `.actor-man circle, .actor-man line { stroke: ${p.nodeBorder} !important; fill: ${p.nodeBg} !important; }`,
    `.note:not([style*="fill"]) { fill: ${p.noteBg} !important; stroke: ${p.noteBorder} !important; }`,
    `.noteText, .noteText tspan { fill: ${p.noteText} !important; color: ${p.noteText} !important; }`,
  ].join('\n');
}
