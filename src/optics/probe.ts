import { cieXyz } from './spectrum';
import { HIT, SEG, type Tracer } from './tracer';

/** What the telemetry panel shows: light at one point of a surface, or a beam in flight. */
export interface Probe {
  x: number;
  y: number;
  /** Direction of the light. */
  dx: number;
  dy: number;
  /** Strongest wavelength as the eye weighs it, how many wavelengths share the point, and their power. */
  nm: number;
  waves: number;
  power: number;
  surface?: { part: number; nx: number; ny: number; angleI: number; angleT: number; reflected: number; transmitted: number; n1: number; n2: number; total: boolean };
}

const TOGETHER = 0.5;

const surfaceAt = (t: Tracer, near: number): Probe => {
  const { data: d, count } = t.hits;
  const n = near * HIT.size;
  let best = near;
  let top = -1;
  let power = 0;
  const waves = new Set<number>();
  for (let i = 0; i < count; i++) {
    const o = i * HIT.size;
    if (d[o + HIT.part] !== d[n + HIT.part] || Math.hypot(d[o] - d[n], d[o + 1] - d[n + 1]) > TOGETHER) continue;
    if (d[o + HIT.dx] * d[n + HIT.dx] + d[o + HIT.dy] * d[n + HIT.dy] < 0.999) continue;
    waves.add(d[o + HIT.nm]);
    power += d[o + HIT.power];
    const seen = d[o + HIT.power] * cieXyz(d[o + HIT.nm])[1];
    if (seen > top) {
      top = seen;
      best = i;
    }
  }
  const o = best * HIT.size;
  return {
    x: d[o], y: d[o + 1], dx: d[o + HIT.dx], dy: d[o + HIT.dy], nm: d[o + HIT.nm], waves: waves.size, power,
    surface: {
      part: d[o + HIT.part], nx: d[o + HIT.nx], ny: d[o + HIT.ny], angleI: d[o + HIT.angleI], angleT: d[o + HIT.angleT],
      reflected: d[o + HIT.reflected], transmitted: d[o + HIT.transmitted], n1: d[o + HIT.n1], n2: d[o + HIT.n2], total: d[o + HIT.total] === 1,
    },
  };
};

/** Light within `reach` of a point: a surface if there is one, else a beam passing by. */
export const probeAt = (t: Tracer, x: number, y: number, reach: number): Probe | null => {
  const { data: h, count: hits } = t.hits;
  let near = -1;
  let best = reach;
  for (let i = 0; i < hits; i++) {
    const d = Math.hypot(h[i * HIT.size] - x, h[i * HIT.size + 1] - y);
    if (d < best) {
      best = d;
      near = i;
    }
  }
  if (near >= 0) {
    // Ghost reflections often return to the very point the main beam hits: describe the brightest light there.
    const o = near * HIT.size;
    for (let i = 0; i < hits; i++) {
      const k = i * HIT.size;
      if (h[k + HIT.power] > h[near * HIT.size + HIT.power] && Math.hypot(h[k] - h[o], h[k + 1] - h[o + 1]) < TOGETHER) near = i;
    }
    return surfaceAt(t, near);
  }

  const { data: s, count } = t.segments;
  const along = (o: number): [number, number, number] => {
    const ex = s[o + SEG.x1] - s[o];
    const ey = s[o + SEG.y1] - s[o + 1];
    const u = Math.max(0, Math.min(1, ((x - s[o]) * ex + (y - s[o + 1]) * ey) / (ex * ex + ey * ey || 1)));
    const px = s[o] + u * ex;
    const py = s[o + 1] + u * ey;
    return [Math.hypot(px - x, py - y), px, py];
  };
  best = reach / 2;
  for (let i = 0; i < count; i++) {
    const [d] = along(i * SEG.size);
    if (d < best) {
      best = d;
      near = i;
    }
  }
  if (near < 0) return null;
  const n = near * SEG.size;
  const [, px, py] = along(n);
  const length = Math.hypot(s[n + SEG.x1] - s[n], s[n + SEG.y1] - s[n + 1]);
  const out: Probe = { x: px, y: py, dx: (s[n + SEG.x1] - s[n]) / length, dy: (s[n + SEG.y1] - s[n + 1]) / length, nm: 0, waves: 0, power: 0 };
  let top = -1;
  const waves = new Set<number>();
  for (let i = 0; i < count; i++) {
    const o = i * SEG.size;
    const [, qx, qy] = along(o);
    if (Math.hypot(qx - px, qy - py) > TOGETHER) continue;
    const ex = s[o + SEG.x1] - s[o];
    const ey = s[o + SEG.y1] - s[o + 1];
    if ((ex * out.dx + ey * out.dy) / (Math.hypot(ex, ey) || 1) < 0.999) continue;
    waves.add(s[o + SEG.nm]);
    out.power += s[o + SEG.power];
    const seen = s[o + SEG.power] * cieXyz(s[o + SEG.nm])[1];
    if (seen > top) {
      top = seen;
      out.nm = s[o + SEG.nm];
    }
  }
  out.waves = waves.size;
  return out;
};

/** The brightest light meeting one part. */
export const probePart = (t: Tracer, part: number): Probe | null => {
  const { data: d, count } = t.hits;
  let best = -1;
  let top = 0;
  for (let i = 0; i < count; i++) {
    const o = i * HIT.size;
    const seen = d[o + HIT.power] * cieXyz(d[o + HIT.nm])[1];
    if (d[o + HIT.part] === part && seen > top) {
      top = seen;
      best = i;
    }
  }
  return best < 0 ? null : surfaceAt(t, best);
};
