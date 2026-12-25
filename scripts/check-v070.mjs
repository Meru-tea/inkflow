import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

// Bundle core modules with a lightweight Obsidian shim for UI-coupled helpers
// so pure logic in layers.ts, elements.ts, pen-favorites.ts, pdf-annotations.ts, etc. runs directly in Node.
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
        export class Menu { addItem() { return this; } showAtMouseEvent() {} }
        export class Scope { register() {} }
        export class TFile {}
        export const Platform = { isMobile: false };
        export const normalizePath = p => String(p).replace(/^\\/+/, '').replace(/\\/+/g, '/');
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

const bundle = await build({
  stdin: {
    contents: `
      import { PDFDocument } from 'pdf-lib';
      import { SHORTCUTS, EDIT_ACTIONS, SELECTION_ACTIONS, shortcutAction, shortcutHint } from './src/shortcuts';
      import { pageAtOffset } from './src/page-navigation';
      import { NOTEBOOK_EXT, isNotebookExtension, isPdfExtension, newBook, newPage, parseBook, item, stroke, contains, localPoint, inPolygon, encode, decode, resourceUrl, contrastColor, clone, uid, isInfiniteBook, normalizeInfinitePaper, DEFAULT_INK } from './src/model';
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
      import { DEFAULT_LAYER_ID, getPageLayers, ensurePageLayers, activeLayerIdFor, itemLayer, itemLayerOpacity, isItemVisibleOnPage, isItemLockedOnPage, isActiveLayerWritable, sortItemsByLayer, openLayersPopover } from './src/layers';
      import { ElementLibrary, normalizeAssetBounds, openElementsPopover } from './src/elements';
      import { applyPdfCrop } from './src/pdf-annotations';
      import { createPdfPageShells, loadPdfPageLinks } from './src/pdf-import';
      import { openVisualCropOverlay } from './src/crop-overlay';
      import { openFormulaModal, renderLatexToSvg } from './src/formula';
      import { VirtualRulerOverlay, createDefaultRuler, snapPointToRuler } from './src/ruler';
      import { appendExcerptToNote, cropCanvasRegionToPng, formatExcerptMarkdown } from './src/excerpt';
      import { buildAnnotationMarkdown, collectBookAnnotations, mergeSyncedSection } from './src/annotation-export';
      import { AudioReplayBar, findItemsAtAudioTime, formatAudioTime, resolveVaultResourceUrl, startLocalAudioRecording } from './src/audio-sync';
      import { ReviewModeSession, buildSpacedRepetitionCards } from './src/review-mode';
      import { openPageOcrModal } from './src/ocr';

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
        SnapshotStore, buildStrokeOutline, collectReferencedResources, pruneUnusedResources,
        cropPage, rotateCrop, expandPageMargins, resetPageMargins, pageContentRect,
        mergeLineRects, buildPdfMarkupItems, formatMarkdownQuote,
        clampZoomBox, defaultZoomBox, advanceZoomBox, newlineZoomBox, zoomBoxLocalToPage,
        wrapText, normalizePenFavorites, upsertPenFavorite,
        DEFAULT_LAYER_ID, getPageLayers, ensurePageLayers, activeLayerIdFor, itemLayer,
        isItemVisibleOnPage, isItemLockedOnPage, isActiveLayerWritable, sortItemsByLayer,
        ElementLibrary, normalizeAssetBounds, applyPdfCrop, extractPageTextRuns,
        createPdfPageShells, loadPdfPageLinks,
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
  PDFDocument, InkFlowView, newBook, newPage, parseBook, item, stroke, clone,
  SnapshotStore, buildStrokeOutline, pruneUnusedResources,
  rotateCrop, expandPageMargins, resetPageMargins, pageContentRect,
  mergeLineRects, buildPdfMarkupItems, formatMarkdownQuote,
  clampZoomBox, defaultZoomBox, advanceZoomBox, newlineZoomBox, zoomBoxLocalToPage,
  wrapText, normalizePenFavorites, upsertPenFavorite,
  getPageLayers, ensurePageLayers, isItemVisibleOnPage, isItemLockedOnPage,
  isActiveLayerWritable, sortItemsByLayer,
  ElementLibrary, applyPdfCrop, extractPageTextRuns,
  createPdfPageShells, loadPdfPageLinks,
} = mod;

const approx = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b}`);
globalThis.window = { setTimeout: () => 1, clearTimeout() {}, devicePixelRatio: 1 };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

function makeView(opts = {}) {
  const book = opts.book ?? newBook('TestBook', 'grid', opts.infinite ? 'infinite' : 'paged');
  const v = Object.create(InkFlowView.prototype);
  let renderCalls = 0, repaintCalls = 0, paintCalls = 0, sidebarCalls = 0, syncCalls = 0;
  Object.assign(v, {
    book,
    index: 0,
    valid: true,
    closed: false,
    raw: JSON.stringify(book),
    dirty: false,
    dirtyVersion: 0,
    saving: Promise.resolve(),
    camera: { x: 0, y: 0, zoom: 1 },
    zoom: opts.zoom ?? 1,
    showGuides: false,
    tool: 'pen',
    pen: 'fountain',
    color: '#000000',
    width: 3,
    eraserSize: opts.eraserSize ?? 22,
    reading: false,
    fingerInk: false,
    layout: 'continuous',
    touches: new Map(),
    surfaces: [{
      page: book.pages[0],
      sheet: { toggleClass() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }), isConnected: true },
      bg: { width: 794, height: 1123 },
      ink: { width: 794, height: 1123 },
      ui: { width: 794, height: 1123, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }) },
      text: { isConnected: true },
      epoch: 1,
      visible: true,
      backgroundReady: true,
    }],
    selection: new Set(),
    undoStack: [],
    redoStack: [],
    snapshots: new SnapshotStore(),
    pdfSelectionBar: { hide() {}, isOpen: () => false },
    selectedPageIds: new Set(),
    loadedPdfLinks: new WeakSet(),
    panVelocity: { vx: 0, vy: 0, lastTime: 0 },
    root: { toggleClass() {}, hasClass: () => false, focus() {}, isConnected: true },
    stage: { scrollLeft: 0, scrollTop: 0, isConnected: true },
    plugin: {
      settings: {
        penColor: '#000000', penWidth: 3, eraserSize: opts.eraserSize ?? 22,
        fingerInk: false, leftHanded: false, toolbarBottom: false,
        touchUndoRedo: opts.touchUndoRedo ?? true, exportScale: 2,
        showResolved: false,
      },
      saveSettings: async () => {},
      syncAllViews: () => { syncCalls++; },
    },
    render() { renderCalls++; },
    drawPages() {},
    repaint() { repaintCalls++; },
    async paint() { paintCalls++; },
    renderInfiniteFrame() { paintCalls++; },
    drawSidebar() { sidebarCalls++; },
    drawFooter() {},
    drawToolbar() {},
    drawContext() {},
    updateSelectionBar() {},
    scheduleSave() {},
    setInfiniteCamera(cam) { this.camera = { ...cam }; },
    getCounts: () => ({ renderCalls, repaintCalls, paintCalls, sidebarCalls, syncCalls }),
  });
  return v;
}

// 1. Global Uniform Pixel-Size Eraser
{
  const v1 = makeView({ zoom: 1, eraserSize: 24 });
  const v2 = makeView({ zoom: 2, eraserSize: 24 });
  const v3 = makeView({ zoom: 0.5, eraserSize: 24 });
  // Screen-pixel radius = pageRadius * zoom should stay constant (= eraserSize = 24)
  approx(v1.effectiveEraserRadius() * v1.zoom, 24);
  approx(v2.effectiveEraserRadius() * v2.zoom, 24);
  approx(v3.effectiveEraserRadius() * v3.zoom, 24);
  v1.setEraserSize(40);
  assert.equal(v1.eraserSize, 40);
  assert.equal(v1.plugin.settings.eraserSize, 40);
  assert.equal(v1.getCounts().syncCalls, 1);
  // Sync into v2
  v2.plugin.settings.eraserSize = 40;
  v2.syncSettings();
  assert.equal(v2.eraserSize, 40);
  approx(v2.effectiveEraserRadius(), 20);
}

// 2. 二、1 Incremental Undo/Redo + Infinite Canvas Viewport/Bookmarks Sync
{
  const v = makeView();
  const s0 = v.snapshot();
  v.page.items.push(item('text', 20, 20, 100, 40, '#000'));
  v.changed(s0);
  await v.undo();
  assert.equal(v.page.items.length, 0);
  assert.equal(v.getCounts().renderCalls, 0, 'item-only undo must NOT trigger full render()');
  assert.ok(v.getCounts().paintCalls >= 1, 'item-only undo should repaint incrementally');
  await v.redo();
  assert.equal(v.page.items.length, 1);
  assert.equal(v.getCounts().renderCalls, 0, 'item-only redo must NOT trigger full render()');

  // Structural page addition MUST trigger render(true)
  const s1 = v.snapshot();
  v.book.pages.push(newPage());
  v.changed(s1);
  await v.undo();
  assert.equal(v.book.pages.length, 1);
  assert.equal(v.getCounts().renderCalls, 1, 'page-structure undo should call render(true)');

  // Infinite canvas viewport + bookmarks restored on undo/redo
  const inf = makeView({ infinite: true });
  inf.book.viewport = { x: 100, y: 200, zoom: 1.5, showGuides: true };
  inf.book.bookmarks = [{ id: 'bm1', title: 'Start', x: 100, y: 200, zoom: 1.5 }];
  const b0 = inf.snapshot();
  inf.book.viewport = { x: -400, y: 50, zoom: 0.75, showGuides: false };
  inf.book.bookmarks.push({ id: 'bm2', title: 'Detail', x: -400, y: 50, zoom: 0.75 });
  inf.changed(b0);
  await inf.undo();
  assert.equal(inf.book.bookmarks.length, 1);
  assert.equal(inf.camera.x, 100);
  assert.equal(inf.showGuides, true);
}

// 3. 二、2 Unused Resource GC (Preserving Snapshot References)
{
  const book = newBook('GC Book');
  book.resources = {
    usedBg: { type: 'pdf', name: 'doc.pdf', mime: 'application/pdf', data: 'AAAA' },
    usedItem: { type: 'image', name: 'img.png', mime: 'image/png', data: 'BBBBBB' },
    undoOnly: { type: 'image', name: 'undo.png', mime: 'image/png', data: 'CCCCCCCC' },
    orphan: { type: 'image', name: 'orphan.png', mime: 'image/png', data: 'DDDDDDDDDD' },
  };
  book.pages[0].background = { resource: 'usedBg', page: 0 };
  book.pages[0].items.push({ ...item('image', 0, 0, 100, 100, '#000'), resource: 'usedItem' });
  const fakeUndoSnap = {
    pages: [{ ...newPage(), items: [{ ...item('image', 0, 0, 50, 50, '#000'), resource: 'undoOnly' }] }],
    index: 0,
  };
  const res = pruneUnusedResources(book, [fakeUndoSnap]);
  assert.equal(res.removed, 1);
  assert.ok(res.freedBytes > 0);
  assert.ok(book.resources.usedBg && book.resources.usedItem && book.resources.undoOnly);
  assert.equal(book.resources.orphan, undefined);
}

// 4. 二、3 Distinct Pen Physics & Pen Favorites Metrics
{
  const pts = [
    [0, 0, 0.2], [8, 2, 0.55], [22, 5, 0.85], [45, 9, 0.7], [70, 12, 0.45], [88, 14, 0.2],
  ];
  const area = ring => {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
      sum += x1 * y2 - x2 * y1;
    }
    return Math.abs(sum) / 2;
  };
  const fountain = buildStrokeOutline(pts, { size: 4, pen: 'fountain', thinning: 0.7, flatness: 50 });
  const brush = buildStrokeOutline(pts, { size: 4, pen: 'brush', thinning: 0.7, flatness: 20 });
  const ballpoint = buildStrokeOutline(pts, { size: 4, pen: 'ballpoint', thinning: 0.7, flatness: 0 });
  const pencil = buildStrokeOutline(pts, { size: 4, pen: 'pencil', thinning: 0.6, flatness: 0 });
  assert.ok(fountain.length > 6 && brush.length > 6 && ballpoint.length > 6 && pencil.length > 6);
  // Distinct pen engines should yield measurably different outline geometry
  assert.notEqual(Math.round(area(fountain) * 10), Math.round(area(brush) * 10));
  assert.notEqual(Math.round(area(ballpoint) * 10), Math.round(area(brush) * 10));
  assert.notEqual(Math.round(area(ballpoint) * 10), Math.round(area(pencil) * 10));

  const favs = normalizePenFavorites([
    { id: 'f1', pen: 'fountain', color: '#111111', width: 2.5, style: 'solid', sensitivity: 90, flatness: 60, stability: 40 },
  ]);
  assert.equal(favs[0].sensitivity, 90);
  assert.equal(favs[0].flatness, 60);
  assert.equal(favs[0].stability, 40);
  const up = upsertPenFavorite(favs, { pen: 'fountain', color: '#111111', width: 2.5, style: 'solid', sensitivity: 20, flatness: 10, stability: 80 });
  assert.equal(up.length, 2, 'favorites differing in nib metrics should not collide');
}

// 5. 二、5 Large PDF Lazy Outline & Page Links
{
  const mockPdf = {
    numPages: 2,
    getPage: async n => ({
      rotate: 0,
      getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800], convertToViewportPoint: (x, y) => [x, 800 - y] }),
      getAnnotations: async () => n === 1 ? [{ subtype: 'Link', annotationType: 2, annotationFlags: 0, rect: [10, 700, 110, 740], url: 'https://example.com' }] : [],
      cleanup() {},
    }),
    getOutline: async () => [{ title: 'Chapter 1', dest: 'd1', items: [{ title: 'Section 1.1', dest: 'd2', items: [] }] }],
    getDestination: async d => d === 'd1' ? [{ num: 1 }] : [{ num: 2 }],
    getPageIndex: async ref => ref.num - 1,
  };
  const pages = await createPdfPageShells(mockPdf, 'pdf1', 'big.pdf');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].outline, 'Chapter 1');
  assert.equal(pages[1].outline, 'Section 1.1');
  assert.equal(pages[0].pdfLinks.length, 0, 'shell mode skips eager links');
  const links = await loadPdfPageLinks(mockPdf, pages[0], pages);
  assert.equal(links.length, 1);
  assert.equal(links[0].url, 'https://example.com');
}

// 6. 二、6 Word-Aware Text Wrapping & polygon-clipping in devDependencies
{
  const measure = s => [...s].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 16 : 8), 0);
  const lines = wrapText('Hello world international 测试中文自动换行', 100, measure);
  // "Hello world" = 88px (fits), "international" = 104px (moves to next line intact without splitting mid-word "wo/rld")
  assert.equal(lines[0], 'Hello world');
  assert.ok(lines.some(l => l.includes('测试中文')), 'CJK text wrapped cleanly');

  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(pkg.dependencies?.['polygon-clipping'], undefined, 'polygon-clipping removed from dependencies');
  assert.ok(pkg.devDependencies?.['polygon-clipping'], 'polygon-clipping moved to devDependencies');
}

// 7. 三、A2 PDF Text Selection Native Markup & Quote
{
  const merged = mergeLineRects([
    { x: 10, y: 20, w: 30, h: 14 },
    { x: 42, y: 21, w: 40, h: 14 },
    { x: 10, y: 42, w: 50, h: 14 },
  ]);
  assert.equal(merged.length, 2);
  approx(merged[0].x, 10);
  approx(merged[0].w, 72);

  const hl = buildPdfMarkupItems(merged, 'Highlight', '#facc15', 'Key insight');
  assert.equal(hl.length, 1);
  assert.equal(hl[0].pdfMarkup?.subtype, 'Highlight');
  assert.equal(hl[0].pdfMarkup?.contents, 'Key insight');
  assert.equal(hl[0].pdfMarkup?.quadPoints.length, 8);

  const ul = buildPdfMarkupItems(merged, 'Underline', '#ef4444', 'Underline text');
  assert.equal(ul[0].pdfMarkup?.subtype, 'Underline');

  const quote = formatMarkdownQuote('Line 1\nLine 2', 'Paper P.3', 'obsidian://inkflow?file=a.pdf&page=p3');
  assert.equal(quote, '> Line 1\n> Line 2\n> — [Paper P.3](obsidian://inkflow?file=a.pdf&page=p3)');
}

// 8. 三、B5 Two-Finger Tap Undo / Three-Finger Tap Redo
{
  const v = makeView({ touchUndoRedo: true });
  v.undoStack = [v.snapshot()];
  v.redoStack = [v.snapshot()];
  let undoCount = 0, redoCount = 0;
  v.undo = async () => { undoCount++; };
  v.redo = async () => { redoCount++; };
  const s = v.surfaces[0];
  const makeEvt = (id, x, y) => ({
    pointerId: id, pointerType: 'touch', clientX: x, clientY: y, button: 0, pressure: 0.5,
    preventDefault() {}, stopPropagation() {},
  });
  // 2-finger tap -> undo
  v.pointerDown(makeEvt(1, 100, 100), s);
  v.pointerDown(makeEvt(2, 160, 100), s);
  v.pointerUp(makeEvt(1, 102, 101), s);
  v.pointerUp(makeEvt(2, 159, 101), s);
  assert.equal(undoCount, 1, '2-finger tap should invoke undo()');
  assert.equal(redoCount, 0);

  // 3-finger tap -> redo
  v.pointerDown(makeEvt(11, 100, 100), s);
  v.pointerDown(makeEvt(12, 160, 100), s);
  v.pointerDown(makeEvt(13, 220, 100), s);
  v.pointerUp(makeEvt(11, 101, 100), s);
  v.pointerUp(makeEvt(12, 160, 101), s);
  v.pointerUp(makeEvt(13, 220, 100), s);
  assert.equal(redoCount, 1, '3-finger tap should invoke redo()');

  // Disabled setting -> ignored
  v.plugin.settings.touchUndoRedo = false;
  v.pointerDown(makeEvt(21, 100, 100), s);
  v.pointerDown(makeEvt(22, 160, 100), s);
  v.pointerUp(makeEvt(21, 100, 100), s);
  v.pointerUp(makeEvt(22, 160, 100), s);
  assert.equal(undoCount, 1, 'disabled touchUndoRedo should ignore 2-finger tap');
}

// 9. 三、B6 Zoom Box Geometry & Auto-Advance
{
  const page = { width: 800, height: 1100 };
  const r0 = defaultZoomBox(page, 2.5);
  assert.ok(r0.w > 0 && r0.h > 0 && r0.x >= 0 && r0.y >= 0);
  const r1 = advanceZoomBox(r0, page);
  assert.ok(r1.x > r0.x && r1.y === r0.y, 'advanceZoomBox shifts right');
  const nearRight = clampZoomBox({ x: 750, y: 120, w: r0.w, h: r0.h }, page);
  const wrapped = advanceZoomBox(nearRight, page, 36);
  assert.equal(wrapped.x, 36);
  assert.ok(wrapped.y > nearRight.y, 'advanceZoomBox wraps to next line at right edge');
  const nl = newlineZoomBox(r0, page, 40);
  assert.equal(nl.x, 40);
  assert.ok(nl.y > r0.y);
  const [px, py] = zoomBoxLocalToPage(150, 90, 300, 180, { x: 100, y: 200, w: 320, h: 140 });
  approx(px, 260);
  approx(py, 270);
}

// 10. 三、B7 Margin Expansion (Page Model + PDF Export MediaBox/CropBox + Search Alignment)
{
  const p = newPage('blank');
  p.width = 600;
  p.height = 800;
  p.background = { resource: 'pdf-1', page: 0 };
  p.items.push(item('text', 50, 60, 100, 30, '#000'));
  p.pdfLinks = [{ x: 10, y: 20, w: 80, h: 15, url: 'https://a.test' }];

  expandPageMargins(p, { left: 40, right: 200, top: 30, bottom: 50 });
  assert.equal(p.width, 840);
  assert.equal(p.height, 880);
  assert.deepEqual(p.backgroundMargins, { left: 40, right: 200, top: 30, bottom: 50 });
  assert.equal(p.items[0].x, 90);
  assert.equal(p.items[0].y, 90);
  assert.equal(p.pdfLinks[0].x, 50);
  assert.equal(p.pdfLinks[0].y, 50);
  assert.deepEqual(pageContentRect(p), { x: 40, y: 30, w: 600, h: 800 });

  // Search text runs should be offset by backgroundMargins
  const runs = extractPageTextRuns(
    [{ str: 'Hello', width: 40, height: 12, transform: [12, 0, 0, 12, 100, 700] }],
    { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] },
    p,
  );
  assert.equal(runs.length, 1);
  approx(runs[0].x, 140); // 100 + left(40)
  approx(runs[0].y, 118); // (800 - 700 - 12) + top(30)

  // PDF MediaBox/CropBox expansion across all 4 rotations
  for (const rot of [0, 90, 180, 270]) {
    const doc = await PDFDocument.create();
    const pdfPage = doc.addPage([600, 800]);
    if (rot) pdfPage.setRotation({ type: 'degrees', angle: rot });
    const testP = newPage('blank');
    testP.width = rot % 180 === 0 ? 600 : 800;
    testP.height = rot % 180 === 0 ? 800 : 600;
    testP.background = { resource: 'pdf-1', page: 0 };
    expandPageMargins(testP, { left: 50, right: 150, top: 20, bottom: 40 });
    applyPdfCrop(pdfPage, testP);
    const mb = pdfPage.getMediaBox();
    const cb = pdfPage.getCropBox();
    approx(mb.width, cb.width);
    approx(mb.height, cb.height);
    if (rot % 180 === 0) {
      approx(mb.width, 800);
      approx(mb.height, 860);
    } else {
      approx(mb.width, 660); // original 600 + top(20) + bottom(40)
      approx(mb.height, 1000); // original 800 + left(50) + right(150)
    }
  }

  // Rotation rotates margins CW
  const rPage = clone(p);
  rotateCrop(rPage);
  assert.deepEqual(rPage.backgroundMargins, { left: 50, top: 40, right: 30, bottom: 200 });

  // Reset restores exact original dimensions and positions
  resetPageMargins(p);
  assert.equal(p.width, 600);
  assert.equal(p.height, 800);
  assert.equal(p.backgroundMargins, undefined);
  assert.equal(p.items[0].x, 50);
  assert.equal(p.items[0].y, 60);
}

// 11. 三、B9 Reusable Elements / Stickers Library
{
  const lib = new ElementLibrary();
  await lib.load(async () => null);
  assert.ok(lib.getAll().length >= 4, 'built-in vector elements loaded by default');

  const srcBook = newBook('Src');
  srcBook.resources.img1 = { type: 'image', name: 's.png', mime: 'image/png', data: 'AAAA' };
  const s1 = { ...item('shape', 120, 240, 80, 40, '#d93025'), locked: true, layerId: 'layer-a' };
  const s2 = { ...item('image', 160, 260, 60, 60, '#000'), resource: 'img1' };
  const asset = lib.addFromSelection('自定义图章', '标注', [s1, s2], srcBook);
  assert.equal(asset.width, 100);
  assert.equal(asset.height, 80);
  assert.equal(asset.items[0].x, 0);
  assert.equal(asset.items[0].y, 0);
  assert.equal(asset.items[0].locked, false);
  assert.equal(asset.items[0].layerId, undefined);
  assert.ok(Object.keys(asset.resources).length === 1);

  const dstBook = newBook('Dst');
  const placed = lib.instantiate(asset, dstBook, 500, 400);
  assert.equal(placed.length, 2);
  approx(placed[0].x, 450);
  approx(placed[0].y, 360);
  assert.notEqual(placed[0].id, s1.id);
  assert.ok(Object.keys(dstBook.resources).length === 1, 'element resource copied into target notebook');

  let savedJson = '';
  await lib.save(async d => { savedJson = d; });
  const lib2 = new ElementLibrary();
  await lib2.load(async () => savedJson);
  assert.ok(lib2.getAll().some(a => a.name === '自定义图章'));
}

// 12. 三、C10 Lightweight Layers
{
  const book = newBook('Layered');
  const p = book.pages[0];
  const l1 = ensurePageLayers(p)[0];
  const l2 = { id: 'layer-ans', name: '答案层', visible: true, locked: false };
  p.layers.push(l2);
  p.activeLayerId = l2.id;

  const topFirst = { ...item('text', 0, 0, 50, 20, '#000'), layerId: l2.id };
  const bottomSecond = { ...item('text', 0, 0, 50, 20, '#000'), layerId: l1.id };
  p.items = [topFirst, bottomSecond];

  const sorted = sortItemsByLayer(p.items, p);
  assert.equal(sorted[0].id, bottomSecond.id, 'lower layer renders before upper layer');
  assert.equal(sorted[1].id, topFirst.id);

  // Hiding l2 hides topFirst and blocks writing on l2
  l2.visible = false;
  assert.equal(isItemVisibleOnPage(topFirst, p), false);
  assert.equal(isItemVisibleOnPage(bottomSecond, p), true);
  assert.equal(isActiveLayerWritable(p).ok, false);

  // Locking l2 locks topFirst
  l2.visible = true;
  l2.locked = true;
  assert.equal(isItemLockedOnPage(topFirst, p), true);
  assert.equal(isItemLockedOnPage(bottomSecond, p), false);
  assert.equal(isActiveLayerWritable(p).ok, false);

  // Round-trip through parseBook preserves layers & activeLayerId
  const parsed = parseBook(JSON.stringify(book));
  assert.equal(parsed.pages[0].layers.length, 2);
  assert.equal(parsed.pages[0].activeLayerId, 'layer-ans');
  assert.equal(getPageLayers(newPage()).length, 1);
}

// 13. 三、C11 Batch Page Management
{
  const book = newBook('Batch');
  const p2 = newPage('ruled');
  p2.width = 600; p2.height = 800;
  const p3 = newPage('grid');
  p3.width = 600; p3.height = 800;
  p3.locked = true;
  book.pages.push(p2, p3);

  const v = makeView({ book });
  v.batchPageMode = true;
  v.selectedPageIds = new Set([book.pages[0].id, p2.id, p3.id]);
  v.batchRotatePages();
  // p1 and p2 rotated (width/height swapped), locked p3 untouched
  assert.equal(book.pages[0].width, 1123);
  assert.equal(book.pages[0].height, 794);
  assert.equal(p2.width, 800);
  assert.equal(p2.height, 600);
  assert.equal(p3.width, 600);
  assert.equal(v.undoStack.length, 1, 'batch rotate produces single undo entry');

  await v.batchDeletePages();
  // Locked p3 remains; unlocked p1 & p2 deleted
  assert.equal(v.book.pages.length, 1);
  assert.equal(v.book.pages[0].id, p3.id);
}

console.log(JSON.stringify({
  globalPixelEraser: true,
  incrementalUndoRedo: true,
  resourceGC: true,
  distinctPenPhysicsAndFavorites: true,
  lazyPdfOutlineAndLinks: true,
  wordWrapAndDevDep: true,
  pdfSelectionMarkup: true,
  multiFingerUndoRedo: true,
  zoomBox: true,
  marginExpansionAndPdfExport: true,
  elementLibrary: true,
  layers: true,
  batchPageManagement: true,
}));
