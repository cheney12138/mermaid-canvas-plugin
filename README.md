# Mermaid Canvas

An Obsidian plugin that turns every `mermaid` code block into a fast, interactive canvas — with smooth zoom & pan, **7 built-in themes**, a **Visual ⇄ Code dynamic form editor**, **screenshot-to-Mermaid import**, lossless PNG/SVG export, and fullscreen viewing.

---

## Preview

### 7 Built-in Canvas Themes & Non-Overlapping Slim Toolbar

Hover any diagram to reveal the compact header toolbar above the viewport (zero overlap over nodes or actors), with live zoom percentage, one-click `100%` reset, theme switcher, edit, copy, and export controls.

![Canvas themes and slim toolbar](assets/canvas-themes.png)

### Visual ⇄ Code Split Editor — Sequence Diagrams

Edit participants, actors, multi-line display names (`<br/>` handled automatically), arrows, `par` / `alt` / `loop` groups, and notes through structured form rows with real-time preview — switch to **Code** mode anytime with zero data loss.

![Visual form editor for sequence diagrams](assets/visual-form-editor.png)

### Visual Flowchart Editor & Lossless Image Import

Design flowcharts visually with direction, node shapes, and edge labels, or import diagrams directly from images — PNG/SVG exported by Mermaid Canvas restore **100% losslessly offline**, and external screenshots convert via BYOK Vision AI.

![Visual flowchart editor and offline image restore](assets/visual-flowchart-editor.png)

### Fullscreen Mode

Expand any diagram to fill the viewport with keyboard shortcuts (`+`/`-`, `0` fit, `1` 100%, Arrow keys to pan, `Esc` to exit) and clickable Obsidian internal links.

![Fullscreen mode](assets/mermaid-in-fullscreen.png)

### Clean Inline View & Plugin Settings

When not hovered, the toolbar fades away cleanly. All canvas, export, and optional AI settings apply live to open notes without reloading.

![Plugin settings](assets/plugin-settings.png)

---

## Features

### Fast, Zero-Jank Canvas & Rendering
- **Instant SVG interception** — `MarkdownRenderChild`-managed Reading Mode lifecycle + per-view `MutationObserver` (supports split panes, sidebar focus switches, background tabs, and popout windows) with zero polling delays.
- **Zero layout thrashing** — batched read/write fitting, `800px` off-screen pre-fit (`IntersectionObserver` + `ResizeObserver`), on-demand drag listeners (`0` idle global `mousemove` listeners), and `contain: layout style`.
- **Non-overlapping slim toolbar** — controls and export buttons live in a sleek `32px` hover header above the clipped viewport, hiding Obsidian's redundant floating `</>` button and outer Live Preview embed border on enhanced blocks.
- **Smooth zoom, pan & shortcuts** — `Ctrl/Cmd` + wheel (or trackpad pinch) zooms toward cursor, drag to pan, click the zoom percentage badge to reset to `100%`, double-click to fit or toggle fullscreen, and navigate fullscreen with `+`/`-`/`0`/`1`/Arrow keys/`Esc`.
- **Fullscreen internal links** — click Obsidian `[[internal links]]` inside fullscreen diagrams (supports `Ctrl/Cmd` modifier to open in a new pane).

### 7 Built-in Themes & Smart Export
Switch themes globally in Settings or on-the-fly from any canvas toolbar (`Palette` icon). Custom inline node fills (`style A fill:...`) are always preserved, and exports match the active theme pixel-for-pixel.

| Theme | Style | Light / Dark |
|-------|-------|--------------|
| **Obsidian (Default)** | Native Obsidian & default Mermaid colors | Follows Obsidian |
| **Minimal Mono** | Architectural monochrome with crisp ink lines | Auto Light & Dark |
| **Ocean Slate** | Sky-blue nodes with slate borders | Auto Light & Dark |
| **Botanical Forest** | Sage & emerald botanical palette | Auto Light & Dark |
| **Warm Amber** | Editorial warm sand & terracotta tones | Auto Light & Dark |
| **Nord Frost** | Classic Nord Snow Storm / Polar Night palette | Auto Light & Dark |
| **Blueprint** | Deep cobalt technical drafting grid & ice-white linework | Signature Blueprint |

- **Copy PNG to clipboard** — one click to paste diagrams straight into Slack, Docs, Feishu, or slides.
- **Theme-aware PNG & SVG export** — choose `Match active theme`, `White`, or `Transparent` background, `1x` / `2x` / `3x` resolution scale, exported at natural diagram dimensions regardless of current zoom level.

### Visual ⇄ Code Split Editor
- **Lossless dynamic form mode** for the 4 most common Mermaid diagram families:
  - **Sequence diagrams** (`sequenceDiagram`): `autonumber` toggle, participants/actors with auto `<br/>` line breaks, linked From/To dropdowns, 8 arrow styles, notes, and indented `par` / `alt` / `opt` / `loop` / `and` / `else` / `end` groups.
  - **Flowcharts** (`flowchart` / `graph`): direction (`TD`/`LR`/`BT`/`RL`), 8 node shapes, 5 edge styles with labels, and `subgraph` support.
  - **State diagrams** (`stateDiagram-v2`): start/end `[*]`, transitions, and state descriptions.
  - **Pie charts** (`pie`): title, `showData` toggle, and numeric slice rows.
  - Unrecognized or advanced directives (`classDef`, `style`, comments, etc.) are preserved verbatim as editable `RAW` rows so round-tripping never loses content.
- **Power Code mode** — `Tab` / `Shift+Tab` multi-line indent, `Ctrl/Cmd+S` save, draggable split divider (`20%–80%`, double-click to reset), and 8 starter templates.
- **Edit in Reading Mode & Live Preview** — click the Pencil button on any canvas to edit and atomically save back (`editor.replaceRange` in Editing mode, `vault.process()` in Reading mode).

### Image / Screenshot to Mermaid Import
Turn diagrams without source code into editable Mermaid right inside the split editor (click **Import image**, press **`Ctrl/Cmd+V`** to paste a clipboard screenshot, or **drag & drop** an image file):

1. **Lossless offline restore (Zero AI)** — every PNG (`iTXt` UTF-8 chunk) and SVG (`<metadata>`) exported by Mermaid Canvas embeds the original Mermaid source. Importing it back restores the exact diagram instantaneously offline with no API key.
2. **External screenshot conversion (BYOK Vision AI)** — screenshots from web pages, PDFs, or slides are converted into editable Mermaid via your configured Vision model using Obsidian's CORS-free `requestUrl()`:
   - **OpenAI-compatible API** (OpenAI, OpenRouter, SiliconFlow / Qwen-VL, custom proxies)
   - **Ollama (Local, private)** — runs 100% locally (e.g. `qwen2.5vl:latest`) with no API key required
   - **Google Gemini** (`gemini-2.5-flash`, etc.)
   - **Anthropic Claude** (`claude-sonnet-4-20250514`, etc.)

---

## Usage & Shortcuts

| Action | How |
|--------|-----|
| Insert + edit diagram | `Mermaid Canvas` command (Command Palette or `/` search) |
| Import diagram from image | `Import diagram from image` command, or paste (`Ctrl/Cmd+V`) / drop an image in Split Editor |
| Edit existing diagram | Hover canvas → Pencil button (works in Reading & Editing modes) |
| Zoom | `Ctrl/Cmd` + scroll wheel (or two-finger pinch on trackpad) |
| Pan | Click and drag inside the diagram viewport |
| Reset zoom to 100% | Click the zoom percentage badge in the toolbar |
| Double-click canvas | Fit to canvas or toggle fullscreen (configurable in Settings) |
| Fullscreen shortcuts | `+`/`-` zoom, `0` fit, `1` 100%, Arrow keys (`Shift` faster) pan, `Esc` exit |
| Switch theme | Hover → Palette button, or set default in Settings |
| Copy / Export | Hover → Copy code, Copy PNG, Export PNG, or Export SVG |
| Split editor shortcuts | `Tab`/`Shift+Tab` indent, `Ctrl/Cmd+S` save, double-click divider to reset 50/50 |
| Delete block | Hover → Trash button (editing mode only) |

---

## Settings

- **Canvas theme** — choose among 7 built-in themes (updates open notes live)
- **Zoom sensitivity** (`1–10`) — how fast the scroll wheel zooms
- **Double-click action** — Fit to canvas, Toggle fullscreen, or Do nothing
- **Canvas dot grid** — toggle a subtle dot-grid background behind diagrams
- **PNG export background** — Match active theme, White, or Transparent
- **PNG export scale** — `1x (Standard)`, `2x (Retina)`, or `3x (Ultra HD)`
- **Image import (AI)** — optional BYOK vision provider (`OpenAI-compatible`, local `Ollama`, `Google Gemini`, `Anthropic Claude`), endpoint URL, model name, and locally stored API key

> **Privacy note:** Mermaid Canvas never makes external network requests on its own. Images are only sent to the endpoint you explicitly configure when you import an external screenshot without embedded metadata. Use **Ollama** for 100% local, offline AI conversion.

---

## Installation

### Obsidian Community Plugins

Search for **Mermaid Canvas** in **Settings → Community Plugins → Browse**.

### Manual

1. Download `main.js`, `styles.css`, and `manifest.json` from [Releases](https://github.com/cheney12138/mermaid-canvas-plugin/releases)
2. Copy them into `your-vault/.obsidian/plugins/mermaid-canvas/`
3. Reload Obsidian and enable the plugin in **Settings → Community Plugins**

### From Source

```bash
git clone https://github.com/cheney12138/mermaid-canvas-plugin.git
cd mermaid-canvas-plugin
npm install
npm run build
# Copy main.js, styles.css, and manifest.json to your vault's plugins folder
```

---

## License

MIT
