import { conicHalf, fiberCentre, insideGlass, isGlass, isSource, lensShape, prismCorners, toWorld, type Part } from './parts';
import { reflectance, refractedCos, refractiveIndex } from './physics';
import { inBand, laserRgb, spectralRgb, WAVELENGTHS, type Rgb } from './spectrum';

/** Most surfaces one ray may meet before it is dropped. */
export const MAX_DEPTH = 16;
/** A branch is dropped once it carries less than this share of its ray. */
export const MIN_SHARE = 0.001;
/** How far light that leaves the bench is drawn. */
const ESCAPE = 1800;
const NUDGE = 1e-6;

export type Action = 'glass' | 'mirror' | 'splitter' | 'filter' | 'stop' | 'sensor';
interface Surface {
  part: number;
  action: Action;
  shape: 'line' | 'arc' | 'conic';
  /** Line: start. Arc: centre. Conic: vertex. */
  x: number;
  y: number;
  /** Line: end minus start. Arc: direction of its middle. Conic: axis. */
  ux: number;
  uy: number;
  r: number;
  /** Arc: cosine of half its angle. Conic: half its height. */
  limit: number;
  conic: number;
  hole: number;
}

/** A ray between two surfaces. Fields of `Tracer.segments`. `sample` is the index in WAVELENGTHS, or -1 for a laser. */
export const SEG = { x0: 0, y0: 1, x1: 2, y1: 3, power: 4, nm: 5, path: 6, sample: 7, size: 8 } as const;
/** A ray meeting a surface. Fields of `Tracer.hits`. Angles in radians; `angleT` is -1 when nothing is transmitted. */
export const HIT = {
  x: 0, y: 1, nx: 2, ny: 3, dx: 4, dy: 5, angleI: 6, angleT: 7, reflected: 8, transmitted: 9,
  n1: 10, n2: 11, power: 12, nm: 13, part: 14, total: 15, size: 16,
} as const;

export interface Reading { part: number; power: number; red: number; green: number; blue: number; rgb: [number, number, number] }

/** A list of fixed-size records that keeps its memory between traces. */
class Records {
  data: Float64Array;
  count = 0;
  constructor(readonly stride: number) {
    this.data = new Float64Array(stride * 1024);
  }
  /** Offset of a new record. */
  add(): number {
    const at = this.count++ * this.stride;
    if (at + this.stride > this.data.length) {
      const grown = new Float64Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    return at;
  }
}

const surfacesOf = (p: Part, part: number): Surface[] => {
  const out: Surface[] = [];
  const turn = (x: number, y: number): [number, number] => {
    const [a, b] = toWorld(p, x, y);
    return [a - p.x, b - p.y];
  };
  const base = { part, r: 0, limit: 0, conic: 0, hole: 0 };
  const line = (action: Action, ax: number, ay: number, bx: number, by: number): void => {
    const [x, y] = toWorld(p, ax, ay);
    const [ux, uy] = turn(bx - ax, by - ay);
    out.push({ ...base, action, shape: 'line', x, y, ux, uy });
  };
  const arc = (action: Action, cx: number, cy: number, r: number, dx: number, dy: number, limit: number): void => {
    const [x, y] = toWorld(p, cx, cy);
    const [ux, uy] = turn(dx, dy);
    out.push({ ...base, action, shape: 'arc', x, y, ux, uy, r, limit });
  };
  const h = p.size / 2;
  switch (p.kind) {
    case 'prism':
    case 'rprism': {
      const c = prismCorners(p);
      c.forEach((a, i) => line('glass', a[0], a[1], c[(i + 1) % 3][0], c[(i + 1) % 3][1]));
      break;
    }
    case 'convex':
    case 'concave': {
      const { half, radius, sag, centre } = lensShape(p);
      const limit = Math.sqrt(1 - (half / radius) ** 2);
      const bulge = p.kind === 'convex' ? 1 : -1;
      const c = radius - (bulge * centre) / 2;
      arc('glass', bulge * c, 0, radius, -bulge, 0, limit);
      arc('glass', -bulge * c, 0, radius, bulge, 0, limit);
      const rim = bulge > 0 ? centre / 2 - sag : centre / 2 + sag;
      line('glass', -rim, -half, rim, -half);
      line('glass', -rim, half, rim, half);
      break;
    }
    case 'fiber': {
      const [cx, cy] = fiberCentre(p);
      const mid = (p.sweep * Math.PI) / 360;
      const inner = p.size - p.width / 2;
      const outer = p.size + p.width / 2;
      for (const s of [1, -1]) {
        arc('glass', s * cx, s * cy, inner, s * Math.sin(mid), -s * Math.cos(mid), Math.cos(mid));
        arc('glass', s * cx, s * cy, outer, s * Math.sin(mid), -s * Math.cos(mid), Math.cos(mid));
        line('glass', s * cx, s * (cy - inner), s * cx, s * (cy - outer));
      }
      break;
    }
    case 'parabola': {
      const [ux, uy] = turn(1, 0);
      out.push({ ...base, action: 'mirror', shape: 'conic', x: p.x, y: p.y, ux, uy, r: 2 * p.focal, limit: conicHalf(p), conic: p.conic, hole: p.hole / 2 });
      break;
    }
    case 'mirror':
    case 'splitter':
    case 'filter':
    case 'stop':
      line(p.kind, 0, -h, 0, h);
      break;
    case 'slit': {
      const gap = Math.min(p.width / 2, h);
      line('stop', 0, -h, 0, -gap);
      line('stop', 0, gap, 0, h);
      break;
    }
    case 'sensor':
      arc('sensor', 0, 0, h, 1, 0, -2);
      break;
  }
  return out;
};

/** Distance along a ray to a surface, or Infinity. */
const meet = (s: Surface, ox: number, oy: number, dx: number, dy: number): number => {
  const rx = s.x - ox;
  const ry = s.y - oy;
  if (s.shape === 'line') {
    const det = dx * s.uy - dy * s.ux;
    if (det === 0) return Infinity;
    const u = (rx * dy - ry * dx) / det;
    const t = (rx * s.uy - ry * s.ux) / det;
    return u >= 0 && u <= 1 && t > NUDGE ? t : Infinity;
  }
  if (s.shape === 'arc') {
    const b = rx * dx + ry * dy;
    const c = rx * rx + ry * ry - s.r * s.r;
    const disc = b * b - c;
    if (disc < 0) return Infinity;
    const q = b + (b < 0 ? -1 : 1) * Math.sqrt(disc);
    const near = Math.min(q, c / q);
    const far = Math.max(q, c / q);
    const min = s.r * s.limit;
    if (near > NUDGE && (near * dx - rx) * s.ux + (near * dy - ry) * s.uy >= min) return near;
    if (far > NUDGE && (far * dx - rx) * s.ux + (far * dy - ry) * s.uy >= min) return far;
    return Infinity;
  }
  // Conic v² - 2ru + (1 + k)u² = 0, with u along the axis.
  const u0 = -rx * s.ux - ry * s.uy;
  const v0 = rx * s.uy - ry * s.ux;
  const du = dx * s.ux + dy * s.uy;
  const dv = -dx * s.uy + dy * s.ux;
  const k = 1 + s.conic;
  const a = dv * dv + k * du * du;
  const b = v0 * dv - s.r * du + k * u0 * du;
  const c = v0 * v0 - 2 * s.r * u0 + k * u0 * u0;
  const disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(disc));
  let best = Infinity;
  for (let i = 0; i < 2; i++) {
    const t = i ? q / a : c / q;
    if (!(t > NUDGE && t < best)) continue;
    const u = u0 + t * du;
    const v = Math.abs(v0 + t * dv);
    // Skip the far half of a sphere and the second branch of a hyperbola.
    if (u > -1e-6 && (k <= 0 || u * k < s.r) && v <= s.limit && v >= s.hole) best = t;
  }
  return best;
};

/** Traces every source on the bench. Results stay valid until the next trace. */
export class Tracer {
  readonly segments = new Records(SEG.size);
  readonly hits = new Records(HIT.size);
  readings: Reading[] = [];
  /** Where the light went. Adds up to `emitted`. */
  emitted = 0;
  absorbed = 0;
  escaped = 0;
  dropped = 0;
  /** Colour of each traced wavelength: samples of white first, then lasers. */
  private readonly colours = new Map<number, Rgb>();

  private surfaces: Surface[] = [];
  private solids: { p: Part; cos: number; sin: number; n: number }[] = [];
  private readonly reading = new Map<number, Reading>();
  // x, y, dx, dy, share, depth, path
  private readonly stack = new Float64Array(7 * (MAX_DEPTH + 2));

  trace(parts: readonly Part[]): void {
    this.parts = parts;
    this.segments.count = this.hits.count = 0;
    this.emitted = this.absorbed = this.escaped = this.dropped = 0;
    this.surfaces = parts.flatMap(surfacesOf);
    this.solids = parts.filter((p) => isGlass(p.kind)).map((p) => {
      const a = (p.rot * Math.PI) / 180;
      return { p, cos: Math.cos(a), sin: Math.sin(a), n: 1 };
    });
    this.readings = [];
    this.reading.clear();
    parts.forEach((p, part) => {
      if (p.kind !== 'sensor') return;
      const r: Reading = { part, power: 0, red: 0, green: 0, blue: 0, rgb: [0, 0, 0] };
      this.readings.push(r);
      this.reading.set(part, r);
    });
    let ray = 0;
    for (const p of parts) {
      if (!isSource(p.kind)) continue;
      const count = p.kind === 'laser' ? 1 : p.rays;
      const waves = p.nm ? [p.nm] : WAVELENGTHS;
      const power = 1 / (count * waves.length);
      for (const nm of waves) {
        for (const s of this.solids) s.n = refractiveIndex(s.p.glass, nm);
        const rgb = this.colour(nm, p.nm === 0);
        for (let i = 0; i < count; i++) {
          const a = ((p.rot + (p.kind === 'star' ? (360 * i) / count : 0)) * Math.PI) / 180;
          const offset = p.kind === 'fan' ? p.width * (i / (count - 1) - 0.5) : 0;
          const [x, y] = toWorld(p, 0, offset);
          this.follow(x, y, Math.cos(a), Math.sin(a), nm, p.nm ? -1 : waves.indexOf(nm), power, rgb, ray + i + 1);
        }
      }
      ray += count;
    }
  }

  private colour(nm: number, white: boolean): Rgb {
    const key = white ? -nm : nm;
    let c = this.colours.get(key);
    if (!c) this.colours.set(key, (c = white ? spectralRgb(nm) : laserRgb(nm)));
    return c;
  }

  /** Index of the glass at a point: the topmost body there, or 1 for air. */
  private indexAt(x: number, y: number): number {
    for (let i = this.solids.length - 1; i >= 0; i--) {
      const { p, cos, sin, n } = this.solids[i];
      const rx = x - p.x;
      const ry = y - p.y;
      if (insideGlass(p, rx * cos + ry * sin, ry * cos - rx * sin)) return n;
    }
    return 1;
  }

  private follow(x0: number, y0: number, dx0: number, dy0: number, nm: number, sample: number, power: number, rgb: Rgb, path0: number): void {
    const { stack, segments, hits, surfaces } = this;
    let top = 0;
    const push = (x: number, y: number, dx: number, dy: number, share: number, depth: number, path: number): void => {
      if (share <= 0) return;
      if (share < MIN_SHARE || depth > MAX_DEPTH) {
        this.dropped += share * power;
        return;
      }
      stack[top] = x;
      stack[top + 1] = y;
      stack[top + 2] = dx;
      stack[top + 3] = dy;
      stack[top + 4] = share;
      stack[top + 5] = depth;
      stack[top + 6] = path;
      top += 7;
    };
    this.emitted += power;
    push(x0, y0, dx0, dy0, 1, 0, Math.imul(path0, 0x9e3779b1));
    while (top > 0) {
      top -= 7;
      const ox = stack[top];
      const oy = stack[top + 1];
      const dx = stack[top + 2];
      const dy = stack[top + 3];
      const share = stack[top + 4];
      const depth = stack[top + 5];
      let t = Infinity;
      let at = -1;
      for (let i = 0; i < surfaces.length; i++) {
        const d = meet(surfaces[i], ox, oy, dx, dy);
        if (d < t) {
          t = d;
          at = i;
        }
      }
      // Equal paths mean the same surfaces in the same order, whatever the wavelength.
      const path = Math.imul(stack[top + 6] ^ (at + 2), 0x01000193);
      const x = ox + dx * (at < 0 ? ESCAPE : t);
      const y = oy + dy * (at < 0 ? ESCAPE : t);
      const o = segments.add();
      const seg = segments.data;
      seg[o] = ox;
      seg[o + 1] = oy;
      seg[o + 2] = x;
      seg[o + 3] = y;
      seg[o + 4] = share * power;
      seg[o + 5] = nm;
      seg[o + 6] = path;
      seg[o + 7] = sample;
      if (at < 0) {
        this.escaped += share * power;
        continue;
      }

      const s = surfaces[at];
      let nx: number;
      let ny: number;
      if (s.shape === 'line') {
        nx = -s.uy;
        ny = s.ux;
      } else if (s.shape === 'arc') {
        nx = x - s.x;
        ny = y - s.y;
      } else {
        const u = (x - s.x) * s.ux + (y - s.y) * s.uy;
        const v = -(x - s.x) * s.uy + (y - s.y) * s.ux;
        const gu = (1 + s.conic) * u - s.r;
        nx = gu * s.ux - v * s.uy;
        ny = gu * s.uy + v * s.ux;
      }
      // Point the normal along the ray.
      const length = Math.hypot(nx, ny) * (nx * dx + ny * dy < 0 ? -1 : 1);
      nx /= length;
      ny /= length;
      const cosI = Math.min(1, nx * dx + ny * dy);

      let n1 = 1;
      let n2 = 1;
      let cosT = cosI;
      let reflected = 0;
      let transmitted = 0;
      switch (s.action) {
        case 'glass':
          n1 = this.indexAt(x - nx * NUDGE, y - ny * NUDGE);
          n2 = this.indexAt(x + nx * NUDGE, y + ny * NUDGE);
          if (n1 === n2) {
            push(x, y, dx, dy, share, depth + 1, path);
            continue;
          }
          cosT = refractedCos(n1, n2, cosI);
          reflected = reflectance(n1, n2, cosI, cosT);
          transmitted = 1 - reflected;
          break;
        case 'mirror':
          reflected = 1;
          break;
        case 'splitter': {
          const { coat } = this.parts[s.part];
          reflected = coat === 'half' ? 0.5 : inBand(nm, coat) ? 1 : 0;
          transmitted = 1 - reflected;
          break;
        }
        case 'filter':
          transmitted = inBand(nm, this.parts[s.part].band) ? 1 : 0;
          break;
        case 'sensor': {
          const r = this.reading.get(s.part)!;
          const got = share * power;
          r.power += got;
          if (inBand(nm, 'red')) r.red += got;
          else if (inBand(nm, 'green')) r.green += got;
          else if (inBand(nm, 'blue')) r.blue += got;
          for (let i = 0; i < 3; i++) r.rgb[i] += got * rgb[i];
          break;
        }
      }
      this.absorbed += share * power * (1 - reflected - transmitted);

      const h = hits.add();
      const hit = hits.data;
      hit[h] = x;
      hit[h + 1] = y;
      hit[h + 2] = nx;
      hit[h + 3] = ny;
      hit[h + 4] = dx;
      hit[h + 5] = dy;
      hit[h + 6] = Math.acos(cosI);
      hit[h + 7] = transmitted > 0 ? Math.acos(Math.min(1, cosT)) : -1;
      hit[h + 8] = reflected;
      hit[h + 9] = transmitted;
      hit[h + 10] = n1;
      hit[h + 11] = n2;
      hit[h + 12] = share * power;
      hit[h + 13] = nm;
      hit[h + 14] = s.part;
      hit[h + 15] = cosT < 0 ? 1 : 0;

      push(x, y, dx - 2 * cosI * nx, dy - 2 * cosI * ny, share * reflected, depth + 1, path ^ 0x5bd1e995);
      if (transmitted > 0) {
        const eta = n1 / n2;
        const k = cosT - eta * cosI;
        push(x, y, eta * dx + k * nx, eta * dy + k * ny, share * transmitted, depth + 1, path);
      }
    }
  }

  private parts: readonly Part[] = [];
}

/** Floats per drawn line: x0, y0, x1, y1, r, g, b. */
export const LINE = 7;
const MAX_FILL = 32;

/**
 * Turns traced rays into lines to draw. Neighbouring wavelengths of a white beam that took the
 * same path are joined by lines in between, so a spectrum is a continuous band, not 32 stripes.
 */
export class BeamLines {
  data = new Float32Array(LINE * 4096);
  count = 0;
  private readonly laser = new Map<number, Rgb>();
  private readonly white = WAVELENGTHS.map(spectralRgb);
  /** Path to segment, for the wavelength before and the one being read. */
  private below = new Map<number, number>();
  private above = new Map<number, number>();

  /** `gap` is the largest distance between joining lines, in millimetres. */
  build(tracer: Tracer, gap: number): void {
    const { data: seg, count } = tracer.segments;
    const { white } = this;
    this.count = 0;
    this.below.clear();
    let last = -1;
    for (let start = 0, end = 0; start < count; start = end) {
      const sample = seg[start * SEG.size + SEG.sample];
      const nm = seg[start * SEG.size + SEG.nm];
      while (end < count && seg[end * SEG.size + SEG.sample] === sample && seg[end * SEG.size + SEG.nm] === nm) end++;
      if (sample <= 0) this.finish(seg, last);
      last = sample;
      if (sample < 0) {
        let rgb = this.laser.get(nm);
        if (!rgb) this.laser.set(nm, (rgb = laserRgb(nm)));
        for (let i = start * SEG.size; i < end * SEG.size; i += SEG.size) this.add(seg, i, i, 0, seg[i + SEG.power], rgb, rgb);
        continue;
      }
      // A sample shares half its light with each neighbour. Halves without a partner stay on its own line.
      for (let i = start * SEG.size; i < end * SEG.size; i += SEG.size) {
        const path = seg[i + SEG.path];
        this.above.set(path, i);
        const j = this.below.get(path);
        if (j === undefined) {
          this.add(seg, i, i, 0, seg[i + SEG.power] / 2, white[sample], white[sample]);
          continue;
        }
        this.below.delete(path);
        const apart = Math.max(
          Math.hypot(seg[i] - seg[j], seg[i + 1] - seg[j + 1]),
          Math.hypot(seg[i + 2] - seg[j + 2], seg[i + 3] - seg[j + 3]),
        );
        const lines = Math.max(1, Math.min(MAX_FILL, Math.ceil(apart / gap)));
        const power = (seg[i + SEG.power] + seg[j + SEG.power]) / 2 / lines;
        for (let k = 0; k < lines; k++) this.add(seg, j, i, (k + 0.5) / lines, power, white[sample - 1], white[sample]);
      }
      this.finish(seg, sample - 1);
      [this.below, this.above] = [this.above, this.below];
    }
    this.finish(seg, last);
  }

  /** Draws the other half of the lines that found no partner in the next wavelength. */
  private finish(seg: Float64Array, sample: number): void {
    for (const i of this.below.values()) this.add(seg, i, i, 0, seg[i + SEG.power] / 2, this.white[sample], this.white[sample]);
    this.below.clear();
  }

  private add(seg: Float64Array, a: number, b: number, f: number, power: number, ca: Rgb, cb: Rgb): void {
    if ((this.count + 1) * LINE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    const o = this.count++ * LINE;
    for (let i = 0; i < 4; i++) this.data[o + i] = seg[a + i] + f * (seg[b + i] - seg[a + i]);
    for (let i = 0; i < 3; i++) this.data[o + 4 + i] = power * (ca[i] + f * (cb[i] - ca[i]));
  }
}
