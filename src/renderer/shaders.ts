const HEAD = '#version 300 es\nprecision highp float;\n';

/** One triangle that covers the target. */
export const FULL_VS = `${HEAD}
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** A beam is a quad around its line. `view` is scale in pixels per mm, then the offset of the bench centre. */
export const BEAM_VS = `${HEAD}
layout(location = 0) in vec4 ends;
layout(location = 1) in vec3 light;
uniform vec3 view;
uniform vec2 size;
uniform float sigma;
out vec2 at;
flat out float len;
flat out vec3 colour;
void main() {
  vec2 a = ends.xy * view.x + view.yz;
  vec2 b = ends.zw * view.x + view.yz;
  len = distance(a, b);
  vec2 dir = len > 0.0 ? (b - a) / len : vec2(1.0, 0.0);
  float reach = sigma * 3.0;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = vec2(mix(-reach, len + reach, corner.x), mix(-reach, reach, corner.y));
  vec2 p = a + dir * at.x + vec2(-dir.y, dir.x) * at.y;
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
  colour = light;
}`;
export const BEAM_FS = `${HEAD}
in vec2 at;
flat in float len;
flat in vec3 colour;
uniform float sigma;
out vec4 o;
void main() {
  float past = at.x - clamp(at.x, 0.0, len);
  float d2 = (past * past + at.y * at.y) / (sigma * sigma);
  o = vec4(colour * exp(-0.5 * d2), 1.0);
}`;

/** Glass bodies write their edge slope, used to bend the bench seen through them. */
export const GLASS_VS = `${HEAD}
layout(location = 0) in vec2 pos;
layout(location = 1) in vec2 slope;
layout(location = 2) in float kind;
uniform vec3 view;
uniform vec2 size;
out vec2 s;
flat out float k;
void main() {
  vec2 p = pos * view.x + view.yz;
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
  s = slope;
  k = kind;
}`;
export const GLASS_FS = `${HEAD}
in vec2 s;
flat in float k;
out vec4 o;
void main() { o = vec4(s * 0.5 + 0.5, k, 1.0); }`;

/** Dual Kawase blur: five taps down, eight taps up. */
export const DOWN_FS = `${HEAD}
in vec2 uv;
uniform sampler2D src;
uniform vec2 texel;
out vec4 o;
void main() {
  vec3 c = texture(src, uv).rgb * 4.0;
  c += texture(src, uv + texel).rgb + texture(src, uv - texel).rgb;
  c += texture(src, uv + vec2(texel.x, -texel.y)).rgb + texture(src, uv + vec2(-texel.x, texel.y)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;
export const UP_FS = `${HEAD}
in vec2 uv;
uniform sampler2D src;
uniform vec2 texel;
uniform float gain;
out vec4 o;
void main() {
  vec3 c = texture(src, uv + vec2(2.0 * texel.x, 0.0)).rgb + texture(src, uv - vec2(2.0 * texel.x, 0.0)).rgb;
  c += texture(src, uv + vec2(0.0, 2.0 * texel.y)).rgb + texture(src, uv - vec2(0.0, 2.0 * texel.y)).rgb;
  c += 2.0 * (texture(src, uv + texel).rgb + texture(src, uv - texel).rgb);
  c += 2.0 * (texture(src, uv + vec2(texel.x, -texel.y)).rgb + texture(src, uv + vec2(-texel.x, texel.y)).rgb);
  o = vec4(c / 12.0 * gain, 1.0);
}`;

export const COMPOSE_FS = `${HEAD}
in vec2 uv;
uniform sampler2D beams, bloom, wide, glass;
uniform vec3 view;
uniform vec2 size, table;
uniform float exposure;
const float BLOOM = 0.1;
out vec4 o;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float box(vec2 p, vec2 half_, float r) {
  vec2 d = abs(p) - half_ + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

/** Anodized plate with a 25 mm grid of tapped holes, lit from above and by the beams. */
vec3 bench(vec2 mm, vec3 glow) {
  float px = 1.0 / view.x;
  float edge = box(mm, table, 14.0);
  if (edge > 0.0) {
    float rim = smoothstep(2.0 * px, 0.0, edge);
    return vec3(0.0022, 0.0023, 0.0026) + glow * 0.01 + rim * vec3(0.05);
  }
  float grain = hash(floor(vec2(mm.x * 0.35, mm.y * 4.0))) * 0.6 + hash(floor(mm * 3.0)) * 0.4;
  float sheen = 1.0 - 0.45 * length(mm / table);
  vec3 c = vec3(0.0078, 0.0083, 0.0094) * sheen * (0.93 + 0.14 * grain * smoothstep(2.5, 0.6, px));
  c += smoothstep(2.0 * px + 1.0, 0.0, -edge) * 0.02;
  vec2 cell = mod(mm + 12.5, 25.0) - 12.5;
  float d = length(cell);
  float aa = max(px, 0.35);
  float hole = smoothstep(2.9 + aa, 2.9 - aa, d);
  float ring = smoothstep(4.1 + aa, 4.1 - aa, d) - hole;
  float side = dot(cell / max(d, 0.001), vec2(-0.6, -0.8));
  c = mix(c, vec3(0.0016), hole);
  c += ring * (0.006 + 0.016 * max(-side, 0.0));
  float metal = 0.05 + 0.20 * ring;
  return c + glow * metal * (1.0 - 0.85 * hole);
}

void main() {
  vec2 px = vec2(uv.x, 1.0 - uv.y) * size;
  vec2 mm = (px - view.yz) / view.x;
  vec4 g = texelFetch(glass, ivec2(gl_FragCoord.xy), 0);
  bool inside = g.a > 0.5;
  vec2 slope = inside ? g.rg * 2.0 - 1.0 : vec2(0.0);
  vec2 shift = slope * 16.0;
  vec2 bent = uv - vec2(shift.x, -shift.y) * view.x / size;
  vec3 c = bench(mm - shift, texture(wide, bent).rgb);
  if (inside) {
    vec3 tint = g.b < 0.2 ? vec3(0.78, 0.98, 0.93) : g.b < 0.45 ? vec3(1.0, 0.95, 0.80) : g.b < 0.7 ? vec3(0.95, 0.98, 1.0) : vec3(0.55, 0.83, 1.0);
    float steep = length(slope);
    float key = max(dot(slope, vec2(-0.55, -0.83)), 0.0);
    float back = max(dot(slope, vec2(0.55, 0.83)), 0.0);
    c = c * tint * 1.15 + tint * (0.022 + 0.2 * key * key + 0.05 * back * back);
    // Bevels pick up light from the beams around them.
    c += tint * texture(bloom, bent).rgb * steep * 0.5;
  }
  vec3 light = texture(beams, uv).rgb + texture(bloom, uv).rgb * BLOOM;
  // Very bright light also excites the other channels, so the core of a laser turns pale.
  light += dot(light, vec3(1.0)) * 0.018;
  c = 1.0 - exp(-(c * 1.6 + light * exposure));
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  o = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;
