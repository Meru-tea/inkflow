# Changelog

## 0.8.1

- **High & Medium Priority Bug Fixes**:
  - **PDF Embeds & Sidecar Refresh**: Scoped PDF/notebook resource keys by `${path}:${mtime}` in `embed.ts` to prevent cross-document PDF cache collisions, incorporated sidecar mtime into embed cache keys, and added `notifyPdfSidecarChanged` to live-refresh mounted PDF embeds on save/rename.
  - **Audio Recording & Undo**: Guarded `formatAudioTime` against `NaN`/`Infinity`, released microphone tracks on `MediaRecorder` startup failure, handled WebM `Infinity` durations, cleaned up pending seek listeners, preserved `AudioNote.mime` in `parseBook`, and included `audioNotes` in undo/redo snapshots.
  - **Active Recall Review Mode**: Keyed review snapshots by `page.id` instead of `WeakMap<Page>` so undo/redo clones stay tracked; added `withoutReviewMutations` and `reapplyAfterHistory` so autosaves, snapshots, and exports remain canonical without resetting live review progress.
  - **Eraser & Geometry Robustness**: Clamped standard-eraser `ChunkIndex` bounds, guarded zero-width/zero-height strokes against division-by-zero loops, replaced `Math.min(...xs)` spread in `splitErasedStroke` to prevent stack overflow on large polygons, and expanded tape erase dirty rects with rotated AABBs.
  - **PDF Annotations, Multi-Column Selection & Resize**: Added full `M/L/H/V/Z` SVG path tracking in `pdf-annotations.ts` `clipCommands`, banded multi-column `mergeLineRects` so column gutters are never bridged, scaled `bw`/`bh` and `pdfMarkup.quadPoints` accurately during resize, guarded malformed PDF annotation `rect` arrays, supported 3/8-digit hex + layer opacity in native PDF export, and destroyed `loadingTask` on `PDFs.clear()`.
  - **Layers, Clipboard, Sidebar & Lifecycle**: Enforced page/layer lock checks, z-order preservation, and relative opacity adjustment in `mergeLayerDown`; coalesced font-size, line-height, and layer-opacity slider drags into single Undo entries; cloned pasted resources, stripped cross-book `recordedAt`/`pdfAnnotationId`, cleared dangling connector bindings, and used rotated AABBs for element assets; deduplicated multi-tab PDF rename handling and cleaned up injected PDF action buttons on unload; separated paged sidebar header from `.pb-sidebar-body` to keep search focus, deduped outline/bookmarks, ensured `page.cleanup()` in `pdfTextLayer`, upgraded `dataFingerprint` to full dual-FNV hashing with concurrent `inFlightWriteSigs`, blocked paged-to-infinite transfers, and finished active Zoom Box strokes on unmount.
- **Performance Optimizations**:
  - **Handwriting Latency & Rendering**: Deferred undo snapshots on pen/shape/tape/selection-only gestures, added zero-clone `inkStrokePreview`, cached `getBoundingClientRect()` once per `pointerMove` with coalesced event deduplication, added dirty-rect clearing (`penPreviewRects`) during live pen previews, precomputed move-snap bounds, upgraded `SnapshotStore` with zero-allocation field diffing and page-level `WeakMap` caching, cached compiled `Path2D`/tape outlines/pencil patterns/text wraps in `Renderer`, added zero-rotation fast path in `itemAABB` and 4-entry dot-tile LRU, replaced `auto-shape` sort with quickselect, cached offscreen minimap rendering and `contentBounds`, enabled sync image fast path in paginated `paint()`, removed synchronous scroll `paintUI`, batched ruler ticks, and switched PNG encoding to async `canvas.toBlob()`.
  - **Search, Tooltips & Startup**: Added lightweight `pageTextCache` and `page.pdfText` pre-filtering plus O(1) `matchesByPage` indexing in `PdfSearchController`, replaced global `document.body` subtree `MutationObserver` in `tooltips.ts` with shallow body + scoped container observers, and made Library index & elements loading lazy instead of blocking plugin startup.
- **Engineering & UX Polish**:
  - Consolidated 4 historical override waves in `styles.css` while preserving all mobile `touch-action` and layout invariants.
  - Optimized annotation export chapter tracking to O(N), preserved `> ` callout quoting on multiline comments, and anchored `mergeSyncedSection` end-marker search after `startMarker`.
  - Coalesced PDF text selection bar triggers, batched floating-pill/eyedropper `saveSettings()` calls, enabled editing link target URLs in `editItem`, skipped no-op Undo snapshots on unchanged inline text edits, and aligned keyboard width bounds (`0.5–30`).

## 0.8.0

- **New Offline Productivity Features**:
  - **Interactive Visual Crop Overlay**: Drag 8 handles directly on images and PDF pages with live percentage readouts to crop cleanly without manual coordinate math (`src/crop-overlay.ts`).
  - **Offline LaTeX Math Formula Objects**: Insert and edit LaTeX formulas (`F`) rendered offline via Obsidian's bundled MathJax into crisp standalone vector SVG resources (with offline fallback SVG), searchable and exportable to PDF/SVG (`src/formula.ts`).
  - **Virtual Drafting Ruler**: Toggleable, draggable, and 15°-snapping on-page ruler (`G`) with cm/px graduation ticks and live pen-edge snapping + stroke length readout (`src/ruler.ts`).
  - **Area Excerpt Tool**: Drag any rectangular region on a page or PDF to save a high-resolution PNG snapshot into your vault, copy an Obsidian Markdown snippet with a stable page backlink, or append directly to a chosen Markdown note (`src/excerpt.ts`).
  - **Annotation Digest & Incremental Markdown Sync**: Export highlights, underlines, sticky notes, formulas, and page OCR summaries grouped by page, color, or outline chapter, and incrementally re-sync inside `<!-- inkflow-sync:start/end -->` markers while preserving manual writing (`src/annotation-export.ts`).
  - **Local Audio Recording & Ink Timeline Replay**: Record offline vault audio via `MediaRecorder` while strokes automatically attach `recordedAt` timestamps; replay highlights strokes in sync and clicking stamped strokes seeks audio (`src/audio-sync.ts`).
  - **Active Recall Review Mode & Spaced Repetition Flashcards**: Non-destructively cover mask tapes and answer/mask layers for active recall review (step-reveal, 3-second auto-rehide, peek answer layers, exact state restoration on exit/save) and export Obsidian Spaced Repetition flashcards (`src/review-mode.ts`).
  - **Eye-Care Reading Filters & Page OCR / Summary**: Toggle non-destructive warm sepia / inverted dark reading filters (never mutating saved or exported colors), and edit searchable per-page summaries (`page.ocr`) with optional desktop-only offline CLI OCR via safe shell-free `execFile` (`src/ocr.ts`).
- **Existing Feature Upgrades**:
  - **PDF Reading & Markup**: Merge multi-line PDF selections into unified multi-quad markup items, support vertical CJK text column merging, upgrade the sidebar into 4 tabs (Pages / TOC / Bookmarks / Annotations), and export custom `page.outline` headings into PDF bookmarks.
  - **Drawing & Manipulation**: Live straight-line preview with ±8° snapping to 0°/45°/90°, 8-handle resize frame with image/formula aspect-ratio lock + 15° rotation snap + dimension/angle HUD, full brush-style eyedropper, and direct on-canvas Zoom Box dragging.
  - **Complete Layer Controls**: Rename layers, reorder up/down, adjust per-layer opacity (10%–100%, reflected on canvas, SVG, and PDF export), move current selection to a layer, merge down, and clear layer.
  - **Markdown Embeds & Links**: Deduplicated embed mounting via `WeakSet`, direct ```` ```inkflow ```` embedding of annotated PDF pages with click-to-jump, and vault note/PDF picker when inserting links.
  - **Search & Library Navigation**: Search indexes formulas, `pdfMarkup.contents`, and `page.ocr` while excluding hidden layers; Library search displays clickable page-level match pills that jump straight to the matching page.
  - **Immersive Mobile Experience**: Draggable floating pen pill in immersive mode, pan inertia speed clamping, multi-touch tap guards, and crisp pen-after-pinch redraw.
  - **Engineering & CI**: Added unified `npm test` runner (`scripts/run-tests.mjs`), comprehensive `scripts/check-v080.mjs`, `versions.json` verification in `package-release.mjs`, clean runtime-only license packaging in `build.mjs`, PR/Push CI workflow (`.github/workflows/ci.yml`), and test-gated single-trigger release workflow.
- **High & Medium Priority Bug Fixes**:
  - Capped cumulative `expandPageMargins` (<= 4000 px/side, <= 10000 px total), fixed plain-page `resetPageMargins`, and clamped `cropPage` `backgroundCrop` within `[0, 1]` when margins are present.
  - Added `&pageNum=` fallback and deferred `pendingPageTarget` jump for `obsidian://inkflow` PDF links across sessions and reloads.
  - Fixed sticker import image cache collision by isolating decode keys per import.
  - Preserved hidden-layer items, `layers`, `activeLayerId`, `ocr`, and `audioNotes` during PDF source write-back, and synchronized hidden-layer/resolved filtering across PDF, PNG, SVG, and infinite canvas exports.
  - Fixed eraser takeover tool restoration, incremental undo/redo item diffing & toolbar sync, rotated PDF text layer & multi-page selection repaint, Zoom Box aspect sync & S Pen eraser/straight-line/scribble parity, layer/page lock enforcement across align/flip/connectors/delete/clear/properties, tooltip `MutationObserver` cleanup, 3/8-digit hex normalization & WCAG contrast, and `.pb-root` overlay positioning + batch/lock badge spacing.

## 0.7.0

- **Global Uniform Pixel-Size Eraser**:
  - Unified eraser radius across notebooks and zoom levels using a globally persisted CSS-pixel setting (`eraserSize`, 4–80 px, default 22 px) synchronized live across all open views (`syncAllViews`), so the eraser feels identically sized on screen regardless of page zoom.
- **Core Performance, Rendering & Export Improvements**:
  - **Incremental Undo / Redo**: Item-only undo/redo now repaints affected visible pages and updates sidebar thumbnails incrementally without rebuilding the entire DOM or re-rendering PDF backgrounds; infinite canvas undo/redo restores `viewport` and `bookmarks` and clears stale search caches.
  - **Unused Resource Garbage Collection**: Added automatic safe pruning of unreferenced image/PDF resources during save (preserving references still held by the undo/redo stack) plus a manual 「清理冗余资源」 command and menu entry.
  - **Distinct Pen Physics & Full Favorite Presets**: Differentiated stroke engines per pen (`fountain` velocity + nib angle modulation, `brush` start/end taper & richer pressure range, `pencil` micro-roughness + cached graphite grain texture) and persisted/edited `sensitivity`, `flatness`, and `stability` per favorite slot.
  - **Mobile Pan Inertia & Large PDF Lazy Outline/Links**: Added light inertial damping for single-finger non-ink panning on mobile, and upgraded large PDF quick-open shells to load document outline bookmarks (`pdf.getOutline()`) and lazily resolve per-page PDF links on viewport entry.
  - **Word-Aware Text Wrapping, Export Scale & Clean Dependencies**: Upgraded text/table wrapping to keep English words intact in mixed CJK/Latin prose, wired configurable `exportScale` (`1×` / `1.5×` / `2×` / `3×`) into PDF and PNG exports, and moved `polygon-clipping` into `devDependencies`.
- **PDF Reading & Annotation**:
  - **PDF Text Selection Native Markup Bar**: Selecting text in reading mode pops up a lightweight floating bar for 4-color native PDF `Highlight`, `Underline`, `StrikeOut`, quoted sticky notes, and copying Markdown quotes with page backlinks.
  - **PDF / Paper Margin Expansion**: Expand virtual left/right/top/bottom writing margins on the current page or all pages (or reset back), keeping background rendering, `.pb-text-layer`, document search, and exported PDF `MediaBox`/`CropBox` aligned while preserving native selectable PDF text.
- **Tablet & Productivity Workflows**:
  - **Two-Finger Tap Undo / Three-Finger Tap Redo**: Added toggleable multi-finger tap gestures (`touchUndoRedo`) in Settings and the stylus/palm-rejection panel.
  - **Local Magnified Writing Box (Zoom Box)**: Docked high-magnification writing window (`2×` / `2.5×` / `3.5×`) with live target frame overlay, manual step/newline controls, and automatic advance/line-wrap when writing into the right edge zone.
  - **Reusable Stickers & Elements Library**: Save any canvas selection as a reusable asset or import PNG stickers into a vault-wide library (`elements.json`, preloaded with 4 built-in vector stamps) with category filtering, canvas previews, and viewport-centered insertion.
  - **Lightweight Page Layers**: Per-page multi-layer support (up to 5 layers with active selection, visibility, locking, z-ordering, and mask-tape reveal-all integration), fully backwards-compatible with single-layer notebooks.
  - **Sidebar Multi-Select Batch Page Management**: Batch-select pages via toggle or `Ctrl/Cmd+Click` to rotate, apply paper templates, export subset PDFs, copy/move to another notebook, or delete pages in bulk.

## 0.6.2

- **PDF Sidecar, Rename & Extension Fixes**:
  - Coordinated open-PDF rename (`handleSourcePdfRename`) so renaming a PDF currently open in `PdfInkFlowView` updates `vaultPath`/`name`/`title`, migrates the sidecar atomically without leaving orphaned files or triggering false sync-conflict backups, and updates referenced resource names in other open notebooks.
  - Fixed `PdfInkFlowView` sync-conflict backup folder creation to use `ensureAdapterFolder()` instead of `vault.createFolder()`, avoiding failures on hidden dot-prefixed sidecar folders (such as `.inkflow-annotations/`).
  - Made `.pdf` and imported image/notebook extension checks case-insensitive (`isPdfExtension`) across commands, file menu, protocol links, auto-open, import/export, and rename handlers, and added a per-leaf re-entrancy guard (`switchingPdfLeaves`) to prevent concurrent PDF view switches.
- **File Naming, Presets & Settings Sync**:
  - Fixed `unique(path)` to compute extension offsets on the normalized path so extensionless files or paths with dots in parent folders are no longer truncated.
  - Fixed deleted custom colors being resurrected into `presetColors` on reload, and fixed palette `history` tab edit mode so clicking a swatch removes it from history (with case-insensitive preset deduplication).
  - Toggling `fingerInk`, `leftHanded`, or `toolbarBottom` in settings now immediately updates all open notebook and PDF views via `syncSettings()`.
- **Editing, Objects & Selection**:
  - Implemented horizontal and vertical flipping (`flipX` / `flipY`) for image objects across Canvas rendering, PDF raster export, SVG export, and `parseBook` serialization.
  - Fixed `transferObjects()` to block transfers into locked pages, skip locked items during move, remap IDs/groups/connector bindings, prune dangling bindings, and repaint visible target pages in continuous/spread layout.
  - Fixed inline text editing undo so height changes are captured in the undo snapshot, preserved sticky note background/text contrast when changing text styles, clipped unrotated inline editors to the stage bounds so they do not overlap the toolbar on scroll, and placed pasted text/imported Markdown inside the visible viewport.
  - Guarded `localPoint()` against division by zero on zero-dimension objects, scaled freehand lasso dashes by zoom, and fixed paged PNG export canvas memory cleanup (`try/finally`).
  - Fixed `saveTemplate()` to copy only resources referenced by the current page instead of the entire book, and sanitized `#`/`[`/`]` characters in template/exported filenames.
- **Search, Popovers & UI Polish**:
  - Added bounded LRU eviction (120 pages) to PDF search text run cache, IME composition guard on the search input, resolved-comment filtering (`showResolved`) for item matches, and vertical/rotated PDF text highlight slicing along the Y-axis.
  - Added an inline color picker inside the pen favorites popover, fixed cover spine color custom picker tracking, normalized 3-digit hex and invalid color inputs in `colorControl`, and stopped `editTable` from stealing focus on row/column edits.
  - Moved accessible tooltip label spans into a shared hidden container on `document.body` (fixing broken `:last-child` CSS layouts) while preserving `pbPopoverKey` for popover toggle/dismiss matching.
  - Replaced remaining legacy branding text (`Goodnotes`) in templates and `styles.css` with `InkFlow` / `标准尺寸`, and removed duplicated infinite-canvas CSS rules.

## 0.6.1

- **Large PDF Quick Open**: PDFs larger than 24 MB or 250 pages now open with lightweight page shells instead of eagerly importing every page's text, native annotations, previews and outline. Very large PDFs default to single-page layout, and sidebar thumbnails allocate their canvas only when visible. Existing native annotations remain visible as PDF background and are preserved on export/write-back.
- **Input and Touch Fixes**: The selection interaction canvas is limited to the page plus a small margin (no longer steals pointers from other pages and keeps `touch-action:none`); undo/redo/clear commit the inline text editor first; a new pen stroke can supersede an eraser still finalizing; `pointercancel`/`lostpointercapture` commit moved pen/shape/tape/lasso gestures. Mobile keyboard resize no longer closes popovers, and sidebar search no longer rebuilds during IME composition.
- **Clipboard Separation**: `Ctrl/Cmd+V` is left to the native system clipboard; internal selection paste is `Ctrl/Cmd+Shift+V` (and the toolbar button), fixing internal clipboard hijacking. Copy/paste and page copies now remap connector bindings.
- **PDF Reliability**: Sidecar writes read-before-write and preserve external changes as `.sync-conflict-*.inkflow`; PDF rename updates open notebook resources and no longer overwrites a newer migrated sidecar; `obsidian://inkflow` PDF links open the annotation view; permission-encrypted PDFs can be exported with `ignoreEncryption`; write-back preserves book/page metadata; native links are preserved when no link map was imported; failed PDF workers reset.
- **Robustness**: Settings and `parseBook` sanitize malformed arrays/text/color/opacity/fontSize/page fields; save failures stop auto-retrying until the next edit; locked pages block toolbar paste; locked connectors are not rewritten; `Mod+Shift+0` fit-width and zero-distance pinch zoom are fixed.
- **Compatibility**: Notebook extension checks are case-insensitive; `.inkflow` and legacy `.penbook` files, links, embeds and sidecars remain supported.

## 0.6.0

- **Rebrand to InkFlow (Independent Repository)**:
  - Rebranded plugin ID to `inkflow` and display name to **InkFlow**, migrating build and release artifacts to `release/inkflow/` and `inkflow.zip` while preserving MIT attribution to `wangcccccct/penbook`.
  - Introduced the `.inkflow` primary notebook extension, `format: "inkflow"`, `obsidian://inkflow` protocol links, ```` ```inkflow ```` code blocks, `.inkflow-annotations/` hidden PDF sidecar directory, and `InkFlow-annotations.json` PDF archive attachment.
  - **Full Dual-Compatibility**: Seamlessly opens, searches, merges, transfers, and live-embeds legacy `.penbook` notebooks (`format: "penbook"`), supports legacy `obsidian://penbook` links, ```` ```penbook ```` code blocks, `Penbook-annotations.json` PDF archives, legacy `.penbook-annotations/` sidecar auto-loading/migration, and legacy `data.json` settings migration.

## 0.5.4

- **Persistent Pen Selection**: Remember the last selected pen type (including the last active pen inside the fountain/ballpoint/brush group), ink color, and stroke width across notebooks and restarts.
- **Direct PDF Sidecar Annotation & Anti-OOM Hardening**:
  - Support external `vaultPath` PDF resources so annotating or importing vault PDFs no longer embeds multi-megabyte base64 PDFs into JSON.
  - Added `PdfPenbookView` (`penbook-pdf-view`) with lightweight sidecar ink storage in the hidden `.penbook-annotations/` folder (configurable in settings, auto-migrated on PDF rename/move), one-click toggle button in Obsidian's native PDF viewer header, optional "Open PDFs directly in Penbook" setting, and "Write back to source PDF" with duplicate-annotation suppression.
  - Removed redundant full-book `JSON.parse()` re-parsing during `flush()`, replaced large cached strings with compact fingerprints, and added mobile-specific canvas pixel, PDF cache, off-screen release margin, and undo-history memory budgets.
- **Preserve Scroll Position on Image Insert & Page Operations**: Inserting/pasting images places them in the visible viewport area and selects them without full DOM rebuilds; adding, copying, rotating, cropping, deleting pages, and toggling reading mode all keep the exact scroll position.
- **Cross-Page Object Dragging**: Drag any selected objects (images, strokes, text, shapes, etc.) seamlessly across pages in continuous scroll mode with live viewport-overlay preview, edge auto-scrolling, target page highlight, coordinate conversion, locked-page guard, and single-step undo.

## 0.5.3

- **Real-Time Curved Stroke Engine & High-Res Canvas Quality Presets**: Smoother real-time curved stroke rendering and configurable Standard / High / Ultra canvas render quality presets.

## 0.5.2

- **Zoom Edge Clipping & Paginated Pan**: Fixed horizontal edge clipping when zoomed in and improved paginated pan behavior.

## 0.5.1

- **Sync Conflict Protection & Safe Flush**: Added `dirtyVersion` / `inFlightWrite` tracking in `PenbookView` to ignore vault echo writes, preserve local unsaved edits while saving remote sync conflicts to `.sync-conflict-<timestamp>.penbook` backups, and flush open destination leaves before `transferPage()`.
- **0.7s Hold-to-Eraser Race & Interrupt Fix**: Cleared active shape timers/snapped state when hold-to-eraser triggers, scoped `cancelPenHold()` to the active pointer, removed the racy `setTimeout(..., 0)` tool restore, and restored `penHoldBefore` consistently on both commit and cancel/interrupt.
- **Infinite Canvas Eraser Clip & Table/Link Resize**: Added `infiniteEraserClipRegion()` 2px screen-space padding in `repaintEraserRegion()` to prevent anti-aliased stroke edge artifacts, and updated `bw`/`bh` during `table` and `link` resize gestures.
- **PDF Underline / StrikeOut / Squiggly Rendering**: Canonicalized imported PDF `quadPoints` to prevent bowties and rendered `Underline`, `StrikeOut`, and `Squiggly` markups as stroked paths across Canvas, SVG export, and PDF appearance streams while keeping `Highlight` as `multiply`-blended filled quads.
- **Stylus Zero-Pressure, `fingerInk` Pinch & Incremental Library Cache**: Mapped `mouse` zero-pressure to `0.5` while keeping pen/touch `0` at minimum `0.05^gamma`, allowed 2-finger pinch zoom to cancel incipient touch strokes in `fingerInk` mode, and added an `mtime`/`size`-cached `LibraryIndex` (`library-index.json`) to avoid re-parsing unchanged notebooks.

## 0.5.0

- **Pen Favorites Dock (A1)**: Added up to 6 customizable quick-switch pen presets in the context bar with persistent settings and long-press/right-click slot management.
- **Scribble-to-Erase, Hold-to-Adjust Shapes & Bound Connectors (A2)**: Added back-and-forth scribble stroke erasing, continuous post-snap shape adjustment while holding the pen, shape anchor snapping with straight/elbow/curved bound connectors that follow shape transforms, and double-click centered text labels inside closed shapes.
- **Rectangular Marquee, Smart Guides & Selection Tools (A3)**: Added lasso/marquee selection toggle, grid snap and smart edge/center alignment guides while dragging, 8-way align/distribute, horizontal/vertical flip, and selection filtering by object kind.
- **In-Document Full-Text Search (B1)**: Added `Ctrl/Cmd+F` floating search bar supporting PDF text coordinates (with rotation and crop support) and canvas text/sticky/table/shape items across paged and infinite notebooks with match highlighting and navigation.
- **Native Live Embeds (C1)**: Added `![[Notebook.penbook#pageOrBookmark]]` live embed rendering in Markdown Reading View, Live Preview, and Obsidian Canvas with `mtime`-keyed LRU caching, auto-refresh on file modification, upgraded `penbook` codeblocks, and one-click embed link copying.

## 0.3.1

- Use Obsidian's settings heading and CSS APIs to satisfy current community review checks.
- Keep the release manifest name aligned with the directory listing and terminate its description with accepted punctuation.

## 0.3.0

- Preserve standard annotation subtypes, original appearance streams, comments, attachments, popup/reply relationships, and form values when importing and exporting PDFs.
- Select, move, resize, rotate, copy, delete, and edit comments on native annotations. Keep their source PDF embedded when copying them to another notebook.
- Preserve FreeText appearances until text/style changes; regenerate the appearance and retain font size/color when edited.
- Preserve complex/native annotations as movable objects with their original data and a preview. This does not add media playback, 3D interaction, form filling, digital signing, or applying redactions.
- Add regression coverage for 26 subtypes at four page rotations, plus links/popups, attachment bytes, replies, hidden fields, radio groups, deletion, and transformed copies.
- Package installable release assets with local PDF resources, licenses, and SHA-256 checksums.

## 0.2.0

- Keep every imported PDF embedded in the notebook, including files above 150 MB. Use chunked encoding, bounded caches, and shared PDF export resources.
- Copy and cut selections across notebooks, including their image resources and groups.
- Edit table cells and change row/column counts.
- Export strokes, text, shapes, tables, and tape as SVG vectors.
- Import PDF outlines and follow native PDF links; preserve destinations when merging pages.
- Convert common standard PDF annotations into editable objects and export standard annotation objects. Preserve Penbook-specific details in an embedded annotation archive.
- Crop PDF pages with support for rotated pages and native text selection.
- Bundle PDF.js 6.4.299; keep the PDF parser and its assets local.
