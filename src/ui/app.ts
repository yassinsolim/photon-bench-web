import { Bench, wrapAngle } from '../bench/bench';
import { decodeBench, encodeBench } from '../bench/share';
import { distanceTo, isGlass, KINDS, outlines, type Kind, type Part } from '../optics/parts';
import { GLASSES } from '../optics/physics';
import { probeAt, probePart, type Probe } from '../optics/probe';
import { cssColour } from '../optics/spectrum';
import { BeamLines, Tracer } from '../optics/tracer';
import { place, PRESETS, type Preset } from '../presets';
import { isLit, isSolved, PUZZLES, solutionOf, startOf, usefulPower } from '../puzzles';
import { PLATE, Renderer, type View } from '../renderer/renderer';
import { drawGhost, drawPart, drawProbe, drawSelection, inPart, knobAt, ringRadius, WANT_CSS, type SensorState } from './draw';
import { el, Inspector } from './inspector';
import { Sound } from './sound';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const on = (id: string, run: () => void): void => $(id).addEventListener('click', run);

const PALETTE: readonly (readonly [string, readonly (readonly [Kind, string, Partial<Part>])[]])[] = [
  ['Light sources', [['laser', 'White laser', {}], ['laser', 'Colour laser', { nm: 532 }], ['fan', 'Ray fan', {}], ['star', 'Point star', {}]]],
  ['Glass', [['prism', 'Equilateral prism', {}], ['rprism', 'Right-angle prism', {}], ['convex', 'Converging lens', {}], ['concave', 'Diverging lens', {}], ['fiber', 'Light guide', {}]]],
  ['Mirrors and coatings', [['mirror', 'Flat mirror', {}], ['parabola', 'Curved mirror', {}], ['splitter', 'Beam splitter', {}], ['filter', 'Colour filter', {}]]],
  ['Stops and sensors', [['stop', 'Beam stop', {}], ['slit', 'Aperture slit', {}], ['sensor', 'Light sensor', {}]]],
];
const STORE = 'photon-bench';
const SNAP_MM = 12.5;
const MIN_SCALE = 0.15;
const MAX_SCALE = 12;

const readSolved = (): Set<number> => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((n) => Number.isInteger(n) && n >= 0 && n < PUZZLES.length) : []);
  } catch {
    return new Set();
  }
};

type Gesture =
  | { kind: 'move'; id: number; dx: number; dy: number }
  | { kind: 'turn'; id: number; offset: number }
  | { kind: 'pan'; x: number; y: number };

export class App {
  sandbox = new Bench([]);
  bench = this.sandbox;
  readonly tracer = new Tracer();
  view: View = { scale: 1, x: 0, y: 0 };
  level = 0;

  private readonly lines = new BeamLines();
  private readonly light = $<HTMLCanvasElement>('light');
  private readonly canvas = $<HTMLCanvasElement>('bench');
  private readonly ctx = this.canvas.getContext('2d')!;
  private renderer = new Renderer(this.light);
  private readonly sound = new Sound();
  private readonly solved = readSolved();
  private readonly inspector: Inspector;
  private preset: Preset | undefined;
  private hinting = false;
  private complete = false;
  private lit = new Set<number>();
  private ghosts: Part[] = [];
  private exposure = 1;
  private ratio = 1;
  private fitted = true;
  private gesture: Gesture | undefined;
  private pointer: { x: number; y: number } | undefined;
  private traced: readonly Part[] | undefined;
  private gap = 0;
  private traceMs = 0;
  private frame = 0;
  private messageTimer = 0;
  private scaleTimer = 0;

  constructor() {
    this.inspector = new Inspector($('inspector'), {
      change: (patch) => {
        if (this.bench.selected !== null) this.bench.change(this.bench.selected, patch);
        this.draw();
      },
      commit: () => this.commit(),
      duplicate: () => this.duplicate(),
      remove: () => this.remove(),
    });
    this.buildLists();
    this.bindTools();
    this.bindPointer();
    this.bindKeys();
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.light.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.light.addEventListener('webglcontextrestored', () => {
      this.renderer = new Renderer(this.light);
      this.traced = undefined;
      this.draw();
    });
    window.addEventListener('hashchange', () => this.openHash());
    this.resize();
    this.openHash();
    // Canvas text uses the web font only once it has loaded.
    void document.fonts.ready.then(() => this.draw());
  }

  // Opening benches

  private openHash(): void {
    const [, key, value] = /^#(demo|puzzle|s)=(.+)$/.exec(location.hash) ?? [];
    if (key === 'puzzle') {
      const n = Number(value) - 1;
      this.openLevel(Number.isInteger(n) && this.unlocked(n) ? n : this.nextLevel());
      return;
    }
    if (key === 's') {
      const parts = decodeBench(value);
      if (parts) {
        this.openSandbox(new Bench(parts));
        return;
      }
      this.say('This link does not hold a valid bench.');
    }
    this.openPreset(PRESETS.find((p) => key === 'demo' && p.id === value) ?? PRESETS[0]);
  }

  openPreset(preset: Preset): void {
    this.openSandbox(new Bench(place(preset.parts)), preset);
  }

  private openSandbox(bench: Bench, preset?: Preset): void {
    this.sandbox = bench;
    this.preset = preset;
    this.expose(preset?.stops ?? 0);
    this.show(bench);
  }

  openLevel(n: number): void {
    this.level = n;
    this.hinting = false;
    this.expose(0);
    this.show(new Bench(startOf(PUZZLES[n]), true));
  }

  private show(bench: Bench): void {
    this.bench = bench;
    this.gesture = undefined;
    this.pointer = undefined;
    this.complete = false;
    this.lit.clear();
    this.ghosts = bench.puzzle ? solutionOf(PUZZLES[this.level]).filter((p) => !p.fixed) : [];
    $('sandbox').hidden = bench.puzzle;
    $('puzzles').hidden = !bench.puzzle;
    this.fit();
    this.refresh();
  }

  private unlocked(n: number): boolean {
    return n >= 0 && n < PUZZLES.length && (n === 0 || this.solved.has(n - 1) || this.solved.has(n));
  }
  private nextLevel(): number {
    const n = PUZZLES.findIndex((_, i) => !this.solved.has(i));
    return n < 0 ? 0 : n;
  }

  // Changes

  /** Ends a gesture: one undo step, and the address bar follows. */
  private commit(): void {
    if (this.bench.commit() && !this.bench.puzzle) this.preset = undefined;
    this.refresh();
  }

  private duplicate(): void {
    const p = this.bench.selection;
    if (!p || this.bench.puzzle) return;
    const { id: _, kind, ...rest } = p;
    this.bench.add(kind, { ...rest, x: p.x + 50, y: p.y + 50 });
    this.commit();
  }

  private remove(): void {
    if (this.bench.selected === null) return;
    this.bench.remove(this.bench.selected);
    this.commit();
  }

  private history(way: 'undo' | 'redo'): void {
    this.bench[way]();
    if (!this.bench.puzzle) this.preset = undefined;
    this.refresh();
  }

  /** Updates everything around the canvas, then draws. */
  private refresh(): void {
    const { bench, level, solved } = this;
    $<HTMLButtonElement>('undo').disabled = !bench.canUndo;
    $<HTMLButtonElement>('redo').disabled = !bench.canRedo;
    $('mode-sandbox').setAttribute('aria-pressed', String(!bench.puzzle));
    $('mode-puzzles').setAttribute('aria-pressed', String(bench.puzzle));
    for (const b of $('presets').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.preset === this.preset?.id));
    history.replaceState(null, '', bench.puzzle ? `#puzzle=${level + 1}` : this.preset ? `#demo=${this.preset.id}` : `#s=${encodeBench(bench.parts)}`);
    if (bench.puzzle) {
      const puzzle = PUZZLES[level];
      [...$('levels').children].forEach((node, i) => {
        const b = node as HTMLButtonElement;
        b.disabled = !this.unlocked(i);
        b.dataset.solved = String(solved.has(i));
        b.setAttribute('aria-pressed', String(i === level));
        b.lastElementChild!.textContent = solved.has(i) ? 'Solved' : b.disabled ? 'Locked' : '';
      });
      $('level-name').textContent = `${level + 1}. ${puzzle.name}`;
      $('level-goal').textContent = puzzle.goal;
      $('hint').setAttribute('aria-pressed', String(this.hinting));
      $('hint').textContent = this.hinting ? 'Hide hint' : 'Show hint';
      $('hint-text').hidden = !this.hinting;
      $('hint-text').textContent = puzzle.hint;
    }
    this.draw();
  }

  // Drawing

  draw(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private sensor(r: { part: number }): SensorState {
    const reading = this.tracer.readings.find((q) => q.part === r.part)!;
    const p = this.bench.parts[r.part];
    return { fill: usefulPower(p.want, reading) / p.need, lit: isLit(p, reading) };
  }

  private render(): void {
    const { bench, tracer, view, ratio } = this;
    const gap = Renderer.gapFor(view, ratio);
    const moved = this.traced !== bench.parts;
    if (moved) {
      const start = performance.now();
      tracer.trace(bench.parts);
      this.traceMs = performance.now() - start;
      this.traced = bench.parts;
      this.renderer.setGlass(bench.parts);
    }
    if (moved || gap !== this.gap) {
      this.gap = gap;
      this.lines.build(tracer, gap);
      this.renderer.setBeams(this.lines);
    }
    if (bench.puzzle) this.checkPuzzle(moved);
    this.renderer.render(view, ratio, this.exposure);
    const probe = this.probe();
    this.drawOverlay(this.ctx, probe);
    this.showProbe(probe);
    const selected = bench.selection;
    this.inspector.show(selected, bench.puzzle, bench.puzzle ? 'Your parts' : (this.preset?.name ?? 'Your bench'),
      bench.puzzle ? 'Drag a part into the beam. Turn it with the white knob; hold Shift for steps of 5°.' : (this.preset?.note ?? 'Select a part to change it. Scroll over a selected part to resize it.'));
    $('stats').textContent = `${tracer.segments.count.toLocaleString('en')} ${tracer.segments.count === 1 ? 'ray' : 'rays'}, traced in ${this.traceMs.toFixed(1)} ms`;
  }

  private drawOverlay(c: CanvasRenderingContext2D, probe: Probe | null, plain = false): void {
    const { bench, view, ratio } = this;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!plain) c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.hinting && bench.puzzle) for (const g of this.ghosts) drawGhost(c, view, g);
    bench.parts.forEach((p, i) => inPart(c, view, p, () => drawPart(c, p, p.kind === 'sensor' ? this.sensor({ part: i }) : undefined)));
    if (plain) return;
    if (bench.selection) drawSelection(c, view, bench.selection, this.gesture?.kind === 'turn');
    if (probe) drawProbe(c, view, probe);
  }

  /** Light under the pointer, otherwise the brightest light on the selected part. */
  private probe(): Probe | null {
    const { pointer, view, tracer, bench } = this;
    const under = pointer && !this.gesture ? probeAt(tracer, (pointer.x - view.x) / view.scale, (pointer.y - view.y) / view.scale, 14 / view.scale) : null;
    return under ?? (bench.selected === null ? null : probePart(tracer, bench.parts.findIndex((p) => p.id === bench.selected)));
  }

  private showProbe(probe: Probe | null): void {
    const where = $('probe-where');
    const list = $('probe');
    if (!probe) {
      where.textContent = 'Point at a beam, or select a part with light on it.';
      list.replaceChildren();
      return;
    }
    const deg = (rad: number): string => `${((rad * 180) / Math.PI).toFixed(2)}°`;
    const percent = (v: number): string => `${(v * 100).toFixed(1)}%`;
    const rows: [string, string, string?][] = [];
    const s = probe.surface;
    if (s) {
      const part = this.bench.parts[s.part];
      const medium = (n: number): string => (n === 1 ? 'air' : isGlass(part.kind) ? GLASSES[part.glass].name : 'glass');
      where.textContent = s.n1 === s.n2 ? KINDS[part.kind].name : `${KINDS[part.kind].name}, ${medium(s.n1)} to ${medium(s.n2)}`;
      rows.push(['Incident angle θi', deg(s.angleI), 'incident']);
      if (s.n1 !== s.n2) {
        rows.push(['Refracted angle θt', s.total ? 'none' : deg(s.angleT), 'refracted']);
        rows.push(['Index n1, n2', `${s.n1.toFixed(4)}, ${s.n2.toFixed(4)}`]);
      }
      rows.push(['Reflected R', percent(s.reflected), 'reflected'], ['Transmitted T', percent(s.transmitted), 'transmitted']);
      if (s.n1 !== s.n2) rows.push(['Total reflection', s.total ? 'Yes' : 'No', 'tir']);
    } else where.textContent = 'Beam in flight';
    rows.push([probe.waves > 1 ? 'Dominant wavelength' : 'Wavelength', `${probe.nm.toFixed(0)} nm`, 'nm']);
    if (probe.waves > 1) rows.push(['Wavelengths here', String(probe.waves)]);
    rows.push(['Beam power', percent(probe.power), 'power']);
    list.replaceChildren(...rows.flatMap(([name, value, id]) => {
      const dd = el('dd', { textContent: value });
      if (id) dd.dataset.probe = id;
      if (id === 'nm') dd.style.setProperty('--dot', cssColour(probe.nm));
      return [el('dt', { textContent: name }), dd];
    }));
  }

  private checkPuzzle(moved: boolean): void {
    const { bench, tracer } = this;
    if (!moved) return;
    $('targets').replaceChildren(...tracer.readings.map((r) => {
      const p = bench.parts[r.part];
      const { fill, lit } = this.sensor(r);
      const meter = el('meter', { max: 1, value: Math.min(1, fill) });
      const name = KINDS.sensor.fields.flatMap((f) => ('options' in f ? f.options : [])).find(([v]) => v === p.want)![1];
      const item = el('li', {}, el('span', { textContent: name }), meter, el('b', { textContent: lit ? 'Lit' : fill >= 1 ? 'Mixed' : `${Math.floor(fill * 100)}%` }));
      meter.setAttribute('aria-label', `${name} sensor`);
      item.style.setProperty('--dot', WANT_CSS[p.want]);
      return item;
    }));
    const now = new Set(tracer.readings.filter((r) => isLit(bench.parts[r.part], r)).map((r) => r.part));
    const complete = isSolved(bench.parts, tracer.readings);
    if (complete && !this.complete) {
      this.sound.solved();
      this.solved.add(this.level);
      try {
        localStorage.setItem(STORE, JSON.stringify([...this.solved]));
      } catch {
        this.say('Your browser does not allow saving progress.');
      }
      this.showWin();
      this.refresh();
    } else if ([...now].some((p) => !this.lit.has(p))) this.sound.lock();
    if (!complete) $('win').replaceChildren();
    this.complete = complete;
    this.lit = now;
  }

  private showWin(): void {
    const last = this.level === PUZZLES.length - 1;
    const next = el('button', { id: 'next', textContent: last ? 'Open the sandbox' : 'Next level' });
    next.onclick = () => (last ? this.openPreset(PRESETS[0]) : this.openLevel(this.level + 1));
    $('win').replaceChildren(el('span', { textContent: last && this.solved.size === PUZZLES.length ? 'All eight levels solved.' : `Level ${this.level + 1} solved.` }), next);
  }

  private say(text: string): void {
    $('message').textContent = text;
    clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => ($('message').textContent = ''), 4000);
  }

  // View

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.ratio = Math.min(2, devicePixelRatio || 1);
    for (const c of [this.light, this.canvas]) {
      c.width = Math.round(w * this.ratio);
      c.height = Math.round(h * this.ratio);
    }
    if (this.fitted) this.fit();
    this.draw();
  }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.view = { scale: Math.max(MIN_SCALE, Math.min(w / (2 * PLATE[0] + 24), h / (2 * PLATE[1] + 24))), x: w / 2, y: h / 2 };
    this.fitted = true;
    this.draw();
  }

  private zoom(factor: number, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2): void {
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.view.scale * factor));
    const k = scale / this.view.scale;
    this.view = { scale, x: x - (x - this.view.x) * k, y: y - (y - this.view.y) * k };
    this.fitted = false;
    this.draw();
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + x * this.view.scale + this.view.x, y: box.top + y * this.view.scale + this.view.y };
  }
  private toBench(e: { clientX: number; clientY: number }): { px: number; py: number; x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    return { px, py, x: (px - this.view.x) / this.view.scale, y: (py - this.view.y) / this.view.scale };
  }

  knob(): { x: number; y: number } | null {
    const p = this.bench.selection;
    if (!p) return null;
    const [x, y] = knobAt(p, this.view);
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + x, y: box.top + y };
  }

  // Input

  private bindPointer(): void {
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      canvas.setPointerCapture(e.pointerId);
      const { px, py, x, y } = this.toBench(e);
      const reach = e.pointerType === 'touch' ? 20 : 9;
      const { bench, view } = this;
      const turn = (p: Part): void => {
        this.gesture = { kind: 'turn', id: p.id, offset: p.rot - (Math.atan2(y - p.y, x - p.x) * 180) / Math.PI };
      };
      const selected = bench.selection;
      if (selected && !selected.fixed) {
        const [kx, ky] = knobAt(selected, view);
        if (Math.hypot(px - kx, py - ky) < reach + 6) return turn(selected), this.draw();
      }
      let hit: Part | undefined;
      let best = reach / view.scale;
      for (const p of bench.parts) {
        const d = distanceTo(p, x, y);
        // On a tie the part drawn last, on top, wins.
        if (d <= best) {
          best = d;
          hit = p;
        }
      }
      if (hit) {
        bench.selected = hit.id;
        if (!hit.fixed) this.gesture = { kind: 'move', id: hit.id, dx: hit.x - x, dy: hit.y - y };
      } else if (selected && !selected.fixed && Math.abs(Math.hypot(x - selected.x, y - selected.y) * view.scale - ringRadius(selected, view)) < reach) {
        turn(selected);
      } else {
        bench.selected = null;
        this.gesture = { kind: 'pan', x: px - view.x, y: py - view.y };
      }
      this.draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!e.isPrimary) return;
      const { px, py, x, y } = this.toBench(e);
      this.pointer = { x: px, y: py };
      const g = this.gesture;
      if (g?.kind === 'pan') {
        this.view = { ...this.view, x: px - g.x, y: py - g.y };
        this.fitted = false;
      } else if (g?.kind === 'move') {
        const snap = (v: number): number => (e.shiftKey ? Math.round(v / SNAP_MM) * SNAP_MM : Math.round(v * 10) / 10);
        this.bench.change(g.id, { x: snap(x + g.dx), y: snap(y + g.dy) });
      } else if (g?.kind === 'turn') {
        const p = this.bench.selection;
        if (p) {
          const rot = g.offset + (Math.atan2(y - p.y, x - p.x) * 180) / Math.PI;
          this.bench.change(g.id, { rot: wrapAngle(e.shiftKey ? Math.round(rot / 5) * 5 : Math.round(rot * 10) / 10) });
        }
      }
      canvas.style.cursor = g ? 'grabbing' : this.hovering(px, py, x, y) ? 'grab' : 'default';
      this.draw();
    });
    const end = (): void => {
      if (!this.gesture) return;
      this.gesture = undefined;
      this.commit();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', () => {
      this.pointer = undefined;
      this.draw();
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { px, py, x, y } = this.toBench(e);
      const factor = Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0012);
      const p = this.bench.selection;
      if (!p || this.bench.puzzle || distanceTo(p, x, y) > 10 / this.view.scale) return this.zoom(factor, px, py);
      this.bench.scale(p.id, factor);
      clearTimeout(this.scaleTimer);
      this.scaleTimer = window.setTimeout(() => this.commit(), 300);
      this.draw();
    }, { passive: false });
  }

  private hovering(px: number, py: number, x: number, y: number): boolean {
    const p = this.bench.selection;
    if (p && !p.fixed) {
      const [kx, ky] = knobAt(p, this.view);
      if (Math.hypot(px - kx, py - ky) < 15) return true;
    }
    return this.bench.parts.some((q) => !q.fixed && distanceTo(q, x, y) * this.view.scale <= 9);
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      const typing = e.target instanceof HTMLInputElement && e.target.type === 'number';
      if ((e.ctrlKey || e.metaKey) && !typing) {
        const key = e.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          e.preventDefault();
          this.history(key === 'y' || e.shiftKey ? 'redo' : 'undo');
        } else if (key === 'd') {
          e.preventDefault();
          this.duplicate();
        }
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.altKey) return;
      const p = this.bench.selection;
      const step = e.shiftKey ? SNAP_MM : 1;
      const turn = e.shiftKey ? 5 : 1;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      const side = e.code === 'BracketLeft' ? -turn : e.code === 'BracketRight' ? turn : 0;
      if (p && (move || side)) {
        e.preventDefault();
        this.bench.change(p.id, move ? { x: p.x + move[0], y: p.y + move[1] } : { rot: p.rot + side });
        this.commit();
      } else if (e.key === 'Delete' || e.key === 'Backspace') this.remove();
      else if (e.key === 'Escape') {
        this.bench.selected = null;
        this.draw();
      } else if (e.key === 'f') this.fit();
    });
  }

  private bindTools(): void {
    on('mode-sandbox', () => this.bench.puzzle && this.show(this.sandbox));
    on('mode-puzzles', () => !this.bench.puzzle && this.openLevel(this.nextLevel()));
    on('undo', () => this.history('undo'));
    on('redo', () => this.history('redo'));
    on('zoom-in', () => this.zoom(1.3));
    on('zoom-out', () => this.zoom(1 / 1.3));
    on('fit', () => this.fit());
    on('restart', () => this.openLevel(this.level));
    on('hint', () => {
      this.hinting = !this.hinting;
      this.refresh();
    });
    on('sound', () => {
      this.sound.on = !this.sound.on;
      $('sound').setAttribute('aria-pressed', String(this.sound.on));
    });
    on('share', () => void navigator.clipboard.writeText(location.href).then(() => this.say('Link copied.'), () => this.say('Copying was blocked. The address bar holds the same link.')));
    on('export', () => this.export());
    $<HTMLInputElement>('exposure').oninput = (e) => {
      this.expose(Number((e.target as HTMLInputElement).value));
      this.draw();
    };
  }

  private expose(stops: number): void {
    this.exposure = 2 ** stops;
    $<HTMLInputElement>('exposure').value = String(stops);
  }

  private export(): void {
    this.render();
    const copy = el('canvas', { width: this.light.width, height: this.light.height });
    const c = copy.getContext('2d')!;
    c.drawImage(this.light, 0, 0);
    this.drawOverlay(c, null, true);
    copy.toBlob((blob) => {
      if (!blob) return this.say('The image could not be made.');
      const url = URL.createObjectURL(blob);
      el('a', { href: url, download: 'photon-bench.png' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, 'image/png');
  }

  private buildLists(): void {
    $('presets').replaceChildren(...PRESETS.map((p) => {
      const b = el('button', { textContent: p.name, onclick: () => this.openPreset(p) });
      b.dataset.preset = p.id;
      return b;
    }));
    $('levels').replaceChildren(...PUZZLES.map((p, i) => {
      const b = el('button', { onclick: () => this.openLevel(i) }, el('span', { textContent: `${i + 1}. ${p.name}` }), el('small'));
      b.dataset.level = String(i + 1);
      return b;
    }));
    for (const [title, items] of PALETTE) {
      const grid = el('div', { className: 'parts' });
      for (const [kind, name, over] of items) grid.append(this.paletteButton(kind, name, over));
      $('palette').append(el('h2', { textContent: title }), grid);
    }
  }

  private paletteButton(kind: Kind, name: string, over: Partial<Part>): HTMLElement {
    const icon = el('canvas', { width: 108, height: 72 });
    const c = icon.getContext('2d')!;
    const sample = new Bench([]).add(kind, { ...over, size: kind === 'fiber' ? 130 : 110, radius: 90, focal: 70, width: kind === 'fan' ? 70 : kind === 'slit' ? 26 : 22, sweep: 50, want: 'white' });
    const points = outlines(sample).flat();
    const [xs, ys] = [0, 1].map((k) => points.map((q) => q[k]));
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min(92 / (right - left || 1), 58 / (bottom - top || 1), 1.1);
    c.translate(54 - (scale * (left + right)) / 2, 36 - (scale * (top + bottom)) / 2);
    c.scale(scale, scale);
    if (isGlass(kind)) {
      c.beginPath();
      points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.fillStyle = 'rgb(200 228 240 / 0.38)';
      c.fill();
    }
    drawPart(c, sample, { fill: 1, lit: false });
    const button = el('button', { title: `Add: ${name}. Click, or drag it onto the bench.` }, icon, el('span', { textContent: name }));
    button.dataset.part = kind;
    const add = (x: number, y: number): Part => this.bench.add(kind, { ...over, x, y });
    let dragged: number | undefined;
    button.onclick = () => {
      if (dragged !== undefined) return void (dragged = undefined);
      const { clientWidth: w, clientHeight: h } = this.canvas;
      let x = (w / 2 - this.view.x) / this.view.scale;
      let y = (h / 2 - this.view.y) / this.view.scale;
      // Step aside until the new part does not cover the middle of another one.
      while (this.bench.parts.some((p) => Math.hypot(p.x - x, p.y - y) < 30) && y < 300) {
        x += 40;
        y += 40;
      }
      add(x, y);
      this.commit();
    };
    button.onpointerdown = (e) => {
      if (e.button === 0 && e.pointerType === 'mouse') button.setPointerCapture(e.pointerId);
      dragged = undefined;
    };
    button.onpointermove = (e) => {
      if (!button.hasPointerCapture(e.pointerId)) return;
      const box = this.canvas.getBoundingClientRect();
      const onBench = e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom;
      const { x, y } = this.toBench(e);
      if (dragged === undefined) {
        if (onBench) dragged = add(x, y).id;
      } else this.bench.change(dragged, { x: Math.round(x), y: Math.round(y) });
      this.draw();
    };
    button.onpointerup = () => {
      if (dragged !== undefined) this.commit();
    };
    return button;
  }
}
