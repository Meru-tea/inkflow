import { Item, Layer, Page } from './model';

export const DEFAULT_LAYER_ID = 'layer-main';

export function getPageLayers(page: Page): Layer[] {
  if (page.layers?.length) return page.layers;
  return [{ id: DEFAULT_LAYER_ID, name: '主笔记层', visible: true, locked: false }];
}

export function ensurePageLayers(page: Page): Layer[] {
  if (!page.layers?.length) {
    const main: Layer = { id: DEFAULT_LAYER_ID, name: '主笔记层', visible: true, locked: false };
    page.layers = [main];
    page.activeLayerId = main.id;
    for (const o of page.items) {
      if (!o.layerId) o.layerId = main.id;
    }
  } else if (!page.activeLayerId || !page.layers.some(l => l.id === page.activeLayerId)) {
    page.activeLayerId = page.layers[0].id;
  }
  return page.layers;
}

export function activeLayerIdFor(page: Page): string | undefined {
  if (!page.layers?.length) return undefined;
  return page.layers.some(l => l.id === page.activeLayerId) ? page.activeLayerId : page.layers[0].id;
}

export function itemLayer(item: Item, page: Page): Layer | undefined {
  if (!page.layers?.length) return undefined;
  if (item.layerId) {
    const found = page.layers.find(l => l.id === item.layerId);
    if (found) return found;
  }
  return page.layers[0];
}

export function isItemVisibleOnPage(item: Item, page: Page, showResolved = false): boolean {
  if (item.resolved && !showResolved) return false;
  const layer = itemLayer(item, page);
  return !layer || layer.visible !== false;
}

export function isItemLockedOnPage(item: Item, page: Page): boolean {
  if (item.locked || page.locked) return true;
  const layer = itemLayer(item, page);
  return Boolean(layer?.locked);
}

export function isActiveLayerWritable(page: Page): { ok: boolean; reason?: string } {
  if (page.locked) return { ok: false, reason: '页面已锁定，请在更多中解锁' };
  if (!page.layers?.length) return { ok: true };
  const active = page.layers.find(l => l.id === page.activeLayerId) ?? page.layers[0];
  if (!active.visible) return { ok: false, reason: `当前图层「${active.name}」已隐藏，请先显示或切换图层` };
  if (active.locked) return { ok: false, reason: `当前图层「${active.name}」已锁定，请先解锁或切换图层` };
  return { ok: true };
}

/** Sort items bottom-to-top by layer index while preserving intra-layer z-order. */
export function sortItemsByLayer(items: readonly Item[], page: Page): Item[] {
  if (!page.layers?.length || page.layers.length <= 1) return [...items];
  const order = new Map<string, number>();
  page.layers.forEach((l, idx) => order.set(l.id, idx));
  return items
    .map((item, idx) => ({ item, idx, layerRank: item.layerId ? (order.get(item.layerId) ?? 0) : 0 }))
    .sort((a, b) => a.layerRank - b.layerRank || a.idx - b.idx)
    .map(entry => entry.item);
}
