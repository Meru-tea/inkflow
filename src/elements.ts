import { Setting } from 'obsidian';
import { popover } from './dialogs';
import { icon } from './icons';
import { Item, Notebook, Resource, clone, item, uid } from './model';
import { panelHeader, section } from './panels';
import { Renderer } from './render';
import { pasteItems, selectionClipboard } from './selection-clipboard';
import { itemAABB } from './infinite';
import { clearDanglingBindings } from './shape-connectors';

export interface ElementAsset {
  id: string;
  name: string;
  category: string;
  created: string;
  width: number;
  height: number;
  items: Item[];
  resources: Record<string, Resource>;
}

const DEFAULT_CATEGORIES = ['常用', '图表', '标注', '贴纸'];

function builtInElements(): ElementAsset[] {
  const now = new Date().toISOString();
  const axisX: Item = {
    ...item('shape', 0, 80, 180, 2, '#334155'),
    shape: 'arrow',
    width: 2,
    points: [[0, 1, 0.5], [180, 1, 0.5]],
  };
  const axisY: Item = {
    ...item('shape', 90, 0, 2, 160, '#334155'),
    shape: 'arrow',
    width: 2,
    points: [[1, 160, 0.5], [1, 0, 0.5]],
  };
  const callout: Item = {
    ...item('shape', 0, 0, 180, 88, '#d93025'),
    shape: 'rounded',
    width: 2.5,
    fill: true,
    text: '重点',
    fontSize: 18,
    bold: true,
  };
  const checkBox: Item = {
    ...item('shape', 0, 0, 32, 32, '#16a34a'),
    shape: 'rounded',
    width: 2.5,
    fill: true,
    text: '✓',
    fontSize: 20,
    bold: true,
  };
  const flowNode: Item = {
    ...item('shape', 0, 0, 160, 72, '#1a73e8'),
    shape: 'rounded',
    width: 2,
    fill: true,
    text: '步骤节点',
    fontSize: 16,
  };
  return [
    { id: 'builtin-axes', name: '平面坐标系', category: '图表', created: now, width: 180, height: 160, items: [axisX, axisY], resources: {} },
    { id: 'builtin-callout', name: '重点框', category: '标注', created: now, width: 180, height: 88, items: [callout], resources: {} },
    { id: 'builtin-check', name: '勾选框', category: '标注', created: now, width: 32, height: 32, items: [checkBox], resources: {} },
    { id: 'builtin-flow', name: '流程节点', category: '图表', created: now, width: 160, height: 72, items: [flowNode], resources: {} },
  ];
}

export function normalizeAssetBounds(rawItems: readonly Item[]): { items: Item[]; width: number; height: number } {
  const cloned = clone([...rawItems]);
  if (!cloned.length) return { items: [], width: 1, height: 1 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const o of cloned) {
    const b = itemAABB(o, 0);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  for (const o of cloned) {
    o.x -= minX;
    o.y -= minY;
    o.locked = false;
    delete o.pdfAnnotationId;
    delete o.layerId;
    delete o.recordedAt;
  }
  clearDanglingBindings(cloned);
  return {
    items: cloned,
    width: Math.max(10, maxX - minX),
    height: Math.max(10, maxY - minY),
  };
}

export class ElementLibrary {
  private assets: ElementAsset[] = [];
  private loaded = false;

  getAll(): ElementAsset[] {
    return this.assets;
  }

  async load(read: () => Promise<string | null>): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await read();
      if (!raw) {
        this.assets = builtInElements();
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.assets = parsed.filter((a: any) =>
          a && typeof a === 'object' && typeof a.id === 'string' && typeof a.name === 'string'
          && Array.isArray(a.items) && a.items.length > 0 && Number.isFinite(a.width) && Number.isFinite(a.height),
        );
      }
      if (!this.assets.length) this.assets = builtInElements();
    } catch {
      this.assets = builtInElements();
    }
  }

  async save(write: (data: string) => Promise<void>): Promise<void> {
    await write(JSON.stringify(this.assets));
  }

  addFromSelection(name: string, category: string, items: Item[], book: Notebook): ElementAsset {
    const clip = selectionClipboard(items, book);
    const { items: normalized, width, height } = normalizeAssetBounds(clip.items);
    const asset: ElementAsset = {
      id: uid(),
      name: name.trim() || '未命名素材',
      category: category.trim() || '常用',
      created: new Date().toISOString(),
      width,
      height,
      items: normalized,
      resources: clip.resources,
    };
    this.assets = [asset, ...this.assets];
    return asset;
  }

  addFromImage(name: string, category: string, resource: Resource, width: number, height: number): ElementAsset {
    const key = uid();
    const w = Math.min(320, Math.max(40, width));
    const h = Math.max(40, (w * height) / Math.max(1, width));
    const imgItem: Item = { ...item('image', 0, 0, w, h, '#000000'), resource: key };
    const asset: ElementAsset = {
      id: uid(),
      name: name.trim() || resource.name.replace(/\.[^.]+$/, '') || '图片贴纸',
      category: category.trim() || '贴纸',
      created: new Date().toISOString(),
      width: w,
      height: h,
      items: [imgItem],
      resources: { [key]: resource },
    };
    this.assets = [asset, ...this.assets];
    return asset;
  }

  remove(id: string): void {
    this.assets = this.assets.filter(a => a.id !== id);
  }

  instantiate(asset: ElementAsset, targetBook: Notebook, centerX: number, centerY: number): Item[] {
    const pasted = pasteItems({ items: asset.items, resources: asset.resources }, targetBook, 0);
    const dx = centerX - asset.width / 2;
    const dy = centerY - asset.height / 2;
    for (const o of pasted) {
      o.x += dx;
      o.y += dy;
    }
    return pasted;
  }
}

export interface ElementsPopoverOptions {
  library: ElementLibrary;
  renderer: Renderer;
  onInsert: (asset: ElementAsset) => void;
  onImportSticker: () => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function openElementsPopover(anchor: HTMLElement, opts: ElementsPopoverOptions): void {
  popover(anchor, (panel, close) => {
    panel.addClass('pb-elements-popover');
    let activeCategory = '全部';

    const draw = () => {
      panel.empty();
      panelHeader(panel, '贴纸与元素库', close);
      const all = opts.library.getAll();
      const categories = ['全部', ...new Set([...DEFAULT_CATEGORIES, ...all.map(a => a.category)])];

      const tabs = panel.createDiv('pb-elements-tabs');
      for (const cat of categories) {
        const b = tabs.createEl('button', { cls: 'pb-elements-tab', text: cat });
        b.toggleClass('is-active', activeCategory === cat);
        b.onclick = () => { activeCategory = cat; draw(); };
      }

      const filtered = activeCategory === '全部' ? all : all.filter(a => a.category === activeCategory);
      const grid = panel.createDiv('pb-elements-grid');
      if (!filtered.length) {
        grid.createDiv({ cls: 'pb-elements-empty', text: '暂无素材。框选画布对象后点「存为素材」，或导入 PNG 贴纸。' });
      } else {
        for (const asset of filtered) {
          const card = grid.createDiv('pb-element-card');
          const btn = card.createEl('button', { cls: 'pb-element-btn', attr: { title: `插入「${asset.name}」` } });
          const canvas = btn.createEl('canvas', { cls: 'pb-element-thumb' });
          const cw = 84, ch = 64, dpr = Math.min(2, window.devicePixelRatio || 1);
          canvas.width = cw * dpr;
          canvas.height = ch * dpr;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const pad = 6;
            const scale = Math.min((cw - pad * 2) / Math.max(1, asset.width), (ch - pad * 2) / Math.max(1, asset.height));
            const ox = (cw - asset.width * scale) / 2;
            const oy = (ch - asset.height * scale) / 2;
            const fakeBook: Notebook = {
              format: 'inkflow', version: 1, title: '', cover: '#ffffff', tags: [], created: '', modified: '',
              pages: [], resources: asset.resources,
            };
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.translate(ox, oy);
            ctx.scale(scale, scale);
            void (async () => {
              for (const o of asset.items) {
                const img = o.resource ? await opts.renderer.image(o.resource, fakeBook).catch(() => undefined) : undefined;
                if (!canvas.isConnected) return;
                opts.renderer.draw(ctx, o, img);
              }
            })();
          }
          btn.createSpan({ cls: 'pb-element-name', text: asset.name });
          btn.onclick = () => {
            close();
            opts.onInsert(asset);
          };

          const del = card.createEl('button', { cls: 'pb-element-del', attr: { title: '删除素材', 'aria-label': '删除素材' } });
          icon(del, 'delete', 12);
          del.onclick = async e => {
            e.stopPropagation();
            await opts.onDelete(asset.id);
            draw();
          };
        }
      }

      const footer = section(panel);
      new Setting(footer)
        .addButton(b => b.setButtonText('导入 PNG / 图片贴纸').onClick(async () => {
          await opts.onImportSticker();
          draw();
        }))
        .addButton(b => b.setButtonText('关闭').onClick(close));
    };

    draw();
  });
}
