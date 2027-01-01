import { makePart, type Kind, type Part } from '../optics/parts';

/** Parts are placed inside this area, in millimetres from the middle of the bench. */
export const BENCH = { halfWidth: 600, halfHeight: 340 };

export type Placement = readonly [kind: Kind, x: number, y: number, rot: number, over?: Partial<Part>];

export const place = (list: readonly Placement[], fixed = false): Part[] =>
  list.map(([kind, x, y, rot, over], i) => makePart(i + 1, kind, { ...over, x, y, rot, fixed }));

export interface Preset { id: string; name: string; note: string; /** Exposure in stops, for benches that share one source between many rays. */ stops?: number; parts: readonly Placement[] }

export const PRESETS: readonly Preset[] = [
  {
    id: 'newton',
    name: "Newton's rainbow prisms",
    note: 'A flint prism fans white light into its spectrum. The lens turns the colours back together, and a second prism merges them into one white beam, which the sensor confirms.',
    parts: [
      ['laser', -493.28, 78.87, -67.72],
      ['prism', -400, -80, -33.1, { size: 100 }],
      ['convex', -13.58, -81.28, 0, { size: 210, radius: 200.95 }],
      ['prism', 402.4, -22.88, 35.08, { size: 100 }],
      ['sensor', 485, 180, 0, { size: 36, want: 'white', need: 0.4 }],
    ],
  },
  {
    id: 'lens',
    name: 'Lens caustic and colour fringes',
    stops: 1.6,
    note: 'Fifteen parallel white rays through one thick flint lens. Blue bends more, so it focuses closer to the lens than red. Rays near the rim cross earlier still: that is spherical aberration.',
    parts: [
      ['fan', -480, 0, 0, { rays: 15, width: 200 }],
      ['convex', -200, 0, 0, { glass: 'flint', size: 240, radius: 340 }],
    ],
  },
  {
    id: 'telescope',
    name: 'Parabolic Cassegrain telescope',
    stops: 1.4,
    note: 'The parabolic mirror sends parallel light towards its focus. A hyperbolic mirror folds it back through the hole to a second focus behind. Remove the small mirror and its stop to see the first focus.',
    parts: [
      ['fan', -520, 0, 0, { rays: 20, width: 280 }],
      ['stop', -24, 0, 0, { size: 64 }],
      ['parabola', 10, 0, 180, { size: 60, focal: 101.33, conic: -2.351 }],
      ['parabola', 330, 0, 180, { size: 300, focal: 400, hole: 44 }],
      ['sensor', 405, 0, 0, { size: 30 }],
    ],
  },
  {
    id: 'guide',
    name: 'Total reflection light guide',
    note: 'The laser meets the glass wall beyond the critical angle, so every bounce reflects all of it: 12 bounces and no loss through the walls. Only the two end faces lose a little.',
    parts: [
      ['laser', -248.24, -135.79, 53, { nm: 532 }],
      ['fiber', 0, 0, 0, { size: 300, sweep: 45, width: 24 }],
    ],
  },
  {
    id: 'mach-zehnder',
    name: 'Mach-Zehnder beam splitters',
    note: 'Two 50/50 splitters divide a beam over two arms and mix it again. This bench traces rays, not waves, so both outputs get half the light whatever the arm lengths. Interference is not simulated.',
    parts: [
      ['laser', -460, 150, 0, { nm: 633 }],
      ['splitter', -200, 150, 45],
      ['mirror', -200, -130, 45, { size: 90 }],
      ['mirror', 200, 150, 45, { size: 90 }],
      ['splitter', 200, -130, 45],
      ['sensor', 440, -130, 0],
      ['sensor', 200, -290, 0],
    ],
  },
  {
    id: 'blank',
    name: 'Blank bench',
    note: 'An empty bench. Click a part in the list to add it, or drag it into place.',
    parts: [],
  },
];
