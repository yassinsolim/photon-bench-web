import { isChoice, KINDS, makePart, type Kind, type Part } from '../optics/parts';
import { BENCH } from '../presets';

const HISTORY = 200;
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
/** Turns any angle into -180 up to 180. */
export const wrapAngle = (deg: number): number => deg - 360 * Math.ceil((deg - 180) / 360);

/** Pulls every value of a part back into its allowed range. */
export const tidy = (p: Part): Part => {
  const out = { ...p, x: clamp(p.x, -BENCH.halfWidth, BENCH.halfWidth), y: clamp(p.y, -BENCH.halfHeight, BENCH.halfHeight), rot: wrapAngle(p.rot) };
  for (const f of KINDS[p.kind].fields) if (!isChoice(f) && !(f.key === 'nm' && p.nm === 0)) out[f.key] = clamp(out[f.key], f.min, f.max);
  return out;
};

/** The parts on a bench with selection and undo. Parts are never changed in place, so history keeps plain lists. */
export class Bench {
  parts: readonly Part[];
  selected: number | null = null;
  private past: (readonly Part[])[] = [];
  private future: (readonly Part[])[] = [];
  private saved: readonly Part[];

  /** In a puzzle the kit is given: parts can only be moved and turned. */
  constructor(parts: readonly Part[], readonly puzzle = false) {
    this.parts = this.saved = parts;
  }

  get selection(): Part | undefined {
    return this.parts.find((p) => p.id === this.selected);
  }

  /** Changes a part without an undo step. Call `commit` when the gesture ends. */
  change(id: number, patch: Partial<Part>): void {
    this.parts = this.parts.map((p) => (p.id === id && !p.fixed ? tidy({ ...p, ...patch }) : p));
  }

  /** Ends a gesture. Returns whether anything changed. */
  commit(): boolean {
    if (this.parts === this.saved || JSON.stringify(this.parts) === JSON.stringify(this.saved)) return false;
    this.past.push(this.saved);
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
    this.saved = this.parts;
    return true;
  }

  add(kind: Kind, over: Partial<Part>): Part {
    const part = tidy(makePart(1 + Math.max(0, ...this.parts.map((p) => p.id)), kind, over));
    this.parts = [...this.parts, part];
    this.selected = part.id;
    return part;
  }

  remove(id: number): void {
    if (this.puzzle) return;
    this.parts = this.parts.filter((p) => p.id !== id);
    if (this.selected === id) this.selected = null;
  }

  /** Scales a part. Curvature scales along, so the shape stays the same. */
  scale(id: number, factor: number): void {
    const p = this.parts.find((q) => q.id === id);
    if (!p || this.puzzle) return;
    const patch: Partial<Part> = {};
    for (const key of ['size', 'radius', 'focal', 'hole'] as const) if (KINDS[p.kind].fields.some((f) => f.key === key)) patch[key] = Math.round(p[key] * factor * 10) / 10;
    if (p.kind === 'fan') patch.width = Math.round(p.width * factor * 10) / 10;
    this.change(id, patch);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  undo(): void {
    this.step(this.past, this.future);
  }
  redo(): void {
    this.step(this.future, this.past);
  }
  private step(from: (readonly Part[])[], to: (readonly Part[])[]): void {
    const next = from.pop();
    if (!next) return;
    to.push(this.saved);
    this.parts = this.saved = next;
    if (!this.selection) this.selected = null;
  }
}
