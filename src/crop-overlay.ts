export interface NormalizedCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisualCropOptions {
  /** Container positioned identically over the target sheet or image box (position: relative/absolute). */
  host: HTMLElement;
  /** Bounds in host CSS pixels representing the full croppable area. */
  bounds: { left: number; top: number; width: number; height: number };
  /** Initial normalized crop rect [0..1] within bounds. */
  initial?: NormalizedCropRect;
  /** Minimum normalized size (default 0.05). */
  minSize?: number;
  /** Title shown on the action bar. */
  title?: string;
  onConfirm: (crop: NormalizedCropRect) => void;
  onCancel?: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function normalizeCropSelection(rect: NormalizedCropRect, minSize = 0.05): NormalizedCropRect {
  const m = clamp(minSize, 0.01, 0.5);
  let x = clamp(rect.x, 0, 1 - m);
  let y = clamp(rect.y, 0, 1 - m);
  let w = clamp(rect.w, m, 1 - x);
  let h = clamp(rect.h, m, 1 - y);
  if (x + w > 1) w = 1 - x;
  if (y + h > 1) h = 1 - y;
  return { x, y, w, h };
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/**
 * Interactive 8-handle visual crop overlay mounted over a page sheet or image.
 * Lets users drag corners, edges, or the crop box itself with live percentage dimensions.
 */
export function openVisualCropOverlay(opts: VisualCropOptions): () => void {
  const minSize = opts.minSize ?? 0.05;
  let rect = normalizeCropSelection(opts.initial ?? { x: 0.08, y: 0.08, w: 0.84, h: 0.84 }, minSize);
  const { left, top, width, height } = opts.bounds;
  if (width < 12 || height < 12) {
    opts.onCancel?.();
    return () => {};
  }

  const overlay = opts.host.createDiv({ cls: 'pb-crop-overlay' });
  overlay.style.left = `${left}px`;
  overlay.style.top = `${top}px`;
  overlay.style.width = `${width}px`;
  overlay.style.height = `${height}px`;

  const box = overlay.createDiv({ cls: 'pb-crop-box' });
  const badge = box.createDiv({ cls: 'pb-crop-badge' });
  const handles: HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  for (const dir of handles) {
    const h = box.createDiv({ cls: `pb-crop-handle pb-crop-handle-${dir}` });
    h.dataset.dir = dir;
  }

  const bar = overlay.createDiv({ cls: 'pb-crop-bar' });
  if (opts.title) bar.createSpan({ cls: 'pb-crop-title', text: opts.title });
  const resetBtn = bar.createEl('button', { text: '全选', attr: { type: 'button' } });
  const cancelBtn = bar.createEl('button', { text: '取消', attr: { type: 'button' } });
  const okBtn = bar.createEl('button', { cls: 'mod-cta', text: '应用裁剪', attr: { type: 'button' } });

  const render = () => {
    box.style.left = `${rect.x * 100}%`;
    box.style.top = `${rect.y * 100}%`;
    box.style.width = `${rect.w * 100}%`;
    box.style.height = `${rect.h * 100}%`;
    badge.textContent = `${Math.round(rect.w * 100)}% × ${Math.round(rect.h * 100)}%`;
    // Position toolbar cleanly below or inside crop box
    const barTop = (rect.y + rect.h) * height + 8;
    if (barTop + 38 < height) {
      bar.style.top = `${barTop}px`;
      bar.style.bottom = '';
    } else {
      bar.style.top = `${Math.max(8, rect.y * height - 42)}px`;
      bar.style.bottom = '';
    }
  };

  let drag: {
    dir: HandleDir;
    pointerId: number;
    startX: number;
    startY: number;
    origin: NormalizedCropRect;
  } | null = null;

  const onPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('.pb-crop-bar')) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = target.closest<HTMLElement>('.pb-crop-handle');
    const dir: HandleDir = (handle?.dataset.dir as HandleDir) ?? (target.closest('.pb-crop-box') ? 'move' : 'se');
    if (!handle && !target.closest('.pb-crop-box')) {
      const boxRect = overlay.getBoundingClientRect();
      const nx = clamp((e.clientX - boxRect.left) / Math.max(1, boxRect.width), 0, 1 - minSize);
      const ny = clamp((e.clientY - boxRect.top) / Math.max(1, boxRect.height), 0, 1 - minSize);
      rect = normalizeCropSelection({ x: nx, y: ny, w: minSize, h: minSize }, minSize);
      render();
    }
    drag = {
      dir,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origin: { ...rect },
    };
    try { overlay.setPointerCapture(e.pointerId); } catch {}
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    const boxRect = overlay.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / Math.max(1, boxRect.width);
    const dy = (e.clientY - drag.startY) / Math.max(1, boxRect.height);
    const o = drag.origin;
    let { x, y, w, h } = o;

    if (drag.dir === 'move') {
      x = clamp(o.x + dx, 0, 1 - o.w);
      y = clamp(o.y + dy, 0, 1 - o.h);
    } else {
      const right = o.x + o.w;
      const bottom = o.y + o.h;
      if (drag.dir.includes('w')) {
        x = clamp(o.x + dx, 0, right - minSize);
        w = right - x;
      }
      if (drag.dir.includes('e')) {
        w = clamp(o.w + dx, minSize, 1 - o.x);
      }
      if (drag.dir.includes('n')) {
        y = clamp(o.y + dy, 0, bottom - minSize);
        h = bottom - y;
      }
      if (drag.dir.includes('s')) {
        h = clamp(o.h + dy, minSize, 1 - o.y);
      }
    }
    rect = normalizeCropSelection({ x, y, w, h }, minSize);
    render();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    try { overlay.releasePointerCapture(e.pointerId); } catch {}
    drag = null;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      opts.onCancel?.();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const result = { ...rect };
      cleanup();
      opts.onConfirm(result);
    }
  };

  const cleanup = () => {
    overlay.removeEventListener('pointerdown', onPointerDown);
    overlay.removeEventListener('pointermove', onPointerMove);
    overlay.removeEventListener('pointerup', onPointerUp);
    overlay.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown, true);
    overlay.remove();
  };

  overlay.addEventListener('pointerdown', onPointerDown);
  overlay.addEventListener('pointermove', onPointerMove);
  overlay.addEventListener('pointerup', onPointerUp);
  overlay.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown, true);

  resetBtn.onclick = e => {
    e.stopPropagation();
    rect = { x: 0, y: 0, w: 1, h: 1 };
    render();
  };
  cancelBtn.onclick = e => {
    e.stopPropagation();
    cleanup();
    opts.onCancel?.();
  };
  okBtn.onclick = e => {
    e.stopPropagation();
    const result = { ...rect };
    cleanup();
    opts.onConfirm(result);
  };

  render();
  return cleanup;
}
