# InkFlow 0.7.0

InkFlow 0.7.0 combines the full 0.6.2 stability & bug-fix package with major handwriting, PDF reading, and productivity upgrades:

## Highlights & New Features

- **Global Uniform Pixel-Size Eraser**: Eraser size is now configured in global screen CSS pixels (`4–80 px`, synced across all open views) so erasing feels consistent at any zoom level.
- **PDF Text Selection Markup Bar**: Select text in reading mode to apply native PDF Highlight (4 colors), Underline, StrikeOut, create quoted sticky notes, or copy Markdown quotes with page backlinks.
- **PDF & Paper Margin Expansion**: Expand virtual writing margins on left/right/top/bottom (per page or whole notebook) for academic paper margin notes; PDF export expands `MediaBox`/`CropBox` while preserving the original vector content and selectable text layer.
- **Local Magnified Writing Box (Zoom Box)**: Docked bottom magnified writing pane (`2×`/`2.5×`/`3.5×`) with target frame overlay, precision writing & erasing, and auto-advance / auto-newline when writing in the right edge zone.
- **Two-Finger Tap Undo / Three-Finger Tap Redo**: Fast tablet undo/redo touch gestures with a toggle in Settings and the stylus/palm-rejection panel.
- **Reusable Stickers & Elements Library**: Save any selection as a reusable personal asset or import PNG stickers into a cross-notebook library with built-in vector stamps and category tabs.
- **Lightweight Page Layers**: Per-page layers with show/hide, lock, z-order rendering, and mask-tape reveal-all controls.
- **Sidebar Batch Page Management**: Multi-select pages (`Ctrl/Cmd+Click` or batch toggle) to batch rotate, apply templates, export subset PDFs, copy/move to another notebook, or delete.

## Core Improvements & 0.6.2 Bug Fixes Included

- **Incremental Undo / Redo**: Eliminates full DOM rebuilds and PDF re-renders on item-only edits; infinite canvas undo/redo restores viewport & bookmarks.
- **Unused Resource Garbage Collection**: Automatically reclaims orphaned image/PDF resources while preserving undo stack snapshots, plus a manual 「清理冗余资源」 command.
- **Distinct Pen Physics & Full Favorite Presets**: Differentiated fountain, brush, ballpoint, and pencil rendering (including graphite grain texture) and persisted `sensitivity`, `flatness`, and `stability` in favorite pen slots.
- **Mobile Inertial Pan & Large PDF Lazy Outline/Links**: Smooth single-finger pan inertia plus outline and on-demand page link loading in large PDF quick-open mode.
- **Word-Aware Text Wrapping & Configurable Export Scale**: Mixed CJK/Latin word wrapping, `exportScale` wired into PDF/PNG exports, and `polygon-clipping` moved to `devDependencies`.
- **All 0.6.2 Bug Fixes**: Open-PDF rename sidecar coordination, hidden-folder conflict backup fix, case-insensitive `.PDF` handling, `unique()` path fix, image flip (`flipX`/`flipY`), `transferObjects` hardening, inline text undo height & sticky contrast fixes, bounded LRU + IME-safe PDF search, palette history delete & custom color persistence, live settings sync, and tooltip `:last-child` fix.

## Installation

Download **main.js**, **manifest.json**, and **styles.css**, or extract **inkflow.zip** into your vault's `.obsidian/plugins/inkflow/` folder. BRAT can install/update from `Meru-tea/inkflow`.

## Validation

- `npm run build` (`tsc --noEmit` + esbuild) and `npm run package` pass.
- All 13 repository verification suites pass (including `scripts/check-v070.mjs` and `scripts/check-view-stability.mjs`).
