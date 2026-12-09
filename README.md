# Mermaid Canvas

An Obsidian plugin that turns every `mermaid` code block into a fast, interactive canvas — smooth zoom & pan, 7 themes, visual form editing, screenshot-to-Mermaid import, lossless PNG/SVG export, and fullscreen viewing.

## Preview

**Inline canvas — clean view**

![Mermaid Canvas](assets/mermaid-without-hover.png)

**Hover to reveal controls**

![Controls on hover](assets/mermaid-with-hover.png)

**Fullscreen mode**

![Fullscreen](assets/mermaid-in-fullscreen.png)

**Split editor — code/visual form left, live preview right**

![Split editor](assets/mermaid-canvas.png)

![Split editor detail](assets/mermaid-modal-preview.png)

## Features

- **Instant, zero-jank rendering** — `MarkdownRenderChild`-managed Reading Mode lifecycle + per-view `MutationObserver` (supports split panes, background tabs, and popout windows) with batched read/write layout and 800px off-screen pre-fit
- **Non-overlapping slim toolbar** — hover to reveal a compact top header bar above the diagram viewport (never obscures nodes or actors), with live zoom percentage (`click to reset 100%`), Fit, Fullscreen, Theme switcher, Edit, Copy code, Copy PNG, Export PNG/SVG, and Delete
- **7 built-in canvas themes** — `Obsidian (Default)`, `Minimal Mono`, `Ocean Slate`, `Botanical Forest`, `Warm Amber`, `Nord Frost`, and `Blueprint` (auto light/dark adaptation, preserves custom inline node colors, and applies consistently to exported PNG/SVG)
- **Visual ⇄ Code split editor** — lossless round-trip dynamic form editor for **Sequence**, **Flowchart**, **State**, and **Pie** diagrams (hides repetitive syntax punctuation while preserving advanced directives), plus raw Code mode with `Tab`/`Shift+Tab` indent, `Ctrl/Cmd+S` save, draggable split divider, and 8 starter templates
- **Image / screenshot to Mermaid import**
  - **Lossless offline restore** — PNG (`iTXt` metadata chunk) and SVG (`<metadata>`) exported by Mermaid Canvas embed the original source and restore instantaneously offline with zero AI
  - **External screenshot conversion (BYOK Vision AI)** — paste (`Ctrl/Cmd+V`), drag-and-drop, or select any screenshot to convert into editable Mermaid using your own OpenAI-compatible API, local **Ollama** (private, no API key), Google Gemini, or Anthropic Claude
- **Smart export & clipboard** — one-click **Copy PNG to clipboard**, Export PNG with theme-matched / white / transparent background and `1x` / `2x` / `3x` scale, and standalone SVG export
- **Fullscreen keyboard shortcuts** — `+`/`-` zoom, `0` fit to canvas, `1` reset to `100%`, Arrow keys (`Shift` for faster pan), and `Esc` to exit
- **Edit in Reading & Live Preview** — edit any diagram directly from the canvas toolbar in both Reading Mode (atomic `vault.process()`) and Live Preview

## Usage

| Action | How |
|--------|-----|
| Insert + edit | `Mermaid Canvas` command (Command Palette or `/` search) |
| Import from image | `Import diagram from image` command, or paste/drop an image in Split Editor |
| Edit existing | Hover canvas → click Pencil button (works in Reading & Editing modes) |
| Zoom | `Ctrl/Cmd` + scroll wheel (or two-finger pinch on trackpad) |
| Pan | Click and drag inside the diagram viewport |
| Reset to 100% | Click the zoom percentage button in the toolbar |
| Double-click canvas | Fit to canvas or toggle fullscreen (configurable in Settings) |
| Fullscreen | Hover → Maximize button (`+`/`-`/`0`/`1`/Arrows/`Esc` shortcuts) |
| Switch theme | Hover → Palette button, or configure default in Settings |
| Copy / Export | Hover → Copy code, Copy PNG, Export PNG, or Export SVG |
| Delete block | Hover → Trash button (editing mode only) |

## Settings

- **Canvas theme** — choose among 7 built-in themes (updates open notes live)
- **Zoom sensitivity** (1–10) — how fast the scroll wheel zooms
- **Double-click action** — Fit to canvas, Toggle fullscreen, or Do nothing
- **Canvas dot grid** — toggle subtle dot-grid background behind diagrams
- **PNG export background** — Match active theme, White, or Transparent
- **PNG export scale** — `1x (Standard)`, `2x (Retina)`, or `3x (Ultra HD)`
- **Image import (AI)** — optional BYOK vision provider (`OpenAI-compatible`, local `Ollama`, `Google Gemini`, `Anthropic Claude`), endpoint, model name, and locally stored API key

> **Privacy note:** No external network requests are ever made unless you explicitly import an external screenshot that does not contain embedded Mermaid source metadata. Images are sent only to the endpoint you configure.

## Installation

### Obsidian Community Plugins

Search for **Mermaid Canvas** in Obsidian → Settings → Community Plugins → Browse.

### Manual

1. Download `main.js`, `styles.css`, and `manifest.json` from [Releases](https://github.com/cheney12138/mermaid-canvas-plugin/releases)
2. Copy them into `your-vault/.obsidian/plugins/mermaid-canvas/`
3. Reload Obsidian and enable the plugin in Settings → Community Plugins

### From Source

```bash
git clone https://github.com/cheney12138/mermaid-canvas-plugin.git
cd mermaid-canvas-plugin
npm install
npm run build
# Copy main.js, styles.css, and manifest.json to your vault's plugins folder
```

## License

MIT
