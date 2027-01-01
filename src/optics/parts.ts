import { GLASSES, type Glass } from './physics';
import type { Band } from './spectrum';

export type Kind =
  | 'laser' | 'fan' | 'star'
  | 'prism' | 'rprism' | 'convex' | 'concave' | 'fiber'
  | 'mirror' | 'parabola' | 'splitter' | 'filter'
  | 'stop' | 'slit' | 'sensor';

export type Coat = 'half' | Band;
export type Want = 'any' | 'white' | Band;

/**
 * One component on the bench. Lengths are millimetres and `rot` is degrees clockwise.
 * Every part carries every field. `KINDS[kind].fields` says which ones it uses.
 */
export interface Part {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  rot: number;
  /** Puzzle parts the player cannot move. */
  fixed: boolean;
  /** Prism side, lens, mirror or plate height, fibre bend radius, sensor diameter. */
  size: number;
  /** Radius of curvature of both lens faces. */
  radius: number;
  glass: Glass;
  /** Wavelength, or 0 for white. */
  nm: number;
  rays: number;
  /** Beam width of a ray fan, thickness of a fibre, opening of a slit. */
  width: number;
  focal: number;
  /** Conic constant of a curved mirror: 0 sphere, -1 parabola, below -1 hyperbola. */
  conic: number;
  hole: number;
  sweep: number;
  coat: Coat;
  band: Band;
  want: Want;
  /** Power a sensor needs, as a share of one beam. */
  need: number;
}

type Key<T> = { [K in keyof Part]: Part[K] extends T ? K : never }[keyof Part];
export type NumberKey = Exclude<Key<number>, 'id' | 'x' | 'y' | 'rot'>;
export type ChoiceKey = 'glass' | 'coat' | 'band' | 'want';
export interface NumberField { key: NumberKey; label: string; min: number; max: number; step: number; unit: string }
export interface ChoiceField { key: ChoiceKey; label: string; options: readonly (readonly [string, string])[] }
export type Field = NumberField | ChoiceField;
export const isChoice = (f: Field): f is ChoiceField => 'options' in f;

const mm = (key: NumberKey, label: string, min: number, max: number, step = 1): NumberField => ({ key, label, min, max, step, unit: 'mm' });
const NM: NumberField = { key: 'nm', label: 'Wavelength', min: 380, max: 740, step: 1, unit: 'nm' };
const GLASS: ChoiceField = { key: 'glass', label: 'Material', options: Object.entries(GLASSES).map(([k, g]) => [k, g.name] as const) };
const BAND_NAMES = [['red', 'Red'], ['green', 'Green'], ['blue', 'Blue']] as const;

export const KINDS: Record<Kind, { name: string; fields: readonly Field[] }> = {
  laser: { name: 'Laser', fields: [NM] },
  fan: { name: 'Parallel ray fan', fields: [NM, { key: 'rays', label: 'Rays', min: 5, max: 21, step: 1, unit: '' }, mm('width', 'Width', 20, 400)] },
  star: { name: 'Point star', fields: [NM, { key: 'rays', label: 'Rays', min: 5, max: 48, step: 1, unit: '' }] },
  prism: { name: 'Equilateral prism', fields: [GLASS, mm('size', 'Side', 40, 320)] },
  rprism: { name: 'Right-angle prism', fields: [GLASS, mm('size', 'Leg', 40, 320)] },
  convex: { name: 'Converging lens', fields: [GLASS, mm('size', 'Height', 40, 320), mm('radius', 'Face radius', 60, 900)] },
  concave: { name: 'Diverging lens', fields: [GLASS, mm('size', 'Height', 40, 320), mm('radius', 'Face radius', 60, 900)] },
  fiber: {
    name: 'Light guide',
    fields: [GLASS, mm('size', 'Bend radius', 80, 400), mm('width', 'Thickness', 10, 60), { key: 'sweep', label: 'Bend', min: 10, max: 90, step: 1, unit: '°' }],
  },
  mirror: { name: 'Flat mirror', fields: [mm('size', 'Length', 30, 400)] },
  parabola: {
    name: 'Curved mirror',
    fields: [mm('size', 'Height', 30, 400), mm('focal', 'Focal length', 30, 600), { key: 'conic', label: 'Conic constant', min: -6, max: 0, step: 0.01, unit: '' }, mm('hole', 'Centre hole', 0, 120)],
  },
  splitter: {
    name: 'Beam splitter',
    fields: [{ key: 'coat', label: 'Coating', options: [['half', '50/50 neutral'], ['red', 'Reflects red'], ['green', 'Reflects green'], ['blue', 'Reflects blue']] }, mm('size', 'Length', 30, 320)],
  },
  filter: { name: 'Colour filter', fields: [{ key: 'band', label: 'Passes', options: BAND_NAMES }, mm('size', 'Length', 30, 320)] },
  stop: { name: 'Beam stop', fields: [mm('size', 'Length', 20, 600)] },
  slit: { name: 'Aperture slit', fields: [mm('size', 'Length', 40, 600), mm('width', 'Opening', 2, 120)] },
  sensor: {
    name: 'Light sensor',
    fields: [mm('size', 'Diameter', 16, 80), { key: 'want', label: 'Target', options: [['any', 'Any light'], ['white', 'White'], ...BAND_NAMES] }, { key: 'need', label: 'Needs', min: 0.05, max: 1, step: 0.05, unit: '' }],
  },
};

const BASE: Omit<Part, 'id' | 'kind'> = {
  x: 0, y: 0, rot: 0, fixed: false, size: 120, radius: 200, glass: 'crown', nm: 0, rays: 15, width: 120,
  focal: 200, conic: -1, hole: 0, sweep: 50, coat: 'half', band: 'red', want: 'any', need: 0.2,
};
const DEFAULTS: Partial<Record<Kind, Partial<Part>>> = {
  star: { rays: 24 },
  prism: { glass: 'flint' },
  rprism: { size: 90 },
  convex: { size: 140 },
  concave: { size: 120 },
  fiber: { size: 260, width: 26 },
  parabola: { size: 220 },
  splitter: { size: 90 },
  filter: { size: 80 },
  stop: { size: 100 },
  slit: { size: 180, width: 20 },
  sensor: { size: 36 },
};

export const makePart = (id: number, kind: Kind, over: Partial<Part> = {}): Part => ({ ...BASE, ...DEFAULTS[kind], ...over, id, kind });

/** Only bodies of glass bend light. Everything else is a thin surface. */
export const isGlass = (kind: Kind): boolean => kind === 'prism' || kind === 'rprism' || kind === 'convex' || kind === 'concave' || kind === 'fiber';
export const isSource = (kind: Kind): boolean => kind === 'laser' || kind === 'fan' || kind === 'star';

const LENS_RIM = 3;

export interface LensShape { half: number; radius: number; sag: number; centre: number }
/** A face cannot curve more than a half circle, so very tall lenses get a larger radius. */
export const lensShape = (p: Part): LensShape => {
  const half = p.size / 2;
  const radius = Math.max(p.radius, half * 1.02);
  const sag = radius - Math.sqrt(radius * radius - half * half);
  return { half, radius, sag, centre: p.kind === 'convex' ? LENS_RIM + 2 * sag : LENS_RIM };
};

/** Corners of a prism. The right-angle prism turns about the middle of its long face. */
export const prismCorners = (p: Part): readonly (readonly [number, number])[] => {
  const s = p.size;
  return p.kind === 'prism'
    ? [[0, -s / Math.sqrt(3)], [s / 2, s / (2 * Math.sqrt(3))], [-s / 2, s / (2 * Math.sqrt(3))]]
    : [[-s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]];
};

/** Centre of the first bend of a light guide. The second bend is its mirror image through the origin. */
export const fiberCentre = (p: Part): readonly [number, number] => {
  const a = (p.sweep * Math.PI) / 180;
  return [-p.size * Math.sin(a), p.size * Math.cos(a)];
};

/** Is a point, in the part's own coordinates, inside its glass? */
export const insideGlass = (p: Part, x: number, y: number): boolean => {
  switch (p.kind) {
    case 'prism':
    case 'rprism': {
      const c = prismCorners(p);
      for (let i = 0; i < 3; i++) {
        const a = c[i];
        const b = c[(i + 1) % 3];
        if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
      }
      return true;
    }
    case 'convex': {
      const { half, radius, centre } = lensShape(p);
      const c = radius - centre / 2;
      return Math.abs(y) <= half && Math.hypot(Math.abs(x) + c, y) <= radius;
    }
    case 'concave': {
      const { half, radius, sag, centre } = lensShape(p);
      const c = radius + centre / 2;
      return Math.abs(y) <= half && Math.abs(x) <= sag + centre / 2 && Math.hypot(Math.abs(x) - c, y) >= radius;
    }
    case 'fiber': {
      const [cx, cy] = fiberCentre(p);
      const half = (p.sweep * Math.PI) / 360;
      for (const s of [1, -1]) {
        const dx = s * x - cx;
        const dy = s * y - cy;
        const r = Math.hypot(dx, dy);
        // The bend starts straight above its centre and turns clockwise by `sweep`.
        const along = dx * Math.sin(half) - dy * Math.cos(half);
        if (Math.abs(r - p.size) <= p.width / 2 && along >= r * (Math.cos(half) - 1e-12)) return true;
      }
      return false;
    }
    default:
      return false;
  }
};

/** Cross-sections of a glass body as [ax, ay, bx, by]; drawn as a strip they fill the whole shape. */
export const glassStrip = (p: Part): number[][] => {
  const steps = 40;
  if (p.kind === 'prism' || p.kind === 'rprism') {
    const [a, b, c] = prismCorners(p);
    return [[...a, ...a], [...c, ...b]];
  }
  if (p.kind === 'fiber') {
    const [cx, cy] = fiberCentre(p);
    const sweep = (p.sweep * Math.PI) / 180;
    const out: number[][] = [];
    for (let i = 0; i <= 2 * steps; i++) {
      const s = i <= steps ? 1 : -1;
      const a = sweep * (i <= steps ? i / steps : (2 * steps - i) / steps);
      const nx = Math.sin(a);
      const ny = -Math.cos(a);
      const mx = s * (cx + p.size * nx);
      const my = s * (cy + p.size * ny);
      out.push([mx + (nx * p.width) / 2, my + (ny * p.width) / 2, mx - (nx * p.width) / 2, my - (ny * p.width) / 2]);
    }
    return out;
  }
  const { half, radius, sag, centre } = lensShape(p);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const y = half * ((2 * i) / steps - 1);
    const depth = radius - Math.sqrt(radius * radius - y * y);
    const x = p.kind === 'convex' ? centre / 2 - depth : centre / 2 + depth;
    return [-Math.min(x, sag + centre), y, Math.min(x, sag + centre), y];
  });
};

/** Depth of a curved mirror at height `v`. */
export const conicDepth = (p: Part, v: number): number => {
  const r = 2 * p.focal;
  return (v * v) / (r + Math.sqrt(Math.max(0, r * r - (1 + p.conic) * v * v)));
};

/** A sphere cannot be taller than its diameter. */
export const conicHalf = (p: Part): number => (p.conic > -1 ? Math.min(p.size / 2, (2 * p.focal * 0.98) / Math.sqrt(1 + p.conic)) : p.size / 2);

/** Open or closed outlines in the part's own coordinates, for drawing and picking. */
export const outlines = (p: Part): number[][][] => {
  const h = p.size / 2;
  if (isGlass(p.kind)) {
    const strip = glassStrip(p);
    return [[...strip.map((s) => [s[0], s[1]]), ...strip.reverse().map((s) => [s[2], s[3]])]];
  }
  switch (p.kind) {
    case 'parabola': {
      const top = conicHalf(p);
      const from = Math.min(p.hole / 2, top);
      const curve = (a: number, b: number): number[][] =>
        Array.from({ length: 33 }, (_, i) => a + ((b - a) * i) / 32).map((v) => [conicDepth(p, v), v]);
      return from > 0 ? [curve(-top, -from), curve(from, top)] : [curve(-top, top)];
    }
    case 'slit': {
      const gap = Math.min(p.width / 2, h);
      return [[[0, -h], [0, -gap]], [[0, gap], [0, h]]];
    }
    case 'sensor':
      return [Array.from({ length: 33 }, (_, i) => [h * Math.cos((i * Math.PI) / 16), h * Math.sin((i * Math.PI) / 16)])];
    case 'laser':
      return [[[0, -13], [-74, -13], [-74, 13], [0, 13], [0, -13]]];
    case 'fan': {
      const w = p.width / 2 + 10;
      return [[[0, -w], [-40, -w], [-40, w], [0, w], [0, -w]]];
    }
    case 'star':
      return [Array.from({ length: 17 }, (_, i) => [12 * Math.cos((i * Math.PI) / 8), 12 * Math.sin((i * Math.PI) / 8)])];
    default:
      return [[[0, -h], [0, h]]];
  }
};

export const toWorld = (p: Part, x: number, y: number): [number, number] => {
  const a = (p.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p.x + x * c - y * s, p.y + x * s + y * c];
};
export const toLocal = (p: Part, x: number, y: number): [number, number] => {
  const a = (p.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [(x - p.x) * c + (y - p.y) * s, -(x - p.x) * s + (y - p.y) * c];
};

/** Distance from a bench point to a part, 0 inside its body. */
export const distanceTo = (p: Part, wx: number, wy: number): number => {
  const [x, y] = toLocal(p, wx, wy);
  if (insideGlass(p, x, y)) return 0;
  if (p.kind === 'laser' && x <= 0 && x >= -74 && Math.abs(y) <= 13) return 0;
  if (p.kind === 'fan' && x <= 0 && x >= -40 && Math.abs(y) <= p.width / 2 + 10) return 0;
  if (p.kind === 'star' && Math.hypot(x, y) <= 12) return 0;
  if (p.kind === 'sensor' && Math.hypot(x, y) <= p.size / 2) return 0;
  let best = Infinity;
  for (const line of outlines(p))
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1];
      const ex = line[i][0] - ax;
      const ey = line[i][1] - ay;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(x - ax - u * ex, y - ay - u * ey));
    }
  return best;
};
