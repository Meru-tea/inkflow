# InkFlow 0.8.1

InkFlow 0.8.1 is a stability, handwriting-latency, and rendering performance release featuring 20 high/medium-priority bug fixes alongside major hot-path optimizations across tablet and desktop workflows:

## High & Medium Priority Bug Fixes

- **PDF Embeds & Sidecar Sync**: Scoped embed resource keys per file/mtime so multiple PDFs never collide in the shared PDF cache, tracked sidecar mtimes, and live-refreshed mounted PDF embeds when annotations are saved or renamed.
- **Audio Sync & Undo**: Hardened `MediaRecorder` error cleanup, `NaN`/`Infinity` time formatting, WebM duration handling, and seek listener lifecycle; preserved `AudioNote.mime` in serialization and added `audioNotes` to undo/redo snapshots.
- **Active Recall Review Mode**: Keyed review snapshots by `page.id` (surviving undo/redo clones) and added `withoutReviewMutations` so autosaves, snapshots, and exports stay canonical without resetting live review progress.
- **Eraser & Geometry**: Prevented zero-width stroke infinite loops in standard eraser, clamped `ChunkIndex` bounds, eliminated `splitErasedStroke` call-stack overflow on large polygons, and expanded dirty rects for erased rotated tapes.
- **PDF Selection, Clip Paths & Native Export**: Fixed SVG `H`/`V` clipping operators in PDF export, prevented multi-column PDF text selections from merging across gutters, fixed `bw`/`bh` and `pdfMarkup.quadPoints` scaling during resize, added 3/8-digit hex & layer-opacity support in native PDF export, and released PDF.js pages/loading tasks properly.
- **Layers, Clipboard, Sidebar & Zoom Box**: Fixed layer lock checks, z-order preservation, and relative opacity in `mergeLayerDown`; coalesced slider drags into single Undo commits; cleaned up cross-book `recordedAt`/`pdfAnnotationId` and dangling connector bindings; preserved sidebar search focus; upgraded sync echo fingerprinting; and committed in-progress Zoom Box strokes on unmount.

## Performance & UX Optimizations

- **Lower Handwriting Latency**: Deferred snapshots for pen/shape/tape strokes, zero-clone live stroke previews, single `getBoundingClientRect()` per frame with coalesced sample deduplication, dirty-rect clearing on live pen overlays, precomputed move-snap bounds, quickselect auto-shape recognition, and zero-allocation page-cached Undo snapshots.
- **Faster Rendering & Lower Memory**: Compiled `Path2D` and text-wrap caching in `Renderer`, 4-slot infinite dot-tile LRU, offscreen minimap caching, synchronous paginated image fast path, async `canvas.toBlob()` PNG encoding, and removal of synchronous scroll repaints.
- **Faster Search, Lighter Obsidian Overhead & Startup**: Plain-text pre-filtering and O(1) per-page match indexing in `PdfSearchController`, container-scoped tooltip `MutationObserver` (eliminating global `document.body` subtree observation during Markdown editing), lazy startup loading for Library/Elements, linear O(N) annotation chapter export, deduplicated `styles.css`, link URL editing, and no-op inline edit Undo suppression.

## Installation

Download **main.js**, **manifest.json**, and **styles.css**, or extract **inkflow.zip** into your vault's `.obsidian/plugins/inkflow/` folder. BRAT can install/update directly from `Meru-tea/inkflow`.

## Validation

- `npm run build` (`tsc --noEmit` + esbuild) and `npm run package` pass cleanly (`0.8.1`).
- All 14 repository verification suites pass via `npm test`, plus 12 targeted regression & optimization checks.
