# InkFlow

English | [简体中文](README.zh-CN.md)

**A local handwriting notebook, infinite canvas, and direct PDF annotation plugin for Obsidian.**

InkFlow is an independent open-source project originally derived from [wangcccccct/penbook](https://github.com/wangcccccct/penbook) (MIT License). Not affiliated with or endorsed by Goodnotes.

InkFlow is built for Obsidian desktop and Android tablets. It supports stylus pressure input through Pointer Events without relying on online services at runtime. New notebooks use the `.inkflow` extension while maintaining **full dual-compatibility** with legacy `.penbook` files, embeds, protocol links, and PDF sidecar annotations.

The interface follows Obsidian theme variables and adapts automatically to light and dark themes. The two-row toolbar supports touch swipes, horizontal trackpad scrolling, and the mouse wheel.

## Screenshots

<p align="center">
  <img src="screenshots/01-writing-canvas.png" alt="InkFlow writing canvas" width="49%" />
  <img src="screenshots/02-page-thumbnails.png" alt="InkFlow page thumbnails" width="49%" />
</p>
<p align="center">
  <img src="screenshots/03-sticky-note.png" alt="InkFlow sticky note" width="49%" />
  <img src="screenshots/04-object-selection.png" alt="InkFlow object selection" width="49%" />
</p>
<p align="center">
  <img src="screenshots/05-writing.png" alt="InkFlow writing" width="49%" />
  <img src="screenshots/06-overall.png" alt="InkFlow toolbar overview" width="49%" />
</p>

## Getting started

- Download the complete **inkflow.zip** package from [GitHub Releases](https://github.com/Meru-tea/inkflow/releases), extract it, and copy the `inkflow` folder into your vault's `.obsidian/plugins/` directory (keeping `cmaps/`, `standard_fonts/`, and `wasm/`). You can also install and update via **BRAT** using `Meru-tea/inkflow`.
- Enable **InkFlow** under Obsidian Settings → Community plugins. (To migrate existing Penbook settings, copy `.obsidian/plugins/penbook/data.json` to `.obsidian/plugins/inkflow/data.json`.)
- Click the pen icon in the left ribbon or run an InkFlow command to create a paged notebook (`.inkflow`) or an infinite canvas.
- The default notebook folder is `手写笔记/` (configurable in plugin settings). Your last-used pen type (including the fountain/ballpoint/brush group), ink color, and stroke width are automatically persisted across notebooks and restarts.
- Write with an S Pen / stylus or mouse. Touch pans by default, and two-finger gestures zoom. Finger writing can be enabled in the toolbar menu.
- If the OS reports the pen side button or eraser end through Pointer Events, InkFlow temporarily switches to the eraser; holding the stylus still for ~0.7s also enters temporary eraser mode until lift.
- Use freehand lasso or rectangular marquee to select objects. Drag selections to move them — in continuous scroll mode, drag directly across page boundaries with live floating preview and edge auto-scrolling to transfer objects between pages.
- Double-click text, sticky notes, links, tables, or closed shapes to edit them in place. In reading or hand mode, click native PDF links to follow them.
- **Direct PDF annotation**: Click the InkFlow header button inside Obsidian's native PDF viewer, right-click a PDF to choose **Annotate PDF with InkFlow**, or enable **Open PDFs directly in InkFlow** in settings. Annotations are saved as lightweight external-linked sidecar files in the hidden `.inkflow-annotations/` directory (zero base64 duplication, auto-migrated on rename/move, and backwards-compatible with `.penbook-annotations/`), with one-click switching back to the native PDF viewer and export or write-back to the original PDF.
- Reorder pages by dragging them in the page list. Inserting/pasting images and adding, copying, rotating, cropping, or deleting pages all preserve your current scroll position.
- Exports are saved in `手写笔记/导出/`; Markdown indexes are saved in the notebook folder.
- Use **Copy page link** or **Copy embed link** to link or live-embed pages and infinite-canvas bookmarks via `![[手写笔记/Notebook.inkflow#PAGE_OR_BOOKMARK_ID]]` in Markdown and Canvas (fully compatible with legacy `.penbook` files, `obsidian://penbook` links, and ```` ```penbook ```` code blocks).

Default shortcuts include `P` for pen, `E` for eraser, `L` for lasso, `H` for hand, `Ctrl/Cmd+Z` to undo, `Ctrl/Cmd+Shift+Z` to redo, `Ctrl/Cmd+Shift+V` for the internal selection clipboard (`Ctrl/Cmd+V` remains the system clipboard), `Delete` to remove a selection, `PageUp/PageDown` to navigate pages, `Ctrl/Cmd+F` to search, `Ctrl/Cmd+S` to save, and `Escape` to cancel the current stroke or selection.

## Features

- **Writing & Persistent Pen Memory**: Fountain, ballpoint, brush, pencil, and highlighter pens powered by a real-time curved stroke engine, with pressure curves, flatness, stabilization, solid/dashed/dotted styles, straight-line assistance, a 6-slot customizable Pen Favorites dock, and automatic persistence of the last-selected pen type, color, and width.
- **Erasers & Writing Aids**: Fine, standard, and whole-stroke erasers, back-and-forth scribble-to-erase, highlighter-only and tape-only filters, auto-return to previous tool, and 0.7s stylus hold-to-erase.
- **Shapes & Smart Connectors**: Auto Shape recognition with hold-to-adjust geometry, double-click text labels inside closed shapes, and anchor-snapping bound connectors with straight, elbow, and curved routing.
- **Paged Notebooks & Infinite Canvas**: Full multi-page notebooks (single, continuous, and spread layouts; vertical/horizontal scrolling; covers, templates, bookmarks, tags) plus an infinite canvas mode with minimap, viewport bookmarks, and A4 tiling export guides.
- **Selection & Cross-Page Dragging**: Freehand lasso and rectangular marquee selection, smart alignment guides, grid snap, align/distribute/flip, transform, and cross-page drag-and-drop for any selected objects (images, strokes, text, shapes) with live floating preview and edge auto-scroll.
- **Scroll Preservation**: Inserting or pasting images places them inside the currently visible viewport area and selects them immediately; adding, copying, rotating, cropping, or deleting pages and toggling reading mode keep your exact scroll position.
- **Direct PDF Sidecar Annotation & Mobile Anti-OOM**: Annotate vault PDFs directly via lightweight external `vaultPath` references stored in `.inkflow-annotations/` (hidden folder, auto-migrated on PDF rename, backwards-compatible with `.penbook-annotations/`), with one-click switching between native PDF and InkFlow views, export or in-place write-back to the original PDF, `Ctrl/Cmd+F` full-text search, Standard/High/Ultra render quality presets, and mobile canvas/cache memory protection.
- **Native PDF Interchange & Exports**: Preserves standard PDF annotations, outlines, internal links, and searchable text layers; exports to PDF, PNG, vector SVG, raw copies, Markdown indexes, and live `![[...]]` embeds.
- **Fully Offline**: No external APIs, CDNs, or online services. PDF.js, cmaps, standard fonts, and WASM resources ship locally with the plugin.

## Build and install

```sh
npm install
npm run build
npm run package
```

The built plugin is written to `release/inkflow/`. Copy the entire folder into your vault at `.obsidian/plugins/inkflow/`, including the `cmaps/`, `standard_fonts/`, and `wasm/` subdirectories, then enable InkFlow in Obsidian.

## File format and compatibility

`format: "inkflow"` and `version: 1` identify the default InkFlow notebook format, while seamlessly parsing and editing legacy `format: "penbook"` `.penbook` files. Vault PDFs imported or annotated directly use external `vaultPath` references instead of duplicating large base64 blobs, while remaining backwards-compatible with legacy embedded-PDF files. Direct PDF annotations save to the hidden `.inkflow-annotations/` folder (auto-loading legacy `.penbook-annotations/` sidecars) without altering the source PDF unless you explicitly choose **Write back to source PDF**. If an external sync conflict occurs while local edits are unsaved, InkFlow preserves local ink and saves a `.sync-conflict-*.inkflow` backup.

## License & Attribution

InkFlow is licensed under the [MIT License](LICENSE) and was originally derived from [wangcccccct/penbook](https://github.com/wangcccccct/penbook) (MIT License). Third-party components retain their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
