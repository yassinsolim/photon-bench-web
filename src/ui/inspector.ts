import { isChoice, isGlass, KINDS, lensShape, type ChoiceField, type NumberField, type Part } from '../optics/parts';
import { lensFocalLength, refractiveIndex } from '../optics/physics';
import { cssColour, LAMBDA_MAX, LAMBDA_MIN } from '../optics/spectrum';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export interface InspectorActions {
  /** Live change while a slider moves. */
  change(patch: Partial<Part>): void;
  /** The change is final and becomes one undo step. */
  commit(): void;
  duplicate(): void;
  remove(): void;
}

const LINES = [['White', 0], ['Red', 640], ['Amber', 589], ['Green', 532], ['Cyan', 490], ['Blue', 450]] as const;
const spectrum = `linear-gradient(90deg, ${Array.from({ length: 19 }, (_, i) => cssColour(LAMBDA_MIN + ((LAMBDA_MAX - LAMBDA_MIN) * i) / 18)).join(', ')})`;

const factOf = (p: Part): string => {
  if (p.kind === 'convex' || p.kind === 'concave') {
    const { radius, centre } = lensShape(p);
    const f = lensFocalLength(refractiveIndex(p.glass, 550), radius, centre, p.kind === 'convex');
    return `Focal length ${f.toFixed(0)} mm at 550 nm`;
  }
  if (!isGlass(p.kind)) return '';
  const n = refractiveIndex(p.glass, 550);
  return `n = ${n.toFixed(4)} at 550 nm, critical angle ${((Math.asin(1 / n) * 180) / Math.PI).toFixed(1)}°`;
};

/** Settings of the selected part. Controls are rebuilt only when another part is selected, so dragging a slider is never interrupted. */
export class Inspector {
  private shown = '';
  private updates: ((p: Part) => void)[] = [];

  constructor(private readonly root: HTMLElement, private readonly actions: InspectorActions) {}

  show(part: Part | undefined, puzzle: boolean, title: string, note: string): void {
    const key = part ? `${part.id} ${part.kind} ${part.nm === 0} ${puzzle}` : `${title}${note}`;
    if (key !== this.shown) {
      this.shown = key;
      this.updates = [];
      this.root.replaceChildren(el('h2', { textContent: part ? KINDS[part.kind].name : title }));
      if (part) this.build(part, puzzle);
      else this.root.append(el('p', { textContent: note }));
    }
    if (part) for (const update of this.updates) update(part);
  }

  private build(part: Part, puzzle: boolean): void {
    if (part.fixed) {
      this.root.append(el('p', { textContent: 'Fixed in place for this puzzle.' }));
      return;
    }
    if (!puzzle) for (const f of KINDS[part.kind].fields) this.root.append(...(isChoice(f) ? [this.choice(f)] : f.key === 'nm' ? this.wavelength(f, part.nm > 0) : [this.slider(f)]));
    this.root.append(this.slider({ key: 'rot', label: 'Angle', min: -180, max: 180, step: 0.1, unit: '°' }));
    if (puzzle) return;
    const fact = el('p', { className: 'fact' });
    this.updates.push((p) => void (fact.textContent = factOf(p)));
    this.root.append(fact, el('div', { className: 'row' },
      el('button', { textContent: 'Duplicate', id: 'duplicate', title: 'Ctrl+D', onclick: () => this.actions.duplicate() }),
      el('button', { textContent: 'Delete', id: 'delete', title: 'Delete', onclick: () => this.actions.remove() })));
  }

  private slider(f: Omit<NumberField, 'key'> & { key: NumberField['key'] | 'rot' }): HTMLElement {
    const limits = { min: String(f.min), max: String(f.max), step: String(f.step) };
    const range = el('input', { type: 'range', ...limits });
    const box = el('input', { type: 'number', ...limits });
    range.dataset.field = f.key;
    range.setAttribute('aria-label', f.label);
    box.setAttribute('aria-label', `${f.label}${f.unit ? `, ${f.unit}` : ''}`);
    range.oninput = () => this.actions.change({ [f.key]: Number(range.value) });
    range.onchange = () => this.actions.commit();
    box.onchange = () => {
      if (Number.isFinite(box.valueAsNumber)) this.actions.change({ [f.key]: box.valueAsNumber });
      this.actions.commit();
    };
    this.updates.push((p) => {
      range.value = String(p[f.key]);
      if (document.activeElement !== box || Number(box.value) !== p[f.key]) box.value = String(Math.round(p[f.key] * 100) / 100);
    });
    if (f.key === 'nm') range.style.setProperty('--track', spectrum);
    return el('div', { className: 'field' }, el('span', { textContent: f.label }), el('span', { className: 'value' }, box, f.unit), range);
  }

  private choice(f: ChoiceField): HTMLElement {
    const select = el('select', {}, ...f.options.map(([value, text]) => el('option', { value, textContent: text })));
    select.dataset.field = f.key;
    select.onchange = () => {
      this.actions.change({ [f.key]: select.value });
      this.actions.commit();
    };
    this.updates.push((p) => void (select.value = p[f.key]));
    return el('label', { className: 'field' }, el('span', { textContent: f.label }), select);
  }

  private wavelength(f: NumberField, single: boolean): HTMLElement[] {
    const lines = LINES.map(([name, nm]) => {
      const b = el('button', { title: nm ? `${nm} nm` : '380 to 740 nm' }, el('i'), name);
      b.style.setProperty('--dot', nm ? cssColour(nm) : '#fff');
      b.onclick = () => {
        this.actions.change({ nm });
        this.actions.commit();
      };
      this.updates.push((p) => b.setAttribute('aria-pressed', String(p.nm === nm)));
      return b;
    });
    const row = el('div', { className: 'lines' }, ...lines);
    return single ? [row, this.slider(f)] : [row];
  }
}
