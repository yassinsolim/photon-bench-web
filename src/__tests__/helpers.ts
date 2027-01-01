import { HIT, SEG, Tracer } from '../optics/tracer';
import { place, type Placement } from '../presets';

export const trace = (list: readonly Placement[]): Tracer => {
  const t = new Tracer();
  t.trace(place(list));
  return t;
};
export type Row<T extends Record<string, number>> = Record<Exclude<keyof T, 'size'>, number>;
const rows = <T extends Record<string, number>>(data: Float64Array, count: number, fields: T): Row<T>[] =>
  Array.from({ length: count }, (_, i) =>
    Object.fromEntries(Object.entries(fields).filter(([k]) => k !== 'size').map(([k, at]) => [k, data[i * fields.size + at]])) as Row<T>);
export const hitsOf = (t: Tracer): Row<typeof HIT>[] => rows(t.hits.data, t.hits.count, HIT);
export const segmentsOf = (t: Tracer): Row<typeof SEG>[] => rows(t.segments.data, t.segments.count, SEG);

/** Where a segment, extended, crosses the line y = `y`. */
export const crossing = (s: Row<typeof SEG>, y = 0): number => s.x0 + ((y - s.y0) * (s.x1 - s.x0)) / (s.y1 - s.y0);
