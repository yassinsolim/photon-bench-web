import { glassStrip, isGlass, outlines, toWorld, type Part } from '../optics/parts';
import type { Glass } from '../optics/physics';
import { LINE, type BeamLines } from '../optics/tracer';
import { BEAM_FS, BEAM_VS, COMPOSE_FS, DOWN_FS, FULL_VS, GLASS_FS, GLASS_VS, UP_FS } from './shaders';

/** Screen = world * scale + (x, y), in CSS pixels. */
export interface View { scale: number; x: number; y: number }
/** Half the size of the drawn bench plate in millimetres. */
export const PLATE: readonly [number, number] = [640, 380];

const LEVELS = 7;
/** Brightness of a full-power beam before exposure. */
const BEAM_GAIN = 7;
const BEAM_SIGMA_MM = 0.95;
const MIN_SIGMA_PX = 0.8;
const BEVEL_MM = 7;
const TINT: Record<Glass, number> = { crown: 0.1, flint: 0.35, diamond: 0.6, water: 0.9 };

interface Program { id: WebGLProgram; at: Record<string, WebGLUniformLocation | null> }
interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

/** Triangles of one glass body: a flat inside and a sloped bevel along the outline. x, y, slope x, slope y, tint. */
const glassMesh = (p: Part, out: number[]): void => {
  const tint = TINT[p.glass];
  const a = (p.rot * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const vertex = (x: number, y: number, nx: number, ny: number): void => {
    const [wx, wy] = toWorld(p, x, y);
    out.push(wx, wy, nx * cos - ny * sin, nx * sin + ny * cos, tint);
  };
  const strip = glassStrip(p);
  for (let i = 1; i < strip.length; i++) {
    const [ax, ay, bx, by] = strip[i - 1];
    const [cx, cy, dx, dy] = strip[i];
    for (const [x, y] of [[ax, ay], [bx, by], [cx, cy], [cx, cy], [bx, by], [dx, dy]]) vertex(x, y, 0, 0);
  }
  const line = outlines(p)[0].filter((q, i, all) => {
    const next = all[(i + 1) % all.length];
    return Math.hypot(q[0] - next[0], q[1] - next[1]) > 1e-6;
  });
  const n = line.length;
  const area = line.reduce((s, q, i) => s + q[0] * line[(i + 1) % n][1] - q[1] * line[(i + 1) % n][0], 0);
  const turn = area > 0 ? 1 : -1;
  const normals = line.map((q, i) => {
    const next = line[(i + 1) % n];
    const ex = next[0] - q[0];
    const ey = next[1] - q[1];
    const l = Math.hypot(ex, ey);
    return [(turn * ey) / l, (-turn * ex) / l];
  });
  const inner = line.map((q, i) => {
    const before = normals[(i + n - 1) % n];
    const mx = before[0] + normals[i][0];
    const my = before[1] + normals[i][1];
    // Mitre, limited so that sharp corners do not cross over.
    const k = BEVEL_MM / Math.max(0.5, (mx * mx + my * my) / 2);
    return [q[0] - mx * k, q[1] - my * k];
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [nx, ny] = normals[i];
    vertex(line[i][0], line[i][1], nx, ny);
    vertex(line[j][0], line[j][1], nx, ny);
    vertex(inner[i][0], inner[i][1], 0, 0);
    vertex(inner[i][0], inner[i][1], 0, 0);
    vertex(line[j][0], line[j][1], nx, ny);
    vertex(inner[j][0], inner[j][1], 0, 0);
  }
};

/** Draws the bench, glass and beams. Beams add up in linear HDR, so red + green + blue is white. */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly beam: Program;
  private readonly glass: Program;
  private readonly down: Program;
  private readonly up: Program;
  private readonly compose: Program;
  private readonly beamVao: WebGLVertexArrayObject;
  private readonly beamBuffer: WebGLBuffer;
  private readonly glassVao: WebGLVertexArrayObject;
  private readonly glassBuffer: WebGLBuffer;
  private readonly empty: WebGLVertexArrayObject;
  private targets: { light: Target; mips: Target[]; glass: Target } | undefined;
  private beams = 0;
  private glassVertices = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics chip cannot draw to HDR textures.');
    this.gl = gl;
    this.beam = this.program(BEAM_VS, BEAM_FS, ['view', 'size', 'sigma']);
    this.glass = this.program(GLASS_VS, GLASS_FS, ['view', 'size']);
    this.down = this.program(FULL_VS, DOWN_FS, ['src', 'texel']);
    this.up = this.program(FULL_VS, UP_FS, ['src', 'texel', 'gain']);
    this.compose = this.program(FULL_VS, COMPOSE_FS, ['beams', 'bloom', 'wide', 'glass', 'view', 'size', 'table', 'exposure']);
    this.empty = gl.createVertexArray();
    this.beamVao = gl.createVertexArray();
    this.beamBuffer = gl.createBuffer();
    gl.bindVertexArray(this.beamVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beamBuffer);
    this.attribute(0, 4, LINE, 0, 1);
    this.attribute(1, 3, LINE, 4, 1);
    this.glassVao = gl.createVertexArray();
    this.glassBuffer = gl.createBuffer();
    gl.bindVertexArray(this.glassVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glassBuffer);
    this.attribute(0, 2, 5, 0, 0);
    this.attribute(1, 2, 5, 2, 0);
    this.attribute(2, 1, 5, 4, 0);
  }

  setBeams(lines: BeamLines): void {
    const { gl } = this;
    this.beams = lines.count;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beamBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, lines.data, gl.STREAM_DRAW, 0, lines.count * LINE);
  }

  setGlass(parts: readonly Part[]): void {
    const { gl } = this;
    const mesh: number[] = [];
    for (const p of parts) if (isGlass(p.kind)) glassMesh(p, mesh);
    this.glassVertices = mesh.length / 5;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glassBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.DYNAMIC_DRAW);
  }

  /** Distance between joining lines at which a spectrum looks continuous. */
  static gapFor(view: View, ratio: number): number {
    return (1.3 * Math.max(BEAM_SIGMA_MM * view.scale * ratio, MIN_SIGMA_PX * ratio)) / (view.scale * ratio);
  }

  render(view: View, ratio: number, exposure: number): void {
    const { gl, canvas } = this;
    const { width: w, height: h } = canvas;
    if (!w || !h) return;
    const { light, mips, glass } = this.sized(w, h);
    const sigma = Math.max(BEAM_SIGMA_MM * view.scale * ratio, MIN_SIGMA_PX * ratio);
    const place = (p: Program): void => {
      gl.useProgram(p.id);
      gl.uniform3f(p.at.view, view.scale * ratio, view.x * ratio, view.y * ratio);
      gl.uniform2f(p.at.size, w, h);
    };

    gl.disable(gl.BLEND);
    this.target(glass);
    gl.clearColor(0.5, 0.5, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    place(this.glass);
    gl.bindVertexArray(this.glassVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.glassVertices);

    this.target(light);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    place(this.beam);
    gl.uniform1f(this.beam.at.sigma, sigma);
    gl.bindVertexArray(this.beamVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.beams);

    gl.bindVertexArray(this.empty);
    gl.disable(gl.BLEND);
    gl.useProgram(this.down.id);
    gl.uniform1i(this.down.at.src, 0);
    let source = light;
    for (const mip of mips) {
      this.target(mip);
      this.texture(0, source.tex);
      gl.uniform2f(this.down.at.texel, 1 / source.w, 1 / source.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      source = mip;
    }
    gl.enable(gl.BLEND);
    gl.useProgram(this.up.id);
    gl.uniform1i(this.up.at.src, 0);
    gl.uniform1f(this.up.at.gain, 0.85);
    for (let i = mips.length - 2; i >= 0; i--) {
      this.target(mips[i]);
      this.texture(0, mips[i + 1].tex);
      gl.uniform2f(this.up.at.texel, 0.5 / mips[i + 1].w, 0.5 / mips[i + 1].h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    place(this.compose);
    gl.uniform2f(this.compose.at.table, ...PLATE);
    gl.uniform1f(this.compose.at.exposure, exposure * BEAM_GAIN);
    this.texture(0, light.tex);
    this.texture(1, mips[0].tex);
    this.texture(2, mips[3].tex);
    this.texture(3, glass.tex);
    ['beams', 'bloom', 'wide', 'glass'].forEach((name, i) => gl.uniform1i(this.compose.at[name], i));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private program(vs: string, fs: string, uniforms: readonly string[]): Program {
    const { gl } = this;
    const id = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(id, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
    }
    gl.linkProgram(id);
    return { id, at: Object.fromEntries(uniforms.map((u) => [u, gl.getUniformLocation(id, u)])) };
  }

  private attribute(index: number, size: number, stride: number, offset: number, divisor: number): void {
    const { gl } = this;
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(index, divisor);
  }

  private texture(unit: number, tex: WebGLTexture): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
  }

  private target(t: Target): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo);
    this.gl.viewport(0, 0, t.w, t.h);
  }

  private sized(w: number, h: number): NonNullable<Renderer['targets']> {
    if (this.targets?.light.w === w && this.targets.light.h === h) return this.targets;
    if (this.targets)
      for (const t of [this.targets.light, this.targets.glass, ...this.targets.mips]) {
        this.gl.deleteFramebuffer(t.fbo);
        this.gl.deleteTexture(t.tex);
      }
    this.targets = {
      light: this.makeTarget(w, h, this.gl.RGBA16F),
      glass: this.makeTarget(w, h, this.gl.RGBA8),
      mips: Array.from({ length: LEVELS }, (_, i) => this.makeTarget(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), this.gl.RGBA16F)),
    };
    return this.targets;
  }

  private makeTarget(w: number, h: number, format: number): Target {
    const { gl } = this;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    this.texture(0, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, tex, w, h };
  }
}
