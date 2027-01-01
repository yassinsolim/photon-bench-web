import type { Part, Want } from '../optics/parts';
import type { Reading } from '../optics/tracer';
import { place, type Placement } from '../presets';

export interface Puzzle {
  name: string;
  goal: string;
  hint: string;
  /** Parts the player cannot move. */
  fixed: readonly Placement[];
  /** Parts the player gets, where they belong in the reference solution. They start along the bottom. */
  kit: readonly Placement[];
}

const slab = { size: 40 } as const;

export const PUZZLES: readonly Puzzle[] = [
  {
    name: 'First reflection',
    goal: 'Turn the red beam down onto the sensor.',
    hint: 'A mirror at 45° turns a beam by 90°. Put it where the beam passes above the sensor.',
    fixed: [['laser', -420, -160, 0, { nm: 640 }], ['sensor', 150, 180, 0, { ...slab, want: 'red', need: 0.9 }]],
    kit: [['mirror', 150, -160, 135, { size: 110 }]],
  },
  {
    name: 'Over the wall',
    goal: 'Carry the green beam over the wall. The prism can do a mirror’s job.',
    hint: 'Inside the prism the long face reflects everything, because 45° is past the critical angle of crown glass. Turn the beam up with the prism, then right with the mirror.',
    fixed: [
      ['laser', -500, 160, 0, { nm: 532 }],
      ['stop', 150, 100, 0, { size: 400 }],
      ['sensor', 420, -200, 0, { ...slab, want: 'green', need: 0.85 }],
    ],
    kit: [['rprism', -100, 160, 90, { size: 90 }], ['mirror', -100, -200, 45, { size: 110 }]],
  },
  {
    name: 'Only red',
    goal: 'The sensor accepts red and nothing else. The laser is white.',
    hint: 'A filter keeps one band and absorbs the rest. Send the beam to the sensor first, then put the right filter in its way.',
    fixed: [['laser', -460, -160, 0], ['sensor', 240, 190, 0, { ...slab, want: 'red', need: 0.3 }]],
    kit: [['mirror', 240, -160, 135, { size: 110 }], ['filter', 240, 20, 90, { band: 'red' }], ['filter', 480, 300, 90, { band: 'green' }]],
  },
  {
    name: 'Two at once',
    goal: 'One green beam, two sensors. Light both at the same time.',
    hint: 'The beam splitter reflects half and passes half. Use it for the upper sensor and the mirror for the lower one.',
    fixed: [
      ['laser', -480, 0, 0, { nm: 532 }],
      ['sensor', -100, -240, 0, { ...slab, want: 'green', need: 0.45 }],
      ['sensor', 260, 220, 0, { ...slab, want: 'green', need: 0.45 }],
    ],
    kit: [['splitter', -100, 0, 45], ['mirror', 260, 0, 135, { size: 110 }]],
  },
  {
    name: 'Split the rainbow',
    goal: 'Bend white light so that blue and red each land on their own sensor.',
    hint: 'Put the prism in the beam with its tip up, turned about 35° clockwise. Near that angle the spectrum hardly moves as you turn it, so adjust its position last.',
    fixed: [
      ['laser', -480, -200, 0],
      ['sensor', 6, 240, 0, { size: 34, want: 'blue', need: 0.1 }],
      ['sensor', 72, 240, 0, { size: 26, want: 'red', need: 0.2 }],
    ],
    kit: [['prism', -150, -180, 34]],
  },
  {
    name: 'Mix white',
    goal: 'Merge the red, green and blue beams into white on one sensor.',
    hint: 'A coated splitter reflects one colour and lets the others through. Put each one where its own beam crosses the blue beam.',
    fixed: [
      ['laser', -500, 0, 0, { nm: 450 }],
      ['laser', -160, -260, 90, { nm: 532 }],
      ['laser', 130, -260, 90, { nm: 640 }],
      ['sensor', 440, 0, 0, { ...slab, want: 'white', need: 0.9 }],
    ],
    kit: [['splitter', -160, 0, 135, { coat: 'green' }], ['splitter', 130, 0, 135, { coat: 'red' }]],
  },
  {
    name: 'Through the slit',
    goal: 'Squeeze a wide beam through the narrow slit to the sensor behind it.',
    hint: 'The lens brings the rays together about 400 mm behind it. Measure that distance along the beam, around the mirror, to the slit.',
    fixed: [
      ['fan', -500, -160, 0, { nm: 532, rays: 9, width: 110 }],
      ['slit', 200, 100, 90, { size: 300, width: 20 }],
      ['sensor', 200, 150, 0, { ...slab, want: 'green', need: 0.8 }],
    ],
    kit: [['convex', 60, -160, 0, { size: 150, radius: 415 }], ['mirror', 200, -160, 135, { size: 150 }]],
  },
  {
    name: 'Four colours',
    goal: 'One white beam, four sensors: white, red, blue and green, all at once.',
    hint: 'Work along the beam: take half for the white sensor, then reflect red down and blue up. What is left still holds some amber, so filter it before the green sensor.',
    fixed: [
      ['laser', -520, 0, 0],
      ['sensor', -340, -240, 0, { ...slab, want: 'white', need: 0.45 }],
      ['sensor', -120, 220, 0, { ...slab, want: 'red', need: 0.18 }],
      ['sensor', 100, -240, 0, { ...slab, want: 'blue', need: 0.15 }],
      ['sensor', 440, 0, 0, { ...slab, want: 'green', need: 0.1 }],
    ],
    kit: [
      ['splitter', -340, 0, 45],
      ['splitter', -120, 0, 135, { coat: 'red' }],
      ['splitter', 100, 0, 45, { coat: 'blue' }],
      ['filter', 270, 0, 0, { band: 'green' }],
    ],
  },
];

/** The bench as the player finds it: kit parts unturned, side by side along the bottom. */
export const startOf = (puzzle: Puzzle): Part[] => {
  const waiting = puzzle.kit.map(([kind, , , , over], i): Placement => [kind, (i - (puzzle.kit.length - 1) / 2) * 190 - 260, 285, 0, over]);
  return [...place(puzzle.fixed, true), ...place(waiting)].map((p, i) => ({ ...p, id: i + 1 }));
};

/** The reference solution, with the same ids as `startOf`. */
export const solutionOf = (puzzle: Puzzle): Part[] =>
  [...place(puzzle.fixed, true), ...place(puzzle.kit)].map((p, i) => ({ ...p, id: i + 1 }));

/** Useful light on a sensor: for white the weakest of its red, green and blue, otherwise the power in its band. */
export const usefulPower = (want: Want, r: Reading): number =>
  want === 'any' ? r.power : want === 'white' ? Math.min(...r.rgb) : r[want];

/** A sensor is lit when it gets enough of its colour and no more than a trace of any other. */
export const isLit = (p: Part, r: Reading): boolean => {
  const useful = usefulPower(p.want, r);
  if (useful < p.need) return false;
  if (p.want === 'any') return true;
  return p.want === 'white' ? useful >= 0.6 * Math.max(...r.rgb) : useful >= 0.9 * r.power;
};

export const isSolved = (parts: readonly Part[], readings: readonly Reading[]): boolean =>
  readings.length > 0 && readings.every((r) => isLit(parts[r.part], r));
