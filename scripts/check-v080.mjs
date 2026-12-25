import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const obsidianShimPlugin = {
  name: 'obsidian-shim',
  setup(b) {
    b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'shim' }));
    b.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({
      contents: `
        export class Setting { addButton() { return this; } addSlider() { return this; } addText() { return this; } setName() { return this; } setDesc() { return this; } }
        export class Modal { constructor(app) { this.app = app; } open() {} close() {} }
        export class FuzzySuggestModal extends Modal {}
        export class Notice { constructor(msg) { this.message = msg; } }
        export class FileView { async onLoadFile() {} async onUnloadFile() {} }
        export class TextFileView extends FileView {}
        export class MarkdownRenderChild { constructor(el) { this.containerEl = el; } register() {} }
        export class Menu { addItem() { return this; } showAtMouseEvent() {} }
        export class Scope { register() {} }
        export class TFile {}
        export const Platform = { isMobile: false };
        export const normalizePath = p => String(p).replace(/^\\/+/, '').replace(/\\/+/g, '/');
        export const parseLinktext = s => { const [path, subpath = ''] = String(s).split('#'); return { path, subpath }; };
        export const setIcon = () => {};
        export const addIcon = () => {};
        export const loadMathJax = async () => {};
        export const renderMath = () => null;
      `,
      loader: 'js',
    }));
  },
};

const viewSource = (await readFile('src/view.ts', 'utf8')).replace(/^import .*;\r?\n/gm, '');
const stylesCss = await readFile('styles.css', 'utf8');
const tooltipsSource = await readFile('src/tooltips.ts', 'utf8');

const bundle = await build({
  stdin: {
    contents: `
      import { PDFDocument } from 'pdf-lib';
      import { SHORTCUTS, EDIT_ACTIONS, SELECTION_ACTIONS, shortcutAction, shortcutHint } from './src/shortcuts';
      import { pageAtOffset } from './src/page-navigation';
      import { NOTEBOOK_EXT, isNotebookExtension, isPdfExtension, newBook, newPage, parseBook, item, stroke, contains, localPoint, inPolygon, encode, decode, resourceUrl, normalizeHexColor, hexToRgb01, contrastColor, clone, uid, isInfiniteBook, normalizeInfinitePaper, DEFAULT_INK } from './src/model';
      import { copyPages } from './src/page-transfer';
      import { selectionClipboard, pasteItems } from './src/selection-clipboard';
      import { historyWeight, SnapshotStore } from './src/history';
      import { extendLaserTrail } from './src/laser';
      import { A4_HEIGHT, A4_WIDTH, INFINITE_MAX_ZOOM, INFINITE_MIN_ZOOM, adaptiveGridStep, buildVirtualExportPage, clampInfiniteZoom, computeA4Tiles, contentBounds, drawInfiniteBackground, filterVisibleItems, fitCameraToBounds, itemAABB, pinchTransform, rectsIntersect, renderInfiniteExportCanvas, screenToWorld, visibleWorldRect, worldToScreen, zoomAtScreenPoint } from './src/infinite';
      import { alignItems, computeMoveSnap, filterSelectionByKind, flipItems, itemsInRect } from './src/selection-tools';
      import { CONNECTABLE_SHAPES, adjustSnappedShape, clearDanglingBindings, computeConnectorPoints, findNearestAnchor, findScribbleTargets, getShapeAnchors, isScribbleGesture, updateBoundConnectors } from './src/shape-connectors';
      import { PdfSearchController, drawSearchHighlights, extractPageTextRuns, findMatchesInRuns, findItemTextMatches } from './src/pdf-search';
      import { buildStrokeOutline } from './src/stroke-engine';
      import { collectReferencedResources, pruneUnusedResources } from './src/resources';
      import { cropPage, rotateCrop, expandPageMargins, resetPageMargins, pageContentRect } from './src/page-crop';
      import { PdfSelectionBar, mergeLineRects, buildPdfMarkupItems, formatMarkdownQuote } from './src/pdf-selection';
      import { ZoomBoxController, clampZoomBox, defaultZoomBox, advanceZoomBox, newlineZoomBox, zoomBoxLocalToPage } from './src/zoom-box';
      import { wrapText } from './src/table';
      import { DEFAULT_PEN_FAVORITES, MAX_PEN_FAVORITES, normalizePenFavorites, upsertPenFavorite, renderPenFavoritesDock } from './src/pen-favorites';
      import { DEFAULT_LAYER_ID, getPageLayers, ensurePageLayers, activeLayerIdFor, itemLayer, itemLayerOpacity, effectiveItemOpacity, isItemVisibleOnPage, isItemLockedOnPage, isActiveLayerWritable, sortItemsByLayer, renameLayer, setLayerOpacity, moveLayer, mergeLayerDown, clearLayer, moveItemsToLayer } from './src/layer-model';
      import { openLayersPopover } from './src/layers';
      import { ElementLibrary, normalizeAssetBounds, openElementsPopover } from './src/elements';
      import { applyPdfCrop, writePdfNavigation } from './src/pdf-annotations';
      import { createPdfPageShells, loadPdfPageLinks } from './src/pdf-import';
      import { itemSvg } from './src/svg-export';
      import { Renderer } from './src/render';
      import { buildLibraryEntry, findLibraryPageMatches } from './src/library-index';
      import { openVisualCropOverlay, normalizeCropSelection } from './src/crop-overlay';
      import { openFormulaModal, renderLatexToSvg, buildFallbackFormulaSvg } from './src/formula';
      import { VirtualRulerOverlay, createDefaultRuler, snapRulerAngle, rulerEdgeSegments, snapPointToRuler, formatRulerLength } from './src/ruler';
      import { appendExcerptToNote, cropCanvasRegionToPng, formatExcerptMarkdown } from './src/excerpt';
      import { buildAnnotationMarkdown, collectBookAnnotations, mergeSyncedSection, buildStablePageUrl, colorGroupLabel } from './src/annotation-export';
      import { AudioReplayBar, findItemsAtAudioTime, formatAudioTime, resolveVaultResourceUrl, startLocalAudioRecording } from './src/audio-sync';
      import { ReviewModeSession, buildSpacedRepetitionCards } from './src/review-mode';
      import { openPageOcrModal, parseCommandTokens } from './src/ocr';

      const formatEmbedLink = (p, id) => '![[' + p + (id ? '#' + id : '') + ']]';
      const PEN_ICONS = { fountain: '', ballpoint: '', brush: '', pencil: '', highlighter: '' };
      const SHAPE_ICONS = { auto: '', rectangle: '', ellipse: '', triangle: '', line: '', arrow: '', diamond: '', rounded: '' };
      const ERASER_ICONS = { stroke: '', pixel: '' };
      const SELECT_ALL_ICON = '', LASER_ICON = '';
      const UI_ICONS = { check: '', close: '', tune: '', eyedropper: '', bold: '', italic: '', alignLeft: '', alignCenter: '', alignRight: '', lineHeight: '', pin: '', tape: '', dot: '', marquee: '' };
      const ICONS = { rotate: '', lasso: '', guides: '', align: '', flip: '', filter: '', marquee: '', layers: '', sticker: '', zoomBox: '', margins: '', batch: '', ruler: '', formula: '', mic: '', play: '', pause: '', review: '', moon: '', excerpt: '', markdown: '', outline: '', eye: '', eyeOff: '', ocr: '' };
      const actionIcon = () => 'settings';
      const FileView = class { async onLoadFile() {} async onUnloadFile() {} };
      const TextFileView = class extends FileView {};
      const Platform = { isMobile: false };
      const ensureAdapterFolder = async () => {};
      const hasPdfSidecar = async () => false;
      const readPdfSidecar = async () => null;
      const removePdfSidecar = async () => {};
      const sanitizeFolder = f => f || '.inkflow-annotations';
      const writePdfSidecar = async () => '';
      const notices = [];
      const Notice = class { constructor(msg = '') { notices.push(msg); } };
      const icon = () => {}, pathIcon = () => {}, dropdownIcon = () => {};
      const rememberAnchor = () => {}, dismissPopoverFor = () => false, toolAnchor = () => null, sizeControl = () => {};
      const form = async () => null;
      const confirmAction = async () => true;
      const normalizePath = p => p.replace(/^\\/+/, '').replace(/\\/+/g, '/');
      ${viewSource}
      export {
        PDFDocument, newBook, newPage, parseBook, item, stroke, clone, uid, notices,
        normalizeHexColor, hexToRgb01, contrastColor,
        cropPage, rotateCrop, expandPageMargins, resetPageMargins, pageContentRect,
        mergeLineRects, buildPdfMarkupItems,
        DEFAULT_LAYER_ID, getPageLayers, ensurePageLayers, itemLayerOpacity, effectiveItemOpacity,
        isItemVisibleOnPage, isItemLockedOnPage, sortItemsByLayer,
        renameLayer, setLayerOpacity, moveLayer, mergeLayerDown, clearLayer, moveItemsToLayer,
        alignItems, flipItems, filterSelectionByKind,
        findNearestAnchor, updateBoundConnectors,
        A4_WIDTH, A4_HEIGHT, computeA4Tiles, buildVirtualExportPage,
        findItemTextMatches,
        writePdfNavigation, itemSvg, Renderer,
        buildLibraryEntry, findLibraryPageMatches,
        normalizeCropSelection,
        buildFallbackFormulaSvg, renderLatexToSvg,
        createDefaultRuler, snapRulerAngle, rulerEdgeSegments, snapPointToRuler, formatRulerLength,
        formatExcerptMarkdown,
        collectBookAnnotations, buildAnnotationMarkdown, mergeSyncedSection, buildStablePageUrl, colorGroupLabel,
        findItemsAtAudioTime, formatAudioTime,
        ReviewModeSession, buildSpacedRepetitionCards,
        parseCommandTokens,
        SHORTCUTS, shortcutAction,
      };
    `,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  plugins: [obsidianShimPlugin],
  loader: { '.svg': 'text' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});

const mod = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const {
  PDFDocument, InkFlowView, straightLinePoints,
  newBook, newPage, parseBook, item, stroke, clone, uid,
  normalizeHexColor, hexToRgb01, contrastColor,
  cropPage, expandPageMargins, resetPageMargins,
  mergeLineRects, buildPdfMarkupItems,
  ensurePageLayers, itemLayerOpacity, effectiveItemOpacity,
  isItemVisibleOnPage, isItemLockedOnPage, sortItemsByLayer,
  renameLayer, setLayerOpacity, moveLayer, mergeLayerDown, clearLayer, moveItemsToLayer,
  alignItems, flipItems, filterSelectionByKind,
  findNearestAnchor, updateBoundConnectors,
  A4_WIDTH, A4_HEIGHT, computeA4Tiles, buildVirtualExportPage,
  findItemTextMatches,
  writePdfNavigation, itemSvg, Renderer,
  buildLibraryEntry, findLibraryPageMatches,
  normalizeCropSelection,
  buildFallbackFormulaSvg, renderLatexToSvg,
  createDefaultRuler, snapRulerAngle, rulerEdgeSegments, snapPointToRuler, formatRulerLength,
  formatExcerptMarkdown,
  collectBookAnnotations, buildAnnotationMarkdown, mergeSyncedSection, buildStablePageUrl, colorGroupLabel,
  findItemsAtAudioTime, formatAudioTime,
  ReviewModeSession, buildSpacedRepetitionCards,
  parseCommandTokens,
  SHORTCUTS, shortcutAction,
} = mod;

const approx = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b}`);

// 1. Bug #1: expandPageMargins cumulative cap, plain-page reset, and cropPage with margins
{
  const p = newPage('blank');
  p.width = 600;
  p.height = 800;
  expandPageMargins(p, { left: 200, right: 300, top: 100, bottom: 100 });
  assert.equal(p.width, 1100);
  assert.equal(p.height, 1000);
  // Repeated expansion enforces cumulative 4000px per-side cap
  expandPageMargins(p, { left: 2000, right: 0, top: 0, bottom: 0 });
  assert.equal(p.backgroundMargins.left, 2200);
  assert.throws(() => expandPageMargins(p, { left: 2000, right: 0, top: 0, bottom: 0 }), /4000/);
  assert.ok(p.backgroundMargins.left <= 4000 && p.backgroundMargins.right <= 4000);
  assert.ok(p.width <= 10000 && p.height <= 10000);

  // Plain-page resetPageMargins restores original dimensions and deletes backgroundMargins
  const plain = newPage('ruled');
  plain.width = 794;
  plain.height = 1123;
  expandPageMargins(plain, { left: 50, right: 150, top: 20, bottom: 30 });
  assert.equal(plain.width, 994);
  resetPageMargins(plain);
  assert.equal(plain.backgroundMargins, undefined);
  assert.equal(plain.width, 794);
  assert.equal(plain.height, 1123);

  // cropPage on a PDF page with backgroundMargins keeps backgroundCrop strictly within [0, 1]
  const pdfPage = newPage('blank');
  pdfPage.width = 600;
  pdfPage.height = 800;
  pdfPage.background = { resource: 'r1', page: 0 };
  expandPageMargins(pdfPage, { left: 100, right: 200, top: 50, bottom: 50 });
  // Crop overlapping part of left margin and content
  cropPage(pdfPage, 50, 25, 500, 700);
  assert.ok(pdfPage.backgroundCrop.x >= 0 && pdfPage.backgroundCrop.x <= 1);
  assert.ok(pdfPage.backgroundCrop.y >= 0 && pdfPage.backgroundCrop.y <= 1);
  assert.ok(pdfPage.backgroundCrop.x + pdfPage.backgroundCrop.w <= 1 + 1e-9);
  assert.ok(pdfPage.backgroundCrop.y + pdfPage.backgroundCrop.h <= 1 + 1e-9);
}

// 2. Bug #2: Stable PDF protocol jump goToPageTarget (pageId priority + 1-based pageNum fallback)
{
  const v = Object.create(InkFlowView.prototype);
  const b = newBook('PDF Book');
  b.pages.push(newPage('blank'), newPage('blank'));
  let jumpedTo = -1;
  Object.assign(v, {
    book: b,
    valid: true,
    closed: false,
    index: 0,
    goTo(i) { jumpedTo = i; this.index = i; },
  });
  v.goToPageTarget({ pageId: b.pages[1].id, pageNum: 3 });
  assert.equal(jumpedTo, 1, 'exact pageId takes priority');
  v.goToPageTarget({ pageId: 'stale-id-after-reimport', pageNum: 3 });
  assert.equal(jumpedTo, 2, '1-based pageNum fallback resolves page 3 -> index 2');
  v.goToPageTarget({ pageNum: 999 });
  assert.equal(jumpedTo, 2, 'out-of-range pageNum clamps to last page');
  v.valid = false;
  v.goToPageTarget({ pageId: 'later', pageNum: 2 });
  assert.deepEqual(v.pendingPageTarget, { pageId: 'later', pageNum: 2 }, 'queues pending target while view is still loading');
}

// 3. Bug #14: Hex color normalization, RGB01 parsing, and WCAG contrast
{
  assert.equal(normalizeHexColor('#abc'), '#aabbcc');
  assert.equal(normalizeHexColor('#12345680'), '#123456');
  assert.equal(normalizeHexColor('invalid', '#ff0000'), '#ff0000');
  const [r, g, bl] = hexToRgb01('#ff8000');
  approx(r, 1);
  approx(g, 128 / 255, 0.01);
  approx(bl, 0);
  assert.equal(contrastColor('#ffffff'), '#000000');
  assert.equal(contrastColor('#fff2a8'), '#000000');
  assert.equal(contrastColor('#111827'), '#ffffff');
  assert.equal(contrastColor('#000'), '#ffffff');
}

// 4. Upgraded Layers: opacity, rename, reorder, merge down, clear, move selection, lock/visibility enforcement
{
  const p = newPage('blank');
  const layers = ensurePageLayers(p);
  const top = { id: 'l-top', name: '标注层', visible: true, locked: false, opacity: 0.5 };
  layers.push(top);

  const a = { ...item('shape', 10, 10, 80, 40, '#111111'), shape: 'rectangle', layerId: layers[0].id };
  const b = { ...item('shape', 150, 10, 80, 40, '#222222'), shape: 'rectangle', layerId: top.id };
  const lockedObj = { ...item('shape', 260, 10, 40, 40, '#333333'), shape: 'rectangle', layerId: top.id, locked: true };
  p.items.push(a, b, lockedObj);

  approx(itemLayerOpacity(b, p), 0.5);
  approx(effectiveItemOpacity({ ...b, opacity: 0.8 }, p), 0.4);
  setLayerOpacity(p, top.id, 0.01);
  approx(itemLayerOpacity(b, p), 0.1, 1e-6); // clamped to 10%
  renameLayer(p, top.id, '重点层');
  assert.equal(p.layers[1].name, '重点层');

  // Lock top layer -> alignItems & flipItems & clearLayer respect layer lock!
  top.locked = true;
  const origBx = b.x;
  alignItems([a, b], 'left', p);
  assert.equal(b.x, origBx, 'item on locked layer must not move during align');
  flipItems([a, b], 'horizontal', p);
  assert.equal(b.x, origBx, 'item on locked layer must not move during flip');
  top.locked = false;

  // Move selection to layer 0 (skips lockedObj)
  const movedCount = moveItemsToLayer(p, new Set([b.id, lockedObj.id]), layers[0].id);
  assert.equal(movedCount, 1);
  assert.equal(b.layerId, layers[0].id);
  assert.equal(lockedObj.layerId, top.id);

  // Reorder layers and merge down
  assert.equal(moveLayer(p, top.id, -1), true);
  assert.equal(p.layers[0].id, top.id);
  assert.equal(moveLayer(p, top.id, 1), true);
  assert.equal(p.layers[1].id, top.id);
  const removed = clearLayer(p, top.id);
  assert.equal(removed, 0, 'locked item stays during clearLayer');
  assert.equal(mergeLayerDown(p, top.id), true);
  assert.equal(p.layers.length, 1);
  assert.equal(lockedObj.layerId, layers[0].id);
}

// 5. Bug #11 & Connector/Flip/Hidden-Layer/Export Consistency
{
  const p = newPage('blank');
  const layers = ensurePageLayers(p);
  layers.push({ id: 'hidden', name: '隐藏层', visible: false, locked: false, opacity: 1 });
  const visibleBox = { ...item('shape', 100, 100, 80, 60, '#000'), shape: 'rectangle', layerId: layers[0].id };
  const hiddenBox = { ...item('shape', 100, 100, 80, 60, '#000'), shape: 'rectangle', layerId: 'hidden' };
  const conn = {
    ...item('shape', 180, 130, 100, 10, '#000'),
    shape: 'arrow',
    points: [[0, 0, 0.5], [100, 0, 0.5]],
    startBinding: { itemId: visibleBox.id, anchor: 'right' },
    layerId: layers[0].id,
  };
  p.items.push(visibleBox, hiddenBox, conn);

  // findNearestAnchor ignores hidden-layer shape
  const hit = findNearestAnchor([140, 130], [hiddenBox], 50, undefined, p);
  assert.equal(hit, null, 'hidden layer shapes must not act as connector snap targets');

  // flipItems flips anchor side left <-> right
  flipItems([visibleBox, conn], 'horizontal', p);
  assert.equal(conn.startBinding.anchor, 'left', 'horizontal flip swaps right anchor to left');

  // Infinite export tiles & virtual page exclude hidden layer items
  const hiddenOnly = { ...item('shape', 5000, 5000, 100, 100, '#000'), shape: 'rectangle', layerId: 'hidden' };
  p.items.push(hiddenOnly);
  const tiles = computeA4Tiles(p.items, A4_WIDTH, A4_HEIGHT, p, false);
  assert.ok(!tiles.some(t => t.x > 4000), 'hidden layer items must not generate A4 export tiles');
  const vp = buildVirtualExportPage(p, { x: 0, y: 0, w: 6000, h: 6000 }, 'Export', false);
  assert.ok(!vp.items.some(o => o.id === hiddenOnly.id), 'virtual export page excludes hidden items');
}

// 6. Multi-quad PDF highlight & vertical CJK text merging + SVG export + PDF outline
{
  // Vertical CJK column rects (tall narrow glyphs aligned in X)
  const vRects = [
    { x: 100, y: 50, w: 14, h: 36 },
    { x: 101, y: 90, w: 14, h: 36 },
    { x: 130, y: 50, w: 14, h: 36 },
  ];
  const mergedV = mergeLineRects(vRects);
  assert.equal(mergedV.length, 2, 'vertical column glyphs merge into 2 vertical columns');

  // Multi-line horizontal selection produces 1 unified Item with 8 quadPoints
  const hMerged = mergeLineRects([
    { x: 20, y: 30, w: 100, h: 14 },
    { x: 20, y: 52, w: 80, h: 14 },
  ]);
  const markup = buildPdfMarkupItems(hMerged, 'Underline', '#ef4444', 'Multi-line underline');
  assert.equal(markup.length, 1);
  assert.equal(markup[0].pdfMarkup.quadPoints.length, 8);

  // SVG export applies opacityScale and renders multi-quad underline + formula
  const book = newBook('SVG Test');
  const fakeCtx = { font: '', measureText: s => ({ width: s.length * 8 }) };
  const svgLine = itemSvg(markup[0], book, new Renderer(), fakeCtx, 'ul-1', 0.5);
  assert.ok(svgLine.includes('opacity="0.5"'), 'SVG applies layer opacityScale');
  assert.ok((svgLine.match(/M\d/g) || []).length >= 2, 'multi-quad underline renders separate segments per line');

  // PDF outline writes page.outline even when pdfBookmarks is empty
  const pdfDoc = await PDFDocument.create();
  const pdfP1 = pdfDoc.addPage([400, 600]);
  const modelP1 = newPage('blank');
  modelP1.outline = 'Chapter 1 Custom Outline';
  writePdfNavigation(pdfDoc, [{ page: modelP1, target: pdfP1 }]);
  assert.ok(pdfDoc.catalog.get(pdfDoc.context.obj('Outlines')) || pdfDoc.catalog.dict.keys().some(k => k.toString() === '/Outlines'), 'PDF catalog contains Outlines from page.outline');
}

// 7. Straight-line ±8° snapping
{
  const [, snapped0] = straightLinePoints([0, 0, 0.5], [100, 5, 0.5]); // ~2.86° -> snaps to 0°
  approx(snapped0[1], 0, 1e-3);
  const [, snapped45] = straightLinePoints([0, 0, 0.5], [100, 95, 0.5]); // ~43.5° -> snaps to 45°
  approx(snapped45[0], snapped45[1], 1e-3);
  const [, freeAngle] = straightLinePoints([0, 0, 0.5], [100, 30, 0.5]); // ~16.7° -> stays free
  approx(freeAngle[1], 30, 1e-3);
}

// 8. Search & Library Index page-level matches (formula, pdfMarkup.contents, page.ocr, hidden-layer filter)
{
  const book = newBook('Physics Notes');
  const p = book.pages[0];
  const layers = ensurePageLayers(p);
  layers.push({ id: 'h1', name: 'Hidden', visible: false, locked: false, opacity: 1 });
  p.ocr = 'Handwritten Maxwell equations summary';
  p.items.push(
    { ...item('formula', 10, 10, 120, 40, '#111'), text: '\\nabla \\cdot E = \\rho / \\varepsilon_0' },
    { ...item('text', 10, 60, 120, 30, '#111'), text: 'Secret hidden text', layerId: 'h1' },
    { ...item('stroke', 10, 100, 100, 20, '#facc15'), pdfMarkup: { subtype: 'Highlight', contents: 'Important lemma proof' } },
  );
  assert.equal(findItemTextMatches(p.items, 'nabla', 0, p.id, false, false, p).length, 1, 'formula LaTeX is searchable');
  assert.equal(findItemTextMatches(p.items, 'lemma', 0, p.id, false, false, p).length, 1, 'pdfMarkup.contents is searchable');
  assert.equal(findItemTextMatches(p.items, 'Secret', 0, p.id, false, false, p).length, 0, 'hidden layer text is excluded from search');

  const entry = buildLibraryEntry('notes/physics.inkflow', 1000, 512, book);
  const hits = findLibraryPageMatches(entry, 'Maxwell', 4);
  assert.equal(hits.length, 1, 'page.ocr is indexed in library page matches');
  assert.equal(hits[0].pageId, p.id);
  assert.equal(hits[0].pageIndex, 0);
}

// 9. New Feature: Visual Crop normalization
{
  const c = normalizeCropSelection({ x: -0.2, y: 0.99, w: 0.01, h: 0.5 }, 0.05);
  assert.ok(c.x >= 0 && c.y >= 0 && c.w >= 0.05 && c.h >= 0.05 && c.x + c.w <= 1 && c.y + c.h <= 1);
}

// 10. New Feature: Offline LaTeX Formula SVG
{
  const f = buildFallbackFormulaSvg('E = mc^2 & a < b', '#2563eb', 24);
  const svgStr = new TextDecoder().decode(f.svgBytes);
  assert.ok(svgStr.startsWith('<svg') && svgStr.includes('fill="#2563eb"') && svgStr.includes('&amp;') && svgStr.includes('&lt;'));
  const r = await renderLatexToSvg('\\frac{1}{2}', '#111', 20);
  assert.equal(r.mime, 'image/svg+xml');
  assert.ok(r.svgBytes.byteLength > 20);
  assert.equal(filterSelectionByKind([{ ...item('formula', 0, 0, 50, 30, '#000'), id: 'f1' }], new Set(['f1']), 'formula').size, 1);
}

// 11. New Feature: Virtual Ruler angle snapping & edge projection
{
  assert.equal(snapRulerAngle(44), 45);
  assert.equal(snapRulerAngle(29), 30);
  assert.equal(snapRulerAngle(22), 22);
  const ruler = createDefaultRuler(800, 1000);
  ruler.cx = 400;
  ruler.cy = 300;
  ruler.angle = 0;
  ruler.length = 400;
  ruler.thickness = 50;
  const edges = rulerEdgeSegments(ruler);
  approx(edges.top.a[1], 275);
  approx(edges.bottom.a[1], 325);
  const snap = snapPointToRuler([420, 270, 0.7], ruler, 15);
  assert.equal(snap.snapped, true);
  assert.equal(snap.edge, 'top');
  approx(snap.point[0], 420);
  approx(snap.point[1], 275);
  approx(snap.point[2], 0.7);
  assert.ok(formatRulerLength(37.795).startsWith('1.0 cm'));
}

// 12. New Feature: Area Excerpt Markdown formatting
{
  const md = formatExcerptMarkdown({
    imagePath: 'InkFlow/摘录/note-p2.png',
    bookTitle: 'Linear Algebra',
    pageNumber: 2,
    pageUrl: buildStablePageUrl('Vault', 'Linear Algebra.inkflow', 'p2', 2),
    caption: 'Eigenvalue diagram',
  });
  assert.ok(md.includes('![[InkFlow/摘录/note-p2.png]]'));
  assert.ok(md.includes('> Eigenvalue diagram'));
  assert.ok(md.includes('pageNum=2'));
}

// 13. New Feature: Annotation Digest & Non-Destructive Incremental Markdown Sync
{
  const book = newBook('Deep Learning');
  book.pages[0].outline = 'Chapter 1: Backprop';
  book.pages[0].items.push(
    { ...item('stroke', 0, 0, 100, 20, '#facc15'), text: 'Chain rule computes gradients', pdfMarkup: { subtype: 'Highlight', contents: 'Core concept' } },
    { ...item('formula', 0, 30, 100, 30, '#111111'), text: '\\frac{\\partial L}{\\partial w}' },
  );
  const collected = collectBookAnnotations(book, { filePath: 'DL.pdf', vaultName: 'V' });
  assert.equal(collected.length, 2);
  assert.equal(colorGroupLabel('#facc15'), '黄色重点');
  const mdOutline = buildAnnotationMarkdown(book, { filePath: 'DL.pdf', vaultName: 'V', groupBy: 'outline' });
  assert.ok(mdOutline.includes('### Chapter 1: Backprop') && mdOutline.includes('> [!quote]') && mdOutline.includes('> [!abstract]'));
  const mdColor = buildAnnotationMarkdown(book, { filePath: 'DL.pdf', vaultName: 'V', groupBy: 'color' });
  assert.ok(mdColor.includes('### 黄色重点'));

  const manualDoc = '# My Reading Notes\n\nMy own thoughts above.\n\nFooter thoughts.';
  const firstSync = mergeSyncedSection(manualDoc, 'DL.pdf', 'Version 1');
  assert.ok(firstSync.includes('My own thoughts above.') && firstSync.includes('Version 1'));
  const withTrailing = `${firstSync}\nMy notes below the sync block.\n`;
  const secondSync = mergeSyncedSection(withTrailing, 'DL.pdf', 'Version 2 updated');
  assert.ok(secondSync.includes('My own thoughts above.'));
  assert.ok(secondSync.includes('Version 2 updated'));
  assert.ok(!secondSync.includes('Version 1'));
  assert.ok(secondSync.includes('My notes below the sync block.'));
}

// 14. New Feature: Audio Timeline Sync & Ink Replay Matching
{
  assert.equal(formatAudioTime(65000), '01:05');
  assert.equal(formatAudioTime(3661000), '1:01:01');
  const s1 = { ...item('stroke', 0, 0, 10, 10, '#000'), recordedAt: { audioId: 'a1', startMs: 1000, endMs: 2500 } };
  const s2 = { ...item('stroke', 20, 0, 10, 10, '#000'), recordedAt: { audioId: 'a1', startMs: 4000, endMs: 6000 } };
  const s3 = { ...item('stroke', 40, 0, 10, 10, '#000'), recordedAt: { audioId: 'a1', startMs: 9000, endMs: 10000 } };
  const { activeIds, writtenIds, allTrackedIds } = findItemsAtAudioTime([s1, s2, s3], 'a1', 5000);
  assert.equal(activeIds.has(s2.id), true);
  assert.equal(writtenIds.has(s1.id), true);
  assert.equal(writtenIds.has(s2.id), true);
  assert.equal(activeIds.has(s3.id), false);
  assert.equal(writtenIds.has(s3.id), false);
  assert.equal(allTrackedIds.size, 3);
}

// 15. New Feature: Active Recall Review Mode & Spaced Repetition Flashcards
{
  const book = newBook('Anatomy');
  const p = book.pages[0];
  const layers = ensurePageLayers(p);
  layers.push({ id: 'ans', name: '答案 / 遮罩层', visible: true, locked: false, opacity: 1 });
  const t1 = { ...item('tape', 10, 100, 80, 24, '#e79757'), revealed: true };
  const t2 = { ...item('tape', 10, 40, 80, 24, '#e79757'), revealed: false };
  const tbl = { ...item('table', 10, 200, 200, 80, '#111'), rows: 1, columns: 2, cells: [['Femur', 'Thigh bone']] };
  p.items.push(t1, t2, tbl);

  const review = new ReviewModeSession();
  const entered = review.enter(book.pages);
  assert.equal(entered.tapesCovered, 2);
  assert.equal(entered.layersHidden, 1);
  assert.equal(t1.revealed, false);
  assert.equal(p.layers[1].visible, false);

  // revealNextTape reveals top-most tape (t2 at y=40) first
  const next = review.revealNextTape(p);
  assert.equal(next.id, t2.id);
  assert.equal(review.progress(p).revealed, 1);
  assert.equal(review.toggleAnswerLayers(p), true);
  assert.equal(p.layers[1].visible, true);

  // Exit restores exact original states non-destructively
  review.exit(book.pages);
  assert.equal(t1.revealed, true, 't1 restored to originally revealed=true');
  assert.equal(t2.revealed, false, 't2 restored to originally revealed=false');
  assert.equal(p.layers[1].visible, true, 'answer layer restored to originally visible=true');

  const { markdown, cardCount } = buildSpacedRepetitionCards(book, { filePath: 'Anatomy.inkflow', vaultName: 'V' });
  assert.ok(cardCount >= 2, 'generates cards from table and masked page');
  assert.ok(markdown.includes('Femur') && markdown.includes('Thigh bone') && markdown.includes('#flashcards/inkflow'));
}

// 16. New Feature: Offline CLI OCR safe token parser (no shell injection)
{
  const parsed = parseCommandTokens('tesseract "{input}" stdout -l "chi_sim+eng"', '/tmp/page 1.png');
  assert.equal(parsed.file, 'tesseract');
  assert.deepEqual(parsed.args, ['/tmp/page 1.png', 'stdout', '-l', 'chi_sim+eng']);
  const appended = parseCommandTokens('rapidocr-cli --lang zh', '/tmp/a.png');
  assert.deepEqual(appended, { file: 'rapidocr-cli', args: ['--lang', 'zh', '/tmp/a.png'] });
}

// 17. AGENTS.md Mobile Gesture Invariants & CSS/Tooltip Static Verification
{
  assert.ok(stylesCss.includes('.pb-root{position:relative;'), '.pb-root has position:relative');
  assert.ok(stylesCss.includes('.pb-sheet canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}'), 'canvas keeps touch-action:none');
  assert.ok(stylesCss.includes('.pb-stage{') && stylesCss.includes('touch-action:pan-y'), '.pb-stage keeps touch-action:pan-y');
  assert.ok(tooltipsSource.includes('MutationObserver'), 'tooltips cleans up detached tooltip spans');
  assert.ok(viewSource.includes('g.surface.page.items'), 'pointerMove writes to g.surface.page.items');
  assert.ok(viewSource.includes('pointerType'), 'gesture records pointerType');
  assert.ok(viewSource.includes('e.preventDefault()'), 'pointerDown calls preventDefault');

  // Verify no shortcut chord conflicts across all new & existing bindings
  const seen = new Set();
  for (const [action, , keys] of SHORTCUTS) {
    for (const k of keys) {
      assert.ok(!seen.has(k), `Duplicate shortcut chord: ${k} (${action})`);
      seen.add(k);
    }
  }
  assert.equal(shortcutAction({ key: 'f', code: 'KeyF', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, isComposing: false }), 'formula');
  assert.equal(shortcutAction({ key: 'g', code: 'KeyG', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, isComposing: false }), 'ruler');
}

console.log('check-v080: ALL 17 regression & new-feature suites PASSED.');
