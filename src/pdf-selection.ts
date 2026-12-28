import { Item, Point, stroke } from './model';

export type PdfMarkupSubtype = 'Highlight' | 'Underline' | 'StrikeOut';

export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Merge adjacent client rects on the same line (horizontal) or column (vertical)
 * so PDF text selections produce clean per-line quads instead of per-glyph fragments.
 */
export function mergeLineRects(raw: readonly PageRect[]): PageRect[] {
  const valid = raw.filter(r => Number.isFinite(r.x) && Number.isFinite(r.y) && r.w > 0.5 && r.h > 0.5);
  if (!valid.length) return [];
  const verticalCount = valid.filter(r => r.h > r.w * 1.45).length;
  const isVertical = valid.length >= 2 && verticalCount > valid.length * 0.6;
  const byBandAxis = [...valid].sort((a, b) =>
    isVertical
      ? ((b.x + b.w / 2) - (a.x + a.w / 2)) || (a.y - b.y)
      : ((a.y + a.h / 2) - (b.y + b.h / 2)) || (a.x - b.x),
  );
  const bands: { center: number; thick: number; rects: PageRect[] }[] = [];
  for (const r of byBandAxis) {
    const center = isVertical ? r.x + r.w / 2 : r.y + r.h / 2;
    const thick = isVertical ? r.w : r.h;
    const band = bands[bands.length - 1];
    if (band && Math.abs(band.center - center) <= Math.max(band.thick, thick) * 0.55) {
      band.rects.push(r);
      band.thick = Math.max(band.thick, thick);
      band.center = (band.center * (band.rects.length - 1) + center) / band.rects.length;
    } else {
      bands.push({ center, thick, rects: [r] });
    }
  }
  const merged: PageRect[] = [];
  for (const band of bands) {
    band.rects.sort((a, b) => (isVertical ? a.y - b.y : a.x - b.x));
    const bandMerged: PageRect[] = [];
    for (const r of band.rects) {
      const prev = bandMerged[bandMerged.length - 1];
      if (prev) {
        const gap = Math.max(isVertical ? prev.w : prev.h, isVertical ? r.w : r.h) * 0.9;
        const adjacent = isVertical
          ? r.y <= prev.y + prev.h + gap && r.y + r.h >= prev.y - gap
          : r.x <= prev.x + prev.w + gap && r.x + r.w >= prev.x - gap;
        if (adjacent) {
          const minX = Math.min(prev.x, r.x);
          const minY = Math.min(prev.y, r.y);
          const maxX = Math.max(prev.x + prev.w, r.x + r.w);
          const maxY = Math.max(prev.y + prev.h, r.y + r.h);
          prev.x = minX;
          prev.y = minY;
          prev.w = maxX - minX;
          prev.h = maxY - minY;
          continue;
        }
      }
      bandMerged.push({ ...r });
    }
    merged.push(...bandMerged);
  }
  return merged;
}

/**
 * Build a single unified InkFlow/PDF markup Item (`Highlight`, `Underline`, `StrikeOut`)
 * covering all selected lines via multi-quad `quadPoints`, avoiding duplicate per-line comments.
 */
export function buildPdfMarkupItems(
  rects: readonly PageRect[],
  subtype: PdfMarkupSubtype,
  color: string,
  contents = '',
): Item[] {
  const lines = mergeLineRects(rects);
  if (!lines.length) return [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let maxLineH = 0;
  for (const r of lines) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
    maxLineH = Math.max(maxLineH, r.h);
  }

  if (subtype === 'Highlight') {
    const ox = minX;
    const oy = minY;
    const ow = Math.max(1, maxX - minX);
    const oh = Math.max(1, maxY - minY);
    const o = stroke([[ox, oy + oh / 2, 0.5], [ox + ow, oy + oh / 2, 0.5]], color, Math.max(2, maxLineH), 'highlighter');
    o.x = ox;
    o.y = oy;
    o.w = ow;
    o.h = oh;
    o.bw = ow;
    o.bh = oh;
    o.points = [[0, oh / 2, 0.5], [ow, oh / 2, 0.5]];
    o.frozenInk = lines.map(r => [
      [r.x - ox, r.y - oy],
      [r.x + r.w - ox, r.y - oy],
      [r.x + r.w - ox, r.y + r.h - oy],
      [r.x - ox, r.y + r.h - oy],
    ]);
    o.opacity = 0.35;
    o.pdfMarkup = {
      subtype: 'Highlight',
      contents,
      quadPoints: lines.flatMap(r => [
        [r.x - ox, r.y - oy, 0.5] as Point,
        [r.x + r.w - ox, r.y - oy, 0.5] as Point,
        [r.x - ox, r.y + r.h - oy, 0.5] as Point,
        [r.x + r.w - ox, r.y + r.h - oy, 0.5] as Point,
      ]),
    };
    return [o];
  }

  const yFrac = subtype === 'StrikeOut' ? 0.5 : 0.92;
  const width = Math.max(1, maxLineH * 0.09);
  const ox = minX - width;
  const oy = minY - width;
  const ow = Math.max(1, maxX - minX + width * 2);
  const oh = Math.max(1, maxY - minY + width * 2);
  const first = lines[0];
  const linePts: Point[] = [[first.x, first.y + first.h * yFrac, 0.5], [first.x + first.w, first.y + first.h * yFrac, 0.5]];
  const o = stroke(linePts, color, width, 'ballpoint');
  o.x = ox;
  o.y = oy;
  o.w = ow;
  o.h = oh;
  o.bw = ow;
  o.bh = oh;
  o.points = linePts.map(p => [p[0] - ox, p[1] - oy, p[2]]);
  o.opacity = 1;
  o.pdfMarkup = {
    subtype,
    contents,
    quadPoints: lines.flatMap(r => [
      [r.x - ox, r.y - oy, 0.5] as Point,
      [r.x + r.w - ox, r.y - oy, 0.5] as Point,
      [r.x - ox, r.y + r.h - oy, 0.5] as Point,
      [r.x + r.w - ox, r.y + r.h - oy, 0.5] as Point,
    ]),
  };
  return [o];
}

export function formatMarkdownQuote(text: string, label: string, url?: string): string {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const quoted = clean.split('\n').map(line => `> ${line}`).join('\n');
  return url ? `${quoted}\n> — [${label}](${url})` : `${quoted}\n> — ${label}`;
}

export interface PdfSelectionAction {
  rects: PageRect[];
  text: string;
  anchorRect: { left: number; top: number; right: number; bottom: number };
}

export interface PdfSelectionBarCallbacks {
  onMarkup: (subtype: PdfMarkupSubtype, color: string, sel: PdfSelectionAction) => void;
  onSticky: (sel: PdfSelectionAction) => void;
  onCopyQuote: (sel: PdfSelectionAction) => void;
}

const HIGHLIGHT_SWATCHES = ['#facc15', '#86efac', '#93c5fd', '#fda4af'];

export class PdfSelectionBar {
  private el?: HTMLElement;
  private current?: PdfSelectionAction;

  show(container: HTMLElement, sel: PdfSelectionAction, cb: PdfSelectionBarCallbacks): void {
    this.hide();
    this.current = sel;
    const bar = document.createElement('div');
    bar.className = 'pb-pdf-sel-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'PDF 划词批注');

    const prevent = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    bar.addEventListener('pointerdown', prevent);
    bar.addEventListener('mousedown', prevent);

    for (const color of HIGHLIGHT_SWATCHES) {
      const btn = bar.createEl('button', {
        cls: 'pb-pdf-sel-swatch',
        attr: { title: `高亮 ${color}`, 'aria-label': `高亮 ${color}` },
      });
      btn.style.background = color;
      btn.onclick = () => {
        const active = this.current;
        this.hide();
        if (active) cb.onMarkup('Highlight', color, active);
      };
    }

    const addBtn = (text: string, title: string, fn: (active: PdfSelectionAction) => void) => {
      const btn = bar.createEl('button', {
        cls: 'pb-pdf-sel-btn',
        text,
        attr: { title, 'aria-label': title },
      });
      btn.onclick = () => {
        const active = this.current;
        this.hide();
        if (active) fn(active);
      };
    };

    addBtn('U', '下划线批注', active => cb.onMarkup('Underline', '#ef4444', active));
    addBtn('S', '删除线批注', active => cb.onMarkup('StrikeOut', '#ef4444', active));
    addBtn('便签', '添加引用便签', active => cb.onSticky(active));
    addBtn('引用', '复制带页码回链的 Markdown 引用', active => cb.onCopyQuote(active));

    document.body.appendChild(bar);
    this.el = bar;

    const bw = bar.offsetWidth || 260;
    const bh = bar.offsetHeight || 36;
    const midX = (sel.anchorRect.left + sel.anchorRect.right) / 2;
    const left = Math.max(8, Math.min(window.innerWidth - bw - 8, midX - bw / 2));
    const above = sel.anchorRect.top - bh - 10;
    const top = above >= 8 ? above : Math.min(window.innerHeight - bh - 8, sel.anchorRect.bottom + 10);
    bar.style.left = `${left}px`;
    bar.style.top = `${top}px`;
    void container;
  }

  hide(): void {
    this.el?.remove();
    this.el = undefined;
    this.current = undefined;
  }

  isOpen(): boolean {
    return Boolean(this.el?.isConnected);
  }
}
