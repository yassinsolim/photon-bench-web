import { describe, expect, it } from 'vitest';
import { Bench, wrapAngle } from '../bench/bench';
import { decodeBench, encodeBench } from '../bench/share';
import { KINDS, makePart, type Kind } from '../optics/parts';
import { probeAt, probePart } from '../optics/probe';
import { Tracer } from '../optics/tracer';
import { BENCH, place, PRESETS } from '../presets';
import { PUZZLES, startOf } from '../puzzles';
import { trace } from './helpers';

const encode = (value: unknown): string => btoa(JSON.stringify(value));

describe('share links', () => {
  it('bring back every demo and one of each part', () => {
    const all = (Object.keys(KINDS) as Kind[]).map((kind, i) => makePart(i + 1, kind, { x: i * 10, y: -i, rot: i * 11 }));
    for (const parts of [...PRESETS.map((p) => place(p.parts)), all]) {
      const back = decodeBench(encodeBench(parts))!;
      expect(back).toHaveLength(parts.length);
      const light = [parts, back].map((list) => {
        const t = new Tracer();
        t.trace(list);
        return [t.segments.count, t.emitted, ...t.readings.map((r) => r.power)];
      });
      light[1].forEach((v, i) => expect(v).toBeCloseTo(light[0][i], 6));
    }
  });

  it('refuse anything that is not a bench', () => {
    for (const bad of ['', '%%%', 'e30', encode({}), encode(['x']), encode([['constructor', 0, 0, 0]]), encode([['prism', null, 0, 0]]), encode(Array(81).fill(['prism', 0, 0, 0]))]) expect(decodeBench(bad)).toBeNull();
  });

  it('pull wild values back into range', () => {
    const [p, s] = decodeBench(encode([['prism', 1e9, -1e9, 725, { size: 1e6, glass: 'butter', id: 99, fixed: true }], ['star', 0, 0, 0, { rays: 1e9, nm: 5000 }]]))!;
    expect(p).toMatchObject({ x: BENCH.halfWidth, y: -BENCH.halfHeight, rot: 5, size: 320, glass: 'flint', fixed: false, id: 1 });
    expect(s).toMatchObject({ rays: 48, nm: 740 });
  });
});

describe('bench editing', () => {
  it('makes one undo step per gesture', () => {
    const b = new Bench(place(PRESETS[0].parts));
    const before = b.parts;
    for (let i = 0; i < 20; i++) b.change(2, { x: i });
    expect(b.commit()).toBe(true);
    b.undo();
    expect(b.parts).toBe(before);
    b.redo();
    expect(b.parts[1].x).toBe(19);
    expect(b.canRedo).toBe(false);
  });

  it('does not record a gesture that ends where it began', () => {
    const b = new Bench(place(PRESETS[0].parts));
    const x = b.parts[0].x;
    b.change(1, { x: 7 });
    b.change(1, { x });
    expect(b.commit()).toBe(false);
    expect(b.canUndo).toBe(false);
  });

  it('keeps fixed parts and puzzle kits as they are', () => {
    const b = new Bench(startOf(PUZZLES[0]), true);
    const before = b.parts;
    b.change(1, { x: 0 });
    b.remove(3);
    b.scale(3, 2);
    expect(b.parts).toEqual(before);
  });

  it('scales a lens without changing its shape', () => {
    const b = new Bench([makePart(1, 'convex', { size: 100, radius: 200 })]);
    b.scale(1, 1.5);
    expect(b.parts[0]).toMatchObject({ size: 150, radius: 300 });
  });

  it('wraps angles', () => expect([190, -190, 180, -180, 720].map(wrapAngle)).toEqual([-170, 170, 180, 180, 0]));
});

describe('telemetry', () => {
  const t = trace([['laser', -200, 0, 0, { nm: 550 }], ['rprism', 0, 0, 0, { size: 100 }]]);

  it('reads the surface under the pointer', () => {
    const p = probeAt(t, -48, 2, 10)!;
    expect(p).toMatchObject({ nm: 550, waves: 1, power: 1 });
    expect(p.surface).toMatchObject({ part: 1, n1: 1, total: false });
    expect(p.surface!.angleI).toBeCloseTo(0, 9);
  });

  it('reads a beam in flight, and nothing in the dark', () => {
    const p = probeAt(t, -120, 3, 10)!;
    expect(p.surface).toBeUndefined();
    expect(p.y).toBeCloseTo(0, 9);
    expect(probeAt(t, -120, 60, 10)).toBeNull();
  });

  it('reports total reflection on the long face', () => {
    expect(probeAt(t, 0, 0, 5)!.surface).toMatchObject({ total: true, reflected: 1, transmitted: 0 });
  });

  it('adds up a white beam and names its most visible wavelength', () => {
    const p = probePart(trace([['laser', -200, 0, 0], ['stop', 0, 0, 0]]), 1)!;
    expect(p.waves).toBe(32);
    expect(p.power).toBeCloseTo(1, 9);
    expect(Math.abs(p.nm - 555)).toBeLessThan(12);
  });
});
