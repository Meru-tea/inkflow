import {
  App,
  MarkdownPostProcessorContext,
  MarkdownRenderChild,
  Plugin,
  TFile,
  WorkspaceLeaf,
  normalizePath,
  parseLinktext,
} from 'obsidian';
import { Notebook, Page, ViewportBookmark, NOTEBOOK_EXTENSIONS, isInfiniteBook, isNotebookExtension, isPdfExtension, parseBook } from './model';
import { Rect, clampInfiniteZoom, contentBounds, renderInfiniteExportCanvas } from './infinite';
import { PDFs } from './pdf';
import { readPdfSidecar, statPdfSidecarMtime } from './pdf-sidecar';
import { Renderer } from './render';
import { icon } from './icons';

export type EmbedTarget =
  | { mode: 'paged'; page: Page; pageIndex: number }
  | { mode: 'infinite'; page: Page; bookmark?: ViewportBookmark; region: Rect };

export interface EmbedCacheEntry {
  mtime: number;
  dataUrl: string;
  width: number;
  height: number;
  label: string;
  targetId?: string;
  targetPageIndex?: number;
  isInfinite: boolean;
  isPdf?: boolean;
}

export interface EmbedPluginHost {
  app: App;
  asset: (path: string) => string;
  settings?: { showResolved?: boolean; pdfAnnotationFolder?: string };
  openPdfInInkFlow?: (file: TFile, leaf?: WorkspaceLeaf, target?: { pageId?: string; pageNum?: number }) => Promise<unknown>;
  registerMarkdownPostProcessor: Plugin['registerMarkdownPostProcessor'];
  registerMarkdownCodeBlockProcessor: Plugin['registerMarkdownCodeBlockProcessor'];
  registerEvent: Plugin['registerEvent'];
  register: Plugin['register'];
}

const DEFAULT_INFINITE_REGION: Rect = { x: -400, y: -300, w: 800, h: 600 };
const MAX_CACHE_ENTRIES = 32;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_PREVIEW_DIM = 1800;

function cleanSubpath(subpath?: string): string {
  return (subpath ?? '').trim().replace(/^#/, '').trim();
}

export function resolveEmbedTarget(book: Notebook, subpath?: string): EmbedTarget {
  const needle = cleanSubpath(subpath);
  if (isInfiniteBook(book)) {
    const page = book.pages[0];
    const bookmarks = book.bookmarks ?? [];
    let bookmark: ViewportBookmark | undefined;
    if (needle) {
      const lower = needle.toLowerCase();
      bookmark =
        bookmarks.find(bm => bm.id === needle) ??
        bookmarks.find(bm => bm.title.trim() === needle) ??
        bookmarks.find(bm => bm.title.trim().toLowerCase() === lower);
    }
    if (bookmark) {
      const z = clampInfiniteZoom(bookmark.zoom);
      return {
        mode: 'infinite',
        page,
        bookmark,
        region: {
          x: bookmark.x - 420 / z,
          y: bookmark.y - 300 / z,
          w: 840 / z,
          h: 600 / z,
        },
      };
    }
    return {
      mode: 'infinite',
      page,
      region: contentBounds(page.items, 48) ?? { ...DEFAULT_INFINITE_REGION },
    };
  }

  if (needle) {
    const byId = book.pages.findIndex(p => p.id === needle);
    if (byId >= 0) return { mode: 'paged', page: book.pages[byId], pageIndex: byId };

    const numMatch = /^p?(\d+)$/i.exec(needle);
    if (numMatch) {
      const idx = Number.parseInt(numMatch[1], 10) - 1;
      if (idx >= 0 && idx < book.pages.length) {
        return { mode: 'paged', page: book.pages[idx], pageIndex: idx };
      }
    }

    const byExactTitle = book.pages.findIndex(p => p.title.trim() === needle);
    if (byExactTitle >= 0) return { mode: 'paged', page: book.pages[byExactTitle], pageIndex: byExactTitle };

    const lower = needle.toLowerCase();
    const byTitle = book.pages.findIndex(p => p.title.trim().toLowerCase() === lower);
    if (byTitle >= 0) return { mode: 'paged', page: book.pages[byTitle], pageIndex: byTitle };
  }

  return { mode: 'paged', page: book.pages[0], pageIndex: 0 };
}

export function formatEmbedLink(filePath: string, targetId?: string): string {
  const cleanTarget = targetId?.trim().replace(/^#/, '');
  return `![[${filePath}${cleanTarget ? '#' + cleanTarget : ''}]]`;
}

async function canvasToPngDataUrl(
  canvas: HTMLCanvasElement,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const width = canvas.width;
  const height = canvas.height;
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(blob => {
          if (!blob) {
            try {
              resolve(canvas.toDataURL('image/png'));
            } catch (error) {
              reject(error);
            }
            return;
          }
          if (typeof FileReader === 'function') {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error ?? new Error('无法读取预览图片'));
            reader.readAsDataURL(blob);
          } else {
            try {
              resolve(canvas.toDataURL('image/png'));
            } catch (error) {
              reject(error);
            }
          }
        }, 'image/png');
      } else {
        resolve(canvas.toDataURL('image/png'));
      }
    });
    return { dataUrl, width, height };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

class PenbookEmbedChild extends MarkdownRenderChild {
  private trackedPath: string;

  constructor(
    private manager: PenbookEmbedManager,
    containerEl: HTMLElement,
    private file: TFile,
    private subpath: string,
    private sourcePath: string,
  ) {
    super(containerEl);
    this.trackedPath = file.path;
    this.manager.claimHost(containerEl);
  }

  onload(): void {
    this.manager.trackChild(this, this.trackedPath);
    const app = this.manager.hostApp;
    if (app) {
      this.registerEvent(
        app.vault.on('modify', changed => {
          if (changed === this.file || changed.path === this.file.path) {
            void this.refresh();
          }
        }),
      );
      this.registerEvent(
        app.vault.on('rename', (changed, oldPath) => {
          if (changed === this.file || oldPath === this.trackedPath) {
            this.manager.retrackChild(this, oldPath, this.file.path);
            this.trackedPath = this.file.path;
          }
        }),
      );
    }
    void this.refresh();
  }

  loadFile(): Promise<void> {
    return this.refresh();
  }

  refresh(): Promise<void> {
    return this.manager.renderEmbedInto(this.containerEl, this.file, this.subpath, this.sourcePath);
  }

  onunload(): void {
    this.manager.releaseHost(this.containerEl);
    this.manager.untrackChild(this, this.trackedPath);
  }
}

interface CacheRecord {
  entry: EmbedCacheEntry;
  bytes: number;
  path: string;
  versionKey: string;
}

function scopeBookResources(book: Notebook, scope: string): void {
  const keys = Object.keys(book.resources);
  if (!keys.length) return;
  const map = new Map<string, string>();
  const nextResources: Notebook['resources'] = {};
  for (const k of keys) {
    const scoped = `${scope}::${k}`;
    map.set(k, scoped);
    nextResources[scoped] = book.resources[k];
  }
  book.resources = nextResources;
  for (const page of book.pages) {
    if (page.background && map.has(page.background.resource)) {
      page.background = { ...page.background, resource: map.get(page.background.resource)! };
    }
    for (const o of page.items) {
      if (o.resource && map.has(o.resource)) o.resource = map.get(o.resource)!;
      if (o.pdfNative && map.has(o.pdfNative.resource)) {
        o.pdfNative = { ...o.pdfNative, resource: map.get(o.pdfNative.resource)! };
      }
    }
  }
}

export class PenbookEmbedManager {
  private renderer = new Renderer();
  private pdfs?: PDFs;
  private plugin?: EmbedPluginHost;
  private cache = new Map<string, CacheRecord>();
  private cacheBytes = 0;
  private sidecarEpochs = new Map<string, number>();
  private inFlight = new Map<string, Promise<EmbedCacheEntry>>();
  private mountedByPath = new Map<string, Set<PenbookEmbedChild>>();
  private activeChildren = new Set<PenbookEmbedChild>();
  private mountedHosts = new WeakSet<HTMLElement>();
  private containerEpochs = new WeakMap<HTMLElement, number>();
  private unregisterEmbed?: () => void;
  private registered = false;
  private disposed = false;

  constructor(plugin?: EmbedPluginHost) {
    if (plugin) {
      this.plugin = plugin;
      this.pdfs = new PDFs(p => plugin.asset(p), path => this.readVaultBinary(plugin.app, path));
    }
  }

  notifyPdfSidecarChanged(pdfPath: string): void {
    if (this.disposed) return;
    const norm = normalizePath(pdfPath);
    this.sidecarEpochs.set(norm, (this.sidecarEpochs.get(norm) ?? 0) + 1);
    for (const [k, rec] of this.cache) {
      if (normalizePath(rec.path) === norm) {
        this.cache.delete(k);
        this.cacheBytes -= rec.bytes;
      }
    }
    for (const [trackedPath, set] of this.mountedByPath) {
      if (normalizePath(trackedPath) === norm) {
        for (const child of [...set]) void child.refresh();
      }
    }
  }
  private async readVaultBinary(app: App, vaultPath: string): Promise<Uint8Array> {
    const file = app.vault.getAbstractFileByPath(normalizePath(vaultPath));
    if (file instanceof TFile) return new Uint8Array(await app.vault.readBinary(file));
    if (await app.vault.adapter.exists(vaultPath)) return new Uint8Array(await app.vault.adapter.readBinary(vaultPath));
    throw new Error(`找不到关联的 PDF 文件：${vaultPath}`);
  }

  get hostApp(): App | undefined {
    return this.plugin?.app;
  }

  get cacheSize(): number {
    return this.cache.size;
  }

  claimHost(el: HTMLElement): void {
    this.mountedHosts.add(el);
  }

  releaseHost(el: HTMLElement): void {
    this.mountedHosts.delete(el);
  }

  hasHost(el: HTMLElement): boolean {
    return this.mountedHosts.has(el) || Boolean(el.classList?.contains('pb-embed-host'));
  }

  mountedCount(filePath?: string): number {
    if (filePath !== undefined) return this.mountedByPath.get(filePath)?.size ?? 0;
    return this.activeChildren.size;
  }

  trackChild(child: PenbookEmbedChild, filePath: string): void {
    this.activeChildren.add(child);
    let set = this.mountedByPath.get(filePath);
    if (!set) {
      set = new Set();
      this.mountedByPath.set(filePath, set);
    }
    set.add(child);
  }

  retrackChild(child: PenbookEmbedChild, oldPath: string, newPath: string): void {
    const oldSet = this.mountedByPath.get(oldPath);
    if (oldSet) {
      oldSet.delete(child);
      if (!oldSet.size) this.mountedByPath.delete(oldPath);
    }
    if (this.activeChildren.has(child)) {
      let nextSet = this.mountedByPath.get(newPath);
      if (!nextSet) {
        nextSet = new Set();
        this.mountedByPath.set(newPath, nextSet);
      }
      nextSet.add(child);
    }
  }

  untrackChild(child: PenbookEmbedChild, filePath: string): void {
    this.activeChildren.delete(child);
    const set = this.mountedByPath.get(filePath);
    if (set) {
      set.delete(child);
      if (!set.size) this.mountedByPath.delete(filePath);
    }
  }

  register(plugin: EmbedPluginHost): void {
    this.disposed = false;
    this.plugin = plugin;
    if (!this.pdfs) this.pdfs = new PDFs(p => plugin.asset(p), path => this.readVaultBinary(plugin.app, path));
    if (this.registered) return;
    this.registered = true;

    plugin.registerMarkdownPostProcessor((el, ctx) => {
      this.processMarkdown(el, ctx);
    });

    plugin.registerMarkdownCodeBlockProcessor('inkflow', (source, el, ctx) => {
      this.renderCodeBlock(source, el, ctx);
    });
    plugin.registerMarkdownCodeBlockProcessor('penbook', (source, el, ctx) => {
      this.renderCodeBlock(source, el, ctx);
    });

    const registry = (plugin.app as unknown as {
      embedRegistry?: {
        registerExtension?: (ext: string, creator: unknown) => (() => void) | void;
        unregisterExtension?: (ext: string) => void;
        unregisterExtensions?: (exts: string[]) => void;
      };
    }).embedRegistry;

    if (registry?.registerExtension) {
      const creator = (
        context: { containerEl: HTMLElement; sourcePath?: string },
        file: TFile,
        subpath = '',
      ) => new PenbookEmbedChild(this, context.containerEl, file, subpath, context.sourcePath ?? '');
      const disposers = NOTEBOOK_EXTENSIONS.map(ext => registry.registerExtension!(ext, creator));
      const unregister = () => {
        if (this.unregisterEmbed !== unregister) return;
        this.unregisterEmbed = undefined;
        let disposedAny = false;
        for (const dispose of disposers) {
          if (typeof dispose === 'function') {
            dispose();
            disposedAny = true;
          }
        }
        if (!disposedAny) {
          if (typeof registry.unregisterExtensions === 'function') {
            registry.unregisterExtensions([...NOTEBOOK_EXTENSIONS]);
          } else if (typeof registry.unregisterExtension === 'function') {
            for (const ext of NOTEBOOK_EXTENSIONS) registry.unregisterExtension(ext);
          }
        }
      };
      this.unregisterEmbed = unregister;
      plugin.register(unregister);
    }

    plugin.register(() => {
      void this.unload();
    });
  }

  private processMarkdown(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const app = this.plugin?.app;
    if (!app || this.disposed) return;

    const embeds: HTMLElement[] = [];
    if (typeof el.matches === 'function' && el.matches('.internal-embed[src]')) {
      embeds.push(el);
    }
    if (typeof el.querySelectorAll === 'function') {
      el.querySelectorAll<HTMLElement>('.internal-embed[src]').forEach(node => {
        if (!embeds.includes(node)) embeds.push(node);
      });
    }

    for (const embedEl of embeds) {
      if (this.hasHost(embedEl)) continue;
      const rawSrc = embedEl.getAttribute('src')?.trim();
      if (!rawSrc) continue;
      const { path, subpath } = parseLinktext(rawSrc);
      const cleanPath = path.split('|')[0].trim();
      if (!cleanPath) continue;
      const dest = app.metadataCache.getFirstLinkpathDest(cleanPath, ctx.sourcePath);
      if (!(dest instanceof TFile) || !isNotebookExtension(dest.extension)) continue;
      const child = new PenbookEmbedChild(this, embedEl, dest, cleanSubpath(subpath), ctx.sourcePath);
      ctx.addChild(child);
    }
  }

  renderCodeBlock(source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const app = this.plugin?.app;
    if (!app || this.disposed) return;

    const raw = source.trim().replace(/^!?\[\[/, '').replace(/\]\]$/, '').trim();
    const { path, subpath } = parseLinktext(raw);
    const cleanPath = path.split('|')[0].trim();
    const dest = cleanPath
      ? (app.metadataCache.getFirstLinkpathDest(cleanPath, ctx.sourcePath)
        ?? (() => {
          const abstract = app.vault.getAbstractFileByPath(normalizePath(cleanPath));
          return abstract instanceof TFile ? abstract : null;
        })())
      : null;

    if (!dest || (!isNotebookExtension(dest.extension) && !isPdfExtension(dest.extension))) {
      el.empty();
      el.createDiv({ cls: 'pb-embed-error', text: '找不到 InkFlow 笔记本或 PDF 文件' });
      return;
    }

    const child = new PenbookEmbedChild(this, el, dest, cleanSubpath(subpath), ctx.sourcePath);
    ctx.addChild(child);
  }

  async renderEmbedInto(
    container: HTMLElement,
    file: TFile,
    subpath: string,
    _sourcePath: string,
  ): Promise<void> {
    const app = this.plugin?.app;
    if (!app || this.disposed) return;

    const epoch = (this.containerEpochs.get(container) ?? 0) + 1;
    this.containerEpochs.set(container, epoch);
    const normSubpath = cleanSubpath(subpath);
    const mtime = file.stat?.mtime ?? 0;
    const isPdf = isPdfExtension(file.extension);
    const normPath = normalizePath(file.path);
    const sidecarMtime = isPdf ? await statPdfSidecarMtime(app, file.path, this.plugin?.settings?.pdfAnnotationFolder) : 0;
    if (this.disposed || this.containerEpochs.get(container) !== epoch) return;
    const sidecarRev = isPdf ? (this.sidecarEpochs.get(normPath) ?? 0) : 0;
    const versionKey = isPdf ? `${mtime}:${sidecarMtime}:${sidecarRev}` : String(mtime);
    const showResolved = Boolean(this.plugin?.settings?.showResolved);
    const key = `${file.path}:${versionKey}:${normSubpath}:${showResolved ? '1' : '0'}`;

    try {
      let entry = this.getCache(key);
      if (!entry) {
        let task = this.inFlight.get(key);
        if (!task) {
          task = this.renderCacheEntry(app, file, normSubpath, mtime, showResolved)
            .then(rendered => {
              if (!this.disposed) this.setCache(key, file.path, versionKey, rendered);
              return rendered;
            })
            .finally(() => {
              if (this.inFlight.get(key) === task) this.inFlight.delete(key);
            });
          this.inFlight.set(key, task);
        }
        entry = await task;
      }

      if (this.disposed || this.containerEpochs.get(container) !== epoch) return;
      this.renderCard(container, file, entry, app);
    } catch {
      if (this.disposed || this.containerEpochs.get(container) !== epoch) return;
      container.empty();
      container.addClass('pb-embed-host');
      const errCard = container.createDiv({ cls: 'pb-embed-card pb-embed-error' });
      errCard.createSpan({ text: `无法渲染 InkFlow 预览：${file.basename}` });
    }
  }

  private renderCard(container: HTMLElement, file: TFile, entry: EmbedCacheEntry, app: App): void {
    container.empty();
    container.addClass('pb-embed-host');

    const card = container.createDiv({ cls: 'pb-embed-card' });
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `打开 ${entry.label}`);

    const header = card.createDiv({ cls: 'pb-embed-header' });
    const badge = header.createSpan({ cls: 'pb-embed-badge' });
    icon(badge, entry.isPdf ? 'pdf' : (entry.isInfinite ? 'infinite' : 'notebook'), 14);
    badge.createSpan({ cls: 'pb-embed-title', text: entry.label });

    const openBtn = header.createEl('button', {
      cls: 'pb-embed-open clickable-icon',
      attr: { type: 'button', 'aria-label': `打开 ${entry.label}` },
    });
    icon(openBtn, 'move', 14);

    const preview = card.createDiv({ cls: 'pb-embed-preview' });
    preview.createEl('img', {
      cls: 'pb-embed-img',
      attr: {
        src: entry.dataUrl,
        alt: entry.label,
        width: String(entry.width),
        height: String(entry.height),
      },
    });

    const openAndJump = async (newLeaf = false) => {
      const leaf = app.workspace.getLeaf(newLeaf);
      if (entry.isPdf && typeof this.plugin?.openPdfInInkFlow === 'function') {
        await this.plugin.openPdfInInkFlow(file, leaf, {
          pageId: entry.targetId,
          pageNum: entry.targetPageIndex !== undefined ? entry.targetPageIndex + 1 : undefined,
        });
        return;
      }
      await leaf.openFile(file);
      const view = leaf.view as unknown as {
        goToId?: (id: string) => void;
        goToBookmarkId?: (id: string) => void;
      } | null;
      if (view && entry.targetId) {
        if (entry.isInfinite && typeof view.goToBookmarkId === 'function') {
          view.goToBookmarkId(entry.targetId);
        } else if (typeof view.goToId === 'function') {
          view.goToId(entry.targetId);
        }
      }
    };

    const handleClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      void openAndJump(e.ctrlKey || e.metaKey || e.button === 1);
    };

    card.addEventListener('click', handleClick);
    openBtn.addEventListener('click', handleClick);
    card.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        void openAndJump(e.ctrlKey || e.metaKey);
      }
    });
  }

  private async renderCacheEntry(
    app: App,
    file: TFile,
    normSubpath: string,
    mtime: number,
    showResolved = false,
  ): Promise<EmbedCacheEntry> {
    if (!this.pdfs) {
      const assetFn = this.plugin?.asset ? (p: string) => this.plugin!.asset(p) : (p: string) => p;
      this.pdfs = new PDFs(assetFn, path => this.readVaultBinary(app, path));
    }

    const isPdf = isPdfExtension(file.extension);
    const normPath = normalizePath(file.path);
    const resourceScope = `${normPath}:${mtime}`;
    let book: Notebook;
    if (isPdf) {
      const saved = await readPdfSidecar(app, file.path, this.plugin?.settings?.pdfAnnotationFolder);
      if (saved) {
        book = parseBook(saved);
        const pdfResources = Object.values(book.resources).filter(r => r.type === 'pdf' && r.vaultPath);
        if (pdfResources.length === 1) pdfResources[0].vaultPath = normPath;
        scopeBookResources(book, resourceScope);
      } else {
        const numMatch = /^p?(\d+)$/i.exec(normSubpath);
        const pageNum = Math.max(1, numMatch ? Number.parseInt(numMatch[1], 10) : 1);
        const resKey = `pdf-src:${resourceScope}`;
        const shellBook: Notebook = {
          format: 'inkflow',
          version: 1,
          title: file.basename,
          tags: [],
          created: new Date().toISOString(),
          modified: new Date().toISOString(),
          cover: '#2b579a',
          mode: 'paged',
          pages: [],
          resources: {
            [resKey]: {
              type: 'pdf',
              name: file.name,
              mime: 'application/pdf',
              data: '',
              size: file.stat?.size ?? 0,
              vaultPath: normPath,
            },
          },
        };
        const dim = await this.pdfs.withDocument(resKey, shellBook, async pdf => {
          const clamped = Math.min(pageNum, Math.max(1, pdf.numPages));
          const pdfPage = await pdf.getPage(clamped);
          try {
            const vp = pdfPage.getViewport({ scale: 1 });
            return { clamped, width: Math.round(vp.width), height: Math.round(vp.height) };
          } finally {
            pdfPage.cleanup();
          }
        });
        shellBook.pages = [{
          id: `pdf-p${dim.clamped}`,
          title: `第 ${dim.clamped} 页`,
          tags: [],
          paper: 'blank',
          color: '#ffffff',
          width: dim.width,
          height: dim.height,
          spacing: 28,
          items: [],
          bookmark: false,
          ocr: '',
          pdfText: '',
          background: { resource: resKey, page: dim.clamped - 1 },
        }];
        book = shellBook;
      }
    } else {
      const raw = await app.vault.read(file);
      book = parseBook(raw);
      scopeBookResources(book, resourceScope);
    }

    const target = resolveEmbedTarget(book, normSubpath);

    const rw = target.mode === 'paged' ? target.page.width : Math.max(10, target.region.w);
    const rh = target.mode === 'paged' ? target.page.height : Math.max(10, target.region.h);
    const scale = Math.max(0.2, Math.min(1.5, MAX_PREVIEW_DIM / Math.max(rw, rh)));

    const canvas =
      target.mode === 'infinite'
        ? await renderInfiniteExportCanvas(target.page, book, this.renderer, target.region, scale, 'all', showResolved)
        : await this.pdfs.canvas(target.page, book, this.renderer, scale, 'all', undefined, showResolved);

    const { dataUrl, width, height } = await canvasToPngDataUrl(canvas);
    const isInfinite = target.mode === 'infinite';
    const targetPageIndex = target.mode === 'paged' ? target.pageIndex : undefined;
    const subLabel = isInfinite
      ? (target.bookmark ? (target.bookmark.title.trim() || '视角书签') : '无界笔记')
      : (target.page.title.trim() || `第 ${target.pageIndex + 1} 页`);
    const label = `${book.title} · ${subLabel}`;
    const targetId = isInfinite ? target.bookmark?.id : target.page.id;

    return { mtime, dataUrl, width, height, label, targetId, targetPageIndex, isInfinite, isPdf };
  }

  private getCache(key: string): EmbedCacheEntry | undefined {
    const rec = this.cache.get(key);
    if (!rec) return undefined;
    this.cache.delete(key);
    this.cache.set(key, rec);
    return rec.entry;
  }

  private setCache(key: string, filePath: string, versionKey: string, entry: EmbedCacheEntry): void {
    for (const [k, rec] of this.cache) {
      if (rec.path === filePath && rec.versionKey !== versionKey) {
        this.cache.delete(k);
        this.cacheBytes -= rec.bytes;
      }
    }
    const existing = this.cache.get(key);
    if (existing) {
      this.cache.delete(key);
      this.cacheBytes -= existing.bytes;
    }
    const bytes = Math.max(1024, entry.dataUrl.length * 2);
    if (bytes > MAX_CACHE_BYTES) return;
    this.cache.set(key, { entry, bytes, path: filePath, versionKey });
    this.cacheBytes += bytes;

    while (this.cache.size > MAX_CACHE_ENTRIES || this.cacheBytes > MAX_CACHE_BYTES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.cache.get(oldestKey);
      this.cache.delete(oldestKey);
      if (oldest) this.cacheBytes -= oldest.bytes;
    }
  }

  async unload(): Promise<void> {
    this.disposed = true;
    this.registered = false;
    this.inFlight.clear();
    this.cache.clear();
    this.sidecarEpochs.clear();
    this.cacheBytes = 0;
    for (const child of [...this.activeChildren]) {
      child.unload();
    }
    this.activeChildren.clear();
    this.mountedByPath.clear();
    this.unregisterEmbed?.();
    this.unregisterEmbed = undefined;
    this.renderer.clear();
    await this.pdfs?.clear();
  }
}
