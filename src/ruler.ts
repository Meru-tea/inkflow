import { Point as Pt } from './model';

export interface RulerState {
  visible: boolean;
  /** Center position in page coordinates. */
  cx: number;
  cy: number;
  /** Angle in degrees (-180..180). */
  angle: number;
  /** Length and thickness in page coordinates. */
  length: number;
  thickness: number;
}

export interface RulerSnapResult {
  snapped: boolean;
  point: Pt;
  edge: 'top' | 'bottom';
  /** Signed distance along the ruler axis from its left end (in page units). */
  along: number;
  distance: number;
}

export function createDefaultRuler(pageWidth = 794, pageHeight = 1123): RulerState {
  return {
    visible: false,
    cx: Math.round(pageWidth / 2),
    cy: Math.round(pageHeight * 0.35),
    angle: 0,
    length: Math.max(240, Math.min(640, Math.round(pageWidth * 0.65))),
    thickness: 52,
  };
}

/** Snap ruler angle to common drafting angles (0/15/30/45/60/75/90/etc.) within tolerance. */
export function snapRulerAngle(deg: number, tolerance = 3.5): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  const nearest = Math.round(a / 15) * 15;
  if (Math.abs(a - nearest) <= tolerance) a = nearest;
  if (a === -180) a = 180;
  return Math.round(a * 10) / 10;
}

/** Compute the top and bottom drafting edges of the ruler in page coordinates. */
export function rulerEdgeSegments(ruler: RulerState): {
  top: { a: Pt; b: Pt };
  bottom: { a: Pt; b: Pt };
  unitX: number;
  unitY: number;
  normalX: number;
  normalY: number;
} {
  const rad = (ruler.angle * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const halfL = ruler.length / 2;
  const halfT = ruler.thickness / 2;
  const makeEdge = (sign: number) => ({
    a: [ruler.cx - ux * halfL + nx * halfT * sign, ruler.cy - uy * halfL + ny * halfT * sign, 0.5] as Pt,
    b: [ruler.cx + ux * halfL + nx * halfT * sign, ruler.cy + uy * halfL + ny * halfT * sign, 0.5] as Pt,
  });
  return {
    top: makeEdge(-1),
    bottom: makeEdge(1),
    unitX: ux,
    unitY: uy,
    normalX: nx,
    normalY: ny,
  };
}

/**
 * Project a pointer sample onto the nearest ruler edge if within `threshold` (page units),
 * or unconditionally onto a locked edge (`lockEdge`) once a stroke has engaged the ruler.
 */
export function snapPointToRuler(
  pt: Pt,
  ruler: RulerState,
  threshold = 18,
  lockEdge?: 'top' | 'bottom',
): RulerSnapResult {
  const { unitX: ux, unitY: uy, normalX: nx, normalY: ny } = rulerEdgeSegments(ruler);
  const halfL = ruler.length / 2;
  const halfT = ruler.thickness / 2;
  const dx = pt[0] - ruler.cx;
  const dy = pt[1] - ruler.cy;
  const alongCentered = dx * ux + dy * uy;
  const perp = dx * nx + dy * ny;

  const distTop = Math.abs(perp + halfT);
  const distBottom = Math.abs(perp - halfT);
  const edge: 'top' | 'bottom' = lockEdge ?? (distTop <= distBottom ? 'top' : 'bottom');
  const signedEdgeOffset = edge === 'top' ? -halfT : halfT;
  const dist = edge === 'top' ? distTop : distBottom;

  const withinSpan = Math.abs(alongCentered) <= halfL + threshold;
  const snapped = Boolean(lockEdge) || (withinSpan && dist <= threshold);
  if (!snapped) {
    return { snapped: false, point: pt, edge, along: alongCentered + halfL, distance: dist };
  }

  const clampedAlong = Math.max(-halfL, Math.min(halfL, alongCentered));
  const sx = ruler.cx + ux * clampedAlong + nx * signedEdgeOffset;
  const sy = ruler.cy + uy * clampedAlong + ny * signedEdgeOffset;
  return {
    snapped: true,
    point: [sx, sy, pt[2] ?? 0.5],
    edge,
    along: clampedAlong + halfL,
    distance: dist,
  };
}

/** Format distance along the ruler in approximate centimeters (assuming 96dpi -> 37.8px/cm) and pixels. */
export function formatRulerLength(px: number): string {
  const cm = px / 37.795;
  return `${cm.toFixed(1)} cm (${Math.round(px)} px)`;
}

export interface RulerOverlayCallbacks {
  getZoom: () => number;
  onChange: () => void;
  onClose: () => void;
}

/** Interactive DOM overlay for dragging and rotating the virtual ruler directly on the page sheet. */
export class VirtualRulerOverlay {
  readonly el: HTMLDivElement;
  private angleLabel: HTMLSpanElement;
  private lengthBadge: HTMLSpanElement;
  private ticksCanvas: HTMLCanvasElement;
  private drag: {
    mode: 'move' | 'rotate';
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
    startAngle: number;
    startPointerAngle: number;
  } | null = null;

  constructor(
    host: HTMLElement,
    public state: RulerState,
    private callbacks: RulerOverlayCallbacks,
  ) {
    this.el = host.createDiv({ cls: 'pb-ruler-overlay' });
    this.ticksCanvas = this.el.createEl('canvas', { cls: 'pb-ruler-ticks' });
    const center = this.el.createDiv({ cls: 'pb-ruler-center' });
    this.angleLabel = center.createSpan({ cls: 'pb-ruler-angle', text: '0°' });
    this.lengthBadge = center.createSpan({ cls: 'pb-ruler-length' });
    const rotLeft = center.createEl('button', { cls: 'pb-ruler-btn', text: '-15°', attr: { type: 'button', title: '逆时针旋转 15°' } });
    const rotRight = center.createEl('button', { cls: 'pb-ruler-btn', text: '+15°', attr: { type: 'button', title: '顺时针旋转 15°' } });
    const resetBtn = center.createEl('button', { cls: 'pb-ruler-btn', text: '0°', attr: { type: 'button', title: '水平归零' } });
    const closeBtn = center.createEl('button', { cls: 'pb-ruler-btn', text: '×', attr: { type: 'button', title: '收起直尺' } });
    const rotHandleL = this.el.createDiv({ cls: 'pb-ruler-rot-handle pb-ruler-rot-left', attr: { title: '拖动旋转直尺' } });
    const rotHandleR = this.el.createDiv({ cls: 'pb-ruler-rot-handle pb-ruler-rot-right', attr: { title: '拖动旋转直尺' } });

    rotLeft.onclick = e => { e.stopPropagation(); this.state.angle = snapRulerAngle(this.state.angle - 15, 0); this.render(); this.callbacks.onChange(); };
    rotRight.onclick = e => { e.stopPropagation(); this.state.angle = snapRulerAngle(this.state.angle + 15, 0); this.render(); this.callbacks.onChange(); };
    resetBtn.onclick = e => { e.stopPropagation(); this.state.angle = 0; this.render(); this.callbacks.onChange(); };
    closeBtn.onclick = e => { e.stopPropagation(); this.state.visible = false; this.render(); this.callbacks.onClose(); };

    const startDrag = (mode: 'move' | 'rotate') => (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = this.el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      this.drag = {
        mode,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCx: this.state.cx,
        startCy: this.state.cy,
        startAngle: this.state.angle,
        startPointerAngle: (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI,
      };
      try { this.el.setPointerCapture(e.pointerId); } catch {}
    };

    this.el.addEventListener('pointerdown', startDrag('move'));
    rotHandleL.addEventListener('pointerdown', startDrag('rotate'));
    rotHandleR.addEventListener('pointerdown', startDrag('rotate'));

    this.el.addEventListener('pointermove', e => {
      if (!this.drag || e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.drag.mode === 'move') {
        const z = Math.max(0.1, this.callbacks.getZoom());
        this.state.cx = this.drag.startCx + (e.clientX - this.drag.startClientX) / z;
        this.state.cy = this.drag.startCy + (e.clientY - this.drag.startClientY) / z;
      } else {
        const rect = this.el.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const curAngle = (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI;
        const delta = curAngle - this.drag.startPointerAngle;
        this.state.angle = snapRulerAngle(this.drag.startAngle + delta, e.shiftKey ? 7.5 : 3.5);
      }
      this.render();
      this.callbacks.onChange();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.drag.pointerId) return;
      try { this.el.releasePointerCapture(e.pointerId); } catch {}
      this.drag = null;
    };
    this.el.addEventListener('pointerup', endDrag);
    this.el.addEventListener('pointercancel', endDrag);
    this.el.addEventListener('lostpointercapture', endDrag);

    this.render();
  }

  private lastTicksKey = '';

  setMeasure(px: number | null): void {
    this.lengthBadge.textContent = px && px > 1 ? `· ${formatRulerLength(px)}` : '';
  }

  render(): void {
    this.el.toggleClass('is-hidden', !this.state.visible);
    if (!this.state.visible) return;
    const z = Math.max(0.1, this.callbacks.getZoom());
    const w = Math.round(this.state.length * z);
    const h = Math.round(this.state.thickness * z);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    this.el.style.left = `${this.state.cx * z - w / 2}px`;
    this.el.style.top = `${this.state.cy * z - h / 2}px`;
    this.el.style.transform = `rotate(${this.state.angle}deg)`;
    this.angleLabel.textContent = `${Math.round(this.state.angle * 10) / 10}°`;
    this.drawTicks(w, h, z);
  }

  private drawTicks(w: number, h: number, z: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(w * dpr));
    const ch = Math.max(1, Math.round(h * dpr));
    const key = `${cw}:${ch}:${z.toFixed(3)}:${this.state.length}`;
    if (this.lastTicksKey === key && this.ticksCanvas.width === cw && this.ticksCanvas.height === ch) return;
    this.lastTicksKey = key;
    if (this.ticksCanvas.width !== cw || this.ticksCanvas.height !== ch) {
      this.ticksCanvas.width = cw;
      this.ticksCanvas.height = ch;
    }
    const ctx = this.ticksCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(40, 72, 128, 0.55)';
    ctx.fillStyle = 'rgba(40, 72, 128, 0.72)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.lineWidth = 1;
    // 1cm ≈ 37.8 page units -> minor tick every 0.2cm (7.56 page units)
    const stepPage = 37.795 / 5;
    const totalSteps = Math.floor(this.state.length / stepPage);
    ctx.beginPath();
    for (let i = 0; i <= totalSteps; i++) {
      const x = i * stepPage * z;
      const major = i % 5 === 0;
      const tickLen = major ? Math.min(13, h * 0.28) : Math.min(7, h * 0.16);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, tickLen);
      ctx.moveTo(x, h);
      ctx.lineTo(x, h - tickLen);
    }
    ctx.stroke();
    const majorTickLen = Math.min(13, h * 0.28);
    for (let i = 5; i <= totalSteps; i += 5) {
      const x = i * stepPage * z;
      if (x < w - 18) {
        ctx.fillText(String(i / 5), x + 2, majorTickLen + 8);
      }
    }
  }

  destroy(): void {
    this.el.remove();
  }
}
