// CSS class names used across the plugin
export const CLASSES = {
  // Wrapper around the mermaid SVG in reading view
  CANVAS_WRAPPER: 'mermaid-canvas-wrapper',
  // Slim non-overlapping top toolbar row
  CANVAS_HEADER: 'mermaid-canvas-header',
  // Dedicated clipped viewport below header for SVG pan/zoom
  CANVAS_VIEWPORT: 'mermaid-canvas-viewport',
  // Modifier applied when a non-default canvas theme is active
  CANVAS_THEMED: 'mermaid-canvas-themed',
  // Optional dot-grid canvas background modifier
  CANVAS_GRID: 'mermaid-canvas-grid',
  // The container that gets transform: scale/translate applied
  CANVAS_CONTENT: 'mermaid-canvas-content',
  // Control bar overlay
  CONTROL_BAR: 'mermaid-canvas-controls',
  CONTROL_BTN: 'mermaid-canvas-btn',
  ZOOM_LABEL: 'mermaid-canvas-zoom-label',
  // Export bar (bottom-center, shown on hover)
  EXPORT_BAR: 'mermaid-canvas-export-bar',
  // Fullscreen overlay
  FULLSCREEN_OVERLAY: 'mermaid-canvas-fullscreen',
  // Split modal
  SPLIT_MODAL: 'mermaid-canvas-split',
  SPLIT_LEFT: 'mermaid-canvas-left',
  SPLIT_RIGHT: 'mermaid-canvas-right',
  SPLIT_RESIZER: 'mermaid-canvas-resizer',
  SPLIT_TOOLBAR: 'mermaid-canvas-toolbar',
} as const;

// CanvasView internal defaults (physical units, not UI slider values)
export const CANVAS_DEFAULTS = {
  zoomSensitivity: 0.0006, // scale change per deltaY pixel
} as const;

// Sensitivity multiplier (user-facing: 1-10)
export const ZOOM_SENSITIVITY_MIN = 0.001;
export const ZOOM_SENSITIVITY_MAX = 0.012;

// Debounce delay for live preview (ms)
export const RENDER_DEBOUNCE = 300;

export interface MermaidTemplate {
  id: string;
  label: string;
  code: string;
}

export const MERMAID_TEMPLATES: readonly MermaidTemplate[] = [
  {
    id: 'flowchart',
    label: 'Flowchart',
    code: [
      'flowchart TD',
      '    A[Start] --> B{Condition?}',
      '    B -->|Yes| C[Process A]',
      '    B -->|No| D[Process B]',
      '    C --> E[End]',
      '    D --> E',
    ].join('\n'),
  },
  {
    id: 'sequence',
    label: 'Sequence diagram',
    code: [
      'sequenceDiagram',
      '    participant Client',
      '    participant Server',
      '    participant DB',
      '    Client->>Server: Request',
      '    Server->>DB: Query',
      '    DB-->>Server: Result',
      '    Server-->>Client: Response',
    ].join('\n'),
  },
  {
    id: 'class',
    label: 'Class diagram',
    code: [
      'classDiagram',
      '    class Animal {',
      '        +String name',
      '        +speak()',
      '    }',
      '    class Dog {',
      '        +fetch()',
      '    }',
      '    Animal <|-- Dog',
    ].join('\n'),
  },
  {
    id: 'state',
    label: 'State diagram',
    code: [
      'stateDiagram-v2',
      '    [*] --> Idle',
      '    Idle --> Loading : fetch',
      '    Loading --> Success : ok',
      '    Loading --> Error : fail',
      '    Error --> Idle : retry',
      '    Success --> [*]',
    ].join('\n'),
  },
  {
    id: 'er',
    label: 'ER diagram',
    code: [
      'erDiagram',
      '    USER ||--o{ ORDER : places',
      '    ORDER ||--|{ LINE_ITEM : contains',
      '    USER {',
      '        int id PK',
      '        string name',
      '    }',
      '    ORDER {',
      '        int id PK',
      '        date created_at',
      '    }',
    ].join('\n'),
  },
  {
    id: 'gantt',
    label: 'Gantt chart',
    code: [
      'gantt',
      '    title Project Roadmap',
      '    dateFormat YYYY-MM-DD',
      '    section Planning',
      '    Design         :a1, 2026-01-01, 5d',
      '    section Execution',
      '    Implementation :after a1, 10d',
      '    Testing        :5d',
    ].join('\n'),
  },
  {
    id: 'mindmap',
    label: 'Mindmap',
    code: [
      'mindmap',
      '  root((Topic))',
      '    Branch A',
      '      Detail 1',
      '      Detail 2',
      '    Branch B',
      '      Detail 3',
    ].join('\n'),
  },
  {
    id: 'pie',
    label: 'Pie chart',
    code: [
      'pie showData',
      '    title Time Distribution',
      '    "Coding" : 45',
      '    "Review" : 25',
      '    "Planning" : 20',
      '    "Docs" : 10',
    ].join('\n'),
  },
];
