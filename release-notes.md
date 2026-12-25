# InkFlow 0.8.0

InkFlow 0.8.0 delivers a major reliability, annotation, and offline productivity upgrade across tablet, desktop, and Obsidian workflows:

## New Offline Productivity Features

- **Visual Interactive Crop Overlay**: Drag 8 handles directly over images and PDF pages with live percentage previews.
- **Offline LaTeX Math Formulas (`F`)**: Built-in snippet chips and offline MathJax-to-SVG rendering (with vector fallback), double-click editing, full-text search, and lossless PDF/SVG export.
- **Virtual Drafting Ruler (`G`)**: Draggable, 15°-snapping on-canvas ruler with graduation ticks, pen-edge straight-line projection, and live cm/px measurement.
- **Area Excerpt Tool**: Box-select any region to save a high-res PNG to your vault, copy an Obsidian Markdown quote with a stable page backlink, or append directly into a target Markdown note.
- **Annotation Digest & Incremental Markdown Sync**: Group highlights, stickies, formulas, and page summaries by page, color, or outline chapter, and incrementally re-sync between `<!-- inkflow-sync:start/end -->` markers without touching your manual notes.
- **Local Audio Recording & Ink Timeline Replay**: Record offline vault audio with automatic `recordedAt` stroke timestamps, synced playback highlighting, and click-stroke-to-seek.
- **Active Recall Review Mode & Spaced Repetition Flashcards**: Non-destructively hide mask tapes and answer/mask layers with step-reveal, 3-second auto-rehide, and exact state restoration on exit/save; export Obsidian Spaced Repetition flashcards.
- **Eye-Care Reading Filters & Page OCR / Summary**: Non-destructive warm sepia and inverted dark reading filters plus searchable per-page summaries (`page.ocr`) and optional desktop offline CLI OCR.

## Key Upgrades & Bug Fixes

- **PDF & Sidebar**: Multi-line selections merge into unified multi-quad markups, vertical CJK text columns merge cleanly, sidebar now provides 4 tabs (Pages / TOC / Bookmarks / Annotations), custom `page.outline` exports into PDF bookmarks, and ```` ```inkflow ```` embeds now support annotated PDF pages.
- **Drawing, Layers & Search**: Live straight-line preview (±8° snap), 8-handle resize with aspect lock + 15° rotation snap + live HUD, full style eyedropper, complete layer management (rename, reorder, 10%–100% opacity, move selection, merge down, clear), clickable page-level Library search matches, and a draggable immersive floating pen pill.
- **Stability & Bug Fixes**: Fixed margin expansion bounds & crop clamping, PDF deep-link `pageNum` fallback across reloads, sticker import dimension cache collision, PDF write-back hidden-layer & metadata preservation, eraser takeover recovery, rotated PDF text-layer alignment, Zoom Box aspect ratio & S Pen parity, lock enforcement across page/layer/connectors, tooltip DOM leak cleanup, and hex color normalization.
- **Engineering & CI**: Unified `npm test` suite, `versions.json` release check, PR/push CI workflow, and test-gated release packaging.

## Installation

Download **main.js**, **manifest.json**, and **styles.css**, or extract **inkflow.zip** into your vault's `.obsidian/plugins/inkflow/` folder. BRAT can install/update directly from `Meru-tea/inkflow`.

## Validation

- `npm run build` (`tsc --noEmit` + esbuild) and `npm run package` pass cleanly (`0.8.0`).
- All 14 repository verification suites pass via `npm test` (including new `scripts/check-v080.mjs`).
