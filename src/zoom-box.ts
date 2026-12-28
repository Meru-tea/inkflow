import { Page, Point } from './model';

export interface ZoomBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function clampZoomBox(rect: ZoomBoxRect, page: Pick<Page, 'width' | 'height'>): ZoomBoxRect {
  const w = Math.max(40, Math.min(page.width, rect.w));
  const h = Math.max(30, Math.min(page.height, rect.h));
  const x = Math.max(0, Math.min(Math.max(0, page.width - w), rect.x));
  const y = Math.max(0, Math.min(Math.max(0, page.height - h), rect.y));
  return { x, y, w, h };
}

export function defaultZoomBox(page: Pick<Page, 'width' | 'height'>, scale = 2.5): ZoomBoxRect {
  const w = Math.min(page.width * 0.55, Math.max(160, page.width / Math.max(1.5, scale)));
  const h = Math.min(page.height * 0.25, Math.max(90, w * 0.42));
  return clampZoomBox({ x: Math.min(48, Math.max(0, (page.width - w) / 2)), y: Math.min(120, Math.max(0, (page.height - h) / 3)), w, h }, page);
}

/** Advance target box rightward; if reaching the right margin, wrap to the next line. */
export function advanceZoomBox(rect: ZoomBoxRect, page: Pick<Page, 'width' | 'height'>, marginX = 36): ZoomBoxRect {
  const stepX = rect.w * 0.58;
  if (rect.x + rect.w + stepX * 0.35 <= page.width) {
    return clampZoomBox({ ...rect, x: rect.x + stepX }, page);
  }
  return newlineZoomBox(rect, page, marginX);
}

export function newlineZoomBox(rect: ZoomBoxRect, page: Pick<Page, 'width' | 'height'>, marginX = 36): ZoomBoxRect {
  const startX = Math.min(marginX, Math.max(0, page.width - rect.w));
  const nextY = rect.y + rect.h * 0.72;
  return clampZoomBox({ ...rect, x: startX, y: nextY }, page);
}

export function zoomBoxLocalToPage(
  localX: number,
  localY: number,
  canvasCssW: number,
  canvasCssH: number,
  rect: ZoomBoxRect,
): [number, number] {
  const u = localX / Math.max(1, canvasCssW);
  const v = localY / Math.max(1, canvasCssH);
  return [rect.x + u * rect.w, rect.y + v * rect.h];
}

export interface ZoomBoxHost {
  getPage: () => Page;
  getSurfaceCanvas: () => { bg: HTMLCanvasElement; ink: HTMLCanvasElement; page: Page } | undefined;
  getTool: () => string;
  getPressure: (e: PointerEvent) => number;
  getAutoAdvanceColor: () => string;
  getEraserRadius?: (zoomBoxScale: number) => number;
  onStrokeStart: (pt: Point, pointerType: string, event: PointerEvent, zoomBoxScale: number) => boolean;
  onStrokeMove: (pt: Point, event?: PointerEvent) => void;
  onStrokeEnd: (commit: boolean, endedInAdvanceZone: boolean) => void;
  onDrawPreview: (ctx: CanvasRenderingContext2D) => void;
  onRectChange: (rect: ZoomBoxRect) => void;
  onClose: () => void;
}

export class ZoomBoxController {
  rect: ZoomBoxRect;
  multiplier = 2.5;
  autoAdvance = true;
  private el?: HTMLElement;
  private canvas?: HTMLCanvasElement;
  private activePointer?: number;
  private activePointerType?: string;
  private moved = false;
  private lastLocalX = 0;
  private hoverPt?: [number, number];
  private paintFrame?: number;
  private advanceTimer?: number;

  constructor(private host: ZoomBoxHost) {
    this.rect = defaultZoomBox(host.getPage(), this.multiplier);
  }

  /** Sync target rect height to the actual canvas aspect ratio so drawing is never stretched. */
  private syncAspect(rect: ZoomBoxRect, page = this.host.getPage()): ZoomBoxRect {
    const cssW = this.canvas?.clientWidth || 0;
    const cssH = this.canvas?.clientHeight || 0;
    if (cssW > 20 && cssH > 20) {
      const aspect = cssH / cssW;
      let w = Math.max(40, Math.min(page.width, rect.w));
      let h = w * aspect;
      if (h > page.height) {
        h = page.height;
        w = Math.max(40, Math.min(page.width, h / Math.max(0.05, aspect)));
      }
      return clampZoomBox({ x: rect.x, y: rect.y, w, h }, page);
    }
    return clampZoomBox(rect, page);
  }

  /** Effective CSS pixels per page unit inside the zoom box. */
  effectiveZoom(): number {
    const cssW = this.canvas?.clientWidth || 600;
    return cssW / Math.max(1, this.rect.w);
  }

  mount(parent: HTMLElement): void {
    this.unmount();
    const page = this.host.getPage();
    this.rect = clampZoomBox(this.rect, page);
    const wrap = parent.createDiv('pb-zoom-box');
    const bar = wrap.createDiv('pb-zoom-box-bar');
    bar.createSpan({ cls: 'pb-zoom-box-title', text: '放大书写框' });

    const controls = bar.createDiv('pb-zoom-box-controls');
    const makeBtn = (label: string, title: string, fn: () => void, active = false) => {
      const b = controls.createEl('button', { cls: 'pb-zoom-box-btn', text: label, attr: { title, 'aria-label': title } });
      b.toggleClass('is-active', active);
      b.onclick = fn;
      return b;
    };

    const multButtons: HTMLButtonElement[] = [];
    for (const m of [2, 2.5, 3.5]) {
      const btn = makeBtn(`${m}×`, `放大倍数 ${m}×`, () => {
        this.multiplier = m;
        const p = this.host.getPage();
        const cx = this.rect.x + this.rect.w / 2;
        const cy = this.rect.y + this.rect.h / 2;
        const nextW = Math.min(p.width, Math.max(120, p.width / m));
        const nextH = Math.min(p.height, Math.max(70, nextW * 0.42));
        this.setRect({ x: cx - nextW / 2, y: cy - nextH / 2, w: nextW, h: nextH });
        multButtons.forEach((b, idx) => b.toggleClass('is-active', [2, 2.5, 3.5][idx] === m));
      }, Math.abs(this.multiplier - m) < 0.1);
      multButtons.push(btn);
    }

    makeBtn('←', '向左移动书写框', () => this.setRect({ ...this.rect, x: this.rect.x - this.rect.w * 0.5 }));
    makeBtn('→', '向右移动书写框', () => this.setRect({ ...this.rect, x: this.rect.x + this.rect.w * 0.5 }));
    makeBtn('↑', '向上移动书写框', () => this.setRect({ ...this.rect, y: this.rect.y - this.rect.h * 0.6 }));
    makeBtn('↓', '向下移动书写框', () => this.setRect({ ...this.rect, y: this.rect.y + this.rect.h * 0.6 }));
    makeBtn('↵', '换行到下一行左侧', () => this.setRect(newlineZoomBox(this.rect, this.host.getPage())));
    const autoBtn = makeBtn('自动前进', '写到右侧虚线区后自动右移/换行', () => {
      this.autoAdvance = !this.autoAdvance;
      autoBtn.toggleClass('is-active', this.autoAdvance);
      this.requestPaint();
    }, this.autoAdvance);
    makeBtn('×', '关闭放大书写框', () => this.host.onClose());

    const body = wrap.createDiv('pb-zoom-box-body');
    const canvas = body.createEl('canvas', { cls: 'pb-zoom-box-canvas' });
    this.el = wrap;
    this.canvas = canvas;

    canvas.addEventListener('pointerdown', e => this.onPointerDown(e));
    canvas.addEventListener('pointermove', e => this.onPointerMove(e));
    canvas.addEventListener('pointerup', e => this.onPointerUp(e));
    canvas.addEventListener('pointerleave', () => { this.hoverPt = undefined; this.requestPaint(); });
    canvas.addEventListener('pointercancel', e => this.onPointerCancel(e));
    canvas.addEventListener('lostpointercapture', e => this.onPointerCancel(e));

    this.rect = this.syncAspect(this.rect, page);
    this.host.onRectChange(this.rect);
    this.requestPaint();
  }

  unmount(): void {
    if (this.paintFrame !== undefined) cancelAnimationFrame(this.paintFrame);
    this.paintFrame = undefined;
    if (this.advanceTimer !== undefined) window.clearTimeout(this.advanceTimer);
    this.advanceTimer = undefined;
    if (this.activePointer !== undefined) {
      const moved = this.moved;
      this.activePointer = undefined;
      this.activePointerType = undefined;
      this.lastPagePt = undefined;
      this.host.onStrokeEnd(moved, false);
    }
    this.activePointer = undefined;
    this.activePointerType = undefined;
    this.lastPagePt = undefined;
    this.hoverPt = undefined;
    this.el?.remove();
    this.el = undefined;
    this.canvas = undefined;
  }

  private lastPagePt?: [number, number];

  isOpen(): boolean {
    return Boolean(this.el?.isConnected);
  }

  setRect(next: ZoomBoxRect): void {
    this.rect = this.syncAspect(next, this.host.getPage());
    this.host.onRectChange(this.rect);
    this.requestPaint();
  }

  syncPage(): void {
    if (!this.isOpen()) return;
    this.rect = this.syncAspect(this.rect, this.host.getPage());
    this.host.onRectChange(this.rect);
    this.requestPaint();
  }

  requestPaint(): void {
    if (!this.canvas?.isConnected || this.paintFrame !== undefined) return;
    this.paintFrame = requestAnimationFrame(() => {
      this.paintFrame = undefined;
      this.paint();
    });
  }

  paint(): void {
    const canvas = this.canvas;
    if (!canvas?.isConnected) return;
    const cssW = Math.max(1, canvas.clientWidth || 600);
    const cssH = Math.max(1, canvas.clientHeight || 180);
    const synced = this.syncAspect(this.rect);
    if (Math.abs(synced.h - this.rect.h) > 0.5 || Math.abs(synced.w - this.rect.w) > 0.5) {
      this.rect = synced;
      this.host.onRectChange(this.rect);
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);

    const src = this.host.getSurfaceCanvas();
    const r = this.rect;
    if (src && src.bg.width > 1 && src.page.width > 0 && src.page.height > 0) {
      const sxBg = (r.x / src.page.width) * src.bg.width;
      const syBg = (r.y / src.page.height) * src.bg.height;
      const swBg = Math.max(1, (r.w / src.page.width) * src.bg.width);
      const shBg = Math.max(1, (r.h / src.page.height) * src.bg.height);
      ctx.drawImage(src.bg, sxBg, syBg, swBg, shBg, 0, 0, pw, ph);

      if (src.ink.width > 1) {
        const sxInk = (r.x / src.page.width) * src.ink.width;
        const syInk = (r.y / src.page.height) * src.ink.height;
        const swInk = Math.max(1, (r.w / src.page.width) * src.ink.width);
        const shInk = Math.max(1, (r.h / src.page.height) * src.ink.height);
        ctx.drawImage(src.ink, sxInk, syInk, swInk, shInk, 0, 0, pw, ph);
      }
    } else {
      ctx.fillStyle = this.host.getPage().color || '#ffffff';
      ctx.fillRect(0, 0, pw, ph);
    }

    // Draw live stroke preview in page coordinates mapped uniformly into the zoom box.
    const scaleX = pw / Math.max(1, r.w);
    const scaleY = ph / Math.max(1, r.h);
    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, -r.x * scaleX, -r.y * scaleY);
    this.host.onDrawPreview(ctx);
    if (this.hoverPt && this.host.getTool() === 'eraser' && this.host.getEraserRadius) {
      const er = this.host.getEraserRadius(this.effectiveZoom());
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2 / Math.max(0.2, this.effectiveZoom());
      ctx.beginPath();
      ctx.arc(this.hoverPt[0], this.hoverPt[1], er, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Auto-advance guide zone on the right 28% edge.
    if (this.autoAdvance) {
      const zoneX = pw * 0.72;
      ctx.save();
      ctx.fillStyle = this.host.getAutoAdvanceColor();
      ctx.globalAlpha = 0.08;
      ctx.fillRect(zoneX, 0, pw - zoneX, ph);
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = this.host.getAutoAdvanceColor();
      ctx.lineWidth = Math.max(1, dpr);
      ctx.setLineDash([6 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(zoneX, 0);
      ctx.lineTo(zoneX, ph);
      ctx.stroke();
      ctx.restore();
    }
  }

  private mapEvent(e: PointerEvent, box = this.canvas!.getBoundingClientRect()): { pt: Point; localX: number; cssW: number } {
    const localX = e.clientX - box.left;
    const localY = e.clientY - box.top;
    const [px, py] = zoomBoxLocalToPage(localX, localY, box.width, box.height, this.rect);
    return { pt: [px, py, this.host.getPressure(e)], localX, cssW: Math.max(1, box.width) };
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.canvas) return;
    e.preventDefault();
    e.stopPropagation();
    if (this.activePointer !== undefined && this.activePointerType === e.pointerType) return;
    if (this.activePointer !== undefined && this.activePointerType !== e.pointerType) {
      const prevMoved = this.moved;
      this.activePointer = undefined;
      this.activePointerType = undefined;
      this.lastPagePt = undefined;
      this.host.onStrokeEnd(prevMoved, false);
    }
    this.canvas.setPointerCapture(e.pointerId);
    const { pt, localX } = this.mapEvent(e);
    if (!this.host.onStrokeStart(pt, e.pointerType, e, this.effectiveZoom())) {
      if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      return;
    }
    if (this.advanceTimer !== undefined) {
      window.clearTimeout(this.advanceTimer);
      this.advanceTimer = undefined;
    }
    this.activePointer = e.pointerId;
    this.activePointerType = e.pointerType;
    this.moved = false;
    this.lastLocalX = localX;
    this.lastPagePt = [pt[0], pt[1]];
    this.hoverPt = [pt[0], pt[1]];
    this.requestPaint();
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.canvas) return;
    if (this.activePointer !== e.pointerId) {
      if (e.pointerType !== 'touch') {
        const { pt } = this.mapEvent(e);
        this.hoverPt = [pt[0], pt[1]];
        if (this.host.getTool() === 'eraser') this.requestPaint();
      }
      return;
    }
    e.preventDefault();
    const box = this.canvas.getBoundingClientRect();
    const ce = e.getCoalescedEvents?.();
    const events = ce?.length ? ce : [e];
    for (const sample of events) {
      const { pt, localX } = this.mapEvent(sample, box);
      if (this.lastPagePt && Math.hypot(pt[0] - this.lastPagePt[0], pt[1] - this.lastPagePt[1]) < 0.2) continue;
      this.lastLocalX = localX;
      this.lastPagePt = [pt[0], pt[1]];
      this.hoverPt = [pt[0], pt[1]];
      this.moved = true;
      this.host.onStrokeMove(pt, sample);
    }
    this.requestPaint();
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.activePointer !== e.pointerId || !this.canvas) return;
    const { pt, localX, cssW } = this.mapEvent(e);
    this.lastLocalX = localX;
    this.hoverPt = [pt[0], pt[1]];
    if (!this.lastPagePt || Math.hypot(pt[0] - this.lastPagePt[0], pt[1] - this.lastPagePt[1]) >= 0.2) {
      this.host.onStrokeMove(pt, e);
    }
    const isEraser = this.host.getTool() === 'eraser' || (e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0 || e.button === 2));
    const inAdvanceZone = this.autoAdvance && !isEraser && localX >= cssW * 0.72;
    this.activePointer = undefined;
    this.activePointerType = undefined;
    this.lastPagePt = undefined;
    this.host.onStrokeEnd(true, inAdvanceZone);
    this.requestPaint();
    if (inAdvanceZone) {
      this.advanceTimer = window.setTimeout(() => {
        this.advanceTimer = undefined;
        if (!this.isOpen() || this.activePointer !== undefined) return;
        this.setRect(advanceZoomBox(this.rect, this.host.getPage()));
      }, 420);
    }
  }

  private onPointerCancel(e: PointerEvent): void {
    if (this.activePointer !== e.pointerId) return;
    const moved = this.moved;
    this.activePointer = undefined;
    this.activePointerType = undefined;
    this.lastPagePt = undefined;
    this.host.onStrokeEnd(moved, false);
    this.requestPaint();
  }
}
