import { Item, Point, stroke } from './model';

export type PdfMarkupSubtype = 'Highlight' | 'Underline' | 'StrikeOut';

export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Merge adjacent client rects on the same line (mapped to page coordinates)
 * so PDF text selections produce clean per-line quads instead of per-glyph fragments.
 */
export function mergeLineRects(raw: readonly PageRect[]): PageRect[] {
  const valid = raw.filter(r => Number.isFinite(r.x) && Number.isFinite(r.y) && r.w > 0.5 && r.h > 0.5);
  if (!valid.length) return [];
  const sorted = [...valid].sort((a, b) => a.y - b.y || a.x - b.x);
  const merged: PageRect[] = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const sameLine = Math.abs((prev.y + prev.h / 2) - (r.y + r.h / 2)) <= Math.max(prev.h, r.h) * 0.55;
      const closeX = r.x <= prev.x + prev.w + Math.max(prev.h, r.h) * 0.9;
      if (sameLine && closeX) {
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
    merged.push({ ...r });
  }
  return merged;
}

/**
 * Build standard InkFlow/PDF markup Items (`Highlight`, `Underline`, `StrikeOut`)
 * from page-space selection rectangles.
 */
export function buildPdfMarkupItems(
  rects: readonly PageRect[],
  subtype: PdfMarkupSubtype,
  color: string,
  contents = '',
): Item[] {
  const lines = mergeLineRects(rects);
  const items: Item[] = [];
  for (const r of lines) {
    const tl: Point = [r.x, r.y, 0.5];
    const tr: Point = [r.x + r.w, r.y, 0.5];
    const bl: Point = [r.x, r.y + r.h, 0.5];
    const br: Point = [r.x + r.w, r.y + r.h, 0.5];
    const quad: Point[] = [tl, tr, bl, br];
    if (subtype === 'Highlight') {
      const midL: Point = [r.x, r.y + r.h / 2, 0.5];
      const midR: Point = [r.x + r.w, r.y + r.h / 2, 0.5];
      const o = stroke([midL, midR], color, Math.max(2, r.h), 'highlighter');
      o.x = r.x;
      o.y = r.y;
      o.w = Math.max(1, r.w);
      o.h = Math.max(1, r.h);
      o.bw = o.w;
      o.bh = o.h;
      o.points = [[0, o.h / 2, 0.5], [o.w, o.h / 2, 0.5]];
      o.frozenInk = [[[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]]];
      o.opacity = 0.35;
      o.pdfMarkup = {
        subtype: 'Highlight',
        contents,
        quadPoints: quad.map(p => [p[0] - o.x, p[1] - o.y, p[2]]),
      };
      items.push(o);
    } else {
      const yFrac = subtype === 'StrikeOut' ? 0.5 : 0.92;
      const yPos = r.y + r.h * yFrac;
      const width = Math.max(1, r.h * 0.09);
      const linePts: Point[] = [[r.x, yPos, 0.5], [r.x + r.w, yPos, 0.5]];
      const o = stroke(linePts, color, width, 'ballpoint');
      const ox = r.x - width;
      const oy = r.y - width;
      const ow = Math.max(1, r.w + width * 2);
      const oh = Math.max(1, r.h + width * 2);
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
        quadPoints: quad.map(p => [p[0] - ox, p[1] - oy, p[2]]),
      };
      items.push(o);
    }
  }
  return items;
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
