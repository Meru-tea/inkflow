import { Plugin, PluginSettingTab, Setting, Notice, TFile, normalizePath, Menu, Modal, WorkspaceLeaf, FileView } from 'obsidian';
import { NOTEBOOK_EXT, NOTEBOOK_EXTENSIONS, isNotebookExtension, isPdfExtension, isNotebookPath, newBook, newPage, Notebook, Paper, Pen, InkProfile, clone, parseBook, normalizeInfinitePaper } from './model';
import { notebookWizard, PAPER_NAMES, coverPreview, paperPreview } from './templates';
import { PRESET_COLORS } from './palette';
import { form, pickFile, rememberAnchor } from './dialogs';
import { InkFlowView, PdfInkFlowView, VIEW_TYPE, PDF_VIEW_TYPE, RenderQuality } from './view';
import { DEFAULT_SIDECAR_FOLDER, migratePdfSidecar } from './pdf-sidecar';
import { registerIcons } from './icons';
import { installTooltips } from './tooltips';
import { SHORTCUTS, shortcutHint } from './shortcuts';
import { SelectionClipboard } from './selection-clipboard';
import { PenFavorite, normalizePenFavorites } from './pen-favorites';
import { PenbookEmbedManager as InkFlowEmbedManager } from './embed';
import { LibraryIndex, findLibraryPageMatches } from './library-index';
import { ElementLibrary } from './elements';

export type NormalPen = 'fountain' | 'ballpoint' | 'brush';
export type ReadingFilterMode = 'off' | 'warm' | 'dark' | 'auto';
const ALL_PENS: readonly Pen[] = ['ballpoint', 'fountain', 'brush', 'pencil', 'highlighter'];
const NORMAL_PENS: readonly NormalPen[] = ['fountain', 'ballpoint', 'brush'];

export interface Preferences {
  folder:string; paper:Paper; pen:Pen; normalPen:NormalPen; penColor:string; penWidth:number; pressure:number; fingerInk:boolean;
  leftHanded:boolean; toolbarBottom:boolean; language:'zh'; exportScale:number; eraser:'stroke'|'pixel'; eraserSize:number;
  customColors:string[];presetColors:string[];
  colorHistory:string[]; inkProfiles:Partial<Record<Pen,InkProfile>>; eraserPrecision:'fine'|'standard'; eraserOnly:'all'|'highlighter'|'tape'; eraserAutoPrevious:boolean;
  penEnabled:boolean; scrollDirection:'vertical'|'horizontal'; showResolved:boolean;
  penFavorites?:PenFavorite[]; gridSnap?:boolean; renderQuality?:RenderQuality;
  touchUndoRedo?:boolean;
  openPdfWithInkFlow?:boolean; openPdfWithPenbook?:boolean; pdfAnnotationFolder?:string;
  readingFilter?:ReadingFilterMode;
  excerptFolder?:string;
  ocrCommand?:string;
}
export const DEFAULTS:Preferences={folder:'手写笔记',paper:'ruled',pen:'fountain',normalPen:'fountain',penColor:'#000000',penWidth:3,pressure:1,fingerInk:false,leftHanded:false,toolbarBottom:false,language:'zh',exportScale:1.5,eraser:'stroke',eraserSize:22,customColors:[],presetColors:PRESET_COLORS,colorHistory:[],inkProfiles:{},eraserPrecision:'standard',eraserOnly:'all',eraserAutoPrevious:false,penEnabled:true,scrollDirection:'vertical',showResolved:false,penFavorites:normalizePenFavorites(),gridSnap:false,renderQuality:'high',touchUndoRedo:true,openPdfWithInkFlow:false,pdfAnnotationFolder:DEFAULT_SIDECAR_FOLDER,readingFilter:'off',excerptFolder:'',ocrCommand:''};

export default class InkFlowPlugin extends Plugin {
  settings:Preferences={...DEFAULTS};
  selectionClipboard:SelectionClipboard|null=null;
  embedManager?:InkFlowEmbedManager;
  libraryIndex=new LibraryIndex();
  elements=new ElementLibrary();
  private libraryIndexLoaded=false;
  private libraryIndexLoading?:Promise<void>;
  private patchedPdfViews=new WeakSet<object>();
  private pdfActions=new Set<HTMLElement>();
  private bypassNativeOnce=new WeakMap<WorkspaceLeaf,string>();
  private switchingPdfLeaves=new WeakSet<WorkspaceLeaf>();
  async onload(){
    registerIcons();
    this.register(installTooltips());
    const loaded=await this.loadData();
    this.settings={...DEFAULTS,...loaded};
    const strings=(value:unknown)=>Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'):[];
    const customColors=strings(this.settings.customColors),hasSavedPresets=Array.isArray(loaded?.presetColors);
    const presetColors=hasSavedPresets?strings(loaded.presetColors):DEFAULTS.presetColors;
    this.settings.customColors=hasSavedPresets?customColors.filter(c=>presetColors.some(p=>p.toLowerCase()===c.toLowerCase())):customColors;
    this.settings.presetColors=hasSavedPresets?[...new Set(presetColors)]:[...new Set([...presetColors,...customColors])];
    this.settings.inkProfiles=this.settings.inkProfiles&&typeof this.settings.inkProfiles==='object'?{...this.settings.inkProfiles}:{};
    this.settings.colorHistory=strings(this.settings.colorHistory);
    this.settings.penFavorites=normalizePenFavorites(this.settings.penFavorites);this.settings.gridSnap=Boolean(this.settings.gridSnap);
    if(!ALL_PENS.includes(this.settings.pen))this.settings.pen='fountain';
    if(!NORMAL_PENS.includes(this.settings.normalPen))this.settings.normalPen=NORMAL_PENS.includes(this.settings.pen as NormalPen)?(this.settings.pen as NormalPen):'fountain';
    this.settings.eraserSize=Number.isFinite(this.settings.eraserSize)?Math.max(4,Math.min(80,Math.round(this.settings.eraserSize))):DEFAULTS.eraserSize;
    this.settings.exportScale=Number.isFinite(this.settings.exportScale)?Math.max(1,Math.min(4,this.settings.exportScale)):DEFAULTS.exportScale;
    this.settings.touchUndoRedo=loaded?.touchUndoRedo!==undefined?Boolean(loaded.touchUndoRedo):true;
    this.settings.openPdfWithInkFlow=Boolean(loaded?.openPdfWithInkFlow??loaded?.openPdfWithPenbook??false);
    const configuredFolder=this.settings.pdfAnnotationFolder;
    this.settings.pdfAnnotationFolder=normalizePath(typeof configuredFolder==='string'&&configuredFolder.trim()?configuredFolder.trim():DEFAULT_SIDECAR_FOLDER);
    if(!['standard','high','ultra'].includes(this.settings.renderQuality??''))this.settings.renderQuality='high';
    if(!['off','warm','dark','auto'].includes(this.settings.readingFilter??''))this.settings.readingFilter='off';
    this.settings.excerptFolder=typeof this.settings.excerptFolder==='string'?this.settings.excerptFolder.trim():'';
    this.settings.ocrCommand=typeof this.settings.ocrCommand==='string'?this.settings.ocrCommand.trim():'';
    this.registerView(VIEW_TYPE,leaf=>new InkFlowView(leaf,this));this.registerExtensions([...NOTEBOOK_EXTENSIONS],VIEW_TYPE);
    this.registerView(PDF_VIEW_TYPE,leaf=>new PdfInkFlowView(leaf,this));
    this.addRibbonIcon('pb-pen','新建手写笔记本',()=>void this.createNotebook());
    this.addCommand({id:'new-notebook',name:'新建手写笔记本',callback:()=>void this.createNotebook()});
    this.addCommand({id:'new-infinite-notebook',name:'新建无界笔记',callback:()=>void this.createInfiniteNotebook()});
    this.addCommand({id:'library',name:'笔记本列表',callback:()=>new Library(this).open()});
    this.addCommand({id:'annotate-pdf',name:'用 InkFlow 直接批注 PDF',callback:async()=>{const pdf=await pickFile(this.app,f=>isPdfExtension(f.extension),'选择库中的 PDF');if(pdf)await this.openPdfInInkFlow(pdf);}});
    this.addCommand({id:'import-pdf',name:'从 PDF 创建独立手写笔记本',callback:()=>void this.fromPdf()});
    this.addCommand({id:'prune-unused-resources',name:'清理当前笔记本冗余资源',checkCallback:checking=>{const v=this.app.workspace.getActiveViewOfType(InkFlowView);if(!v)return false;if(!checking)void v.pruneBookResources(true);return true;}});
    for(const [id,label] of SHORTCUTS){
      const hint=shortcutHint(id),name=hint?`${label}（${hint}）`:label;
      this.addCommand({id,name,checkCallback:checking=>{const v=this.app.workspace.getActiveViewOfType(InkFlowView),target=document.activeElement?.closest('.prompt')?null:document.activeElement;if(!v||!v.canShortcut(id,target))return false;if(!checking)void v.executeShortcut(id,false,target).catch(error=>{console.error('InkFlow',error);new Notice(String(error));});return true;}});
    }
    this.registerEvent(this.app.workspace.on('file-menu',(menu,file)=>{
      if(file instanceof TFile && isPdfExtension(file.extension)){
        menu.addItem(i=>i.setTitle('用 InkFlow 批注 PDF').setIcon('pb-pen').onClick(()=>void this.openPdfInInkFlow(file)));
        menu.addItem(i=>i.setTitle('从 PDF 创建独立手写笔记本').setIcon('pb-import').onClick(()=>void this.fromPdf(file)));
      }
      if(file instanceof TFile && isNotebookExtension(file.extension))menu.addItem(i=>i.setTitle('复制笔记本').setIcon('pb-copy').onClick(()=>void this.duplicate(file)));
    }));
    this.registerEvent(this.app.workspace.on('active-leaf-change',leaf=>this.enhancePdfLeaf(leaf)));
    this.registerEvent(this.app.workspace.on('file-open',()=>{for(const leaf of this.app.workspace.getLeavesOfType('pdf'))this.enhancePdfLeaf(leaf);}));
    this.registerEvent(this.app.workspace.on('layout-change',()=>{for(const leaf of this.app.workspace.getLeavesOfType('pdf'))this.enhancePdfLeaf(leaf);}));
    this.app.workspace.onLayoutReady(()=>{for(const leaf of this.app.workspace.getLeavesOfType('pdf'))this.enhancePdfLeaf(leaf);});
    const handleProtocol=async(params:Record<string,string>)=>{
      if(params.vault&&params.vault!==this.app.vault.getName())return;
      const file=this.app.vault.getAbstractFileByPath(normalizePath(params.file??''));if(!(file instanceof TFile))return;
      const parsedPageNum=params.pageNum?Number.parseInt(params.pageNum,10):NaN;
      const pageNum=Number.isFinite(parsedPageNum)&&parsedPageNum>0?parsedPageNum:undefined;
      if(isPdfExtension(file.extension)){
        await this.openPdfInInkFlow(file,undefined,{pageId:params.page||undefined,pageNum});
        return;
      }
      if(!isNotebookExtension(file.extension))return;
      const leaf=this.app.workspace.getLeaf(false);await leaf.openFile(file);
      if(leaf.view instanceof InkFlowView){
        if(params.bookmark)leaf.view.goToBookmarkId(params.bookmark);
        else if(params.page||pageNum)leaf.view.goToPageTarget({pageId:params.page||undefined,pageNum});
      }
    };
    this.registerObsidianProtocolHandler('inkflow',handleProtocol);
    this.registerObsidianProtocolHandler('penbook',handleProtocol);
    this.embedManager=new InkFlowEmbedManager(this);
    this.embedManager.register(this);
    this.registerEvent(this.app.vault.on('modify',file=>{if(file instanceof TFile&&isNotebookExtension(file.extension))this.libraryIndex.invalidate(file.path);}));
    this.registerEvent(this.app.vault.on('delete',file=>{if(file instanceof TFile&&isNotebookExtension(file.extension))this.libraryIndex.invalidate(file.path);}));
    this.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{
      if(!(file instanceof TFile))return;
      if(isNotebookExtension(file.extension))this.libraryIndex.rename(oldPath,file.path);
      else if(isNotebookPath(oldPath))this.libraryIndex.invalidate(oldPath);
      if(isPdfExtension(file.extension)){
        const openPdfViews=this.app.workspace.getLeavesOfType(PDF_VIEW_TYPE)
          .map(l=>l.view)
          .filter((v):v is PdfInkFlowView=>v instanceof PdfInkFlowView&&v.file===file&&v.valid&&!v.closed);
        if(openPdfViews.length){
          void (async()=>{
            await openPdfViews[0].handleSourcePdfRename(oldPath,file.path);
            for(let i=1;i<openPdfViews.length;i++)openPdfViews[i].syncSourcePdfPath(oldPath,file.path);
          })();
        }else{
          void migratePdfSidecar(this.app,oldPath,file.path,this.settings.pdfAnnotationFolder).then(migrated=>{
            if(migrated)this.embedManager?.notifyPdfSidecarChanged(file.path);
          });
        }
      }
    }));
    this.addSettingTab(new InkFlowSettings(this));
  }
  onunload(){
    rememberAnchor(null);
    for(const el of this.pdfActions)el.remove();
    this.pdfActions.clear();
    void this.embedManager?.unload();
    this.libraryIndex.clear();
    this.libraryIndexLoaded=false;
    this.libraryIndexLoading=undefined;
  }
  private libraryIndexPath(){return normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}/library-index.json`);}
  private elementsPath(){return normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}/elements.json`);}
  async loadLibraryIndex(){
    if(this.libraryIndexLoaded)return;
    if(!this.libraryIndexLoading){
      this.libraryIndexLoading=(async()=>{
        try{
          const path=this.libraryIndexPath();
          await this.libraryIndex.load(async()=>{
            if(!await this.app.vault.adapter.exists(path))return null;
            return await this.app.vault.adapter.read(path);
          });
        }catch{/* Fallback cleanly to memory-only if adapter fails. */}
        finally{
          this.libraryIndexLoaded=true;
          this.libraryIndexLoading=undefined;
        }
      })();
    }
    await this.libraryIndexLoading;
  }
  async saveLibraryIndex(){
    try{
      const path=this.libraryIndexPath();
      await this.libraryIndex.save(data=>this.app.vault.adapter.write(path,data));
    }catch{/* Fallback cleanly to memory-only if adapter fails. */}
  }
  async loadElements(){
    try{
      const path=this.elementsPath();
      await this.elements.load(async()=>{
        if(!await this.app.vault.adapter.exists(path))return null;
        return await this.app.vault.adapter.read(path);
      });
    }catch{/* Fallback to built-in elements if adapter fails. */}
  }
  async saveElements(){
    try{
      const path=this.elementsPath();
      await this.elements.save(data=>this.app.vault.adapter.write(path,data));
    }catch{/* Ignore transient write errors. */}
  }
  syncAllViews(){
    for(const type of[VIEW_TYPE,PDF_VIEW_TYPE])for(const leaf of this.app.workspace.getLeavesOfType(type))if(leaf.view instanceof InkFlowView)leaf.view.syncSettings();
  }
  asset(path:string){const url=this.app.vault.adapter.getResourcePath(normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}/${path}`));return path.endsWith('/')?url.split('?')[0].replace(/\/?$/,'/'):url;}
  async saveSettings(){await this.saveData(this.settings);}
  async folder(path:string){
    const p=normalizePath(path);
    if(!p||p==='/')return '';
    const parts=p.split('/').filter(Boolean);
    let current='';
    for(const seg of parts){
      current=current?`${current}/${seg}`:seg;
      if(!await this.app.vault.adapter.exists(current)){
        try{await this.app.vault.createFolder(current);}catch(err){if(!await this.app.vault.adapter.exists(current))throw err;}
      }
    }
    return current;
  }
  async unique(path:string){const base=normalizePath(path);let p=base,i=1;const slash=base.lastIndexOf('/'),dot=base.lastIndexOf('.');const hasExt=dot>slash,stem=hasExt?base.slice(0,dot):base,ext=hasExt?base.slice(dot):'';while(await this.app.vault.adapter.exists(p)){p=`${stem} ${i++}${ext}`;}return p;}
  async writeBinary(name:string,bytes:Uint8Array,subFolder='导出'){
    const base=await this.folder(subFolder.includes('/')?subFolder:`${this.settings.folder}/${subFolder}`),path=await this.unique(`${base?base+'/':''}${name}`);
    const data=new Uint8Array(bytes).buffer;await this.app.vault.createBinary(path,data);new Notice(`已保存：${path}`);return path;
  }
  async createNotebook(title?:string,book?:Notebook){
    if(!title){const draft=await notebookWizard(this.app,this.settings.paper);if(!draft)return;book=draft;title=draft.title;}
    const safe=title.replace(/[\\/:*?"<>|#\[\]]/g,'-'),folder=await this.folder(this.settings.folder);
    const path=await this.unique(`${folder?folder+'/':''}${safe}.${NOTEBOOK_EXT}`);const file=await this.app.vault.create(path,JSON.stringify(book??newBook(title,this.settings.paper)));
    const leaf=this.app.workspace.getLeaf(false);await leaf.openFile(file);return leaf.view instanceof InkFlowView?leaf.view:undefined;
  }
  async createInfiniteNotebook(){
    const draft=await notebookWizard(this.app,normalizeInfinitePaper(this.settings.paper),'infinite');
    if(!draft)return;
    return this.createNotebook(draft.title,draft);
  }
  async duplicate(file:TFile){const b=parseBook(await this.app.vault.read(file));b.title+=' 副本';b.created=new Date().toISOString();await this.createNotebook(b.title,b);}
  async openPdfInInkFlow(file:TFile,leaf?:WorkspaceLeaf,pageTarget?:{pageId?:string;pageNum?:number}){
    const target=leaf??this.app.workspace.getLeaf(false);
    this.bypassNativeOnce.delete(target);
    if(this.switchingPdfLeaves.has(target))return;
    this.switchingPdfLeaves.add(target);
    try{
      await target.setViewState({type:PDF_VIEW_TYPE,active:true,state:{file:file.path}});
      this.app.workspace.revealLeaf(target);
      const view=target.view instanceof PdfInkFlowView?target.view:undefined;
      if(view&&pageTarget&&(pageTarget.pageId||pageTarget.pageNum))view.goToPageTarget(pageTarget);
      return view;
    }finally{this.switchingPdfLeaves.delete(target);}
  }
  async openPdfInNativeView(leaf:WorkspaceLeaf,file:TFile){
    this.bypassNativeOnce.set(leaf,file.path);
    await leaf.setViewState({type:'pdf',active:true,state:{file:file.path}});
    this.app.workspace.revealLeaf(leaf);
  }
  private enhancePdfLeaf(leaf:WorkspaceLeaf|null){
    if(!leaf)return;
    const view=leaf.view;
    if(!(view instanceof FileView)||view.getViewType()!=='pdf')return;
    const file=view.file;
    if(!file||!isPdfExtension(file.extension))return;
    if(!this.patchedPdfViews.has(view)){
      this.patchedPdfViews.add(view);
      const btn=view.addAction('pb-pen','用 InkFlow 批注 PDF',()=>{const current=view.file;if(current&&isPdfExtension(current.extension))void this.openPdfInInkFlow(current,leaf);});
      if(btn)this.pdfActions.add(btn);
    }
    if(this.settings.openPdfWithInkFlow){
      if(this.bypassNativeOnce.get(leaf)===file.path||this.switchingPdfLeaves.has(leaf))return;
      void this.openPdfInInkFlow(file,leaf);
    }
  }
  async fromPdf(file?:TFile){const pdf=file??await pickFile(this.app,f=>isPdfExtension(f.extension),'选择库中的 PDF');if(!pdf)return;const view=await this.createNotebook(pdf.basename);if(view)await view.importVaultFile(pdf,true);}
}
export const PAPERS=PAPER_NAMES;

class Library extends Modal {
  constructor(private plugin:InkFlowPlugin){super(plugin.app);}
  async onOpen(){
    this.titleEl.setText('InkFlow · 笔记本');const search=this.contentEl.createEl('input',{attr:{placeholder:'搜索名称、标签、书签、页面内容…',type:'search'}});search.addClass('pb-library-search');
    const list=this.contentEl.createDiv('pb-library');
    await this.plugin.loadLibraryIndex();
    const files=this.app.vault.getFiles().filter(f=>isNotebookExtension(f.extension)).sort((a,b)=>b.stat.mtime-a.stat.mtime);
    const fileByPath=new Map(files.map(f=>[f.path,f]));
    const entries=await this.plugin.libraryIndex.getEntries(files,file=>this.app.vault.read(file));
    if(this.plugin.libraryIndex.dirty)void this.plugin.saveLibraryIndex();
    const openAt=async(filePath:string,pageId?:string)=>{
      const file=fileByPath.get(filePath);
      this.close();
      if(!file)return;
      const leaf=this.app.workspace.getLeaf(false);
      await leaf.openFile(file);
      if(pageId&&leaf.view instanceof InkFlowView)leaf.view.goToId(pageId);
    };
    const draw=()=>{list.empty();const query=search.value.trim().toLowerCase();for(const entry of entries){if(query&&!entry.searchText.includes(query))continue;
      const card=list.createDiv({cls:'pb-library-card'});card.setAttribute('role','button');card.setAttribute('tabindex','0');
      const cover=card.createDiv({cls:'pb-book-cover'});
      if(entry.isInfinite){
        cover.addClass('pb-book-cover-infinite');
        if(entry.hasCover!==false)coverPreview(cover,entry);else paperPreview(cover,{...newPage(entry.firstPagePaper),color:entry.firstPageColor,spacing:entry.firstPageSpacing},true);
        cover.createSpan({cls:'pb-infinite-badge',text:'∞ 无界'});
      }else{
        if(entry.hasCover!==false)coverPreview(cover,entry);else cover.style.background=entry.firstPageColor;
      }
      card.createEl('strong',{text:entry.title});
      card.createEl('small',{text:entry.isInfinite?`无界笔记${entry.bookmarkCount?` · ${entry.bookmarkCount} 个书签`:''} · ${entry.path}`:`${entry.pageCount} 页 · ${entry.path}`});
      if(query&&!entry.isInfinite){
        const matches=findLibraryPageMatches(entry,query,4);
        if(matches.length){
          const pills=card.createDiv({cls:'pb-library-matches'});
          for(const m of matches){
            const pill=pills.createEl('button',{cls:'pb-library-match-pill',text:`P.${m.pageIndex+1} ${m.snippet}`,attr:{type:'button',title:`跳转到第 ${m.pageIndex+1} 页：${m.title}`}});
            pill.onclick=e=>{e.stopPropagation();void openAt(entry.path,m.pageId);};
          }
        }
      }
      card.onclick=()=>void openAt(entry.path);
      card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();void openAt(entry.path);}};
    }
      if(!list.children.length)list.createEl('p',{text:'没有匹配的笔记本。使用左侧钢笔按钮新建。'});
    };search.oninput=draw;draw();
  }
}
class InkFlowSettings extends PluginSettingTab {
  constructor(private plugin:InkFlowPlugin){super(plugin.app,plugin);}
  display(){const el=this.containerEl;el.empty();new Setting(el).setName('InkFlow 手写笔记').setHeading();
    new Setting(el).setName('新笔记本文件夹').addText(t=>t.setValue(this.plugin.settings.folder).onChange(async v=>{this.plugin.settings.folder=normalizePath(v||'手写笔记');await this.plugin.saveSettings();}));
    new Setting(el).setName('默认纸张').addDropdown(d=>d.addOptions(PAPERS).setValue(this.plugin.settings.paper).onChange(async v=>{this.plugin.settings.paper=v as Paper;await this.plugin.saveSettings();}));
    new Setting(el).setName('默认墨水颜色').addColorPicker(c=>c.setValue(this.plugin.settings.penColor).onChange(async v=>{this.plugin.settings.penColor=v;await this.plugin.saveSettings();}));
    new Setting(el).setName('默认笔宽').addSlider(s=>s.setLimits(1,20,1).setValue(this.plugin.settings.penWidth).setDynamicTooltip().onChange(async v=>{this.plugin.settings.penWidth=v;await this.plugin.saveSettings();}));
    new Setting(el).setName('压感响应').setDesc('小于 1 时轻触更粗，大于 1 时需要更大压力。').addSlider(s=>s.setLimits(.3,2,.1).setValue(this.plugin.settings.pressure).setDynamicTooltip().onChange(async v=>{this.plugin.settings.pressure=v;await this.plugin.saveSettings();}));
    new Setting(el).setName('全局橡皮擦像素大小').setDesc('所有笔记本与 PDF 共享同一套屏幕像素半径，放大缩小时视觉大小保持一致。').addSlider(s=>s.setLimits(4,80,1).setValue(this.plugin.settings.eraserSize).setDynamicTooltip().onChange(async v=>{this.plugin.settings.eraserSize=v;await this.plugin.saveSettings();this.plugin.syncAllViews();}));
    new Setting(el).setName('画布清晰度').setDesc('调高可让笔迹与 PDF 细节更锐利；超长 PDF 在平板上若显存吃紧可切回标准。').addDropdown(d=>d.addOptions({standard:'标准（最高 2×，省内存）',high:'高清（最高 3×，推荐）',ultra:'超清（最高 4×，高显存）'}).setValue(this.plugin.settings.renderQuality??'high').onChange(async v=>{this.plugin.settings.renderQuality=v as RenderQuality;await this.plugin.saveSettings();for(const type of[VIEW_TYPE,PDF_VIEW_TYPE])for(const leaf of this.app.workspace.getLeavesOfType(type))if(leaf.view instanceof InkFlowView)leaf.view.refreshRenderQuality();}));
    new Setting(el).setName('导出清晰度').setDesc('控制导出 PNG 及 PDF 栅格背景/对象的缩放倍率。').addDropdown(d=>d.addOptions({'1':'轻量（1×）','1.5':'标准（1.5×）','2':'高清（2×，推荐）','3':'超清（3×）'}).setValue(String(this.plugin.settings.exportScale??1.5)).onChange(async v=>{this.plugin.settings.exportScale=Number(v)||1.5;await this.plugin.saveSettings();}));
    new Setting(el).setName('阅读护眼滤镜').setDesc('仅调整屏幕阅读观感（暖色纸张 / 暗色反色阅读），不会改变原始笔迹颜色和导出结果。').addDropdown(d=>d.addOptions({off:'关闭',warm:'暖色护眼',dark:'暗色护眼反色',auto:'跟随 Obsidian 暗色主题'}).setValue(this.plugin.settings.readingFilter??'off').onChange(async v=>{this.plugin.settings.readingFilter=v as ReadingFilterMode;await this.plugin.saveSettings();this.plugin.syncAllViews();}));
    new Setting(el).setName('默认直接用 InkFlow 打开 PDF').setDesc('开启后点击库中的 PDF 文件会直接进入 InkFlow 批注模式，顶部按钮可随时切回原生 PDF 阅读器。').addToggle(t=>t.setValue(Boolean(this.plugin.settings.openPdfWithInkFlow)).onChange(async v=>{this.plugin.settings.openPdfWithInkFlow=v;await this.plugin.saveSettings();}));
    new Setting(el).setName('PDF 批注笔迹目录').setDesc('存放 PDF 伴生笔迹文件的隐藏目录，默认在文件列表中不可见，且兼容自动读取旧 .penbook-annotations 目录中的批注。').addText(t=>t.setValue(this.plugin.settings.pdfAnnotationFolder||DEFAULT_SIDECAR_FOLDER).onChange(async v=>{this.plugin.settings.pdfAnnotationFolder=normalizePath(v.trim()||DEFAULT_SIDECAR_FOLDER);await this.plugin.saveSettings();}));
    new Setting(el).setName('区域摘录保存目录').setDesc('留空时默认保存到「新笔记本文件夹/摘录」。').addText(t=>t.setPlaceholder(`${this.plugin.settings.folder}/摘录`).setValue(this.plugin.settings.excerptFolder??'').onChange(async v=>{this.plugin.settings.excerptFolder=v.trim()?normalizePath(v.trim()):'';await this.plugin.saveSettings();}));
    new Setting(el).setName('本地 OCR 命令（可选，仅桌面端）').setDesc('完全本地执行，不联网；使用 {input} 占位页面临时 PNG 路径，例如：tesseract {input} stdout -l chi_sim+eng。留空则仅使用手动页面摘要。').addText(t=>t.setPlaceholder('tesseract {input} stdout -l chi_sim+eng').setValue(this.plugin.settings.ocrCommand??'').onChange(async v=>{this.plugin.settings.ocrCommand=v.trim();await this.plugin.saveSettings();}));
    for(const [key,name,desc] of [['fingerInk','允许手指书写','关闭时手指只负责平移和双指缩放，S Pen 与鼠标负责书写。'],['touchUndoRedo','双指轻点撤销 / 三指轻点重做','在平板上用双指轻点快速撤销、三指轻点快速重做。'],['leftHanded','左手布局','将页面导航放在右侧。'],['toolbarBottom','工具栏放在底部','适合平板横屏书写。']] as const)new Setting(el).setName(name).setDesc(desc).addToggle(t=>t.setValue(Boolean(this.plugin.settings[key])).onChange(async v=>{this.plugin.settings[key]=v;await this.plugin.saveSettings();this.plugin.syncAllViews();}));
    new Setting(el).setName('画布快捷键').setHeading();
    el.createEl('p',{text:'快捷键仅在 InkFlow 画布中生效；输入文字时保留原生编辑快捷键。Mod 在 macOS 上为 Cmd，其他平台为 Ctrl。可在 Obsidian 的快捷键设置中搜索 InkFlow，为以下命令另绑按键。'});
    const shortcuts=el.createEl('table'),head=shortcuts.createEl('thead').createEl('tr');head.createEl('th',{text:'操作'});head.createEl('th',{text:'默认按键'});const body=shortcuts.createEl('tbody');for(const [,name,keys]of SHORTCUTS){const row=body.createEl('tr');row.createEl('td',{text:name});row.createEl('td',{text:keys.join(' / ')||'可在快捷键设置中绑定'});}
    el.createEl('p',{text:'方向键移动 1 像素，Shift + 方向键移动 10 像素。复制或剪切后可切换到另一本 InkFlow / Penbook 笔记本粘贴选区。'});
    el.createEl('p',{text:'运行时完全本地，新建笔记本使用 .inkflow 后缀，并双兼容打开和嵌入旧版 .penbook 文件。'});
  }
}
