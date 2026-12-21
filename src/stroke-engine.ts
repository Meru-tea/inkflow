import { Pen, Point } from './model';

export interface StrokeOutlineOptions {
  size: number;
  thinning: number;
  flatness?: number;
  stability?: number;
  pen?: Pen;
}

interface SpinePoint {
  x: number;
  y: number;
  p: number;
}

const TAU = Math.PI * 2;
const EPS = 1e-6;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function pointRadius(size: number, thinning: number, pressure: number): number {
  if (thinning <= 0) return Math.max(0.15, size * 0.5);
  const p = clamp(Number.isFinite(pressure) ? pressure : 0.5, 0.05, 1);
  return Math.max(0.15, size * (0.5 - thinning * (0.5 - p)));
}

function dotPolygon(cx: number, cy: number, radius: number, squeeze: number): number[][] {
  const steps = 16;
  const ring: number[][] = [];
  for (let i = 0; i < steps; i++) {
    const a = (TAU * i) / steps;
    ring.push([cx + Math.cos(a) * radius, (cy + Math.sin(a) * radius) * squeeze]);
  }
  return ring;
}

function dedupeInput(points: Point[], squeeze: number): SpinePoint[] {
  const out: SpinePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const raw = points[i];
    const x = raw[0];
    const y = raw[1] / squeeze;
    const p = Number.isFinite(raw[2]) ? clamp(raw[2], 0.05, 1) : 0.5;
    if (!out.length) {
      out.push({ x, y, p });
      continue;
    }
    const prev = out[out.length - 1];
    const d = Math.hypot(x - prev.x, y - prev.y);
    if (d > 0.05) {
      out.push({ x, y, p });
    } else if (i === points.length - 1) {
      // Keep the latest endpoint pressure without duplicating position.
      prev.p = (prev.p + p) * 0.5;
    }
  }
  return out;
}

/**
 * Zero-lag interior smoothing: pins start and end points so the live pen tip
 * never drags behind with a rubber-band straight segment.
 */
function smoothInterior(pts: SpinePoint[], stability: number): SpinePoint[] {
  const s = clamp(stability, 0, 100) / 100;
  if (s <= 0 || pts.length < 3) return pts;
  const passes = s > 0.65 ? 3 : s > 0.3 ? 2 : 1;
  const baseWeight = Math.min(0.36, s * 0.36);
  let curr = pts;
  for (let pass = 0; pass < passes; pass++) {
    const next: SpinePoint[] = [curr[0]];
    for (let i = 1; i < curr.length - 1; i++) {
      const a = curr[i - 1];
      const b = curr[i];
      const c = curr[i + 1];
      const dx1 = b.x - a.x;
      const dy1 = b.y - a.y;
      const dx2 = c.x - b.x;
      const dy2 = c.y - b.y;
      const l1 = Math.hypot(dx1, dy1);
      const l2 = Math.hypot(dx2, dy2);
      let w = baseWeight;
      if (l1 > EPS && l2 > EPS) {
        const cosA = (dx1 * dx2 + dy1 * dy2) / (l1 * l2);
        // Preserve intentional sharp corners (e.g. Chinese character turns).
        if (cosA < 0.2) w *= 0.35;
      }
      next.push({
        x: b.x + ((a.x + c.x) * 0.5 - b.x) * w,
        y: b.y + ((a.y + c.y) * 0.5 - b.y) * w,
        p: b.p,
      });
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/**
 * Subdivide into a C1-continuous quadratic midpoint B-spline passing through
 * exact start and end points. Previous segments never retroactively shift as
 * new samples arrive, eliminating "straight first, then curve" artifacts.
 */
function buildCurveSpine(pts: SpinePoint[], size: number, thinning: number): SpinePoint[] {
  const n = pts.length;
  if (n <= 1) return pts;
  const maxStep = Math.max(1.5, size * 0.35);

  if (n === 2) {
    const a = pts[0];
    const b = pts[1];
    if (thinning <= 0 || Math.abs(b.p - a.p) < 0.01) {
      return [a, b];
    }
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = clamp(Math.ceil(dist / Math.max(2, maxStep)), 1, 8);
    const res: SpinePoint[] = [a];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      res.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        p: a.p + (b.p - a.p) * t,
      });
    }
    return res;
  }

  const spine: SpinePoint[] = [pts[0]];
  const firstMid: SpinePoint = {
    x: (pts[0].x + pts[1].x) * 0.5,
    y: (pts[0].y + pts[1].y) * 0.5,
    p: (pts[0].p + pts[1].p) * 0.5,
  };
  const dStart = Math.hypot(firstMid.x - pts[0].x, firstMid.y - pts[0].y);
  if (dStart > 0.05) {
    const steps = clamp(Math.ceil(dStart / maxStep), 1, 6);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      spine.push({
        x: pts[0].x + (firstMid.x - pts[0].x) * t,
        y: pts[0].y + (firstMid.y - pts[0].y) * t,
        p: pts[0].p + (firstMid.p - pts[0].p) * t,
      });
    }
  }

  let prevMid = firstMid;
  for (let i = 1; i < n - 1; i++) {
    const ctrl = pts[i];
    const nextMid: SpinePoint = {
      x: (pts[i].x + pts[i + 1].x) * 0.5,
      y: (pts[i].y + pts[i + 1].y) * 0.5,
      p: (pts[i].p + pts[i + 1].p) * 0.5,
    };
    const ctrlLen =
      Math.hypot(ctrl.x - prevMid.x, ctrl.y - prevMid.y) +
      Math.hypot(nextMid.x - ctrl.x, nextMid.y - ctrl.y);
    // Distance from control point to chord midpoint bounds quadratic deviation.
    const chordMidX = (prevMid.x + nextMid.x) * 0.5;
    const chordMidY = (prevMid.y + nextMid.y) * 0.5;
    const deviation = Math.hypot(ctrl.x - chordMidX, ctrl.y - chordMidY) * 0.5;
    const steps = clamp(
      Math.ceil(Math.max(ctrlLen / maxStep, Math.sqrt(deviation / 0.15))),
      1,
      14,
    );
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const omt = 1 - t;
      const x = omt * omt * prevMid.x + 2 * omt * t * ctrl.x + t * t * nextMid.x;
      const y = omt * omt * prevMid.y + 2 * omt * t * ctrl.y + t * t * nextMid.y;
      const p = omt * omt * prevMid.p + 2 * omt * t * ctrl.p + t * t * nextMid.p;
      const last = spine[spine.length - 1];
      if (Math.hypot(x - last.x, y - last.y) > 0.05) {
        spine.push({ x, y, p });
      }
    }
    prevMid = nextMid;
  }

  const end = pts[n - 1];
  const dEnd = Math.hypot(end.x - prevMid.x, end.y - prevMid.y);
  if (dEnd > 0.05) {
    const steps = clamp(Math.ceil(dEnd / maxStep), 1, 6);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const x = prevMid.x + (end.x - prevMid.x) * t;
      const y = prevMid.y + (end.y - prevMid.y) * t;
      const p = prevMid.p + (end.p - prevMid.p) * t;
      const last = spine[spine.length - 1];
      if (Math.hypot(x - last.x, y - last.y) > 0.05) {
        spine.push({ x, y, p });
      }
    }
  }

  return spine;
}

function smoothPressure(spine: SpinePoint[]): number[] {
  const n = spine.length;
  const p = spine.map(pt => pt.p);
  if (n < 3) return p;
  const out = new Array<number>(n);
  out[0] = p[0];
  out[n - 1] = p[n - 1];
  for (let i = 1; i < n - 1; i++) {
    out[i] = p[i] * 0.5 + (p[i - 1] + p[i + 1]) * 0.25;
  }
  return out;
}

function appendArc(
  target: number[][],
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  deltaAngle: number,
  steps: number,
  includeEndpoints = false,
): void {
  const from = includeEndpoints ? 0 : 1;
  const to = includeEndpoints ? steps : steps - 1;
  for (let i = from; i <= to; i++) {
    const a = startAngle + (deltaAngle * i) / steps;
    target.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
}

export function buildStrokeOutline(
  points: Point[],
  options: StrokeOutlineOptions,
): number[][] {
  if (!points.length) return [];
  const size = Math.max(0.5, options.size || 3);
  const pen = options.pen;
  const thinning = clamp(
    pen === 'ballpoint' || pen === 'highlighter'
      ? 0
      : pen === 'brush'
        ? Math.min(1, (options.thinning ?? 0.5) * 1.28)
        : (options.thinning ?? 0),
    0,
    1,
  );
  // Fountain pen gets a subtle calligraphy flatness even at 0 flatness for crisp nib contrast.
  const effectiveFlatness = pen === 'fountain' ? Math.max(options.flatness ?? 0, 18) : (options.flatness ?? 0);
  const squeeze = clamp(1 - effectiveFlatness / 160, 0.25, 1);
  const stability = options.stability ?? 0;

  const clean = dedupeInput(points, squeeze);
  if (clean.length === 1) {
    return dotPolygon(clean[0].x, clean[0].y, pointRadius(size, thinning, clean[0].p), squeeze);
  }

  const stabilized = smoothInterior(clean, stability);
  const spine = buildCurveSpine(stabilized, size, thinning);
  if (spine.length < 2) {
    return dotPolygon(clean[0].x, clean[0].y, pointRadius(size, thinning, clean[0].p), squeeze);
  }

  const pressures = smoothPressure(spine);
  const m = spine.length;
  const dirs: [number, number][] = [];
  const cumLen = new Array<number>(m).fill(0);
  for (let i = 0; i < m - 1; i++) {
    const dx = spine[i + 1].x - spine[i].x;
    const dy = spine[i + 1].y - spine[i].y;
    const len = Math.hypot(dx, dy);
    cumLen[i + 1] = cumLen[i] + len;
    if (len > EPS) {
      dirs.push([dx / len, dy / len]);
    } else {
      dirs.push(dirs.length ? dirs[dirs.length - 1] : [1, 0]);
    }
  }
  const totalLen = cumLen[m - 1] || 1;

  // Deterministic pen-specific radius modulation:
  // - fountain: subtle velocity thinning + nib angle contrast (~35deg)
  // - brush: dynamic start/end taper for expressive brush strokes
  // - pencil: subtle deterministic micro-roughness along the stroke edge
  const radii = new Array<number>(m);
  const nibCos = Math.cos(0.61); // ~35 degrees
  const nibSin = Math.sin(0.61);
  for (let i = 0; i < m; i++) {
    let r = pointRadius(size, thinning, pressures[i]);
    if (pen === 'fountain') {
      const d = dirs[Math.min(i, m - 2)];
      const angleFactor = 0.78 + 0.32 * Math.abs(d[0] * nibSin - d[1] * nibCos);
      const segLen = i > 0 ? cumLen[i] - cumLen[i - 1] : (m > 1 ? cumLen[1] : 0);
      const velFactor = clamp(1.06 - (segLen / Math.max(4, size * 2.5)) * 0.16, 0.82, 1.08);
      r = Math.max(0.18, r * angleFactor * velFactor);
    } else if (pen === 'brush') {
      const t = cumLen[i] / totalLen;
      const taperIn = t < 0.12 ? 0.35 + 0.65 * (t / 0.12) : 1;
      const taperOut = t > 0.82 ? 0.25 + 0.75 * ((1 - t) / 0.18) : 1;
      r = Math.max(0.15, r * Math.min(taperIn, taperOut) * 1.12);
    } else if (pen === 'pencil') {
      const seed = Math.sin(spine[i].x * 12.9898 + spine[i].y * 78.233 + i * 1.7) * 43758.5453;
      const grain = 0.84 + (seed - Math.floor(seed)) * 0.28;
      r = Math.max(0.18, r * grain);
    }
    radii[i] = r;
  }

  const left: number[][] = [];
  const right: number[][] = [];

  // Start vertex (i = 0)
  const r0 = radii[0];
  const [d0x, d0y] = dirs[0];
  const l0x = d0y;
  const l0y = -d0x;
  left.push([spine[0].x + l0x * r0, spine[0].y + l0y * r0]);
  right.push([spine[0].x - l0x * r0, spine[0].y - l0y * r0]);

  // Interior vertices
  for (let i = 1; i < m - 1; i++) {
    const pt = spine[i];
    const r = radii[i];
    const [ax, ay] = dirs[i - 1];
    const [bx, by] = dirs[i];
    const cosA = clamp(ax * bx + ay * by, -1, 1);
    const cross = ax * by - ay * bx;

    const linX = ay;
    const linY = -ax;
    const loutX = by;
    const loutY = -bx;

    if (cosA > 0.85) {
      // Smooth bend: averaged normal with clamped miter avoids gaps and spikes.
      let nx = linX + loutX;
      let ny = linY + loutY;
      const nLen = Math.hypot(nx, ny);
      if (nLen > EPS) {
        nx /= nLen;
        ny /= nLen;
        const proj = Math.max(0.65, nx * linX + ny * linY);
        const scale = Math.min(1.3, 1 / proj) * r;
        left.push([pt.x + nx * scale, pt.y + ny * scale]);
        right.push([pt.x - nx * scale, pt.y - ny * scale]);
      } else {
        left.push([pt.x + linX * r, pt.y + linY * r]);
        right.push([pt.x - linX * r, pt.y - linY * r]);
      }
      continue;
    }

    const turnAngle = Math.acos(cosA);
    const arcSteps = clamp(Math.ceil(turnAngle / 0.35), 2, 10);

    if (cross >= 0) {
      // Clockwise turn (screen coords): left side is outer arc, right side is inner bevel.
      left.push([pt.x + linX * r, pt.y + linY * r]);
      appendArc(left, pt.x, pt.y, r, Math.atan2(linY, linX), turnAngle, arcSteps);
      left.push([pt.x + loutX * r, pt.y + loutY * r]);

      right.push([pt.x - linX * r, pt.y - linY * r]);
      right.push([pt.x - loutX * r, pt.y - loutY * r]);
    } else {
      // Counter-clockwise turn: right side is outer arc, left side is inner bevel.
      left.push([pt.x + linX * r, pt.y + linY * r]);
      left.push([pt.x + loutX * r, pt.y + loutY * r]);

      right.push([pt.x - linX * r, pt.y - linY * r]);
      appendArc(right, pt.x, pt.y, r, Math.atan2(-linY, -linX), -turnAngle, arcSteps);
      right.push([pt.x - loutX * r, pt.y - loutY * r]);
    }
  }

  // End vertex (i = m - 1)
  const rEnd = radii[m - 1];
  const [dex, dey] = dirs[m - 2];
  const lex = dey;
  const ley = -dex;
  const endPt = spine[m - 1];
  left.push([endPt.x + lex * rEnd, endPt.y + ley * rEnd]);
  right.push([endPt.x - lex * rEnd, endPt.y - ley * rEnd]);

  // Round caps
  const endCap: number[][] = [];
  appendArc(endCap, endPt.x, endPt.y, rEnd, Math.atan2(ley, lex), Math.PI, 10);

  const startCap: number[][] = [];
  appendArc(startCap, spine[0].x, spine[0].y, r0, Math.atan2(-l0y, -l0x), Math.PI, 10);

  const ring = left.concat(endCap, right.reverse(), startCap);
  if (squeeze !== 1) {
    for (let i = 0; i < ring.length; i++) {
      ring[i][1] *= squeeze;
    }
  }
  return ring;
}
