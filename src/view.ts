import { FileView, Platform, TextFileView, WorkspaceLeaf, Notice, Menu, TFile, normalizePath, Setting, Scope } from 'obsidian';
import InkFlowPlugin, { PAPERS, ReadingFilterMode } from './main';
import { Notebook, Page, Item, Point, Pen, Shape, Paper, InkProfile, Resource, DEFAULT_INK, NOTEBOOK_EXT, isNotebookExtension, isPdfExtension, ViewportBookmark, isInfiniteBook, uid, clone, newBook, newPage, parseBook, item, stroke, contains, localPoint, inPolygon, encode, decode, resourceUrl, contrastColor } from './model';
import { Renderer } from './render';
import { PDFs } from './pdf';
import { ensureAdapterFolder, hasPdfSidecar, readPdfSidecar, removePdfSidecar, sanitizeFolder, writePdfSidecar } from './pdf-sidecar';
import { copyPages } from './page-transfer';
import { form, pickFile, localFile, confirmAction, sizeControl, sizeDialog, popover, rememberAnchor, toolAnchor, dismissPopoverFor, editTable } from './dialogs';
import { icon, pathIcon, dropdownIcon, PEN_ICONS, SHAPE_ICONS, ERASER_ICONS, SELECT_ALL_ICON, LASER_ICON, UI_ICONS, ICONS, actionIcon } from './icons';
import { panelHeader, section, row, toggle, slider, cards, segments } from './panels';
import { inkPalette } from './palette';
import { templatePicker, infiniteTemplatePicker } from './templates';
import { calculate } from './calculate';
import { recognizeShape } from './auto-shape';
import { fontSelect } from './fonts';
import { itemSvg } from './svg-export';
import { BackgroundEraser } from './erase-background';
import { SnapshotStore, Snapshot, historyWeight } from './history';
import { extendLaserTrail } from './laser';
import { SHORTCUTS, ShortcutAction, EDIT_ACTIONS, SELECTION_ACTIONS, shortcutAction, shortcutHint } from './shortcuts';
import { pageAtOffset } from './page-navigation';
import { SelectionClipboard, selectionClipboard, pasteItems } from './selection-clipboard';
import { importPdfPages, createPdfPageShells, shouldUsePdfShells, loadPdfPageLinks } from './pdf-import';
import { cropPage, rotateCrop, expandPageMargins, resetPageMargins, pageContentRect } from './page-crop';
import { A4_HEIGHT, A4_WIDTH, Camera, INFINITE_MAX_ZOOM, INFINITE_MIN_ZOOM, Rect, Size, buildVirtualExportPage, clampInfiniteZoom, computeA4Tiles, contentBounds, drawInfiniteBackground, filterVisibleItems, fitCameraToBounds, itemAABB, pinchTransform, rectsIntersect, renderInfiniteExportCanvas, screenToWorld, visibleWorldRect, worldToScreen, zoomAtScreenPoint } from './infinite';
import { DEFAULT_PEN_FAVORITES, MAX_PEN_FAVORITES, PenFavorite, normalizePenFavorites, renderPenFavoritesDock, upsertPenFavorite } from './pen-favorites';
import { AlignAction, AlignmentGuide, LassoMode, SelectionFilterKind, alignItems, computeMoveSnap, filterSelectionByKind, flipItems, itemsInRect } from './selection-tools';
import { CONNECTABLE_SHAPES, ConnectorItem, ConnectorRoute, adjustSnappedShape, clearDanglingBindings, computeConnectorPoints, findNearestAnchor, findScribbleTargets, getShapeAnchors, isScribbleGesture, updateBoundConnectors } from './shape-connectors';
import { PdfSearchController, PdfSearchMatch, drawSearchHighlights } from './pdf-search';
import { formatEmbedLink } from './embed';
import { pruneUnusedResources } from './resources';
import { activeLayerIdFor, isActiveLayerWritable, isItemLockedOnPage, isItemVisibleOnPage, itemLayerOpacity, openLayersPopover, sortItemsByLayer } from './layers';
import { ElementAsset, openElementsPopover } from './elements';
import { ZoomBoxController, ZoomBoxRect } from './zoom-box';
import { PageRect, PdfMarkupSubtype, PdfSelectionAction, PdfSelectionBar, buildPdfMarkupItems, formatMarkdownQuote } from './pdf-selection';
import { openVisualCropOverlay } from './crop-overlay';
import { openFormulaModal, renderLatexToSvg } from './formula';
import { RulerState, VirtualRulerOverlay, createDefaultRuler, snapPointToRuler } from './ruler';
import { appendExcerptToNote, cropCanvasRegionToPng, formatExcerptMarkdown } from './excerpt';
import { AnnotationGroupBy, buildAnnotationMarkdown, collectBookAnnotations, mergeSyncedSection } from './annotation-export';
import { AudioRecordingSession, AudioReplayBar, findItemsAtAudioTime, formatAudioTime, resolveVaultResourceUrl, startLocalAudioRecording } from './audio-sync';
import { ReviewModeSession, buildSpacedRepetitionCards } from './review-mode';
import { openPageOcrModal } from './ocr';

export const VIEW_TYPE='inkflow-view';
export const PDF_VIEW_TYPE='inkflow-pdf-view';
const AUTO_SHAPE_MOVE_THRESHOLD=8;
type Tool='pen'|'eraser'|'lasso'|'shape'|'text'|'sticky'|'link'|'table'|'formula'|'excerpt'|'hand'|'laser'|'tape';
type ResizeHandle='nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w';
interface Surface {page:Page;sheet:HTMLElement;bg:HTMLCanvasElement;ink:HTMLCanvasElement;ui:HTMLCanvasElement;text:HTMLElement;epoch:number;visible?:boolean;backgroundReady?:boolean;controller?:AbortController;paintVersion?:number;images?:Map<string,HTMLImageElement>;}
interface SelectionFrame {cx:number;cy:number;w:number;h:number;angle:number;}
interface Gesture {pointer:number;pointerType?:string;surface:Surface;tool:Tool;points:Point[];start:Point;last:Point;lastClient?:[number,number];panX?:number;panY?:number;lastMoved?:number;holdPoint?:Point;snapped?:Item;snappedBase?:Item;penHoldBefore?:Tool;edited?:boolean;erasedStrokes?:Set<string>;eraseOutlines?:Map<string,number[][]>;eraseSession?:string;eraseRadius?:number;eraseQueue?:{from:Point;to:Point}[];erasePending?:Promise<void>;ending?:Promise<void>;finalized?:boolean;mode?:'move'|'resize'|'rotate';resizeHandle?:ResizeHandle;shiftKey?:boolean;original?:Item[];frame?:SelectionFrame;before?:Snapshot;rulerEdge?:'top'|'bottom';rulerStartAlong?:number;audioStartMs?:number;zoomBoxDrag?:{startRect:ZoomBoxRect};moveSnapBounds?:Rect[];moveOrigBounds?:Rect;}

/** Compute straight-line endpoints with ±8° snapping to horizontal, vertical, and 45° axes. */
export function straightLinePoints(start:Point,end:Point):[Point,Point]{
  const dx=end[0]-start[0],dy=end[1]-start[1],len=Math.hypot(dx,dy);
  if(len<1e-3)return[start,end];
  const angle=Math.atan2(dy,dx),step=Math.PI/4,nearest=Math.round(angle/step)*step;
  const tol=(8*Math.PI)/180;
  if(Math.abs(angle-nearest)<=tol){
    return[start,[start[0]+Math.cos(nearest)*len,start[1]+Math.sin(nearest)*len,end[2]]];
  }
  return[start,end];
}

export function mapPointerPressure(pressure:number|undefined,pointerType:string|undefined,gamma:number){
  const raw=typeof pressure==='number'&&Number.isFinite(pressure)?(pointerType==='mouse'&&pressure===0?0.5:pressure):0.5;
  return Math.pow(Math.max(.05,raw),gamma);
}

export function infiniteEraserClipRegion(x:number,y:number,w:number,h:number,zoom:number,dpr:number):Rect{
  const pad=2/Math.max(0.05,zoom*dpr);
  return{x:x-pad,y:y-pad,w:w+pad*2,h:h+pad*2};
}

export function isIncipientTouchGesture(g:{pointerType?:string;points:Point[];start:Point;last:Point;snapped?:Item;edited?:boolean;erasedStrokes?:Set<string>},zoom:number){
  if(g.pointerType!=='touch'||g.snapped||g.edited||g.erasedStrokes?.size)return false;
  if(g.points.length>10)return false;
  const limit=28/Math.max(0.1,zoom);
  if(Math.hypot(g.last[0]-g.start[0],g.last[1]-g.start[1])>=limit)return false;
  let path=0;
  for(let i=1;i<g.points.length;i++){
    path+=Math.hypot(g.points[i][0]-g.points[i-1][0],g.points[i][1]-g.points[i-1][1]);
    if(path>=limit)return false;
  }
  return true;
}

export type RenderQuality = 'standard' | 'high' | 'ultra';
export interface RenderQualityConfig {
  maxScale: number;
  maxPixels: number;
  minDpr: number;
  supersample: number;
  maxInfiniteDpr: number;
  maxInfinitePixels: number;
  pdfCacheBytes: number;
}
export function renderQualityConfig(quality?: RenderQuality, isMobile: boolean = Platform.isMobile): RenderQualityConfig {
  if (isMobile) {
    if (quality === 'standard') {
      return { maxScale: 2, maxPixels: 2_500_000, minDpr: 1, supersample: 1, maxInfiniteDpr: 2, maxInfinitePixels: 4_000_000, pdfCacheBytes: 16 * 1024 * 1024 };
    }
    if (quality === 'ultra') {
      return { maxScale: 3.5, maxPixels: 8_000_000, minDpr: 1.5, supersample: 1.15, maxInfiniteDpr: 3, maxInfinitePixels: 9_000_000, pdfCacheBytes: 40 * 1024 * 1024 };
    }
    return { maxScale: 2.5, maxPixels: 4_500_000, minDpr: 1.25, supersample: 1, maxInfiniteDpr: 2.5, maxInfinitePixels: 6_000_000, pdfCacheBytes: 24 * 1024 * 1024 };
  }
  if (quality === 'standard') {
    return { maxScale: 2, maxPixels: 4_000_000, minDpr: 1, supersample: 1, maxInfiniteDpr: 2, maxInfinitePixels: 8_000_000, pdfCacheBytes: 32 * 1024 * 1024 };
  }
  if (quality === 'ultra') {
    return { maxScale: 4, maxPixels: 16_000_000, minDpr: 2, supersample: 1.5, maxInfiniteDpr: 4, maxInfinitePixels: 16_000_000, pdfCacheBytes: 96 * 1024 * 1024 };
  }
  return { maxScale: 3, maxPixels: 10_000_000, minDpr: 1.5, supersample: 1.25, maxInfiniteDpr: 3, maxInfinitePixels: 12_000_000, pdfCacheBytes: 64 * 1024 * 1024 };
}

export function computePageRenderScale(
  pageWidth: number,
  pageHeight: number,
  zoom: number,
  devicePixelRatio: number,
  quality: RenderQuality = 'high',
): number {
  const cfg = renderQualityConfig(quality);
  const dpr = Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1);
  const effectiveDpr = Math.max(dpr, cfg.minDpr) * cfg.supersample;
  const area = Math.max(1, pageWidth * pageHeight);
  const maxByPixels = Math.sqrt(cfg.maxPixels / area);
  const maxByDim = Math.min(16384 / Math.max(1, pageWidth), 16384 / Math.max(1, pageHeight));
  return Math.min(cfg.maxScale, Math.max(0.25, effectiveDpr * Math.max(0.1, zoom)), maxByPixels, maxByDim);
}

export function computeZoomScrollDelta(
  beforeSheet:{left:number;top:number;width:number;height:number},
  afterSheet:{left:number;top:number;width:number;height:number},
  beforeAnchor:[number,number],
  afterAnchor:[number,number]=beforeAnchor,
):{dx:number;dy:number}{
  const u=beforeSheet.width>0?(beforeAnchor[0]-beforeSheet.left)/beforeSheet.width:0.5;
  const v=beforeSheet.height>0?(beforeAnchor[1]-beforeSheet.top)/beforeSheet.height:0.5;
  return{dx:afterSheet.left+u*afterSheet.width-afterAnchor[0],dy:afterSheet.top+v*afterSheet.height-afterAnchor[1]};
}

export class InkFlowView extends TextFileView {
  book:Notebook=newBook();index=0;valid=false;raw='';
  get infinite(){return isInfiniteBook(this.book);}
  camera:Camera={x:0,y:0,zoom:1};showGuides=false;
  private minimapVisible=false;private minimapEl?:HTMLElement;private minimapCanvas?:HTMLCanvasElement;
  private minimapDragging?:{pointerId:number;bounds:Rect};
  private spacePanning=false;private middlePan?:{pointerId:number;lastX:number;lastY:number};
  private infinitePinch?:{camera:Camera;mid:[number,number];distance:number};
  private infiniteFrame?:number;private cameraSaveTimer?:number;private sidebarInitBook?:Notebook;
  private zoomLabelEl?:HTMLElement;private coordLabelEl?:HTMLElement;private inlineReposition?:()=>void;
  root!:HTMLElement;toolbar!:HTMLElement;toolbarWrap!:HTMLElement;contextWrap!:HTMLElement;contextEl!:HTMLElement;sidebar!:HTMLElement;stage!:HTMLElement;pagesEl!:HTMLElement;footer!:HTMLElement;selectionBar!:HTMLElement;
  renderer=new Renderer();pdfs:PDFs;surfaces:Surface[]=[];
  tool:Tool='pen';pen:Pen='fountain';shape:Shape='rectangle';color:string;width:number;eraserSize=22;
  zoom=0.8;layout:'single'|'continuous'|'spread'='continuous';reading=false;fingerInk=false;selection=new Set<string>();
  undoStack:Snapshot[]=[];redoStack:Snapshot[]=[];gesture?:Gesture;
  get clipboard(){return this.plugin.selectionClipboard;}
  set clipboard(value:SelectionClipboard|null){this.plugin.selectionClipboard=value;}
  touches=new Map<number,{x:number;y:number}>();pinch?:{distance:number;zoom:number;cx:number;cy:number};lastPen=0;
  private touchPinching=false;
  private touchTap?:{startTime:number;maxFingers:number;moved:boolean;starts:Map<number,{x:number;y:number}>};
  private panInertiaFrame?:number;private panVelocity={vx:0,vy:0,lastTime:0};
  private loadedPdfLinks=new WeakSet<Page>();
  private pdfSelectionBar=new PdfSelectionBar();
  private pdfSelTimer?:number;
  private zoomBox?:ZoomBoxController;
  private zoomBoxRect?:ZoomBoxRect;
  private zoomBoxStroke?:{points:Point[];before?:Snapshot;surface:Surface;tool:'pen'|'eraser';eraseRadius:number};
  private batchPageMode=false;
  private selectedPageIds=new Set<string>();
  renderEpoch=0;thumbEpoch=0;closed=false;sidebarQuery='';penButtons=new Map<Tool,HTMLButtonElement>();resizeObserver?:ResizeObserver;
  protected isPdfSidecarMode=false;protected lazyPdfPages=false;
  private saveTimer?:number;protected dirty=false;protected dirtyVersion=0;private inFlightWrite?:string;private inFlightWriteSigs=new Map<string,number>();protected saving:Promise<void>=Promise.resolve();private saveFailed=false;
  private wasActive=false;
  private pageObservers:IntersectionObserver[]=[];private thumbObservers:IntersectionObserver[]=[];
  private toolbarLeft!:HTMLElement;private toolbarRight!:HTMLElement;private toolbarScrollWrap!:HTMLElement;private contextRow!:HTMLElement;private historyEl!:HTMLElement;
  private laserTrail?:{surface:Surface;points:{point:Point;start:boolean}[];releasedAt?:number};private laserFrame?:number;
  private selectionKey='';private selectionAngle=0;
  private shapeTimer?:number;private automaticShape=true;
  private hover?:{surface:Surface;point:Point};
  private eraserCursorRects=new WeakMap<Surface,{x:number;y:number;w:number;h:number}>();
  private penPreviewRects=new WeakMap<Surface,{x:number;y:number;w:number;h:number}>();
  private minimapCache?:{canvas:HTMLCanvasElement;key:string};
  private minimapBoundsCache?:{items:Item[];len:number;dirtyVersion:number;cb:Rect|null};
  private backgroundEraser=new BackgroundEraser();
  private penEraserBefore?:Tool;private penHoldTimer?:number;private penHoldStart?:Point;private penHoldFired=false;private lastPointerType?:string;
  private snapshots=new SnapshotStore();
  protected lastWritten?:string;
  protected lastWrittenSig?:string;
  private thumbsController?:AbortController;
  private repaintFrame?:number;
  private pageScrollFrame?:number;
  private previewFrame?:number;
  private previewWork?:()=>void;
  private sidebarStructure='';
  private sidebarElement?:HTMLElement;
  private thumbPainters=new Map<string,()=>void>();
  private pageCards=new Map<string,HTMLElement>();
  private thumbFrame?:number;
  private sidebarItems=new Map<string,{items:Item[];length:number}>();
  private pendingThumbs=new Set<string>();
  private uiTheme?:{root:HTMLElement;accent:string;background:string;muted:string};
  private laserMode:'dot'|'line'='line';private tapeStraight=true;private tapeColor='#e79757';private stickyColor='#fff2a8';private sampleColor=false;private previousTool:Tool='pen';
  private textStyle={fontSize:22,font:'sans-serif',bold:false,italic:false,align:'left' as CanvasTextAlign,lineHeight:1.4,pinned:false};
  private inlineEditor?:{finish:(commit:boolean)=>void;refresh:()=>void};private inlineEditingId?:string;
  private lassoMode:LassoMode='lasso';private activeGuides:AlignmentGuide[]=[];private connectorRoute:ConnectorRoute='straight';
  private pdfSearch?:PdfSearchController;private activeBookmarkId?:string;
  private dragScrollFrame?:number;private crossPageTarget?:Surface;
  private sidebarTab:'pages'|'toc'|'bookmarks'|'annotations'='pages';
  private rulerState:RulerState=createDefaultRuler();
  private rulerOverlay?:VirtualRulerOverlay;
  private reviewSession=new ReviewModeSession();
  private reviewBar?:HTMLElement;
  private floatingPill?:HTMLElement;
  private activeCropCleanup?:()=>void;
  private audioBar?:AudioReplayBar;
  private audioRecording?:AudioRecordingSession;
  private audioReplay?:{audioId:string;currentMs:number;playing:boolean};
  protected pendingPageTarget?:{pageId?:string;pageNum?:number};
  constructor(leaf:WorkspaceLeaf,public plugin:InkFlowPlugin){super(leaf);this.pdfs=new PDFs(p=>plugin.asset(p),path=>this.readVaultBinary(path));this.pdfs.setBackgroundCacheBudget(renderQualityConfig(plugin.settings.renderQuality).pdfCacheBytes);this.pen=plugin.settings.pen??'fountain';this.color=plugin.settings.penColor;this.width=plugin.settings.penWidth;this.eraserSize=Number.isFinite(plugin.settings.eraserSize)?Math.max(4,Math.min(80,plugin.settings.eraserSize)):22;this.fingerInk=plugin.settings.fingerInk;this.scope=new Scope(this.app.scope);this.scope.register(null,null,e=>this.key(e)?false:undefined);}
  protected async readVaultBinary(vaultPath:string):Promise<Uint8Array>{
    const file=this.app.vault.getAbstractFileByPath(normalizePath(vaultPath));
    if(file instanceof TFile)return new Uint8Array(await this.app.vault.readBinary(file));
    if(await this.app.vault.adapter.exists(vaultPath))return new Uint8Array(await this.app.vault.adapter.readBinary(vaultPath));
    throw new Error(`找不到关联的 PDF 文件：${vaultPath}`);
  }
  private setPen(pen:Pen,persist=true){
    this.pen=pen;
    if(persist){
      this.plugin.settings.pen=pen;
      if(pen==='fountain'||pen==='ballpoint'||pen==='brush')this.plugin.settings.normalPen=pen;
      void this.plugin.saveSettings();
    }
  }
  private setPenWidth(width:number,persist=true){
    this.width=width;
    if(persist){
      this.plugin.settings.penWidth=width;
      void this.plugin.saveSettings();
    }
  }
  /** Globally uniform pixel eraser radius converted to current page/world units. */
  effectiveEraserRadius(zoom=this.infinite?this.camera.zoom:this.zoom):number{
    const px=Number.isFinite(this.eraserSize)?Math.max(4,Math.min(80,this.eraserSize)):22;
    return Math.max(1.5,px/Math.max(0.15,zoom));
  }
  private setEraserSize(size:number,persist=true){
    const next=Math.max(4,Math.min(80,Math.round(size)));
    this.eraserSize=next;
    if(persist){
      this.plugin.settings.eraserSize=next;
      void this.plugin.saveSettings();
      this.plugin.syncAllViews?.();
    }
  }
  private applyReadingFilter(){
    if(!this.root)return;
    const mode:ReadingFilterMode=this.plugin?.settings?.readingFilter??'off';
    const isDarkTheme=typeof document!=='undefined'&&document.body?.classList?.contains('theme-dark');
    const resolved=mode==='auto'?(isDarkTheme?'dark':'off'):mode;
    this.root.toggleClass('pb-filter-warm',resolved==='warm');
    this.root.toggleClass('pb-filter-dark',resolved==='dark');
  }
  syncSettings(){
    if(this.closed)return;
    this.fingerInk=this.plugin.settings.fingerInk;
    if(Number.isFinite(this.plugin.settings.eraserSize)){
      this.eraserSize=Math.max(4,Math.min(80,Math.round(this.plugin.settings.eraserSize)));
    }
    this.root?.toggleClass('pb-left',this.plugin.settings.leftHanded);
    this.root?.toggleClass('pb-bottom',this.plugin.settings.toolbarBottom);
    this.applyReadingFilter();
    if(this.tool==='eraser'&&this.contextEl?.isConnected)this.drawContext();
    this.drawToolbar?.();
  }
  refreshRenderQuality(){if(!this.valid||this.closed)return;this.pdfs.setBackgroundCacheBudget(renderQualityConfig(this.plugin.settings.renderQuality).pdfCacheBytes);if(this.infinite){this.renderInfiniteFrame(true);return;}const left=this.stage?.scrollLeft??0,top=this.stage?.scrollTop??0;this.drawPages();if(this.stage){this.stage.scrollLeft=left;this.stage.scrollTop=top;}}
  getViewType(){return VIEW_TYPE;}getDisplayText(){return this.file?.basename??'InkFlow';}getIcon(){return 'pb-pen';}
  protected withCanonicalPages<T>(fn:()=>T):T{
    if(this.reviewSession?.active&&typeof this.reviewSession.withoutReviewMutations==='function'){
      return this.reviewSession.withoutReviewMutations(this.book.pages,fn);
    }
    return fn();
  }
  getViewData(){if(!this.valid)return this.raw;if(!this.dirty&&!this.gesture&&this.raw)return this.raw;return this.withCanonicalPages(()=>JSON.stringify(this.book));}
  protected dataFingerprint(data:string):string{
    const n=data.length;let h1=0x811c9dc5,h2=0x9e3779b9;
    for(let i=0;i<n;i++){
      const c=data.charCodeAt(i);
      h1=Math.imul(h1^c,0x01000193);
      h2=Math.imul(h2^(c+i),0x85ebca6b);
    }
    return `${n}:${(h1>>>0).toString(16)}:${(h2>>>0).toString(16)}`;
  }
  setViewData(data:string,clear:boolean){
    if(this.isPdfSidecarMode)return;
    // Vault echoes our own saves; rebuilding here would discard an active text editor.
    let incomingSig:string|undefined;
    const hasInFlightSig=Boolean(this.inFlightWriteSigs?.size);
    if(this.lastWrittenSig!==undefined||hasInFlightSig)incomingSig=this.dataFingerprint(data);
    const sameAsLast=data===this.lastWritten||data===this.inFlightWrite||(incomingSig!==undefined&&(incomingSig===this.lastWrittenSig||Boolean(this.inFlightWriteSigs?.has(incomingSig))));
    if(!clear&&this.valid&&(sameAsLast||(data===this.raw&&!this.dirty&&!this.gesture)))return;
    if(!clear&&this.valid&&(this.dirty||this.gesture)){
      if(data===this.raw)return;
      this.raw=data;
      this.dirty=true;
      const file=this.file;
      if(file&&this.plugin?.unique&&this.app?.vault?.create){
        const dir=file.parent?.path&&file.parent.path!=='/'?file.parent.path:'';
        const stamp=new Date().toISOString().replace(/[:.]/g,'-');
        const candidate=`${dir?dir+'/':''}${file.basename}.sync-conflict-${stamp}.${NOTEBOOK_EXT}`;
        void this.run(async()=>{
          const path=await this.plugin.unique(candidate);
          await this.app.vault.create(path,data);
          new Notice('检测到云端同步变更，已保留本地未保存笔迹并将远端版本另存为冲突备份');
        });
      }else{
        new Notice('检测到云端同步变更，已保留本地未保存笔迹并将远端版本另存为冲突备份');
      }
      return;
    }
    if(clear)this.clear();this.raw=data;
    try{this.book=parseBook(data);this.valid=true;this.index=Math.min(this.index,this.book.pages.length-1);
      if(this.infinite){const vp=this.book.viewport??{x:0,y:0,zoom:1,showGuides:false};this.camera={x:vp.x,y:vp.y,zoom:clampInfiniteZoom(vp.zoom)};this.zoom=this.camera.zoom;this.showGuides=Boolean(vp.showGuides);}
      this.selection.clear();this.renderer.clear();void this.pdfs.clear();this.render();
      if(this.pendingPageTarget){const target=this.pendingPageTarget;this.pendingPageTarget=undefined;this.goToPageTarget(target);}}
    catch(error){this.valid=false;this.contentEl.empty();this.contentEl.createDiv({cls:'pb-error',text:String(error)});}
  }
  private stopPanInertia(){if(this.panInertiaFrame!==undefined){cancelAnimationFrame(this.panInertiaFrame);this.panInertiaFrame=undefined;}this.panVelocity={vx:0,vy:0,lastTime:0};}
  clear(){this.inlineEditor?.finish(true);this.cancelPenHold();this.finishGesture(false);this.stopPanInertia();this.pdfSelectionBar?.hide();this.activeCropCleanup?.();this.activeCropCleanup=undefined;this.rulerOverlay?.destroy();this.rulerOverlay=undefined;if(this.rulerState)this.rulerState.visible=false;if(this.reviewSession?.active&&this.valid)this.reviewSession.exit(this.book.pages);this.reviewSession?.clearTimers();this.reviewBar?.remove();this.reviewBar=undefined;this.floatingPill?.remove();this.floatingPill=undefined;this.audioRecording?.cancel();this.audioRecording=undefined;this.audioBar?.destroy();this.audioBar=undefined;this.audioReplay=undefined;this.zoomBox?.unmount();this.zoomBox=undefined;this.zoomBoxRect=undefined;this.zoomBoxStroke=undefined;this.batchPageMode=false;this.selectedPageIds?.clear();this.touches.clear();this.touchTap=undefined;this.pinch=undefined;this.infinitePinch=undefined;this.touchPinching=false;this.releaseSurfaces();this.thumbsController?.abort();this.snapshots.clear();this.undoStack=[];this.redoStack=[];this.selection.clear();this.index=0;this.valid=false;this.renderer.clear();void this.pdfs.clear();if(this.saveTimer)window.clearTimeout(this.saveTimer);this.saveTimer=undefined;this.dirty=false;this.dirtyVersion=0;this.lastWritten=undefined;this.lastWrittenSig=undefined;this.inFlightWrite=undefined;this.inFlightWriteSigs?.clear();
    this.pdfSearch?.destroy();this.pdfSearch=undefined;this.activeGuides=[];this.activeBookmarkId=undefined;
    this.camera={x:0,y:0,zoom:1};this.showGuides=false;this.minimapVisible=false;this.minimapCache=undefined;this.minimapBoundsCache=undefined;if(this.pdfSelTimer!==undefined){window.clearTimeout(this.pdfSelTimer);this.pdfSelTimer=undefined;}this.spacePanning=false;this.middlePan=undefined;this.infinitePinch=undefined;this.sidebarInitBook=undefined;if(this.cameraSaveTimer!==undefined){window.clearTimeout(this.cameraSaveTimer);this.cameraSaveTimer=undefined;}if(this.infiniteFrame!==undefined){cancelAnimationFrame(this.infiniteFrame);this.infiniteFrame=undefined;}}
  async onOpen(){this.closed=false;this.contentEl.addClass('pb-view-content');
    this.wasActive=this.app.workspace.getActiveViewOfType(InkFlowView)===this;
    if(this.app.vault.on)this.registerEvent(this.app.vault.on('rename',(changed,oldPath)=>{if(this.isPdfSidecarMode&&changed===this.file)return;let touched=false;for(const resource of Object.values(this.book.resources)){if(resource.type==='pdf'&&resource.vaultPath&&normalizePath(resource.vaultPath)===normalizePath(oldPath)){resource.vaultPath=normalizePath(changed.path);resource.name=changed.name;touched=true;}}if(touched&&this.valid){this.dirty=true;this.dirtyVersion=(this.dirtyVersion??0)+1;void this.run(()=>this.flush());}}));
    this.registerEvent(this.app.workspace.on('active-leaf-change',leaf=>{const active=leaf?.view===this;if(this.wasActive&&!active)void this.run(()=>this.savePendingEdits());this.wasActive=active;}));
    // Obsidian waits for quit Tasks; an async beforeunload callback alone cannot
    // keep the window alive until the vault write has completed.
    this.registerEvent(this.app.workspace.on('quit',tasks=>tasks.add(()=>this.savePendingEdits())));
    const doc=this.contentEl.ownerDocument,win=doc.defaultView;
    if(win){
      this.registerDomEvent(win,'blur',()=>{this.spacePanning=false;this.middlePan=undefined;this.stage?.removeClass('pb-space-pan');this.pdfSelectionBar?.hide();void this.run(()=>this.savePendingEdits());});
      this.registerDomEvent(win,'resize',()=>this.pdfSelectionBar?.hide());
    }
    this.registerDomEvent(doc,'visibilitychange',()=>{if(doc.hidden)void this.run(()=>this.savePendingEdits());});
    this.registerDomEvent(doc,'pointerup',()=>{if(this.reading&&!this.infinite)this.schedulePdfTextSelection(undefined,20);});
    this.registerDomEvent(doc,'selectionchange',()=>{if(this.reading&&!this.infinite&&!doc.getSelection()?.toString().trim())this.pdfSelectionBar?.hide();});
    this.registerEvent(this.app.workspace.on('css-change',()=>{this.uiTheme=undefined;this.applyReadingFilter();if(this.infinite)this.scheduleInfiniteRender(true);else for(const s of this.surfaces)if(s.visible)this.paintUI(s);}));
    this.registerDomEvent(this.contentEl,'keydown',e=>this.key(e));
    this.registerDomEvent(this.contentEl,'keyup',e=>{if(e.code==='Space'&&this.spacePanning){this.spacePanning=false;this.stage?.removeClass('pb-space-pan');}});
    this.registerDomEvent(this.contentEl,'paste',e=>void this.pasteEvent(e));
    this.registerDomEvent(this.contentEl,'dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();this.root?.addClass('pb-drop');}});
    this.registerDomEvent(this.contentEl,'dragleave',()=>this.root?.removeClass('pb-drop'));
    this.registerDomEvent(this.contentEl,'drop',e=>{this.root?.removeClass('pb-drop');if(e.dataTransfer?.files.length){e.preventDefault();const files=Array.from(e.dataTransfer.files);void this.run(async()=>{for(const f of files)await this.importFile(f);});}});
    this.resizeObserver=new ResizeObserver(()=>{this.pdfSelectionBar?.hide();if(this.infinite)this.scheduleInfiniteRender(true);else if(this.zoom<=0)this.fit();this.updateToolbarEdges();this.zoomBox?.requestPaint();this.rulerOverlay?.render();});this.resizeObserver.observe(this.contentEl);
    this.register(()=>this.resizeObserver?.disconnect());
  }
  async onClose(){rememberAnchor(null);this.stopPanInertia();if(this.pdfSelTimer!==undefined){window.clearTimeout(this.pdfSelTimer);this.pdfSelTimer=undefined;}this.pdfSelectionBar?.hide();this.activeCropCleanup?.();this.activeCropCleanup=undefined;this.rulerOverlay?.destroy();this.rulerOverlay=undefined;if(this.reviewSession?.active&&this.valid)this.reviewSession.exit(this.book.pages);this.reviewSession?.clearTimers();this.reviewBar?.remove();this.reviewBar=undefined;this.floatingPill?.remove();this.floatingPill=undefined;this.audioRecording?.cancel();this.audioRecording=undefined;this.audioBar?.destroy();this.audioBar=undefined;this.audioReplay=undefined;this.zoomBox?.unmount();this.zoomBox=undefined;this.pdfSearch?.destroy();this.pdfSearch=undefined;this.activeGuides=[];this.activeBookmarkId=undefined;this.minimapCache=undefined;this.minimapBoundsCache=undefined;if(this.laserFrame!==undefined)cancelAnimationFrame(this.laserFrame);this.laserFrame=undefined;this.laserTrail=undefined;if(this.infiniteFrame!==undefined){cancelAnimationFrame(this.infiniteFrame);this.infiniteFrame=undefined;}if(this.cameraSaveTimer!==undefined){window.clearTimeout(this.cameraSaveTimer);this.cameraSaveTimer=undefined;}this.spacePanning=false;this.middlePan=undefined;await this.savePendingEdits();this.releaseSurfaces();this.thumbsController?.abort();this.undoStack=[];this.redoStack=[];this.snapshots.clear();this.thumbPainters.clear();this.pageCards.clear();this.sidebarItems.clear();this.pendingThumbs.clear();this.uiTheme=undefined;this.backgroundEraser.stop();this.closed=true;this.renderEpoch++;this.thumbEpoch++;this.pageObservers.forEach(o=>o.disconnect());this.thumbObservers.forEach(o=>o.disconnect());await this.pdfs.clear();this.renderer.clear();}
  async onUnloadFile(file:TFile){await this.savePendingEdits();await super.onUnloadFile(file);}
  async flushPending(){await this.savePendingEdits();}
  protected async savePendingEdits(){
    this.inlineEditor?.finish(true);
    await this.finishGesture(true);
    if(this.infinite&&this.valid)this.syncViewportToBook();
    await this.flush();
  }
  private async run(fn:()=>void|Promise<void>){try{await fn();}catch(error){if(error instanceof Error&&['AbortError','RenderingCancelledException'].includes(error.name))return;console.error('InkFlow',error);new Notice(`InkFlow：${error instanceof Error?error.message:String(error)}`);}}
  private snapshot():Snapshot{return this.withCanonicalPages(()=>this.snapshots.capture(this.book));}
  private trimHistory(){const maxEntries=Platform.isMobile?35:50,maxBytes=Platform.isMobile?24*1024*1024:64*1024*1024;while(this.undoStack.length>1&&(this.undoStack.length+this.redoStack.length>maxEntries||historyWeight([...this.undoStack,...this.redoStack])>maxBytes))this.undoStack.shift();while(this.redoStack.length>1&&(this.undoStack.length+this.redoStack.length>maxEntries||historyWeight([...this.undoStack,...this.redoStack])>maxBytes))this.redoStack.shift();}
  private push(before:Snapshot){this.undoStack.push(before);this.redoStack=[];this.trimHistory();}
  private changed(before?:Snapshot){if(before)this.push(before);this.updateHistory();this.book.modified=new Date().toISOString();this.dirty=true;this.saveFailed=false;this.dirtyVersion=(this.dirtyVersion??0)+1;if(this.saveTimer)window.clearTimeout(this.saveTimer);this.saveTimer=window.setTimeout(()=>void this.flush(),650);this.updateSelectionBar();}
  pruneBookResources(manual=false){
    if(!this.valid)return{removed:0,freedBytes:0};
    const retained=manual?[]:[...this.undoStack,...this.redoStack];
    if(manual){this.undoStack=[];this.redoStack=[];this.snapshots.clear();this.updateHistory();}
    const result=pruneUnusedResources(this.book,retained);
    if(result.removed>0){
      this.dirty=true;this.dirtyVersion=(this.dirtyVersion??0)+1;
      if(manual){
        void this.run(()=>this.flush());
        const kb=Math.max(1,Math.round(result.freedBytes/1024));
        new Notice(`已清理 ${result.removed} 个未引用资源（约释放 ${kb} KB）`);
      }
    }else if(manual){
      new Notice('当前笔记本没有冗余资源');
    }
    return result;
  }
  protected async writeViewData(file:TFile,data:string):Promise<void>{await this.app.vault.modify(file,data);}
  protected async flush(){if(!this.valid||!this.dirty||!this.file){await this.saving;return;}if(this.saveTimer)window.clearTimeout(this.saveTimer);this.saveTimer=undefined;
    if(this.gesture){this.saveTimer=window.setTimeout(()=>void this.flush(),650);return;}
    pruneUnusedResources(this.book,[...(this.undoStack??[]),...(this.redoStack??[])]);
    const file=this.file,writeVersion=this.dirtyVersion,data=this.withCanonicalPages(()=>JSON.stringify(this.book)),sig=this.dataFingerprint(data);
    this.inFlightWrite=data;
    const sigs=(this.inFlightWriteSigs??=new Map());
    sigs.set(sig,(sigs.get(sig)??0)+1);
    this.saving=this.saving.catch(()=>{}).then(async()=>{
      if(!data||data[0]!=='{')throw new Error('笔记本数据校验失败，已放弃本次写入');
      if(this.file===file&&!this.dirty&&this.lastWrittenSig===sig)return;
      await this.writeViewData(file,data);
      if(this.file===file){
        this.lastWrittenSig=sig;
        if(this.isPdfSidecarMode||data.length>2*1024*1024){this.lastWritten=undefined;this.raw='';}
        else{this.lastWritten=data;this.raw=data;}
        if(this.dirtyVersion===writeVersion)this.dirty=false;
        this.saveFailed=false;
      }
    });
    try{await this.saving;}catch(error){if(this.file===file){this.dirty=true;this.saveFailed=true;}new Notice('保存失败，请保持笔记本打开并检查存储空间。');console.error(error);}
    finally{
      if(this.inFlightWrite===data)this.inFlightWrite=undefined;
      const count=(sigs.get(sig)??1)-1;
      if(count<=0)sigs.delete(sig);else sigs.set(sig,count);
    }
    if(!this.closed&&this.file===file&&this.dirty&&this.valid&&!this.saveTimer&&!this.saveFailed){this.saveTimer=window.setTimeout(()=>void this.flush(),650);}
  }
  get page(){return this.book.pages[this.index];}
  private applyHistoryEntry(target:Snapshot,current?:Snapshot){
    const prevPages=this.book.pages;
    const next=clone(target);
    const sameStructure=!this.infinite&&prevPages.length===next.pages.length&&prevPages.every((p,i)=>{
      const q=next.pages[i];
      return p.id===q.id&&p.width===q.width&&p.height===q.height&&p.paper===q.paper&&p.color===q.color&&p.spacing===q.spacing
        &&p.backgroundRotation===q.backgroundRotation&&Boolean(p.locked)===Boolean(q.locked)
        &&JSON.stringify(p.background)===JSON.stringify(q.background)
        &&JSON.stringify(p.backgroundCrop)===JSON.stringify(q.backgroundCrop)
        &&JSON.stringify(p.backgroundMargins)===JSON.stringify(q.backgroundMargins);
    });
    const changedPageIds=new Set<string>();
    if(sameStructure){
      for(let i=0;i<prevPages.length;i++){
        if(current?.pages[i]&&current.pages[i]===target.pages[i])continue;
        if(current?.pages[i]){
          const ci=current.pages[i].items,ti=target.pages[i].items;
          const itemsRefSame=ci.length===ti.length&&ci.every((item,j)=>item===ti[j]);
          if(itemsRefSame&&JSON.stringify(current.pages[i].layers)===JSON.stringify(target.pages[i].layers))continue;
        }
        if(JSON.stringify(prevPages[i].items)!==JSON.stringify(next.pages[i].items)||JSON.stringify(prevPages[i].layers)!==JSON.stringify(next.pages[i].layers)){
          changedPageIds.add(next.pages[i].id);
        }
      }
    }
    Object.assign(this.book,next);
    if(!next.audioNotes?.length)delete this.book.audioNotes;
    if(this.reviewSession?.active&&typeof this.reviewSession.reapplyAfterHistory==='function'){
      this.reviewSession.reapplyAfterHistory(this.book.pages);
      for(const p of this.book.pages)changedPageIds.add(p.id);
    }
    this.index=Math.min(this.index,this.book.pages.length-1);
    this.selection.clear();
    this.changed();
    this.audioBar?.refresh();
    if(this.reviewSession?.active)this.updateReviewBar?.();
    if(this.infinite){
      if(this.book.viewport){
        this.camera={x:this.book.viewport.x,y:this.book.viewport.y,zoom:clampInfiniteZoom(this.book.viewport.zoom)};
        this.zoom=this.camera.zoom;
        this.showGuides=Boolean(this.book.viewport.showGuides);
      }
      this.pdfSearch?.clearCache();
      if(this.surfaces[0])this.surfaces[0].page=this.page;
      this.renderInfiniteFrame(true);
      this.drawSidebar();
      this.drawFooter();
      this.drawToolbar();
      this.updateSelectionBar();
      return;
    }
    if(sameStructure&&this.surfaces.length){
      const byId=new Map(this.book.pages.map(p=>[p.id,p]));
      for(const s of this.surfaces){
        const updated=byId.get(s.page.id);
        if(updated)s.page=updated;
        if(changedPageIds.has(s.page.id)){
          this.pdfSearch?.clearCache(s.page.id);
          if(s.visible)void this.paint(s);
        }
      }
      this.zoomBox?.requestPaint();
      this.drawSidebar();
      this.drawFooter();
      this.drawToolbar();
      this.updateSelectionBar();
      return;
    }
    this.pdfSearch?.clearCache();
    this.render(true);
  }
  async undo(){this.inlineEditor?.finish(true);await this.finishGesture(true);const b=this.undoStack.pop();if(!b)return;const cur=this.snapshot();this.redoStack.push(cur);this.trimHistory();this.applyHistoryEntry(b,cur);}
  async redo(){this.inlineEditor?.finish(true);await this.finishGesture(true);const b=this.redoStack.pop();if(!b)return;const cur=this.snapshot();this.undoStack.push(cur);this.trimHistory();this.applyHistoryEntry(b,cur);}
  navigate(delta:number){if(this.infinite)return;this.goTo(Math.max(0,Math.min(this.book.pages.length-1,this.index+delta)));}
  goToId(id:string){if(this.infinite){if(this.book.bookmarks?.some(b=>b.id===id)){this.goToBookmarkId(id);return;}const target=this.page.items.find(o=>o.id===id);if(target)this.focusItem(target);return;}const i=this.book.pages.findIndex(p=>p.id===id);if(i>=0)this.goTo(i);}
  goToPageTarget(target:{pageId?:string;pageNum?:number}){
    if(!this.valid||!this.book?.pages?.length){this.pendingPageTarget=target;return;}
    if(this.infinite){if(target.pageId)this.goToId(target.pageId);return;}
    if(target.pageId){
      const byId=this.book.pages.findIndex(p=>p.id===target.pageId);
      if(byId>=0){this.goTo(byId);return;}
    }
    if(target.pageNum!==undefined&&Number.isFinite(target.pageNum)){
      const clamped=Math.max(0,Math.min(this.book.pages.length-1,Math.round(target.pageNum)-1));
      this.goTo(clamped);
    }
  }
  goToBookmarkId(id:string){const bm=this.book.bookmarks?.find(b=>b.id===id);if(!bm)return;this.finishGesture(true);this.activeBookmarkId=bm.id;this.setInfiniteCamera({x:bm.x,y:bm.y,zoom:bm.zoom});this.drawSidebar();new Notice(`已跳转到视角书签：${bm.title}`);}
  private goTo(i:number){if(this.infinite)return;this.finishGesture(true);this.pdfSelectionBar?.hide();this.index=i;this.selection.clear();this.zoomBox?.syncPage();if(this.rulerState?.visible)this.mountRulerOverlay();if(this.reviewSession?.active)this.updateReviewBar();if(this.layout==='continuous'){this.surfaces.forEach(s=>s.sheet.toggleClass('is-active',s.page.id===this.page.id));this.surfaces.find(s=>s.page.id===this.page.id)?.sheet.scrollIntoView({block:'start',behavior:'smooth'});this.drawSidebar();this.drawFooter();this.updateSelectionBar();}else this.render();}
  render(preserveScroll=false){if(!this.valid||this.closed)return;
    const isInitialInfinite=this.infinite&&this.sidebarInitBook!==this.book;
    if(isInitialInfinite)this.sidebarInitBook=this.book;
    const scroll=preserveScroll&&this.stage?{left:this.stage.scrollLeft,top:this.stage.scrollTop}:undefined,hidden=isInitialInfinite?true:(this.root?.hasClass('pb-sidebar-hidden')??false),immersive=this.root?.hasClass('pb-immersive')??false,hadZoomBox=Boolean(this.zoomBox?.isOpen()),hadAudioBar=Boolean(this.audioBar?.visible||this.audioRecording);this.pdfSelectionBar?.hide();this.activeCropCleanup?.();this.activeCropCleanup=undefined;this.rulerOverlay?.destroy();this.rulerOverlay=undefined;this.audioBar?.destroy();this.audioBar=undefined;this.releaseSurfaces();this.renderEpoch++;this.contentEl.empty();this.surfaces=[];this.root=this.contentEl.createDiv('pb-root');this.root.toggleClass('pb-sidebar-hidden',hidden);this.root.toggleClass('pb-immersive',immersive);this.root.toggleClass('pb-left',this.plugin.settings.leftHanded);this.root.toggleClass('pb-bottom',this.plugin.settings.toolbarBottom);this.root.tabIndex=0;this.applyReadingFilter();
    this.toolbarWrap=this.root.createDiv('pb-toolbar-row');this.toolbarWrap.setAttribute('role','toolbar');this.toolbarWrap.setAttribute('aria-label','笔记本工具栏');
    this.toolbarLeft=this.toolbarWrap.createDiv('pb-toolbar pb-toolbar-fixed');
    this.toolbarScrollWrap=this.toolbarWrap.createDiv('pb-toolbar-wrap pb-toolbar-center');this.toolbar=this.toolbarScrollWrap.createDiv('pb-toolbar');this.toolbar.setAttribute('role','toolbar');this.toolbar.setAttribute('aria-label','书写工具，左右滑动查看更多');
    this.toolbarRight=this.toolbarWrap.createDiv('pb-toolbar pb-toolbar-fixed');
    this.toolbar.addEventListener('scroll',()=>this.updateToolbarEdges(),{passive:true});
    this.toolbar.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&this.toolbar.scrollWidth>this.toolbar.clientWidth){e.preventDefault();this.toolbar.scrollLeft+=e.deltaY;}},{passive:false});
    this.contextRow=this.root.createDiv('pb-context-row');this.historyEl=this.contextRow.createDiv('pb-history pb-tool-context');
    this.contextWrap=this.contextRow.createDiv('pb-toolbar-wrap pb-context-wrap');this.contextEl=this.contextWrap.createDiv('pb-tool-context');this.contextEl.setAttribute('role','toolbar');this.contextEl.setAttribute('aria-label','当前工具设置');
    this.contextEl.addEventListener('scroll',()=>this.updateToolbarEdges(),{passive:true});this.contextEl.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&this.contextEl.scrollWidth>this.contextEl.clientWidth){e.preventDefault();this.contextEl.scrollLeft+=e.deltaY;}},{passive:false});
    this.drawToolbar();
    const workspace=this.root.createDiv('pb-workspace');this.sidebar=workspace.createDiv('pb-sidebar');this.stage=workspace.createDiv('pb-stage');this.stage.toggleClass('pb-infinite',this.infinite);this.stage.toggleClass('pb-space-pan',this.spacePanning);this.pagesEl=this.stage.createDiv('pb-pages');this.footer=this.root.createDiv('pb-footer');
    this.stage.addEventListener('scroll',()=>{this.pdfSelectionBar?.hide();if(this.infinite)return;this.queuePageTracking();if(this.gesture?.tool==='lasso'&&!this.gesture.mode){const g=this.gesture;this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,undefined,g.points);});}},{passive:true});
    this.drawSidebar();this.drawPages();
    if(!this.infinite&&scroll&&this.stage){this.stage.scrollLeft=scroll.left;this.stage.scrollTop=scroll.top;}
    this.drawFooter();this.updateSelectionBar();
    this.mountFloatingPill();
    this.mountReviewBar();
    this.mountAudioBar(hadAudioBar);
    if(this.rulerState?.visible)this.mountRulerOverlay();
    this.stage.addEventListener('wheel',e=>this.handleStageWheel(e),{passive:false});if(this.pdfSearch?.isOpen())this.pdfSearch.mount(this.stage);if(!this.infinite&&hadZoomBox)this.mountZoomBox();if(!this.infinite&&scroll)requestAnimationFrame(()=>{if(this.stage?.isConnected){this.stage.scrollLeft=scroll.left;this.stage.scrollTop=scroll.top;}});
  }
  private refreshPagesPreserveScroll(){
    if(!this.valid||this.closed)return;
    if(this.infinite){this.renderInfiniteFrame(true);this.drawSidebar();this.drawFooter();return;}
    const scroll=this.stage?{left:this.stage.scrollLeft,top:this.stage.scrollTop}:undefined;
    this.drawPages();
    if(scroll&&this.stage){
      this.stage.scrollLeft=scroll.left;this.stage.scrollTop=scroll.top;
      requestAnimationFrame(()=>{if(this.stage?.isConnected){this.stage.scrollLeft=scroll.left;this.stage.scrollTop=scroll.top;}});
    }
    this.drawSidebar();this.drawFooter();this.updateSelectionBar();
    if(this.rulerState?.visible)this.mountRulerOverlay();
  }
  private visiblePagePlacement(w:number,h:number):[number,number]{
    const p=this.page,s=this.surfaces.find(v=>v.page.id===p.id);
    if(s&&this.stage&&this.layout==='continuous'){
      const sr=this.stage.getBoundingClientRect(),hr=s.sheet.getBoundingClientRect();
      const left=Math.max(sr.left,hr.left),right=Math.min(sr.right,hr.right);
      const top=Math.max(sr.top,hr.top),bottom=Math.min(sr.bottom,hr.bottom);
      if(right>left+10&&bottom>top+10&&hr.width>0&&hr.height>0){
        const cx=((left+right)/2-hr.left)*p.width/hr.width;
        const cy=((top+bottom)/2-hr.top)*p.height/hr.height;
        const x=Math.max(16,Math.min(Math.max(16,p.width-w-16),cx-w/2));
        const y=Math.max(16,Math.min(Math.max(16,p.height-h-16),cy-h/2));
        return[x,y];
      }
    }
    return[Math.max(16,(p.width-w)/2),Math.min(Math.max(16,(p.height-h)/2),Math.max(16,p.height-h-16))];
  }
  private handleStageWheel(e:WheelEvent){
    this.stopPanInertia();
    if(this.infinite){
      e.preventDefault();
      if(e.ctrlKey||e.metaKey){
        const rect=this.stage.getBoundingClientRect();
        const factor=e.deltaMode===1?(e.deltaY>0?.9:1.1):Math.max(.75,Math.min(1.33,Math.exp(-e.deltaY*.002)));
        this.setInfiniteCamera(zoomAtScreenPoint(this.camera,this.camera.zoom*factor,e.clientX-rect.left,e.clientY-rect.top,this.stageSize()));
      }else{
        const horizontal=e.shiftKey&&Math.abs(e.deltaX)<.5;
        const dx=horizontal?e.deltaY:e.deltaX,dy=horizontal?0:e.deltaY;
        this.setInfiniteCamera({...this.camera,x:this.camera.x+dx/this.camera.zoom,y:this.camera.y+dy/this.camera.zoom});
      }
      return;
    }
    if(e.ctrlKey||e.metaKey){e.preventDefault();this.setZoom(this.zoom*(e.deltaY>0?.9:1.1),[e.clientX,e.clientY]);}
  }
  private button(parent:HTMLElement,label:string,title:string,fn:()=>void|Promise<void>,active=false){const action=SHORTCUTS.find(([,name])=>name===title||name===`${title}工具`),hint=action&&shortcutHint(action[0]);const b=parent.createEl('button',{cls:'pb-button',attr:{title:hint?`${title}（${hint}）`:title,'aria-label':title}});if(label)icon(b,actionIcon(title));b.toggleClass('is-active',active);b.setAttribute('aria-pressed',String(active));b.onclick=()=>{if(dismissPopoverFor(b))return;b.focus({preventScroll:true});rememberAnchor(b);void this.run(fn);};return b;}
  private select<T extends string>(parent:HTMLElement,values:Record<T,string>,value:T,fn:(v:T)=>void){const s=parent.createEl('select');for(const [v,text]of Object.entries(values))s.createEl('option',{text:String(text),value:v});s.value=value;s.onchange=()=>fn(s.value as T);return s;}
  private drawToolbar(){
    if(!this.toolbar||!this.toolbarLeft||!this.toolbarRight||!this.historyEl)return;
    const scroll=this.toolbar.scrollLeft;this.toolbar.empty();this.toolbarLeft.empty();this.toolbarRight.empty();this.historyEl.empty();this.penButtons.clear();
    this.button(this.toolbarLeft,'☰','显示或隐藏页面列表',()=>{this.root.toggleClass('pb-sidebar-hidden',!this.root.hasClass('pb-sidebar-hidden'));this.drawSidebar();this.drawToolbar();},!this.root.hasClass('pb-sidebar-hidden')&&!this.root.hasClass('pb-immersive'));
    this.button(this.toolbarLeft,'搜索','搜索页面与内容',()=>{this.root.removeClass('pb-sidebar-hidden');this.root.removeClass('pb-immersive');this.drawSidebar();this.drawToolbar();this.sidebar.querySelector('input')?.focus();});
    this.button(this.toolbarLeft,'⛶','沉浸模式',()=>{this.root.toggleClass('pb-immersive',!this.root.hasClass('pb-immersive'));this.drawSidebar();this.drawToolbar();this.updateFloatingPill();},this.root.hasClass('pb-immersive'));
    for(const [t,name]of [['lasso','套索选择'],['pen','钢笔'],['eraser','橡皮擦'],['text','文本框']] as [Tool,string][]){const b=this.button(this.toolbar,name,name,()=>{if(this.tool===t&&t==='pen')this.penPanel(b);else if(this.tool===t&&t==='eraser')this.eraserPanel(b);else this.setTool(t);},this.tool===t);this.penButtons.set(t,b);if(t==='lasso')this.toolbar.createDiv('pb-separator');}
    const imageButton=this.button(this.toolbar,'图像','插入图片',async()=>{const f=await localFile('image/png,image/jpeg,image/webp,image/gif');if(f)await this.importFile(f);});imageButton.empty();icon(imageButton,'image');
    const elementsButton=this.button(this.toolbar,'素材','贴纸与元素库',()=>this.openElementsPanel(elementsButton));elementsButton.empty();icon(elementsButton,'sticker');
    for(const [t,name]of [['shape','形状'],['sticky','便签'],['formula','公式'],['laser','激光笔']] as [Tool,string][]){const b=this.button(this.toolbar,t==='laser'?'':name,name,()=>{if(this.tool===t&&t==='laser')this.laserPanel(b);else if(this.tool===t&&t==='shape')this.shapePanel(b);else this.setTool(t);},this.tool===t);if(t==='laser')pathIcon(b,LASER_ICON,22);this.penButtons.set(t,b);}
    for(const[t,name]of[['tape','胶带'],['link','链接'],['table','表格'],['hand','平移']]as[Tool,string][]){const b=this.button(this.toolbar,t==='tape'?'':name,name,()=>{if(t==='tape'&&this.tool===t)this.tapePanel(b);else this.setTool(t);},this.tool===t);if(t==='tape')pathIcon(b,UI_ICONS.tape,22);this.penButtons.set(t,b);}
    if(!this.infinite){
      const excerptBtn=this.button(this.toolbar,'摘录','区域摘录',()=>this.setTool('excerpt'),this.tool==='excerpt');
      this.penButtons.set('excerpt',excerptBtn);
      this.button(this.toolbar,'直尺','虚拟直尺',()=>this.toggleRuler(),Boolean(this.rulerState?.visible));
      this.button(this.toolbar,'放大框','局部放大书写框',()=>this.toggleZoomBox(),Boolean(this.zoomBox?.isOpen()));
      this.button(this.toolbar,'复习','主动回忆复习模式',()=>this.toggleReviewMode(),Boolean(this.reviewSession?.active));
    }
    this.button(this.toolbar,'录音','语音录制与笔迹回放',()=>this.toggleAudioBar(),Boolean(this.audioBar?.visible||this.audioRecording));
    this.button(this.toolbar,'护眼','护眼阅读滤镜',()=>this.cycleReadingFilter(),(this.plugin.settings.readingFilter??'off')!=='off');
    this.button(this.toolbar,'阅读','阅读模式',()=>{this.finishGesture(true);this.pdfSelectionBar?.hide();this.reading=!this.reading;this.refreshPagesPreserveScroll();this.drawToolbar();},this.reading);
    this.button(this.historyEl,'↶','撤销（Ctrl/Cmd+Z）',()=>this.undo());this.button(this.historyEl,'↷','重做（Ctrl/Cmd+Shift+Z）',()=>this.redo());this.updateHistory();
    const hasLayerHighlight=Boolean((this.page?.layers?.length??0)>1||this.page?.layers?.some(l=>!l.visible||l.locked));
    const layerBtn=this.button(this.toolbarRight,'图层','图层与遮罩',()=>this.openLayersPanel(layerBtn),hasLayerHighlight);
    if(this.infinite){
      this.button(this.toolbarRight,'参考线','显示或隐藏 A4 分页参考虚线',()=>this.toggleGuides(),this.showGuides);
      this.button(this.toolbarRight,'导入','导入 PDF 或图片到画布',()=>this.importMenu());
    }else{
      this.button(this.toolbarRight,'＋','插入页面',()=>this.addPage());
    }
    this.button(this.toolbarRight,'导出','导出 PDF、PNG、SVG 或 Markdown 索引',()=>this.exportMenu());
    this.button(this.toolbarRight,'⋯','笔记本与页面选项',()=>this.moreMenu());
    this.drawContext();
    this.updateFloatingPill();
    requestAnimationFrame(()=>{if(!this.toolbar.isConnected)return;this.toolbar.scrollLeft=scroll;this.updateToolbarEdges();});
  }
  private cycleReadingFilter(){
    const order:ReadingFilterMode[]=['off','warm','dark','auto'];
    const labels:Record<ReadingFilterMode,string>={off:'关闭',warm:'暖色护眼',dark:'暗色护眼反色',auto:'跟随暗色主题'};
    const cur=this.plugin.settings.readingFilter??'off';
    const next=order[(order.indexOf(cur)+1)%order.length];
    this.plugin.settings.readingFilter=next;
    void this.plugin.saveSettings();
    this.plugin.syncAllViews?.();
    this.applyReadingFilter();
    this.drawToolbar();
    new Notice(`护眼阅读滤镜：${labels[next]}`);
  }
  private mountFloatingPill(){
    this.floatingPill?.remove();
    if(!this.root)return;
    const pill=this.root.createDiv('pb-floating-pill');
    const dragHandle=pill.createSpan({cls:'pb-floating-grip',text:'⋮⋮',attr:{title:'拖动悬浮笔盒'}});
    let drag:{id:number;sx:number;sy:number;ox:number;oy:number}|null=null;
    dragHandle.addEventListener('pointerdown',e=>{
      e.preventDefault();e.stopPropagation();
      const r=pill.getBoundingClientRect(),pr=this.root.getBoundingClientRect();
      drag={id:e.pointerId,sx:e.clientX,sy:e.clientY,ox:r.left-pr.left,oy:r.top-pr.top};
      try{dragHandle.setPointerCapture(e.pointerId);}catch{}
    });
    dragHandle.addEventListener('pointermove',e=>{
      if(!drag||e.pointerId!==drag.id)return;
      e.preventDefault();
      const pr=this.root.getBoundingClientRect();
      const nx=Math.max(8,Math.min(Math.max(8,pr.width-pill.offsetWidth-8),drag.ox+e.clientX-drag.sx));
      const ny=Math.max(8,Math.min(Math.max(8,pr.height-pill.offsetHeight-8),drag.oy+e.clientY-drag.sy));
      pill.style.left=`${nx}px`;pill.style.top=`${ny}px`;pill.style.right='auto';pill.style.bottom='auto';
    });
    const endDrag=(e:PointerEvent)=>{if(drag&&e.pointerId===drag.id){try{dragHandle.releasePointerCapture(e.pointerId);}catch{}drag=null;}};
    dragHandle.addEventListener('pointerup',endDrag);dragHandle.addEventListener('pointercancel',endDrag);
    pill.createDiv('pb-floating-actions');
    this.floatingPill=pill;
    this.updateFloatingPill();
  }
  private updateFloatingPill(){
    if(!this.floatingPill||!this.root)return;
    const body=this.floatingPill.querySelector<HTMLElement>('.pb-floating-actions');
    if(!body)return;
    body.empty();
    const mk=(iconName:Parameters<typeof icon>[1],title:string,fn:()=>void|Promise<void>,active=false)=>{
      const b=body.createEl('button',{cls:'pb-floating-btn',attr:{type:'button',title,'aria-label':title}});
      icon(b,iconName,16);b.toggleClass('is-active',active);
      b.onclick=e=>{e.stopPropagation();void this.run(fn);};
      return b;
    };
    mk('undo','撤销',()=>this.undo());
    mk('redo','重做',()=>this.redo());
    mk('pen','钢笔',()=>this.setTool('pen'),this.tool==='pen');
    mk('eraser','橡皮擦',()=>this.setTool('eraser'),this.tool==='eraser');
    mk('lasso','套索选择',()=>this.setTool('lasso'),this.tool==='lasso');
    const favs=normalizePenFavorites(this.plugin.settings.penFavorites);
    if(favs.length){
      const nextFavBtn=body.createEl('button',{cls:'pb-floating-btn pb-floating-dot',attr:{type:'button',title:'循环切换收藏笔刷'}});
      const dot=nextFavBtn.createSpan({cls:'pb-floating-swatch'});dot.style.background=this.color;
      nextFavBtn.onclick=e=>{
        e.stopPropagation();
        const curIdx=favs.findIndex(f=>f.pen===this.pen&&f.color.toLowerCase()===this.color.toLowerCase()&&Math.abs(f.width-this.width)<0.2);
        const fav=favs[(curIdx+1)%favs.length];
        this.setPen(fav.pen,false);this.color=fav.color;this.plugin.settings.penColor=fav.color;this.setPenWidth(fav.width,false);this.ink.style=fav.style;
        void this.plugin.saveSettings();this.setTool('pen');
      };
    }
    mk('fullscreen','退出沉浸模式',()=>{this.root.removeClass('pb-immersive');this.drawSidebar();this.drawToolbar();});
  }
  private toggleRuler(){
    if(this.infinite){new Notice('虚拟直尺目前支持分页笔记本与 PDF 批注');return;}
    this.rulerState??=createDefaultRuler();
    this.rulerState.visible=!this.rulerState.visible;
    if(this.rulerState.visible){
      this.rulerState.cx=Math.round(this.page.width/2);
      this.rulerState.cy=Math.round(Math.min(this.page.height*0.4,Math.max(120,this.page.height*0.35)));
      this.rulerState.length=Math.max(240,Math.min(680,Math.round(this.page.width*0.7)));
      this.mountRulerOverlay();
    }else{
      this.rulerOverlay?.destroy();this.rulerOverlay=undefined;
    }
    this.drawToolbar();
  }
  private mountRulerOverlay(){
    this.rulerOverlay?.destroy();this.rulerOverlay=undefined;
    if(!this.rulerState?.visible||this.infinite)return;
    const s=this.surfaces.find(v=>v.page.id===this.page.id);
    if(!s)return;
    this.rulerOverlay=new VirtualRulerOverlay(s.sheet,this.rulerState,{
      getZoom:()=>this.zoom,
      onChange:()=>{},
      onClose:()=>{this.rulerState.visible=false;this.rulerOverlay?.destroy();this.rulerOverlay=undefined;this.drawToolbar();},
    });
  }
  private mountReviewBar(){
    this.reviewBar?.remove();this.reviewBar=undefined;
    if(!this.root)return;
    const bar=this.root.createDiv({cls:`pb-review-bar${this.reviewSession?.active?'':' is-hidden'}`});
    this.reviewBar=bar;
    this.updateReviewBar();
  }
  private updateReviewBar(){
    if(!this.reviewBar)return;
    this.reviewBar.toggleClass('is-hidden',!this.reviewSession?.active);
    if(!this.reviewSession?.active||!this.page)return;
    this.reviewBar.empty();
    const prog=this.reviewSession.progress(this.page);
    this.reviewBar.createSpan({cls:'pb-review-title',text:`复习模式 · 胶带 ${prog.revealed}/${prog.total}`});
    const mk=(text:string,fn:()=>void,active=false)=>{
      const b=this.reviewBar!.createEl('button',{cls:'pb-review-btn',text,attr:{type:'button'}});
      b.toggleClass('is-active',active);
      b.onclick=()=>fn();
      return b;
    };
    mk('揭开下一处',()=>{
      const item=this.reviewSession.revealNextTape(this.page,()=>{this.repaint();this.updateReviewBar();});
      if(!item)new Notice('本页胶带已全部揭开');
      this.repaint();this.updateReviewBar();
    });
    mk('重新遮盖本页',()=>{this.reviewSession.coverAllTapes(this.page);this.repaint();this.updateReviewBar();});
    if(prog.answerLayerCount>0){
      mk('偷看/隐藏答案层',()=>{this.reviewSession.toggleAnswerLayers(this.page);this.repaint();this.updateReviewBar();});
    }
    mk(this.reviewSession.autoRehideMs>0?'3秒自动复原：开':'3秒自动复原：关',()=>{
      this.reviewSession.autoRehideMs=this.reviewSession.autoRehideMs>0?0:3000;
      this.updateReviewBar();
    },this.reviewSession.autoRehideMs>0);
    mk('退出复习',()=>this.toggleReviewMode(false));
  }
  private toggleReviewMode(enable?:boolean){
    if(this.infinite){new Notice('复习模式适用于分页笔记本与 PDF');return;}
    const next=enable??!this.reviewSession.active;
    if(next===this.reviewSession.active)return;
    this.finishGesture(true);
    if(next){
      const res=this.reviewSession.enter(this.book.pages);
      new Notice(`已进入主动回忆复习模式（已遮盖 ${res.tapesCovered} 处胶带，隐藏 ${res.layersHidden} 个答案层）`);
    }else{
      this.reviewSession.exit(this.book.pages);
      new Notice('已退出复习模式并还原原遮罩状态');
    }
    for(const s of this.surfaces)if(s.visible)void this.paint(s);
    this.updateReviewBar();
    this.drawToolbar();
  }
  private mountAudioBar(show=false){
    this.audioBar?.destroy();this.audioBar=undefined;
    if(!this.root)return;
    this.audioBar=new AudioReplayBar(this.root,{
      getAudioNotes:()=>this.book.audioNotes??[],
      getResourceUrl:path=>resolveVaultResourceUrl(this.app,path),
      onTimeUpdate:(audioId,currentMs,playing)=>{
        this.audioReplay=audioId?{audioId,currentMs,playing}:undefined;
        for(const s of this.surfaces)if(s.visible)void this.paint(s);
      },
      onToggleRecord:()=>void this.run(()=>this.toggleAudioRecording()),
      onDeleteAudio:audioId=>{
        const before=this.snapshot();
        this.book.audioNotes=(this.book.audioNotes??[]).filter(n=>n.id!==audioId);
        this.changed(before);
        for(const s of this.surfaces)if(s.visible)void this.paint(s);
      },
      onClose:()=>{this.audioReplay=undefined;for(const s of this.surfaces)if(s.visible)void this.paint(s);this.drawToolbar();},
    });
    if(this.audioRecording){
      this.audioBar.setRecording(true,this.audioRecording.elapsedMs);
    }else if(show){
      this.audioBar.show();
    }
  }
  private toggleAudioBar(){
    if(!this.audioBar)this.mountAudioBar(true);
    else if(this.audioBar.visible&&!this.audioRecording)this.audioBar.hide();
    else this.audioBar.show();
    this.drawToolbar();
  }
  private async toggleAudioRecording(){
    if(this.audioRecording){
      const session=this.audioRecording;
      this.audioRecording=undefined;
      this.audioBar?.setRecording(false);
      try{
        const result=await session.stop();
        const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
        const fileName=`${this.safeName()}-${stamp}.${result.ext}`;
        const vaultPath=await this.plugin.writeBinary(fileName,result.bytes,'录音');
        const before=this.snapshot();
        (this.book.audioNotes??=[]).push({
          id:session.audioId,
          title:`录音 ${(this.book.audioNotes?.length??0)+1} (${formatAudioTime(result.durationMs)})`,
          vaultPath,
          mime:result.mime,
          durationMs:result.durationMs,
          created:new Date().toISOString(),
        });
        this.changed(before);
        this.audioBar?.refresh();
        this.drawToolbar();
        new Notice(`录音已保存并关联时间轴：${vaultPath}`);
      }catch(err){
        new Notice(`停止录音失败：${err instanceof Error?err.message:String(err)}`);
      }
      return;
    }
    const session=await startLocalAudioRecording();
    this.audioRecording=session;
    this.audioBar?.setRecording(true,session.elapsedMs);
    this.drawToolbar();
    new Notice('开始本地录音，现在落笔将自动绑定语音时间戳');
  }
  private updateToolbarEdges(){for(const[strip,wrap]of[[this.toolbar,this.toolbarScrollWrap],[this.contextEl,this.contextWrap]]){if(!strip?.isConnected||!wrap)continue;const max=strip.scrollWidth-strip.clientWidth;wrap.toggleClass('pb-overflow-left',strip.scrollLeft>1);wrap.toggleClass('pb-overflow-right',max-strip.scrollLeft>1);}}
  private updateHistory(){const buttons=this.historyEl?.querySelectorAll('button');if(buttons?.length===2){buttons[0].disabled=!this.undoStack.length;buttons[1].disabled=!this.redoStack.length;}}
  private showMenu(menu:Menu){const anchor=toolAnchor()??this.toolbarRight;const r=anchor.getBoundingClientRect();menu.showAtPosition({x:r.left,y:this.plugin.settings.toolbarBottom?r.top:r.bottom});}
  private drawContext(){
    this.root?.toggleClass('pb-lasso',this.tool==='lasso');
    if(!this.contextEl)return;const scroll=this.contextEl.scrollLeft;this.contextEl.empty();this.contextRow.toggleClass('pb-context-row-hidden',this.tool==='laser');this.contextWrap.toggleClass('pb-context-hidden',this.reading||this.tool==='hand'||this.tool==='laser');
    const separator=()=>this.contextEl.createDiv('pb-separator');
    const control=(title:string,path:string,active:boolean,fn:(button:HTMLButtonElement)=>void)=>{const b=this.button(this.contextEl,'',title,()=>fn(b),active);pathIcon(b,path,24);return b;};
    if(this.tool==='pen'||this.tool==='tape'){
      const normalPen=this.plugin.settings.normalPen??'fountain';
      const normalIcon=PEN_ICONS[['fountain','ballpoint','brush'].includes(this.pen)?this.pen:normalPen];
      for(const[p,name]of[['fountain','笔'],['pencil','标准型铅笔'],['highlighter','荧光笔']]as[Pen,string][]){const active=this.tool==='pen'&&(p==='fountain'?['fountain','ballpoint','brush'].includes(this.pen):this.pen===p);control(name,p==='fountain'?normalIcon:PEN_ICONS[p],active,b=>{if(active)this.penPanel(b);else{this.setPen(p==='fountain'?normalPen:p);this.setTool('pen');}});}
      control('胶带',UI_ICONS.tape,this.tool==='tape',b=>{if(this.tool==='tape')this.tapePanel(b);else this.setTool('tape');});control('绘制并对齐 · Auto Shape',SHAPE_ICONS.auto,false,()=>{this.automaticShape=true;this.setTool('shape');});separator();
      renderPenFavoritesDock(this.contextEl,{
        favorites:this.plugin.settings.penFavorites??DEFAULT_PEN_FAVORITES,
        current:{tool:this.tool,pen:this.pen,color:this.color,width:this.width,style:this.ink.style,sensitivity:this.ink.sensitivity,flatness:this.ink.flatness,stability:this.ink.stability},
        onSelect:fav=>{
          this.setPen(fav.pen,false);
          this.plugin.settings.pen=fav.pen;
          if(fav.pen==='fountain'||fav.pen==='ballpoint'||fav.pen==='brush')this.plugin.settings.normalPen=fav.pen;
          this.color=fav.color;this.plugin.settings.penColor=fav.color;
          this.width=fav.width;this.plugin.settings.penWidth=fav.width;
          this.ink.style=fav.style;
          if(fav.sensitivity!==undefined)this.ink.sensitivity=fav.sensitivity;
          if(fav.flatness!==undefined)this.ink.flatness=fav.flatness;
          if(fav.stability!==undefined)this.ink.stability=fav.stability;
          void this.plugin.saveSettings();
          this.setTool('pen');
        },
        onSaveCurrent:()=>{
          const current=normalizePenFavorites(this.plugin.settings.penFavorites);
          if(current.length>=MAX_PEN_FAVORITES)return;
          const names:Record<Pen,string>={fountain:'钢笔',ballpoint:'圆珠笔',brush:'画笔',pencil:'铅笔',highlighter:'荧光笔'};
          const nextFav:PenFavorite={id:uid(),name:`${names[this.pen]} ${Math.round(this.width*10)/10}`,pen:this.pen,color:this.color,width:this.width,style:this.ink.style,sensitivity:this.ink.sensitivity,flatness:this.ink.flatness,stability:this.ink.stability};
          this.plugin.settings.penFavorites=upsertPenFavorite(current,nextFav);
          void this.plugin.saveSettings();
          this.drawContext();
        },
        onUpdate:next=>{this.plugin.settings.penFavorites=normalizePenFavorites(next);void this.plugin.saveSettings();this.drawContext();},
      });separator();
    }else if(this.tool==='shape'){
      control('Auto Shape · 自动识别手绘图形',SHAPE_ICONS.auto,this.automaticShape,()=>{this.automaticShape=true;this.drawContext();});separator();
      control('图形设置',UI_ICONS.tune,false,b=>this.shapePanel(b));
      for(const[s,name]of[['line','直线'],['arrow','箭头'],['rectangle','矩形'],['ellipse','椭圆'],['triangle','三角形'],['diamond','菱形'],['rounded','圆角矩形']]as const)control(name,SHAPE_ICONS[s],!this.automaticShape&&this.shape===s,()=>{this.automaticShape=false;this.shape=s;this.drawContext();});
      if(!this.automaticShape&&(this.shape==='line'||this.shape==='arrow')){separator();for(const[route,label]of[['straight','直线'],['elbow','折线'],['curved','曲线']]as[ConnectorRoute,string][]){const b=this.button(this.contextEl,'',`连接线路径：${label}`,()=>{this.connectorRoute=route;this.drawContext();},(this.connectorRoute??'straight')===route);b.addClass('pb-text-pill');b.setText(label);}}
      separator();
    }else if(this.tool==='eraser'){
      const type=control('橡皮擦类型',ERASER_ICONS[this.plugin.settings.eraser],false,b=>this.eraserTypes(b));dropdownIcon(type);
      for(const radius of[10,22,42]){const b=this.button(this.contextEl,'',`全局橡皮擦半径 ${radius}px`,()=>{this.setEraserSize(radius);this.drawContext();},this.eraserSize===radius);b.addClass('pb-eraser-size');const circle=b.createDiv('pb-eraser-disc');circle.style.width=circle.style.height=`${Math.min(36,radius*.65+8)}px`;}
      sizeControl(this.contextEl,'全局橡皮擦半径（px）',this.eraserSize,4,80,1,'circle',n=>this.setEraserSize(n));separator();control('橡皮擦设置',UI_ICONS.tune,false,b=>this.eraserPanel(b));
    }else if(this.tool==='lasso'){
      control('套索选择',ICONS.lasso,(this.lassoMode??'lasso')==='lasso',()=>{this.lassoMode='lasso';this.drawContext();});
      control('矩形框选',UI_ICONS.marquee,(this.lassoMode??'lasso')==='rect',()=>{this.lassoMode='rect';this.drawContext();});
      control('网格吸附',ICONS.guides,Boolean(this.plugin.settings.gridSnap),()=>{this.plugin.settings.gridSnap=!this.plugin.settings.gridSnap;void this.plugin.saveSettings();this.drawContext();});
      separator();
      control('选择所有未锁定对象（Ctrl/Cmd+A）',SELECT_ALL_ICON,false,()=>this.executeShortcut('select-all'));
      if(!this.selection.size){this.button(this.contextEl,'复制','复制选区',()=>this.copySelection());this.button(this.contextEl,'粘贴','粘贴选区',()=>this.pasteSelection());this.button(this.contextEl,'变换','旋转、缩放与透明度',()=>this.transform());}
    }
    else if(this.tool==='text')this.textContext(control,separator);
    if(this.tool==='pen'||this.tool==='shape'){
      for(const w of[1.5,3,6]){const b=this.button(this.contextEl,'',`笔宽 ${w}`,()=>{this.setPenWidth(w);this.drawContext();},Math.abs(this.width-w)<.1);b.addClass('pb-width-sample');const sample=b.createSpan();sample.style.height=`${w}px`;}
      control('笔宽与笔画类型',UI_ICONS.tune,false,b=>this.widthPanel(b));separator();
    }
    if(this.tool==='sticky'){
      for(const color of['#ffa9b4','#ffd0a0','#fff2a8','#b1ef92','#a6e9e7','#cbe1ff','#e7cef4','#f4c7e4','#e2e0d8','#ffffff']){const b=this.button(this.contextEl,'',`便签颜色 ${color}`,()=>{this.stickyColor=color;this.drawContext();});b.addClass('pb-sticky-swatch');b.style.background=color;b.toggleClass('is-active',this.stickyColor===color);}
    }else if(['pen','shape','text','link','table','tape','formula'].includes(this.tool)){
      const selected=this.tool==='tape'?this.tapeColor:this.color;
      const current=this.button(this.contextEl,'',this.tool==='link'?'链接文字颜色':'笔颜色',()=>this.colorPanel(current));current.addClass('pb-current-color');current.style.background=selected;current.style.color=contrastColor(selected);dropdownIcon(current);
      for(const color of this.plugin.settings.presetColors.slice(0,8)){const b=this.button(this.contextEl,'',`墨水颜色 ${color}`,()=>{this.chooseColor(color);this.drawContext();});b.addClass('pb-color-swatch');b.style.background=color;b.toggleClass('pb-color-selected',color.toLowerCase()===selected.toLowerCase());}
      const add=this.button(this.contextEl,'','添加常用墨水颜色',()=>this.colorPanel(add));icon(add,'plus');add.addClass('pb-add-color');
    }
    this.selectionBar=this.contextEl.createDiv('pb-selection-actions');this.drawSelectionActions();
    requestAnimationFrame(()=>{if(!this.contextEl.isConnected)return;this.contextEl.scrollLeft=scroll;this.updateToolbarEdges();});
  }
  private get ink():InkProfile{return this.plugin.settings.inkProfiles[this.pen]??(this.plugin.settings.inkProfiles[this.pen]={...DEFAULT_INK});}
  private chooseColor(color:string){if(this.tool==='tape')this.tapeColor=color;else{this.color=color;this.plugin.settings.penColor=color;}this.plugin.settings.colorHistory=[color,...this.plugin.settings.colorHistory.filter(c=>c!==color)].slice(0,24);void this.plugin.saveSettings();if(this.tool==='text')this.applyTextStyle();}
  private colorPanel(anchor:HTMLElement){inkPalette(anchor,{value:this.tool==='tape'?this.tapeColor:this.color,presets:this.plugin.settings.presetColors,history:this.plugin.settings.colorHistory,choose:c=>{this.chooseColor(c);this.drawContext();},save:()=>void this.plugin.saveSettings(),eyedropper:()=>{this.sampleColor=true;new Notice('点击笔迹可吸取完整样式，点击空白/图片可吸取颜色');}});}
  private tagActiveLayer<T extends Item>(o:T,page=this.page):T{const lid=activeLayerIdFor(page);if(lid)o.layerId=lid;return o;}
  private tagAudioTime<T extends Item>(o:T,startMs?:number):T{
    if(this.audioRecording){
      const endMs=this.audioRecording.elapsedMs();
      o.recordedAt={audioId:this.audioRecording.audioId,startMs:Math.min(startMs??endMs,endMs),endMs};
    }
    return o;
  }
  private inkStroke(points:Point[],page=this.page){return this.tagActiveLayer({...stroke(points,this.color,this.width,this.pen),ink:clone(this.ink),strokeStyle:this.ink.style},page);}
  private inkStrokePreview(points:Point[],page=this.page){return this.tagActiveLayer({...stroke(points,this.color,this.width,this.pen),ink:this.ink,strokeStyle:this.ink.style},page);}
  private penPanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{panel.addClass('pb-tool-panel');const draw=()=>{
    panel.empty();panelHeader(panel,this.pen==='pencil'?'标准型铅笔':this.pen==='highlighter'?'荧光笔':this.pen==='brush'?'画笔':this.pen==='ballpoint'?'圆珠笔':'钢笔',()=>{close();this.drawContext();});
    const canvas=panel.createEl('canvas',{cls:'pb-pen-preview'});canvas.width=560;canvas.height=180;const sample=()=>{const ctx=canvas.getContext('2d')!;ctx.clearRect(0,0,560,180);const points:Point[]=Array.from({length:80},(_,i)=>[35+i*6,90+Math.sin(i/13)*36,.18+.75*Math.sin(i/79*Math.PI)]);const o=this.inkStroke(points);o.width=Math.max(5,this.width*2);o.color=getComputedStyle(panel).getPropertyValue('--text-normal').trim();this.renderer.draw(ctx,o);};sample();
    if(!['pencil','highlighter'].includes(this.pen))cards(panel,(['fountain','ballpoint','brush']as Pen[]).map(p=>({value:p,label:p==='fountain'?'钢笔':p==='ballpoint'?'圆珠笔':'画笔',path:PEN_ICONS[p]})),this.pen,p=>{this.setPen(p);draw();});
    const group=section(panel);const update=(key:keyof InkProfile,n:number)=>{Object.assign(this.ink,{[key]:n});void this.plugin.saveSettings();sample();};
    if(!['pencil','highlighter'].includes(this.pen)){slider(group,'压力灵敏度',this.ink.sensitivity,0,100,1,n=>update('sensitivity',n));slider(group,'笔尖扁平度',this.ink.flatness,0,100,1,n=>update('flatness',n),n=>n===0?'圆头':`${Math.round(n)}%`);}
    if(this.pen!=='pencil')slider(group,'画笔稳定性',this.ink.stability,0,100,1,n=>update('stability',n));
    const settings=section(panel,'设置');const options=()=>{panel.empty();panelHeader(panel,'笔设置',close,draw);const g=section(panel);toggle(g,'减少滞后',this.ink.reduceLatency,v=>{this.ink.reduceLatency=v;void this.plugin.saveSettings();});toggle(g,'直线绘制',this.ink.straight,v=>{this.ink.straight=v;void this.plugin.saveSettings();});toggle(g,'Auto Shape（停笔识别）',this.ink.autoShape!==false,v=>{this.ink.autoShape=v;void this.plugin.saveSettings();});toggle(g,'涂抹擦除',this.ink.scribbleToErase!==false,v=>{this.ink.scribbleToErase=v;void this.plugin.saveSettings();});toggle(g,'启用 S Pen',this.plugin.settings.penEnabled,v=>{this.plugin.settings.penEnabled=v;void this.plugin.saveSettings();});};
    if(['pencil','highlighter'].includes(this.pen)){toggle(settings,'减少滞后',this.ink.reduceLatency,v=>{this.ink.reduceLatency=v;void this.plugin.saveSettings();});toggle(settings,'直线绘制',this.ink.straight,v=>{this.ink.straight=v;void this.plugin.saveSettings();});toggle(settings,'涂抹擦除',this.ink.scribbleToErase!==false,v=>{this.ink.scribbleToErase=v;void this.plugin.saveSettings();});row(settings,'绘制并对齐',options);}
    else{row(settings,'笔设置',options);row(settings,'写作辅助',()=>{panel.empty();panelHeader(panel,'写作辅助',close,draw);const g=section(panel);toggle(g,'Auto Shape（停笔识别）',this.ink.autoShape!==false,v=>{this.ink.autoShape=v;void this.plugin.saveSettings();});toggle(g,'涂抹擦除',this.ink.scribbleToErase!==false,v=>{this.ink.scribbleToErase=v;void this.plugin.saveSettings();});toggle(g,'与其他形状对齐',this.ink.alignShapes,v=>{this.ink.alignShapes=v;void this.plugin.saveSettings();});});row(settings,'数学助手',()=>{panel.empty();panelHeader(panel,'数学助手',close,draw);panel.createEl('p',{text:'本地四则运算。输入表达式即可计算，手写识别暂未加入。'});const input=panel.createEl('input',{attr:{placeholder:'例如 (12 + 8) / 4','aria-label':'数学表达式'}}),output=panel.createEl('output');input.oninput=()=>{try{output.setText(String(calculate(input.value)));}catch{output.setText('');}};});}
  };draw();});}
  private widthPanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{const draw=()=>{panel.empty();panelHeader(panel,'笔宽',()=>{close();this.drawContext();});const preview=panel.createDiv('pb-width-preview');const sample=preview.createDiv();sample.style.height=`${this.width}px`;sample.style.background=this.color;slider(section(panel),'笔宽',this.width,.5,30,.1,n=>{this.setPenWidth(n);sample.style.height=`${n}px`;},n=>`${(n/3.78).toFixed(1)} mm`);row(section(panel),'笔画类型',()=>{panel.empty();panelHeader(panel,'笔画类型',close,draw);const g=section(panel);for(const[value,label]of[['solid','纯色'],['dashed','虚线'],['dotted','点线']]as const){const b=row(g,label,()=>{this.ink.style=value;void this.plugin.saveSettings();draw();},this.ink.style===value?'✓':'');const line=b.createDiv('pb-stroke-style');line.dataset.style=value;}},this.ink.style==='solid'?'纯色':this.ink.style==='dashed'?'虚线':'点线');};draw();});}
  private eraserTypes(anchor:HTMLElement){popover(anchor,(panel,close)=>{const draw=()=>{panel.empty();panelHeader(panel,'橡皮擦类型',close);const current=this.plugin.settings.eraser==='stroke'?'stroke':this.plugin.settings.eraserPrecision==='fine'?'fine':'standard';cards(panel,[{value:'fine',label:'精细橡皮擦',path:ERASER_ICONS.pixel},{value:'standard',label:'标准橡皮擦',path:ERASER_ICONS.pixel},{value:'stroke',label:'笔画橡皮擦',path:ERASER_ICONS.stroke}],current,value=>{this.plugin.settings.eraser=value==='stroke'?'stroke':'pixel';this.plugin.settings.eraserPrecision=value==='fine'?'fine':'standard';void this.plugin.saveSettings();this.drawContext();draw();});panel.createEl('p',{cls:'pb-panel-note',text:current==='fine'?'精细橡皮擦：保持当前尺寸，精确擦除接触区域。':current==='standard'?'标准橡皮擦：按 3 像素短段擦除笔迹。':'笔画橡皮擦：触碰后移除整条笔迹。'});};draw();});}
  private eraserPanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{const draw=()=>{panel.empty();panelHeader(panel,'橡皮擦设置',close);const g=section(panel);toggle(g,'仅擦除荧光笔痕迹',this.plugin.settings.eraserOnly==='highlighter',v=>{this.plugin.settings.eraserOnly=v?'highlighter':'all';void this.plugin.saveSettings();draw();});toggle(g,'只擦除胶带',this.plugin.settings.eraserOnly==='tape',v=>{this.plugin.settings.eraserOnly=v?'tape':'all';void this.plugin.saveSettings();draw();});row(g,'清除页面',()=>{close();void this.clearPage();},'',undefined,true);const settings=section(panel,'设置');toggle(settings,'自动取消选择',this.plugin.settings.eraserAutoPrevious,v=>{this.plugin.settings.eraserAutoPrevious=v;void this.plugin.saveSettings();});toggle(settings,'启用 S Pen',this.plugin.settings.penEnabled,v=>{this.plugin.settings.penEnabled=v;void this.plugin.saveSettings();});};draw();});}
  private tapePanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{panelHeader(panel,'胶带',close);const preview=panel.createDiv('pb-tape-preview');preview.createSpan({text:'hide content'});const sample=preview.createDiv();sample.style.background=this.tapeColor;const g=section(panel,'设置');toggle(g,'直条胶布',this.tapeStraight,v=>this.tapeStraight=v);row(g,'移除所有胶带',async()=>{close();if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}if(!await confirmAction(this.app,'移除所有胶带','移除此页的所有未锁定胶带？可通过撤销恢复。','移除'))return;const before=this.snapshot();this.page.items=this.page.items.filter(o=>o.kind!=='tape'||isItemLockedOnPage(o,this.page));this.changed(before);this.repaint();},'',undefined,true);});}
  private shapePanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{panelHeader(panel,'Auto Shape',close);const g=section(panel,'设置');toggle(g,'书写时停笔识别图形',this.ink.autoShape!==false,v=>{this.ink.autoShape=v;void this.plugin.saveSettings();});panel.createEl('p',{cls:'pb-panel-note',text:'图形工具：画完松开立即识别。笔工具：画完按住约半秒才识别，继续移动可恢复手绘。无法确定的笔迹保持原样，转换后可撤销。'});const routeGroup=section(panel,'连接线路径');segments(routeGroup,[['straight','直线'],['elbow','折线'],['curved','曲线']],this.connectorRoute??'straight',route=>{this.connectorRoute=route;this.drawContext();});const advanced=section(panel,'高级选项');toggle(advanced,'与其他形状对齐',this.ink.alignShapes,v=>{this.ink.alignShapes=v;void this.plugin.saveSettings();});toggle(advanced,'填充颜色',this.ink.fill,v=>{this.ink.fill=v;void this.plugin.saveSettings();});});}
  private laserPanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{const draw=()=>{panel.empty();panelHeader(panel,'激光笔',close);cards(panel,[{value:'dot',label:'点',path:UI_ICONS.dot},{value:'line',label:'线',path:SHAPE_ICONS.line}],this.laserMode,value=>{this.laserMode=value as 'dot'|'line';draw();});};draw();});}
  private applyTextStyle(preview=false){this.inlineEditor?.refresh();const selected=this.page.items.filter(o=>this.selection.has(o.id)&&['text','sticky','link'].includes(o.kind)&&!isItemLockedOnPage(o,this.page));if(!selected.length||this.page.locked)return false;const before=preview?undefined:this.snapshot(),{pinned,...style}=this.textStyle;selected.forEach(o=>Object.assign(o,style,o.kind==='sticky'?{}:{color:this.color}));if(!preview)this.changed(before);this.repaint();return true;}
  private textContext(control:(title:string,path:string,active:boolean,fn:(b:HTMLButtonElement)=>void)=>HTMLButtonElement,separator:()=>void){
    const size=this.button(this.contextEl,'',`字号 ${this.textStyle.fontSize}`,()=>popover(size,(panel,close)=>{let before:Snapshot|undefined;const commit=()=>{if(before){const b=before;before=undefined;this.changed(b);}};panelHeader(panel,'字号',()=>{commit();close();});slider(panel,'字号',this.textStyle.fontSize,8,120,1,n=>{if(!before&&this.selection.size)before=this.snapshot();this.textStyle.fontSize=n;const touched=this.applyTextStyle(true);if(!touched)before=undefined;size.setText(String(n));},n=>String(n),commit);}));size.setText(String(this.textStyle.fontSize));
    fontSelect(this.contextEl,this.textStyle.font,font=>{this.textStyle.font=font;this.applyTextStyle();});
    control('粗体',UI_ICONS.bold,this.textStyle.bold,()=>{this.textStyle.bold=!this.textStyle.bold;this.applyTextStyle();this.drawContext();});control('斜体',UI_ICONS.italic,this.textStyle.italic,()=>{this.textStyle.italic=!this.textStyle.italic;this.applyTextStyle();this.drawContext();});
    control('文字对齐',this.textStyle.align==='center'?UI_ICONS.alignCenter:this.textStyle.align==='right'?UI_ICONS.alignRight:UI_ICONS.alignLeft,false,b=>popover(b,(panel,close)=>{panelHeader(panel,'对齐',close);cards(panel,[{value:'left',label:'左对齐',path:UI_ICONS.alignLeft},{value:'center',label:'居中',path:UI_ICONS.alignCenter},{value:'right',label:'右对齐',path:UI_ICONS.alignRight}],this.textStyle.align,align=>{this.textStyle.align=align as CanvasTextAlign;this.applyTextStyle();this.drawContext();});}));
    control('行距',UI_ICONS.lineHeight,false,b=>popover(b,(panel,close)=>{let before:Snapshot|undefined;const commit=()=>{if(before){const snap=before;before=undefined;this.changed(snap);}};panelHeader(panel,'行距',()=>{commit();close();});slider(panel,'行距',this.textStyle.lineHeight,1,3,.1,n=>{if(!before&&this.selection.size)before=this.snapshot();this.textStyle.lineHeight=n;const touched=this.applyTextStyle(true);if(!touched)before=undefined;},n=>n.toFixed(1),commit);}));control('固定文本工具',UI_ICONS.pin,this.textStyle.pinned,()=>{this.textStyle.pinned=!this.textStyle.pinned;this.drawContext();});separator();
  }
  private contrast(hex:string){return contrastColor(hex);}
  private setTool(tool:Tool){this.finishGesture(true);this.pdfSelectionBar.hide();if(tool==='eraser'&&this.tool!=='eraser')this.previousTool=this.tool;if(tool!=='lasso'&&tool!=='text')this.selection.clear();this.tool=tool;this.reading=false;for(const[t,b]of this.penButtons){b.toggleClass('is-active',t===tool);b.setAttribute('aria-pressed',String(t===tool));}for(const s of this.surfaces)s.sheet.toggleClass('is-reading',tool==='hand');this.drawContext();this.drawFooter();this.updateSelectionBar();this.updateFloatingPill();this.repaint();}
  private toggleBatchPageMode(enable?:boolean){
    const next=enable??!this.batchPageMode;
    this.batchPageMode=next;
    if(next)this.sidebarTab='pages';
    if(!next)this.selectedPageIds.clear();
    else if(!this.selectedPageIds.size&&this.page)this.selectedPageIds.add(this.page.id);
    this.sidebarStructure='';
    this.drawSidebar();
  }
  private selectedPagesList():Page[]{
    return this.book.pages.filter(p=>this.selectedPageIds.has(p.id));
  }
  private async batchRotatePages(){
    const targets=this.selectedPagesList().filter(p=>!p.locked);
    if(!targets.length){new Notice('所选页面均已锁定或未选择页面');return;}
    const before=this.snapshot();
    for(const p of targets){
      const oldHeight=p.height;
      rotateCrop(p);
      for(const o of p.items){const x=o.x+o.w/2,y=o.y+o.h/2;o.x=oldHeight-y-o.w/2;o.y=x-o.h/2;o.rotation=(o.rotation+90)%360;}
      [p.width,p.height]=[p.height,p.width];
      p.backgroundRotation=((p.backgroundRotation??0)+90)%360;
      updateBoundConnectors(p.items,new Set(p.items.map(o=>o.id)),p);
      this.pdfSearch?.clearCache(p.id);
    }
    this.changed(before);this.refreshPagesPreserveScroll();
    new Notice(`已批量旋转 ${targets.length} 页`);
  }
  private batchApplyTemplate(anchor:HTMLElement){
    const targets=this.selectedPagesList().filter(p=>!p.locked&&!p.background);
    if(!targets.length){new Notice('所选页面中没有可更换模板的普通纸张页');return;}
    templatePicker(anchor,targets[0],draft=>{
      const before=this.snapshot();
      for(const p of targets){p.paper=draft.paper;p.color=draft.color;p.width=draft.width;p.height=draft.height;}
      this.changed(before);this.refreshPagesPreserveScroll();
      new Notice(`已将模板应用到 ${targets.length} 页`);
    });
  }
  private async batchExportPages(){
    const targets=this.selectedPagesList();
    if(!targets.length){new Notice('请先勾选至少一页');return;}
    await this.exportPdf('all',targets);
  }
  private async batchTransferPages(move:boolean){
    const targets=this.selectedPagesList();
    if(!targets.length){new Notice('请先勾选至少一页');return;}
    const book=this.book,sourcePath=this.file?.path??'',destination=await pickFile(this.app,f=>isNotebookExtension(f.extension)&&f.path!==sourcePath,'选择目标笔记本');
    if(!destination||this.book!==book)return;
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)){const view=leaf.view;if(view instanceof InkFlowView&&view.file?.path===destination.path)await view.flushPending();}
    if(this.closed||this.book!==book)return;
    const targetIds=new Set(targets.map(p=>p.id));
    const copiedIds=new Map<string,string>();
    await this.app.vault.process(destination,data=>{
      const destBook=parseBook(data);
      if(isInfiniteBook(destBook))throw new Error('无法将分页移入无界笔记，请选择分页笔记本');
      const copied=copyPages(targets,book,destBook,id=>this.pageUrl(sourcePath,id));
      targets.forEach((orig,idx)=>copiedIds.set(orig.id,copied[idx].id));
      destBook.pages.push(...copied);
      destBook.modified=new Date().toISOString();
      return JSON.stringify(destBook);
    });
    if(move&&this.book===book){
      const before=this.snapshot();
      book.pages=book.pages.filter(p=>!targetIds.has(p.id));
      for(const p of book.pages)for(const link of p.pdfLinks??[])if(link.page&&copiedIds.has(link.page)){link.url=this.pageUrl(destination.path,copiedIds.get(link.page)!);delete link.page;}
      if(!book.pages.length)book.pages.push(newPage(this.plugin.settings.paper));
      this.index=Math.min(this.index,book.pages.length-1);
      this.selectedPageIds.clear();this.batchPageMode=false;
      this.changed(before);this.refreshPagesPreserveScroll();
    }
    new Notice(move?`已移动 ${targets.length} 页到目标笔记本`:`已复制 ${targets.length} 页到目标笔记本`);
  }
  private async batchDeletePages(){
    const selected=this.selectedPagesList();
    if(!selected.length){new Notice('请先勾选至少一页');return;}
    const targets=selected.filter(p=>!p.locked);
    if(!targets.length){new Notice('选中的页面均已锁定，无法删除');return;}
    if(!await confirmAction(this.app,'批量删除页面（可撤销）',`确认删除已选中的 ${targets.length} 页及其笔迹？${targets.length<selected.length?'（已自动跳过锁定页面）':''}`,'删除'))return;
    const before=this.snapshot(),ids=new Set(targets.map(p=>p.id));
    this.book.pages=this.book.pages.filter(p=>!ids.has(p.id));
    if(!this.book.pages.length)this.book.pages.push(newPage(this.plugin.settings.paper));
    this.index=Math.min(this.index,this.book.pages.length-1);
    this.selection.clear();this.selectedPageIds.clear();this.batchPageMode=false;
    this.changed(before);this.refreshPagesPreserveScroll();
  }
  private drawSidebar(){
    if(this.infinite){this.drawInfiniteSidebar();return;}
    if(!this.sidebar)return;
    this.sidebar.removeClass('pb-infinite-sidebar');
    for(const id of [...this.selectedPageIds])if(!this.book.pages.some(p=>p.id===id))this.selectedPageIds.delete(id);
    const structure=JSON.stringify([this.sidebarTab,this.sidebarQuery,this.batchPageMode,this.book.pages.map(p=>[p.id,p.title,p.locked,p.bookmark,p.outline,p.pdfBookmarks?.length??0,p.width,p.height,p.tags,p.paper,p.color,p.spacing,p.background,p.backgroundRotation,p.backgroundCrop,p.backgroundMargins,p.layers?.map(l=>[l.id,l.visible,l.opacity]),this.sidebarTab==='annotations'?p.items.length+(p.ocr?.length??0):0])]);
    if(this.sidebarTab==='pages'&&!this.sidebarQuery&&!this.batchPageMode&&this.sidebar===this.sidebarElement&&structure===this.sidebarStructure){for(const[id,card]of this.pageCards)card.toggleClass('is-active',id===this.page.id);this.pendingThumbs.add(this.page.id);for(const p of this.book.pages){const old=this.sidebarItems.get(p.id);if(!old||old.items!==p.items||old.length!==p.items.length){this.pendingThumbs.add(p.id);this.sidebarItems.set(p.id,{items:p.items,length:p.items.length});}}if(this.thumbFrame===undefined)this.thumbFrame=requestAnimationFrame(()=>{this.thumbFrame=undefined;for(const id of this.pendingThumbs)this.thumbPainters.get(id)?.();this.pendingThumbs.clear();});return;}
    this.sidebarStructure=structure;this.sidebarElement=this.sidebar;this.thumbPainters.clear();this.pageCards.clear();this.sidebarItems.clear();this.pendingThumbs.clear();if(this.thumbFrame!==undefined)cancelAnimationFrame(this.thumbFrame);this.thumbFrame=undefined;
    this.thumbsController?.abort();this.thumbsController=new AbortController();const signal=this.thumbsController.signal;
    this.thumbObservers.forEach(o=>o.disconnect());this.thumbObservers=[];
    this.thumbEpoch++;const epoch=this.thumbEpoch;
    let body=this.sidebar.querySelector<HTMLElement>(':scope > .pb-sidebar-body');
    let search=this.sidebar.querySelector<HTMLInputElement>(':scope > .pb-sidebar-top > .pb-search');
    let batchToggle=this.sidebar.querySelector<HTMLButtonElement>(':scope > .pb-sidebar-top > .pb-batch-toggle');
    let tabs=this.sidebar.querySelector<HTMLElement>(':scope > .pb-sidebar-tabs');
    if(!body||!search||!batchToggle||!tabs){
      this.sidebar.empty();
      const searchRow=this.sidebar.createDiv('pb-sidebar-top');
      search=searchRow.createEl('input',{cls:'pb-search',attr:{type:'search',placeholder:'搜索页面与内容',value:this.sidebarQuery}});
      batchToggle=searchRow.createEl('button',{cls:'pb-panel-icon pb-batch-toggle',attr:{title:'批量管理页面','aria-label':'批量管理页面'}});
      icon(batchToggle,'batch',16);
      batchToggle.onclick=()=>this.toggleBatchPageMode();
      let composing=false;
      const applySearch=()=>{this.sidebarQuery=search!.value;this.drawSidebar();};
      search.addEventListener('compositionstart',()=>{composing=true;});
      search.addEventListener('compositionend',()=>{composing=false;applySearch();});
      search.oninput=()=>{this.sidebarQuery=search!.value;if(composing)return;applySearch();};
      tabs=this.sidebar.createDiv('pb-sidebar-tabs');
      for(const[tabId,tabLabel]of[['pages','页面'],['toc','目录'],['bookmarks','书签'],['annotations','批注']]as const){
        const tb=tabs.createEl('button',{cls:'pb-sidebar-tab',text:tabLabel,attr:{type:'button','data-tab':tabId}});
        tb.onclick=()=>{if(this.sidebarTab===tabId)return;this.sidebarTab=tabId;if(tabId!=='pages')this.batchPageMode=false;this.sidebarStructure='';this.drawSidebar();};
      }
      body=this.sidebar.createDiv('pb-sidebar-body');
    }else{
      if(document.activeElement!==search&&search.value!==this.sidebarQuery)search.value=this.sidebarQuery;
      body.empty();
    }
    batchToggle.toggleClass('is-active',this.batchPageMode);
    for(const tb of Array.from(tabs.querySelectorAll<HTMLButtonElement>('.pb-sidebar-tab'))){
      tb.toggleClass('is-active',tb.dataset.tab===this.sidebarTab);
    }
    const query=this.sidebarQuery.trim().toLowerCase();
    if(this.sidebarTab==='toc'){
      const tocList=body.createDiv('pb-sidebar-list');
      const entries:{title:string;level:number;pageIndex:number}[]=[];
      this.book.pages.forEach((p,i)=>{
        const outline=p.outline?.trim();
        const bookmarks=p.pdfBookmarks??[];
        if(outline&&!bookmarks.some(b=>b.title.trim()===outline))entries.push({title:outline,level:0,pageIndex:i});
        for(const b of bookmarks)entries.push({title:b.title,level:Math.min(6,b.level),pageIndex:i});
      });
      const filtered=entries.filter(e=>!query||e.title.toLowerCase().includes(query)||String(e.pageIndex+1)===query);
      if(!filtered.length){
        tocList.createDiv({cls:'pb-sidebar-empty',text:query?'无匹配目录项':'暂无 PDF 目录或自定义大纲（可在「更多 → 将页面添加到大纲」添加）'});
      }else{
        for(const e of filtered){
          const btn=tocList.createEl('button',{cls:'pb-toc-item',attr:{type:'button'}});
          btn.toggleClass('is-active',e.pageIndex===this.index);
          btn.style.paddingLeft=`${10+e.level*12}px`;
          btn.createSpan({cls:'pb-toc-title',text:e.title});
          btn.createSpan({cls:'pb-toc-page',text:`P.${e.pageIndex+1}`});
          btn.onclick=()=>this.goTo(e.pageIndex);
        }
      }
      return;
    }
    if(this.sidebarTab==='bookmarks'){
      const bmList=body.createDiv('pb-sidebar-list');
      const starred=this.book.pages.map((p,i)=>({p,i})).filter(({p,i})=>p.bookmark&&(!query||(p.title||`第 ${i+1} 页`).toLowerCase().includes(query)||String(i+1)===query));
      if(!starred.length){
        bmList.createDiv({cls:'pb-sidebar-empty',text:query?'无匹配收藏页':'暂无书签页（在页面菜单点击「添加书签」收藏）'});
      }else{
        for(const {p,i} of starred){
          const btn=bmList.createEl('button',{cls:'pb-toc-item',attr:{type:'button'}});
          btn.toggleClass('is-active',i===this.index);
          btn.createSpan({cls:'pb-toc-title',text:`★ ${p.title||`第 ${i+1} 页`}`});
          btn.createSpan({cls:'pb-toc-page',text:`P.${i+1}`});
          btn.onclick=()=>this.goTo(i);
        }
      }
      return;
    }
    if(this.sidebarTab==='annotations'){
      const annList=body.createDiv('pb-sidebar-list');
      const syncQuick=annList.createEl('button',{cls:'pb-sidebar-sync-btn',text:'同步批注到 Markdown 笔记…',attr:{type:'button'}});
      syncQuick.onclick=()=>void this.run(()=>this.syncAnnotationsToMarkdown());
      const all=collectBookAnnotations(this.book,{filePath:this.file?.path??'',vaultName:this.app.vault.getName(),showResolved:Boolean(this.plugin.settings.showResolved)});
      const filtered=all.filter(a=>!query||a.text.toLowerCase().includes(query)||(a.comment??'').toLowerCase().includes(query)||String(a.pageIndex+1)===query);
      if(!filtered.length){
        annList.createDiv({cls:'pb-sidebar-empty',text:query?'无匹配批注':'暂无高亮、便签、公式或页面摘要'});
      }else{
        for(const a of filtered){
          const card=annList.createEl('button',{cls:'pb-ann-card',attr:{type:'button'}});
          const head=card.createDiv('pb-ann-head');
          const dot=head.createSpan('pb-ann-dot');dot.style.background=a.color;
          head.createSpan({cls:'pb-ann-page',text:`P.${a.pageIndex+1}`});
          card.createDiv({cls:'pb-ann-text',text:a.text.slice(0,90)});
          if(a.comment)card.createDiv({cls:'pb-ann-comment',text:a.comment.slice(0,70)});
          card.onclick=()=>this.goTo(a.pageIndex);
        }
      }
      return;
    }
    if(this.batchPageMode){
      const batchBar=body.createDiv('pb-batch-bar');
      const head=batchBar.createDiv('pb-batch-head');
      head.createSpan({text:`已选 ${this.selectedPageIds.size} 页`});
      const selAll=head.createEl('button',{cls:'pb-batch-mini',text:this.selectedPageIds.size===this.book.pages.length?'取消全选':'全选'});
      selAll.onclick=()=>{if(this.selectedPageIds.size===this.book.pages.length)this.selectedPageIds.clear();else this.book.pages.forEach(p=>this.selectedPageIds.add(p.id));this.sidebarStructure='';this.drawSidebar();};
      const doneBtn=head.createEl('button',{cls:'pb-batch-mini',text:'退出'});
      doneBtn.onclick=()=>this.toggleBatchPageMode(false);
      const actions=batchBar.createDiv('pb-batch-actions');
      const actBtn=(label:string,fn:(b:HTMLButtonElement)=>void|Promise<void>,danger=false)=>{
        const b=actions.createEl('button',{cls:'pb-batch-action',text:label});
        if(danger)b.addClass('is-danger');
        b.disabled=!this.selectedPageIds.size;
        b.onclick=()=>void this.run(()=>fn(b));
      };
      actBtn('旋转',()=>this.batchRotatePages());
      actBtn('模板',b=>this.batchApplyTemplate(b));
      actBtn('导出',()=>this.batchExportPages());
      actBtn('复制他本',()=>this.batchTransferPages(false));
      actBtn('移至他本',()=>this.batchTransferPages(true));
      actBtn('删除',()=>this.batchDeletePages(),true);
    }
    const cards=body.createDiv();
    const thumbnails=new Map<Element,()=>void>(),thumbnailObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){thumbnailObserver.unobserve(entry.target);thumbnails.get(entry.target)?.();thumbnails.delete(entry.target);}},{root:this.sidebar});this.thumbObservers.push(thumbnailObserver);
    this.book.pages.forEach((p,i)=>{
      if(query){const haystack=[p.title,p.outline??'',...p.tags,p.pdfText,p.ocr,...p.items.flatMap(o=>[o.text??'',o.pdfMarkup?.contents??''])].join(' ').toLowerCase();if(!haystack.includes(query)&&String(i+1)!==query)return;}
      const card=cards.createDiv('pb-page-card');card.toggleClass('is-active',i===this.index);card.toggleClass('is-batch-selected',this.batchPageMode&&this.selectedPageIds.has(p.id));card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-label',p.title||`第 ${i+1} 页`);
      this.pageCards.set(p.id,card);
      this.sidebarItems.set(p.id,{items:p.items,length:p.items.length});
      if(this.batchPageMode){
        const check=card.createSpan({cls:'pb-page-check',text:this.selectedPageIds.has(p.id)?'✓':''});
        check.toggleClass('is-checked',this.selectedPageIds.has(p.id));
      }
      const thumbScale=Math.min(96/p.width,512/p.height),thumbW=Math.max(1,Math.round(p.width*thumbScale)),thumbH=Math.max(1,Math.round(p.height*thumbScale)),thumb=card.createEl('canvas');
      thumb.width=1;thumb.height=1;thumb.style.height=`${Math.round(thumbH/thumbW*88)}px`;
      card.createEl('span',{text:`${i+1}. ${p.title||'未命名页面'}`});if(p.bookmark)icon(card.createSpan({cls:'pb-page-star'}),'bookmark',18);if(p.locked){card.setAttribute('aria-label',`${p.title||`第 ${i+1} 页`} · 已锁定`);const badge=card.createSpan({cls:'pb-page-lock',attr:{title:'页面已锁定','aria-label':'页面已锁定'}});icon(badge,'lock',16);}
      card.onclick=e=>{
        if(this.batchPageMode||e.ctrlKey||e.metaKey){
          if(!this.batchPageMode)this.batchPageMode=true;
          if(this.selectedPageIds.has(p.id))this.selectedPageIds.delete(p.id);
          else this.selectedPageIds.add(p.id);
          this.sidebarStructure='';
          this.drawSidebar();
          return;
        }
        this.goTo(i);
      };
      card.oncontextmenu=e=>{e.preventDefault();this.goTo(i);this.pageMenu(e);};card.onkeydown=e=>{if(e.key==='Enter')this.goTo(i);};
      card.draggable=!this.batchPageMode;card.ondragstart=e=>e.dataTransfer?.setData('application/inkflow-page',p.id);card.ondragover=e=>{if(e.dataTransfer?.types.includes('application/inkflow-page'))e.preventDefault();};card.ondrop=e=>{e.preventDefault();const id=e.dataTransfer?.getData('application/inkflow-page'),from=this.book.pages.findIndex(p=>p.id===id);if(from>=0&&from!==i){const before=this.snapshot();const [moved]=this.book.pages.splice(from,1);this.book.pages.splice(i,0,moved);this.index=i;this.changed(before);this.refreshPagesPreserveScroll();}};
      const paint=()=>void this.run(async()=>{if(signal.aborted||this.root.hasClass('pb-sidebar-hidden')||this.root.hasClass('pb-immersive'))return;const surface=this.surfaces.find(s=>s.page===p&&s.bg.width>1&&s.visible&&s.backgroundReady);const canvas=document.createElement('canvas');canvas.width=thumbW;canvas.height=thumbH;try{if(surface){canvas.getContext('2d')!.drawImage(surface.bg,0,0,canvas.width,canvas.height);}else await this.pdfs.background(canvas,p,this.book,this.renderer,thumbScale,signal);if(signal.aborted||epoch!==this.thumbEpoch||!card.isConnected)return;const ctx=canvas.getContext('2d')!;ctx.save();ctx.scale(thumbScale,thumbScale);await this.renderer.objects(ctx,p,this.book,Boolean(this.plugin.settings.showResolved));ctx.restore();if(signal.aborted||epoch!==this.thumbEpoch||!card.isConnected)return;if(thumb.width!==thumbW||thumb.height!==thumbH){thumb.width=thumbW;thumb.height=thumbH;}
        const c=thumb.getContext('2d')!;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,thumbW,thumbH);c.drawImage(canvas,0,0,thumbW,thumbH);}finally{canvas.width=canvas.height=1;}});
      this.thumbPainters.set(p.id,paint);if(i===this.index)paint();else{thumbnails.set(card,paint);thumbnailObserver.observe(card);}
    });
    this.button(this.sidebar,'＋ 添加页面','添加页面',()=>this.addPage()).addClass('pb-sidebar-add');
  }
  private drawInfiniteSidebar(){
    if(!this.sidebar)return;
    let body=this.sidebar.querySelector<HTMLElement>('.pb-infinite-sidebar-body');
    if(!body||!this.sidebar.hasClass('pb-infinite-sidebar')){
      this.sidebar.empty();
      this.sidebar.addClass('pb-infinite-sidebar');
      const search=this.sidebar.createEl('input',{cls:'pb-search',attr:{type:'search',placeholder:'搜索书签与画布内容',value:this.sidebarQuery}});
      search.oninput=()=>{this.sidebarQuery=search.value;this.drawInfiniteSidebar();};
      body=this.sidebar.createDiv('pb-infinite-sidebar-body');
    }else{
      const input=this.sidebar.querySelector<HTMLInputElement>('input[type=search]');
      if(input&&input.value!==this.sidebarQuery)input.value=this.sidebarQuery;
    }
    body.empty();
    const query=this.sidebarQuery.trim().toLowerCase();
    const bmHeader=body.createDiv('pb-sidebar-section-header');
    bmHeader.createSpan({text:'视角书签'});
    const addBtn=bmHeader.createEl('button',{cls:'pb-panel-icon',attr:{title:'添加视角书签','aria-label':'添加视角书签'}});
    icon(addBtn,'plus',15);
    addBtn.onclick=()=>void this.run(()=>this.addViewportBookmark());

    const bookmarks=(this.book.bookmarks??[]).filter(b=>!query||b.title.toLowerCase().includes(query));
    if(!bookmarks.length){
      body.createDiv({cls:'pb-sidebar-empty',text:query?'无匹配视角书签':'暂无视角书签，点击 + 记录当前视角'});
    }else{
      for(const bm of bookmarks){
        const card=body.createDiv('pb-bookmark-card');
        const main=card.createEl('button',{cls:'pb-bookmark-main'});
        main.createEl('strong',{text:bm.title});
        main.createEl('small',{text:`(${Math.round(bm.x)}, ${Math.round(bm.y)}) · ${Math.round(bm.zoom*100)}%`});
        main.onclick=()=>this.goToBookmarkId(bm.id);
        const actions=card.createDiv('pb-bookmark-actions');
        const act=(iconName:Parameters<typeof icon>[1],title:string,fn:()=>void|Promise<void>)=>{
          const b=actions.createEl('button',{cls:'pb-panel-icon',attr:{title,'aria-label':title}});
          icon(b,iconName,14);
          b.onclick=e=>{e.stopPropagation();void this.run(fn);};
        };
        act('origin','更新为当前视角',()=>{bm.x=Math.round(this.camera.x*100)/100;bm.y=Math.round(this.camera.y*100)/100;bm.zoom=clampInfiniteZoom(this.camera.zoom);this.changed();this.drawInfiniteSidebar();new Notice(`已更新书签：${bm.title}`);});
        act('edit','重命名书签',async()=>{const v=await form(this.app,'重命名视角书签',[{key:'title',name:'名称',value:bm.title}]);if(!v||!v.title.trim())return;bm.title=v.title.trim();this.changed();this.drawInfiniteSidebar();});
        act('link','复制书签链接',async()=>{if(!this.file)return;const url=`obsidian://inkflow?vault=${encodeURIComponent(this.app.vault.getName())}&file=${encodeURIComponent(this.file.path)}&bookmark=${encodeURIComponent(bm.id)}`;await navigator.clipboard.writeText(`[${this.book.title} · ${bm.title}](${url})`);new Notice('书签链接已复制');});
        act('delete','删除书签',()=>{this.book.bookmarks=(this.book.bookmarks??[]).filter(x=>x.id!==bm.id);this.changed();this.drawInfiniteSidebar();});
      }
    }

    const contentHeader=body.createDiv('pb-sidebar-section-header');
    contentHeader.createSpan({text:'画布内容'});
    const searchable=this.page.items.filter(o=>['text','sticky','link','table','formula'].includes(o.kind));
    const matches=searchable.map(o=>{
      const rawText=o.kind==='table'?(o.cells??[]).flat().join(' '):o.kind==='link'?`${o.text??''} ${o.target??''}`:(o.text??'');
      return{o,text:rawText.trim()};
    }).filter(entry=>entry.text&&(!query||entry.text.toLowerCase().includes(query)));
    if(!matches.length){
      body.createDiv({cls:'pb-sidebar-empty',text:query?'无匹配文本、公式、便签或链接':'画布中暂无文本/公式/便签/链接'});
    }else{
      for(const {o,text} of matches){
        const kindLabel=o.kind==='sticky'?'便签':o.kind==='link'?'链接':o.kind==='table'?'表格':o.kind==='formula'?'公式':'文本';
        const hit=body.createEl('button',{cls:'pb-search-hit'});
        hit.createSpan({cls:'pb-search-kind',text:kindLabel});
        hit.createSpan({cls:'pb-search-snippet',text:text.slice(0,60)});
        hit.onclick=()=>this.focusItem(o);
      }
    }
  }
  private drawFooter(){
    if(!this.footer)return;this.footer.empty();
    if(this.infinite){
      this.button(this.footer,'−','缩小',()=>this.setZoom(this.camera.zoom/1.2));
      this.zoomLabelEl=this.footer.createEl('button',{cls:'pb-button pb-footer-zoom',text:`${Math.round(this.camera.zoom*100)}%`,attr:{title:'缩放至 100%','aria-label':'缩放至 100%'}});
      this.zoomLabelEl.onclick=()=>this.setZoom(1);
      this.button(this.footer,'＋','放大',()=>this.setZoom(this.camera.zoom*1.2));
      this.button(this.footer,'适应全部','适应全部内容',()=>this.fit());
      this.button(this.footer,'原点','回到原点 (0, 0, 100%)',()=>this.resetOrigin());
      this.button(this.footer,'书签','添加视角书签',()=>this.addViewportBookmark());
      this.button(this.footer,'小地图','显示或隐藏小地图',()=>this.toggleMinimap(),this.minimapVisible);
      this.coordLabelEl=this.footer.createSpan({cls:'pb-status pb-infinite-coords',text:`(${Math.round(this.camera.x)}, ${Math.round(this.camera.y)})`});
      return;
    }
    this.zoomLabelEl=undefined;this.coordLabelEl=undefined;
    this.button(this.footer,'‹','上一页',()=>this.navigate(-1));
    const page=this.footer.createEl('input',{attr:{type:'number',min:'1',max:String(this.book.pages.length),value:String(this.index+1),title:'跳转到页码'}});page.onchange=()=>this.goTo(Math.max(0,Math.min(this.book.pages.length-1,Number(page.value)-1||0)));
    this.footer.createSpan({text:`/ ${this.book.pages.length}`});this.button(this.footer,'›','下一页',()=>this.navigate(1));
    this.select(this.footer,{single:'单页',continuous:'连续滚动',spread:'双页'},this.layout,v=>{this.layout=v;this.drawPages();});
    this.button(this.footer,'−','缩小',()=>this.setZoom(this.zoom/1.2));this.footer.createSpan({text:`${Math.round(this.zoom*100)}%`});this.button(this.footer,'＋','放大',()=>this.setZoom(this.zoom*1.2));this.button(this.footer,'适宽','适合宽度',()=>this.fit());
  }
  private stageSize():Size{return{w:Math.max(1,this.stage?.clientWidth||800),h:Math.max(1,this.stage?.clientHeight||600)};}
  private infiniteDpr(view:Size){const cfg=renderQualityConfig(this.plugin.settings.renderQuality);const dpr=typeof window!=='undefined'?window.devicePixelRatio||1:1;return Math.min(cfg.maxInfiniteDpr,Math.max(1,dpr),Math.sqrt(cfg.maxInfinitePixels/Math.max(1,view.w*view.h)));}
  private syncViewportToBook(){
    if(!this.infinite||!this.valid)return;
    const next={x:Math.round(this.camera.x*100)/100,y:Math.round(this.camera.y*100)/100,zoom:clampInfiniteZoom(this.camera.zoom),showGuides:this.showGuides};
    const old=this.book.viewport;
    if(old&&old.x===next.x&&old.y===next.y&&Math.abs(old.zoom-next.zoom)<1e-4&&Boolean(old.showGuides)===next.showGuides)return;
    this.book.viewport=next;this.book.modified=new Date().toISOString();this.dirty=true;this.dirtyVersion=(this.dirtyVersion??0)+1;
  }
  private persistViewport(){
    if(!this.infinite||!this.valid)return;
    this.syncViewportToBook();
    if(this.cameraSaveTimer!==undefined)window.clearTimeout(this.cameraSaveTimer);
    this.cameraSaveTimer=window.setTimeout(()=>{this.cameraSaveTimer=undefined;void this.flush();},800);
  }
  private updateInfiniteFooterStatus(){
    if(this.zoomLabelEl)this.zoomLabelEl.setText(`${Math.round(this.camera.zoom*100)}%`);
    if(this.coordLabelEl)this.coordLabelEl.setText(`(${Math.round(this.camera.x)}, ${Math.round(this.camera.y)})`);
  }
  private setInfiniteCamera(next:Camera){
    const clamped:Camera={x:Number.isFinite(next.x)?next.x:0,y:Number.isFinite(next.y)?next.y:0,zoom:clampInfiniteZoom(next.zoom)};
    this.camera=clamped;this.zoom=clamped.zoom;
    if(this.surfaces[0])this.penPreviewRects?.delete(this.surfaces[0]);
    this.updateInfiniteFooterStatus();
    this.scheduleInfiniteRender(true);
    this.persistViewport();
  }
  private scheduleInfiniteRender(redrawBg=false){
    if(!this.infinite||this.closed)return;
    if(this.infiniteFrame!==undefined)return;
    this.infiniteFrame=requestAnimationFrame(()=>{this.infiniteFrame=undefined;this.renderInfiniteFrame(redrawBg);});
  }
  private renderInfiniteFrame(redrawBg=true){
    const s=this.surfaces[0];if(!this.infinite||!s||!this.stage?.isConnected)return;
    const view=this.stageSize(),dpr=this.infiniteDpr(view),pw=Math.max(1,Math.round(view.w*dpr)),ph=Math.max(1,Math.round(view.h*dpr));
    const resized=s.bg.width!==pw||s.bg.height!==ph;
    if(resized){for(const c of[s.bg,s.ink,s.ui]){c.width=pw;c.height=ph;}this.penPreviewRects?.delete(s);this.eraserCursorRects?.delete(s);}
    if(redrawBg||resized){const bctx=s.bg.getContext('2d');if(bctx)drawInfiniteBackground(bctx,s.page,this.camera,view,this.showGuides,dpr,true);}
    void this.paint(s);
    this.inlineReposition?.();
  }
  private resetOrigin(){if(!this.infinite)return;this.finishGesture(true);this.activeBookmarkId=undefined;this.setInfiniteCamera({x:0,y:0,zoom:1});}
  private toggleGuides(){if(!this.infinite)return;this.showGuides=!this.showGuides;this.syncViewportToBook();this.persistViewport();this.drawToolbar();this.renderInfiniteFrame(true);}
  private toggleMinimap(){if(!this.infinite)return;this.minimapVisible=!this.minimapVisible;this.minimapEl?.toggleClass('is-hidden',!this.minimapVisible);this.drawFooter();if(this.minimapVisible)this.paintMinimap();}
  private async addViewportBookmark(title?:string){
    if(!this.infinite)return;
    let name=title;
    if(name===undefined){
      const defaultName=`视角 ${(this.book.bookmarks?.length??0)+1}`;
      const v=await form(this.app,'添加视角书签',[{key:'title',name:'书签名称',value:defaultName}]);
      if(!v)return;
      name=v.title.trim()||defaultName;
    }
    const bm:ViewportBookmark={id:uid(),title:name,x:Math.round(this.camera.x*100)/100,y:Math.round(this.camera.y*100)/100,zoom:clampInfiniteZoom(this.camera.zoom)};
    (this.book.bookmarks??=[]).push(bm);this.activeBookmarkId=bm.id;this.changed();this.drawSidebar();new Notice(`已添加书签：${bm.title}`);
  }
  private ensurePdfSearch():PdfSearchController{
    if(!this.pdfSearch){
      const refreshUI=()=>{if(this.infinite){const s=this.surfaces[0];if(s?.visible)this.paintUI(s);}else{for(const s of this.surfaces)if(s.visible)this.paintUI(s);}};
      this.pdfSearch=new PdfSearchController({getStage:()=>this.stage,getBook:()=>this.book,getPdfs:()=>this.pdfs,showResolved:()=>Boolean(this.plugin.settings.showResolved),onChange:refreshUI,onNavigate:match=>this.navigateToSearchMatch(match),onClose:refreshUI});
    }
    return this.pdfSearch;
  }
  private navigateToSearchMatch(match:PdfSearchMatch){
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const r of match.rects){minX=Math.min(minX,r.x);minY=Math.min(minY,r.y);maxX=Math.max(maxX,r.x+r.w);maxY=Math.max(maxY,r.y+r.h);}
    const cx=Number.isFinite(minX)?(minX+maxX)/2:0,cy=Number.isFinite(minY)?(minY+maxY)/2:0;
    if(this.infinite){this.setInfiniteCamera({x:cx,y:cy,zoom:this.camera.zoom});return;}
    if(match.pageIndex>=0&&match.pageIndex<this.book.pages.length&&this.index!==match.pageIndex)this.goTo(match.pageIndex);
    requestAnimationFrame(()=>{
      const surface=this.surfaces.find(s=>s.page.id===match.pageId);if(!surface||!this.stage?.isConnected)return;
      const sr=this.stage.getBoundingClientRect(),hr=surface.sheet.getBoundingClientRect();
      const left=this.stage.scrollLeft+(hr.left-sr.left)+cx*this.zoom-this.stage.clientWidth/2;
      const top=this.stage.scrollTop+(hr.top-sr.top)+cy*this.zoom-this.stage.clientHeight/2;
      this.stage.scrollTo({left:Math.max(0,left),top:Math.max(0,top),behavior:'smooth'});
    });
  }
  private focusItem(o:Item){
    const b=itemAABB(o,0);
    this.finishGesture(true);
    this.setInfiniteCamera({x:b.x+b.w/2,y:b.y+b.h/2,zoom:Math.max(.6,Math.min(2,this.camera.zoom))});
    this.selection=new Set([o.id]);this.setTool('lasso');
  }
  private fit(){
    if(!this.stage)return;
    if(this.infinite){this.finishGesture(true);this.setInfiniteCamera(fitCameraToBounds(contentBounds(this.page.items,32),this.stageSize(),48));return;}
    this.setZoom(Math.max(.1,(this.stage.clientWidth-48)/(this.layout==='spread'?this.page.width*2+24:this.page.width)));
  }
  private setZoom(value:number,anchor?:[number,number]){
    if(this.infinite){
      this.finishGesture(true);
      const view=this.stageSize(),sx=anchor?anchor[0]:view.w/2,sy=anchor?anchor[1]:view.h/2;
      this.setInfiniteCamera(zoomAtScreenPoint(this.camera,value,sx,sy,view));
      return;
    }
    this.finishGesture(true);const old=this.zoom;this.zoom=Math.max(.15,Math.min(4,value));if(Math.abs(this.zoom-old)<.001)return;
    const anchorSurface=this.surfaces.find(s=>s.page.id===this.page.id)??this.surfaces[0];
    const anchorPageId=anchorSurface?.page.id;
    const beforeSheet=anchorSurface?.sheet.getBoundingClientRect();
    const stageRect=this.stage.getBoundingClientRect();
    const pt:[number,number]=anchor??[stageRect.left+this.stage.clientWidth/2,stageRect.top+this.stage.clientHeight/2];
    const cx=(this.stage.scrollLeft+this.stage.clientWidth/2)/old,cy=(this.stage.scrollTop+this.stage.clientHeight/2)/old;
    this.drawPages();
    const afterSurface=this.surfaces.find(s=>s.page.id===anchorPageId)??this.surfaces[0];
    const afterSheet=afterSurface?.sheet.getBoundingClientRect();
    if(beforeSheet&&afterSheet&&beforeSheet.width>0&&afterSheet.width>0){
      const {dx,dy}=computeZoomScrollDelta(beforeSheet,afterSheet,pt,pt);
      this.stage.scrollLeft+=dx;this.stage.scrollTop+=dy;
    }else{
      this.stage.scrollLeft=cx*this.zoom-this.stage.clientWidth/2;
      this.stage.scrollTop=cy*this.zoom-this.stage.clientHeight/2;
    }
    this.drawFooter();
  }
  private bindSurfaceEvents(s:Surface){
    const {ui,page:p}=s;
    ui.addEventListener('pointerdown',e=>this.pointerDown(e,s));ui.addEventListener('pointermove',e=>this.pointerMove(e,s));ui.addEventListener('pointerup',e=>this.pointerUp(e));ui.addEventListener('pointercancel',e=>this.pointerCancel(e));ui.addEventListener('pointerleave',()=>{if(!this.gesture){this.hover=undefined;this.paintUI(s);}});ui.addEventListener('lostpointercapture',e=>{if(this.middlePan?.pointerId===e.pointerId){this.middlePan=undefined;for(const v of this.surfaces)v.sheet.removeClass('is-panning');return;}this.cleanupLostTouch(e.pointerId);const g=this.gesture;if(!g||g.pointer!==e.pointerId||g.ending)return;this.cancelPenHold();const moved=this.gestureHasMovement(g);this.finishGesture(moved);});
    ui.addEventListener('contextmenu',e=>{e.preventDefault();if(this.lastPointerType==='pen'||this.penHoldFired){this.penHoldFired=false;return;}this.pageMenu(e);});ui.addEventListener('dblclick',e=>{if(this.reading)return;const pt=this.point(e,s),o=[...sortItemsByLayer(p.items,p)].reverse().find(o=>isItemVisibleOnPage(o,p,Boolean(this.plugin.settings.showResolved))&&contains(o,pt[0],pt[1]));if(o)void this.run(()=>this.editItem(o,pt));});
    let press:{x:number;y:number}|undefined;
    ui.addEventListener('pointerdown',e=>press={x:e.clientX,y:e.clientY});
    ui.addEventListener('click',e=>{if(this.inlineEditor){e.stopPropagation();queueMicrotask(()=>document.querySelector<HTMLElement>('.pb-inline-text')?.focus({preventScroll:true}));return;}if(press&&this.zoomBox?.isOpen()&&!this.reading&&Math.hypot(e.clientX-press.x,e.clientY-press.y)<6&&this.tool==='hand'){const pt=this.point(e,s);this.activate(s);this.zoomBox.setRect({...this.zoomBox.rect,x:pt[0]-this.zoomBox.rect.w/2,y:pt[1]-this.zoomBox.rect.h/2});return;}if(press&&(this.reading||this.tool==='hand'||this.audioBar?.visible)&&Math.hypot(e.clientX-press.x,e.clientY-press.y)<6){const point=this.point(e,s);if(this.audioBar?.visible||this.reading||this.tool==='hand'){const recItem=[...sortItemsByLayer(p.items,p)].reverse().find(o=>o.recordedAt&&isItemVisibleOnPage(o,p,Boolean(this.plugin.settings.showResolved))&&contains(o,point[0],point[1],8));if(recItem?.recordedAt&&this.audioBar?.seekTo(recItem.recordedAt.audioId,recItem.recordedAt.startMs,true))return;}if(this.reading||this.tool==='hand'){const link=p.pdfLinks?.find(l=>point[0]>=l.x&&point[0]<=l.x+l.w&&point[1]>=l.y&&point[1]<=l.y+l.h);if(link){void this.run(()=>link.page?Promise.resolve(this.goToId(link.page)):this.openLink(link.url??''));return;}const itemLink=[...p.items].reverse().find(o=>o.kind==='link'&&isItemVisibleOnPage(o,p,Boolean(this.plugin.settings.showResolved))&&contains(o,point[0],point[1]));if(itemLink)void this.run(()=>this.openLink(itemLink.target??''));}}});
  }
  private drawPages(){
    this.releaseSurfaces();
    this.pageObservers.forEach(o=>o.disconnect());this.pageObservers=[];
    for(const s of this.surfaces)if(s.ui.parentElement===this.stage)s.ui.remove();
    this.minimapEl?.remove();this.minimapEl=undefined;this.minimapCanvas=undefined;
    this.renderEpoch++;const epoch=this.renderEpoch;this.pagesEl.empty();
    if(this.infinite){
      this.index=0;this.surfaces=[];this.stage?.addClass('pb-infinite');
      this.pagesEl.removeClass('pb-spread');this.pagesEl.removeClass('pb-horizontal');this.pagesEl.addClass('pb-pages-infinite');
      const p=this.page,sheet=this.pagesEl.createDiv('pb-sheet pb-infinite-sheet is-active');
      sheet.toggleClass('is-reading',this.reading||this.tool==='hand');
      const bg=sheet.createEl('canvas',{cls:'pb-bg'}),ink=sheet.createEl('canvas',{cls:'pb-ink'}),text=sheet.createDiv('pb-text-layer'),ui=sheet.createEl('canvas',{cls:'pb-interaction'});
      const view=this.stageSize(),dpr=this.infiniteDpr(view),pw=Math.max(1,Math.round(view.w*dpr)),ph=Math.max(1,Math.round(view.h*dpr));
      for(const c of[bg,ink,ui]){c.width=pw;c.height=ph;}
      const s:Surface={page:p,sheet,bg,ink,ui,text,epoch,visible:true,backgroundReady:true};
      this.surfaces.push(s);
      this.bindSurfaceEvents(s);
      this.mountMinimap();
      this.renderInfiniteFrame(true);
      return;
    }
    this.stage?.removeClass('pb-infinite');this.pagesEl.removeClass('pb-pages-infinite');
    this.pagesEl.toggleClass('pb-spread',this.layout==='spread');this.pagesEl.toggleClass('pb-horizontal',this.layout==='continuous'&&this.plugin.settings.scrollDirection==='horizontal');this.surfaces=[];
    const pages=this.layout==='continuous'?this.book.pages:this.layout==='spread'?this.book.pages.slice(Math.floor(this.index/2)*2,Math.floor(this.index/2)*2+2):[this.page];
    const loaders=new Map<Element,{surface:Surface;paint:()=>void}>(),observer=this.layout==='continuous'?new IntersectionObserver(entries=>{for(const entry of entries){const loader=loaders.get(entry.target);if(!loader)continue;const s=loader.surface,p=s.page;if(entry.isIntersecting)loader.paint();else if(this.gesture?.surface!==s&&!(this.inlineEditingId&&p.items.some(o=>o.id===this.inlineEditingId))&&!(p===this.page&&this.selection.size))this.releaseSurface(s);}},{root:this.stage,rootMargin:Platform.isMobile?'120px':'400px'}):undefined;if(observer)this.pageObservers.push(observer);
    for(const p of pages){
      const sheet=this.pagesEl.createDiv('pb-sheet');sheet.toggleClass('is-active',p.id===this.page.id);sheet.toggleClass('is-reading',this.reading||this.tool==='hand');sheet.style.width=`${p.width*this.zoom}px`;sheet.style.height=`${p.height*this.zoom}px`;
      const bg=sheet.createEl('canvas',{cls:'pb-bg'}),ink=sheet.createEl('canvas',{cls:'pb-ink'}),text=sheet.createDiv('pb-text-layer'),ui=sheet.createEl('canvas',{cls:'pb-interaction'});
      const scale=computePageRenderScale(p.width,p.height,this.zoom,window.devicePixelRatio||1,this.plugin.settings.renderQuality);for(const c of[bg,ink,ui]){c.width=1;c.height=1;}
      const s:Surface={page:p,sheet,bg,ink,ui,text,epoch};this.surfaces.push(s);
      const paint=()=>void this.run(async()=>{
        if(epoch!==this.renderEpoch||s.visible)return;
        s.visible=true;const controller=new AbortController();s.controller=controller;
        for(const c of[bg,ink]){c.width=Math.max(1,Math.round(p.width*scale));c.height=Math.max(1,Math.round(p.height*scale));}
        await this.pdfs.background(bg,p,this.book,this.renderer,scale,controller.signal);
        if(epoch!==this.renderEpoch||controller.signal.aborted)return;
        s.backgroundReady=true;await this.paint(s);
        if(this.lazyPdfPages&&!this.loadedPdfLinks.has(p)&&p.background&&this.book.resources[p.background.resource]?.type==='pdf'&&!(p.pdfLinks?.length)){
          this.loadedPdfLinks.add(p);
          void this.pdfs.withDocument(p.background.resource,this.book,pdf=>loadPdfPageLinks(pdf,p,this.book.pages)).then(()=>{
            if(this.reading&&epoch===this.renderEpoch&&s.visible&&!controller.signal.aborted)void this.pdfTextLayer(s);
          }).catch(()=>{/* Keep page usable if lazy links fail. */});
        }
        if(this.reading&&p.background&&this.book.resources[p.background.resource]?.type==='pdf')await this.pdfTextLayer(s);
      });
      if(p.id===this.page.id||this.layout!=='continuous')paint();
      if(observer){loaders.set(sheet,{surface:s,paint});observer.observe(sheet);}
      this.bindSurfaceEvents(s);
      text.addEventListener('pointerdown',()=>{this.index=this.book.pages.indexOf(p);this.pdfSelectionBar.hide();});
      const onTextSelect=()=>this.schedulePdfTextSelection(s,0);
      text.addEventListener('mouseup',onTextSelect);
      text.addEventListener('touchend',onTextSelect);
    }
    this.queuePageTracking();
    if(this.rulerState.visible)this.mountRulerOverlay();
  }
  private mountMinimap(){
    if(!this.infinite||!this.stage)return;
    const box=this.stage.createDiv('pb-minimap');
    box.toggleClass('is-hidden',!this.minimapVisible);
    const canvas=box.createEl('canvas',{cls:'pb-minimap-canvas'});
    const w=200,h=140,dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=w*dpr;canvas.height=h*dpr;
    this.minimapEl=box;this.minimapCanvas=canvas;
    const mapPoint=(clientX:number,clientY:number,bounds:Rect)=>{
      const r=canvas.getBoundingClientRect();
      const u=Math.max(0,Math.min(1,(clientX-r.left)/Math.max(1,r.width)));
      const v=Math.max(0,Math.min(1,(clientY-r.top)/Math.max(1,r.height)));
      return{x:bounds.x+u*bounds.w,y:bounds.y+v*bounds.h};
    };
    const minimapBounds=():Rect=>{
      const cb=this.cachedMinimapContentBounds(),vr=visibleWorldRect(this.camera,this.stageSize(),40);
      const boxes=[vr,{x:-200,y:-200,w:400,h:400}];if(cb)boxes.push(cb);
      const minX=Math.min(...boxes.map(b=>b.x)),minY=Math.min(...boxes.map(b=>b.y)),maxX=Math.max(...boxes.map(b=>b.x+b.w)),maxY=Math.max(...boxes.map(b=>b.y+b.h));
      const bw=Math.max(100,maxX-minX),bh=Math.max(100,maxY-minY);
      const targetAspect=200/140;
      if(bw/bh>targetAspect){const nh=bw/targetAspect;return{x:minX,y:minY-(nh-bh)/2,w:bw,h:nh};}
      const nw=bh*targetAspect;return{x:minX-(nw-bw)/2,y:minY,w:nw,h:bh};
    };
    canvas.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();canvas.setPointerCapture(e.pointerId);const bounds=minimapBounds();this.minimapDragging={pointerId:e.pointerId,bounds};const p=mapPoint(e.clientX,e.clientY,bounds);this.setInfiniteCamera({...this.camera,x:p.x,y:p.y});});
    canvas.addEventListener('pointermove',e=>{if(this.minimapDragging?.pointerId!==e.pointerId)return;e.preventDefault();const p=mapPoint(e.clientX,e.clientY,this.minimapDragging.bounds);this.setInfiniteCamera({...this.camera,x:p.x,y:p.y});});
    const endDrag=(e:PointerEvent)=>{if(this.minimapDragging?.pointerId===e.pointerId)this.minimapDragging=undefined;};
    canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);
  }
  private cachedMinimapContentBounds():Rect|null{
    const items=this.page.items,dv=this.dirtyVersion??0;
    const c=this.minimapBoundsCache;
    if(!this.gesture?.mode&&c&&c.items===items&&c.len===items.length&&c.dirtyVersion===dv)return c.cb;
    const cb=contentBounds(items,160);
    if(!this.gesture?.mode)this.minimapBoundsCache={items,len:items.length,dirtyVersion:dv,cb};
    return cb;
  }
  private paintMinimap(){
    if(!this.infinite||!this.minimapVisible||!this.minimapCanvas?.isConnected)return;
    const c=this.minimapCanvas,ctx=c.getContext('2d');if(!ctx)return;
    const w=200,h=140,dpr=c.width/w;
    const cb=this.cachedMinimapContentBounds(),vr=visibleWorldRect(this.camera,this.stageSize(),40);
    const boxes=[vr,{x:-200,y:-200,w:400,h:400}];if(cb)boxes.push(cb);
    const minX=Math.min(...boxes.map(b=>b.x)),minY=Math.min(...boxes.map(b=>b.y)),maxX=Math.max(...boxes.map(b=>b.x+b.w)),maxY=Math.max(...boxes.map(b=>b.y+b.h));
    let bw=Math.max(100,maxX-minX),bh=Math.max(100,maxY-minY),bx=minX,by=minY;
    if(bw/bh>w/h){const nh=bw/(w/h);by-=(nh-bh)/2;bh=nh;}else{const nw=bh*(w/h);bx-=(nw-bw)/2;bw=nw;}
    const scale=w/bw;
    const showResolved=Boolean(this.plugin.settings.showResolved);
    const key=`${this.page.id}|${this.page.color||'#ffffff'}|${this.page.items.length}|${this.dirtyVersion??0}|${showResolved?1:0}|${Math.round(bx)}|${Math.round(by)}|${Math.round(bw)}|${Math.round(bh)}|${c.width}x${c.height}`;
    const drawStatic=(target:CanvasRenderingContext2D)=>{
      target.setTransform(dpr,0,0,dpr,0,0);
      target.fillStyle=this.page.color||'#ffffff';target.fillRect(0,0,w,h);
      target.save();target.scale(scale,scale);target.translate(-bx,-by);
      // Origin marker
      target.strokeStyle='#94a3b8aa';target.lineWidth=1/scale;target.beginPath();target.moveTo(-60,0);target.lineTo(60,0);target.moveTo(0,-60);target.lineTo(0,60);target.stroke();
      for(const o of this.page.items){
        if(!isItemVisibleOnPage(o,this.page,showResolved))continue;
        target.fillStyle=o.kind==='sticky'?(o.backgroundColor??'#fff2a8'):o.color||'#7f6df2';
        target.globalAlpha=o.kind==='stroke'?.7:.55;
        target.fillRect(o.x,o.y,Math.max(2/scale,o.w),Math.max(2/scale,o.h));
      }
      target.globalAlpha=1;
      target.restore();
    };
    let blitted=false;
    if(!this.gesture?.mode&&typeof document!=='undefined'&&document.createElement){
      let off=this.minimapCache?.canvas;
      if(!this.minimapCache||this.minimapCache.key!==key){
        if(!off)off=document.createElement('canvas');
        if(off.width!==c.width||off.height!==c.height){off.width=c.width;off.height=c.height;}
        const octx=off.getContext('2d');
        if(octx){drawStatic(octx);this.minimapCache={canvas:off,key};}
        else off=undefined;
      }
      if(off&&this.minimapCache?.key===key){
        ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(off,0,0);
        blitted=true;
      }
    }
    if(!blitted)drawStatic(ctx);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.save();ctx.scale(scale,scale);ctx.translate(-bx,-by);
    const cur=visibleWorldRect(this.camera,this.stageSize(),0);
    ctx.strokeStyle='#7f6df2';ctx.fillStyle='rgba(127,109,242,0.12)';ctx.lineWidth=1.5/scale;
    ctx.fillRect(cur.x,cur.y,cur.w,cur.h);ctx.strokeRect(cur.x,cur.y,cur.w,cur.h);
    ctx.restore();
  }
  private queuePageTracking(){if(this.pageScrollFrame!==undefined||this.layout!=='continuous')return;this.pageScrollFrame=requestAnimationFrame(()=>{this.pageScrollFrame=undefined;this.syncVisiblePage();});}
  private syncVisiblePage(){
    if(this.closed||!this.valid||this.layout!=='continuous'||!this.stage?.isConnected||this.inlineEditor||this.gesture&&this.gesture.tool!=='hand')return;
    const bounds=this.stage.getBoundingClientRect(),horizontal=this.plugin.settings.scrollDirection==='horizontal';
    let leading=horizontal?bounds.left:bounds.top;
    // The floating tool row hides the strip above the readable page area.
    if(!horizontal&&this.contextRow?.parentElement===this.stage)leading=Math.max(leading,Math.min(bounds.bottom,this.contextRow.getBoundingClientRect().bottom));
    const index=pageAtOffset(this.surfaces.length,leading,i=>{const r=this.surfaces[i].sheet.getBoundingClientRect();return horizontal?r.right:r.bottom;});
    if(index>=0)this.activate(this.surfaces[index]);
  }
  private releaseSurface(s:Surface){s.controller?.abort();s.controller=undefined;s.visible=false;s.backgroundReady=false;s.images?.clear();s.paintVersion=(s.paintVersion??0)+1;for(const c of[s.bg,s.ink,s.ui])c.width=c.height=1;s.text.empty();this.eraserCursorRects?.delete(s);this.penPreviewRects?.delete(s);}
  private releaseSurfaces(){this.stopDragAutoScroll();this.setCrossPageTarget(undefined);for(const s of this.surfaces)this.releaseSurface(s);if(this.pageScrollFrame!==undefined)cancelAnimationFrame(this.pageScrollFrame);this.pageScrollFrame=undefined;if(this.repaintFrame!==undefined)cancelAnimationFrame(this.repaintFrame);this.repaintFrame=undefined;if(this.previewFrame!==undefined)cancelAnimationFrame(this.previewFrame);this.previewFrame=undefined;this.previewWork=undefined;if(this.thumbFrame!==undefined)cancelAnimationFrame(this.thumbFrame);this.thumbFrame=undefined;}
  private measureCtx?:CanvasRenderingContext2D|null;
  private async pdfTextLayer(s:Surface){
    const bg=s.page.background!;await this.pdfs.withDocument(bg.resource,this.book,async pdf=>{const page=await pdf.getPage((bg.page??0)+1);try{const vp=page.getViewport({scale:1,rotation:(page.rotate+(s.page.backgroundRotation??0))%360}),content=await page.getTextContent();if(s.epoch!==this.renderEpoch||!s.visible||s.controller?.signal.aborted)return;
    s.text.empty();
    const doc=s.text.ownerDocument;
    if(!this.measureCtx)this.measureCtx=doc.createElement('canvas').getContext('2d');
    const measure=this.measureCtx!;
    const frag=doc.createDocumentFragment();
    const crop=s.page.backgroundCrop??{x:0,y:0,w:1,h:1},rect=pageContentRect(s.page),scaleX=rect.w/(vp.width*crop.w),scaleY=rect.h/(vp.height*crop.h);
    for(const t of content.items){if(!('str'in t)||!t.str)continue;const m=vp.transform,a=t.transform;
      // Combine PDF viewport transform m with text matrix a so rotated 90°/180°/270° pages align accurately.
      const bx=m[0]*a[4]+m[2]*a[5]+m[4],by=m[1]*a[4]+m[3]*a[5]+m[5];
      const rx=m[0]*a[0]+m[2]*a[1],ry=m[1]*a[0]+m[3]*a[1];
      const ux=m[0]*a[2]+m[2]*a[3],uy=m[1]*a[2]+m[3]*a[3];
      const fontHeight=Math.max(1,Math.hypot(ux,uy));
      const angle=Math.atan2(ry,rx);
      // Top-left of glyph ascent in viewport coordinates: baseline + up-vector
      const topX=bx+ux,topY=by+uy;
      const cssX=((topX-crop.x*vp.width)*scaleX+rect.x)*this.zoom;
      const cssY=((topY-crop.y*vp.height)*scaleY+rect.y)*this.zoom;
      const axisScale=Math.hypot(Math.cos(angle)*scaleX,Math.sin(angle)*scaleY);
      const perpScale=Math.hypot(-Math.sin(angle)*scaleX,Math.cos(angle)*scaleY);
      const span=doc.createElement('span');
      span.textContent=t.str;
      const fontFamily=content.styles[t.fontName]?.fontFamily??'sans-serif';
      span.style.left=`${cssX}px`;span.style.top=`${cssY}px`;
      span.style.fontSize=`${fontHeight*this.zoom*perpScale}px`;
      span.style.transformOrigin='0 0';
      span.style.fontFamily=fontFamily;
      measure.font=`${fontHeight}px ${fontFamily}`;
      const width=measure.measureText(t.str).width;
      const sxRatio=width&&t.width>0?(t.width/width)*(axisScale/Math.max(1e-4,perpScale)):1;
      const transforms:string[]=[];
      if(Math.abs(angle)>1e-3)transforms.push(`rotate(${angle}rad)`);
      if(Math.abs(sxRatio-1)>1e-3)transforms.push(`scaleX(${sxRatio})`);
      if(transforms.length)span.style.transform=transforms.join(' ');
      frag.appendChild(span);
    }
    for(const link of s.page.pdfLinks??[]){const a=doc.createElement('a');a.setAttribute('href',link.url??'#');a.setAttribute('aria-label',link.page?'跳转到 PDF 页面':link.url??'PDF 链接');a.style.left=`${link.x*this.zoom}px`;a.style.top=`${link.y*this.zoom}px`;a.style.width=`${link.w*this.zoom}px`;a.style.height=`${link.h*this.zoom}px`;a.onclick=e=>{e.preventDefault();e.stopPropagation();this.activate(s);void this.run(()=>link.page?Promise.resolve(this.goToId(link.page)):this.openLink(link.url??''));};frag.appendChild(a);}
    s.text.appendChild(frag);
    // Put selectable text above the pointer canvas only in reading mode.
    }finally{page.cleanup();}});
  }
  private itemEffectiveScale(o:Item,page:Page):number{
    const base=itemLayerOpacity(o,page);
    if(this.audioReplay&&o.recordedAt&&o.recordedAt.audioId===this.audioReplay.audioId){
      return o.recordedAt.startMs>this.audioReplay.currentMs?base*0.2:base;
    }
    return base;
  }
  private async paint(s:Surface){
    if(!s.visible||s.ink.width<=1)return;
    const version=s.paintVersion=(s.paintVersion??0)+1,epoch=s.epoch;
    if(this.infinite){
      const view=this.stageSize(),dpr=s.ink.width/view.w,viewRect=visibleWorldRect(this.camera,view,48);
      const editingItem=this.inlineEditingId?s.page.items.find(o=>o.id===this.inlineEditingId):undefined;
      const items=sortItemsByLayer(filterVisibleItems(s.page.items,viewRect,this.plugin.settings.showResolved,editingItem?.kind==='shape'?undefined:this.inlineEditingId).filter(o=>isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))),s.page);
      const missing=items.some(o=>o.resource&&!s.images?.get(o.resource)&&!this.renderer.cachedImage(o.resource));
      const images=missing
        ?await Promise.all(items.map(o=>o.resource?(s.images?.get(o.resource)??this.renderer.cachedImage(o.resource)??this.renderer.image(o.resource,this.book).catch(()=>undefined)):undefined))
        :items.map(o=>o.resource?(s.images?.get(o.resource)??this.renderer.cachedImage(o.resource)):undefined);
      if(epoch!==this.renderEpoch||version!==s.paintVersion||!s.visible||!s.sheet.isConnected)return;
      s.images=new Map(items.flatMap((o,i)=>o.resource&&images[i]?[[o.resource,images[i]!] as [string,HTMLImageElement]]:[]));
      const ctx=s.ink.getContext('2d')!;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,s.ink.width,s.ink.height);
      ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.translate(view.w/2,view.h/2);ctx.scale(this.camera.zoom,this.camera.zoom);ctx.translate(-this.camera.x,-this.camera.y);
      items.forEach((o,i)=>this.renderer.draw(ctx,o.id===this.inlineEditingId&&o.kind==='shape'?{...o,text:''}:o,images[i],this.itemEffectiveScale(o,s.page)));
      ctx.restore();
      this.paintUI(s);
      this.paintMinimap();
      return;
    }
    const items=sortItemsByLayer(s.page.items,s.page),ctx=s.ink.getContext('2d')!;
    const missing=items.some(o=>o.resource&&!s.images?.get(o.resource)&&!this.renderer.cachedImage(o.resource));
    const images=missing
      ?await Promise.all(items.map(o=>o.resource?(s.images?.get(o.resource)??this.renderer.cachedImage(o.resource)??this.renderer.image(o.resource,this.book).catch(()=>undefined)):undefined))
      :items.map(o=>o.resource?(s.images?.get(o.resource)??this.renderer.cachedImage(o.resource)):undefined);
    if(epoch!==this.renderEpoch||version!==s.paintVersion||!s.visible||!s.sheet.isConnected)return;
    s.images=new Map(items.flatMap((o,i)=>o.resource&&images[i]?[[o.resource,images[i]!] as [string,HTMLImageElement]]:[]));
    const hideMoving=this.gesture?.mode==='move'&&this.gesture.surface===s&&this.surfaces.length>1?new Set(this.gesture.original?.map(o=>o.id)??[]):undefined;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,s.ink.width,s.ink.height);ctx.scale(s.ink.width/s.page.width,s.ink.height/s.page.height);items.forEach((o,i)=>{if(hideMoving?.has(o.id))return;if((o.id!==this.inlineEditingId||o.kind==='shape')&&isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved)))this.renderer.draw(ctx,o.id===this.inlineEditingId&&o.kind==='shape'?{...o,text:''}:o,images[i],this.itemEffectiveScale(o,s.page));});this.paintUI(s);
    if(s.page.id===this.page.id)this.zoomBox?.requestPaint();
  }
  private repaint(){if(this.repaintFrame!==undefined)return;this.repaintFrame=requestAnimationFrame(()=>{this.repaintFrame=undefined;const s=this.surfaces.find(s=>s.page.id===this.page.id);if(s)void this.paint(s);});}
  private queuePreview(work:()=>void){this.previewWork=work;if(this.previewFrame!==undefined)return;this.previewFrame=requestAnimationFrame(()=>{this.previewFrame=undefined;const latest=this.previewWork;this.previewWork=undefined;latest?.();});}
  private repaintEraserRegion(s:Surface,x:number,y:number,w:number,h:number){
    const epoch=s.epoch;
    if(epoch!==this.renderEpoch||!s.sheet.isConnected)return;
    const ctx=s.ink.getContext('2d')!;
    if(this.infinite){
      const view=this.stageSize(),dpr=s.ink.width/view.w,z=this.camera.zoom;
      const [sx0,sy0]=worldToScreen(x,y,this.camera,view),[sx1,sy1]=worldToScreen(x+w,y+h,this.camera,view);
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(sx0*dpr-2,sy0*dpr-2,(sx1-sx0)*dpr+4,(sy1-sy0)*dpr+4);
      ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.translate(view.w/2,view.h/2);ctx.scale(z,z);ctx.translate(-this.camera.x,-this.camera.y);
      const region=infiniteEraserClipRegion(x,y,w,h,z,dpr);
      ctx.beginPath();ctx.rect(region.x,region.y,region.w,region.h);ctx.clip();
      for(const o of sortItemsByLayer(filterVisibleItems(s.page.items,region,this.plugin.settings.showResolved,this.inlineEditingId),s.page)){
        if(!isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved)))continue;
        this.renderer.draw(ctx,o,o.resource?s.images?.get(o.resource)??this.renderer.cachedImage(o.resource):undefined,this.itemEffectiveScale(o,s.page));
      }
      ctx.restore();
      return;
    }
    const scale=s.ink.width/s.page.width;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(x*scale,y*scale,w*scale,h*scale);
    ctx.save();ctx.setTransform(scale,0,0,scale,0,0);ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    sortItemsByLayer(s.page.items,s.page).forEach(o=>{const a=o.rotation*Math.PI/180,rw=(Math.abs(o.w*Math.cos(a))+Math.abs(o.h*Math.sin(a)))/2,rh=(Math.abs(o.w*Math.sin(a))+Math.abs(o.h*Math.cos(a)))/2,cx=o.x+o.w/2,cy=o.y+o.h/2,pad=(o.width??2)*8;if(cx+rw+pad<x||cx-rw-pad>x+w||cy+rh+pad<y||cy-rh-pad>y+h)return;if(o.id!==this.inlineEditingId&&isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved)))this.renderer.draw(ctx,o,o.resource?s.images?.get(o.resource)??this.renderer.cachedImage(o.resource):undefined,this.itemEffectiveScale(o,s.page));});ctx.restore();
    if(s.page.id===this.page.id)this.zoomBox?.requestPaint();
  }
  private bounds(objects=this.page.items.filter(o=>this.selection.has(o.id))){if(!objects.length)return null;const x=Math.min(...objects.map(o=>o.x)),y=Math.min(...objects.map(o=>o.y)),right=Math.max(...objects.map(o=>o.x+o.w)),bottom=Math.max(...objects.map(o=>o.y+o.h));return{x,y,w:right-x,h:bottom-y};}
  private selectionFrame():SelectionFrame|null{
    const objects=this.page.items.filter(o=>this.selection.has(o.id));if(!objects.length)return null;
    const key=this.page.id+':'+objects.map(o=>o.id).sort().join(',');if(key!==this.selectionKey){this.selectionKey=key;this.selectionAngle=objects.length===1?objects[0].rotation*Math.PI/180:0;}
    const angle=this.selectionAngle,c=Math.cos(angle),s=Math.sin(angle),points:number[][]=[];
    for(const o of objects){const a=o.rotation*Math.PI/180,ca=Math.cos(a),sa=Math.sin(a);for(const x of[-o.w/2,o.w/2])for(const y of[-o.h/2,o.h/2]){const px=o.x+o.w/2+x*ca-y*sa,py=o.y+o.h/2+x*sa+y*ca;points.push([px*c+py*s,-px*s+py*c]);}}
    const left=Math.min(...points.map(p=>p[0])),right=Math.max(...points.map(p=>p[0])),top=Math.min(...points.map(p=>p[1])),bottom=Math.max(...points.map(p=>p[1])),x=(left+right)/2,y=(top+bottom)/2;
    return{cx:x*c-y*s,cy:x*s+y*c,w:right-left,h:bottom-top,angle};
  }
  private framePoint(pt:Point,f:SelectionFrame){const x=pt[0]-f.cx,y=pt[1]-f.cy;return{x:x*Math.cos(f.angle)+y*Math.sin(f.angle),y:-x*Math.sin(f.angle)+y*Math.cos(f.angle)};}
  private selectionHandles(f:SelectionFrame):{dir:ResizeHandle;x:number;y:number}[]{
    const hw=f.w/2,hh=f.h/2;
    return[
      {dir:'nw',x:-hw,y:-hh},{dir:'n',x:0,y:-hh},{dir:'ne',x:hw,y:-hh},
      {dir:'e',x:hw,y:0},{dir:'se',x:hw,y:hh},{dir:'s',x:0,y:hh},
      {dir:'sw',x:-hw,y:hh},{dir:'w',x:-hw,y:0},
    ];
  }
  private selectionHitDetail(pt:Point,f:SelectionFrame):{mode:'resize'|'rotate'|'move';handle?:ResizeHandle}|undefined{
    const p=this.framePoint(pt,f),r=14/this.zoom;
    if(Math.hypot(p.x,p.y+f.h/2+28/this.zoom)<r)return{mode:'rotate'};
    // Check corners before edge midpoints so small boxes prioritize corners cleanly.
    const handles=this.selectionHandles(f);
    for(const h of handles)if(h.dir.length===2&&Math.hypot(p.x-h.x,p.y-h.y)<r)return{mode:'resize',handle:h.dir};
    if(f.w>26/this.zoom&&f.h>26/this.zoom){
      for(const h of handles)if(h.dir.length===1&&Math.hypot(p.x-h.x,p.y-h.y)<r)return{mode:'resize',handle:h.dir};
    }
    if(Math.abs(p.x)<=f.w/2&&Math.abs(p.y)<=f.h/2)return{mode:'move'};
  }
  private selectionHit(pt:Point,f:SelectionFrame):'resize'|'rotate'|'move'|undefined{
    return this.selectionHitDetail(pt,f)?.mode;
  }
  private resizeCursor(handle?:ResizeHandle):string{
    if(!handle)return 'nwse-resize';
    if(handle==='n'||handle==='s')return 'ns-resize';
    if(handle==='e'||handle==='w')return 'ew-resize';
    if(handle==='ne'||handle==='sw')return 'nesw-resize';
    return 'nwse-resize';
  }
  private paintUI(s:Surface,preview?:Item,polygon?:Point[],cursor?:Point){
    if(this.uiTheme?.root!==this.root){const theme=getComputedStyle(this.root);this.uiTheme={root:this.root,accent:theme.getPropertyValue('--interactive-accent').trim(),background:theme.getPropertyValue('--background-primary').trim(),muted:theme.getPropertyValue('--text-muted').trim()};}const {accent,background,muted}=this.uiTheme;
    if(!s.visible||s.ink.width<=1)return;
    const view=this.infinite?this.stageSize():undefined;
    const overlay=!this.infinite&&s.page===this.page&&this.selection.size>0,ratio=this.infinite?(s.ink.width/view!.w):((s.ink.width/s.page.width)/this.zoom);
    const pageSearchMatches=this.pdfSearch?.getPageMatches(s.page.id);
    const hasSearchOnPage=Boolean(pageSearchMatches?.length);
    const drawingConnector=(!this.reading&&s.page.id===this.page.id)&&((this.tool==='shape'&&!this.automaticShape&&['line','arrow'].includes(this.shape))||(this.gesture?.snapped&&['line','arrow'].includes(this.gesture.snapped.shape??'')));
    const effectiveCursor=cursor??(this.hover?.surface===s?this.hover.point:undefined);
    const hasCursorVisual=Boolean(effectiveCursor&&!this.reading&&this.tool!=='hand');
    const hasRectLasso=Boolean(this.gesture?.tool==='lasso'&&!this.gesture.mode&&(this.lassoMode??'lasso')==='rect'&&this.gesture.surface===s);
    const hasExcerptRect=Boolean(this.gesture?.tool==='excerpt'&&this.gesture.surface===s);
    const hasGuides=Boolean(this.activeGuides?.length&&s.page.id===this.page.id);
    const hasLaser=Boolean(this.laserTrail?.surface===s);
    const hasZoomBox=Boolean(!this.infinite&&this.zoomBox?.isOpen()&&this.zoomBoxRect&&s.page.id===this.page.id);
    const audioActiveIds=this.audioReplay?findItemsAtAudioTime(s.page.items,this.audioReplay.audioId,this.audioReplay.currentMs).activeIds:undefined;
    const hasAudioHighlight=Boolean(audioActiveIds&&audioActiveIds.size>0);
    if(!this.infinite&&!overlay&&!preview&&!polygon?.length&&!hasSearchOnPage&&!drawingConnector&&!hasCursorVisual&&!hasRectLasso&&!hasExcerptRect&&!hasGuides&&!hasLaser&&!hasZoomBox&&!hasAudioHighlight){
      this.eraserCursorRects?.delete(s);this.penPreviewRects?.delete(s);
      if(s.ui.parentElement!==s.sheet)s.sheet.appendChild(s.ui);
      Object.assign(s.ui.style,{position:'absolute',left:'0',top:'0',right:'',bottom:'',width:'100%',height:'100%',zIndex:''});
      if(s.ui.width!==1)s.ui.width=1;if(s.ui.height!==1)s.ui.height=1;
      return;
    }
    let offsetX=0,offsetY=0,overlayMargin=0;
    if(overlay){
      if(s.ui.parentElement!==this.stage)this.stage.appendChild(s.ui);
      const sheet=s.sheet.getBoundingClientRect(),stage=this.stage.getBoundingClientRect();offsetX=sheet.left-stage.left-this.stage.clientLeft;offsetY=sheet.top-stage.top-this.stage.clientTop;
      overlayMargin=56;
      const cssW=sheet.width+overlayMargin*2,cssH=sheet.height+overlayMargin*2;
      Object.assign(s.ui.style,{position:'absolute',left:`${this.stage.scrollLeft+offsetX-overlayMargin}px`,top:`${this.stage.scrollTop+offsetY-overlayMargin}px`,right:'auto',bottom:'auto',width:`${cssW}px`,height:`${cssH}px`,zIndex:'5'});
      const w=Math.round(cssW*ratio),h=Math.round(cssH*ratio);if(s.ui.width!==w||s.ui.height!==h){s.ui.width=w;s.ui.height=h;this.eraserCursorRects?.delete(s);this.penPreviewRects?.delete(s);}
    }else{
      if(s.ui.parentElement!==s.sheet)s.sheet.appendChild(s.ui);
      Object.assign(s.ui.style,{position:'absolute',left:'0',top:'0',right:'',bottom:'',width:'100%',height:'100%',zIndex:''});
      if(s.ui.width!==s.ink.width||s.ui.height!==s.ink.height){s.ui.width=s.ink.width;s.ui.height=s.ink.height;this.eraserCursorRects?.delete(s);this.penPreviewRects?.delete(s);}
    }
    const ctx=s.ui.getContext('2d')!;
    const setWorldTransform=()=>{
      if(this.infinite&&view){
        ctx.setTransform(ratio,0,0,ratio,0,0);ctx.translate(view.w/2,view.h/2);ctx.scale(this.camera.zoom,this.camera.zoom);ctx.translate(-this.camera.x,-this.camera.y);
      }else{
        ctx.setTransform(ratio,0,0,ratio,0,0);ctx.translate(overlayMargin||offsetX,overlayMargin||offsetY);ctx.scale(this.zoom,this.zoom);
      }
    };
    const eraserRadius=this.gesture?.tool==='eraser'?(this.gesture.eraseRadius??this.effectiveEraserRadius()):this.effectiveEraserRadius();
    if(!this.reading&&(this.gesture?.tool==='eraser'||!this.gesture&&['pen','eraser'].includes(this.tool))&&!(s.page===this.page&&this.selection.size>0)&&!preview&&!polygon&&!this.laserTrail&&!hasSearchOnPage&&!this.activeGuides?.length&&!drawingConnector&&!hasZoomBox&&!hasAudioHighlight){
      cursor??=this.hover?.surface===s?this.hover.point:undefined;
      const oldPen=this.penPreviewRects?.get(s);this.penPreviewRects?.delete(s);
      const old=this.eraserCursorRects?.get(s),visualRadius=(this.gesture?.tool??this.tool)==='eraser'?eraserRadius:Math.max(this.width/2,2/this.zoom);
      let current:{x:number;y:number;w:number;h:number}|undefined;
      if(cursor){
        if(this.infinite&&view){
          const [sx,sy]=worldToScreen(cursor[0],cursor[1],this.camera,view),pad=(visualRadius*this.camera.zoom+4)*ratio;
          current={x:sx*ratio-pad,y:sy*ratio-pad,w:pad*2,h:pad*2};
        }else{
          const pixelScale=ratio*this.zoom,pad=(visualRadius+4/this.zoom)*pixelScale;
          current={x:cursor[0]*pixelScale-pad,y:cursor[1]*pixelScale-pad,w:pad*2,h:pad*2};
        }
      }
      ctx.setTransform(1,0,0,1,0,0);
      if(!old)ctx.clearRect(0,0,s.ui.width,s.ui.height);
      else{if(oldPen)ctx.clearRect(oldPen.x,oldPen.y,oldPen.w,oldPen.h);ctx.clearRect(old.x,old.y,old.w,old.h);if(current)ctx.clearRect(current.x,current.y,current.w,current.h);}
      (this.eraserCursorRects??=new WeakMap()).set(s,current??{x:0,y:0,w:0,h:0});
      if(current&&cursor){setWorldTransform();ctx.strokeStyle=muted;ctx.lineWidth=1/this.zoom;ctx.beginPath();ctx.arc(cursor[0],cursor[1],visualRadius,0,Math.PI*2);ctx.stroke();ctx.strokeStyle=background;ctx.lineWidth=.5/this.zoom;ctx.stroke();}
      return;
    }
    if(preview&&preview.kind==='stroke'&&this.gesture?.tool==='pen'&&!this.gesture.snapped&&!overlay&&!(s.page.id===this.page.id&&this.selection.size>0)&&!polygon?.length&&!hasSearchOnPage&&!drawingConnector&&!hasRectLasso&&!hasExcerptRect&&!hasGuides&&!hasLaser&&!hasZoomBox&&!hasAudioHighlight){
      const pad=Math.max((preview.width??this.width)*3,6/Math.max(0.1,this.zoom))+4;
      let minX=preview.x-pad,minY=preview.y-pad,maxX=preview.x+preview.w+pad,maxY=preview.y+preview.h+pad;
      const showPenCursor=Boolean(effectiveCursor&&!this.reading&&this.tool!=='hand');
      if(showPenCursor&&effectiveCursor){
        const cr=Math.max(this.width/2,2/this.zoom)+4/Math.max(0.1,this.zoom);
        minX=Math.min(minX,effectiveCursor[0]-cr);minY=Math.min(minY,effectiveCursor[1]-cr);
        maxX=Math.max(maxX,effectiveCursor[0]+cr);maxY=Math.max(maxY,effectiveCursor[1]+cr);
      }
      let px0:number,py0:number,px1:number,py1:number;
      if(this.infinite&&view){
        const[sx0,sy0]=worldToScreen(minX,minY,this.camera,view),[sx1,sy1]=worldToScreen(maxX,maxY,this.camera,view);
        px0=Math.min(sx0,sx1)*ratio;py0=Math.min(sy0,sy1)*ratio;px1=Math.max(sx0,sx1)*ratio;py1=Math.max(sy0,sy1)*ratio;
      }else{
        const pixelScale=ratio*this.zoom;
        px0=minX*pixelScale;py0=minY*pixelScale;px1=maxX*pixelScale;py1=maxY*pixelScale;
      }
      const cx0=Math.max(0,Math.floor(px0)-4),cy0=Math.max(0,Math.floor(py0)-4);
      const cx1=Math.min(s.ui.width,Math.ceil(px1)+4),cy1=Math.min(s.ui.height,Math.ceil(py1)+4);
      const curr={x:cx0,y:cy0,w:Math.max(0,cx1-cx0),h:Math.max(0,cy1-cy0)};
      const prevPen=this.penPreviewRects?.get(s);
      this.eraserCursorRects?.delete(s);
      ctx.setTransform(1,0,0,1,0,0);
      if(prevPen)ctx.clearRect(prevPen.x,prevPen.y,prevPen.w,prevPen.h);
      else ctx.clearRect(0,0,s.ui.width,s.ui.height);
      (this.penPreviewRects??=new WeakMap()).set(s,curr);
      setWorldTransform();
      this.renderer.draw(ctx,preview);
      if(showPenCursor&&effectiveCursor){
        const radius=Math.max(this.width/2,2/this.zoom);
        ctx.save();ctx.strokeStyle=muted;ctx.lineWidth=1/this.zoom;ctx.beginPath();ctx.arc(effectiveCursor[0],effectiveCursor[1],radius,0,Math.PI*2);ctx.stroke();ctx.strokeStyle=background;ctx.lineWidth=.5/this.zoom;ctx.stroke();ctx.restore();
      }
      return;
    }
    this.eraserCursorRects?.delete(s);this.penPreviewRects?.delete(s);ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,s.ui.width,s.ui.height);setWorldTransform();
    if(pageSearchMatches?.length)drawSearchHighlights(ctx,pageSearchMatches,this.pdfSearch!.getActiveIndexOnPage(s.page.id),s.page.id,this.zoom);
    if(hasAudioHighlight&&audioActiveIds){
      ctx.save();ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=2/this.zoom;
      for(const o of s.page.items){
        if(!audioActiveIds.has(o.id))continue;
        const b=itemAABB(o,4);
        ctx.globalAlpha=0.14;ctx.fillRect(b.x,b.y,b.w,b.h);
        ctx.globalAlpha=0.85;ctx.strokeRect(b.x,b.y,b.w,b.h);
      }
      ctx.restore();
    }
    if(hasZoomBox&&this.zoomBoxRect){
      const zr=this.zoomBoxRect;
      ctx.save();ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=2/this.zoom;ctx.globalAlpha=0.1;ctx.fillRect(zr.x,zr.y,zr.w,zr.h);ctx.globalAlpha=0.9;ctx.strokeRect(zr.x,zr.y,zr.w,zr.h);ctx.restore();
    }
    if(preview)this.renderer.draw(ctx,preview);
    if(drawingConnector){
      const anchorCursor=cursor??this.gesture?.last??this.hover?.point;
      const exclude=preview?new Set([preview.id]):undefined;
      const nearest=anchorCursor?findNearestAnchor([anchorCursor[0],anchorCursor[1]],s.page.items,18/this.zoom,exclude,s.page,Boolean(this.plugin.settings.showResolved)):null;
      const radius=220/Math.max(0.1,this.zoom);
      ctx.save();
      for(const o of s.page.items){
        if(!isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))||(preview&&o.id===preview.id))continue;
        const connectable=o.kind==='shape'?Boolean(o.shape&&CONNECTABLE_SHAPES.has(o.shape)):CONNECTABLE_SHAPES.has(o.kind);
        if(!connectable)continue;
        const b=itemAABB(o,0);
        const nearCursor=anchorCursor&&(anchorCursor[0]>=b.x-radius&&anchorCursor[0]<=b.x+b.w+radius&&anchorCursor[1]>=b.y-radius&&anchorCursor[1]<=b.y+b.h+radius);
        const nearStart=this.gesture?.start&&(this.gesture.start[0]>=b.x-radius&&this.gesture.start[0]<=b.x+b.w+radius&&this.gesture.start[1]>=b.y-radius&&this.gesture.start[1]<=b.y+b.h+radius);
        if(!nearCursor&&!nearStart)continue;
        for(const a of getShapeAnchors(o)){
          const activeAnchor=nearest&&nearest.item.id===o.id&&nearest.anchor===a.anchor;
          ctx.beginPath();
          ctx.arc(a.x,a.y,(activeAnchor?5.5:3.5)/this.zoom,0,Math.PI*2);
          ctx.globalAlpha=activeAnchor?0.95:0.7;
          ctx.fillStyle=activeAnchor?accent:background;
          ctx.fill();
          ctx.lineWidth=1.5/this.zoom;
          ctx.strokeStyle=accent;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if(!this.infinite&&this.gesture?.mode==='move'&&this.gesture.surface===s&&this.surfaces.length>1&&this.gesture.original?.length){
      const movingIds=new Set(this.gesture.original.map(o=>o.id));
      for(const o of s.page.items){
        if(!movingIds.has(o.id))continue;
        if((o.id!==this.inlineEditingId||o.kind==='shape')&&isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))){
          const img=o.resource?(s.images?.get(o.resource)??this.renderer.cachedImage(o.resource)):undefined;
          this.renderer.draw(ctx,o,img,this.itemEffectiveScale(o,s.page));
        }
      }
    }
    if(s.page.id===this.page.id&&this.selection.size){
      const f=this.selectionFrame();
      if(f){
        ctx.save();
        ctx.translate(f.cx,f.cy);ctx.rotate(f.angle);
        ctx.strokeStyle=accent;ctx.lineWidth=1.5/this.zoom;ctx.setLineDash([5/this.zoom,4/this.zoom]);
        ctx.strokeRect(-f.w/2,-f.h/2,f.w,f.h);
        ctx.setLineDash([]);
        const hs=9/this.zoom,showEdges=f.w>26/this.zoom&&f.h>26/this.zoom;
        ctx.fillStyle=background;
        for(const h of this.selectionHandles(f)){
          if(h.dir.length===1&&!showEdges)continue;
          const sz=h.dir.length===2?hs:hs*0.8;
          ctx.fillRect(h.x-sz/2,h.y-sz/2,sz,sz);
          ctx.strokeRect(h.x-sz/2,h.y-sz/2,sz,sz);
        }
        const y=-f.h/2-28/this.zoom;
        ctx.beginPath();ctx.moveTo(0,-f.h/2);ctx.lineTo(0,y+11/this.zoom);ctx.stroke();
        ctx.beginPath();ctx.arc(0,y,11/this.zoom,0,Math.PI*2);ctx.fill();ctx.stroke();
        ctx.save();ctx.translate(-8/this.zoom,y-8/this.zoom);ctx.scale(16/256/this.zoom,16/256/this.zoom);ctx.fillStyle=accent;ctx.fill(new Path2D(ICONS.rotate));ctx.restore();
        // Live dimension / angle HUD while resizing or rotating
        if(this.gesture&&(this.gesture.mode==='resize'||this.gesture.mode==='rotate')){
          const hudText=this.gesture.mode==='rotate'?`${Math.round(((f.angle*180/Math.PI)%360+360)%360)}°`:`${Math.round(f.w)} × ${Math.round(f.h)}`;
          ctx.save();ctx.rotate(-f.angle);
          ctx.font=`600 ${11/this.zoom}px system-ui, sans-serif`;
          const tw=ctx.measureText(hudText).width,padX=6/this.zoom,bh=18/this.zoom;
          const bx=-tw/2-padX,by=f.h/2+10/this.zoom;
          ctx.fillStyle=accent;ctx.fillRect(bx,by,tw+padX*2,bh);
          ctx.fillStyle='#ffffff';ctx.textBaseline='middle';ctx.fillText(hudText,-tw/2,by+bh/2);
          ctx.restore();
        }
        ctx.restore();
      }
    }
    if(this.activeGuides?.length&&s.page.id===this.page.id){
      ctx.save();ctx.strokeStyle=accent;ctx.lineWidth=1/this.zoom;ctx.setLineDash([4/this.zoom,3/this.zoom]);ctx.beginPath();
      for(const guide of this.activeGuides){if(guide.orientation==='vertical'){ctx.moveTo(guide.pos,guide.start);ctx.lineTo(guide.pos,guide.end);}else{ctx.moveTo(guide.start,guide.pos);ctx.lineTo(guide.end,guide.pos);}}
      ctx.stroke();ctx.restore();
    }
    if(this.gesture?.tool==='lasso'&&!this.gesture.mode&&(this.lassoMode??'lasso')==='rect'&&this.gesture.surface===s){
      const rx=Math.min(this.gesture.start[0],this.gesture.last[0]),ry=Math.min(this.gesture.start[1],this.gesture.last[1]);
      const rw=Math.abs(this.gesture.last[0]-this.gesture.start[0]),rh=Math.abs(this.gesture.last[1]-this.gesture.start[1]);
      ctx.save();ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=1.5/this.zoom;ctx.setLineDash([5/this.zoom,4/this.zoom]);ctx.globalAlpha=0.1;ctx.fillRect(rx,ry,rw,rh);ctx.globalAlpha=1;ctx.strokeRect(rx,ry,rw,rh);ctx.restore();
    }
    if(hasExcerptRect&&this.gesture){
      const rx=Math.min(this.gesture.start[0],this.gesture.last[0]),ry=Math.min(this.gesture.start[1],this.gesture.last[1]);
      const rw=Math.abs(this.gesture.last[0]-this.gesture.start[0]),rh=Math.abs(this.gesture.last[1]-this.gesture.start[1]);
      ctx.save();
      ctx.fillStyle='rgba(0,0,0,0.22)';
      ctx.beginPath();ctx.rect(0,0,s.page.width,s.page.height);ctx.rect(rx,ry,rw,rh);ctx.fill('evenodd');
      ctx.strokeStyle=accent;ctx.lineWidth=2/this.zoom;ctx.setLineDash([6/this.zoom,3/this.zoom]);ctx.strokeRect(rx,ry,rw,rh);
      ctx.restore();
    }
    if(polygon?.length){ctx.beginPath();ctx.moveTo(polygon[0][0],polygon[0][1]);for(const p of polygon)ctx.lineTo(p[0],p[1]);ctx.strokeStyle=accent;ctx.lineWidth=1.5/this.zoom;ctx.setLineDash([5/this.zoom,4/this.zoom]);ctx.stroke();ctx.setLineDash([]);}
    cursor??=this.hover?.surface===s?this.hover.point:undefined;
    if(cursor&&!this.reading&&this.tool!=='hand'){
      const tool=this.gesture?.tool??this.tool,x=cursor[0],y=cursor[1];ctx.save();ctx.strokeStyle=muted;ctx.lineWidth=1/this.zoom;
      if(tool==='eraser'||tool==='pen'){const radius=tool==='eraser'?eraserRadius:Math.max(this.width/2,2/this.zoom);ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.stroke();ctx.strokeStyle=background;ctx.lineWidth=.5/this.zoom;ctx.stroke();}
      else if(tool==='tape'&&!this.gesture){ctx.globalAlpha=.45;ctx.fillStyle=this.tapeColor;ctx.fillRect(x,y-12,80,24);ctx.globalAlpha=1;ctx.setLineDash([3/this.zoom,3/this.zoom]);ctx.strokeRect(x,y-12,80,24);}
      else if(tool==='sticky'){this.renderer.draw(ctx,{...item('sticky',x,y,220,140,'#292929'),backgroundColor:this.stickyColor,text:'输入便签文字',fontSize:18,opacity:.6});}
      else if(tool==='laser'&&!this.gesture){ctx.fillStyle=accent;ctx.beginPath();ctx.arc(x,y,5/this.zoom,0,Math.PI*2);ctx.fill();}
      else if(!this.gesture&&tool!=='lasso'){const path=tool==='shape'?(this.automaticShape?SHAPE_ICONS.auto:SHAPE_ICONS[this.shape==='polygon'?'triangle':this.shape==='polyline'?'line':this.shape]):ICONS[tool as keyof typeof ICONS];if(path){ctx.translate(x+5/this.zoom,y+5/this.zoom);ctx.scale(24/256/this.zoom,24/256/this.zoom);ctx.fillStyle=muted;ctx.fill(new Path2D(path));}}
      ctx.restore();
    }
    if(this.laserTrail?.surface===s){const trail=this.laserTrail,points=trail.points;ctx.save();ctx.globalAlpha=trail.releasedAt===undefined?1:Math.max(0,1-(performance.now()-trail.releasedAt)/1000);ctx.strokeStyle=accent;ctx.fillStyle=accent;ctx.lineWidth=3/this.zoom;ctx.lineCap='round';ctx.lineJoin='round';ctx.shadowColor=accent;ctx.shadowBlur=10/this.zoom;if(this.laserMode==='line'){ctx.beginPath();for(const p of points){if(p.start)ctx.moveTo(p.point[0],p.point[1]);else ctx.lineTo(p.point[0],p.point[1]);}ctx.stroke();}const dots=this.laserMode==='dot'?points:points.filter((p,i)=>i===points.length-1||points[i+1].start);for(const p of dots){ctx.beginPath();ctx.arc(p.point[0],p.point[1],5/this.zoom,0,Math.PI*2);ctx.fill();}ctx.restore();}
  }
  private laserPoint(surface:Surface,point:Point,start=false){
    this.laserTrail=extendLaserTrail(this.laserTrail,surface,point,start,this.laserMode==='dot',performance.now());
    this.animateLaser();
  }
  private animateLaser(){
    if(this.laserFrame!==undefined)return;
    const tick=()=>{const trail=this.laserTrail;if(!trail||!trail.surface.ui.isConnected||this.closed){this.laserTrail=undefined;this.laserFrame=undefined;return;}if(trail.releasedAt!==undefined&&performance.now()-trail.releasedAt>=1000){this.laserTrail=undefined;this.laserFrame=undefined;this.paintUI(trail.surface);return;}this.paintUI(trail.surface);this.laserFrame=trail.releasedAt!==undefined?requestAnimationFrame(tick):undefined;};
    this.laserFrame=requestAnimationFrame(tick);
  }
  private pointWithRect(e:{clientX:number;clientY:number;pressure?:number;pointerType?:string},s:Surface,r:{left:number;top:number;width:number;height:number}):Point{
    const p=mapPointerPressure(e.pressure,e.pointerType,this.plugin.settings.pressure);
    if(this.infinite){
      const [wx,wy]=screenToWorld(e.clientX-r.left,e.clientY-r.top,this.camera,{w:r.width||this.stageSize().w,h:r.height||this.stageSize().h});
      return[wx,wy,p];
    }
    return[(e.clientX-r.left)*s.page.width/r.width,(e.clientY-r.top)*s.page.height/r.height,p];
  }
  private point(e:{clientX:number;clientY:number;pressure?:number;pointerType?:string},s:Surface):Point{
    return this.pointWithRect(e,s,s.sheet.getBoundingClientRect());
  }
  private activate(s:Surface){if(s.page.id===this.page.id)return;const previous=this.surfaces.find(v=>v.page===this.page),hadSelection=this.selection.size>0;this.index=this.book.pages.indexOf(s.page);this.selection.clear();this.zoomBox?.syncPage();if(this.rulerState?.visible)this.mountRulerOverlay();if(this.reviewSession?.active)this.updateReviewBar();if(hadSelection&&previous?.visible)this.paintUI(previous);this.drawSidebar();this.drawFooter();this.updateSelectionBar();this.surfaces.forEach(v=>v.sheet.toggleClass('is-active',v===s));}
  private startPanInertia(){
    this.stopPanInertia();
    let {vx,vy}=this.panVelocity;
    const speed=Math.hypot(vx,vy);
    if(speed<0.15)return;
    if(speed>6){const s=6/speed;vx*=s;vy*=s;}
    let last=performance.now();
    const tick=(now:number)=>{
      const dt=Math.min(32,Math.max(4,now-last));
      last=now;
      const decay=Math.pow(0.92,dt/16);
      vx*=decay;vy*=decay;
      if(Math.hypot(vx,vy)<0.04||this.closed||!this.stage?.isConnected){
        this.panInertiaFrame=undefined;
        if(this.infinite)this.persistViewport();
        return;
      }
      const dx=vx*dt,dy=vy*dt;
      if(this.infinite){
        this.setInfiniteCamera({...this.camera,x:this.camera.x-dx/this.camera.zoom,y:this.camera.y-dy/this.camera.zoom});
      }else{
        const prevL=this.stage.scrollLeft,prevT=this.stage.scrollTop;
        this.stage.scrollLeft-=dx;this.stage.scrollTop-=dy;
        if(this.stage.scrollLeft===prevL&&this.stage.scrollTop===prevT){this.panInertiaFrame=undefined;return;}
      }
      this.panInertiaFrame=requestAnimationFrame(tick);
    };
    this.panInertiaFrame=requestAnimationFrame(tick);
  }
  private maybeRunTouchTap():boolean{
    const tap=this.touchTap;
    this.touchTap=undefined;
    if(!tap||this.reading||this.plugin.settings.touchUndoRedo===false)return false;
    if(tap.moved||performance.now()-tap.startTime>360)return false;
    if(tap.maxFingers===2){
      if(this.undoStack.length){void this.run(()=>this.undo());new Notice('双指撤销',1200);}
      return true;
    }
    if(tap.maxFingers===3){
      if(this.redoStack.length){void this.run(()=>this.redo());new Notice('三指重做',1200);}
      return true;
    }
    return false;
  }
  private startPinchFromTouches(){
    if(this.touches.size!==2)return;
    const[a,b]=[...this.touches.values()];
    const dist=Math.hypot(a.x-b.x,a.y-b.y);
    if(this.infinite){
      const r=this.stage.getBoundingClientRect();
      this.infinitePinch={distance:dist,camera:{...this.camera},mid:[(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top]};
    }else{
      this.pinch={distance:dist,zoom:this.zoom,cx:(a.x+b.x)/2,cy:(a.y+b.y)/2};
    }
  }
  private cleanupLostTouch(pointerId:number){
    if(!this.touches.has(pointerId))return;
    const wasPinching=this.touchPinching,nonInkTouch=!this.fingerInk||this.reading||this.tool==='hand';
    this.touches.delete(pointerId);
    if(this.touches.size<2){this.pinch=undefined;this.infinitePinch=undefined;}
    if(!this.touches.size){
      this.touchPinching=false;
      this.touchTap=undefined;
      if((wasPinching||nonInkTouch)&&(!this.gesture||this.gesture.pointer!==pointerId)){
        if(this.infinite){this.persistViewport();this.drawFooter();}
        else if(wasPinching){
          const prevLeft=this.stage?.scrollLeft??0,prevTop=this.stage?.scrollTop??0;
          this.drawPages();
          if(this.stage){this.stage.scrollLeft=prevLeft;this.stage.scrollTop=prevTop;}
          this.drawFooter();
        }
      }
    }
  }
  private pendingPinchRedraw=false;
  private pointerDown(e:PointerEvent,s:Surface){
    if(!this.valid||e.pointerType==='pen'&&!this.plugin.settings.penEnabled)return;
    this.stopPanInertia();
    rememberAnchor(null);
    this.lastPointerType=e.pointerType;
    if(e.pointerType==='pen'){
      if(this.touchPinching&&!this.infinite)this.pendingPinchRedraw=true;
      this.lastPen=Date.now();this.touches.clear();this.touchTap=undefined;this.pinch=undefined;this.infinitePinch=undefined;this.touchPinching=false;
    }
    const touchPinchCandidate=e.pointerType==='touch'&&this.fingerInk&&!this.reading&&this.tool!=='hand'&&this.gesture?.pointerType==='touch';
    if(e.pointerType==='touch'&&(Date.now()-this.lastPen<700||!touchPinchCandidate&&this.gesture?.pointer!==undefined&&this.gesture.tool!=='hand'))return;
    const textPlacement=!this.reading&&(this.tool==='sticky'||this.tool==='text');
    e.preventDefault();s.ui.setPointerCapture(e.pointerId);this.activate(s);if(!textPlacement)this.root.focus({preventScroll:true});
    if(e.button===1||(e.buttons&4)!==0||this.spacePanning&&e.button===0){
      this.middlePan={pointerId:e.pointerId,lastX:e.clientX,lastY:e.clientY};s.sheet.addClass('is-panning');return;
    }
    if(e.pointerType==='touch'){
      const now=performance.now();
      if(!this.touches.size){
        this.touchTap={startTime:now,maxFingers:1,moved:false,starts:new Map([[e.pointerId,{x:e.clientX,y:e.clientY}]])};
      }else if(this.touchTap){
        this.touchTap.starts.set(e.pointerId,{x:e.clientX,y:e.clientY});
        this.touchTap.maxFingers=Math.max(this.touchTap.maxFingers,this.touches.size+1);
        if(now-this.touchTap.startTime>280)this.touchTap.moved=true;
      }
      this.panVelocity={vx:0,vy:0,lastTime:now};
      if(!this.fingerInk||this.reading||this.tool==='hand'){
        this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(this.touches.size===2){this.touchPinching=true;this.startPinchFromTouches();}
        else if(this.touches.size>=3){this.pinch=undefined;this.infinitePinch=undefined;}
        return;
      }
      this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(this.touches.size===2){
        if(this.gesture?.pointerType==='touch'){
          if(!isIncipientTouchGesture(this.gesture,this.zoom)){this.touches.delete(e.pointerId);return;}
          this.finishGesture(false);
        }
        this.touchPinching=true;
        this.startPinchFromTouches();
        return;
      }
      if(this.touches.size>2||this.touchPinching){this.pinch=undefined;this.infinitePinch=undefined;return;}
    }
    if(this.gesture){
      const previous=this.gesture;
      if(previous.tool==='eraser'&&previous.ending&&!previous.finalized){
        previous.finalized=true;this.gesture=undefined;
        if(previous.edited)this.changed(previous.before);
        // Bug #5: Restore previous tool when taking over an ending eraser gesture so next stroke isn't stuck on eraser.
        if(previous.penHoldBefore&&previous.penHoldBefore!=='eraser'){
          this.penHoldFired=false;this.penEraserBefore=undefined;
          if(this.tool==='eraser')this.setTool(previous.penHoldBefore);
        }else if(this.plugin.settings.eraserAutoPrevious&&this.tool==='eraser'){
          this.setTool(this.previousTool);
        }
      }else if(previous.pointerType===e.pointerType)return;
      else this.finishGesture(true);
    }
    const pt=this.point(e,s);let tool=this.reading?'hand':this.tool;if(e.pointerType==='pen'&&(e.button===5||(e.buttons&32)!==0||e.button===2))tool='eraser';
    if(s.ui.parentElement===this.stage){
      const rect=s.sheet.getBoundingClientRect(),inside=e.clientX>=rect.left&&e.clientX<=rect.right&&e.clientY>=rect.top&&e.clientY<=rect.bottom;
      if(!inside){
        const frame=tool==='lasso'?this.selectionFrame():null;
        if(!frame||!this.selectionHitDetail(pt,frame)){
          if(s.ui.hasPointerCapture(e.pointerId))s.ui.releasePointerCapture(e.pointerId);
          return;
        }
      }
    }
    if(this.sampleColor){
      this.sampleColor=false;
      const hitItem=[...sortItemsByLayer(s.page.items,s.page)].reverse().find(o=>isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))&&contains(o,pt[0],pt[1],6));
      if(hitItem&&(hitItem.kind==='stroke'||hitItem.kind==='shape'||hitItem.kind==='text'||hitItem.kind==='formula')){
        this.chooseColor(hitItem.color);
        if(hitItem.kind==='stroke'&&hitItem.pen){
          this.setPen(hitItem.pen,false);
          if(hitItem.width)this.setPenWidth(hitItem.width,false);
          if(hitItem.strokeStyle)this.ink.style=hitItem.strokeStyle;
          void this.plugin.saveSettings();
          this.setTool('pen');
          new Notice(`已吸取笔刷样式（${hitItem.color} · ${Math.round((hitItem.width??this.width)*10)/10}px）`);
        }else{
          this.drawContext();
          new Notice(`已吸取颜色 ${hitItem.color}`);
        }
        return;
      }
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d')!;
      if(this.infinite){const r=s.sheet.getBoundingClientRect(),sx=(e.clientX-r.left)*s.bg.width/Math.max(1,r.width),sy=(e.clientY-r.top)*s.bg.height/Math.max(1,r.height);for(const layer of[s.bg,s.ink])ctx.drawImage(layer,sx,sy,1,1,0,0,1,1);}
      else{for(const layer of[s.bg,s.ink])ctx.drawImage(layer,pt[0]*layer.width/s.page.width,pt[1]*layer.height/s.page.height,1,1,0,0,1,1);}
      const c=ctx.getImageData(0,0,1,1).data;const sampled='#'+[c[0],c[1],c[2]].map(n=>n.toString(16).padStart(2,'0')).join('');
      this.chooseColor(sampled);this.drawContext();new Notice(`已吸取颜色 ${sampled}`);return;
    }
    const frame=tool==='lasso'?this.selectionFrame():null,hitDetail=frame?this.selectionHitDetail(pt,frame):undefined,selectionHit=hitDetail?.mode;
    // Allow direct dragging of the Zoom Box frame on the main canvas when hand tool or empty lasso area is dragged.
    if(!this.infinite&&this.zoomBox?.isOpen()&&this.zoomBoxRect&&(tool==='hand'||(tool==='lasso'&&!selectionHit))){
      const zr=this.zoomBoxRect;
      if(pt[0]>=zr.x&&pt[0]<=zr.x+zr.w&&pt[1]>=zr.y&&pt[1]<=zr.y+zr.h){
        this.gesture={pointer:e.pointerId,pointerType:e.pointerType,surface:s,tool:'hand',points:[pt],start:pt,last:pt,zoomBoxDrag:{startRect:{...zr}}};
        return;
      }
    }
    const tape=[...sortItemsByLayer(s.page.items,s.page)].reverse().find(o=>o.kind==='tape'&&isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))&&contains(o,pt[0],pt[1]));
    if(tape&&(this.reviewSession?.active||(['hand','lasso'].includes(tool)&&!selectionHit))){
      if(this.reviewSession?.active){
        tape.revealed=!tape.revealed;
        this.reviewSession.scheduleAutoRehide(tape,()=>{this.repaint();this.updateReviewBar();});
        this.repaint();this.updateReviewBar();
        return;
      }
      const before=this.snapshot();tape.revealed=!tape.revealed;this.changed(before);this.repaint();return;
    }
    if(!['hand','laser','lasso','excerpt'].includes(tool)){
      const writable=isActiveLayerWritable(s.page);
      if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}
    }else if(s.page.locked&&!['hand','laser','excerpt'].includes(tool)){new Notice('页面已锁定，请在更多中解锁');return;}
    if(this.reading){const o=[...sortItemsByLayer(s.page.items,s.page)].reverse().find(o=>o.kind==='link'&&isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved))&&contains(o,pt[0],pt[1]));if(o){void this.run(()=>this.openLink(o.target??''));return;}}
    if(['text','link','table','formula'].includes(tool)){void this.run(()=>this.insertObject(tool as 'text'|'link'|'table'|'formula',pt));return;}
    const before=(tool==='eraser'||(tool==='lasso'&&frame&&hitDetail))?this.snapshot():undefined;
    let startPt=pt;
    let rulerEdge:'top'|'bottom'|undefined;
    let rulerStartAlong:number|undefined;
    if(tool==='pen'&&!this.infinite&&this.rulerState?.visible){
      const snap=snapPointToRuler(pt,this.rulerState,20/Math.max(0.2,this.zoom));
      if(snap.snapped){startPt=[snap.point[0],snap.point[1],pt[2]];rulerEdge=snap.edge;rulerStartAlong=snap.along;this.rulerOverlay?.setMeasure(0);}
    }
    const g:Gesture={pointer:e.pointerId,pointerType:e.pointerType,surface:s,tool,points:[startPt],start:startPt,last:startPt,lastMoved:performance.now(),before,eraseSession:tool==='eraser'?uid():undefined,eraseRadius:tool==='eraser'?this.effectiveEraserRadius():undefined,erasedStrokes:tool==='eraser'?new Set():undefined,eraseOutlines:tool==='eraser'?new Map():undefined,panX:e.clientX,panY:e.clientY,shiftKey:e.shiftKey,rulerEdge,rulerStartAlong,audioStartMs:this.audioRecording?.elapsedMs()};
    this.gesture=g;
    if(tool==='hand')s.sheet.addClass('is-panning');
    if(tool==='lasso'){
      if(frame&&hitDetail){
        g.mode=hitDetail.mode;g.resizeHandle=hitDetail.handle;g.frame=frame;
        g.original=clone(this.page.items.filter(o=>this.selection.has(o.id)&&!isItemLockedOnPage(o,this.page)));
        if(g.mode==='move'&&g.original.length){
          let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
          const movingIds=new Set<string>();
          for(const o of g.original){
            movingIds.add(o.id);
            const b=itemAABB(o,0);
            if(b.x<minX)minX=b.x;if(b.y<minY)minY=b.y;
            if(b.x+b.w>maxX)maxX=b.x+b.w;if(b.y+b.h>maxY)maxY=b.y+b.h;
          }
          g.moveOrigBounds={x:minX,y:minY,w:maxX-minX,h:maxY-minY};
          const cullRect=this.infinite?visibleWorldRect(this.camera,this.stageSize(),400):undefined;
          const snapBounds:Rect[]=[];
          for(const o of s.page.items){
            if(movingIds.has(o.id)||!isItemVisibleOnPage(o,s.page,Boolean(this.plugin.settings.showResolved)))continue;
            const b=itemAABB(o,0);
            if(cullRect&&!rectsIntersect(b,cullRect))continue;
            snapBounds.push(b);
          }
          g.moveSnapBounds=snapBounds;
        }
      }
      else this.paintUI(s);
    }
    if(tool==='pen')this.paintUI(s,this.inkStrokePreview(g.points,s.page));
    if(tool==='eraser'){this.queueErase(g,pt,pt);this.paintUI(s,undefined,undefined,pt);}
    if(tool==='laser')this.laserPoint(s,pt,true);
    if(e.pointerType==='pen'&&['pen','shape'].includes(tool)&&!rulerEdge)this.startPenHold(pt);
  }
  private startPenHold(pt:Point){
    this.cancelPenHold();
    const start:Point=[pt[0],pt[1],pt[2]];
    this.penHoldStart=start;this.penHoldFired=false;
    this.penHoldTimer=window.setTimeout(()=>{
      this.penHoldTimer=undefined;
      const g=this.gesture,from=this.penHoldStart;
      if(!g||!from||g.ending)return;
      if(Math.hypot(g.last[0]-from[0],g.last[1]-from[1])>8/this.zoom)return;
      if(this.shapeTimer!==undefined){window.clearTimeout(this.shapeTimer);this.shapeTimer=undefined;}
      g.before??=this.snapshot();
      g.snapped=undefined;g.snappedBase=undefined;g.holdPoint=undefined;
      g.penHoldBefore=this.tool;
      this.penHoldStart=undefined;
      this.penHoldFired=true;
      this.penEraserBefore=this.tool;
      // 把当前这一笔原地转为橡皮擦手势，抬笔前即可直接擦除
      g.tool='eraser';g.points=[from];g.start=from;g.last=from;
      g.eraseSession=uid();g.eraseRadius=this.effectiveEraserRadius();g.erasedStrokes=new Set();g.eraseOutlines=new Map();g.eraseQueue=[];g.edited=false;
      this.tool='eraser';this.reading=false;
      for(const[t,b]of this.penButtons){b.toggleClass('is-active',t==='eraser');b.setAttribute('aria-pressed',String(t==='eraser'));}
      this.drawContext();this.drawFooter();
      this.queueErase(g,from,from);
      this.paintUI(g.surface,undefined,undefined,from);
      new Notice('已切换为橡皮擦，抬笔后自动恢复');
    },700);
  }
  private cancelPenHold(){if(this.penHoldTimer!==undefined){window.clearTimeout(this.penHoldTimer);this.penHoldTimer=undefined;}this.penHoldStart=undefined;}
  private pointerMove(e:PointerEvent,s:Surface){
    if(e.pointerType==='pen')this.lastPen=Date.now();
    if(this.middlePan?.pointerId===e.pointerId){
      e.preventDefault();
      const dx=e.clientX-this.middlePan.lastX,dy=e.clientY-this.middlePan.lastY;
      this.middlePan.lastX=e.clientX;this.middlePan.lastY=e.clientY;
      if(this.infinite)this.setInfiniteCamera({...this.camera,x:this.camera.x-dx/this.camera.zoom,y:this.camera.y-dy/this.camera.zoom});
      else if(this.stage){this.stage.scrollLeft-=dx;this.stage.scrollTop-=dy;}
      return;
    }
    let sRect:{left:number;top:number;width:number;height:number}|undefined;
    if(e.pointerType!=='touch'){sRect=s.sheet.getBoundingClientRect();this.hover={surface:s,point:this.pointWithRect(e,s,sRect)};const f=this.tool==='lasso'&&s.page===this.page?this.selectionFrame():null,hit=f?this.selectionHitDetail(this.hover.point,f):undefined;s.ui.style.cursor=this.tool==='lasso'?(hit?.mode==='resize'?this.resizeCursor(hit.handle):hit?.mode==='rotate'?'grab':hit?.mode==='move'?'move':'default'):this.tool==='excerpt'?'crosshair':'';if(!this.gesture)this.queuePreview(()=>{if(!this.gesture&&this.hover?.surface===s)this.paintUI(s,undefined,undefined,this.hover.point);});}
    if(this.touches.has(e.pointerId)){
      const old=this.touches.get(e.pointerId)!;this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(this.touchTap&&!this.touchTap.moved){
        const st=this.touchTap.starts.get(e.pointerId);
        if(st&&Math.hypot(e.clientX-st.x,e.clientY-st.y)>16)this.touchTap.moved=true;
      }
      const pinchingOrPan=!this.fingerInk||this.reading||this.tool==='hand'||this.touchPinching||this.touches.size>=2;
      if(pinchingOrPan){
        e.preventDefault();
        if(this.touches.size===1){
          const dx=e.clientX-old.x,dy=e.clientY-old.y,now=performance.now(),dt=Math.max(4,now-(this.panVelocity.lastTime||now-16));
          this.panVelocity={vx:this.panVelocity.vx*0.55+(dx/dt)*0.45,vy:this.panVelocity.vy*0.55+(dy/dt)*0.45,lastTime:now};
        }else{
          this.panVelocity={vx:0,vy:0,lastTime:0};
        }
        if(this.infinite){
          if(this.touches.size===1){
            const dx=e.clientX-old.x,dy=e.clientY-old.y;
            this.setInfiniteCamera({...this.camera,x:this.camera.x-dx/this.camera.zoom,y:this.camera.y-dy/this.camera.zoom});
          }else if(this.infinitePinch&&this.touches.size>=2){
            const[a,b]=[...this.touches.values()],r=this.stage.getBoundingClientRect();
            const currMid:[number,number]=[(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top],currDist=Math.hypot(a.x-b.x,a.y-b.y);
            if(this.touchTap&&Math.abs(currDist-this.infinitePinch.distance)>8)this.touchTap.moved=true;
            this.setInfiniteCamera(pinchTransform(this.infinitePinch.camera,this.infinitePinch.mid,this.infinitePinch.distance,currMid,currDist,this.stageSize()));
          }
          return;
        }
        if(this.touches.size===1){this.stage.scrollLeft-=e.clientX-old.x;this.stage.scrollTop-=e.clientY-old.y;}
        else if(this.pinch&&this.touches.size===2){
          const[a,b]=[...this.touches.values()];
          const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
          const anchorSurface=this.surfaces.find(v=>v.page.id===this.page.id)??this.surfaces[0];
          const beforeSheet=anchorSurface?.sheet.getBoundingClientRect();
          const prevZoom=this.zoom;
          const next=Math.max(.15,Math.min(4,this.pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,this.pinch.distance)));
          if(this.touchTap&&Math.abs(next-this.pinch.zoom)>0.015)this.touchTap.moved=true;
          const ratio=next/prevZoom;
          this.zoom=next;
          for(const surface of this.surfaces){surface.sheet.style.width=`${surface.page.width*next}px`;surface.sheet.style.height=`${surface.page.height*next}px`;}
          const afterSheet=anchorSurface?.sheet.getBoundingClientRect();
          if(beforeSheet&&afterSheet&&beforeSheet.width>0&&afterSheet.width>0){
            const {dx,dy}=computeZoomScrollDelta(beforeSheet,afterSheet,[this.pinch.cx,this.pinch.cy],[midX,midY]);
            this.stage.scrollLeft+=dx;this.stage.scrollTop+=dy;
          }else{
            this.stage.scrollLeft=(this.stage.scrollLeft+this.stage.clientWidth/2)*ratio-this.stage.clientWidth/2-(midX-this.pinch.cx);
            this.stage.scrollTop=(this.stage.scrollTop+this.stage.clientHeight/2)*ratio-this.stage.clientHeight/2-(midY-this.pinch.cy);
          }
          this.pinch.cx=midX;this.pinch.cy=midY;
          this.rulerOverlay?.render();
        }
        return;
      }
    }
    const g=this.gesture;if(!g||g.ending||g.pointer!==e.pointerId)return;e.preventDefault();
    g.shiftKey=e.shiftKey;
    if(g.zoomBoxDrag&&this.zoomBox?.isOpen()){
      const cur=this.point(e,g.surface);
      const dx=cur[0]-g.start[0],dy=cur[1]-g.start[1];
      this.zoomBox.setRect({...g.zoomBoxDrag.startRect,x:g.zoomBoxDrag.startRect.x+dx,y:g.zoomBoxDrag.startRect.y+dy});
      g.last=cur;
      return;
    }
    if(g.tool==='hand'){
      if(g.panX!==undefined&&g.panY!==undefined){
        const dx=e.clientX-g.panX,dy=e.clientY-g.panY;g.panX=e.clientX;g.panY=e.clientY;
        if(this.infinite)this.setInfiniteCamera({...this.camera,x:this.camera.x-dx/this.camera.zoom,y:this.camera.y-dy/this.camera.zoom});
        else if(this.stage){this.stage.scrollLeft-=dx;this.stage.scrollTop-=dy;}
      }
      return;
    }
    const gRect=g.surface===s&&sRect?sRect:g.surface.sheet.getBoundingClientRect();
    let pt=this.pointWithRect(e,g.surface,gRect);const last=g.last;
    if(this.penHoldStart){const d=Math.hypot(pt[0]-this.penHoldStart[0],pt[1]-this.penHoldStart[1]);if(d>8/this.zoom)this.cancelPenHold();}
    if(g.mode&&g.original&&g.frame){
      g.lastClient=[e.clientX,e.clientY];
      this.applyGestureTransform(g,pt);
      if(g.mode==='move'&&!this.infinite&&this.surfaces.length>1){
        const target=this.findDropTargetSurface(g);
        this.setCrossPageTarget(target&&target!==g.surface?target:undefined);
        this.ensureDragAutoScroll();
      }
      return;
    }
    if(g.tool==='laser'){this.laserPoint(g.surface,pt);}
    else if(g.tool==='excerpt'){g.last=pt;this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,undefined,undefined,pt);});}
    else if(g.tool==='pen'){
      if(g.rulerEdge&&this.rulerState?.visible){
        const snap=snapPointToRuler(pt,this.rulerState,20/Math.max(0.2,this.zoom),g.rulerEdge);
        pt=[snap.point[0],snap.point[1],pt[2]];
        if(g.rulerStartAlong!==undefined)this.rulerOverlay?.setMeasure(Math.abs(snap.along-g.rulerStartAlong));
        if(Math.hypot(pt[0]-g.points[g.points.length-1][0],pt[1]-g.points[g.points.length-1][1])>.2)g.points.push(pt);
        this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,this.inkStrokePreview([g.start,pt],g.surface.page));});
      }else if(this.ink.straight){
        const linePts=straightLinePoints(g.start,pt);
        g.points=[linePts[0],linePts[1]];
        this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,this.inkStrokePreview(linePts,g.surface.page));});
      }else if(g.snapped){
        g.snappedBase??=clone(g.snapped);
        const refStart=(g.snappedBase.shape==='line'||g.snappedBase.shape==='arrow')?g.start:(g.holdPoint??g.start);
        g.snapped=adjustSnappedShape(g.snappedBase,refStart,pt,g.surface.page.items,this.zoom,g.surface.page,Boolean(this.plugin.settings.showResolved));
        this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,g.snapped,undefined,pt);});
      }else{
        const ce=e.getCoalescedEvents?.();const events=ce?.length?ce:[e];for(const sample of events){const p=this.pointWithRect(sample,g.surface,gRect);if(Math.hypot(p[0]-g.points[g.points.length-1][0],p[1]-g.points[g.points.length-1][1])>.2)g.points.push(p);}
        if(Math.hypot(pt[0]-last[0],pt[1]-last[1])>1)g.lastMoved=performance.now();this.scheduleShape(g,pt);this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,g.snapped??this.inkStrokePreview(g.points,g.surface.page));});
      }
    }else if(g.tool==='shape'){if(Math.hypot(pt[0]-last[0],pt[1]-last[1])>1)g.lastMoved=performance.now();g.last=pt;if(this.automaticShape){if(g.snapped){g.snappedBase??=clone(g.snapped);const refStart=(g.snappedBase.shape==='line'||g.snappedBase.shape==='arrow')?g.start:(g.holdPoint??g.start);g.snapped=adjustSnappedShape(g.snappedBase,refStart,pt,g.surface.page.items,this.zoom,g.surface.page,Boolean(this.plugin.settings.showResolved));}else{if(Math.hypot(pt[0]-g.points.at(-1)![0],pt[1]-g.points.at(-1)![1])>.2)g.points.push(pt);this.scheduleShape(g,pt);}}this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,this.automaticShape?g.snapped??this.inkStrokePreview(g.points,g.surface.page):this.makeShape(g.start,g.last,g.lastMoved,g.surface.page.items,g.surface.page),undefined,g.last);});}
    else if(g.tool==='tape'){g.points.push(pt);g.last=pt;this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,this.makeTape(g));});}
    else if(g.tool==='sticky'){g.last=pt;this.hover={surface:g.surface,point:pt};this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface);});}
    else if(g.tool==='lasso'){if((this.lassoMode??'lasso')==='rect'){g.last=pt;this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,undefined,undefined,pt);});}else{g.points.push(pt);this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,undefined,g.points);});}}
    else if(g.tool==='eraser'){this.queueErase(g,last,pt);this.queuePreview(()=>{if(this.gesture===g)this.paintUI(g.surface,undefined,undefined,g.last);});}
    g.last=pt;
  }
  private pointerUp(e:PointerEvent){
    if(this.middlePan?.pointerId===e.pointerId){this.middlePan=undefined;for(const v of this.surfaces)v.sheet.removeClass('is-panning');if(this.infinite)this.persistViewport();return;}
    if(this.touches.has(e.pointerId)){
      const wasPinching=this.touchPinching,nonInkTouch=!this.fingerInk||this.reading||this.tool==='hand';
      this.touches.delete(e.pointerId);
      if(this.touches.size<2){this.pinch=undefined;this.infinitePinch=undefined;}
      if(!this.touches.size){
        this.touchPinching=false;
        const ranTap=this.maybeRunTouchTap();
        if(ranTap)return;
        if(wasPinching||nonInkTouch){
          if(!wasPinching&&nonInkTouch&&performance.now()-this.panVelocity.lastTime<90){
            this.startPanInertia();
          }
          if(this.infinite){this.persistViewport();this.drawFooter();}
          else if(wasPinching){
            const prevLeft=this.stage?.scrollLeft??0,prevTop=this.stage?.scrollTop??0;
            this.drawPages();
            if(this.stage){this.stage.scrollLeft=prevLeft;this.stage.scrollTop=prevTop;}
            this.drawFooter();
          }
          return;
        }
      }else if(wasPinching||nonInkTouch){
        return;
      }
    }
    if(!this.gesture||this.gesture.pointer===e.pointerId)this.cancelPenHold();
    if(this.gesture?.pointer===e.pointerId){
      const g=this.gesture;
      let end=this.point(e,g.surface);
      if(g.tool==='pen'&&g.rulerEdge&&this.rulerState?.visible){
        const snap=snapPointToRuler(end,this.rulerState,20/Math.max(0.2,this.zoom),g.rulerEdge);
        end=[snap.point[0],snap.point[1],end[2]];
      }
      if(g.tool==='eraser'&&!g.ending)this.queueErase(g,g.last,end);
      g.last=end;
      if(g.tool==='pen'&&!g.rulerEdge&&!this.ink.straight&&Math.hypot(end[0]-g.points.at(-1)![0],end[1]-g.points.at(-1)![1])>.2)g.points.push(end);
      this.finishGesture(true);
    }
  }
  private gestureHasMovement(g:Gesture):boolean{
    if(g.mode&&g.original?.length)return Math.abs(g.last[0]-g.start[0])>1e-3||Math.abs(g.last[1]-g.start[1])>1e-3;
    if(g.edited||g.erasedStrokes?.size)return true;
    if(g.tool==='pen'||g.tool==='shape'||g.tool==='tape'||g.tool==='lasso'||g.tool==='excerpt'){
      return g.points.length>1||Math.hypot(g.last[0]-g.start[0],g.last[1]-g.start[1])>1/this.zoom;
    }
    return false;
  }
  private pointerCancel(e:PointerEvent){
    if(!this.gesture||this.gesture.pointer===e.pointerId)this.cancelPenHold();
    if(this.middlePan?.pointerId===e.pointerId){this.middlePan=undefined;for(const v of this.surfaces)v.sheet.removeClass('is-panning');}
    if(this.touches.has(e.pointerId)){
      const wasPinching=this.touchPinching,nonInkTouch=!this.fingerInk||this.reading||this.tool==='hand';
      this.touches.delete(e.pointerId);
      if(this.touches.size<2){this.pinch=undefined;this.infinitePinch=undefined;}
      if(!this.touches.size){
        this.touchPinching=false;
        this.touchTap=undefined;
        if((wasPinching||nonInkTouch)&&(!this.gesture||this.gesture.pointer!==e.pointerId)){
          if(this.infinite){this.persistViewport();this.drawFooter();}
          else if(wasPinching){
            const prevLeft=this.stage?.scrollLeft??0,prevTop=this.stage?.scrollTop??0;
            this.drawPages();
            if(this.stage){this.stage.scrollLeft=prevLeft;this.stage.scrollTop=prevTop;}
            this.drawFooter();
          }
        }
      }
    }
    const g=this.gesture;if(g&&g.pointer===e.pointerId){const moved=this.gestureHasMovement(g);this.finishGesture(moved);}
  }
  private finishGesture(commit:boolean):void|Promise<void>{
    const current=this.gesture;
    if(current?.tool==='eraser'&&!current.finalized&&commit){return current.ending??(current.ending=this.finishEraser(current));}
    if(current?.tool==='eraser'&&!commit)this.backgroundEraser.stop();
    if(this.shapeTimer!==undefined)window.clearTimeout(this.shapeTimer);this.shapeTimer=undefined;this.cancelPenHold();this.stopDragAutoScroll();this.setCrossPageTarget(undefined);const g=this.gesture;if(!g)return;this.gesture=undefined;this.activeGuides=[];this.rulerOverlay?.setMeasure(null);
    const restorePenHold=()=>{if(g.penHoldBefore&&g.penHoldBefore!=='eraser'){this.penHoldFired=false;this.penEraserBefore=undefined;if(this.tool==='eraser')this.setTool(g.penHoldBefore);}};
    if(g.zoomBoxDrag){this.paintUI(g.surface);return;}
    if(g.tool==='hand'){g.surface.sheet.removeClass('is-panning');if(this.infinite)this.persistViewport();restorePenHold();return;}
    if(g.tool==='laser'){if(this.laserTrail){if(commit){this.laserTrail.releasedAt=performance.now();this.animateLaser();}else this.laserTrail=undefined;}this.paintUI(g.surface);restorePenHold();return;}
    if(!commit){if(!g.before||(!g.mode&&!g.edited&&!g.erasedStrokes?.size)){this.paintUI(g.surface);restorePenHold();return;}Object.assign(this.book,clone(g.before));this.index=Math.min(this.index,this.book.pages.length-1);this.selection.clear();if(this.valid&&this.root)this.render(true);restorePenHold();return;}
    if(g.tool==='excerpt'){
      this.paintUI(g.surface);
      const rx=Math.min(g.start[0],g.last[0]),ry=Math.min(g.start[1],g.last[1]);
      const rw=Math.abs(g.last[0]-g.start[0]),rh=Math.abs(g.last[1]-g.start[1]);
      if(rw>=10&&rh>=10)void this.run(()=>this.captureAreaExcerpt(g.surface.page,{x:rx,y:ry,w:rw,h:rh}));
      return;
    }
    let edited=false;
    if(g.tool==='pen'){
      if(!g.snapped&&!g.rulerEdge&&!this.ink.straight&&this.ink.scribbleToErase!==false&&isScribbleGesture(g.points,this.zoom)){
        const erasable=g.surface.page.items.filter(o=>isItemVisibleOnPage(o,g.surface.page,Boolean(this.plugin.settings.showResolved))&&!isItemLockedOnPage(o,g.surface.page));
        const targets=findScribbleTargets(g.points,erasable,Math.max(8,this.width*2)/this.zoom);
        if(targets.length){
          g.before??=this.snapshot();
          const ids=new Set(targets.map(t=>t.id));
          g.surface.page.items=g.surface.page.items.filter(o=>!ids.has(o.id));
          clearDanglingBindings(g.surface.page.items);
          edited=true;
          new Notice(`涂抹擦除 ${targets.length} 条笔迹`);
        }
      }
      if(!edited){
        g.before??=this.snapshot();
        if(g.rulerEdge){g.points=[g.start,g.last];}
        else if(this.ink.straight){const linePts=straightLinePoints(g.start,g.last);g.points=[linePts[0],linePts[1]];}
        const created=this.tagAudioTime(this.tagActiveLayer(g.snapped??this.inkStroke(g.points,g.surface.page),g.surface.page),g.audioStartMs);
        g.surface.page.items.push(created);
        edited=true;
      }
    }
    else if(g.tool==='tape'&&g.points.some(p=>Math.hypot(p[0]-g.start[0],p[1]-g.start[1])>3/this.zoom)){g.before??=this.snapshot();g.surface.page.items.push(this.tagAudioTime(this.tagActiveLayer(this.makeTape(g),g.surface.page),g.audioStartMs));edited=true;}
    else if(g.tool==='sticky'){this.hover=undefined;this.paintUI(g.surface);restorePenHold();void this.run(()=>this.insertObject('sticky',g.last));return;}
    else if(g.tool==='shape'&&g.points.length>1&&this.automaticShape){g.before??=this.snapshot();g.surface.page.items.push(this.tagAudioTime(this.tagActiveLayer(g.snapped??this.autoShape(g)??this.inkStroke(g.points,g.surface.page),g.surface.page),g.audioStartMs));edited=true;}
    else if(g.tool==='shape'&&!this.automaticShape&&Math.hypot(g.last[0]-g.start[0],g.last[1]-g.start[1])>2){g.before??=this.snapshot();g.surface.page.items.push(this.tagAudioTime(this.tagActiveLayer(this.makeShape(g.start,g.last,g.lastMoved,g.surface.page.items,g.surface.page),g.surface.page),g.audioStartMs));edited=true;}
    else if(g.mode){
      edited=Boolean(g.original?.some(b=>{const o=g.surface.page.items.find(x=>x.id===b.id);return o&&(Math.abs(o.x-b.x)>1e-3||Math.abs(o.y-b.y)>1e-3||Math.abs(o.w-b.w)>1e-3||Math.abs(o.h-b.h)>1e-3||Math.abs(o.rotation-b.rotation)>1e-3);}));
      if(g.mode==='move'&&!this.infinite&&this.surfaces.length>1&&g.original?.length){
        const target=this.findDropTargetSurface(g);
        if(target&&target!==g.surface){
          edited=this.transferMovedItemsToSurface(g,target);
        }
      }
    }
    else if(g.tool==='eraser'){edited=Boolean(g.edited);}
    else if(g.tool==='lasso'){
      const visibleItems=sortItemsByLayer(g.surface.page.items,g.surface.page).filter(o=>isItemVisibleOnPage(o,g.surface.page,Boolean(this.plugin.settings.showResolved)));
      if((this.lassoMode??'lasso')==='rect'){
        if(Math.hypot(g.last[0]-g.start[0],g.last[1]-g.start[1])<4/this.zoom){
          this.selection=new Set();
          const o=[...visibleItems].reverse().find(o=>contains(o,g.start[0],g.start[1],5));if(o)this.selection.add(o.id);
          const groups=new Set(visibleItems.filter(o=>this.selection.has(o.id)).map(o=>o.group).filter(Boolean));for(const item of visibleItems)if(item.group&&groups.has(item.group))this.selection.add(item.id);
        }else{
          this.selection=itemsInRect(visibleItems,{x:g.start[0],y:g.start[1],w:g.last[0]-g.start[0],h:g.last[1]-g.start[1]});
        }
      }else{
        this.selection=new Set();
        if(g.points.length<4){const o=[...visibleItems].reverse().find(o=>contains(o,g.start[0],g.start[1],5));if(o)this.selection.add(o.id);}
        else for(const o of visibleItems){if(inPolygon(o.x+o.w/2,o.y+o.h/2,g.points)||inPolygon(o.x,o.y,g.points)||inPolygon(o.x+o.w,o.y+o.h,g.points))this.selection.add(o.id);}
        const groups=new Set(visibleItems.filter(o=>this.selection.has(o.id)).map(o=>o.group).filter(Boolean));for(const o of visibleItems)if(o.group&&groups.has(o.group))this.selection.add(o.id);
      }
    }
    if(edited){this.changed(g.before);this.drawSidebar();}this.repaint();this.updateSelectionBar();
    if(this.pendingPinchRedraw&&!this.infinite){this.pendingPinchRedraw=false;this.refreshPagesPreserveScroll();}
    if(g.penHoldBefore&&g.penHoldBefore!=='eraser')restorePenHold();
    else if(g.tool==='eraser'&&this.plugin.settings.eraserAutoPrevious)this.setTool(this.previousTool);
  }
  private applyGestureTransform(g:Gesture,pt:Point){
    if(!g.mode||!g.original||!g.frame)return;
    const dx=pt[0]-g.start[0],dy=pt[1]-g.start[1],f=g.frame,c=Math.cos(f.angle),s=Math.sin(f.angle),start=this.framePoint(g.start,f),p=this.framePoint(pt,f);
    const dir:ResizeHandle=g.resizeHandle??'se';
    const hasW=dir.includes('w'),hasE=dir.includes('e'),hasN=dir.includes('n'),hasS=dir.includes('s');
    const axLocal=hasW?f.w/2:hasE?-f.w/2:0;
    const ayLocal=hasN?f.h/2:hasS?-f.h/2:0;
    const anchorX=f.cx+axLocal*c-ayLocal*s,anchorY=f.cy+axLocal*s+ayLocal*c;
    let scaleX=hasE?1+(p.x-start.x)/Math.max(1,f.w):hasW?1-(p.x-start.x)/Math.max(1,f.w):1;
    let scaleY=hasS?1+(p.y-start.y)/Math.max(1,f.h):hasN?1-(p.y-start.y)/Math.max(1,f.h):1;
    scaleX=Math.max(.05,Math.min(20,scaleX));
    scaleY=Math.max(.05,Math.min(20,scaleY));
    const isSingleImage=g.original.length===1&&g.original[0].kind==='image';
    const lockAspect=dir.length===2&&(isSingleImage?!g.shiftKey:Boolean(g.shiftKey));
    if(lockAspect){
      const uniform=Math.abs(scaleX-1)>=Math.abs(scaleY-1)?scaleX:scaleY;
      scaleX=uniform;scaleY=uniform;
    }
    let a=Math.atan2(pt[1]-f.cy,pt[0]-f.cx)-Math.atan2(g.start[1]-f.cy,g.start[0]-f.cx);
    if(g.mode==='rotate'){
      const targetAngle=f.angle+a,step=Math.PI/12,nearest=Math.round(targetAngle/step)*step;
      const snapTol=g.shiftKey?step:(4*Math.PI)/180;
      if(Math.abs(targetAngle-nearest)<=snapTol)a=nearest-f.angle;
      this.selectionAngle=f.angle+a;
    }
    const movingIds=new Set(g.original.map(o=>o.id));
    let moveDx=dx,moveDy=dy;
    if(g.mode==='move'){
      const snap=computeMoveSnap(g.original,g.moveSnapBounds?[]:g.surface.page.items.filter(o=>!movingIds.has(o.id)),dx,dy,{zoom:this.zoom,gridSnap:Boolean(this.plugin.settings.gridSnap),spacing:g.surface.page.spacing||28,smartGuides:true,otherBounds:g.moveSnapBounds,movingBounds:g.moveOrigBounds});
      moveDx=snap.dx;moveDy=snap.dy;this.activeGuides=snap.guides;
    }else{this.activeGuides=[];}
    for(const original of g.original){
      const o=g.surface.page.items.find(x=>x.id===original.id);
      if(!o)continue;
      if(g.mode==='move'){o.x=original.x+moveDx;o.y=original.y+moveDy;}
      else if(g.mode==='rotate'){const x=original.x+original.w/2-f.cx,y=original.y+original.h/2-f.cy;o.x=f.cx+x*Math.cos(a)-y*Math.sin(a)-original.w/2;o.y=f.cy+x*Math.sin(a)+y*Math.cos(a)-original.h/2;o.rotation=original.rotation+a*180/Math.PI;}
      else{const centerX=original.x+original.w/2-anchorX,centerY=original.y+original.h/2-anchorY,localX=centerX*c+centerY*s,localY=-centerX*s+centerY*c,oW=original.w*scaleX,oH=original.h*scaleY,scaledX=localX*scaleX,scaledY=localY*scaleY;o.w=oW;o.h=oH;o.x=anchorX+scaledX*c-scaledY*s-o.w/2;o.y=anchorY+scaledX*s+scaledY*c-o.h/2;const ptScaleX=o.w/Math.max(1e-6,original.bw),ptScaleY=o.h/Math.max(1e-6,original.bh);if(original.kind==='shape'){o.points=original.points?.map(([x,y,p])=>[x*ptScaleX,y*ptScaleY,p]);o.bw=o.w;o.bh=o.h;}else if(original.kind==='stroke'){o.points=original.points?.map(([x,y,p])=>[x*ptScaleX,y*ptScaleY,p]);o.frozenInk=original.frozenInk?.map(ring=>ring.map(([x,y])=>[x*ptScaleX,y*ptScaleY]));o.eraseMasks=original.eraseMasks?.map(poly=>poly.map(ring=>ring.map(([x,y])=>[x*ptScaleX,y*ptScaleY])));if(original.pdfMarkup){o.pdfMarkup=original.pdfMarkup.quadPoints?{...original.pdfMarkup,quadPoints:original.pdfMarkup.quadPoints.map(([x,y,p])=>[x*ptScaleX,y*ptScaleY,p])}:{...original.pdfMarkup};}o.bw=o.w;o.bh=o.h;}else if(original.kind==='sticky'||original.kind==='text'||original.kind==='table'||original.kind==='link'||original.kind==='formula'){o.bw=o.w;o.bh=o.h;}}
    }
    updateBoundConnectors(g.surface.page.items,movingIds,g.surface.page);
    g.last=pt;
    this.repaint();
  }
  private setCrossPageTarget(target:Surface|undefined){
    if(this.crossPageTarget===target)return;
    this.crossPageTarget?.sheet.removeClass('pb-drop-target');
    this.crossPageTarget=target;
    target?.sheet.addClass('pb-drop-target');
  }
  private stopDragAutoScroll(){
    if(this.dragScrollFrame!==undefined){cancelAnimationFrame(this.dragScrollFrame);this.dragScrollFrame=undefined;}
  }
  private ensureDragAutoScroll(){
    if(this.dragScrollFrame!==undefined)return;
    const tick=()=>{
      this.dragScrollFrame=undefined;
      const g=this.gesture;
      if(!g||g.ending||g.mode!=='move'||!g.lastClient||this.infinite||!this.stage?.isConnected)return;
      const [cx,cy]=g.lastClient,sr=this.stage.getBoundingClientRect(),edge=56,maxSpeed=14;
      let dx=0,dy=0;
      if(cy<sr.top+edge)dy=-Math.ceil(((sr.top+edge-cy)/edge)*maxSpeed);
      else if(cy>sr.bottom-edge)dy=Math.ceil(((cy-(sr.bottom-edge))/edge)*maxSpeed);
      if(cx<sr.left+edge)dx=-Math.ceil(((sr.left+edge-cx)/edge)*maxSpeed);
      else if(cx>sr.right-edge)dx=Math.ceil(((cx-(sr.right-edge))/edge)*maxSpeed);
      if(!dx&&!dy)return;
      const prevLeft=this.stage.scrollLeft,prevTop=this.stage.scrollTop;
      this.stage.scrollLeft+=dx;this.stage.scrollTop+=dy;
      if(this.stage.scrollLeft!==prevLeft||this.stage.scrollTop!==prevTop){
        const pt=this.point({clientX:cx,clientY:cy},g.surface);
        this.applyGestureTransform(g,pt);
        const target=this.findDropTargetSurface(g);
        this.setCrossPageTarget(target&&target!==g.surface?target:undefined);
        this.dragScrollFrame=requestAnimationFrame(tick);
      }
    };
    this.dragScrollFrame=requestAnimationFrame(tick);
  }
  private findDropTargetSurface(g:Gesture):Surface|undefined{
    if(!g.original?.length)return g.surface;
    const movingIds=new Set(g.original.map(o=>o.id));
    const moved=g.surface.page.items.filter(o=>movingIds.has(o.id));
    if(!moved.length)return g.surface;
    const minX=Math.min(...moved.map(o=>o.x)),minY=Math.min(...moved.map(o=>o.y));
    const maxX=Math.max(...moved.map(o=>o.x+o.w)),maxY=Math.max(...moved.map(o=>o.y+o.h));
    const srcRect=g.surface.sheet.getBoundingClientRect();
    if(srcRect.width<=0||srcRect.height<=0)return g.surface;
    const sx=srcRect.left+((minX+maxX)/2)*(srcRect.width/g.surface.page.width);
    const sy=srcRect.top+((minY+maxY)/2)*(srcRect.height/g.surface.page.height);
    let best=g.surface,bestDist=Infinity;
    for(const s of this.surfaces){
      const r=s.sheet.getBoundingClientRect();
      if(r.width<=0||r.height<=0)continue;
      if(sx>=r.left&&sx<=r.right&&sy>=r.top&&sy<=r.bottom)return s;
      const clampedX=Math.max(r.left,Math.min(r.right,sx));
      const clampedY=Math.max(r.top,Math.min(r.bottom,sy));
      const dist=Math.hypot(sx-clampedX,sy-clampedY);
      if(dist<bestDist){bestDist=dist;best=s;}
    }
    return best;
  }
  private transferMovedItemsToSurface(g:Gesture,target:Surface):boolean{
    if(!g.original?.length)return false;
    const movingIds=new Set(g.original.map(o=>o.id));
    const writable=isActiveLayerWritable(target.page);
    if(!writable.ok){
      for(const orig of g.original){
        const o=g.surface.page.items.find(x=>x.id===orig.id);
        if(o){o.x=orig.x;o.y=orig.y;}
      }
      updateBoundConnectors(g.surface.page.items,movingIds,g.surface.page);
      new Notice(writable.reason??'目标页面或图层不可写入，无法移入对象');
      return false;
    }
    const srcRect=g.surface.sheet.getBoundingClientRect();
    const dstRect=target.sheet.getBoundingClientRect();
    if(srcRect.width<=0||srcRect.height<=0||dstRect.width<=0||dstRect.height<=0)return false;
    const sx=srcRect.width/g.surface.page.width,sy=srcRect.height/g.surface.page.height;
    const dxScale=target.page.width/dstRect.width,dyScale=target.page.height/dstRect.height;
    const moving=g.surface.page.items.filter(o=>movingIds.has(o.id));
    if(!moving.length)return false;
    g.surface.page.items=g.surface.page.items.filter(o=>!movingIds.has(o.id));
    const targetLayerId=activeLayerIdFor(target.page);
    for(const o of moving){
      const screenX=srcRect.left+o.x*sx,screenY=srcRect.top+o.y*sy;
      o.x=(screenX-dstRect.left)*dxScale;
      o.y=(screenY-dstRect.top)*dyScale;
      o.x=Math.max(-o.w+24,Math.min(target.page.width-24,o.x));
      o.y=Math.max(-o.h+24,Math.min(target.page.height-24,o.y));
      if(targetLayerId)o.layerId=targetLayerId;else delete o.layerId;
    }
    target.page.items.push(...moving);
    clearDanglingBindings(g.surface.page.items);
    clearDanglingBindings(target.page.items);
    this.index=this.book.pages.indexOf(target.page);
    this.selection=movingIds;
    this.surfaces.forEach(v=>v.sheet.toggleClass('is-active',v===target));
    this.paintUI(g.surface);
    if(g.surface.visible)void this.paint(g.surface);
    if(target.visible)void this.paint(target);
    this.drawFooter();
    return true;
  }
  private autoShape(g:Gesture){const o=recognizeShape(g.points,this.color,this.width);if(!o)return null;o.fill=this.ink.fill;o.strokeStyle=this.ink.style;o.opacity=this.pen==='highlighter'?.3:1;if(this.ink.alignShapes){for(const existing of g.surface.page.items.filter(o=>o.kind==='shape')){for(const x of[existing.x,existing.x+existing.w])if(Math.abs(o.x-x)<6/this.zoom)o.x=x;for(const y of[existing.y,existing.y+existing.h])if(Math.abs(o.y-y)<6/this.zoom)o.y=y;}}return o;}
  private scheduleShape(g:Gesture,pt:Point){
    if(g.tool==='pen'&&(this.ink.autoShape===false||this.ink.straight||Boolean(g.rulerEdge)))return;
    const held=g.holdPoint;if(held&&Math.hypot(pt[0]-held[0],pt[1]-held[1])<AUTO_SHAPE_MOVE_THRESHOLD/this.zoom)return;
    if(this.shapeTimer!==undefined)window.clearTimeout(this.shapeTimer);
    g.holdPoint=[...pt];g.snapped=undefined;g.snappedBase=undefined;
    this.shapeTimer=window.setTimeout(()=>{this.shapeTimer=undefined;if(this.gesture!==g)return;let snapped=this.autoShape(g)??undefined;if(snapped){if(snapped.shape==='line'||snapped.shape==='arrow'){(snapped as ConnectorItem).connectorRoute=this.connectorRoute??'straight';snapped=adjustSnappedShape(snapped,g.start,g.last,g.surface.page.items,this.zoom,g.surface.page,Boolean(this.plugin.settings.showResolved));}g.snapped=snapped;g.snappedBase=clone(snapped);this.paintUI(g.surface,g.snapped,undefined,g.last);}},550);
  }
  private makeShape(a:Point,b:Point,lastMoved=this.gesture?.lastMoved??performance.now(),items:Item[]=this.page.items,page:Page=this.page):Item{
    if(this.shape==='line'||this.shape==='arrow'){
      const snapThreshold=18/Math.max(0.1,this.zoom);
      const showResolved=Boolean(this.plugin.settings.showResolved);
      const startHit=findNearestAnchor([a[0],a[1]],items,snapThreshold,undefined,page,showResolved);
      const p0:[number,number]=startHit?[startHit.x,startHit.y]:[a[0],a[1]];
      const startNormal:[number,number]|undefined=startHit?[startHit.nx,startHit.ny]:undefined;
      const endHit=findNearestAnchor([b[0],b[1]],items,snapThreshold,undefined,page,showResolved);
      let p1:[number,number];let endNormal:[number,number]|undefined;
      if(endHit){p1=[endHit.x,endHit.y];endNormal=[endHit.nx,endHit.ny];}
      else{
        const bx=[...b];
        if(this.ink.alignShapes&&(!this.ink.holdToSnap||performance.now()-lastMoved>350)){for(const o of items.filter(o=>o.kind==='shape')){for(const x of[o.x,o.x+o.w])if(Math.abs(bx[0]-x)<8/this.zoom)bx[0]=x;for(const y of[o.y,o.y+o.h])if(Math.abs(bx[1]-y)<8/this.zoom)bx[1]=y;}}
        p1=[bx[0],bx[1]];
      }
      const route=this.connectorRoute??'straight';
      const worldPts=computeConnectorPoints(p0,p1,route,startNormal,endNormal);
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(const [px,py] of worldPts){if(px<minX)minX=px;if(py<minY)minY=py;if(px>maxX)maxX=px;if(py>maxY)maxY=py;}
      const w=Math.max(1,maxX-minX),h=Math.max(1,maxY-minY);
      const conn:ConnectorItem={...item('shape',minX,minY,w,h,this.color),shape:this.shape,width:this.width,fill:this.ink.fill,strokeStyle:this.ink.style,connectorRoute:route,points:worldPts.map(([px,py,pr])=>[px-minX,py-minY,pr] as Point)};
      if(startHit)conn.startBinding={itemId:startHit.item.id,anchor:startHit.anchor};
      if(endHit)conn.endBinding={itemId:endHit.item.id,anchor:endHit.anchor};
      return conn;
    }
    b=[...b];if(this.ink.alignShapes&&(!this.ink.holdToSnap||performance.now()-lastMoved>350)){for(const o of items.filter(o=>o.kind==='shape')){for(const x of[o.x,o.x+o.w])if(Math.abs(b[0]-x)<8/this.zoom)b[0]=x;for(const y of[o.y,o.y+o.h])if(Math.abs(b[1]-y)<8/this.zoom)b[1]=y;}}const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),w=Math.max(1,Math.abs(a[0]-b[0])),h=Math.max(1,Math.abs(a[1]-b[1]));return{...item('shape',x,y,w,h,this.color),shape:this.shape,width:this.width,fill:this.ink.fill,strokeStyle:this.ink.style,points:[[a[0]-x,a[1]-y,.5],[b[0]-x,b[1]-y,.5]]};
  }
  private makeTape(g:Gesture):Item{if(!this.tapeStraight){const o=stroke(g.points,this.tapeColor,24,'ballpoint');return{...o,kind:'tape',opacity:1};}const x=Math.min(g.start[0],g.last[0]),y=Math.min(g.start[1],g.last[1]),w=Math.max(20,Math.abs(g.start[0]-g.last[0])),h=Math.max(24,Math.abs(g.start[1]-g.last[1]));return item('tape',x,y,w,h,this.tapeColor);}
  private queueErase(g:Gesture,from:Point,to:Point){
    (g.eraseQueue??=[]).push({from,to});
    if(g.erasePending)return;
    g.erasePending=this.drainErase(g).catch(error=>{if(this.gesture===g){g.eraseQueue=[];console.error('InkFlow',error);new Notice(String(error));}}).finally(()=>{g.erasePending=undefined;});
  }
  private async drainErase(g:Gesture){
    while(this.gesture===g&&g.eraseQueue?.length){
      // Combine pointer events once per frame; only one geometry job is in flight.
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      if(this.gesture!==g)return;
      const segments=g.eraseQueue.splice(0,32),page=g.surface.page,radius=g.eraseRadius??this.effectiveEraserRadius();
      let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
      for(const segment of segments)for(const p of[segment.from,segment.to]){x=Math.min(x,p[0]-radius);y=Math.min(y,p[1]-radius);right=Math.max(right,p[0]+radius);bottom=Math.max(bottom,p[1]+radius);}
      const intersects=(o:Item)=>{const a=o.rotation*Math.PI/180,rw=(Math.abs(o.w*Math.cos(a))+Math.abs(o.h*Math.sin(a)))/2,rh=(Math.abs(o.w*Math.sin(a))+Math.abs(o.h*Math.cos(a)))/2,cx=o.x+o.w/2,cy=o.y+o.h/2,pad=(o.width??3)*8;return cx+rw+pad>=x&&cx-rw-pad<=right&&cy+rh+pad>=y&&cy-rh-pad<=bottom;};
      const canErase=(o:Item)=>!isItemLockedOnPage(o,page)&&isItemVisibleOnPage(o,page,Boolean(this.plugin.settings.showResolved));
      if(this.plugin.settings.eraserOnly==='tape'){
        const removed:Item[]=[];
        const next=page.items.filter(o=>{
          const hit=canErase(o)&&o.kind==='tape'&&intersects(o)&&segments.some(({from,to})=>{const steps=Math.max(1,Math.ceil(Math.hypot(to[0]-from[0],to[1]-from[1])/Math.max(2,radius/2)));for(let i=1;i<=steps;i++)if(contains(o,from[0]+(to[0]-from[0])*i/steps,from[1]+(to[1]-from[1])*i/steps,radius))return true;return false;});
          if(hit){removed.push(o);return false;}
          return true;
        });
        if(removed.length){
          for(const o of removed){
            const b=itemAABB(o,Math.max(12,(o.width??24)));
            x=Math.min(x,b.x);y=Math.min(y,b.y);right=Math.max(right,b.x+b.w);bottom=Math.max(bottom,b.y+b.h);
          }
          page.items=next;g.edited=true;this.repaintEraserRegion(g.surface,x,y,right-x,bottom-y);
        }
        continue;
      }
      const items=page.items.filter(o=>canErase(o)&&o.kind==='stroke'&&(this.plugin.settings.eraserOnly!=='highlighter'||o.pen==='highlighter')&&intersects(o)).map(item=>{
        let outline=g.eraseOutlines!.get(item.id);if(!outline){outline=this.renderer.strokeOutline(item);g.eraseOutlines!.set(item.id,outline);}return{item,outline};
      });
      if(!items.length)continue;
      const result=await this.backgroundEraser.execute({session:g.eraseSession,items,segments,radius,standard:this.plugin.settings.eraserPrecision==='standard',whole:this.plugin.settings.eraser==='stroke'});
      if(this.gesture!==g||!this.book.pages.includes(page))return;
      if(result.changes.length){
        const changes=new Map(result.changes.map(change=>[change.id,change.items]));
        page.items=page.items.flatMap(o=>{const replacement=changes.get(o.id);if(!replacement)return[o];g.erasedStrokes!.add(o.id);if(!replacement.length){const a=o.rotation*Math.PI/180,rw=(Math.abs(o.w*Math.cos(a))+Math.abs(o.h*Math.sin(a)))/2,rh=(Math.abs(o.w*Math.sin(a))+Math.abs(o.h*Math.cos(a)))/2,pad=(o.width??3)*8;x=Math.min(x,o.x+o.w/2-rw-pad);y=Math.min(y,o.y+o.h/2-rh-pad);right=Math.max(right,o.x+o.w/2+rw+pad);bottom=Math.max(bottom,o.y+o.h/2+rh+pad);}return replacement.map(({item,clip})=>{this.renderer.cacheClip(item,clip);const outline=g.eraseOutlines!.get(o.id);if(outline)this.renderer.cacheOutline(item,outline);return item;});});
        g.edited=true;this.repaintEraserRegion(g.surface,x,y,right-x,bottom-y);
      }
    }
  }
  private async finishEraser(g:Gesture){
    await g.erasePending;
    if(this.gesture!==g)return;
    try{
      const page=g.surface.page,items=page.items.filter(o=>o.kind==='stroke'&&g.erasedStrokes?.has(o.id)).map(item=>({item,outline:g.eraseOutlines!.get(item.id)??this.renderer.strokeOutline(item)}));
      if(items.length){
        const result=await this.backgroundEraser.execute({session:g.eraseSession,items,segments:[],radius:g.eraseRadius??this.effectiveEraserRadius(),standard:false,whole:false,split:true});
        if(this.gesture!==g||!this.book.pages.includes(page))return;
        const changes=new Map(result.changes.map(change=>[change.id,change.items]));
        page.items=page.items.flatMap(o=>(changes.get(o.id)??[{item:o,clip:undefined}]).map(({item,clip})=>{if(clip!==undefined)this.renderer.cacheClip(item,clip);return item;}));
      }
    }catch(error){if(this.gesture===g){console.error('InkFlow',error);new Notice(String(error));}}
    if(this.gesture===g){g.finalized=true;this.finishGesture(true);}
  }
  private updateSelectionBar(){
    if(this.contextEl?.isConnected)this.drawContext();
  }
  private drawSelectionActions(){
    if(!this.selectionBar)return;this.selectionBar.empty();const objects=this.page?.items.filter(o=>this.selection.has(o.id))??[];if(!objects.length)return;this.selectionBar.createSpan({text:`${objects.length} 个对象`});
    const mutate=(fn:()=>void)=>{if(this.page.locked){new Notice('请先解锁页面');return;}const before=this.snapshot();fn();this.changed(before);this.repaint();this.drawSidebar();};
    const editable=()=>objects.filter(o=>!isItemLockedOnPage(o,this.page));
    this.button(this.selectionBar,'复制','复制选区',()=>this.copySelection());this.button(this.selectionBar,'粘贴','粘贴选区',()=>this.pasteSelection());this.button(this.selectionBar,'删除','删除选区（可撤销）',()=>mutate(()=>{this.page.items=this.page.items.filter(o=>!this.selection.has(o.id)||isItemLockedOnPage(o,this.page));clearDanglingBindings(this.page.items);this.selection.clear();}));
    this.button(this.selectionBar,'素材','存为个人素材',()=>this.saveSelectionAsElement(objects));
    const colorable=objects.filter(o=>o.kind!=='image'&&o.kind!=='formula');if(colorable.length){const colorButton=this.button(this.selectionBar,'颜色','修改选区颜色',()=>inkPalette(colorButton,{title:'选区颜色',value:colorable[0]?.color??this.color,presets:this.plugin.settings.presetColors,history:this.plugin.settings.colorHistory,choose:color=>mutate(()=>colorable.filter(o=>!isItemLockedOnPage(o,this.page)).forEach(o=>o.color=color)),save:()=>void this.plugin.saveSettings()}));}
    this.button(this.selectionBar,'变换','旋转、缩放与透明度',()=>this.transform());
    if(objects.length>=2){
      const alignBtn=this.button(this.selectionBar,'对齐','对齐与分布',()=>popover(alignBtn,(panel,close)=>{
        panelHeader(panel,'对齐与分布',close);
        const unlocked=editable(),movedIds=new Set(unlocked.map(o=>o.id));
        const runAlign=(action:AlignAction)=>{close();if(unlocked.length<(action.startsWith('distribute')?3:2)){new Notice(action.startsWith('distribute')?'均匀分布至少需要 3 个未锁定对象':'对齐至少需要 2 个未锁定对象');return;}mutate(()=>{alignItems(objects,action,this.page);updateBoundConnectors(this.page.items,movedIds,this.page);});};
        const g=section(panel,'对齐');
        for(const[act,label]of[['left','左对齐'],['center-h','水平居中'],['right','右对齐'],['top','顶对齐'],['center-v','垂直居中'],['bottom','底对齐']]as[AlignAction,string][])row(g,label,()=>runAlign(act));
        if(objects.length>=3){const d=section(panel,'分布');row(d,'水平均匀分布',()=>runAlign('distribute-h'));row(d,'垂直均匀分布',()=>runAlign('distribute-v'));}
      }));
    }
    const flipBtn=this.button(this.selectionBar,'翻转','翻转选区',()=>popover(flipBtn,(panel,close)=>{
      panelHeader(panel,'翻转选区',close);
      const g=section(panel),movedIds=new Set(editable().map(o=>o.id));
      row(g,'水平翻转',()=>{close();mutate(()=>{flipItems(objects,'horizontal',this.page);updateBoundConnectors(this.page.items,movedIds,this.page);});});
      row(g,'垂直翻转',()=>{close();mutate(()=>{flipItems(objects,'vertical',this.page);updateBoundConnectors(this.page.items,movedIds,this.page);});});
    }));
    const filterBtn=this.button(this.selectionBar,'筛选','按类型筛选选区',()=>popover(filterBtn,(panel,close)=>{
      panelHeader(panel,'按类型筛选选区',close);
      const g=section(panel);
      const kinds:[SelectionFilterKind,string][]=[['all','全部已选'],['stroke','钢笔笔迹'],['highlighter','荧光笔'],['shape','图形'],['text','文本'],['sticky','便签'],['formula','公式'],['image','图片'],['table','表格'],['tape','胶带'],['link','链接']];
      for(const[kind,label]of kinds){
        const count=filterSelectionByKind(this.page.items,this.selection,kind).size;
        if(kind!=='all'&&count===0)continue;
        row(g,label,()=>{this.selection=filterSelectionByKind(this.page.items,this.selection,kind);close();this.repaint();this.updateSelectionBar();},`${count}`);
      }
    }));
    this.button(this.selectionBar,'置顶','移到顶层',()=>mutate(()=>{const unlocked=editable();if(!unlocked.length)return;const ids=new Set(unlocked.map(o=>o.id));this.page.items=[...this.page.items.filter(o=>!ids.has(o.id)),...unlocked];}));
    this.button(this.selectionBar,'置底','移到底层',()=>mutate(()=>{const unlocked=editable();if(!unlocked.length)return;const ids=new Set(unlocked.map(o=>o.id));this.page.items=[...unlocked,...this.page.items.filter(o=>!ids.has(o.id))];}));
    this.button(this.selectionBar,objects.every(o=>o.locked)?'解锁':'锁定','锁定或解锁选区',()=>mutate(()=>{const locked=!objects.every(o=>o.locked);objects.forEach(o=>o.locked=locked);}));
    this.button(this.selectionBar,'组合','组合选区',()=>mutate(()=>{const unlocked=editable();if(unlocked.length<2)return;const group=uid();unlocked.forEach(o=>o.group=group);}));
    this.button(this.selectionBar,'解组','取消组合',()=>mutate(()=>{editable().forEach(o=>delete o.group);}));
    if(objects.length===1){this.button(this.selectionBar,'编辑','编辑内容与样式',()=>this.editItem(objects[0]));if(objects[0].kind==='image'&&!objects[0].pdfNative)this.button(this.selectionBar,'裁剪','裁剪图片',()=>this.cropImage(objects[0]));}
    if(!this.infinite)this.button(this.selectionBar,'移至页面','移动或复制选区到其他页',()=>this.transferObjects());
    if(objects.every(o=>o.kind==='sticky'))this.button(this.selectionBar,'解决便签','标记或取消已解决',()=>mutate(()=>editable().forEach(o=>o.resolved=!o.resolved)));
  }
  private copySelection(objects=this.page.items.filter(o=>this.selection.has(o.id)),notify=true){if(!objects.length)return;this.clipboard=selectionClipboard(objects,this.book);if(notify)new Notice('选区已复制，可切换到其他笔记本粘贴。');}
  private pasteSelection(){const writable=isActiveLayerWritable(this.page);if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}if(!this.clipboard)return;const before=this.snapshot(),copied=pasteItems(this.clipboard,this.book).map(o=>this.tagActiveLayer(o));
    if(this.infinite&&copied.length){const cb=contentBounds(copied,0),vr=visibleWorldRect(this.camera,this.stageSize());if(cb&&!rectsIntersect(cb,vr)){const dx=this.camera.x-(cb.x+cb.w/2),dy=this.camera.y-(cb.y+cb.h/2);for(const o of copied){o.x+=dx;o.y+=dy;}}}
    this.page.items.push(...copied);clearDanglingBindings(this.page.items);this.selection=new Set(copied.map(o=>o.id));this.tool='lasso';this.changed(before);this.repaint();this.drawSidebar();this.drawToolbar();}
  private async transform(){const objects=this.page.items.filter(o=>this.selection.has(o.id)&&!isItemLockedOnPage(o,this.page));if(!objects.length)return;
    const v=await form(this.app,'变换选区',[{key:'rotate',name:'旋转角度（增量）',value:'0',type:'number'},{key:'scale',name:'缩放比例 %',value:'100',type:'number'},{key:'opacity',name:'透明度 %',value:String(Math.round(objects[0].opacity*100)),type:'number'}]);if(!v)return;
    const rotation=Number(v.rotate),scale=Number(v.scale)/100,opacity=Number(v.opacity)/100;if(!Number.isFinite(rotation)||!Number.isFinite(scale)||scale<.05||scale>20||!Number.isFinite(opacity)){new Notice('请输入有效的变换参数');return;}
    const before=this.snapshot(),b=this.bounds(objects)!;const cx=b.x+b.w/2,cy=b.y+b.h/2,a=rotation*Math.PI/180;
    for(const o of objects){const dx=(o.x+o.w/2-cx)*scale,dy=(o.y+o.h/2-cy)*scale;o.w*=scale;o.h*=scale;o.x=cx+dx*Math.cos(a)-dy*Math.sin(a)-o.w/2;o.y=cy+dx*Math.sin(a)+dy*Math.cos(a)-o.h/2;o.rotation+=rotation;o.opacity=Math.max(0,Math.min(1,opacity));}
    updateBoundConnectors(this.page.items,new Set(objects.map(o=>o.id)),this.page);
    this.changed(before);this.repaint();this.drawSidebar();
  }
  private async insertObject(kind:'text'|'sticky'|'link'|'table'|'formula',p:Point){
    const writable=isActiveLayerWritable(this.page);if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}rememberAnchor(this.penButtons.get(kind==='sticky'?'sticky':kind==='formula'?'formula':'text')??null);
    const startMs=this.audioRecording?.elapsedMs();
    if(kind==='formula'){
      const res=await openFormulaModal(this.app,{color:this.color,fontSize:24});
      if(!res)return;
      const rendered=await renderLatexToSvg(res.latex,res.color,res.fontSize);
      const before=this.snapshot(),key=uid();
      this.book.resources[key]={type:'image',name:'formula.svg',mime:rendered.mime,data:encode(rendered.svgBytes),size:rendered.svgBytes.byteLength};
      const w=this.infinite?rendered.width:Math.min(rendered.width,Math.max(80,this.page.width-24));
      const h=w*rendered.height/Math.max(1,rendered.width);
      const x=this.infinite?p[0]:Math.max(0,Math.min(p[0],this.page.width-w));
      const y=this.infinite?p[1]:Math.max(0,Math.min(p[1],this.page.height-h));
      const formulaItem=this.tagAudioTime(this.tagActiveLayer({...item('formula',x,y,w,h,res.color),text:rendered.latex,fontSize:res.fontSize,resource:key}),startMs);
      this.page.items.push(formulaItem);this.selection=new Set([formulaItem.id]);this.changed(before);this.setTool('lasso');this.repaint();this.drawSidebar();return;
    }
    if(kind==='text'||kind==='sticky'){
      const {pinned,...style}=this.textStyle,w=this.infinite?(kind==='sticky'?220:320):Math.min(kind==='sticky'?220:320,this.page.width-16),x=this.infinite?p[0]:Math.max(0,Math.min(p[0],this.page.width-w)),y=this.infinite?p[1]:Math.max(0,Math.min(p[1],this.page.height-140));
      const object:Item=this.tagActiveLayer({...item(kind,x,y,w,kind==='sticky'?140:100,kind==='sticky'?this.contrast(this.stickyColor):this.color),...style,text:'',backgroundColor:kind==='sticky'?this.stickyColor:undefined});
      const page=this.page;this.inlineText(object,(text,height)=>{if(!text.trim())return;const before=this.snapshot(),{pinned,...style}=this.textStyle;Object.assign(object,style,{text,color:kind==='sticky'?this.contrast(this.stickyColor):this.color});object.h=object.bh=Math.max(height,kind==='sticky'?140:60,text.split('\n').length*style.fontSize*style.lineHeight+20);this.tagAudioTime(object,startMs);page.items.push(object);this.selection=new Set([object.id]);this.changed(before);if(kind!=='text'||!pinned)this.setTool('lasso');this.repaint();this.drawSidebar();});return;
    }
    let o:Item;
    if(kind==='table'){const v=await form(this.app,'插入表格',[{key:'rows',name:'行数',value:'4',type:'number'},{key:'columns',name:'列数',value:'3',type:'number'}]);if(!v)return;const rows=Math.max(1,Math.min(50,Number(v.rows)||4)),columns=Math.max(1,Math.min(30,Number(v.columns)||3));o={...item('table',p[0],p[1],this.infinite?360:Math.min(360,this.page.width-p[0]),200,this.color),rows,columns,width:1.5};}
    else{
      const v=await form(this.app,'插入链接',[{key:'source',name:'来源',value:'manual',options:{manual:'手动输入文本或 URL',note:'从库中选择笔记 / PDF（双链）'}},{key:'text',name:'显示文字（选笔记时可留空）',value:''},{key:'target',name:'笔记路径、页面链接或 URL',value:''}]);
      if(!v)return;
      let label=v.text.trim(),target=v.target.trim();
      if(v.source==='note'){
        const picked=await pickFile(this.app,f=>['md','inkflow','penbook','pdf'].includes(f.extension.toLowerCase()),'选择要链接的笔记或 PDF');
        if(!picked)return;
        if(!label)label=picked.basename;
        target=picked.path;
      }
      if(!label)return;
      const{pinned,...style}=this.textStyle;o={...item('link',p[0],p[1],this.infinite?320:Math.min(320,Math.max(100,this.page.width-p[0]-20)),60,this.color),...style,text:label,target};
    }
    const before=this.snapshot();this.page.items.push(this.tagAudioTime(this.tagActiveLayer(o),startMs));this.selection=new Set([o.id]);this.changed(before);this.setTool('lasso');this.repaint();this.drawSidebar();
  }
  private async editItem(o:Item,point?:Point){
    if(o.pdfNative||o.pdfMarkup&&!['text','sticky'].includes(o.kind)){
      if(isItemLockedOnPage(o,this.page)){new Notice('请先解锁对象、图层或页面');return;}
      const metadata=o.pdfNative??o.pdfMarkup!,book=this.book,page=this.page,value=await form(this.app,`PDF 批注 · ${metadata.subtype}`,[{key:'contents',name:'批注备注',value:o.text??o.pdfMarkup?.contents??'',type:'textarea'},{key:'author',name:'作者',value:metadata.author??''},{key:'subject',name:'主题',value:metadata.subject??''}]);
      if(!value||this.book!==book||!page.items.includes(o))return;const before=this.snapshot();if(o.pdfNative)o.text=value.contents;else o.pdfMarkup!.contents=value.contents;metadata.author=value.author;if(value.subject||metadata.subject!==undefined)metadata.subject=value.subject;this.changed(before);this.repaint();this.drawSidebar();return;
    }
    if(o.kind==='formula'){
      if(isItemLockedOnPage(o,this.page)){new Notice('请先解锁对象、图层或页面');return;}
      const book=this.book,page=this.page;
      const res=await openFormulaModal(this.app,{latex:o.text??'',color:o.color,fontSize:o.fontSize??24});
      if(!res||this.book!==book||!page.items.includes(o))return;
      const rendered=await renderLatexToSvg(res.latex,res.color,res.fontSize);
      const before=this.snapshot(),key=uid();
      this.book.resources[key]={type:'image',name:'formula.svg',mime:rendered.mime,data:encode(rendered.svgBytes),size:rendered.svgBytes.byteLength};
      o.resource=key;o.text=rendered.latex;o.color=res.color;o.fontSize=res.fontSize;
      o.w=rendered.width;o.h=rendered.height;o.bw=rendered.width;o.bh=rendered.height;
      this.changed(before);this.repaint();this.drawSidebar();return;
    }
    if(o.kind==='table'){
      if(isItemLockedOnPage(o,this.page)){new Notice('请先解锁对象、图层或页面');return;}
      const p=point&&localPoint(o,point[0],point[1]),cell=p?[Math.min((o.rows??4)-1,Math.max(0,Math.floor(p[1]/o.bh*(o.rows??4)))),Math.min((o.columns??3)-1,Math.max(0,Math.floor(p[0]/o.bw*(o.columns??3))))]as[number,number]:undefined;
      const value=await editTable(this.app,o,cell);if(value){const before=this.snapshot();Object.assign(o,value);this.changed(before);this.repaint();this.drawSidebar();}return;
    }
    if(isItemLockedOnPage(o,this.page)){new Notice('请先解锁对象、图层或页面');return;}
    if(o.kind==='link'){
      const book=this.book,page=this.page;
      const v=await form(this.app,'编辑链接',[{key:'text',name:'显示文字',value:o.text??''},{key:'target',name:'笔记路径、页面链接或 URL',value:o.target??''}]);
      if(!v||this.book!==book||!page.items.includes(o))return;
      const nextText=v.text.trim(),nextTarget=v.target.trim();
      if(!nextText||(nextText===(o.text??'')&&nextTarget===(o.target??'')))return;
      const before=this.snapshot();o.text=nextText;o.target=nextTarget;this.changed(before);this.repaint();this.drawSidebar();return;
    }
    if(o.kind==='shape'&&!['line','arrow','polyline'].includes(o.shape??'')){
      this.selection=new Set([o.id]);this.textStyle={...this.textStyle,fontSize:o.fontSize??16,font:o.font??'sans-serif',bold:o.bold??false,italic:o.italic??false,align:o.align??'center',lineHeight:o.lineHeight??1.35};
      this.inlineText(o,text=>{
        const same=text===(o.text??'')&&this.textStyle.fontSize===(o.fontSize??16)&&this.textStyle.font===(o.font??'sans-serif')&&this.textStyle.bold===(o.bold??false)&&this.textStyle.italic===(o.italic??false)&&this.textStyle.align===(o.align??'center')&&this.textStyle.lineHeight===(o.lineHeight??1.35);
        if(same)return;
        const before=this.snapshot();o.text=text;o.fontSize=this.textStyle.fontSize;o.font=this.textStyle.font;o.bold=this.textStyle.bold;o.italic=this.textStyle.italic;o.align=this.textStyle.align;o.lineHeight=this.textStyle.lineHeight;this.changed(before);this.repaint();this.drawSidebar();
      });return;
    }
    if(!['text','sticky'].includes(o.kind))return this.transform();
    this.selection=new Set([o.id]);this.textStyle={...this.textStyle,fontSize:o.fontSize??22,font:o.font??'sans-serif',bold:o.bold??false,italic:o.italic??false,align:o.align??'left',lineHeight:o.lineHeight??1.4};this.setTool('text');rememberAnchor(this.penButtons.get('text')??null);
    this.inlineText(o,(text,height)=>{
      if(text===(o.text??'')&&Math.abs(height-o.h)<0.5&&Math.abs(height-o.bh)<0.5)return;
      const before=this.snapshot();o.text=text;o.h=o.bh=height;this.changed(before);this.repaint();this.drawSidebar();
    });
  }
  private inlineText(object:Item,commit:(text:string,height:number)=>void){
    this.inlineEditor?.finish(true);const surface=this.surfaces.find(s=>s.page.id===this.page.id);if(!surface)return;
    const isShape=object.kind==='shape';
    const textarea=document.body.createDiv({cls:`pb-inline-text${isShape?' pb-inline-shape':''}`,attr:{contenteditable:'true',role:'textbox','aria-multiline':'true','aria-label':object.kind==='sticky'?'便签文字':isShape?'图形标签':'文本框文字','data-placeholder':'输入文字'}});textarea.tabIndex=0;textarea.textContent=object.text??'';
    const position=()=>{const bounds=surface.sheet.getBoundingClientRect();
      let left:number,top:number;
      if(this.infinite){const [sx,sy]=worldToScreen(object.x,object.y,this.camera,{w:Math.max(1,bounds.width),h:Math.max(1,bounds.height)});left=bounds.left+sx;top=bounds.top+sy;}
      else{left=bounds.left+object.x*this.zoom;top=bounds.top+object.y*this.zoom;}
      const width=object.w*this.zoom,minHeight=object.h*this.zoom;
      textarea.style.left=`${left}px`;textarea.style.top=`${top}px`;
      textarea.style.width=`${width}px`;textarea.style.minHeight=`${minHeight}px`;if(isShape)textarea.style.height=`${minHeight}px`;
      if(!object.rotation&&this.stage?.isConnected){
        const sr=this.stage.getBoundingClientRect(),eh=Math.max(minHeight,textarea.offsetHeight||minHeight);
        const ct=Math.max(0,sr.top-top),cr=Math.max(0,left+width-sr.right),cb=Math.max(0,top+eh-sr.bottom),cl=Math.max(0,sr.left-left);
        textarea.style.clipPath=ct||cr||cb||cl?`inset(${ct}px ${cr}px ${cb}px ${cl}px)`:'';
      }else textarea.style.clipPath='';
    };position();textarea.style.transform=`rotate(${object.rotation}deg)`;
    textarea.style.background=object.kind==='sticky'?object.backgroundColor??this.stickyColor:'transparent';
    const refresh=()=>{textarea.style.fontFamily=this.textStyle.font;textarea.style.fontSize=`${this.textStyle.fontSize*this.zoom}px`;textarea.style.fontWeight=this.textStyle.bold?'bold':'normal';textarea.style.fontStyle=this.textStyle.italic?'italic':'normal';textarea.style.lineHeight=String(this.textStyle.lineHeight);textarea.style.textAlign=this.textStyle.align;textarea.style.color=object.kind==='sticky'?(object.color||this.contrast(object.backgroundColor??this.stickyColor)):(isShape?object.color:this.color);};
    const events=new AbortController(),inputScope=new Scope();this.app.keymap.pushScope(inputScope);let finished=false,composing=false;
    const finish=(save:boolean)=>{if(finished)return;finished=true;const text=textarea.innerText.replace(/\n$/,'');const nextHeight=!isShape?Math.max(object.h,textarea.scrollHeight/this.zoom):object.h;events.abort();this.app.keymap.popScope(inputScope);textarea.remove();this.inlineEditor=undefined;this.inlineEditingId=undefined;this.inlineReposition=undefined;if(save)commit(text,nextHeight);this.repaint();};
    this.inlineEditor={finish,refresh};this.inlineEditingId=object.id;this.inlineReposition=position;refresh();this.repaint();
    textarea.oninput=()=>{if(isShape)return;textarea.setCssProps({height:'auto'});textarea.setCssProps({height:`${Math.max(object.h*this.zoom,textarea.scrollHeight)}px`});position();};
    document.addEventListener('scroll',position,{capture:true,signal:events.signal});window.addEventListener('resize',position,{signal:events.signal});
    textarea.addEventListener('paste',e=>{e.preventDefault();e.stopPropagation();document.execCommand('insertText',false,e.clipboardData?.getData('text/plain')??'');},{signal:events.signal});
    textarea.addEventListener('compositionstart',()=>{composing=true;},{signal:events.signal});
    textarea.addEventListener('compositionend',()=>{composing=false;textarea.oninput?.(new Event('input') as InputEvent);},{signal:events.signal});
    // Keep Obsidian's leaf activation and canvas handlers from stealing the native caret.
    for(const type of ['pointerdown','pointerup','click','dblclick'])textarea.addEventListener(type,e=>e.stopPropagation(),{signal:events.signal});
    textarea.addEventListener('keydown',e=>{e.stopPropagation();if(composing||e.isComposing||e.keyCode===229)return;if(e.key==='Escape'){e.preventDefault();finish(false);}else if((e.key==='Enter'||e.key.toLowerCase()==='s')&&(e.metaKey||e.ctrlKey)){e.preventDefault();finish(true);void this.flush();}},{signal:events.signal});
    document.addEventListener('pointerdown',e=>{const target=e.target as HTMLElement;if(!composing&&!textarea.contains(target)&&!target.closest('.pb-tool-context,.pb-popover'))finish(true);},{capture:true,signal:events.signal});
    textarea.focus({preventScroll:true});const range=document.createRange();range.selectNodeContents(textarea);range.collapse(false);const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);
    // Creation runs during canvas pointerup; focus again after its follow-up click has settled.
    requestAnimationFrame(()=>{if(!finished&&textarea.isConnected)textarea.focus({preventScroll:true});});
    const restoreFocus=()=>{if(!finished&&!composing&&textarea.isConnected&&document.hasFocus()&&document.activeElement!==textarea)textarea.focus({preventScroll:true});};
    // Obsidian activates a canvas leaf after the pointer sequence and can focus its root later.
    document.addEventListener('focusin',e=>{const target=e.target as HTMLElement;if(target===this.root||target===surface.ui)queueMicrotask(restoreFocus);},{signal:events.signal});
    window.addEventListener('focus',()=>requestAnimationFrame(restoreFocus),{signal:events.signal});
    textarea.addEventListener('click',restoreFocus,{signal:events.signal});
    window.setTimeout(restoreFocus,80);
  }
  private async cropImage(o:Item){
    if(isItemLockedOnPage(o,this.page)){new Notice('请先解锁对象、图层或页面');return;}
    const surface=!this.infinite?this.surfaces.find(s=>s.page===this.page):undefined;
    if(surface?.sheet.isConnected&&Math.abs(o.rotation)<0.5&&o.w*this.zoom>=24&&o.h*this.zoom>=24){
      this.activeCropCleanup?.();
      const prev=o.crop??{x:0,y:0,w:1,h:1};
      const book=this.book,page=this.page;
      this.activeCropCleanup=openVisualCropOverlay({
        host:surface.sheet,
        bounds:{left:o.x*this.zoom,top:o.y*this.zoom,width:o.w*this.zoom,height:o.h*this.zoom},
        initial:{x:0.05,y:0.05,w:0.9,h:0.9},
        title:'裁剪图片',
        onConfirm:c=>{
          this.activeCropCleanup=undefined;
          if(this.book!==book||!page.items.includes(o))return;
          const before=this.snapshot();
          if(c.x===0&&c.y===0&&c.w===1&&c.h===1&&o.crop){
            delete o.crop;
          }else{
            o.crop={x:prev.x+c.x*prev.w,y:prev.y+c.y*prev.h,w:c.w*prev.w,h:c.h*prev.h};
            o.x+=c.x*o.w;o.y+=c.y*o.h;o.w*=c.w;o.h*=c.h;
          }
          this.changed(before);this.repaint();this.drawSidebar();
        },
        onCancel:()=>{this.activeCropCleanup=undefined;},
      });
      return;
    }
    const v=await form(this.app,'裁剪图片（百分比）',[{key:'x',name:'左边起点 %',value:String((o.crop?.x??0)*100),type:'number'},{key:'y',name:'上边起点 %',value:String((o.crop?.y??0)*100),type:'number'},{key:'w',name:'保留宽度 %',value:String((o.crop?.w??1)*100),type:'number'},{key:'h',name:'保留高度 %',value:String((o.crop?.h??1)*100),type:'number'}]);if(!v)return;const x=Number(v.x)/100,y=Number(v.y)/100,w=Number(v.w)/100,h=Number(v.h)/100;if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1||y+h>1){new Notice('裁剪区域必须在图片范围内');return;}const before=this.snapshot();o.crop={x,y,w,h};this.changed(before);this.repaint();
  }
  private async openLink(target:string){
    if(target.startsWith('obsidian://')){window.open(target);return;}if(target.startsWith('#')){this.goToId(target.slice(1));return;}
    if(/^https?:\/\//.test(target)){window.open(target,'_blank','noopener');return;}
    await this.app.workspace.openLinkText(target,this.file?.path??'',false);
  }
  canShortcut(action:ShortcutAction,target:Element|null=document.activeElement){
    if(!this.valid||this.closed||this.inlineEditor||target?.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),.modal,.pb-popover'))return false;
    if(this.infinite&&['previous-page','next-page','first-page','last-page','new-page','ruler','review','excerpt'].includes(action))return false;
    if(this.page.locked&&EDIT_ACTIONS.has(action))return false;
    if(SELECTION_ACTIONS.has(action)&&!this.selection.size)return false;
    if(action==='paste-internal'&&!this.clipboard)return false;
    return true;
  }
  private key(e:KeyboardEvent){
    if(e.defaultPrevented||e.isComposing||e.keyCode===229)return false;
    const target=e.target instanceof Element?e.target:null;
    if((e.code==='Space'||e.key===' ')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!this.inlineEditor&&!target?.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),.modal,.pb-popover')){
      e.preventDefault();e.stopPropagation();if(!this.spacePanning){this.spacePanning=true;this.stage?.addClass('pb-space-pan');}return true;
    }
    const action=shortcutAction(e);
    if(!action||!this.canShortcut(action,target))return false;
    e.preventDefault();e.stopPropagation();
    if(!e.repeat||['left','right','up','down','zoom-in','zoom-out','thinner','thicker','next-page','previous-page'].includes(action))void this.run(()=>this.executeShortcut(action,e.shiftKey));
    return true;
  }
  async executeShortcut(action:ShortcutAction,shift=false,target:Element|null=document.activeElement){
    if(!this.canShortcut(action,target))return;
    if(action==='deselect'){this.finishGesture(false);this.selection.clear();this.repaint();this.updateSelectionBar();return;}
    await this.finishGesture(true);
    if(!this.valid||this.closed||this.page.locked&&EDIT_ACTIONS.has(action))return;
    const tools:Partial<Record<ShortcutAction,Tool>>={pen:'pen',eraser:'eraser',lasso:'lasso',hand:'hand',text:'text',shape:'shape',sticky:'sticky',link:'link',table:'table',formula:'formula',excerpt:'excerpt',laser:'laser',tape:'tape'};
    const tool=tools[action];if(tool){this.setTool(tool);return;}
    const objects=this.page.items.filter(o=>this.selection.has(o.id)),editable=objects.filter(o=>!isItemLockedOnPage(o,this.page));
    const mutate=(fn:()=>void)=>{const before=this.snapshot();fn();this.changed(before);this.repaint();this.drawSidebar();};
    switch(action){
      case 'select-all':this.setTool('lasso');this.selection=new Set(this.page.items.filter(o=>isItemVisibleOnPage(o,this.page,Boolean(this.plugin.settings.showResolved))&&!isItemLockedOnPage(o,this.page)).map(o=>o.id));this.repaint();this.updateSelectionBar();break;
      case 'undo':await this.undo();break;case 'redo':await this.redo();break;case 'save':await this.flush();break;
      case 'copy':this.copySelection();break;
      case 'cut':if(editable.length){this.copySelection(editable,false);mutate(()=>{this.page.items=this.page.items.filter(o=>!editable.includes(o));clearDanglingBindings(this.page.items);this.selection.clear();});}break;
      case 'delete':if(editable.length)mutate(()=>{this.page.items=this.page.items.filter(o=>!editable.includes(o));clearDanglingBindings(this.page.items);this.selection.clear();});break;
      case 'paste-internal':this.pasteSelection();break;
      case 'duplicate':if(objects.length){const previous=this.clipboard;try{this.copySelection(objects,false);this.pasteSelection();}finally{this.clipboard=previous;}}break;
      case 'lock':if(objects.length)mutate(()=>{const locked=!objects.every(o=>o.locked);objects.forEach(o=>o.locked=locked);});break;
      case 'group':if(editable.length>1)mutate(()=>{const group=uid();editable.forEach(o=>o.group=group);});break;
      case 'ungroup':if(editable.some(o=>o.group))mutate(()=>editable.forEach(o=>delete o.group));break;
      case 'front':case 'back':if(editable.length)mutate(()=>{const rest=this.page.items.filter(o=>!editable.includes(o));this.page.items=action==='front'?[...rest,...editable]:[...editable,...rest];});break;
      case 'raise':case 'lower':if(editable.length)mutate(()=>{const items=this.page.items,selected=new Set(editable);if(action==='raise'){for(let i=items.length-2;i>=0;i--)if(selected.has(items[i])&&!selected.has(items[i+1]))[items[i],items[i+1]]=[items[i+1],items[i]];}else for(let i=1;i<items.length;i++)if(selected.has(items[i])&&!selected.has(items[i-1]))[items[i],items[i-1]]=[items[i-1],items[i]];});break;
      case 'left':case 'right':case 'up':case 'down':if(editable.length)mutate(()=>{const step=shift?10:1;for(const o of editable){o.x+=action==='left'?-step:action==='right'?step:0;o.y+=action==='up'?-step:action==='down'?step:0;}updateBoundConnectors(this.page.items,new Set(editable.map(o=>o.id)),this.page);});break;
      case 'edit':if(editable.length===1)await this.editItem(editable[0]);break;case 'transform':await this.transform();break;
      case 'previous-page':this.navigate(-1);break;case 'next-page':this.navigate(1);break;case 'first-page':this.goTo(0);break;case 'last-page':this.goTo(this.book.pages.length-1);break;
      case 'zoom-in':this.setZoom(this.zoom*1.2);break;case 'zoom-out':this.setZoom(this.zoom/1.2);break;case 'zoom-reset':this.setZoom(1);break;case 'fit':this.fit();break;
      case 'thinner':case 'thicker':{const delta=action==='thinner'?-1:1;if(this.tool==='eraser')this.setEraserSize(this.eraserSize+delta*2);else this.setPenWidth(Math.max(.5,Math.min(30,this.width+delta*.5)));this.drawContext();break;}
      case 'search':this.ensurePdfSearch().open();break;
      case 'sidebar':this.root.toggleClass('pb-sidebar-hidden',!this.root.hasClass('pb-sidebar-hidden'));this.drawSidebar();this.drawToolbar();break;
      case 'immersive':this.root.toggleClass('pb-immersive',!this.root.hasClass('pb-immersive'));this.drawSidebar();this.drawToolbar();this.updateFloatingPill();break;
      case 'reading':this.pdfSelectionBar.hide();this.reading=!this.reading;this.refreshPagesPreserveScroll();this.drawToolbar();break;
      case 'ruler':this.toggleRuler();break;
      case 'review':this.toggleReviewMode();break;
      case 'reading-filter':this.cycleReadingFilter();break;
      case 'sync-annotations':await this.syncAnnotationsToMarkdown();break;
      case 'new-page':this.addPage();break;case 'export-pdf':await this.exportDialog();break;case 'page-link':await this.copyLink();break;
    }
  }
  private async pasteEvent(e:ClipboardEvent){const el=e.target instanceof Element?e.target:null;if(el?.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),.modal,.pb-popover'))return;const writable=isActiveLayerWritable(this.page);if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}const image=Array.from(e.clipboardData?.items??[]).find(i=>i.type.startsWith('image/'))?.getAsFile();if(image){e.preventDefault();await this.run(()=>this.importFile(image));return;}const text=e.clipboardData?.getData('text/plain');if(text){e.preventDefault();const before=this.snapshot(),w=this.infinite?400:Math.min(400,this.page.width-32),h=240;const [x,y]=this.infinite?[this.camera.x-w/2,this.camera.y-h/2]:this.visiblePagePlacement(w,h);const pasted=this.tagActiveLayer({...item('text',x,y,w,h,this.color),text,fontSize:22});this.page.items.push(pasted);this.selection=new Set([pasted.id]);this.changed(before);this.repaint();this.drawSidebar();}}
  private addPage(){if(this.infinite)return;const before=this.snapshot();const p=newPage(this.page.paper);p.width=this.page.width;p.height=this.page.height;p.color=this.page.color;p.spacing=this.page.spacing;this.book.pages.splice(this.index+1,0,p);if(this.layout!=='continuous')this.index++;this.selection.clear();this.changed(before);this.refreshPagesPreserveScroll();if(this.layout==='continuous')new Notice(`已在第 ${this.index+1} 页后插入空白页`);}
  private applyInfiniteBackground(draft:{paper:Paper;color:string;spacing:number;showGuides:boolean}){
    if(this.page.locked){new Notice('画布已锁定，请先解锁');return;}
    const styleChanged=this.page.paper!==draft.paper||this.page.color!==draft.color||this.page.spacing!==draft.spacing;
    if(styleChanged){const before=this.snapshot();this.page.paper=draft.paper;this.page.color=draft.color;this.page.spacing=draft.spacing;this.showGuides=draft.showGuides;this.syncViewportToBook();this.changed(before);}
    else{this.showGuides=draft.showGuides;this.syncViewportToBook();this.persistViewport();}
    this.drawToolbar();this.renderInfiniteFrame(true);
  }
  private pageMenu(e?:MouseEvent){const menu=new Menu();const add=(title:string,fn:()=>void|Promise<void>)=>menu.addItem(i=>i.setTitle(title).setIcon(`pb-${actionIcon(title)}`).onClick(()=>void this.run(fn)));
    if(this.infinite){
      add('添加视角书签',()=>this.addViewportBookmark());
      add('画布背景与参考线',()=>infiniteTemplatePicker(toolAnchor()??this.toolbarRight,this.page,this.showGuides,d=>this.applyInfiniteBackground(d)));
      add(this.showGuides?'隐藏 A4 参考虚线':'显示 A4 参考虚线',()=>this.toggleGuides());
      add('适应全部内容',()=>this.fit());
      add('回到原点',()=>this.resetOrigin());
      add('复制嵌入链接（![[...]]）',()=>this.copyEmbedLink());
      if(this.clipboard)add('粘贴选区',()=>this.pasteSelection());
      add('导入 PDF 或图片…',()=>this.importMenu());
      add('清空画布内容…',()=>this.clearPage());
      if(e)menu.showAtMouseEvent(e);else this.showMenu(menu);return;
    }
    add('页面设置、标题与标签',()=>this.pageProperties());add(this.page.bookmark?'取消书签':'添加书签',()=>{const before=this.snapshot();this.page.bookmark=!this.page.bookmark;this.changed(before);this.drawSidebar();});
    add('页面文字识别 / 摘要（OCR）…',()=>this.editPageOcr());
    add('复制页面',()=>this.copyPage());
    add('插入空白页面',()=>this.addPage());add('移动至页码…',()=>this.movePage());add('复制到其他笔记本…',()=>this.transferPage(false));add('移动到其他笔记本…',()=>this.transferPage(true));
    add('复制页面链接',()=>this.copyLink());add('复制嵌入链接（![[...]]）',()=>this.copyEmbedLink());add('将此页设为纸张模板',()=>this.saveTemplate());add('更换图片背景',()=>this.importImageBackground());
    add('扩展页面留白…',()=>this.expandMarginsDialog());
    if(this.page.background)add('移除背景（可撤销）',()=>{if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}const before=this.snapshot();delete this.page.background;delete this.page.backgroundMargins;this.changed(before);this.refreshPagesPreserveScroll();});
    if(this.page.background&&this.book.resources[this.page.background.resource]?.type==='pdf')add('裁切 PDF 页面…',()=>this.cropPdfPage());
    add('清空页面内容…',()=>this.clearPage());add('删除页面…',()=>this.deletePage());if(e)menu.showAtMouseEvent(e);else this.showMenu(menu);
  }
  private moreMenu(){const anchor=toolAnchor()??this.toolbarRight;popover(anchor,(panel,close)=>{panel.addClass('pb-more-panel');panelHeader(panel,'更多',close);const act=(fn:()=>void|Promise<void>)=>()=>{close();void this.run(fn);};
    if(this.infinite){
      const g=section(panel),pageRow=g.createDiv('pb-page-summary');pageRow.createEl('strong',{text:'无界画布'});const thumb=pageRow.createEl('canvas');thumb.width=36;thumb.height=48;drawInfiniteBackground(thumb.getContext('2d')!,this.page,{x:0,y:0,zoom:0.5},{w:36,h:48},this.showGuides,1,false);
      row(g,'添加视角书签',act(()=>this.addViewportBookmark()),'','bookmark');
      row(g,'画布背景与参考线',()=>infiniteTemplatePicker(anchor,this.page,this.showGuides,d=>this.applyInfiniteBackground(d)),'','palette');
      row(g,'适应全部内容',act(()=>this.fit()),'','fit');
      row(g,'回到原点',act(()=>this.resetOrigin()),'','origin');
      row(g,'显示或隐藏小地图',act(()=>this.toggleMinimap()),this.minimapVisible?'已开启':'已关闭','minimap');
      row(g,'语音录制与笔迹回放',act(()=>this.toggleAudioBar()),'','mic');
      row(g,'护眼阅读滤镜',act(()=>this.cycleReadingFilter()),this.plugin.settings.readingFilter==='warm'?'暖色':this.plugin.settings.readingFilter==='dark'?'暗色':this.plugin.settings.readingFilter==='auto'?'跟随主题':'关闭','moon');
      const remove=section(panel,'清空画布');row(remove,'删除特定项目',act(()=>this.removeItems(anchor)),'','delete');row(remove,'清空画布内容',act(()=>this.clearPage()),'',undefined,true);
      const settings=section(panel,'设置');row(settings,this.page.locked?'解锁画布':'锁定画布',()=>{const before=this.snapshot();this.page.locked=!this.page.locked;this.changed(before);this.drawSidebar();close();},'',this.page.locked?'unlock':'lock');toggle(settings,'显示已解决的便签',this.plugin.settings.showResolved,v=>{this.plugin.settings.showResolved=v;void this.plugin.saveSettings();this.repaint();});toggle(settings,'显示 A4 分页参考虚线',this.showGuides,v=>{this.showGuides=v;this.syncViewportToBook();this.persistViewport();this.drawToolbar();this.renderInfiniteFrame(true);});
      new Setting(settings).setName('边栏').addDropdown(d=>d.addOptions({left:'左边',right:'右边'}).setValue(this.plugin.settings.leftHanded?'right':'left').onChange(v=>{this.plugin.settings.leftHanded=v==='right';this.root.toggleClass('pb-left',v==='right');void this.plugin.saveSettings();}));row(settings,'触控笔和防误触',()=>this.inputPanel(anchor),'','pen');
      const extra=section(panel,'笔记本');row(extra,'笔记本属性',act(()=>this.bookProperties()),'','notebook');row(extra,'导入 PDF 或图片到画布',act(()=>this.importMenu()),'','import');row(extra,'将文本笔记插入画布',act(()=>this.insertMarkdown()),'','text');row(extra,'同步批注到 Markdown 笔记…',act(()=>this.syncAnnotationsToMarkdown()),'','markdown');row(extra,'保存 Markdown 索引',act(()=>this.exportIndex()),'','file');row(extra,'清理冗余资源',act(()=>void this.pruneBookResources(true)),'','delete');
      return;
    }
    const g=section(panel),pageRow=g.createDiv('pb-page-summary');pageRow.createEl('strong',{text:`页面 ${this.index+1}`});const thumb=pageRow.createEl('canvas');thumb.width=36;thumb.height=48;const ctx=thumb.getContext('2d')!;ctx.scale(36/this.page.width,48/this.page.height);this.renderer.paper(ctx,this.page);
    row(g,this.page.bookmark?'取消收藏':'添加到收藏夹',()=>{const before=this.snapshot();this.page.bookmark=!this.page.bookmark;this.changed(before);this.drawSidebar();close();},'','bookmark');
    row(g,'拷贝页面',act(()=>this.copyPage()),'','copy');row(g,'旋转页面',act(()=>this.rotatePage()),'','rotate');row(g,'扩展页面留白…',act(()=>this.expandMarginsDialog()),'','margins');row(g,'页面文字识别 / 摘要（OCR）…',act(()=>this.editPageOcr()),this.page.ocr?.trim()?'已填':'','ocr');row(g,'将页面添加到大纲',act(async()=>{const v=await form(this.app,'大纲标题',[{key:'title',name:'标题',value:this.page.outline??this.page.title}]);if(v){const before=this.snapshot();this.page.outline=v.title;this.changed(before);this.drawSidebar();}}),'','outline');
    row(g,'更改模板',()=>{if(this.page.locked){new Notice('页面已锁定，请先解锁');close();return;}templatePicker(anchor,this.page,draft=>{const before=this.snapshot();this.page.paper=draft.paper;this.page.color=draft.color;this.page.width=draft.width;this.page.height=draft.height;this.changed(before);this.refreshPagesPreserveScroll();});},'','palette');row(g,'前往页面',act(()=>this.contents()),`1–${this.book.pages.length}`,'next');
    const study=section(panel,'学习与阅读');
    row(study,'主动回忆复习模式',act(()=>this.toggleReviewMode()),this.reviewSession.active?'进行中':'','review');
    row(study,'虚拟直尺',act(()=>this.toggleRuler()),this.rulerState.visible?'已显示':'','ruler');
    row(study,'区域摘录',act(()=>this.setTool('excerpt')),'','excerpt');
    row(study,'语音录制与笔迹回放',act(()=>this.toggleAudioBar()),this.audioRecording?'录音中':'','mic');
    row(study,'护眼阅读滤镜',act(()=>this.cycleReadingFilter()),this.plugin.settings.readingFilter==='warm'?'暖色':this.plugin.settings.readingFilter==='dark'?'暗色':this.plugin.settings.readingFilter==='auto'?'跟随主题':'关闭','moon');
    const remove=section(panel,'清空页面或删除页面');row(remove,'删除特定项目',act(()=>this.removeItems(anchor)),'','delete');row(remove,'清除页面',act(()=>this.clearPage()),'',undefined,true);row(remove,'删除当前页',act(()=>this.deletePage()),'','delete',true);
    const settings=section(panel,'设置');row(settings,this.page.locked?'解锁页面':'锁定页面',()=>{const before=this.snapshot();this.page.locked=!this.page.locked;this.changed(before);this.refreshPagesPreserveScroll();close();},'',this.page.locked?'unlock':'lock');toggle(settings,'显示已解决的便签',this.plugin.settings.showResolved,v=>{this.plugin.settings.showResolved=v;void this.plugin.saveSettings();this.repaint();});
    new Setting(settings).setName('滚动方向').addDropdown(d=>d.addOptions({vertical:'垂直',horizontal:'水平'}).setValue(this.plugin.settings.scrollDirection).onChange(v=>{this.plugin.settings.scrollDirection=v as 'vertical'|'horizontal';void this.plugin.saveSettings();this.layout='continuous';this.drawPages();this.drawFooter();}));new Setting(settings).setName('边栏').addDropdown(d=>d.addOptions({left:'左边',right:'右边'}).setValue(this.plugin.settings.leftHanded?'right':'left').onChange(v=>{this.plugin.settings.leftHanded=v==='right';this.root.toggleClass('pb-left',v==='right');void this.plugin.saveSettings();}));row(settings,'触控笔和防误触',()=>this.inputPanel(anchor),'','pen');
    const extra=section(panel,'笔记本');row(extra,'笔记本属性',act(()=>this.bookProperties()),'','notebook');row(extra,'页面设置',act(()=>this.pageProperties()),'','settings');row(extra,'导入 PDF、图片或模板',act(()=>this.importMenu()),'','import');row(extra,'更多页面操作',act(()=>this.pageMenu()));row(extra,'将文本笔记插入页面',act(()=>this.insertMarkdown()),'','text');row(extra,'同步批注到 Markdown 笔记…',act(()=>this.syncAnnotationsToMarkdown()),'','markdown');row(extra,'导出闪卡（Spaced Repetition）…',act(()=>this.exportFlashcards()),'','review');row(extra,'保存 Markdown 索引',act(()=>this.exportIndex()),'','file');row(extra,'清理冗余资源',act(()=>void this.pruneBookResources(true)),'','delete');
  });}
  private copyPage(){const before=this.snapshot(),[p]=copyPages([this.page],this.book,this.book);this.book.pages.splice(this.index+1,0,p);if(this.layout!=='continuous')this.index++;this.changed(before);this.refreshPagesPreserveScroll();}
  private rotatePage(){if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}const before=this.snapshot(),p=this.page,oldHeight=p.height;rotateCrop(p);for(const o of p.items){const x=o.x+o.w/2,y=o.y+o.h/2;o.x=oldHeight-y-o.w/2;o.y=x-o.h/2;o.rotation=(o.rotation+90)%360;}[p.width,p.height]=[p.height,p.width];p.backgroundRotation=((p.backgroundRotation??0)+90)%360;updateBoundConnectors(p.items,new Set(p.items.map(o=>o.id)),p);this.pdfSearch?.clearCache(p.id);this.changed(before);this.refreshPagesPreserveScroll();}
  private async cropPdfPage(){
    if(this.page.locked){new Notice('请先解锁页面');return;}
    const p=this.page;
    const surface=!this.infinite?this.surfaces.find(s=>s.page===p):undefined;
    if(surface?.sheet.isConnected&&p.width*this.zoom>=40&&p.height*this.zoom>=40){
      this.activeCropCleanup?.();
      const book=this.book;
      this.activeCropCleanup=openVisualCropOverlay({
        host:surface.sheet,
        bounds:{left:0,top:0,width:p.width*this.zoom,height:p.height*this.zoom},
        initial:{x:0.04,y:0.04,w:0.92,h:0.92},
        title:'裁切 PDF 页面',
        onConfirm:c=>{
          this.activeCropCleanup=undefined;
          if(this.book!==book||!book.pages.includes(p))return;
          const left=Math.round(c.x*p.width),top=Math.round(c.y*p.height),w=Math.round(c.w*p.width),h=Math.round(c.h*p.height);
          if(w<40||h<40){new Notice('裁切后的页面尺寸过小');return;}
          const before=this.snapshot();
          cropPage(p,left,top,w,h);
          this.pdfSearch?.clearCache(p.id);
          this.selection.clear();
          this.changed(before);
          this.refreshPagesPreserveScroll();
        },
        onCancel:()=>{this.activeCropCleanup=undefined;},
      });
      return;
    }
    const value=await form(this.app,'裁切 PDF 页面',[{key:'left',name:'左侧裁去（px）',value:'0',type:'number'},{key:'top',name:'上方裁去（px）',value:'0',type:'number'},{key:'right',name:'右侧裁去（px）',value:'0',type:'number'},{key:'bottom',name:'下方裁去（px）',value:'0',type:'number'}]);if(!value)return;
    const left=Number(value.left),top=Number(value.top),right=Number(value.right),bottom=Number(value.bottom);if(right<0||bottom<0)throw new Error('裁切边距不能为负数');const before=this.snapshot();cropPage(p,left,top,p.width-left-right,p.height-top-bottom);this.pdfSearch?.clearCache(p.id);this.selection.clear();this.changed(before);this.refreshPagesPreserveScroll();
  }
  private removeItems(anchor:HTMLElement){popover(anchor,(panel,close)=>{panelHeader(panel,'删除特定项目',close);const kinds=new Set<Item['kind']>();const g=section(panel);for(const[kind,name]of[['stroke','笔迹'],['text','文本'],['shape','图形'],['formula','公式'],['image','图片'],['sticky','便签'],['tape','胶带'],['link','链接'],['table','表格']]as[Item['kind'],string][])toggle(g,name,false,v=>v?kinds.add(kind):kinds.delete(kind));new Setting(panel).addButton(b=>b.setButtonText('删除选定类型').setWarning().onClick(async()=>{close();if(!kinds.size||this.page.locked||!await confirmAction(this.app,'删除特定项目','删除选定类型的未锁定对象？可撤销。','删除'))return;const before=this.snapshot();this.page.items=this.page.items.filter(o=>isItemLockedOnPage(o,this.page)||!kinds.has(o.kind));clearDanglingBindings(this.page.items);this.changed(before);this.repaint();this.drawSidebar();}));});}
  private inputPanel(anchor:HTMLElement){popover(anchor,(panel,close)=>{panelHeader(panel,'触控笔和防误触',close);const g=section(panel);toggle(g,'启用 S Pen',this.plugin.settings.penEnabled,v=>{this.plugin.settings.penEnabled=v;void this.plugin.saveSettings();});toggle(g,'允许手指书写',this.fingerInk,v=>{this.fingerInk=v;this.plugin.settings.fingerInk=v;void this.plugin.saveSettings();});toggle(g,'双指轻点撤销 / 三指轻点重做',this.plugin.settings.touchUndoRedo!==false,v=>{this.plugin.settings.touchUndoRedo=v;void this.plugin.saveSettings();});toggle(g,'左手布局',this.plugin.settings.leftHanded,v=>{this.plugin.settings.leftHanded=v;this.root.toggleClass('pb-left',v);void this.plugin.saveSettings();});panel.createEl('p',{cls:'pb-panel-note',text:'关闭手指书写时，手指负责平移和双指缩放。笔输入后短时间内忽略触摸，以减少掌心误触。'});});}
  private async bookProperties(){const v=await form(this.app,'笔记本属性',[{key:'title',name:'标题',value:this.book.title},{key:'tags',name:'标签（逗号分隔）',value:this.book.tags.join(', ')},{key:'cover',name:'封面颜色',value:this.book.cover,type:'color'}]);if(!v)return;const before=this.snapshot();this.book.title=v.title.trim()||this.book.title;this.book.tags=v.tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean);this.book.cover=v.cover;this.changed(before);this.drawToolbar();}
  private async pageProperties(){
    const p=this.page;
    if(p.locked){new Notice('页面已锁定，请先解锁后再修改页面设置');return;}
    const v=await form(this.app,'页面设置',[{key:'title',name:'标题',value:p.title},{key:'tags',name:'标签（逗号分隔）',value:p.tags.join(', ')},{key:'paper',name:'纸张',value:p.paper,options:PAPERS},{key:'color',name:'纸张颜色',value:p.color,type:'color'},{key:'width',name:'宽度',value:String(p.width),type:'number'},{key:'height',name:'高度',value:String(p.height),type:'number'},{key:'spacing',name:'格线间距',value:String(p.spacing),type:'number'},{key:'apply',name:'应用纸张样式',value:'page',options:{page:'仅当前页',all:'所有未锁定的非 PDF 页面'}}]);if(!v)return;
    const w=Number(v.width),h=Number(v.height);if(![w,h].every(n=>Number.isFinite(n)&&n>=100&&n<=4000)){new Notice('页面宽高应在 100 至 4000 之间');return;}
    const before=this.snapshot();p.title=v.title;p.tags=v.tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
    const targets=v.apply==='all'?this.book.pages.filter(pg=>!pg.background&&!pg.locked):[p];for(const target of targets){for(const link of target.pdfLinks??[]){link.x*=w/target.width;link.w*=w/target.width;link.y*=h/target.height;link.h*=h/target.height;}target.paper=v.paper as Paper;target.color=v.color;target.width=w;target.height=h;target.spacing=Math.max(8,Math.min(200,Number(v.spacing)||28));}this.changed(before);this.refreshPagesPreserveScroll();
  }
  private async contents(){const options:Record<string,string>={};this.book.pages.forEach((p,i)=>{options[p.id]=`${p.bookmark?'★ ':''}${i+1}. ${p.title||'未命名页面'}`;const outline=p.outline?.trim(),bookmarks=p.pdfBookmarks??[];if(outline&&!bookmarks.some(b=>b.title.trim()===outline))options[`${p.id}#outline`]=`§ ${outline} · 第 ${i+1} 页`;bookmarks.forEach((b,j)=>options[`${p.id}#${j}`]=`${'　'.repeat(Math.min(b.level,8))}${b.title} · 第 ${i+1} 页`);});const v=await form(this.app,'目录与书签',[{key:'page',name:'跳转页面',value:this.page.id,options}]);if(v)this.goToId(v.page.split('#')[0]);}
  private async movePage(){const v=await form(this.app,'移动页面',[{key:'position',name:`目标页码（1–${this.book.pages.length}）`,value:String(this.index+1),type:'number'}]);if(!v)return;const to=Math.max(0,Math.min(this.book.pages.length-1,Number(v.position)-1));if(!Number.isInteger(to))return;const before=this.snapshot();const[p]=this.book.pages.splice(this.index,1);this.book.pages.splice(to,0,p);this.index=to;this.changed(before);this.refreshPagesPreserveScroll();}
  private async clearPage(){if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}if(!await confirmAction(this.app,this.infinite?'清空画布（可撤销）':'清空当前页（可撤销）',this.infinite?'移除画布上的所有未锁定笔迹和对象？':'移除此页的所有未锁定笔迹和对象？','清空'))return;const before=this.snapshot();this.page.items=this.page.items.filter(o=>isItemLockedOnPage(o,this.page));clearDanglingBindings(this.page.items);this.selection.clear();this.changed(before);this.repaint();this.drawSidebar();}
  private async deletePage(){if(this.page.locked){new Notice('页面已锁定，请先解锁后再删除');return;}if(!await confirmAction(this.app,'删除当前页（可撤销）','确认删除此页及其笔迹？','删除'))return;const before=this.snapshot();this.book.pages.splice(this.index,1);if(!this.book.pages.length)this.book.pages.push(newPage(this.plugin.settings.paper));this.index=Math.min(this.index,this.book.pages.length-1);this.selection.clear();this.changed(before);this.refreshPagesPreserveScroll();}
  async copyLink(){if(!this.file)return;if(this.infinite){const link=`obsidian://inkflow?vault=${encodeURIComponent(this.app.vault.getName())}&file=${encodeURIComponent(this.file.path)}`;await navigator.clipboard.writeText(`[${this.book.title}](${link})`);new Notice('笔记本链接已复制');return;}const link=this.pageUrl(this.file.path,this.page.id,this.index+1);await navigator.clipboard.writeText(`[${this.book.title} · ${this.page.title||'第 '+(this.index+1)+' 页'}](${link})`);new Notice('页面链接已复制');}
  async copyEmbedLink(targetId?:string){
    if(!this.file)return;
    if(this.isPdfSidecarMode){
      const snippet=`\`\`\`inkflow\n${this.file.path}#p${this.index+1}\n\`\`\``;
      await navigator.clipboard.writeText(snippet);
      new Notice(`已复制带批注 PDF 嵌入代码块（第 ${this.index+1} 页）`);
      return;
    }
    let id=targetId;
    if(id===undefined){
      if(this.infinite){
        const active=this.activeBookmarkId?this.book.bookmarks?.find(b=>b.id===this.activeBookmarkId):undefined;
        const near=active??this.book.bookmarks?.find(b=>Math.hypot(b.x-this.camera.x,b.y-this.camera.y)<10);
        id=near?.id;
      }else{
        id=this.page.id;
      }
    }
    const embed=formatEmbedLink(this.file.path,id);
    await navigator.clipboard.writeText(embed);
    new Notice(`嵌入链接已复制：${embed}`);
  }
  private async transferObjects(){
    const selected=this.page.items.filter(o=>this.selection.has(o.id));if(!selected.length)return;
    const options:Record<string,string>={};this.book.pages.forEach((p,i)=>{if(i!==this.index)options[p.id]=`${i+1}. ${p.title||'未命名页面'}`;});
    if(!Object.keys(options).length){new Notice('请先添加另一页');return;}
    const v=await form(this.app,'选区转移',[{key:'page',name:'目标页面',value:Object.keys(options)[0],options},{key:'mode',name:'操作',value:'copy',options:{copy:'复制',move:'移动'}}]);if(!v)return;
    const target=this.book.pages.find(p=>p.id===v.page);if(!target)return;
    if(target.locked){new Notice('目标页面已锁定，无法移入对象');return;}
    const isMove=v.mode==='move';
    if(isMove&&this.page.locked){new Notice('当前页面已锁定，无法移出对象');return;}
    const sourceItems=isMove?selected.filter(o=>!isItemLockedOnPage(o,this.page)):selected;
    if(!sourceItems.length){new Notice('选中的对象均已锁定，无法移动');return;}
    const before=this.snapshot(),idMap=new Map(sourceItems.map(o=>[o.id,uid()])),groups=new Map<string,string>();
    const copies=clone(sourceItems).map(o=>{
      o.id=idMap.get(o.id)!;
      if(!isMove){o.locked=false;delete o.pdfAnnotationId;}
      if(o.group){if(!groups.has(o.group))groups.set(o.group,uid());o.group=groups.get(o.group);}
      return o;
    });
    for(const o of copies)for(const key of['startBinding','endBinding']as const){
      const binding=o[key];if(!binding)continue;
      const mapped=idMap.get(binding.itemId);
      if(mapped)binding.itemId=mapped;else delete o[key];
    }
    target.items.push(...copies);
    if(isMove){
      const movedIds=new Set(sourceItems.map(o=>o.id));
      this.page.items=this.page.items.filter(o=>!movedIds.has(o.id));
      clearDanglingBindings(this.page.items);
    }
    clearDanglingBindings(target.items);
    this.selection.clear();this.changed(before);this.repaint();
    const targetSurface=this.surfaces.find(s=>s.page===target);if(targetSurface?.visible)void this.paint(targetSurface);
    this.drawSidebar();
  }
  private pageUrl(path:string,id:string,pageNum?:number){
    const num=pageNum??(()=>{const idx=this.book?.pages?.findIndex(p=>p.id===id)??-1;return idx>=0?idx+1:undefined;})();
    return `obsidian://inkflow?vault=${encodeURIComponent(this.app.vault.getName())}&file=${encodeURIComponent(path)}&page=${encodeURIComponent(id)}${num?`&pageNum=${num}`:''}`;
  }
  private async transferPage(move:boolean){const book=this.book,page=this.page,sourcePath=this.file?.path??'',destination=await pickFile(this.app,f=>isNotebookExtension(f.extension)&&f.path!==sourcePath,'选择目标笔记本');if(!destination||this.book!==book||!book.pages.includes(page))return;
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)){const view=leaf.view;if(view instanceof InkFlowView&&view.file?.path===destination.path)await view.flushPending();}
    if(this.closed||this.book!==book||!book.pages.includes(page))return;
    let copiedId='';
    await this.app.vault.process(destination,data=>{const target=parseBook(data);if(isInfiniteBook(target))throw new Error('无法将分页移入无界笔记，请选择分页笔记本');const[copied]=copyPages([page],book,target,id=>this.pageUrl(sourcePath,id));copiedId=copied.id;target.pages.push(copied);target.modified=new Date().toISOString();return JSON.stringify(target);});
    if(move&&this.book===book){const before=this.snapshot();book.pages.splice(book.pages.indexOf(page),1);for(const p of book.pages)for(const link of p.pdfLinks??[])if(link.page===page.id){link.url=this.pageUrl(destination.path,copiedId);delete link.page;}if(!book.pages.length)book.pages.push(newPage());this.index=Math.min(this.index,book.pages.length-1);this.changed(before);this.refreshPagesPreserveScroll();}new Notice(move?'页面已移动':'页面已复制');
  }
  private importMenu(){const menu=new Menu();const add=(title:string,fn:()=>void|Promise<void>)=>menu.addItem(i=>i.setTitle(title).setIcon(`pb-${actionIcon(title)}`).onClick(()=>void this.run(fn)));
    const isMedia=(ext:string)=>['pdf','png','jpg','jpeg','webp','gif'].includes(ext.toLowerCase());
    if(this.infinite){
      add('库中的 PDF 或图片',async()=>{const f=await pickFile(this.app,f=>isMedia(f.extension),'选择 PDF 或图片');if(f)await this.importVaultFile(f);});
      add('设备上的 PDF 或图片',async()=>{const f=await localFile('.pdf,image/png,image/jpeg,image/webp,image/gif');if(f)await this.importFile(f);});
      add('将文本笔记插入画布',()=>this.insertMarkdown());
      add('导入 PDF 为独立分页笔记本',()=>this.plugin.fromPdf());
      this.showMenu(menu);return;
    }
    add('导入 PDF 为独立笔记本',()=>this.plugin.fromPdf());
    add('库中的 PDF 或图片',async()=>{const f=await pickFile(this.app,f=>isMedia(f.extension),'选择 PDF 或图片');if(f)await this.importVaultFile(f);});
    add('设备上的 PDF 或图片',async()=>{const f=await localFile('.pdf,image/png,image/jpeg,image/webp,image/gif');if(f)await this.importFile(f);});
    add('从另一个笔记本合并页面',()=>this.mergeNotebook());add('从模板文件添加页面',()=>this.loadTemplate());add('图片作为纸张背景',()=>this.importImageBackground());
    this.showMenu(menu);
  }
  async importVaultFile(file:TFile,replaceEmpty=false){
    const book=this.book,ext=file.extension.toLowerCase();
    if(isPdfExtension(ext)){
      if(this.closed||this.book!==book)throw new Error('笔记本已切换，导入已取消');
      await this.importResource({type:'pdf',name:file.name,mime:'application/pdf',data:'',size:file.stat.size,vaultPath:file.path},replaceEmpty);
      return;
    }
    const bytes=new Uint8Array(await this.app.vault.readBinary(file));
    if(this.closed||this.book!==book)throw new Error('笔记本已切换，导入已取消');
    await this.importBytes(bytes,file.name,ext==='jpg'||ext==='jpeg'?'image/jpeg':`image/${ext}`,replaceEmpty);
  }
  private async importFile(file:File){const book=this.book,bytes=new Uint8Array(await file.arrayBuffer());if(this.closed||this.book!==book)throw new Error('笔记本已切换，导入已取消');await this.importBytes(bytes,file.name,file.type||(/\.pdf$/i.test(file.name)?'application/pdf':'image/png'));}
  private async importBytes(bytes:Uint8Array,name:string,mime:string,replaceEmpty=false){
    const isPdf=mime==='application/pdf'||/\.pdf$/i.test(name);if(!isPdf&&!mime.startsWith('image/'))throw new Error('仅支持 PDF 和图片');
    await this.importResource({type:isPdf?'pdf':'image',name,mime:isPdf?'application/pdf':mime,data:encode(bytes),size:bytes.length},replaceEmpty);
  }
  private async canvasToPngBytes(c:HTMLCanvasElement):Promise<Uint8Array>{
    if(typeof c.toBlob==='function'){
      const blob=await new Promise<Blob|null>(resolve=>c.toBlob(b=>resolve(b),'image/png'));
      if(blob)return new Uint8Array(await blob.arrayBuffer());
    }
    return decode(c.toDataURL('image/png').split(',')[1]);
  }
  private async importResource(resource:Resource,replaceEmpty=false){
    const isPdf=resource.type==='pdf';
    if(this.infinite||!isPdf){
      const writable=isActiveLayerWritable(this.page);
      if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}
    }
    const key=uid(),book=this.book,before=this.snapshot(),addedKeys:string[]=[];book.resources[key]=resource;
    try{
      if(this.infinite){
        if(!isPdf){
          const img=await this.renderer.image(key,this.book),w=Math.min(img.width,640),h=w*img.height/Math.max(1,img.width);
          const placed=this.tagActiveLayer({...item('image',this.camera.x-w/2,this.camera.y-h/2,w,h,this.color),resource:key});
          this.page.items.push(placed);this.selection=new Set([placed.id]);this.changed(before);this.repaint();this.drawSidebar();return;
        }
        const result=await this.pdfs.withDocument(key,book,async pdf=>{
          let pageNums:number[],layout:'column'|'row'|'grid'='column';
          if(pdf.numPages===1){pageNums=[1];}
          else{
            const v=await form(this.app,'导入 PDF 卡片到画布',[{key:'pages',name:`页码范围（共 ${pdf.numPages} 页，如 1-5 或 1,3,5）`,value:`1-${Math.min(pdf.numPages,20)}`},{key:'layout',name:'排列方式',value:'column',options:{column:'纵向排列',row:'横向排列',grid:'网格排列'}}]);
            if(!v)return null;
            const indices=new Set<number>();
            for(const part of v.pages.split(/[,，]/)){
              const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
              if(!m)throw new Error('页码格式不正确');
              const start=Number(m[1]),end=Number(m[2]??m[1]);
              if(start<1||end>pdf.numPages||end<start)throw new Error('页码超出范围');
              for(let i=start;i<=end;i++)indices.add(i);
            }
            pageNums=[...indices].sort((a,b)=>a-b);
            if(!pageNums.length)throw new Error('未选择页面');
            layout=v.layout==='row'||v.layout==='grid'?v.layout:'column';
          }
          new Notice(`正在将 ${pageNums.length} 页 PDF 渲染为画布卡片…`);
          const cards:{imgKey:string;w:number;h:number}[]=[],baseName=resource.name.replace(/\.pdf$/i,'');
          for(const pageNum of pageNums){
            const pdfPage=await pdf.getPage(pageNum);
            try{
              const vp1=pdfPage.getViewport({scale:1}),cardW=Math.min(vp1.width,640),cardH=cardW*vp1.height/Math.max(1,vp1.width);
              const renderScale=Math.min(2,Math.max(1,(cardW*2)/Math.max(1,vp1.width)),Math.sqrt(4_000_000/Math.max(1,vp1.width*vp1.height)));
              const vp=pdfPage.getViewport({scale:renderScale}),c=document.createElement('canvas');
              c.width=Math.max(1,Math.round(vp.width));c.height=Math.max(1,Math.round(vp.height));
              try{
                const ctx=c.getContext('2d')!;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,c.width,c.height);
                await pdfPage.render({canvasContext:ctx,canvas:c,viewport:vp}).promise;
                const pngData=encode(await this.canvasToPngBytes(c));
                if(this.closed||this.book!==book)throw new Error('笔记本已切换，导入已取消');
                const imgKey=uid();addedKeys.push(imgKey);
                book.resources[imgKey]={type:'image',name:`${baseName}-p${pageNum}.png`,mime:'image/png',data:pngData};
                cards.push({imgKey,w:cardW,h:cardH});
              }finally{c.width=c.height=1;}
            }finally{pdfPage.cleanup();}
          }
          return{cards,layout};
        });
        delete book.resources[key];
        if(!result||!result.cards.length)return;
        const {cards,layout}=result,gap=32,created:Item[]=[];
        if(layout==='column'){
          let cy=this.camera.y-cards[0].h/2;
          for(const card of cards){created.push(this.tagActiveLayer({...item('image',this.camera.x-card.w/2,cy,card.w,card.h,this.color),resource:card.imgKey}));cy+=card.h+gap;}
        }else if(layout==='row'){
          let cx=this.camera.x-cards[0].w/2;
          for(const card of cards){created.push(this.tagActiveLayer({...item('image',cx,this.camera.y-card.h/2,card.w,card.h,this.color),resource:card.imgKey}));cx+=card.w+gap;}
        }else{
          const cols=Math.min(4,Math.ceil(Math.sqrt(cards.length)));
          const cellW=Math.max(...cards.map(c=>c.w))+gap,cellH=Math.max(...cards.map(c=>c.h))+gap;
          const startX=this.camera.x-cards[0].w/2,startY=this.camera.y-cards[0].h/2;
          cards.forEach((card,idx)=>created.push(this.tagActiveLayer({...item('image',startX+(idx%cols)*cellW,startY+Math.floor(idx/cols)*cellH,card.w,card.h,this.color),resource:card.imgKey})));
        }
        this.page.items.push(...created);this.selection=new Set(created.map(o=>o.id));
        this.changed(before);this.repaint();this.drawSidebar();new Notice(`已导入 ${created.length} 张 PDF 页面卡片`);return;
      }
      if(isPdf){
        new Notice('正在导入 PDF…');
        const pages=await this.pdfs.withDocument(key,book,async pdf=>{
          if(shouldUsePdfShells(resource.size??0,pdf.numPages)){
            this.lazyPdfPages=true;
            new Notice('大型 PDF 已快速建立页面：原始批注先以背景显示，手写与导出不受影响。',6000);
            return createPdfPageShells(pdf,key,resource.name);
          }
          this.lazyPdfPages=false;
          return importPdfPages(pdf,key,resource.name,book);
        });
        if(this.closed||this.book!==book)throw new Error('笔记本已切换，导入已取消');
        if(this.lazyPdfPages&&pages.length>200)this.layout='single';
        const replaced=replaceEmpty&&book.pages.length===1&&!this.page.items.length&&!this.page.background;
        if(replaced){book.pages=pages;this.index=0;}else{book.pages.splice(this.index+1,0,...pages);if(this.layout!=='continuous')this.index++;}
        this.changed(before);
        if(replaced)this.render();else this.refreshPagesPreserveScroll();
        return;
      }
      const img=await this.renderer.image(key,this.book);
      const w=Math.min(img.width,this.page.width*.75),h=w*img.height/Math.max(1,img.width);
      const [ix,iy]=this.visiblePagePlacement(w,h);
      const placed=this.tagActiveLayer({...item('image',ix,iy,w,h,this.color),resource:key});
      this.page.items.push(placed);
      this.setTool('lasso');
      this.selection=new Set([placed.id]);
      this.changed(before);
      this.repaint();
      this.drawSidebar();
      this.updateSelectionBar();
    }catch(error){delete book.resources[key];for(const k of addedKeys)delete book.resources[k];throw error;}
  }
  private async importImageBackground(){if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}const f=await localFile('image/png,image/jpeg,image/webp');if(!f)return;const bytes=new Uint8Array(await f.arrayBuffer()),key=uid(),before=this.snapshot();this.book.resources[key]={type:'image',name:f.name,mime:f.type,data:encode(bytes)};await this.renderer.image(key,this.book);this.page.background={resource:key};this.changed(before);this.refreshPagesPreserveScroll();}
  private async mergeNotebook(){const target=this.book,file=await pickFile(this.app,f=>isNotebookExtension(f.extension)&&f.path!==this.file?.path,'选择要合并的笔记本');if(!file)return;const book=parseBook(await this.app.vault.read(file));if(this.book!==target)return;const before=this.snapshot(),pages=copyPages(book.pages,book,target,id=>this.pageUrl(file.path,id));target.pages.splice(this.index+1,0,...pages);if(this.layout!=='continuous')this.index++;this.changed(before);this.refreshPagesPreserveScroll();}
  private async saveTemplate(){const v=await form(this.app,'保存纸张模板',[{key:'name',name:'模板名称',value:this.page.title||'自定义模板'}]);if(!v)return;const book=newBook(v.name);book.pages=copyPages([this.page],this.book,book);const folder=await this.plugin.folder(`${this.plugin.settings.folder}/模板`),name=v.name.replace(/[\\/:*?"<>|#\[\]]/g,'-'),path=await this.plugin.unique(`${folder}/${name}.${NOTEBOOK_EXT}`);await this.app.vault.create(path,JSON.stringify(book));new Notice(`模板已保存：${path}`);}
  private async loadTemplate(){const target=this.book,file=await pickFile(this.app,f=>isNotebookExtension(f.extension),'选择模板笔记本（将插入第一页）');if(!file)return;const book=parseBook(await this.app.vault.read(file));if(this.book!==target)return;const before=this.snapshot(),[p]=copyPages([book.pages[0]],book,target,id=>this.pageUrl(file.path,id));target.pages.splice(this.index+1,0,p);if(this.layout!=='continuous')this.index++;this.changed(before);this.refreshPagesPreserveScroll();}
  private async insertMarkdown(){const writable=isActiveLayerWritable(this.page);if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}const f=await pickFile(this.app,f=>f.extension.toLowerCase()==='md','选择文本笔记');if(!f)return;const text=await this.app.vault.read(f),before=this.snapshot(),w=this.infinite?560:Math.max(120,this.page.width-100),h=this.infinite?420:Math.min(this.page.height-100,500),[x,y]=this.infinite?[this.camera.x-w/2,this.camera.y-h/2]:this.visiblePagePlacement(w,h);const placed=this.tagActiveLayer({...item('text',x,y,w,h,this.color),text,fontSize:18});this.page.items.push(placed);this.selection=new Set([placed.id]);this.changed(before);this.repaint();this.drawSidebar();}
  private exportMenu(){const menu=new Menu();const add=(title:string,fn:()=>void|Promise<void>)=>menu.addItem(i=>i.setTitle(title).setIcon(`pb-${actionIcon(title)}`).onClick(()=>void this.run(fn)));
    if(this.infinite){
      add('导出 PDF…',()=>this.exportDialog());add('导出 PNG…',()=>this.exportPng());add('导出 SVG（笔迹为矢量）',()=>this.exportSvg());add('同步批注到 Markdown 笔记…',()=>this.syncAnnotationsToMarkdown());add('Markdown 内容与书签索引',()=>this.exportIndex());add('复制嵌入链接（![[...]]）',()=>this.copyEmbedLink());add('笔记本原始文件副本',async()=>{await this.flush();await this.plugin.writeBinary(`${this.safeName()}.${NOTEBOOK_EXT}`,new TextEncoder().encode(this.getViewData()));});add('导出预览图供 Markdown 嵌入',()=>this.preview());this.showMenu(menu);return;
    }
    add('导出 PDF…',()=>this.exportDialog());
    if(this.isPdfSidecarMode&&isPdfExtension(this.file?.extension))add('写回覆盖原 PDF…',()=>this.writeBackToSourcePdf());
    add('当前页 PNG',()=>this.exportPng());add('当前页 SVG（笔迹为矢量）',()=>this.exportSvg());add('同步批注到 Markdown 笔记…',()=>this.syncAnnotationsToMarkdown());add('导出闪卡（Spaced Repetition）…',()=>this.exportFlashcards());add('Markdown 页面索引',()=>this.exportIndex());add('复制嵌入链接（![[...]]）',()=>this.copyEmbedLink());add('笔记本原始文件副本',async()=>{await this.flush();await this.plugin.writeBinary(`${this.safeName()}.${NOTEBOOK_EXT}`,new TextEncoder().encode(this.getViewData()));});add('导出当前页预览供 Markdown 嵌入',()=>this.preview());this.showMenu(menu);
  }
  async exportDialog(){
    const showResolved=Boolean(this.plugin.settings.showResolved);
    if(this.infinite){
      const v=await form(this.app,'导出无界画布为 PDF',[{key:'scope',name:'导出范围',value:'a4-tiles',options:{'a4-tiles':'按 A4 网格分页（仅含内容区域）','fit-single':'全部内容合并为单页',viewport:'仅当前视口区域'}},{key:'mode',name:'内容',value:'all',options:{all:'背景与批注',ink:'仅笔迹与对象',background:'仅背景'}}]);
      if(!v)return;
      const mode=v.mode as 'all'|'ink'|'background',exportPages:Page[]=[],origins=new Map<Page,{x:number;y:number}>();
      const visibleItems=this.page.items.filter(o=>isItemVisibleOnPage(o,this.page,showResolved));
      if(v.scope==='a4-tiles'){
        const tiles=computeA4Tiles(this.page.items,A4_WIDTH,A4_HEIGHT,this.page,showResolved);
        const list=tiles.length?tiles:[{col:Math.floor(this.camera.x/A4_WIDTH),row:Math.floor(this.camera.y/A4_HEIGHT),x:Math.floor(this.camera.x/A4_WIDTH)*A4_WIDTH,y:Math.floor(this.camera.y/A4_HEIGHT)*A4_HEIGHT,w:A4_WIDTH,h:A4_HEIGHT}];
        for(const t of list){const vp=buildVirtualExportPage(this.page,t,`A4 (${t.col}, ${t.row})`,showResolved);exportPages.push(vp);origins.set(vp,{x:t.x,y:t.y});}
      }else if(v.scope==='fit-single'){
        const region=contentBounds(visibleItems,48)??visibleWorldRect(this.camera,this.stageSize(),0);
        const vp=buildVirtualExportPage(this.page,region,this.book.title,showResolved);exportPages.push(vp);origins.set(vp,{x:region.x,y:region.y});
      }else{
        const region=visibleWorldRect(this.camera,this.stageSize(),0);
        const vp=buildVirtualExportPage(this.page,region,'当前视口',showResolved);exportPages.push(vp);origins.set(vp,{x:region.x,y:region.y});
      }
      new Notice('正在生成 PDF…');await this.flush();
      const book={...this.book,pages:exportPages,resources:{...this.book.resources}};
      const suffix=v.scope==='viewport'?'-视口':v.scope==='fit-single'?'-整图':'-无界分页';
      const name=`${this.safeName()}${suffix}${mode==='all'?'':'-'+mode}.pdf`;
      const bytes=await this.pdfs.export(book,exportPages,this.renderer,mode,origins,this.plugin.settings.exportScale,showResolved);
      await this.plugin.writeBinary(name,bytes);return;
    }
    const v=await form(this.app,'导出 PDF',[{key:'range',name:'页面范围',value:'all',options:{all:'整本笔记本',current:'当前页',custom:'指定页码'}},{key:'pages',name:'指定页码（例如 1,3-5）',value:''},{key:'mode',name:'内容',value:'all',options:{all:'背景与批注',ink:'仅笔迹与对象',background:'仅背景'}}]);if(!v)return;let pages=this.book.pages;if(v.range==='current')pages=[this.page];if(v.range==='custom'){const indices=new Set<number>();for(const part of v.pages.split(/[,，]/)){const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)throw new Error('页码格式不正确');const start=Number(m[1]),end=Number(m[2]??m[1]);if(start<1||end>this.book.pages.length||end<start)throw new Error('页码超出范围');for(let i=start;i<=end;i++)indices.add(i-1);}pages=[...indices].sort((a,b)=>a-b).map(i=>this.book.pages[i]);}if(!pages.length)throw new Error('未选择页面');await this.exportPdf(v.mode as 'all'|'ink'|'background',pages);
  }
  private async exportPdf(mode:'all'|'ink'|'background',pages:Page[]){new Notice('正在生成 PDF…');await this.flush();const showResolved=Boolean(this.plugin.settings.showResolved);const exportPages=this.reviewSession?.active?this.withCanonicalPages(()=>clone(pages)):pages,book={...this.book,pages:exportPages,resources:this.book.resources},name=`${this.safeName()}${pages.length===1?`-第${this.book.pages.indexOf(pages[0])+1}页`:''}${mode==='all'?'':'-'+mode}.pdf`,bytes=await this.pdfs.export(book,exportPages,this.renderer,mode,undefined,this.plugin.settings.exportScale,showResolved);return this.plugin.writeBinary(name,bytes);}
  private safeName(){return this.book.title.replace(/[\\/:*?"<>|#\[\]]/g,'-');}
  private async exportPng(){
    const showResolved=Boolean(this.plugin.settings.showResolved);
    if(this.infinite){
      const v=await form(this.app,'导出 PNG',[{key:'scope',name:'导出范围',value:'content',options:{content:'全部内容边界',viewport:'当前视口'}}]);
      if(!v)return;
      const visibleItems=this.page.items.filter(o=>isItemVisibleOnPage(o,this.page,showResolved));
      const region=v.scope==='viewport'?visibleWorldRect(this.camera,this.stageSize(),0):(contentBounds(visibleItems,48)??visibleWorldRect(this.camera,this.stageSize(),0));
      const c=await renderInfiniteExportCanvas(this.page,this.book,this.renderer,region,this.plugin.settings.exportScale,'all',showResolved);
      try{await this.plugin.writeBinary(`${this.safeName()}${v.scope==='viewport'?'-视口':'-无界画布'}.png`,await this.canvasToPngBytes(c));}finally{c.width=c.height=1;}
      return;
    }
    const targetPage=this.reviewSession?.active?this.withCanonicalPages(()=>clone(this.page)):this.page;
    const c=await this.pdfs.canvas(targetPage,this.book,this.renderer,this.plugin.settings.exportScale,'all',undefined,showResolved);
    try{await this.plugin.writeBinary(`${this.safeName()}-第${this.index+1}页.png`,await this.canvasToPngBytes(c));}finally{c.width=c.height=1;}
  }
  private async exportIndex(){
    const title=this.book.title.replace(/[\r\n]/g,' ');
    const showResolved=Boolean(this.plugin.settings.showResolved);
    let text:string;
    if(this.infinite){
      const vault=encodeURIComponent(this.app.vault.getName()),file=encodeURIComponent(this.file?.path??'');
      const bmLines=(this.book.bookmarks??[]).map(bm=>`- [${bm.title}](obsidian://inkflow?vault=${vault}&file=${file}&bookmark=${encodeURIComponent(bm.id)}) (${Math.round(bm.x)}, ${Math.round(bm.y)} · ${Math.round(bm.zoom*100)}%)`);
      const contentLines=this.page.items.filter(o=>isItemVisibleOnPage(o,this.page,showResolved)&&(['text','sticky','link','table','formula'].includes(o.kind)||o.pdfMarkup?.contents)).map(o=>o.kind==='table'?(o.cells??[]).map(r=>r.join(' | ')).join('\n'):o.kind==='link'?`[${o.text??''}](${o.target??''})`:o.kind==='formula'?`$$${o.text??''}$$`:(o.text??o.pdfMarkup?.contents??'')).filter(Boolean);
      text=[`# ${title}`,'',`笔记本：[[${this.file?.path}]]`,'',...(bmLines.length?['## 视角书签','', ...bmLines,'']:[]),'## 画布内容','', ...contentLines,this.page.ocr??'',this.page.pdfText,''].join('\n');
    }else{
      text=[`# ${title}`,'',`笔记本：[[${this.file?.path}]]`,'',...this.book.pages.flatMap((p,i)=>[`## ${i+1}. ${p.title||'未命名页面'}`,'',`[打开此页](${this.pageUrl(this.file?.path??'',p.id,i+1)})`,p.tags.length?'标签：'+p.tags.map(t=>'#'+t.replace(/\s/g,'-')).join(' '):'',...p.items.filter(o=>isItemVisibleOnPage(o,p,showResolved)&&(o.text||o.pdfMarkup?.contents)).map(o=>o.kind==='formula'?`$$${o.text??''}$$`:(o.text??o.pdfMarkup?.contents??'')),p.ocr??'',p.pdfText,''])].join('\n');
    }
    const folder=await this.plugin.folder(this.plugin.settings.folder),path=await this.plugin.unique(`${folder}/${this.safeName()}-索引.md`),file=await this.app.vault.create(path,text);await this.app.workspace.getLeaf('tab').openFile(file);new Notice('页面索引已保存');
  }
  private async preview(){if(!this.file)return;
    const showResolved=Boolean(this.plugin.settings.showResolved);
    const targetPage=this.reviewSession?.active?this.withCanonicalPages(()=>clone(this.page)):this.page;
    const visibleItems=targetPage.items.filter(o=>isItemVisibleOnPage(o,targetPage,showResolved));
    const c=this.infinite
      ?await renderInfiniteExportCanvas(targetPage,this.book,this.renderer,contentBounds(visibleItems,48)??visibleWorldRect(this.camera,this.stageSize(),0),.6,'all',showResolved)
      :await this.pdfs.canvas(targetPage,this.book,this.renderer,.6,'all',undefined,showResolved);
    try{
      const path=normalizePath(`${this.file.parent?.path??''}/${this.file.basename}.preview.png`),data=await this.canvasToPngBytes(c);
      const f=this.app.vault.getAbstractFileByPath(path);if(f instanceof TFile)await this.app.vault.modifyBinary(f,new Uint8Array(data).buffer);else await this.app.vault.createBinary(path,new Uint8Array(data).buffer);
      new Notice('预览已保存。可使用 inkflow 代码块或 ![[...]] 嵌入笔记本。');
    }finally{c.width=c.height=1;}
  }
  protected async writeBackToSourcePdf(){
    const file=this.file;
    if(!file||file.extension.toLowerCase()!=='pdf')return;
    const ok=await confirmAction(this.app,'写回覆盖原 PDF','将当前所有页面与批注写入并覆盖原 PDF 文件（建议重要文档先另存备份）。是否继续？','覆盖写回');
    if(!ok)return;
    if(this.reviewSession.active)this.toggleReviewMode(false);
    const previous=this.book,showResolved=Boolean(this.plugin.settings.showResolved);
    new Notice('正在写回原 PDF…');
    await this.flush();
    const exportPages=clone(this.book.pages),bookCopy={...this.book,pages:exportPages,resources:{...this.book.resources}};
    const bytes=await this.pdfs.export(bookCopy,exportPages,this.renderer,'all',undefined,this.plugin.settings.exportScale,showResolved);
    await this.app.vault.modifyBinary(file,new Uint8Array(bytes).buffer);
    await this.pdfs.clear();
    const freshBook=newBook(file.basename);
    const key=uid();
    freshBook.resources[key]={type:'pdf',name:file.name,mime:'application/pdf',data:'',size:bytes.byteLength,vaultPath:file.path};
    const pages=await this.pdfs.withDocument(key,freshBook,async pdf=>{
      if(shouldUsePdfShells(bytes.byteLength,pdf.numPages)){
        this.lazyPdfPages=true;
        new Notice('PDF 已写回；大型文档以快速页面模式重新载入');
        return createPdfPageShells(pdf,key,file.name);
      }
      this.lazyPdfPages=false;
      return importPdfPages(pdf,key,file.name,freshBook);
    });
    if(this.closed||this.file!==file)return;
    freshBook.title=previous.title;freshBook.tags=[...previous.tags];freshBook.cover=previous.cover;
    freshBook.coverStyle=previous.coverStyle;freshBook.spineColor=previous.spineColor;freshBook.hasCover=previous.hasCover;
    if(previous.audioNotes?.length)freshBook.audioNotes=clone(previous.audioNotes);
    for(let i=0;i<pages.length;i++){
      const old=previous.pages[i];
      if(!old)continue;
      pages[i].id=old.id;
      pages[i].title=old.title;pages[i].tags=[...old.tags];pages[i].bookmark=old.bookmark;pages[i].locked=old.locked;
      pages[i].paper=old.paper;pages[i].color=old.color;pages[i].spacing=old.spacing;
      pages[i].outline=old.outline;pages[i].pdfBookmarks=old.pdfBookmarks;pages[i].ocr=old.ocr;
      if(old.layers?.length)pages[i].layers=clone(old.layers);
      if(old.activeLayerId)pages[i].activeLayerId=old.activeLayerId;
      // Preserve hidden-layer and hidden-resolved items that were omitted from PDF export
      const hiddenItems=old.items.filter(o=>!isItemVisibleOnPage(o,old,showResolved));
      if(hiddenItems.length){
        const clonedHidden=clone(hiddenItems);
        pages[i].items.push(...clonedHidden);
        for(const h of clonedHidden){
          for(const resKey of [h.resource,h.pdfNative?.resource]){
            if(resKey&&previous.resources[resKey]&&!freshBook.resources[resKey]){
              freshBook.resources[resKey]=clone(previous.resources[resKey]);
            }
          }
        }
      }
    }
    freshBook.pages=pages;
    this.book=freshBook;
    this.index=Math.min(this.index,Math.max(0,this.book.pages.length-1));
    this.selection.clear();
    this.undoStack=[];this.redoStack=[];this.snapshots.clear();
    this.dirty=true;this.dirtyVersion=(this.dirtyVersion??0)+1;
    await this.flush();
    this.render(true);
    new Notice(`已将批注写回原 PDF：${file.name}`);
  }
  private async exportSvg(){
    const showResolved=Boolean(this.plugin.settings.showResolved);
    if(this.infinite){
      const visibleItems=this.page.items.filter(o=>isItemVisibleOnPage(o,this.page,showResolved));
      const region=contentBounds(visibleItems,48)??visibleWorldRect(this.camera,this.stageSize(),0);
      const vp=buildVirtualExportPage(this.page,region,undefined,showResolved),bg=await renderInfiniteExportCanvas(this.page,this.book,this.renderer,region,1,'background',showResolved),ctx=document.createElement('canvas').getContext('2d')!;
      const nodes=[`<image width="${vp.width}" height="${vp.height}" href="${bg.toDataURL()}"/>`];
      sortItemsByLayer(vp.items,this.page).filter(o=>isItemVisibleOnPage(o,this.page,showResolved)).forEach((o,i)=>nodes.push(itemSvg(o,this.book,this.renderer,ctx,`item-${i}`,itemLayerOpacity(o,this.page))));bg.width=bg.height=1;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${vp.width}" height="${vp.height}" viewBox="0 0 ${vp.width} ${vp.height}">${nodes.join('')}</svg>`;
      await this.plugin.writeBinary(`${this.safeName()}-无界画布.svg`,new TextEncoder().encode(svg));return;
    }
    const p=this.page;const bg=await this.pdfs.canvas(p,this.book,this.renderer,1,'background',undefined,showResolved),ctx=document.createElement('canvas').getContext('2d')!;
    const nodes=[`<image width="${p.width}" height="${p.height}" href="${bg.toDataURL()}"/>`];
    sortItemsByLayer(p.items,p).filter(o=>isItemVisibleOnPage(o,p,showResolved)).forEach((o,i)=>nodes.push(itemSvg(o,this.book,this.renderer,ctx,`item-${i}`,itemLayerOpacity(o,p))));bg.width=bg.height=1;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">${nodes.join('')}</svg>`;await this.plugin.writeBinary(`${this.safeName()}-第${this.index+1}页.svg`,new TextEncoder().encode(svg));
  }
  private schedulePdfTextSelection(surface?:Surface,delay=20){
    if(this.pdfSelTimer!==undefined)window.clearTimeout(this.pdfSelTimer);
    this.pdfSelTimer=window.setTimeout(()=>{this.pdfSelTimer=undefined;this.checkPdfTextSelection(surface);},delay);
  }
  private checkPdfTextSelection(surface?:Surface){
    if(!this.reading||this.closed){this.pdfSelectionBar.hide();return;}
    const sel=window.getSelection?.();
    if(!sel||sel.isCollapsed||sel.rangeCount===0){this.pdfSelectionBar.hide();return;}
    const text=sel.toString().trim();
    if(!text){this.pdfSelectionBar.hide();return;}
    const range=sel.getRangeAt(0);
    const s=surface??this.surfaces.find(v=>v.text.isConnected&&(v.text.contains(range.commonAncestorContainer)||v.text.contains(range.startContainer)));
    if(!s||!s.text.isConnected){this.pdfSelectionBar.hide();return;}
    if(!s.text.contains(range.commonAncestorContainer)&&!s.text.contains(range.startContainer)){this.pdfSelectionBar.hide();return;}
    const box=s.sheet.getBoundingClientRect();
    if(box.width<=0||box.height<=0){this.pdfSelectionBar.hide();return;}
    const sx=s.page.width/box.width,sy=s.page.height/box.height;
    const rects=Array.from(range.getClientRects())
      .filter(r=>r.width>0.5&&r.height>0.5)
      .map(r=>{
        const x=Math.max(0,Math.min(s.page.width,(r.left-box.left)*sx));
        const y=Math.max(0,Math.min(s.page.height,(r.top-box.top)*sy));
        const right=Math.max(x,Math.min(s.page.width,(r.right-box.left)*sx));
        const bottom=Math.max(y,Math.min(s.page.height,(r.bottom-box.top)*sy));
        return{x,y,w:right-x,h:bottom-y};
      })
      .filter(r=>r.w>0.5&&r.h>0.5);
    if(!rects.length){this.pdfSelectionBar.hide();return;}
    const anchor=range.getBoundingClientRect();
    this.pdfSelectionBar.show(this.root,{rects,text,anchorRect:{left:anchor.left,top:anchor.top,right:anchor.right,bottom:anchor.bottom}},{
      onMarkup:(subtype,color,action)=>{
        const writable=isActiveLayerWritable(s.page);
        if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}
        const created=buildPdfMarkupItems(action.rects,subtype,color,action.text).map(o=>this.tagActiveLayer(o,s.page));
        if(!created.length)return;
        const before=this.snapshot();
        s.page.items.push(...created);
        this.changed(before);
        void this.paint(s);
        this.drawSidebar();
        window.getSelection?.()?.removeAllRanges();
      },
      onSticky:action=>{
        const writable=isActiveLayerWritable(s.page);
        if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}
        const w=Math.min(240,Math.max(140,s.page.width*0.28)),h=140;
        const last=action.rects[action.rects.length-1]??{x:40,y:40,w:120,h:20};
        const x=Math.max(12,Math.min(s.page.width-w-12,last.x+last.w+10));
        const y=Math.max(12,Math.min(s.page.height-h-12,last.y));
        const before=this.snapshot();
        const note=this.tagActiveLayer({...item('sticky',x,y,w,h,contrastColor(this.stickyColor)),text:`“${action.text}”\n`,fontSize:16,backgroundColor:this.stickyColor},s.page);
        s.page.items.push(note);
        this.changed(before);
        void this.paint(s);
        this.drawSidebar();
        window.getSelection?.()?.removeAllRanges();
        new Notice('已添加引用便签');
      },
      onCopyQuote:action=>{
        const pageNum=this.book.pages.indexOf(s.page)+1;
        const label=`${this.book.title} P.${pageNum}`;
        const url=this.file?this.pageUrl(this.file.path,s.page.id,pageNum):undefined;
        const quote=formatMarkdownQuote(action.text,label,url);
        void navigator.clipboard?.writeText(quote).then(()=>new Notice('已复制 Markdown 引用（含页码回链）')).catch(()=>new Notice('复制失败'));
        window.getSelection?.()?.removeAllRanges();
      },
    });
  }
  private toggleZoomBox(){
    if(this.infinite){new Notice('放大书写框仅适用于分页笔记本');return;}
    if(this.zoomBox?.isOpen()){
      this.zoomBox.unmount();
      this.zoomBox=undefined;
      this.zoomBoxRect=undefined;
      this.zoomBoxStroke=undefined;
      this.drawToolbar();
      this.repaint();
      return;
    }
    if(this.reading){this.reading=false;this.refreshPagesPreserveScroll();}
    this.mountZoomBox();
    this.drawToolbar();
  }
  private mountZoomBox(){
    if(this.infinite||!this.root?.isConnected)return;
    const prevRect=this.zoomBox?.rect??this.zoomBoxRect;
    const prevMult=this.zoomBox?.multiplier??2.5;
    const prevAuto=this.zoomBox?.autoAdvance??true;
    this.zoomBox?.unmount();
    let zoomAudioStart:number|undefined;
    const ctrl=new ZoomBoxController({
      getPage:()=>this.page,
      getSurfaceCanvas:()=>{
        const s=this.surfaces.find(v=>v.page===this.page);
        return s?{bg:s.bg,ink:s.ink,page:s.page}:undefined;
      },
      getTool:()=>this.tool,
      getPressure:e=>mapPointerPressure(e.pressure,e.pointerType,this.plugin.settings.pressure),
      getAutoAdvanceColor:()=>this.uiTheme?.accent||getComputedStyle(this.root).getPropertyValue('--interactive-accent').trim()||'#2563eb',
      getEraserRadius:scale=>this.effectiveEraserRadius(scale),
      onStrokeStart:(pt,pointerType,ev,zoomBoxScale)=>{
        if(pointerType==='pen'&&!this.plugin.settings.penEnabled)return false;
        if(pointerType==='touch'&&!this.fingerInk)return false;
        const writable=isActiveLayerWritable(this.page);
        if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return false;}
        const s=this.surfaces.find(v=>v.page===this.page);
        if(!s)return false;
        this.finishGesture(true);
        const isPenEraser=pointerType==='pen'&&(ev.button===5||(ev.buttons&32)!==0||ev.button===2);
        const eraseRadius=this.effectiveEraserRadius(zoomBoxScale);
        if(this.tool==='eraser'||isPenEraser){
          const g:Gesture={pointer:-99,pointerType,surface:s,tool:'eraser',start:pt,last:pt,points:[pt],before:this.snapshot(),lastMoved:performance.now(),eraseSession:uid(),eraseOutlines:new Map(),erasedStrokes:new Set(),eraseRadius};
          this.gesture=g;
          this.queueErase(g,pt,pt);
          this.zoomBoxStroke={points:[pt],before:g.before,surface:s,tool:'eraser',eraseRadius};
          return true;
        }
        zoomAudioStart=this.audioRecording?.elapsedMs();
        this.zoomBoxStroke={points:[pt],surface:s,tool:'pen',eraseRadius};
        return true;
      },
      onStrokeMove:pt=>{
        const st=this.zoomBoxStroke;
        if(!st)return;
        const prev=st.points[st.points.length-1]??pt;
        st.points.push(pt);
        if(st.tool==='eraser'&&this.gesture?.tool==='eraser'){
          this.gesture.last=pt;
          this.queueErase(this.gesture,prev,pt);
        }
      },
      onStrokeEnd:commit=>{
        const st=this.zoomBoxStroke;
        this.zoomBoxStroke=undefined;
        const audioStart=zoomAudioStart;
        zoomAudioStart=undefined;
        if(!st)return;
        if(st.tool==='eraser'){
          if(this.gesture?.tool==='eraser'){
            if(commit)void this.finishEraser(this.gesture);
            else this.finishGesture(false);
          }
          return;
        }
        if(commit&&st.points.length>=1){
          if(this.ink.scribbleToErase!==false&&!this.ink.straight&&isScribbleGesture(st.points,ctrl.effectiveZoom())){
            const candidates=st.surface.page.items.filter(o=>!isItemLockedOnPage(o,st.surface.page)&&isItemVisibleOnPage(o,st.surface.page,Boolean(this.plugin.settings.showResolved)));
            const hits=findScribbleTargets(st.points,candidates,Math.max(8,this.width*2.5));
            if(hits.length){
              const before=st.before??this.snapshot();
              const hitIds=new Set(hits.map(o=>o.id));
              st.surface.page.items=st.surface.page.items.filter(o=>!hitIds.has(o.id)||isItemLockedOnPage(o,st.surface.page));
              clearDanglingBindings(st.surface.page.items);
              this.changed(before);
              this.repaint();
              this.drawSidebar();
              return;
            }
          }
          const before=st.before??this.snapshot();
          const finalPts=this.ink.straight&&st.points.length>=2?straightLinePoints(st.points[0],st.points[st.points.length-1]):st.points;
          st.surface.page.items.push(this.tagAudioTime(this.inkStroke(finalPts,st.surface.page),audioStart));
          this.changed(before);
          this.repaint();
          this.drawSidebar();
        }
      },
      onDrawPreview:ctx=>{
        const st=this.zoomBoxStroke;
        if(!st||st.tool!=='pen'||!st.points.length)return;
        const previewPts=this.ink.straight&&st.points.length>=2?straightLinePoints(st.points[0],st.points[st.points.length-1]):st.points;
        this.renderer.draw(ctx,this.inkStroke(previewPts,st.surface.page));
      },
      onRectChange:rect=>{
        this.zoomBoxRect=rect;
        const s=this.surfaces.find(v=>v.page===this.page);
        if(s?.visible)this.paintUI(s);
      },
      onClose:()=>{
        this.zoomBox?.unmount();
        this.zoomBox=undefined;
        this.zoomBoxRect=undefined;
        this.zoomBoxStroke=undefined;
        this.drawToolbar();
        this.repaint();
      },
    });
    ctrl.multiplier=prevMult;
    ctrl.autoAdvance=prevAuto;
    if(prevRect)ctrl.rect=prevRect;
    this.zoomBox=ctrl;
    ctrl.mount(this.root);
  }
  private async expandMarginsDialog(){
    if(this.infinite)return;
    const cur=this.page.backgroundMargins;
    const v=await form(this.app,'扩展页面留白（边缘笔记区）',[
      {key:'action',name:'操作方式',value:'add',options:{add:'在现有基础上追加留白',reset:'重置为原始无留白尺寸'}},
      {key:'scope',name:'应用范围',value:'current',options:{current:'仅当前页',all:`全部 ${this.book.pages.length} 页`}},
      {key:'right',name:'右侧追加（px，适合论文边注）',value:cur?'0':'220'},
      {key:'left',name:'左侧追加（px）',value:'0'},
      {key:'bottom',name:'底部追加（px）',value:'0'},
      {key:'top',name:'顶部追加（px）',value:'0'},
    ]);
    if(!v)return;
    const targets=v.scope==='all'?this.book.pages.filter(p=>!p.locked):(this.page.locked?[]:[this.page]);
    if(!targets.length){new Notice('目标页面已锁定，无法调整留白');return;}
    if(v.action==='reset'){
      const resettable=targets.filter(p=>Boolean(p.backgroundMargins));
      if(!resettable.length){new Notice('所选页面未设置扩展留白');return;}
      const before=this.snapshot();
      for(const p of resettable)resetPageMargins(p);
      this.pdfSearch?.clearCache();
      this.changed(before);
      this.refreshPagesPreserveScroll();
      new Notice(`已重置 ${resettable.length} 页的扩展留白`);
      return;
    }
    const add={
      left:Math.max(0,Math.min(2000,Number(v.left)||0)),
      right:Math.max(0,Math.min(2000,Number(v.right)||0)),
      top:Math.max(0,Math.min(2000,Number(v.top)||0)),
      bottom:Math.max(0,Math.min(2000,Number(v.bottom)||0)),
    };
    if(!add.left&&!add.right&&!add.top&&!add.bottom)return;
    for(const p of targets){
      const prev=p.backgroundMargins??{left:0,right:0,top:0,bottom:0};
      if(prev.left+add.left>4000||prev.right+add.right>4000||prev.top+add.top>4000||prev.bottom+add.bottom>4000){
        throw new Error('单侧扩展留白不能超过 4000px。');
      }
      if(p.width+add.left+add.right>10000||p.height+add.top+add.bottom>10000){
        throw new Error('扩展后的页面尺寸超出最大限制（10000px）。');
      }
    }
    const before=this.snapshot();
    for(const p of targets)expandPageMargins(p,add);
    this.pdfSearch?.clearCache();
    this.changed(before);
    this.refreshPagesPreserveScroll();
    new Notice(`已为 ${targets.length} 页扩展留白书写区`);
  }
  private openElementsPanel(anchor:HTMLElement){
    void this.run(async()=>{
      await this.plugin.loadElements();
      openElementsPopover(anchor,{
        library:this.plugin.elements,
        renderer:this.renderer,
        onInsert:asset=>this.insertElementAsset(asset),
        onImportSticker:async()=>{
          const file=await localFile('image/png,image/jpeg,image/webp,image/gif');
          if(!file)return;
          const bytes=new Uint8Array(await file.arrayBuffer());
          const mime=file.type||'image/png';
          const resource:Resource={type:'image',name:file.name,mime,data:encode(bytes),size:bytes.length};
          const tmpKey=uid();
          const tmpBook:Notebook={format:'inkflow',version:1,title:'',cover:'#ffffff',tags:[],created:'',modified:'',pages:[],resources:{[tmpKey]:resource}};
          const img=await new Renderer().image(tmpKey,tmpBook);
          this.plugin.elements.addFromImage(file.name.replace(/\.[^.]+$/,''),'贴纸',resource,img.width,img.height);
          await this.plugin.saveElements();
          new Notice(`已导入贴纸：${file.name}`);
        },
        onDelete:async id=>{
          this.plugin.elements.remove(id);
          await this.plugin.saveElements();
        },
      });
    });
  }
  private async saveSelectionAsElement(objects:Item[]){
    if(!objects.length)return;
    const v=await form(this.app,'存为个人素材',[
      {key:'name',name:'素材名称',value:`素材 ${new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`},
      {key:'category',name:'分类',value:'常用',options:{'常用':'常用','图表':'图表','标注':'标注','贴纸':'贴纸'}},
    ]);
    if(!v)return;
    await this.plugin.loadElements();
    this.plugin.elements.addFromSelection(v.name,v.category,objects,this.book);
    await this.plugin.saveElements();
    new Notice(`已保存素材「${v.name}」到元素库`);
  }
  private insertElementAsset(asset:ElementAsset){
    const writable=isActiveLayerWritable(this.page);
    if(!writable.ok){new Notice(writable.reason??'页面或图层不可写入');return;}
    const [cx,cy]=this.infinite
      ?[this.camera.x,this.camera.y]
      :(()=>{const[vx,vy]=this.visiblePagePlacement(asset.width,asset.height);return[vx+asset.width/2,vy+asset.height/2] as [number,number];})();
    const before=this.snapshot();
    const created=this.plugin.elements.instantiate(asset,this.book,cx,cy).map(o=>this.tagActiveLayer(o));
    this.page.items.push(...created);
    this.setTool('lasso');
    this.selection=new Set(created.map(o=>o.id));
    this.changed(before);
    this.repaint();
    this.drawSidebar();
    this.updateSelectionBar();
  }
  private openLayersPanel(anchor:HTMLElement){
    let pendingBefore:Snapshot|undefined;
    const commitPreview=()=>{
      if(!pendingBefore)return;
      const b=pendingBefore;pendingBefore=undefined;
      this.changed(b);
      this.drawSidebar();
      this.updateSelectionBar();
    };
    openLayersPopover(anchor,{
      page:this.page,
      selection:this.selection,
      mutate:(fn,options)=>{
        if(options?.preview){
          if(!pendingBefore)pendingBefore=this.snapshot();
          fn();
          this.repaint();
          return;
        }
        commitPreview();
        const before=this.snapshot();
        fn();
        this.selection=new Set([...this.selection].filter(id=>{
          const o=this.page.items.find(x=>x.id===id);
          return Boolean(o&&isItemVisibleOnPage(o,this.page,Boolean(this.plugin.settings.showResolved)));
        }));
        this.changed(before);
        this.repaint();
        this.drawSidebar();
        if(options?.toolbar!==false)this.drawToolbar();
        this.updateSelectionBar();
      },
      commitPreview,
      onRefresh:()=>{this.repaint();this.drawToolbar();},
    });
  }
  private async captureAreaExcerpt(page:Page,rect:{x:number;y:number;w:number;h:number}){
    const pageNum=Math.max(1,this.book.pages.indexOf(page)+1);
    const scale=Math.max(1.5,this.plugin.settings.exportScale);
    const showResolved=Boolean(this.plugin.settings.showResolved);
    const canvas=await this.pdfs.canvas(page,this.book,this.renderer,scale,'all',undefined,showResolved);
    let bytes:Uint8Array;
    try{
      bytes=await cropCanvasRegionToPng(canvas,page.width,page.height,rect);
    }finally{
      canvas.width=canvas.height=1;
    }
    const v=await form(this.app,'保存区域摘录',[
      {key:'caption',name:'摘录备注（可选）',value:'',type:'textarea'},
      {key:'dest',name:'保存方式',value:'clipboard',options:{clipboard:'复制 Markdown（含原页回链）',append:'复制并追加到指定 Markdown 笔记…'}},
    ],'保存摘录');
    if(!v)return;
    const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
    const folder=this.plugin.settings.excerptFolder||'摘录';
    const imagePath=await this.plugin.writeBinary(`${this.safeName()}-p${pageNum}-${stamp}.png`,bytes,folder);
    const url=this.file?this.pageUrl(this.file.path,page.id,pageNum):'';
    const md=formatExcerptMarkdown({imagePath,bookTitle:this.book.title,pageNumber:pageNum,pageUrl:url,caption:v.caption});
    await navigator.clipboard?.writeText(md).catch(()=>{});
    if(v.dest==='append'){
      const note=await pickFile(this.app,f=>f.extension.toLowerCase()==='md','选择要追加摘录的 Markdown 笔记');
      if(note){await appendExcerptToNote(this.app,note,md);return;}
    }
    new Notice('区域摘录已保存并复制 Markdown（含原页回链）');
  }
  private async syncAnnotationsToMarkdown(){
    const v=await form(this.app,'同步批注到 Markdown 笔记',[
      {key:'groupBy',name:'分组方式',value:'page',options:{page:'按页码分组',color:'按批注颜色分组',outline:'按目录 / 章节分组'}},
      {key:'target',name:'目标笔记',value:'new',options:{new:'创建 / 更新同名批注笔记',existing:'增量同步到已有 Markdown 笔记…'}},
    ],'开始同步');
    if(!v)return;
    const filePath=this.file?.path??this.book.title;
    const body=buildAnnotationMarkdown(this.book,{
      filePath,
      vaultName:this.app.vault.getName(),
      groupBy:v.groupBy as AnnotationGroupBy,
      showResolved:Boolean(this.plugin.settings.showResolved),
    });
    if(v.target==='existing'){
      const note=await pickFile(this.app,f=>f.extension.toLowerCase()==='md','选择要同步批注的 Markdown 笔记');
      if(!note)return;
      const existing=await this.app.vault.read(note);
      const merged=mergeSyncedSection(existing,filePath,body);
      await this.app.vault.modify(note,merged);
      await this.app.workspace.getLeaf('tab').openFile(note);
      new Notice(`已增量同步批注到：${note.path}`);
      return;
    }
    const folder=await this.plugin.folder(this.plugin.settings.folder);
    const targetPath=normalizePath(`${folder}/${this.safeName()}-批注.md`);
    const existingFile=this.app.vault.getAbstractFileByPath(targetPath);
    if(existingFile instanceof TFile){
      const existing=await this.app.vault.read(existingFile);
      await this.app.vault.modify(existingFile,mergeSyncedSection(existing,filePath,body));
      await this.app.workspace.getLeaf('tab').openFile(existingFile);
      new Notice(`已更新批注笔记（保留手动内容）：${targetPath}`);
    }else{
      const content=`# ${this.book.title} · 批注笔记\n\n${mergeSyncedSection('',filePath,body)}`;
      const created=await this.app.vault.create(targetPath,content);
      await this.app.workspace.getLeaf('tab').openFile(created);
      new Notice(`已创建批注笔记：${targetPath}`);
    }
  }
  private async exportFlashcards(){
    const {markdown,cardCount}=buildSpacedRepetitionCards(this.book,{
      filePath:this.file?.path??this.book.title,
      vaultName:this.app.vault.getName(),
    });
    const folder=await this.plugin.folder(this.plugin.settings.folder);
    const path=await this.plugin.unique(`${folder}/${this.safeName()}-闪卡.md`);
    const created=await this.app.vault.create(path,markdown);
    await this.app.workspace.getLeaf('tab').openFile(created);
    new Notice(`已导出 ${cardCount} 张 Spaced Repetition 闪卡：${path}`);
  }
  private async editPageOcr(){
    if(this.page.locked){new Notice('页面已锁定，请先解锁');return;}
    const targetPage=this.page,book=this.book;
    const label=targetPage.title||`第 ${this.index+1} 页`;
    const result=await openPageOcrModal(this.app,{
      pageLabel:label,
      initialText:targetPage.ocr??'',
      ocrCommand:this.plugin.settings.ocrCommand,
      renderPagePng:async()=>{
        const c=await this.pdfs.canvas(targetPage,this.book,this.renderer,2,'all',undefined,Boolean(this.plugin.settings.showResolved));
        try{return await this.canvasToPngBytes(c);}
        finally{c.width=c.height=1;}
      },
    });
    if(result===null||this.book!==book||!book.pages.includes(targetPage))return;
    const before=this.snapshot();
    targetPage.ocr=result;
    this.pdfSearch?.clearCache(targetPage.id);
    this.changed(before);
    this.drawSidebar();
    new Notice('已保存页面可搜索摘要');
  }
}

export class PdfInkFlowView extends InkFlowView {
  protected override isPdfSidecarMode=true;
  private nativeSwitchAction?:HTMLElement;
  private lastSidecarData?:string;
  override getViewType(){return PDF_VIEW_TYPE;}
  override getDisplayText(){return this.file?`${this.file.basename}（批注）`:'InkFlow PDF';}
  override canAcceptExtension(extension:string){return extension.toLowerCase()==='pdf';}
  override async onOpen(){
    await super.onOpen();
    if(!this.nativeSwitchAction){
      this.nativeSwitchAction=this.addAction('file-text','切换回原生 PDF 阅读器',()=>{if(this.file)void this.plugin.openPdfInNativeView(this.leaf,this.file);});
    }
  }
  override async onLoadFile(file:TFile){
    await FileView.prototype.onLoadFile.call(this,file);
    await this.loadPdfSidecarFile(file);
  }
  override async onUnloadFile(file:TFile){
    await this.savePendingEdits();
    await FileView.prototype.onUnloadFile.call(this,file);
  }
  override async save(_clear?:boolean){await this.flush();}
  override requestSave=()=>{void this.flush();};
  syncSourcePdfPath(oldPath:string,newPath:string):void{
    if(this.closed||!this.valid)return;
    const oldNorm=normalizePath(oldPath),newNorm=normalizePath(newPath);
    if(oldNorm===newNorm)return;
    const newName=newNorm.split('/').pop()||this.book.title;
    for(const resource of Object.values(this.book.resources)){
      if(resource.type==='pdf'&&resource.vaultPath&&normalizePath(resource.vaultPath)===oldNorm){
        resource.vaultPath=newNorm;
        resource.name=newName;
      }
    }
    this.book.title=newName.replace(/\.pdf$/i,'')||this.book.title;
  }
  async handleSourcePdfRename(oldPath:string,newPath:string):Promise<void>{
    if(this.closed||!this.valid)return;
    const oldNorm=normalizePath(oldPath),newNorm=normalizePath(newPath);
    if(oldNorm===newNorm)return;
    this.syncSourcePdfPath(oldNorm,newNorm);
    const folder=this.plugin.settings.pdfAnnotationFolder??'.inkflow-annotations';
    const hadOld=await hasPdfSidecar(this.app,oldNorm,folder);
    if(!hadOld&&!this.dirty)return;
    await this.saving.catch(()=>{});
    if(this.closed||!this.valid)return;
    const writeVersion=this.dirtyVersion;
    const data=this.withCanonicalPages(()=>JSON.stringify(this.book));
    const writtenPath=await writePdfSidecar(this.app,newNorm,data,folder);
    this.lastSidecarData=data;
    this.lastWrittenSig=this.dataFingerprint(data);
    if(this.dirtyVersion===writeVersion)this.dirty=false;
    await removePdfSidecar(this.app,oldNorm,folder,writtenPath);
    this.plugin.embedManager?.notifyPdfSidecarChanged(newNorm);
  }
  protected override async writeViewData(file:TFile,data:string):Promise<void>{
    const folder=sanitizeFolder(this.plugin.settings.pdfAnnotationFolder);
    const existing=await readPdfSidecar(this.app,file.path,folder);
    if(existing!==null&&existing!==data&&(this.lastSidecarData===undefined||existing!==this.lastSidecarData)){
      try{
        await ensureAdapterFolder(this.app,folder);
        const stamp=new Date().toISOString().replace(/[:.]/g,'-');
        const conflict=await this.plugin.unique(`${folder}/${file.basename}.sync-conflict-${stamp}.inkflow`);
        await this.app.vault.adapter.write(conflict,existing);
        new Notice('检测到 PDF 批注被外部修改，已保留远端副本为冲突备份');
      }catch(error){console.error('InkFlow: failed to preserve sidecar conflict',error);}
    }
    await writePdfSidecar(this.app,file.path,data,folder);
    this.lastSidecarData=data;
    this.plugin.embedManager?.notifyPdfSidecarChanged(file.path);
  }
  private async loadPdfSidecarFile(file:TFile){
    this.clear();
    this.lazyPdfPages=false;
    this.lastSidecarData=undefined;
    this.contentEl.empty();
    this.contentEl.createDiv({cls:'pb-error',text:'正在载入 PDF 与批注…'});
    try{
      const saved=await readPdfSidecar(this.app,file.path,this.plugin.settings.pdfAnnotationFolder);
      if(this.closed||this.file!==file)return;
      if(saved){
        const parsed=parseBook(saved);
        const pdfResources=Object.values(parsed.resources).filter(resource=>resource.type==='pdf'&&resource.vaultPath);
        if(pdfResources.length===1)pdfResources[0].vaultPath=normalizePath(file.path);
        this.lastSidecarData=saved;
        this.book=parsed;
        this.valid=true;
        this.index=0;
        this.dirty=false;
        this.render();
        if(this.pendingPageTarget){const target=this.pendingPageTarget;this.pendingPageTarget=undefined;this.goToPageTarget(target);}
        return;
      }
      const book=newBook(file.basename);
      const key=uid();
      book.resources[key]={type:'pdf',name:file.name,mime:'application/pdf',data:'',size:file.stat.size,vaultPath:file.path};
      const pages=await this.pdfs.withDocument(key,book,async pdf=>{
        if(shouldUsePdfShells(file.stat.size,pdf.numPages)){
          this.lazyPdfPages=true;
          new Notice('大型 PDF 已快速打开：页面与手写可立即使用，原始 PDF 批注先以背景显示。',6000);
          return createPdfPageShells(pdf,key,file.name);
        }
        this.lazyPdfPages=false;
        return importPdfPages(pdf,key,file.name,book);
      });
      if(this.closed||this.file!==file)return;
      if(this.lazyPdfPages&&pages.length>200)this.layout='single';
      book.pages=pages;
      this.book=book;
      this.valid=true;
      this.index=0;
      this.dirty=false;
      this.render();
      if(this.pendingPageTarget){const target=this.pendingPageTarget;this.pendingPageTarget=undefined;this.goToPageTarget(target);}
    }catch(error){
      this.valid=false;
      this.contentEl.empty();
      this.contentEl.createDiv({cls:'pb-error',text:`无法打开 PDF 批注：${error instanceof Error?error.message:String(error)}`});
    }
  }
  override clear(){
    this.lastSidecarData=undefined;
    this.lazyPdfPages=false;
    super.clear();
  }
}

export { InkFlowView as PenbookView, PdfInkFlowView as PdfPenbookView };
