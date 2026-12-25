import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const viewSource = (await readFile('src/view.ts', 'utf8')).replace(/^import .*;\r?\n/gm, '');
const bundle = await build({
  stdin: {
    contents: `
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
      import { pruneUnusedResources } from './src/resources';
      import { cropPage, rotateCrop, expandPageMargins, resetPageMargins, pageContentRect } from './src/page-crop';
      import { PdfSelectionBar, buildPdfMarkupItems, formatMarkdownQuote } from './src/pdf-selection';
      import { ZoomBoxController } from './src/zoom-box';
      const DEFAULT_PEN_FAVORITES = [], MAX_PEN_FAVORITES = 6;
      const normalizePenFavorites = x => x ?? [], renderPenFavoritesDock = () => {}, upsertPenFavorite = (a, b) => [...(a ?? []), b];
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
      const sidecarHooks = {
        ensureAdapterFolder: async () => {},
        hasPdfSidecar: async () => false,
        readPdfSidecar: async () => null,
        removePdfSidecar: async () => {},
        writePdfSidecar: async () => '',
        form: async () => null,
      };
      const ensureAdapterFolder = (...a) => sidecarHooks.ensureAdapterFolder(...a);
      const hasPdfSidecar = (...a) => sidecarHooks.hasPdfSidecar(...a);
      const readPdfSidecar = (...a) => sidecarHooks.readPdfSidecar(...a);
      const removePdfSidecar = (...a) => sidecarHooks.removePdfSidecar(...a);
      const sanitizeFolder = f => (f || '.inkflow-annotations').replace(/^\\/+|\\/+$/g, '') || '.inkflow-annotations';
      const writePdfSidecar = (...a) => sidecarHooks.writePdfSidecar(...a);
      const notices = [];
      const Notice = class { constructor(public message = '') { notices.push(message); } };
      const icon = () => {}, pathIcon = () => {}, dropdownIcon = () => {};
      const rememberAnchor = () => {}, dismissPopoverFor = () => false, toolAnchor = () => null, sizeControl = () => {};
      const form = (...a) => sidecarHooks.form(...a);
      const normalizePath = p => p.replace(/^\\/+/, '').replace(/\\/+/g, '/');
      const activeLayerIdFor = p => p?.layers?.length ? (p.layers.some(l => l.id === p.activeLayerId) ? p.activeLayerId : p.layers[0].id) : undefined;
      const itemLayerOpacity = (o, p) => { if (!p?.layers?.length) return 1; const l = p.layers.find(x => x.id === o.layerId) ?? p.layers[0]; return l.opacity ?? 1; };
      const isItemVisibleOnPage = (o, p, r = false) => (!o.resolved || r) && (!p?.layers?.length || ((p.layers.find(l => l.id === o.layerId) ?? p.layers[0]).visible !== false));
      const isItemLockedOnPage = (o, p) => Boolean(o.locked || p?.locked || (p?.layers?.length && (p.layers.find(l => l.id === o.layerId) ?? p.layers[0]).locked));
      const isActiveLayerWritable = p => { if (p?.locked) return { ok: false, reason: '页面已锁定' }; if (!p?.layers?.length) return { ok: true }; const a = p.layers.find(l => l.id === p.activeLayerId) ?? p.layers[0]; if (!a.visible) return { ok: false, reason: '图层已隐藏' }; if (a.locked) return { ok: false, reason: '图层已锁定' }; return { ok: true }; };
      const sortItemsByLayer = (items, p) => { if (!p?.layers?.length || p.layers.length <= 1) return [...items]; const m = new Map(p.layers.map((l, i) => [l.id, i])); return items.map((item, i) => ({ item, i, r: item.layerId ? (m.get(item.layerId) ?? 0) : 0 })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.item); };
      const openLayersPopover = () => {}, openElementsPopover = () => {}, loadPdfPageLinks = async () => {};
      const openVisualCropOverlay = () => () => {}, openFormulaModal = async () => null, renderLatexToSvg = async () => ({ latex: '', svgBytes: new Uint8Array(), width: 100, height: 40, mime: 'image/svg+xml' });
      const createDefaultRuler = () => ({ visible: false, cx: 400, cy: 300, angle: 0, length: 400, thickness: 52 });
      const snapPointToRuler = pt => ({ snapped: false, point: pt, edge: 'top', along: 0, distance: 999 });
      const VirtualRulerOverlay = class { render() {} setMeasure() {} destroy() {} };
      const appendExcerptToNote = async () => {}, cropCanvasRegionToPng = async () => new Uint8Array(), formatExcerptMarkdown = () => '';
      const buildAnnotationMarkdown = () => '', collectBookAnnotations = () => [], mergeSyncedSection = (a, _b, c) => a + c;
      const AudioReplayBar = class { visible = false; show() {} hide() {} setRecording() {} refresh() {} seekTo() {} destroy() {} };
      const findItemsAtAudioTime = () => ({ activeIds: new Set(), pastIds: new Set() }), formatAudioTime = () => '00:00', resolveVaultResourceUrl = () => null, startLocalAudioRecording = async () => ({ audioId: 'a', startTime: 0, elapsedMs: () => 0, stop: async () => ({ audioId: 'a', bytes: new Uint8Array(), mime: 'audio/webm', ext: 'webm', durationMs: 0 }), cancel() {} });
      const ReviewModeSession = class { active = false; autoRehideMs = 0; enter() { return { tapesCovered: 0, layersHidden: 0 }; } exit() {} clearTimers() {} progress() { return { revealed: 0, total: 0, answerLayerCount: 0 }; } revealNextTape() { return null; } coverAllTapes() { return 0; } toggleAnswerLayers() { return false; } scheduleAutoRehide() {} };
      const buildSpacedRepetitionCards = () => ({ markdown: '', cardCount: 0 });
      const openPageOcrModal = async () => null;
      ${viewSource}
      export { newBook, newPage, parseBook, item, clone, uid, notices, buildStrokeOutline, localPoint, flipItems, extractPageTextRuns, findMatchesInRuns, findItemTextMatches, sidecarHooks };
    `,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});

const mod = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const {
  PenbookView, PdfInkFlowView, VIEW_TYPE, mapPointerPressure, infiniteEraserClipRegion, isIncipientTouchGesture,
  computePageRenderScale, computeZoomScrollDelta, newBook, newPage, parseBook, item, clone, notices, buildStrokeOutline,
  localPoint, flipItems, extractPageTextRuns, findMatchesInRuns, findItemTextMatches, sidecarHooks,
} = mod;

const approx = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b}`);

const makeEl = () => ({
  children: [],
  style: {},
  classList: new Set(),
  isConnected: true,
  clientWidth: 1000,
  clientHeight: 700,
  scrollLeft: 0,
  scrollTop: 0,
  empty() { this.children = []; },
  createDiv() { const d = makeEl(); this.children.push(d); return d; },
  createEl() { const d = makeEl(); this.children.push(d); return d; },
  createSpan() { return makeEl(); },
  addClass(c) { this.classList.add(c); },
  removeClass(c) { this.classList.delete(c); },
  toggleClass(c, v) { if (v) this.classList.add(c); else this.classList.delete(c); },
  hasClass(c) { return this.classList.has(c); },
  dataset: {},
  closest() { return null; },
  appendChild(c) { this.children.push(c); return c; },
  remove() {},
  focus() {},
  setCssProps() {},
  setAttribute() {},
  setText() {},
  addEventListener() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
  getContext: () => ({
    setTransform() {}, clearRect() {}, save() {}, restore() {}, translate() {}, scale() {},
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {},
    arc() {}, rect() {}, clip() {}, setLineDash() {}, fillText() {},
  }),
});

function createMockView(opts = {}) {
  const book = opts.book ?? newBook('Test', 'grid', opts.infinite ? 'infinite' : 'paged');
  const v = Object.create(PenbookView.prototype);
  const surface = {
    page: book.pages[0],
    sheet: makeEl(),
    bg: { width: 1000, height: 700, getContext: () => makeEl().getContext() },
    ink: { width: 1000, height: 700, getContext: () => makeEl().getContext() },
    ui: { ...makeEl(), width: 1000, height: 700, setPointerCapture() {} },
    text: makeEl(),
    epoch: 1,
    visible: true,
    backgroundReady: true,
  };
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
    zoom: 1,
    showGuides: false,
    minimapVisible: false,
    tool: opts.tool ?? 'pen',
    pen: 'fountain',
    shape: 'rectangle',
    color: '#000000',
    width: 3,
    eraserSize: 22,
    pdfSelectionBar: { hide() {}, isOpen: () => false },
    selectedPageIds: new Set(),
    loadedPdfLinks: new WeakSet(),
    panVelocity: { vx: 0, vy: 0, lastTime: 0 },
    reading: false,
    fingerInk: Boolean(opts.fingerInk),
    layout: 'continuous',
    automaticShape: true,
    laserMode: 'line',
    tapeStraight: true,
    tapeColor: '#e79757',
    stickyColor: '#fff2a8',
    sampleColor: false,
    previousTool: 'pen',
    textStyle: { fontSize: 22, font: 'sans-serif', bold: false, italic: false, align: 'left', lineHeight: 1.4, pinned: false },
    renderEpoch: 1,
    thumbEpoch: 1,
    lastPen: 0,
    touchPinching: false,
    touches: new Map(),
    surfaces: [surface],
    penButtons: new Map([['pen', makeEl()], ['eraser', makeEl()], ['shape', makeEl()], ['lasso', makeEl()]]),
    selection: new Set(),
    undoStack: [],
    redoStack: [],
    snapshots: { capture: b => clone(b), clear() {} },
    eraserCursorRects: new WeakMap(),
    pageObservers: [],
    thumbObservers: [],
    thumbPainters: new Map(),
    pageCards: new Map(),
    sidebarItems: new Map(),
    pendingThumbs: new Set(),
    backgroundEraser: { stop() {}, execute: async () => ({ changes: [] }) },
    renderer: { clear() {}, draw() {}, cachedImage: () => undefined, strokeOutline: () => [] },
    pdfs: { clear: async () => {} },
    root: makeEl(),
    stage: makeEl(),
    contentEl: makeEl(),
    plugin: {
      settings: {
        penColor: '#000000', penWidth: 3, fingerInk: Boolean(opts.fingerInk),
        penEnabled: true, pressure: 0.7, eraser: 'stroke', eraserAutoPrevious: false,
        eraserOnly: 'all', eraserPrecision: 'standard', gridSnap: false, showResolved: false,
        presetColors: ['#000000'], colorHistory: [], inkProfiles: {},
      },
      selectionClipboard: null,
      saveSettings: async () => {},
      unique: async p => p,
    },
    repaint() {},
    paintUI() {},
    drawContext() {},
    drawFooter() {},
    drawSidebar() {},
    drawPages() {},
    updateSelectionBar() {},
    updateHistory() {},
    render() {},
    scheduleInfiniteRender() {},
    paintMinimap() {},
  });
  return { v, surface };
}

function setupTimerMocks() {
  const timeouts = new Map();
  let nextId = 1;
  globalThis.window = {
    setTimeout(fn, ms) { const id = nextId++; timeouts.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timeouts.delete(id); },
  };
  globalThis.requestAnimationFrame = fn => { const id = nextId++; timeouts.set(id, { fn: () => fn(performance.now()), ms: 16 }); setImmediate(() => { if (timeouts.has(id)) { timeouts.delete(id); fn(performance.now()); } }); return id; };
  globalThis.cancelAnimationFrame = id => { timeouts.delete(id); };
  return {
    timeouts,
    fire(id) {
      const entry = timeouts.get(id);
      if (!entry) return false;
      timeouts.delete(id);
      entry.fn();
      return true;
    },
    fireByMs(ms) {
      for (const [id, entry] of timeouts) {
        if (entry.ms === ms) {
          timeouts.delete(id);
          entry.fn();
          return true;
        }
      }
      return false;
    },
  };
}

// 1. Pressure mapping (Android zero-pressure end-blob fix)
{
  const gamma = 0.7;
  approx(mapPointerPressure(0, 'pen', gamma), Math.pow(0.05, gamma));
  approx(mapPointerPressure(0, 'touch', gamma), Math.pow(0.05, gamma));
  approx(mapPointerPressure(0, 'mouse', gamma), Math.pow(0.5, gamma));
  approx(mapPointerPressure(undefined, 'mouse', gamma), Math.pow(0.5, gamma));
  approx(mapPointerPressure(Number.NaN, 'pen', gamma), Math.pow(0.5, gamma));
  approx(mapPointerPressure(0.64, 'pen', gamma), Math.pow(0.64, gamma));

  const { v, surface } = createMockView();
  const penZero = v.point({ clientX: 100, clientY: 120, pressure: 0, pointerType: 'pen' }, surface);
  const mouseZero = v.point({ clientX: 100, clientY: 120, pressure: 0, pointerType: 'mouse' }, surface);
  approx(penZero[2], Math.pow(0.05, 0.7));
  approx(mouseZero[2], Math.pow(0.5, 0.7));
}

// 2. Infinite eraser 2px clip gap & table/link resize bw/bh
{
  const region = infiniteEraserClipRegion(100, 200, 40, 50, 2, 2);
  approx(region.x, 100 - 0.5);
  approx(region.y, 200 - 0.5);
  approx(region.w, 40 + 1);
  approx(region.h, 50 + 1);

  const clampedRegion = infiniteEraserClipRegion(0, 0, 10, 10, 0.01, 1);
  approx(clampedRegion.x, -40);
  approx(clampedRegion.w, 90);

  // Verify repaintEraserRegion clears and clips matching padded region
  const { v, surface } = createMockView({ infinite: true });
  v.camera = { x: 0, y: 0, zoom: 2 };
  surface.ink.width = 2000;
  surface.ink.height = 1400;
  const cleared = [], clipped = [];
  surface.ink.getContext = () => ({
    setTransform() {},
    clearRect(x, y, w, h) { cleared.push({ x, y, w, h }); },
    save() {}, restore() {}, translate() {}, scale() {},
    beginPath() {},
    rect(x, y, w, h) { clipped.push({ x, y, w, h }); },
    clip() {},
  });
  v.repaintEraserRegion(surface, 10, 20, 30, 40);
  assert.equal(cleared.length, 1);
  assert.equal(clipped.length, 1);
  approx(clipped[0].x, 10 - 0.5);
  approx(clipped[0].y, 20 - 0.5);
  approx(clipped[0].w, 30 + 1);
  approx(clipped[0].h, 40 + 1);

  // Table and link resize updates bw/bh on g.surface.page.items
  const tbl = { ...item('table', 10, 10, 100, 80, '#000'), bw: 100, bh: 80 };
  const lnk = { ...item('link', 10, 110, 120, 40, '#000'), bw: 120, bh: 40 };
  const { v: rv, surface: rsurf } = createMockView({ tool: 'lasso' });
  rsurf.page.items.push(tbl, lnk);
  rv.selection = new Set([tbl.id, lnk.id]);
  rv.gesture = {
    pointer: 1,
    pointerType: 'mouse',
    surface: rsurf,
    tool: 'lasso',
    points: [[130, 150, 0.5]],
    start: [130, 150, 0.5],
    last: [130, 150, 0.5],
    mode: 'resize',
    frame: { cx: 70, cy: 80, w: 120, h: 140, angle: 0 },
    original: clone([tbl, lnk]),
  };
  rv.pointerMove({ pointerId: 1, pointerType: 'mouse', clientX: 190, clientY: 220, preventDefault() {} }, rsurf);
  approx(tbl.bw, tbl.w);
  approx(tbl.bh, tbl.h);
  approx(lnk.bw, lnk.w);
  approx(lnk.bh, lnk.h);
  assert.ok(tbl.w > 100 && lnk.h > 40);
}

// 3. Sync conflict guard (setViewData, flush dirtyVersion, transferPage)
{
  const timers = setupTimerMocks();
  notices.length = 0;
  const { v } = createMockView();
  const created = [];
  const modified = [];
  let resolveModify;
  v.file = { path: 'notes/Math.penbook', basename: 'Math', parent: { path: 'notes' } };
  v.app = {
    vault: {
      create: async (p, data) => { created.push({ path: p, data }); },
      modify: async (file, data) => { modified.push({ file, data }); await new Promise(r => { resolveModify = r; }); },
    },
    workspace: { getLeavesOfType: () => [] },
  };
  v.run = fn => Promise.resolve(fn());

  // Local unsaved edit
  v.page.items.push(item('sticky', 20, 30, 100, 80, '#000'));
  v.changed(clone(v.book));
  assert.equal(v.dirty, true);
  assert.equal(v.dirtyVersion, 1);

  // Incoming remote sync while dirty: preserve local book, create conflict backup
  const remoteBook = newBook('Remote', 'blank');
  remoteBook.pages[0].items.push(item('text', 5, 5, 50, 50, '#111'));
  const remoteRaw = JSON.stringify(remoteBook);
  v.setViewData(remoteRaw, false);
  await new Promise(setImmediate);

  assert.equal(v.book.pages[0].items.length, 1);
  assert.equal(v.book.pages[0].items[0].kind, 'sticky');
  assert.equal(v.raw, remoteRaw);
  assert.equal(v.dirty, true);
  assert.equal(created.length, 1);
  assert.match(created[0].path, /^notes\/Math\.sync-conflict-.*\.inkflow$/);
  assert.equal(created[0].data, remoteRaw);
  assert.ok(notices.some(m => m.includes('冲突备份')));

  // Flush dirtyVersion race: concurrent edit during in-flight modify keeps dirty = true
  const flushPromise = v.flush();
  await new Promise(setImmediate);
  assert.equal(modified.length, 1);
  const firstWrite = modified[0].data;
  assert.equal(v.dirty, true); // Not cleared prematurely!

  // Echo of inFlightWrite is ignored
  const beforeEchoBook = v.book;
  v.setViewData(firstWrite, false);
  assert.equal(v.book, beforeEchoBook);

  // Concurrent edit while modify is still in flight
  v.page.items.push(item('sticky', 50, 50, 100, 80, '#000'));
  v.changed(clone(v.book));
  assert.equal(v.dirtyVersion, 2);

  resolveModify();
  await flushPromise;
  assert.equal(v.lastWritten, firstWrite);
  assert.equal(v.dirty, true); // Must stay dirty because dirtyVersion bumped!
  assert.equal(v.inFlightWrite, undefined);

  // Clean flush clears dirty when no concurrent edit occurred
  let resolveSecond;
  v.app.vault.modify = async (file, data) => { modified.push({ file, data }); await new Promise(r => { resolveSecond = r; }); };
  const secondFlush = v.flush();
  await new Promise(setImmediate);
  resolveSecond();
  await secondFlush;
  assert.equal(v.dirty, false);

  // Failed modify keeps dirty = true and preserves previous lastWritten
  v.page.items.push(item('sticky', 80, 80, 100, 80, '#000'));
  v.changed(clone(v.book));
  v.app.vault.modify = async () => { throw new Error('disk full'); };
  const origConsoleError = console.error;
  console.error = () => {};
  try { await v.flush(); } finally { console.error = origConsoleError; }
  assert.equal(v.dirty, true);
  assert.equal(v.inFlightWrite, undefined);
  assert.notEqual(v.lastWritten, JSON.stringify(v.book));
  timers.timeouts.clear();
}

// 4. transferPage flushes destination open PenbookView leaf first
{
  const timers = setupTimerMocks();
  const { v: src } = createMockView();
  const { v: dst } = createMockView();
  src.file = { path: 'src.penbook', basename: 'src', parent: { path: '' } };
  dst.file = { path: 'dst.penbook', basename: 'dst', parent: { path: '' } };
  dst.page.items.push(item('text', 12, 14, 90, 40, '#000'));
  dst.dirty = true;
  dst.dirtyVersion = 1;

  const events = [];
  let dstDisk = JSON.stringify(newBook('OldDst', 'blank'));
  dst.app = {
    vault: {
      modify: async (_file, data) => { events.push('flush-dst'); dstDisk = data; },
    },
  };
  const destFile = { path: 'dst.penbook', extension: 'penbook' };
  src.app = {
    vault: {
      getName: () => 'Vault',
      process: async (_file, fn) => {
        events.push('process-dst');
        dstDisk = fn(dstDisk);
      },
    },
    workspace: {
      getLeavesOfType: type => type === VIEW_TYPE ? [{ view: dst }] : [],
    },
  };
  // Bypass pickFile modal by testing the leaf flush + vault.process flow via stubbed pickFile?
  // Note: pickFile is imported from dialogs; verify flushPending works and transferPage invokes it.
  await dst.flushPending();
  assert.deepEqual(events, ['flush-dst']);
  assert.equal(JSON.parse(dstDisk).pages[0].items.length, 1);
  assert.equal(dst.dirty, false);
  // Check transferPage source references flushPending and VIEW_TYPE before vault.process
  const transferMatch = viewSource.match(/private async transferPage\([\s\S]*?vault\.process\(/);
  assert.ok(transferMatch && transferMatch[0].includes('getLeavesOfType(VIEW_TYPE)') && transferMatch[0].includes('flushPending()'));
  timers.timeouts.clear();
}

// 5. 0.7s hold-to-eraser races & interrupt recovery
{
  const timers = setupTimerMocks();
  const { v, surface } = createMockView({ tool: 'pen' });
  const setTools = [];
  const origSetTool = PenbookView.prototype.setTool;
  v.setTool = function (t) { setTools.push(t); return origSetTool.call(this, t); };

  // Start pen stroke and schedule shape timer
  v.pointerDown({ pointerId: 10, pointerType: 'pen', button: 0, buttons: 1, clientX: 100, clientY: 100, pressure: 0.5, preventDefault() {} }, surface);
  assert.ok(v.gesture);
  v.shapeTimer = 9999;
  v.gesture.snapped = item('shape', 10, 10, 50, 50, '#000');
  v.gesture.snappedBase = clone(v.gesture.snapped);
  v.gesture.holdPoint = [100, 100, 0.5];

  // Unrelated pointerUp must NOT cancel pen hold timer
  v.pointerUp({ pointerId: 99, pointerType: 'touch', clientX: 200, clientY: 200 });
  assert.ok(timers.fireByMs(700), '700ms pen hold timer should still be active');

  assert.equal(v.tool, 'eraser');
  assert.equal(v.gesture.tool, 'eraser');
  assert.equal(v.gesture.penHoldBefore, 'pen');
  assert.equal(v.shapeTimer, undefined);
  assert.equal(v.gesture.snapped, undefined);
  assert.equal(v.gesture.snappedBase, undefined);
  assert.equal(v.gesture.holdPoint, undefined);

  // Release pen -> finishEraser runs asynchronously, tool stays eraser until finishEraser resolves
  let resolveErase;
  v.backgroundEraser.execute = async () => new Promise(r => { resolveErase = () => r({ changes: [] }); });
  v.gesture.erasedStrokes.add('s1');
  v.page.items.push({ ...item('stroke', 90, 90, 20, 20, '#000'), id: 's1', points: [[0, 0, 0.5], [10, 10, 0.5]] });

  v.pointerUp({ pointerId: 10, pointerType: 'pen', clientX: 102, clientY: 102, pressure: 0 });
  // Even after a macrotask, no racy setTimeout(..., 0) restored tool prematurely
  assert.equal(setTools.length, 0);
  assert.equal(v.tool, 'eraser');

  await new Promise(setImmediate);
  resolveErase?.();
  await v.gesture?.ending;
  assert.equal(v.tool, 'pen');
  assert.deepEqual(setTools, ['pen']);

  // Interrupt recovery via pointerCancel / lostpointercapture when hold fired
  v.pointerDown({ pointerId: 11, pointerType: 'pen', button: 0, buttons: 1, clientX: 150, clientY: 150, pressure: 0.5, preventDefault() {} }, surface);
  assert.ok(timers.fireByMs(700));
  assert.equal(v.tool, 'eraser');
  v.pointerCancel({ pointerId: 11, pointerType: 'pen' });
  assert.equal(v.tool, 'pen');
  assert.equal(v.gesture, undefined);
  timers.timeouts.clear();
}

// 6. fingerInk 2-finger pinch & mobile gesture invariants
{
  const timers = setupTimerMocks();
  const { v, surface } = createMockView({ fingerInk: true, tool: 'pen', infinite: true });
  let drawPagesCalls = 0, persistCalls = 0;
  v.drawPages = () => { drawPagesCalls++; };
  v.persistViewport = () => { persistCalls++; };

  // 6a. Single-finger ink stroke draws and commits without triggering persistViewport/drawPages
  v.pointerDown({ pointerId: 1, pointerType: 'touch', button: 0, buttons: 1, clientX: 50, clientY: 50, pressure: 0.5, preventDefault() {} }, surface);
  assert.equal(v.touches.size, 1);
  assert.equal(v.gesture?.pointerType, 'touch');
  v.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 50, pressure: 0.5, preventDefault() {} }, surface);
  v.pointerUp({ pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 50, pressure: 0 });
  assert.equal(v.touches.size, 0);
  assert.equal(v.page.items.length, 1);
  assert.equal(persistCalls, 0);
  assert.equal(drawPagesCalls, 0);

  // 6b. Incipient 1st finger + 2nd finger lands -> cancels 1st finger stroke & starts pinch without tearing down DOM
  let renderCalls = 0;
  v.render = () => { renderCalls++; surface.page = v.book.pages[0]; };
  v.pointerDown({ pointerId: 2, pointerType: 'touch', button: 0, buttons: 1, clientX: 200, clientY: 200, pressure: 0.5, preventDefault() {} }, surface);
  v.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 204, clientY: 203, pressure: 0.5, preventDefault() {} }, surface);
  assert.equal(isIncipientTouchGesture(v.gesture, v.zoom), true);

  v.pointerDown({ pointerId: 3, pointerType: 'touch', button: 0, buttons: 1, clientX: 300, clientY: 200, pressure: 0.5, preventDefault() {} }, surface);
  assert.equal(v.gesture, undefined);
  assert.equal(renderCalls, 0);
  assert.equal(v.touches.size, 2);
  assert.ok(v.infinitePinch);
  assert.equal(v.page.items.length, 1); // No extra stroke committed!

  v.pointerMove({ pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 200, preventDefault() {} }, surface);
  assert.ok(v.camera.zoom > 1);
  v.pointerUp({ pointerId: 2, pointerType: 'touch', clientX: 204, clientY: 203 });
  assert.equal(v.touches.size, 1);
  v.pointerUp({ pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 200 });
  assert.equal(v.touches.size, 0);
  assert.ok(persistCalls > 0);

  // 6c. Real 1st-finger stroke (>= 28/zoom) rejects 2nd finger instead of aborting stroke
  v.camera = { x: 0, y: 0, zoom: 1 };
  v.zoom = 1;
  v.pointerDown({ pointerId: 4, pointerType: 'touch', button: 0, buttons: 1, clientX: 100, clientY: 100, pressure: 0.5, preventDefault() {} }, surface);
  v.pointerMove({ pointerId: 4, pointerType: 'touch', clientX: 160, clientY: 100, pressure: 0.5, preventDefault() {} }, surface);
  assert.equal(isIncipientTouchGesture(v.gesture, v.zoom), false);
  v.pointerDown({ pointerId: 5, pointerType: 'touch', button: 0, buttons: 1, clientX: 300, clientY: 300, pressure: 0.5, preventDefault() {} }, surface);
  assert.ok(v.gesture && v.gesture.pointer === 4);
  assert.equal(v.touches.size, 1);
  v.pointerUp({ pointerId: 4, pointerType: 'touch', clientX: 160, clientY: 100, pressure: 0 });
  assert.equal(v.page.items.length, 2);

  // 6d. Invariant: different pointerType (pen) takes over existing touch gesture
  v.pointerDown({ pointerId: 6, pointerType: 'touch', button: 0, buttons: 1, clientX: 10, clientY: 10, pressure: 0.5, preventDefault() {} }, surface);
  v.pointerMove({ pointerId: 6, pointerType: 'touch', clientX: 60, clientY: 10, pressure: 0.5, preventDefault() {} }, surface);
  v.pointerDown({ pointerId: 7, pointerType: 'pen', button: 0, buttons: 1, clientX: 300, clientY: 300, pressure: 0.5, preventDefault() {} }, surface);
  assert.equal(v.page.items.length, 3);
  assert.equal(v.gesture?.pointerType, 'pen');
  assert.equal(v.touches.size, 0);
  v.pointerUp({ pointerId: 7, pointerType: 'pen', clientX: 330, clientY: 300, pressure: 0 });
  assert.equal(v.page.items.length, 4);
  timers.timeouts.clear();
}

// 7. Paginated zoom edge clipping CSS, computeZoomScrollDelta, hand/middle/Space pan, and non-ink touch lift behavior
{
  const css = await readFile('styles.css', 'utf8');
  assert.match(css, /\.pb-pages\{[^}]*width:max-content[^}]*padding:0 24px[^}]*align-items:safe center[^}]*\}/);
  assert.match(css, /\.pb-stage\{[^}]*touch-action:pan-y[^}]*\}/);
  assert.match(css, /\.pb-sheet\{[^}]*touch-action:none[^}]*\}/);
  assert.match(css, /\.pb-sheet canvas\{[^}]*touch-action:none[^}]*\}/);
  assert.match(css, /\.pb-pages\.pb-pages-infinite\{[^}]*width:100%[^}]*padding:0[^}]*\}/);

  // 7a. Zoom anchor scroll delta from centered 0.8x to overflowing 1.6x
  const centeredDelta = computeZoomScrollDelta(
    { left: 182.4, top: 8, width: 635.2, height: 898.4 },
    { left: 24, top: 8, width: 1270.4, height: 1796.8 },
    [500, 350],
    [500, 350],
  );
  approx(centeredDelta.dx, 159.2);
  approx(centeredDelta.dy, 342);

  // Pinch zoom + midpoint translation delta
  const pinchDelta = computeZoomScrollDelta(
    { left: 100, top: 50, width: 800, height: 1000 },
    { left: 24, top: 10, width: 1600, height: 2000 },
    [300, 350],
    [350, 320],
  );
  approx(pinchDelta.dx, 74);
  approx(pinchDelta.dy, 290);

  // 7b. Paginated hand tool & middle/Space pan update stage scrollLeft/scrollTop and manage is-panning
  const { v, surface } = createMockView({ infinite: false, tool: 'hand' });
  v.stage.scrollLeft = 200;
  v.stage.scrollTop = 150;
  v.pointerDown({ pointerId: 20, pointerType: 'mouse', button: 0, buttons: 1, clientX: 300, clientY: 250, preventDefault() {} }, surface);
  assert.equal(surface.sheet.hasClass('is-panning'), true);
  v.pointerMove({ pointerId: 20, pointerType: 'mouse', clientX: 240, clientY: 210, preventDefault() {} }, surface);
  assert.equal(v.stage.scrollLeft, 260);
  assert.equal(v.stage.scrollTop, 190);
  v.pointerUp({ pointerId: 20, pointerType: 'mouse', clientX: 240, clientY: 210 });
  assert.equal(surface.sheet.hasClass('is-panning'), false);
  assert.equal(v.gesture, undefined);

  // Middle button pan in paginated pen mode
  v.tool = 'pen';
  v.pointerDown({ pointerId: 21, pointerType: 'mouse', button: 1, buttons: 4, clientX: 100, clientY: 100, preventDefault() {} }, surface);
  assert.equal(surface.sheet.hasClass('is-panning'), true);
  v.pointerMove({ pointerId: 21, pointerType: 'mouse', clientX: 150, clientY: 130, preventDefault() {} }, surface);
  assert.equal(v.stage.scrollLeft, 210);
  assert.equal(v.stage.scrollTop, 160);
  v.pointerUp({ pointerId: 21, pointerType: 'mouse', clientX: 150, clientY: 130 });
  assert.equal(surface.sheet.hasClass('is-panning'), false);

  // Space + left drag pan in paginated pen mode
  const prevElement = globalThis.Element;
  globalThis.Element ??= class {};
  try {
    v.key({ code: 'Space', key: ' ', ctrlKey: false, metaKey: false, altKey: false, target: v.root, defaultPrevented: false, isComposing: false, keyCode: 32, preventDefault() {}, stopPropagation() {} });
  } finally {
    if (prevElement === undefined) delete globalThis.Element;
  }
  assert.equal(v.stage.hasClass('pb-space-pan'), true);
  v.pointerDown({ pointerId: 22, pointerType: 'mouse', button: 0, buttons: 1, clientX: 200, clientY: 200, preventDefault() {} }, surface);
  assert.equal(surface.sheet.hasClass('is-panning'), true);
  v.pointerMove({ pointerId: 22, pointerType: 'mouse', clientX: 170, clientY: 180, preventDefault() {} }, surface);
  assert.equal(v.stage.scrollLeft, 240);
  assert.equal(v.stage.scrollTop, 180);
  v.pointerUp({ pointerId: 22, pointerType: 'mouse', clientX: 170, clientY: 180 });
  assert.equal(surface.sheet.hasClass('is-panning'), false);

  // 7c. Non-ink single-finger pan must NOT call drawPages() on lift; two-finger pinch MUST call drawPages() and preserve scroll
  const { v: tv, surface: tsurf } = createMockView({ infinite: false, fingerInk: false, tool: 'pen' });
  let tvDrawPages = 0;
  tv.drawPages = () => {
    tvDrawPages++;
    tv.stage.scrollLeft = 0;
    tv.stage.scrollTop = 0;
  };
  tv.stage.scrollLeft = 100;
  tv.stage.scrollTop = 80;
  tv.pointerDown({ pointerId: 30, pointerType: 'touch', button: 0, buttons: 1, clientX: 300, clientY: 300, preventDefault() {} }, tsurf);
  tv.pointerMove({ pointerId: 30, pointerType: 'touch', clientX: 250, clientY: 270, preventDefault() {} }, tsurf);
  assert.equal(tv.stage.scrollLeft, 150);
  assert.equal(tv.stage.scrollTop, 110);
  tv.pointerUp({ pointerId: 30, pointerType: 'touch', clientX: 250, clientY: 270 });
  assert.equal(tvDrawPages, 0);
  assert.equal(tv.stage.scrollLeft, 150);
  assert.equal(tv.stage.scrollTop, 110);

  // Two-finger pinch in paginated mode calls drawPages once and restores scrollLeft/scrollTop
  tv.pointerDown({ pointerId: 31, pointerType: 'touch', button: 0, buttons: 1, clientX: 200, clientY: 200, preventDefault() {} }, tsurf);
  tv.pointerDown({ pointerId: 32, pointerType: 'touch', button: 0, buttons: 1, clientX: 300, clientY: 200, preventDefault() {} }, tsurf);
  tv.pointerMove({ pointerId: 32, pointerType: 'touch', clientX: 400, clientY: 200, preventDefault() {} }, tsurf);
  const expectedLeft = tv.stage.scrollLeft;
  const expectedTop = tv.stage.scrollTop;
  tv.pointerUp({ pointerId: 31, pointerType: 'touch', clientX: 200, clientY: 200 });
  assert.equal(tvDrawPages, 0);
  tv.pointerUp({ pointerId: 32, pointerType: 'touch', clientX: 400, clientY: 200 });
  assert.equal(tvDrawPages, 1);
  assert.equal(tv.stage.scrollLeft, expectedLeft);
  assert.equal(tv.stage.scrollTop, expectedTop);
}

// 8. High-resolution render quality scaling & idle UI canvas release
{
  const a4W = 794, a4H = 1123;
  // Standard preserves legacy cap <= 2 and pixel budget <= 4M
  approx(computePageRenderScale(a4W, a4H, 1.0, 1.0, 'standard'), 1.0);
  approx(computePageRenderScale(a4W, a4H, 2.5, 2.0, 'standard'), 2.0);
  // High (default) supersamples 1x displays and lifts cap to 3x (<= 10M px)
  assert.ok(computePageRenderScale(a4W, a4H, 0.8, 1.0, 'high') >= 1.49);
  approx(computePageRenderScale(a4W, a4H, 1.2, 2.625, 'high'), 3.0);
  assert.ok(a4W * a4H * Math.pow(computePageRenderScale(a4W, a4H, 4.0, 3.0, 'high'), 2) <= 10_000_001);
  // Ultra reaches 4x on A4 (<= 16M px)
  approx(computePageRenderScale(a4W, a4H, 1.5, 2.625, 'ultra'), 4.0);
  assert.ok(a4W * a4H * Math.pow(computePageRenderScale(a4W, a4H, 4.0, 3.0, 'ultra'), 2) <= 16_000_001);
  // Safety clamp for extreme dimensions
  assert.ok(computePageRenderScale(9000, 100, 4.0, 3.0, 'ultra') * 9000 <= 16384.01);

  // Idle paged surface shrinks ui canvas to 1x1 when no active overlay/cursor/preview
  const { v, surface } = createMockView({ infinite: false, tool: 'pen' });
  delete v.paintUI;
  v.uiTheme = { root: v.root, accent: '#7f6df2', background: '#ffffff', muted: '#888888' };
  surface.visible = true;
  surface.ink.width = 1600;
  surface.ink.height = 2200;
  surface.ui.width = 1600;
  surface.ui.height = 2200;
  surface.ui.parentElement = surface.sheet;
  v.hover = undefined;
  v.selection = new Set();
  v.paintUI(surface);
  assert.equal(surface.ui.width, 1);
  assert.equal(surface.ui.height, 1);
}

// 9. Intuitive real-time curved stroke engine (no start-straightening or rubber-band tail)
{
  // Single touchdown point immediately produces a closed dot polygon centered on the contact point
  const dot = buildStrokeOutline([[50, 60, 0.5]], { size: 6, thinning: 0.5 });
  assert.ok(dot.length >= 12);
  const cx = dot.reduce((s, p) => s + p[0], 0) / dot.length;
  const cy = dot.reduce((s, p) => s + p[1], 0) / dot.length;
  approx(cx, 50, 0.5);
  approx(cy, 60, 0.5);

  // Short curved opening (path length < pen width) must still bend around the middle control point
  const shortCurve = buildStrokeOutline([[0, 0, 0.5], [4, 0, 0.5], [4, 4, 0.5]], { size: 12, thinning: 0 });
  assert.ok(shortCurve.length > 20);
  // Check vertices reach both exact start cap (x <= -5.5) and exact end cap (y >= 9.5)
  assert.ok(Math.min(...shortCurve.map(p => p[0])) <= -5.5);
  assert.ok(Math.max(...shortCurve.map(p => p[1])) >= 9.5);

  // Zero rubber-band lag even with stability = 100: outline must always reach the latest raw pen tip
  const pts = [
    [0, 0, 0.5],
    [20, 2, 0.55],
    [40, 12, 0.6],
    [55, 35, 0.65],
    [50, 70, 0.7],
  ];
  const stabilized = buildStrokeOutline(pts, { size: 4, thinning: 0.5, stability: 100 });
  assert.ok(stabilized.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  const minDistToTip = Math.min(...stabilized.map(([x, y]) => Math.hypot(x - 50, y - 70)));
  assert.ok(minDistToTip <= 3.2, `expected outline to reach pen tip, got minDist=${minDistToTip}`);

  // 180-degree hairpin reversal produces bounded finite vertices with no miter spike
  const hairpin = buildStrokeOutline([[0, 0, 0.5], [40, 0, 0.5], [0, 0.5, 0.5]], { size: 8, thinning: 0 });
  assert.ok(hairpin.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  assert.ok(Math.max(...hairpin.map(p => p[0])) <= 45, 'hairpin turn must not produce miter spike');

  // pointerDown with pen tool immediately draws initial preview on ui canvas
  const { v, surface } = createMockView({ infinite: false, tool: 'pen' });
  delete v.paintUI;
  v.uiTheme = { root: v.root, accent: '#7f6df2', background: '#ffffff', muted: '#888888' };
  surface.visible = true;
  surface.ink.width = 1200;
  surface.ink.height = 1600;
  surface.ui.parentElement = surface.sheet;
  surface.ui.getContext = () => ({
    setTransform() {}, clearRect() {}, translate() {}, scale() {},
    save() {}, restore() {}, beginPath() {}, arc() {}, stroke() {}, fill() {},
    moveTo() {}, lineTo() {}, closePath() {}, setLineDash() {},
  });
  let previewDrawn = false;
  v.renderer = { ...v.renderer, draw: (_ctx, o) => { if (o?.kind === 'stroke') previewDrawn = true; } };
  v.pointerDown({ pointerId: 99, pointerType: 'pen', button: 0, buttons: 1, clientX: 100, clientY: 120, pressure: 0.6, preventDefault() {} }, surface);
  assert.equal(previewDrawn, true);
  assert.equal(surface.ui.width, 1200);
  assert.equal(surface.ui.height, 1600);
}

// 10. 0.6.2 bug-fix regressions
{
  // 10a. localPoint zero-dimension guard (no NaN/Infinity)
  const zeroW = { ...item('shape', 10, 20, 0, 50, '#000'), bw: 1, bh: 50 };
  const [lx, ly] = localPoint(zeroW, 10, 30);
  assert.ok(Number.isFinite(lx) && Number.isFinite(ly));

  // 10b. flipItems toggles flipX/flipY for images and round-trips through parseBook
  const img = { ...item('image', 10, 10, 100, 80, '#000'), resource: 'r1' };
  flipItems([img], 'horizontal');
  assert.equal(img.flipX, true);
  assert.equal(img.flipY, undefined);
  flipItems([img], 'vertical');
  assert.equal(img.flipX, true);
  assert.equal(img.flipY, true);
  const bookWithFlipped = newBook('FlipTest', 'blank');
  bookWithFlipped.pages[0].items.push(img);
  const parsedFlipped = parseBook(JSON.stringify(bookWithFlipped));
  assert.equal(parsedFlipped.pages[0].items[0].flipX, true);
  assert.equal(parsedFlipped.pages[0].items[0].flipY, true);
  flipItems([img], 'horizontal');
  assert.equal(img.flipX, undefined);

  // 10c. findItemTextMatches skips hidden resolved stickies when showResolved=false
  const resolvedSticky = { ...item('sticky', 0, 0, 120, 80, '#000'), text: 'SecretResolved', resolved: true };
  const openSticky = { ...item('sticky', 0, 100, 120, 80, '#000'), text: 'SecretOpen', resolved: false };
  assert.equal(findItemTextMatches([resolvedSticky, openSticky], 'Secret', 0, 'p1', false, false).length, 1);
  assert.equal(findItemTextMatches([resolvedSticky, openSticky], 'Secret', 0, 'p1', false, true).length, 2);

  // 10d. Vertical PDF text run slices along y-axis instead of x-axis
  const vRuns = extractPageTextRuns(
    [{ str: 'ABCD', dir: 'ttb', transform: [12, 0, 0, 12, 100, 300], width: 12, height: 80 }],
    { width: 400, height: 600, transform: [1, 0, 0, -1, 0, 600] },
    { width: 400, height: 600 },
  );
  assert.equal(vRuns.length, 1);
  assert.equal(vRuns[0].vertical, true);
  const vHits = findMatchesInRuns(vRuns, 'CD', 0, 'p1', false);
  assert.equal(vHits.length, 1);
  approx(vHits[0].rects[0].w, vRuns[0].w, 1e-4);
  approx(vHits[0].rects[0].h, vRuns[0].h * 0.5, 1e-4);
  assert.ok(vHits[0].rects[0].y > vRuns[0].y + vRuns[0].h * 0.45);

  // 10e. transferObjects guards locked target, skips locked source on move, remaps bindings/groups, and repaints target
  const b2 = newBook('TransferTest', 'blank');
  const p2 = newPage('blank');
  p2.locked = true;
  b2.pages.push(p2);
  const { v: tv } = createMockView({ book: b2, tool: 'lasso' });
  const boxA = { ...item('shape', 10, 10, 60, 40, '#000'), shape: 'rectangle', group: 'g1' };
  const conn = { ...item('shape', 70, 30, 50, 10, '#000'), shape: 'arrow', group: 'g1', startBinding: { itemId: boxA.id, anchor: 'right' } };
  const lockedBox = { ...item('shape', 200, 10, 40, 40, '#000'), shape: 'rectangle', locked: true };
  b2.pages[0].items.push(boxA, conn, lockedBox);
  tv.selection = new Set([boxA.id, conn.id, lockedBox.id]);
  let repaintedTarget = false;
  const targetSurface = { page: p2, visible: true, sheet: makeEl(), bg: { width: 100, height: 100 }, ink: { width: 100, height: 100 }, ui: makeEl(), text: makeEl(), epoch: 1 };
  tv.surfaces.push(targetSurface);
  tv.paint = async s => { if (s === targetSurface) repaintedTarget = true; };
  sidecarHooks.form = async () => ({ page: p2.id, mode: 'move' });
  await tv.transferObjects();
  assert.equal(p2.items.length, 0, 'locked target page must block transferObjects');
  p2.locked = false;
  await tv.transferObjects();
  assert.equal(p2.items.length, 2, 'locked source item must not be moved or duplicated');
  assert.equal(b2.pages[0].items.length, 1);
  assert.equal(b2.pages[0].items[0].id, lockedBox.id);
  const movedBox = p2.items.find(o => o.shape === 'rectangle');
  const movedConn = p2.items.find(o => o.shape === 'arrow');
  assert.ok(movedBox && movedConn);
  assert.equal(movedConn.startBinding?.itemId, movedBox.id, 'connector binding must remap to transferred target id');
  assert.equal(movedBox.group, movedConn.group);
  assert.notEqual(movedBox.group, 'g1');
  assert.equal(repaintedTarget, true, 'visible target surface must repaint after transferObjects');

  // 10f. syncSettings immediately updates open view state and root classes
  tv.plugin.settings.fingerInk = true;
  tv.plugin.settings.leftHanded = true;
  tv.plugin.settings.toolbarBottom = true;
  tv.syncSettings();
  assert.equal(tv.fingerInk, true);
  assert.equal(tv.root.hasClass('pb-left'), true);
  assert.equal(tv.root.hasClass('pb-bottom'), true);

  // 10g. PdfInkFlowView.handleSourcePdfRename migrates atomically without conflict or orphan, and writeViewData uses ensureAdapterFolder
  const pdfBook = newBook('OldDoc', 'blank');
  pdfBook.resources.pdf1 = { type: 'pdf', name: 'OldDoc.pdf', mime: 'application/pdf', data: '', vaultPath: 'docs/OldDoc.pdf' };
  const pv = Object.create(PdfInkFlowView.prototype);
  Object.assign(pv, {
    book: pdfBook,
    valid: true,
    closed: false,
    dirty: true,
    dirtyVersion: 1,
    saving: Promise.resolve(),
    isPdfSidecarMode: true,
    app: { vault: { adapter: { write: async () => {} } } },
    plugin: { settings: { pdfAnnotationFolder: '.inkflow-annotations' }, unique: async p => p },
  });
  let wrotePath = '', removedOld = '', ensuredDir = '';
  sidecarHooks.hasPdfSidecar = async () => true;
  sidecarHooks.writePdfSidecar = async (_app, p) => { wrotePath = `.inkflow-annotations/${p}.inkflow`; return wrotePath; };
  sidecarHooks.removePdfSidecar = async (_app, oldP) => { removedOld = oldP; };
  sidecarHooks.ensureAdapterFolder = async (_app, dir) => { ensuredDir = dir; };
  sidecarHooks.readPdfSidecar = async () => '{"external":true}';
  await pv.handleSourcePdfRename('docs/OldDoc.pdf', 'docs/NewDoc.pdf');
  assert.equal(pdfBook.resources.pdf1.vaultPath, 'docs/NewDoc.pdf');
  assert.equal(pdfBook.resources.pdf1.name, 'NewDoc.pdf');
  assert.equal(pdfBook.title, 'NewDoc');
  assert.equal(pv.dirty, false);
  assert.equal(removedOld, 'docs/OldDoc.pdf');
  assert.ok(wrotePath.includes('NewDoc.pdf'));
  await pv.writeViewData({ path: 'docs/NewDoc.pdf', basename: 'NewDoc' }, JSON.stringify(pdfBook));
  assert.equal(ensuredDir, '.inkflow-annotations', 'conflict backup must create hidden folder via ensureAdapterFolder');
}

console.log(JSON.stringify({ viewStabilityPassed: true }));
