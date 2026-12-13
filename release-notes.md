# InkFlow 0.6.1

InkFlow 0.6.1 is a reliability and large-document release on top of 0.6.0:

## Fixes & Improvements

- **Large PDF Quick Open**:
  - PDFs larger than 24 MB or 250 pages now open with lightweight page shells instead of importing every page's text, native annotations, previews and outline before the first render.
  - Very large PDFs default to single-page layout; sidebar thumbnails allocate their canvas only when visible.
  - Existing native PDF annotations remain visible as the PDF background and are preserved on export/write-back.
- **Input and Touch**:
  - The selection interaction canvas is limited to the page plus a small margin, so it no longer steals pointers from other pages and keeps `touch-action:none`.
  - Undo/redo/clear commit the inline text editor first.
  - A new pen stroke can supersede an eraser that is still finalizing.
  - `pointercancel` / `lostpointercapture` commit moved pen, shape, tape and lasso gestures.
  - Mobile keyboard resize repositions instead of closing popovers; sidebar search no longer rebuilds during IME composition.
- **Clipboard**:
  - `Ctrl/Cmd+V` is left to the native system clipboard.
  - Internal selection paste is `Ctrl/Cmd+Shift+V` or the toolbar button.
  - Copy/paste and page copies remap connector bindings.
- **PDF Reliability**:
  - Sidecar writes read-before-write and preserve external changes as `.sync-conflict-*.inkflow` backups.
  - PDF rename updates open notebook resources and migration no longer overwrites a newer sidecar.
  - `obsidian://inkflow` PDF links open the annotation view.
  - Permission-encrypted PDFs can be exported with `ignoreEncryption`.
  - Write-back preserves notebook and page metadata; native links are preserved when no link map was imported.
- **Robustness**:
  - Settings and `parseBook` sanitize malformed text, color, opacity, fontSize, paper and spacing fields.
  - Save failures stop auto-retrying until the next edit.
  - Locked pages block toolbar paste; locked connectors are not rewritten.
  - `Mod+Shift+0` fit-width and zero-distance pinch zoom are fixed.
  - Notebook extension checks are case-insensitive; `.inkflow` and legacy `.penbook` compatibility is retained.

## Installation

Download **main.js**, **manifest.json**, and **styles.css**, or extract **inkflow.zip** into your vault's `.obsidian/plugins/inkflow/` folder. BRAT can install/update from `Meru-tea/inkflow`.

## Validation

- `npm run build` (`tsc --noEmit` + esbuild) passes.
- Repository checks pass: view stability, library index, search, selection/connectors, erasure regression, shortcuts, PDF markup and standard annotations.
