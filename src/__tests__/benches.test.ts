import { describe, expect, it } from 'vitest';
import { distanceTo, isGlass, KINDS, type Part } from '../optics/parts';
import { HIT, MAX_DEPTH, Tracer } from '../optics/tracer';
import { BENCH, place, PRESETS } from '../presets';
import { isLit, isSolved, PUZZLES, solutionOf, startOf } from '../puzzles';
import { crossing, hitsOf, segmentsOf, trace } from './helpers';

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const run = (parts: readonly Part[]): Tracer => {
  const t = new Tracer();
  t.trace(parts);
  return t;
};
const onBench = (p: Part): boolean => Math.abs(p.x) <= BENCH.halfWidth && Math.abs(p.y) <= BENCH.halfHeight;

describe('sandbox benches', () => {
  it('has six, all on the bench, conserving energy', () => {
    expect(PRESETS).toHaveLength(6);
    for (const p of PRESETS) {
      const parts = place(p.parts);
      expect(parts.every(onBench)).toBe(true);
      const t = run(parts);
      expect(t.absorbed + t.escaped + t.dropped).toBeCloseTo(t.emitted, 9);
      expect(t.segments.count > 0).toBe(p.id !== 'blank');
    }
  });

  it('Newton: all 32 wavelengths separate, then meet again as white', () => {
    const t = trace(preset('newton').parts);
    const spread = segmentsOf(t).filter((s) => s.power > 0.5 / 32 && s.x0 < -300 && s.x1 > -100).map((s) => s.y1);
    expect(spread).toHaveLength(32);
    expect(Math.max(...spread) - Math.min(...spread)).toBeGreaterThan(60);
    expect(isLit(place(preset('newton').parts)[4], t.readings[0])).toBe(true);
    const leaving = segmentsOf(t).filter((s) => s.x0 > 400 && s.y1 > 150 && s.y0 < 0 && s.power > 0.3 / 32);
    expect(leaving).toHaveLength(32);
    for (const y of [-20, 150]) {
      const x = leaving.map((s) => crossing(s, y));
      expect(Math.max(...x) - Math.min(...x)).toBeLessThan(3);
    }
    const arrived = hitsOf(t).filter((h) => h.part === 4 && h.power > 0.2 / 32);
    expect(new Set(arrived.map((h) => h.nm)).size).toBe(32);
  });

  it('lens: blue crosses the axis before red', () => {
    const inner = segmentsOf(trace(preset('lens').parts)).filter((s) => s.x0 > -200 && s.x1 > 300 && s.power > 0.7 / 480 && Math.abs(s.y0) > 10 && Math.abs(s.y0) < 35);
    const mean = (from: number, to: number): number => {
      const x = inner.filter((s) => s.nm >= from && s.nm < to).map((s) => crossing(s));
      return x.reduce((a, b) => a + b) / x.length;
    };
    expect(mean(420, 480)).toBeLessThan(mean(620, 700) - 8);
  });

  it('telescope: everything that passes the stop reaches the final focus', () => {
    const t = trace(preset('telescope').parts);
    expect(t.escaped).toBe(0);
    expect(t.readings[0].power).toBeCloseTo(0.8, 9);
    const last = segmentsOf(t).filter((s) => s.x0 < 30 && s.x1 > 380);
    for (const s of last) expect(crossing(s)).toBeCloseTo(390, 0);
  });

  it('light guide: 12 total reflections and nothing through the walls', () => {
    const main = hitsOf(trace(preset('guide').parts)).filter((h) => h.power > 0.5);
    expect(main.filter((h) => h.total)).toHaveLength(12);
    // The only surfaces that pass light are the two ends.
    expect(main.filter((h) => h.transmitted > 0)).toHaveLength(2);
    expect(main.filter((h) => h.total).every((h) => h.transmitted === 0 && h.reflected === 1)).toBe(true);
    expect(main.length).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('Mach-Zehnder: each output gets half', () => {
    for (const r of trace(preset('mach-zehnder').parts).readings) expect(r.power).toBeCloseTo(0.5, 9);
  });
});

describe('puzzles', () => {
  it('has eight', () => expect(PUZZLES).toHaveLength(8));

  describe.each(PUZZLES.map((p, i) => [i + 1, p.name, p] as const))('%i. %s', (_, __, puzzle) => {
    const check = (parts: Part[]): boolean => isSolved(parts, run(parts).readings);

    it('starts unsolved, with every part free-standing on the bench', () => {
      const start = startOf(puzzle);
      expect(check(start)).toBe(false);
      expect(start.every(onBench)).toBe(true);
      for (const a of start) for (const b of start) if (a !== b && !a.fixed) expect(distanceTo(b, a.x, a.y)).toBeGreaterThan(40);
    });

    it('is completed by its reference solution', () => expect(check(solutionOf(puzzle))).toBe(true));

    it('allows for an unsteady hand', () => {
      const free = solutionOf(puzzle).flatMap((p, i) => (p.fixed ? [] : [i]));
      for (const i of free)
        for (const [dx, dy, turn] of [[4, 0, 0], [-4, 0, 0], [0, 4, 0], [0, -4, 0], [0, 0, 0.5], [0, 0, -0.5]]) {
          const parts = solutionOf(puzzle);
          parts[i] = { ...parts[i], x: parts[i].x + dx, y: parts[i].y + dy, rot: parts[i].rot + turn };
          expect(check(parts), `part ${i} moved by ${dx}, ${dy}, ${turn}`).toBe(true);
        }
    });

    it('needs the optics: it fails when any useful part is taken away', () => {
      const all = solutionOf(puzzle);
      const decoys = all.filter((p) => !p.fixed && !run(all).hits.data.subarray(0, run(all).hits.count * HIT.size).some((v, k) => k % HIT.size === HIT.part && all[v] === p));
      for (const p of all) if (!p.fixed && !decoys.includes(p)) expect(check(all.filter((q) => q !== p))).toBe(false);
      expect(decoys.length).toBeLessThan(all.filter((p) => !p.fixed).length);
    });
  });

  it('uses prisms, lenses, mirrors, splitters and filters', () => {
    const used = new Set(PUZZLES.flatMap((p) => p.kit.map(([kind]) => kind)));
    expect([...used].some(isGlass)).toBe(true);
    for (const kind of ['prism', 'rprism', 'convex', 'mirror', 'splitter', 'filter'] as const) expect(used.has(kind), KINDS[kind].name).toBe(true);
  });
});
