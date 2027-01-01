import { isChoice, KINDS, makePart, type Kind, type Part } from '../optics/parts';
import { tidy } from './bench';

const MAX_PARTS = 80;
const round = (v: number): number => Math.round(v * 100) / 100;

/** A bench as text for the address bar: base64url JSON holding only values that differ from the defaults. */
export const encodeBench = (parts: readonly Part[]): string => {
  const list = parts.map((p) => {
    const plain = makePart(p.id, p.kind);
    const values = KINDS[p.kind].fields.filter((f) => p[f.key] !== plain[f.key]).map((f) => [f.key, p[f.key]] as const);
    return [p.kind, round(p.x), round(p.y), round(p.rot), ...(values.length ? [Object.fromEntries(values)] : [])];
  });
  return btoa(JSON.stringify(list)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

/** Reads a shared bench. Returns null for anything that is not one; out-of-range values are pulled back. */
export const decodeBench = (text: string): Part[] | null => {
  try {
    const list: unknown = JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/')));
    if (!Array.isArray(list) || list.length > MAX_PARTS) return null;
    return list.map((item: unknown, i) => {
      if (!Array.isArray(item)) throw new Error('not a part');
      const [kind, x, y, rot, values = {}] = item as [Kind, number, number, number, Record<string, unknown>?];
      if (!Object.hasOwn(KINDS, kind) || ![x, y, rot].every(Number.isFinite)) throw new Error('bad part');
      const over: Record<string, unknown> = {};
      for (const f of KINDS[kind].fields) {
        const v = values[f.key];
        if (isChoice(f) ? f.options.some(([option]) => option === v) : Number.isFinite(v)) over[f.key] = v;
      }
      if (typeof over.rays === 'number') over.rays = Math.round(over.rays);
      return tidy(makePart(i + 1, kind, { ...over, x, y, rot }));
    });
  } catch {
    return null;
  }
};
