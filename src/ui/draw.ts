import { conicHalf, isGlass, outlines, type Part } from '../optics/parts';
import type { Probe } from '../optics/probe';
import { cssColour } from '../optics/spectrum';
import type { View } from '../renderer/renderer';

const BAND_CSS = { red: '#ff4a3d', green: '#3fe06b', blue: '#4b82ff' } as const;
export const WANT_CSS = { ...BAND_CSS, white: '#f4f6f8', any: '#9aa1a8' } as const;
const FONT = '"IBM Plex Sans Condensed", sans-serif';

/** How far a sensor is from its target, 0 to 1, and whether it is lit. */
export interface SensorState { fill: number; lit: boolean }

const trace = (c: CanvasRenderingContext2D, line: number[][], closed = false): void => {
  c.beginPath();
  line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (closed) c.closePath();
};
const housing = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void => {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#4a4f56');
  g.addColorStop(0.16, '#2b2f34');
  g.addColorStop(0.8, '#1a1d20');
  g.addColorStop(1, '#101214');
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(x, y, w, h, 3);
  c.fill();
  c.strokeStyle = 'rgb(255 255 255 / 0.2)';
  c.lineWidth = 0.7;
  c.stroke();
};
/** A thin plate of `half` height with a clamp at each end. */
const plate = (c: CanvasRenderingContext2D, half: number, thick: number, fill: string | CanvasGradient): void => {
  c.fillStyle = fill;
  c.fillRect(-thick / 2, -half, thick, 2 * half);
  for (const y of [-half - 2, half - 4]) {
    c.fillStyle = '#23272b';
    c.fillRect(-5, y, 10, 6);
    c.strokeStyle = 'rgb(255 255 255 / 0.22)';
    c.lineWidth = 0.6;
    c.strokeRect(-5, y, 10, 6);
  }
};

/** Draws a part in its own coordinates, in millimetres. Glass bodies themselves are drawn by the renderer. */
export const drawPart = (c: CanvasRenderingContext2D, p: Part, state?: SensorState): void => {
  const h = p.size / 2;
  if (isGlass(p.kind)) {
    trace(c, outlines(p)[0], true);
    c.strokeStyle = 'rgb(225 240 250 / 0.7)';
    c.lineWidth = 0.9;
    c.lineJoin = 'round';
    c.stroke();
    return;
  }
  const light = p.nm ? cssColour(p.nm) : '#ffffff';
  switch (p.kind) {
    case 'laser': {
      housing(c, -74, -13, 62, 26);
      housing(c, -14, -8, 13, 16);
      c.strokeStyle = 'rgb(0 0 0 / 0.5)';
      c.lineWidth = 1;
      for (let x = -68; x < -54; x += 4) {
        c.beginPath();
        c.moveTo(x, -9);
        c.lineTo(x, 9);
        c.stroke();
      }
      c.fillStyle = light;
      c.fillRect(-2.5, -4, 2.5, 8);
      c.beginPath();
      c.arc(-22, 0, 2.2, 0, 7);
      c.fill();
      break;
    }
    case 'fan': {
      const w = p.width / 2 + 10;
      housing(c, -40, -w, 37, 2 * w);
      c.fillStyle = light;
      c.fillRect(-3, -p.width / 2 - 2, 3, p.width + 4);
      break;
    }
    case 'star':
      housing(c, -12, -12, 24, 24);
      c.fillStyle = light;
      c.beginPath();
      c.arc(0, 0, 4, 0, 7);
      c.fill();
      break;
    case 'mirror': {
      const g = c.createLinearGradient(-2.5, 0, 2.5, 0);
      g.addColorStop(0, '#f3f6f8');
      g.addColorStop(0.5, '#7d858c');
      g.addColorStop(1, '#f3f6f8');
      plate(c, h, 3.4, g);
      break;
    }
    case 'parabola':
      c.lineCap = 'butt';
      for (const [width, style] of [[5, '#6c747b'], [2.4, '#f3f6f8']] as const)
        for (const line of outlines(p)) {
          trace(c, line);
          c.lineWidth = Math.min(width, conicHalf(p) / 6);
          c.strokeStyle = style;
          c.stroke();
        }
      break;
    case 'splitter': {
      plate(c, h, 5, 'rgb(200 225 240 / 0.22)');
      c.strokeStyle = p.coat === 'half' ? '#dfe7ec' : BAND_CSS[p.coat];
      c.lineWidth = 1.3;
      if (p.coat === 'half') c.setLineDash([5, 3]);
      c.beginPath();
      c.moveTo(0, -h + 4);
      c.lineTo(0, h - 4);
      c.stroke();
      c.setLineDash([]);
      break;
    }
    case 'filter':
      c.globalAlpha = 0.72;
      plate(c, h, 7, BAND_CSS[p.band]);
      c.globalAlpha = 1;
      break;
    case 'stop':
    case 'slit':
      for (const [[, a], [, b]] of outlines(p)) {
        c.fillStyle = '#08090a';
        c.fillRect(-4, a, 8, b - a);
        c.strokeStyle = 'rgb(255 255 255 / 0.3)';
        c.lineWidth = 0.8;
        c.strokeRect(-4, a, 8, b - a);
      }
      break;
    case 'sensor': {
      const ring = WANT_CSS[p.want];
      c.fillStyle = '#0c0e10';
      c.beginPath();
      c.arc(0, 0, h, 0, 7);
      c.fill();
      c.lineWidth = 1.2;
      c.strokeStyle = 'rgb(255 255 255 / 0.35)';
      c.stroke();
      if (!state) break;
      c.globalAlpha = state.lit ? 0.95 : 0.16;
      c.fillStyle = ring;
      c.beginPath();
      c.arc(0, 0, h * 0.58, 0, 7);
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = ring;
      c.lineWidth = 2.6;
      c.beginPath();
      c.arc(0, 0, h - 3, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(1, state.fill));
      c.stroke();
      if (state.lit && p.want !== 'any') {
        c.strokeStyle = '#08090a';
        c.lineWidth = 2.4;
        c.lineCap = 'round';
        trace(c, [[-h * 0.24, 0], [-h * 0.06, h * 0.2], [h * 0.28, -h * 0.2]]);
        c.stroke();
        c.lineCap = 'butt';
      }
      break;
    }
  }
};

/** Runs `draw` in a part's own coordinates. */
export const inPart = (c: CanvasRenderingContext2D, v: View, p: Part, draw: () => void): void => {
  c.save();
  c.translate(p.x * v.scale + v.x, p.y * v.scale + v.y);
  c.rotate((p.rot * Math.PI) / 180);
  c.scale(v.scale, v.scale);
  draw();
  c.restore();
};

const KNOB_ANGLE = -Math.PI / 2;
/** Radius of the rotation ring in pixels. */
export const ringRadius = (p: Part, v: View): number => {
  const reach = Math.max(...outlines(p).flat().map(([x, y]) => Math.hypot(x, y)));
  return Math.max(46, Math.min(150, reach * v.scale + 20));
};
export const knobAt = (p: Part, v: View): [number, number] => {
  const a = KNOB_ANGLE + (p.rot * Math.PI) / 180;
  const r = ringRadius(p, v);
  return [p.x * v.scale + v.x + r * Math.cos(a), p.y * v.scale + v.y + r * Math.sin(a)];
};

const label = (c: CanvasRenderingContext2D, text: string, x: number, y: number): void => {
  c.font = `500 13px ${FONT}`;
  const w = c.measureText(text).width + 12;
  c.fillStyle = 'rgb(8 9 11 / 0.86)';
  c.beginPath();
  c.roundRect(x - w / 2, y - 10, w, 20, 3);
  c.fill();
  c.fillStyle = '#eef0f2';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x, y + 0.5);
};

/** Selection: outline and, for parts that can turn, the rotation ring with its knob. */
export const drawSelection = (c: CanvasRenderingContext2D, v: View, p: Part, turning: boolean): void => {
  inPart(c, v, p, () => {
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.6 / v.scale;
    for (const line of outlines(p)) {
      trace(c, line, isGlass(p.kind));
      c.stroke();
    }
  });
  if (p.fixed) return;
  const x = p.x * v.scale + v.x;
  const y = p.y * v.scale + v.y;
  const r = ringRadius(p, v);
  c.strokeStyle = turning ? 'rgb(255 255 255 / 0.75)' : 'rgb(255 255 255 / 0.32)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.stroke();
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36;
    const inner = r - (i % 9 ? 3 : 7);
    c.beginPath();
    c.moveTo(x + inner * Math.cos(a), y + inner * Math.sin(a));
    c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    c.stroke();
  }
  const [kx, ky] = knobAt(p, v);
  c.fillStyle = '#ffffff';
  c.strokeStyle = '#0a0b0d';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(kx, ky, 8, 0, 7);
  c.fill();
  c.stroke();
  if (turning) label(c, `${p.rot.toFixed(1)}°`, x, y + r + 18);
};

export const drawGhost = (c: CanvasRenderingContext2D, v: View, p: Part): void =>
  inPart(c, v, p, () => {
    c.strokeStyle = 'rgb(255 255 255 / 0.75)';
    c.lineWidth = 1.5 / v.scale;
    c.setLineDash([6 / v.scale, 5 / v.scale]);
    for (const line of outlines(p)) {
      trace(c, line, isGlass(p.kind));
      c.stroke();
    }
  });

/** Surface normal and the two angles at the point the telemetry describes. */
export const drawProbe = (c: CanvasRenderingContext2D, v: View, probe: Probe): void => {
  const x = probe.x * v.scale + v.x;
  const y = probe.y * v.scale + v.y;
  const s = probe.surface;
  if (s) {
    const normal = Math.atan2(s.ny, s.nx);
    c.strokeStyle = 'rgb(255 255 255 / 0.7)';
    c.lineWidth = 1;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.moveTo(x - s.nx * 46, y - s.ny * 46);
    c.lineTo(x + s.nx * 46, y + s.ny * 46);
    c.stroke();
    c.setLineDash([]);
    const side = Math.sign(s.nx * probe.dy - s.ny * probe.dx) || 1;
    const arc = (from: number, angle: number, text: string): void => {
      if (angle < 0.02) return;
      c.beginPath();
      c.arc(x, y, 26, from, from + side * angle, side < 0);
      c.stroke();
      const mid = from + (side * angle) / 2;
      label(c, text, x + 50 * Math.cos(mid), y + 50 * Math.sin(mid));
    };
    arc(normal + Math.PI, s.angleI, `${((s.angleI * 180) / Math.PI).toFixed(1)}°`);
    if (s.n1 !== s.n2 && s.angleT >= 0) arc(normal, s.angleT, `${((s.angleT * 180) / Math.PI).toFixed(1)}°`);
  }
  c.fillStyle = '#0a0b0d';
  c.strokeStyle = '#ffffff';
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(x, y, 3.5, 0, 7);
  c.fill();
  c.stroke();
};
