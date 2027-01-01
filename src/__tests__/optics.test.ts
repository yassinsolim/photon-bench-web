import { describe, expect, it } from 'vitest';
import { lensShape, makePart, toWorld } from '../optics/parts';
import { GLASSES, lensFocalLength, reflectance, refractedCos, refractiveIndex, type Glass } from '../optics/physics';
import { laserRgb, SAMPLES, spectralRgb, WAVELENGTHS } from '../optics/spectrum';
import { BeamLines, LINE, MAX_DEPTH, Tracer } from '../optics/tracer';
import { place, type Placement } from '../presets';
import { crossing, hitsOf, segmentsOf, trace } from './helpers';

const DEG = Math.PI / 180;
const ALL = Object.keys(GLASSES) as Glass[];

describe('refraction and reflection', () => {
  it.each(ALL)('obeys Snell’s law at every traced %s surface', (glass) => {
    for (let rot = 0; rot < 360; rot += 7) {
      const hits = hitsOf(trace([['laser', -300, 5, 0], ['prism', 0, 0, rot, { glass }]])).filter((h) => h.transmitted > 0);
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) expect(h.n1 * Math.sin(h.angleI)).toBeCloseTo(h.n2 * Math.sin(h.angleT), 9);
    }
  });

  it('sends the refracted ray where Snell’s law says', () => {
    const n = refractiveIndex('crown', 550);
    const t = trace([['laser', -200, -100, 30, { nm: 550 }], ['rprism', 0, 0, 0, { size: 300 }]]);
    const inside = segmentsOf(t)[1];
    // The strongest branch is traced first, so take the one entering the left face.
    const entry = hitsOf(t)[0];
    const refracted = segmentsOf(t).find((s) => Math.abs(s.x0 - entry.x) < 1e-9 && s.x1 > s.x0 + 1)!;
    expect(inside).toBeDefined();
    expect(Math.atan2(refracted.y1 - refracted.y0, refracted.x1 - refracted.x0)).toBeCloseTo(Math.asin(Math.sin(30 * DEG) / n), 9);
  });

  it.each(ALL)('reflects everything in %s beyond the critical angle and not before', (glass) => {
    const n = refractiveIndex(glass, 589);
    const critical = Math.asin(1 / n);
    expect(refractedCos(n, 1, Math.cos(critical + 1e-6))).toBe(-1);
    expect(refractedCos(n, 1, Math.cos(critical - 1e-6))).toBeGreaterThan(0);
    for (const h of hitsOf(trace([['star', 10, 5, 0, { nm: 589, rays: 48 }], ['prism', 0, 0, 0, { glass, size: 300 }]])).filter((r) => r.n1 > 1))
      expect(h.total === 1).toBe(h.angleI > critical);
  });

  it('matches the Fresnel equations at known angles', () => {
    expect(reflectance(1, 1.5, 1, 1)).toBeCloseTo(0.04, 12);
    // At Brewster's angle p light is not reflected, which leaves half of Rs.
    const b = Math.atan(1.5);
    const cosT = refractedCos(1, 1.5, Math.cos(b));
    expect(reflectance(1, 1.5, Math.cos(b), cosT)).toBeCloseTo(Math.sin(b - Math.acos(cosT)) ** 2 / 2, 12);
    expect(reflectance(1, 1.5, 1e-9, refractedCos(1, 1.5, 1e-9))).toBeCloseTo(1, 6);
  });

  it('conserves energy at each surface and over the whole bench', () => {
    const t = trace([
      ['laser', -400, 0, 3], ['star', 0, -200, 0], ['fan', -400, 100, -4],
      ['prism', -150, 0, 20], ['convex', 0, 60, 10, { glass: 'diamond' }], ['concave', 120, 0, 0], ['splitter', 220, 0, 40],
      ['filter', 300, 0, 0], ['mirror', 380, 0, 80], ['fiber', 0, 200, 0], ['sensor', 200, -150, 0], ['parabola', 450, 0, 180],
    ]);
    for (const h of hitsOf(t).filter((r) => r.n1 !== r.n2)) expect(h.reflected + h.transmitted).toBeCloseTo(1, 12);
    expect(t.emitted).toBeCloseTo(3, 9);
    expect(t.absorbed + t.escaped + t.dropped).toBeCloseTo(t.emitted, 9);
    expect(t.dropped).toBeLessThan(0.1 * t.emitted);
  });

  it('keeps the medium right where two glass bodies overlap', () => {
    const t = trace([['laser', -200, 20, 0, { nm: 550 }], ['rprism', 0, 0, 0, { size: 200 }], ['rprism', 20, 0, 0, { size: 200 }]]);
    const first = hitsOf(t).filter((h) => h.power > 0.5);
    expect(first[0].n1).toBe(1);
    // The second body has the same index, so its hidden face does nothing.
    expect(first.every((h) => h.n1 !== h.n2)).toBe(true);
  });

  it('stops a trapped ray after the last allowed bounce', () => {
    const t = trace([['laser', 0, 0, 90, { nm: 550 }], ['mirror', 0, 100, 90], ['mirror', 0, -100, 90]]);
    expect(t.hits.count).toBe(MAX_DEPTH + 1);
    expect(t.dropped).toBeCloseTo(1, 12);
  });
});

describe('dispersion and colour', () => {
  it.each(ALL)('bends violet more than red in %s', (glass) => {
    const n = WAVELENGTHS.map((nm) => refractiveIndex(glass, nm));
    for (let i = 1; i < n.length; i++) expect(n[i]).toBeLessThan(n[i - 1]);
  });

  it('reproduces catalogue indices and Abbe numbers', () => {
    const known: Record<Glass, [number, number]> = { crown: [1.5168, 64.17], flint: [1.7847, 25.76], diamond: [2.4175, 55.3], water: [1.333, 55.74] };
    for (const g of ALL) {
      const d = refractiveIndex(g, 587.56);
      expect(d).toBeCloseTo(known[g][0], 3);
      expect((d - 1) / (refractiveIndex(g, 486.13) - refractiveIndex(g, 656.27))).toBeCloseTo(known[g][1], 0);
    }
  });

  it('adds all samples, and red, green and blue lasers, to white', () => {
    for (let c = 0; c < 3; c++) expect(WAVELENGTHS.reduce((a, nm) => a + spectralRgb(nm)[c], 0) / SAMPLES).toBeCloseTo(1, 12);
    const mix = [640, 532, 450].map(laserRgb).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
    for (const v of mix) expect(Math.abs(v - 1)).toBeLessThan(0.1);
  });

  it('gives each wavelength the expected hue', () => {
    const top = (nm: number): number => laserRgb(nm).indexOf(1);
    expect([450, 532, 640].map(top)).toEqual([2, 1, 0]);
    const [r, g, b] = laserRgb(589);
    expect(r).toBe(1);
    expect(g).toBeGreaterThan(0.2);
    expect(b).toBe(0);
  });

  it('spreads a spectrum in wavelength order', () => {
    const t = trace([['laser', -480, -200, 0], ['prism', -150, -180, 34]]);
    const x = WAVELENGTHS.map((nm) => crossing(segmentsOf(t).find((s) => s.nm === nm && s.power > 0.5 / SAMPLES && s.y1 > 400)!, 240));
    for (let i = 1; i < x.length; i++) expect(x[i]).toBeGreaterThan(x[i - 1]);
    expect(x[SAMPLES - 1] - x[0]).toBeGreaterThan(80);
  });
});

describe('focusing', () => {
  /** Where a ray `height` above the axis crosses it again. */
  const focus = (list: Placement, height: number, nm: number): number =>
    crossing(segmentsOf(trace([['laser', -300, height, 0, { nm }], list])).filter((s) => s.power > 0.7).at(-1)!);

  it.each(ALL)('focuses near the axis at the thick-lens focal length in %s', (glass) => {
    const p = makePart(1, 'convex', { glass, size: 120, radius: 400 });
    const n = refractiveIndex(glass, 550);
    const { centre: d } = lensShape(p);
    const f = lensFocalLength(n, 400, d, true);
    // Distance from the back face is f (1 - (n - 1) d / (n R)).
    const back = f * (1 - ((n - 1) * d) / (n * 400));
    const t = segmentsOf(trace([['laser', -300, 0.5, 0, { nm: 550 }], ['convex', 0, 0, 0, { glass, size: 120, radius: 400 }]]));
    const out = t.filter((s) => s.x0 > 0 && s.x1 > 300).sort((a, b) => b.power - a.power)[0];
    expect(crossing(out) - d / 2).toBeCloseTo(back, 1);
  });

  it('diverges behind a concave lens', () => {
    const f = lensFocalLength(refractiveIndex('crown', 550), 400, 3, false);
    expect(f).toBeLessThan(0);
    expect(focus(['concave', 0, 0, 0, { radius: 400 }], 1, 550) / f).toBeCloseTo(1, 1);
  });

  it('focuses blue before red, and rim rays before axis rays', () => {
    const lens: Placement = ['convex', 0, 0, 0, { glass: 'flint', size: 240, radius: 340 }];
    expect(focus(lens, 20, 450)).toBeLessThan(focus(lens, 20, 650) - 5);
    expect(focus(lens, 90, 550)).toBeLessThan(focus(lens, 10, 550) - 5);
  });

  it('sends every ray of a parabolic mirror through one point, unlike a sphere', () => {
    const at = (conic: number): number[] =>
      segmentsOf(trace([['fan', -400, 0, 0, { nm: 550, rays: 20, width: 260 }], ['parabola', 200, 0, 180, { size: 300, focal: 250, conic }]]))
        .filter((s) => s.x1 < s.x0).map((s) => crossing(s));
    for (const x of at(-1)) expect(x).toBeCloseTo(-50, 8);
    const sphere = at(0);
    expect(Math.max(...sphere) - Math.min(...sphere)).toBeGreaterThan(5);
  });

  it('turns and moves with the part', () => {
    const p = makePart(1, 'parabola', { x: 30, y: -20, rot: 217, focal: 250 });
    const t = new Tracer();
    const [fx, fy] = toWorld(p, 250, 0);
    const start = toWorld(p, 500, 40);
    t.trace([makePart(2, 'laser', { x: start[0], y: start[1], rot: 217 + 180, nm: 550 }), p]);
    const s = segmentsOf(t)[1];
    expect(Math.abs((s.x1 - s.x0) * (fy - s.y0) - (s.y1 - s.y0) * (fx - s.x0)) / Math.hypot(s.x1 - s.x0, s.y1 - s.y0)).toBeLessThan(1e-8);
  });
});

describe('coatings and apertures', () => {
  it('splits by half, by colour, and blocks', () => {
    const power = (list: Placement): number[] => {
      const t = new Tracer();
      t.trace(place([['laser', -200, 0, 0], list, ['sensor', 200, 0, 0], ['sensor', 0, -200, 0]]));
      return t.readings.map((r) => r.power);
    };
    expect(power(['splitter', 0, 0, 45])).toEqual([expect.closeTo(0.5, 9), expect.closeTo(0.5, 9)]);
    expect(power(['splitter', 0, 0, 45, { coat: 'red' }])).toEqual([expect.closeTo(19 / 32, 9), expect.closeTo(13 / 32, 9)]);
    expect(power(['filter', 0, 0, 0, { band: 'green' }])[0]).toBeCloseTo(7 / 32, 9);
    expect(power(['stop', 0, 0, 0])[0]).toBe(0);
    expect(power(['slit', 0, 0, 0])[0]).toBeCloseTo(1, 9);
    expect(power(['slit', 0, 30, 0])[0]).toBe(0);
  });
});

describe('drawn beams', () => {
  it('carry the same light as the traced rays, with no gaps in a spectrum', () => {
    const t = trace([['laser', -480, -200, 0], ['prism', -150, -180, 34], ['laser', -400, 250, 0, { nm: 532 }]]);
    const lines = new BeamLines();
    lines.build(t, 1);
    const drawn = [0, 0, 0];
    for (let i = 0; i < lines.count; i++) for (let c = 0; c < 3; c++) drawn[c] += lines.data[i * LINE + 4 + c];
    const traced = [0, 0, 0];
    for (const s of segmentsOf(t)) {
      const rgb = s.sample < 0 ? laserRgb(s.nm) : spectralRgb(s.nm);
      for (let c = 0; c < 3; c++) traced[c] += s.power * rgb[c];
    }
    for (let c = 0; c < 3; c++) expect(Math.abs(drawn[c] / traced[c] - 1)).toBeLessThan(0.02);
    expect(lines.count).toBeGreaterThan(t.segments.count * 2);
  });
});
