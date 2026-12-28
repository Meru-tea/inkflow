import { Item, Layer, Page } from './model';

export const DEFAULT_LAYER_ID = 'layer-main';

export function getPageLayers(page: Page): Layer[] {
  if (page.layers?.length) return page.layers;
  return [{ id: DEFAULT_LAYER_ID, name: '主笔记层', visible: true, locked: false, opacity: 1 }];
}

export function ensurePageLayers(page: Page): Layer[] {
  if (!page.layers?.length) {
    const main: Layer = { id: DEFAULT_LAYER_ID, name: '主笔记层', visible: true, locked: false, opacity: 1 };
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

export function itemLayerOpacity(item: Item, page: Page): number {
  const layer = itemLayer(item, page);
  const lo = layer?.opacity;
  if (typeof lo === 'number' && Number.isFinite(lo)) {
    return Math.max(0.05, Math.min(1, lo));
  }
  return 1;
}

export function effectiveItemOpacity(item: Item, page: Page): number {
  return Math.max(0, Math.min(1, item.opacity * itemLayerOpacity(item, page)));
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

export function renameLayer(page: Page, layerId: string, name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  const list = ensurePageLayers(page);
  const target = list.find(l => l.id === layerId);
  if (!target || target.name === clean) return false;
  target.name = clean;
  return true;
}

export function setLayerOpacity(page: Page, layerId: string, opacity: number): boolean {
  const list = ensurePageLayers(page);
  const target = list.find(l => l.id === layerId);
  if (!target || !Number.isFinite(opacity)) return false;
  const clamped = Math.round(Math.max(0.1, Math.min(1, opacity)) * 100) / 100;
  if ((target.opacity ?? 1) === clamped) return false;
  target.opacity = clamped;
  return true;
}

export function moveLayer(page: Page, layerId: string, delta: -1 | 1): boolean {
  const list = ensurePageLayers(page);
  const idx = list.findIndex(l => l.id === layerId);
  const next = idx + delta;
  if (idx < 0 || next < 0 || next >= list.length) return false;
  [list[idx], list[next]] = [list[next], list[idx]];
  return true;
}

export function mergeLayerDown(page: Page, layerId: string): boolean {
  if (page.locked) return false;
  const list = ensurePageLayers(page);
  const idx = list.findIndex(l => l.id === layerId);
  if (idx <= 0) return false;
  const lower = list[idx - 1];
  const upper = list[idx];
  if (upper.locked || lower.locked) return false;
  const defaultId = list[0].id;
  const upperOpacity = typeof upper.opacity === 'number' && Number.isFinite(upper.opacity) ? Math.max(0.05, Math.min(1, upper.opacity)) : 1;
  const lowerOpacity = typeof lower.opacity === 'number' && Number.isFinite(lower.opacity) ? Math.max(0.05, Math.min(1, lower.opacity)) : 1;
  const upperItems: Item[] = [];
  const restItems: Item[] = [];
  for (const o of page.items) {
    const lid = o.layerId && list.some(l => l.id === o.layerId) ? o.layerId : defaultId;
    if (lid === upper.id) {
      o.layerId = lower.id;
      if (Math.abs(upperOpacity - lowerOpacity) > 1e-6) {
        o.opacity = Math.max(0, Math.min(1, (o.opacity * upperOpacity) / lowerOpacity));
      }
      upperItems.push(o);
    } else {
      restItems.push(o);
    }
  }
  if (upperItems.length) {
    let insertAt = -1;
    for (let i = restItems.length - 1; i >= 0; i--) {
      const lid = restItems[i].layerId && list.some(l => l.id === restItems[i].layerId) ? restItems[i].layerId : defaultId;
      if (lid === lower.id) {
        insertAt = i + 1;
        break;
      }
    }
    if (insertAt >= 0) restItems.splice(insertAt, 0, ...upperItems);
    else restItems.push(...upperItems);
    page.items = restItems;
  }
  list.splice(idx, 1);
  if (page.activeLayerId === upper.id) page.activeLayerId = lower.id;
  return true;
}

export function clearLayer(page: Page, layerId: string): number {
  const list = getPageLayers(page);
  const target = list.find(l => l.id === layerId);
  if (!target || target.locked || page.locked) return 0;
  const defaultId = list[0].id;
  const before = page.items.length;
  page.items = page.items.filter(o => {
    const lid = o.layerId && list.some(l => l.id === o.layerId) ? o.layerId : defaultId;
    if (lid !== layerId) return true;
    return Boolean(o.locked);
  });
  return before - page.items.length;
}

export function moveItemsToLayer(page: Page, itemIds: ReadonlySet<string>, targetLayerId: string): number {
  if (!itemIds.size || page.locked) return 0;
  const list = ensurePageLayers(page);
  const target = list.find(l => l.id === targetLayerId);
  if (!target || target.locked) return 0;
  let moved = 0;
  for (const o of page.items) {
    if (!itemIds.has(o.id) || isItemLockedOnPage(o, page)) continue;
    if (o.layerId !== target.id) {
      o.layerId = target.id;
      moved++;
    }
  }
  return moved;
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
