/*
 * MIND // shared WebGL2 engine for the NOC Thoughts LLM "Mind" instrument.
 * Design: Gemini 4 Neon · Build: Claude Opus 5.5
 *
 * One engine, two quality tiers ("lite" for the homepage Signal Console,
 * "full" for /experiments/mind.html), driven by the same seeded layout so the
 * hero is a true miniature of the full scene.
 *
 * Five layers: coordinate void (composite backdrop + caller-owned SVG overlay),
 * interference manifold (analytical-grid ribbon shells), peripheral
 * constellations (soft points + kNN edges), filament conduits (spline bundles
 * with directional wave), and signal pulses with a reactive focal flare.
 *
 * Lifecycle is driven by a compact envelope (energy, coherence, entropy,
 * cluster weights) through a decoupled signal bus: onInput / onToken /
 * onComplete. Zero dependencies, zero network requests.
 */

const TAU = Math.PI * 2;
const MAX_CLUSTERS = 6;
const MAX_BUNDLES = 8;

export const QUALITY = {
  lite: {
    clusterPoints: 70, knn: 3, bundles: 6, threads: 15, samples: 48,
    pulses: 18, trail: 3, pulsesPerToken: 1,
    shells: 3, shellU: 160, shellV: 16, grid: [88, 9],
    dprCap: 1.25, fps: 30, dormantFps: 15, bloomLevels: 1, flareNorm: 3
  },
  full: {
    clusterPoints: 150, knn: 3, bundles: 8, threads: 56, samples: 96,
    pulses: 220, trail: 5, pulsesPerToken: 3,
    shells: 4, shellU: 360, shellV: 40, grid: [156, 16],
    dprCap: 1.5, fps: 60, dormantFps: 30, bloomLevels: 2, flareNorm: 18
  }
};

const DEFAULT_SEED = 6830;
const DORMANT_FLOOR = 0.1;
const FIT_W = 4.4;
const FIT_H = 2.3;
const FOV = (38 * Math.PI) / 180;
const VIOLET = "#A855F7";

/* ------------------------------------------------------------------ */
/* Deterministic helpers                                               */
/* ------------------------------------------------------------------ */

export function hashStr(input) {
  const s = String(input ?? "");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u = Math.max(1e-6, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rng());
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* Critically damped spring, implicitly integrated (stable at any dt). */
class Spring {
  constructor(value, omega) {
    this.x = value;
    this.v = 0;
    this.target = value;
    this.omega = omega;
  }
  step(dt) {
    const w = this.omega;
    const f = 1 + 2 * dt * w;
    const oo = w * w;
    const hoo = dt * oo;
    const hhoo = dt * hoo;
    const inv = 1 / (f + hhoo);
    const nx = (f * this.x + dt * this.v + hhoo * this.target) * inv;
    const nv = (this.v + hoo * (this.target - this.x)) * inv;
    this.x = nx;
    this.v = nv;
  }
  set(value) {
    this.x = value;
    this.target = value;
    this.v = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Palette                                                             */
/* ------------------------------------------------------------------ */

function parseColor(raw, fallback) {
  const s = String(raw || "").trim();
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    return m[1].split("").map((c) => parseInt(c + c, 16) / 255);
  }
  m = s.match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length >= 3) return [p[0] / 255, p[1] / 255, p[2] / 255];
  }
  return fallback ? parseColor(fallback) : [1, 1, 1];
}

function rgbToHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]) {
  if (s === 0) return [l, l, l];
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}

/* Theme accents are tuned for UI surfaces (Paper's are dark ink colors).
   The viewport is always the dark --bg-code inset with additive light, so keep
   each theme's hue but normalize lightness/saturation to read as emitted light. */
function vivid(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb([h, Math.max(s, 0.55), clamp(l, 0.58, 0.72)]);
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function readThemePalette(el = document.documentElement) {
  const cs = getComputedStyle(el);
  return {
    cyan: cs.getPropertyValue("--accent-verified").trim() || "#38C6B8",
    amber: cs.getPropertyValue("--accent-signal").trim() || "#E5A448",
    bg: cs.getPropertyValue("--bg-code").trim() || "#0B0D10"
  };
}

function resolvePalette(input = {}) {
  const cyan = vivid(parseColor(input.cyan, "#38C6B8"));
  const amber = vivid(parseColor(input.amber, "#E5A448"));
  const violet = vivid(parseColor(VIOLET));
  const bg = parseColor(input.bg, "#0B0D10");
  return {
    // Preserve theme hues while keeping the field readable against the dark inset.
    cyan: mix3(cyan, [0.32, 0.81, 0.97], 0.72),
    amber: mix3(amber, [1, 0.74, 0.48], 0.72),
    violet: mix3(violet, [0.74, 0.5, 1], 0.72),
    bgIn: mix3(bg, parseColor("#0C121D"), 0.55),
    bgOut: mix3(bg, parseColor("#06090F"), 0.55)
  };
}

/* ------------------------------------------------------------------ */
/* Layout (quality independent)                                        */
/* ------------------------------------------------------------------ */

const CLUSTER_ANCHORS = [
  [-0.68, 0.50],
  [0.61, 0.49],
  [-0.69, -0.64],
  [0.61, -0.70],
  [0.72, -0.47],
  [-0.49, -0.85]
];
const CLUSTER_ROLES = [
  ["cyan", 1],
  ["violet", 1],
  ["violet", 0.55, "cyan"],
  ["amber", 1],
  ["amber", 0.6, "violet"],
  ["cyan", 0.75, "violet"]
];
const BUNDLE_PAIRS = [
  [0, 3],
  [1, 2],
  [4, 5],
  [0, 4],
  [5, 1],
  [3, 2],
  [1, 0],
  [2, 4]
];
const SHELL_COLORS = [
  ["cyan", "violet"],
  ["amber", "violet"],
  ["violet", "cyan"],
  ["amber", "cyan"]
];

function buildLayout(seed) {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const D0 = 7;
  const clusters = CLUSTER_ANCHORS.map(([nx, ny]) => {
    const z = -1.1 - rng() * 1.5;
    const k = (D0 - z) / D0;
    return {
      c: [
        (nx + (rng() - 0.5) * 0.12) * FIT_W * k,
        (ny + (rng() - 0.5) * 0.12) * FIT_H * k,
        z
      ],
      s: [0.67 + rng() * 0.22, 0.45 + rng() * 0.2, 0.45 + rng() * 0.3]
    };
  });

  const bundles = BUNDLE_PAIRS.map(([a, b]) => {
    const A = clusters[a].c;
    const B = clusters[b].c;
    const dir = rng() < 0.5 ? -1 : 1;
    const angA = Math.atan2(A[1] / 0.62, A[0] / 1.55);
    const r1 = 0.26 + rng() * 0.84;
    const r2 = 0.13 + rng() * 0.71;
    const perp = (P, s) => {
      const len = Math.hypot(P[0], P[1]) || 1;
      return [(-P[1] / len) * s, (P[0] / len) * s, 0];
    };
    const pA = perp(A, 1.04 * dir);
    const pB = perp(B, -1.04 * dir);
    const ctrl = [
      A,
      [lerp(A[0], 0, 0.45) + pA[0], lerp(A[1], 0, 0.45) + pA[1], lerp(A[2], 0, 0.5)],
      [Math.cos(angA + dir * 1.25) * r1 * 1.55, Math.sin(angA + dir * 1.25) * r1 * 0.62 * 1.6, (rng() - 0.5) * 0.8],
      [Math.cos(angA + dir * 2.45) * r2 * 1.55, Math.sin(angA + dir * 2.45) * r2 * 0.62 * 1.6, (rng() - 0.5) * 0.8],
      [lerp(B[0], 0, 0.45) + pB[0], lerp(B[1], 0, 0.45) + pB[1], lerp(B[2], 0, 0.5)],
      B
    ];
    return { a, b, ctrl };
  });

  const shells = SHELL_COLORS.map((colors, i) => ({
    R0: 0.73 + rng() * 0.43,
    W: 0.52 + rng() * 0.4,
    squash: 0.89 + rng() * 0.12,
    twist: 1 + Math.floor(rng() * 3),
    k: [2 + Math.floor(rng() * 2), 3 + Math.floor(rng() * 3), 2 + Math.floor(rng() * 3)],
    phase: rng() * TAU,
    tilt: [(rng() - 0.5) * 1.1, (rng() - 0.5) * 0.9, rng() * TAU],
    spin: (0.035 + rng() * 0.05) * (i % 2 === 0 ? 1 : -1),
    colors
  }));

  return { clusters, bundles, shells };
}

function catmullRom(points, t) {
  const n = points.length - 1;
  const f = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const u = f - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(n, i + 2)];
  const u2 = u * u;
  const u3 = u2 * u;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] =
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * u +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Matrices                                                            */
/* ------------------------------------------------------------------ */

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

function lookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz);
  zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz);
  xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1
  ]);
}

function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

function euler3(x, y, z) {
  const cx = Math.cos(x), sx = Math.sin(x);
  const cy = Math.cos(y), sy = Math.sin(y);
  const cz = Math.cos(z), sz = Math.sin(z);
  // R = Rz * Ry * Rx (column-major mat3)
  return new Float32Array([
    cz * cy, sz * cy, -sy,
    cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx,
    cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx
  ]);
}

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const SHELL_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aUV;
uniform mat4 uVP;
uniform mat3 uRot;
uniform bool uVeil;
uniform vec4 uP0; // R0, width, squash, twist
uniform vec4 uP1; // k1, k2, k3, phase
uniform float uTime, uAmp, uNoise, uEntropy, uHarm;
uniform vec3 uEye;
out vec2 vUV;
out vec3 vN;
out vec3 vV;
vec3 field(vec3 p, float t) {
  return vec3(
    sin(p.y * 1.7 + t * 0.31) + sin(p.z * 2.3 - t * 0.23),
    sin(p.z * 1.9 + t * 0.27) + sin(p.x * 2.1 + t * 0.35),
    sin(p.x * 1.5 - t * 0.29) + sin(p.y * 2.7 + t * 0.19)) * 0.5;
}
vec3 surf(vec2 uv) {
  float a = uv.x * 6.2831853;
  float w = uv.y * 2.0 - 1.0;
  float t = uTime;
  float R = uP0.x * (1.0 + uAmp * (0.22 * sin(uP1.x * a + t * 0.21 + uP1.w + uHarm) + 0.12 * sin(uP1.y * a - t * 0.17 + uHarm * 0.6)));
  vec3 c = vec3(cos(a) * R * 1.55, sin(a) * R * uP0.z, uAmp * 0.55 * sin(uP1.z * a + t * 0.13 + uP1.w));
  vec3 radial = normalize(vec3(cos(a) * 1.55, sin(a) * uP0.z, 0.0));
  float tw = uP0.w * 0.5 * a + t * 0.05 + uP1.w;
  vec3 dir = radial * cos(tw) + vec3(0.0, 0.0, 1.0) * sin(tw);
  float width = uP0.y * (0.71 + 0.28 * sin(uP1.y * a + t * 0.3));
  vec3 p = c + dir * w * width;
  p += field(p * 0.9, t) * uNoise;
  p += dir * uEntropy * 0.1 * sin(a * 11.0 - t * 7.0 + w * 2.0);
  p = uRot * p;
  p.xy *= vec2(1.12, 0.92);
  p.y += 0.26 * sin(3.1 * p.x + p.z + t * 0.2);
  p.x += 0.19 * sin(p.z * 3.8 + p.y * 2.0);
  if (uVeil) {
    p.xy *= vec2(2.6, 1.85);
    p.z -= 0.86;
    p.y += 0.9 * sin(p.x * 1.28 + t * 0.21);
    p.xy += 0.6 * field(p, t).xy;
  }
  return p;
}
void main() {
  vec3 p = surf(aUV);
  vec3 pu = surf(aUV + vec2(0.0025, 0.0));
  vec3 pv = surf(aUV + vec2(0.0, 0.02));
  vN = normalize(cross(pu - p, pv - p));
  vV = normalize(uEye - p);
  vUV = aUV;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const SHELL_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vN;
in vec3 vV;
uniform vec2 uGrid;
uniform vec3 uColA, uColB;
uniform float uGain, uTime;
out vec4 o;
void main() {
  vec2 g = vUV * uGrid;
  vec2 gl = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), vec2(1e-4));
  float line = 1.0 - min(min(gl.x, gl.y), 1.0);
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8);
  float edge = smoothstep(0.0, 0.05, vUV.y) * (1.0 - smoothstep(0.95, 1.0, vUV.y));
  float a = (line * (0.081 + 0.245 * fres) + 0.009 + 0.032 * fres) * edge;
  float m = 0.5 + 0.5 * sin(vUV.x * 12.566371 + uTime * 0.07);
  o = vec4(mix(uColA, uColB, m) * a * uGain, 1.0);
}`;

const POINT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; // size(px), seed
layout(location=2) in float aCluster;
uniform mat4 uVP;
uniform float uTime, uEnergy, uSizeScale, uGain;
uniform float uW[6];
uniform vec3 uCol[6];
out vec3 vCol;
out float vA;
void main() {
  int c = int(aCluster + 0.5);
  float w = uW[c];
  vec3 p = aPos + vec3(sin(uTime * 0.21 + aMeta.y * 40.0), cos(uTime * 0.17 + aMeta.y * 31.0), 0.0) * 0.025;
  vec4 cp = uVP * vec4(p, 1.0);
  gl_Position = cp;
  float tw = 0.75 + 0.25 * sin(uTime * (0.5 + aMeta.y) + aMeta.y * 50.0);
  vA = (0.25 + 1.2 * uEnergy + 0.78 * w * uEnergy) * tw * uGain;
  gl_PointSize = max(1.0, aMeta.x * uSizeScale * (1.0 + 0.5 * w * uEnergy) * (7.0 / cp.w));
  vCol = uCol[c];
}`;

const POINT_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vA;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 4.5) * 0.18 + exp(-r2 * 36.0) * 2.4;
  o = vec4(vCol * a * vA, 1.0);
}`;

const EDGE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aCluster;
uniform mat4 uVP;
uniform float uEnergy, uTime, uGain;
uniform float uW[6];
uniform vec3 uCol[6];
out vec3 vCol;
out float vA;
void main() {
  int c = int(aCluster + 0.5);
  float w = uW[c];
  vec3 p = aPos;
  gl_Position = uVP * vec4(p, 1.0);
  vA = (0.014 + 0.051 * uEnergy + 0.038 * w * uEnergy) * uGain;
  vCol = uCol[c];
}`;

const FIL_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aInfo; // progress, bundle, seed
uniform mat4 uVP;
uniform float uTime, uEnergy, uGain;
uniform float uAct[8];
uniform float uFront[8];
uniform vec3 uColA[8];
uniform vec3 uColB[8];
out vec3 vCol;
out float vA;
void main() {
  int b = int(aInfo.y + 0.5);
  float pr = aInfo.x;
  float d = 1.0 - abs(pr * 2.0 - 1.0);
  float lit = 1.0 - smoothstep(uFront[b] - 0.18, uFront[b], d);
  float wave = 0.6 + 0.4 * sin(pr * 42.0 - uTime * 2.6 + aInfo.z * 6.2831853);
  vA = (0.012 + uAct[b] * lit * (0.063 + 0.035 * d) * wave * (0.4 + 0.6 * uEnergy)) * uGain;
  vCol = mix(uColA[b], uColB[b], pr);
  vec3 p = aPos + vec3(0.0, sin(uTime * 0.3 + aInfo.z * 20.0) * 0.02 * d, 0.0);
  gl_Position = uVP * vec4(p, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vA;
out vec4 o;
void main() { o = vec4(vCol * vA, 1.0); }`;

const SPARK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aCol;
layout(location=2) in vec2 aI; // intensity, size(px)
uniform mat4 uVP;
uniform float uSizeScale;
out vec3 vCol;
out float vA;
void main() {
  vec4 cp = uVP * vec4(aPos, 1.0);
  gl_Position = cp;
  gl_PointSize = max(1.0, aI.y * uSizeScale * (7.0 / cp.w));
  vCol = aCol;
  vA = aI.x;
}`;

const SPARK_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vA;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 3.0) * 0.45 + exp(-r2 * 22.0) * 2.0;
  o = vec4(vCol * a * vA, 1.0);
}`;

const FS_TRI_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThresh;
out vec4 o;
void main() {
  vec3 c = (texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(1.0, -1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(-1.0, 1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(1.0, 1.0)).rgb) * 0.25;
  float l = max(c.r, max(c.g, c.b));
  o = vec4(c * smoothstep(uThresh, uThresh + 0.5, l), 1.0);
}`;

const COPY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 o;
void main() {
  o = vec4((texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(1.0, -1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(-1.0, 1.0)).rgb +
            texture(uTex, vUv + uTexel * vec2(1.0, 1.0)).rgb) * 0.25, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 o;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.2270270;
  c += texture(uTex, vUv + uDir * 1.3846154).rgb * 0.3162162;
  c += texture(uTex, vUv - uDir * 1.3846154).rgb * 0.3162162;
  c += texture(uTex, vUv + uDir * 3.2307692).rgb * 0.0702703;
  c += texture(uTex, vUv - uDir * 3.2307692).rgb * 0.0702703;
  o = vec4(c, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene, uBloom1, uBloom2;
uniform float uB1, uB2, uExposure;
uniform vec3 uBgIn, uBgOut;
uniform vec2 uRes;
out vec4 o;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 s = texture(uScene, vUv).rgb * uExposure + texture(uBloom1, vUv).rgb * uB1 + texture(uBloom2, vUv).rgb * uB2;
  vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  vec3 bg = mix(uBgIn, uBgOut, smoothstep(0.0, 1.1, length(q)));
  vec3 col = bg + pow(aces(s), vec3(0.76)) + vec3(0.04, 0.082, 0.12) * exp(-dot(q, q) * 7.5);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(col + (n - 0.5) / 255.0, 1.0);
}`;

/* ------------------------------------------------------------------ */
/* GL plumbing                                                         */
/* ------------------------------------------------------------------ */

function makeProgram(gl, vsSrc, fsSrc) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`MIND shader compile failed: ${log}`);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`MIND program link failed: ${gl.getProgramInfoLog(p)}`);
  }
  const cache = new Map();
  return {
    p,
    u(name) {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
      return cache.get(name);
    }
  };
}

function makeVao(gl, attribs, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  for (const a of attribs) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, a.data, a.usage ?? gl.STATIC_DRAW);
    gl.enableVertexAttribArray(a.loc);
    gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, a.stride ?? 0, a.offset ?? 0);
    buffers.push(buf);
  }
  let ibo = null;
  if (indices) {
    ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return { vao, buffers, ibo };
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

export function createMind(canvas, options = {}) {
  const tier = options.quality === "full" ? "full" : "lite";
  const q = QUALITY[tier];
  const seed = (options.seed ?? DEFAULT_SEED) >>> 0;
  const onFrame = options.onFrame ?? null;
  const onLost = options.onLost ?? null;

  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: tier === "full" ? "high-performance" : "low-power",
    preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer)
  });
  if (!gl) return null;

  let floatTargets = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const layout = buildLayout(seed);

  /* ---------------- programs ---------------- */
  let progs;
  try {
    progs = {
      shell: makeProgram(gl, SHELL_VS, SHELL_FS),
      point: makeProgram(gl, POINT_VS, POINT_FS),
      edge: makeProgram(gl, EDGE_VS, LINE_FS),
      fil: makeProgram(gl, FIL_VS, LINE_FS),
      spark: makeProgram(gl, SPARK_VS, SPARK_FS),
      bright: makeProgram(gl, FS_TRI_VS, BRIGHT_FS),
      copy: makeProgram(gl, FS_TRI_VS, COPY_FS),
      blur: makeProgram(gl, FS_TRI_VS, BLUR_FS),
      composite: makeProgram(gl, FS_TRI_VS, COMPOSITE_FS)
    };
  } catch (err) {
    console.warn(err);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }

  /* ---------------- geometry: manifold grid ---------------- */
  const U = q.shellU;
  const V = q.shellV;
  const uv = new Float32Array((U + 1) * (V + 1) * 2);
  for (let j = 0, k = 0; j <= V; j++) {
    for (let i = 0; i <= U; i++) {
      uv[k++] = i / U;
      uv[k++] = j / V;
    }
  }
  // The outer folds use every second vertex of the same grid (one quarter
  // of the triangles). Both index ranges share the shell VAO and UV buffer.
  const shellCount = U * V * 6;
  const veilCount = shellCount / 4;
  const idx = new Uint16Array(shellCount + veilCount);
  let index = 0;
  for (const stride of [1, 2]) {
    for (let j = 0; j < V; j += stride) {
      for (let i = 0; i < U; i += stride) {
        const a = j * (U + 1) + i;
        const b = a + stride * (U + 1);
        idx[index++] = a; idx[index++] = b; idx[index++] = a + stride;
        idx[index++] = a + stride; idx[index++] = b; idx[index++] = b + stride;
      }
    }
  }
  const shellMesh = makeVao(gl, [{ loc: 0, size: 2, data: uv }], idx);

  /* ---------------- geometry: constellations ---------------- */
  const P = q.clusterPoints;
  const ptPos = new Float32Array(MAX_CLUSTERS * P * 3);
  const ptMeta = new Float32Array(MAX_CLUSTERS * P * 2);
  const ptCl = new Float32Array(MAX_CLUSTERS * P);
  const edges = [];
  const edgeKeys = new Set();
  layout.clusters.forEach((cl, ci) => {
    const rng = mulberry32((seed + 101 * (ci + 1)) ^ 0x5bd1e995);
    const base = ci * P;
    for (let i = 0; i < P; i++) {
      const n = base + i;
      const r = Math.pow(rng(), 1.6);
      ptPos[n * 3] = cl.c[0] + gauss(rng) * cl.s[0] * 0.72;
      ptPos[n * 3 + 1] = cl.c[1] + gauss(rng) * cl.s[1] * 0.72;
      ptPos[n * 3 + 2] = cl.c[2] + gauss(rng) * cl.s[2] * 0.72;
      ptMeta[n * 2] = (tier === "lite" ? 1.4 : 1) * (2.25 + 7.6 * Math.pow(r, 3.9));
      ptMeta[n * 2 + 1] = rng();
      ptCl[n] = ci;
    }
    for (let i = 0; i < P; i++) {
      const a = base + i;
      const near = [];
      for (let j = 0; j < P; j++) {
        if (j === i) continue;
        const b = base + j;
        const dx = ptPos[a * 3] - ptPos[b * 3];
        const dy = ptPos[a * 3 + 1] - ptPos[b * 3 + 1];
        const dz = ptPos[a * 3 + 2] - ptPos[b * 3 + 2];
        near.push([dx * dx + dy * dy + dz * dz, b]);
      }
      near.sort((x, y) => x[0] - y[0]);
      for (let k = 0; k < q.knn && k < near.length; k++) {
        const b = near[k][1];
        if (near[k][0] > 0.3) break;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        edges.push(a, b);
      }
    }
  });
  const edgePos = new Float32Array(edges.length * 3);
  const edgeCl = new Float32Array(edges.length);
  edges.forEach((pi, k) => {
    edgePos[k * 3] = ptPos[pi * 3];
    edgePos[k * 3 + 1] = ptPos[pi * 3 + 1];
    edgePos[k * 3 + 2] = ptPos[pi * 3 + 2];
    edgeCl[k] = ptCl[pi];
  });
  const pointMesh = makeVao(gl, [
    { loc: 0, size: 3, data: ptPos },
    { loc: 1, size: 2, data: ptMeta },
    { loc: 2, size: 1, data: ptCl }
  ]);
  const edgeMesh = makeVao(gl, [
    { loc: 0, size: 3, data: edgePos },
    { loc: 1, size: 1, data: edgeCl }
  ]);

  /* ---------------- geometry: filament conduits ---------------- */
  const S = q.samples;
  const bundleCount = Math.min(q.bundles, MAX_BUNDLES);
  const threads = [];
  layout.bundles.slice(0, bundleCount).forEach((bd, bi) => {
    const rng = mulberry32((seed + 7919 * (bi + 1)) ^ 0x27d4eb2d);
    const A = layout.clusters[bd.a];
    const B = layout.clusters[bd.b];
    for (let t = 0; t < q.threads; t++) {
      const oA = [gauss(rng) * A.s[0] * 0.7, gauss(rng) * A.s[1] * 0.7, gauss(rng) * A.s[2] * 0.7];
      const oB = [gauss(rng) * B.s[0] * 0.7, gauss(rng) * B.s[1] * 0.7, gauss(rng) * B.s[2] * 0.7];
      const oC = [gauss(rng) * 0.13, gauss(rng) * 0.14, gauss(rng) * 0.12];
      const ph = rng() * TAU;
      const pts = new Float32Array(S * 3);
      for (let s = 0; s < S; s++) {
        const pr = s / (S - 1);
        const d = 1 - Math.abs(pr * 2 - 1);
        const base = catmullRom(bd.ctrl, pr);
        const fan = Math.pow(1 - d, 1.5);
        const wob = 0.04 * Math.sin(pr * TAU * 2 + ph);
        for (let k = 0; k < 3; k++) {
          pts[s * 3 + k] = base[k] + lerp(oA[k], oB[k], pr) * fan + oC[k] * (0.3 + d) + (k === 1 ? wob : 0);
        }
      }
      threads.push({ bundle: bi, seed: rng(), pts });
    }
  });
  const filVerts = threads.length * (S - 1) * 2;
  const filPos = new Float32Array(filVerts * 3);
  const filInfo = new Float32Array(filVerts * 3);
  {
    let v = 0;
    for (const th of threads) {
      for (let s = 0; s < S - 1; s++) {
        for (const e of [s, s + 1]) {
          filPos[v * 3] = th.pts[e * 3];
          filPos[v * 3 + 1] = th.pts[e * 3 + 1];
          filPos[v * 3 + 2] = th.pts[e * 3 + 2];
          filInfo[v * 3] = e / (S - 1);
          filInfo[v * 3 + 1] = th.bundle;
          filInfo[v * 3 + 2] = th.seed;
          v++;
        }
      }
    }
  }
  const filMesh = makeVao(gl, [
    { loc: 0, size: 3, data: filPos },
    { loc: 1, size: 3, data: filInfo }
  ]);

  /* ---------------- dynamic: pulses + focal flare ---------------- */
  const sparkStride = 8; // pos3 col3 intensity size
  const maxSparks = q.pulses * (q.trail + 1) + 1;
  const sparkData = new Float32Array(maxSparks * sparkStride);
  const sparkMesh = (() => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, sparkData.byteLength, gl.DYNAMIC_DRAW);
    const st = sparkStride * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, st, 24);
    gl.bindVertexArray(null);
    return { vao, buffers: [buf] };
  })();
  const emptyVao = gl.createVertexArray();

  /* ---------------- render targets ---------------- */
  const targets = { scene: null, b1: null, b1t: null, b2: null, b2t: null };
  function makeTarget(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (floatTargets) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }
  function freeTarget(t) {
    if (!t) return;
    gl.deleteFramebuffer(t.fb);
    gl.deleteTexture(t.tex);
  }
  function allocTargets(w, h) {
    for (const key of Object.keys(targets)) {
      freeTarget(targets[key]);
      targets[key] = null;
    }
    const buildAll = () => {
      targets.scene = makeTarget(w, h);
      const w1 = Math.max(2, w >> 1);
      const h1 = Math.max(2, h >> 1);
      targets.b1 = makeTarget(w1, h1);
      targets.b1t = makeTarget(w1, h1);
      if (q.bloomLevels > 1) {
        const w2 = Math.max(2, w >> 2);
        const h2 = Math.max(2, h >> 2);
        targets.b2 = makeTarget(w2, h2);
        targets.b2t = makeTarget(w2, h2);
      }
      for (const t of Object.values(targets)) {
        if (!t) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) return false;
      }
      return true;
    };
    if (buildAll()) return;
    if (floatTargets) {
      floatTargets = false;
      for (const key of Object.keys(targets)) {
        freeTarget(targets[key]);
        targets[key] = null;
      }
      if (buildAll()) return;
    }
    onContextLost();
  }

  /* ---------------- state ---------------- */
  let palette = resolvePalette(options.palette);
  const clusterCol = new Float32Array(MAX_CLUSTERS * 3);
  const bundleColA = new Float32Array(MAX_BUNDLES * 3);
  const bundleColB = new Float32Array(MAX_BUNDLES * 3);
  function applyPalette() {
    const role = (name) => palette[name];
    CLUSTER_ROLES.forEach(([a, t, b], i) => {
      const c = b ? mix3(role(a), role(b), 1 - t) : role(a);
      clusterCol.set(c, i * 3);
    });
    layout.bundles.forEach((bd, i) => {
      bundleColA.set(clusterCol.subarray(bd.a * 3, bd.a * 3 + 3), i * 3);
      bundleColB.set(clusterCol.subarray(bd.b * 3, bd.b * 3 + 3), i * 3);
    });
  }
  applyPalette();

  const energy = new Spring(DORMANT_FLOOR, 1.9);
  const coherence = new Spring(0.2, 1.1);
  const clusterW = Array.from({ length: MAX_CLUSTERS }, () => new Spring(0, 2.2));
  const bundleAct = Array.from({ length: MAX_BUNDLES }, () => new Spring(0, 2.0));
  const bundleFront = Array.from({ length: MAX_BUNDLES }, () => new Spring(0, 2.4));
  const wArr = new Float32Array(MAX_CLUSTERS);
  const actArr = new Float32Array(MAX_BUNDLES);
  const frontArr = new Float32Array(MAX_BUNDLES);

  let phase = "dormant";
  let entropy = 0;
  let harm = 0;
  let time = options.snapshot?.time ?? 4 + (seed % 97) / 10;
  let tokens = 0;
  let streaming = false;
  let pokeTimer = 0;
  let flare = 0;
  let pointerYaw = 0;
  let pointerPitch = 0;
  let pointerTarget = [0, 0];
  const activeClusters = new Set();
  const pulses = [];
  const pulseRng = mulberry32(seed ^ 0xa5a5a5a5);

  if (options.snapshot && options.snapshot.seed === seed) {
    const s = options.snapshot;
    energy.set(clamp(s.energy ?? DORMANT_FLOOR, 0, 1.2));
    coherence.set(clamp(s.coherence ?? 0.2, 0, 1));
    (s.clusterW || []).forEach((v, i) => clusterW[i]?.set(v));
    (s.bundleAct || []).forEach((v, i) => bundleAct[i]?.set(v));
    (s.bundleFront || []).forEach((v, i) => bundleFront[i]?.set(v));
    (s.active || []).forEach((i) => activeClusters.add(i));
    harm = s.harm ?? 0;
    if (energy.x > DORMANT_FLOOR + 0.03) {
      phase = "decaying";
      beginDecay();
    }
  }

  function chooseClusters(text) {
    const h = hashStr(text || `mind-${tokens}-${Date.now()}`);
    const rng = mulberry32(h);
    const order = [0, 1, 2, 3, 4, 5];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order.slice(0, 2 + (h % 2));
  }

  function activate(chosen, strength) {
    activeClusters.clear();
    chosen.forEach((c) => activeClusters.add(c));
    clusterW.forEach((s, i) => {
      s.target = activeClusters.has(i) ? strength : 0.12 * strength;
    });
    let any = false;
    for (let b = 0; b < bundleCount; b++) {
      const bd = layout.bundles[b];
      const on = activeClusters.has(bd.a) || activeClusters.has(bd.b);
      bundleAct[b].target = on ? strength : 0;
      if (on) {
        bundleFront[b].target = 1.2;
        any = true;
      }
    }
    if (!any) {
      bundleAct[0].target = strength;
      bundleFront[0].target = 1.2;
    }
  }

  function beginDecay() {
    energy.target = DORMANT_FLOOR;
    coherence.target = 0.2;
    clusterW.forEach((s) => (s.target = 0));
    bundleAct.forEach((s) => (s.target = 0));
  }

  function spawnPulse() {
    const live = [];
    for (let b = 0; b < bundleCount; b++) if (bundleAct[b].target > 0.05) live.push(b);
    if (!live.length || !threads.length) return;
    let slot = pulses.find((p) => !p.alive);
    if (!slot) {
      if (pulses.length >= q.pulses) return;
      slot = {};
      pulses.push(slot);
    }
    const b = live[Math.floor(pulseRng() * live.length)];
    const pool = threads.filter((t) => t.bundle === b);
    slot.th = pool[Math.floor(pulseRng() * pool.length)];
    slot.dir = pulseRng() < 0.5 ? 1 : -1;
    slot.t = slot.dir > 0 ? 0 : 1;
    slot.speed = 0.32 + pulseRng() * 0.4;
    slot.alive = true;
  }

  function samplePos(th, t, out) {
    const f = clamp(t, 0, 1) * (S - 1);
    const i = Math.min(S - 2, Math.floor(f));
    const u = f - i;
    for (let k = 0; k < 3; k++) out[k] = lerp(th.pts[i * 3 + k], th.pts[(i + 1) * 3 + k], u);
    return out;
  }

  /* ---------------- signal bus ---------------- */
  const api = {
    quality: tier,
    seed,
    reset({ reduced = false } = {}) {
      tokens = 0;
      streaming = false;
      pokeTimer = 0;
      phase = "dormant";
      activeClusters.clear();
      renderStatic({ reduced, state: "dormant", time });
    },
    onInput(text = "", { stream = true, strength = 1 } = {}) {
      tokens = 0;
      streaming = stream;
      pokeTimer = 0;
      phase = "ingesting";
      activate(chooseClusters(text), strength);
      energy.target = 0.55 * strength;
      coherence.target = 0.35;
    },
    onToken(e = 0.5) {
      if (phase === "dormant" || phase === "decaying") api.onInput("", { stream: streaming });
      const ent = clamp(Number(e) || 0, 0, 1);
      entropy = Math.min(1.5, entropy + 0.25 + 0.5 * ent);
      harm += 0.06 * ent;
      tokens++;
      for (let i = 0; i < q.pulsesPerToken; i++) spawnPulse();
    },
    onComplete() {
      streaming = false;
      pokeTimer = 0;
      if (phase !== "dormant") phase = "decaying";
      beginDecay();
    },
    poke(nx, ny) {
      pointerTarget = [clamp(nx, -1, 1), clamp(ny, -1, 1)];
      if (reducedStatic) return;
      entropy = Math.min(1.5, entropy + 0.08);
      if (!streaming && (phase === "dormant" || phase === "decaying" || pokeTimer > 0)) {
        let best = 0;
        let bestD = Infinity;
        projected.forEach((p, i) => {
          const d = (p.x * 2 - 1 - nx) ** 2 + (1 - p.y * 2 - ny) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        });
        if (phase !== "ingesting" && phase !== "resolving") phase = "ingesting";
        activate([best], 0.75);
        energy.target = Math.max(energy.target, 0.42);
        coherence.target = 0.4;
        pokeTimer = 1.5;
      }
      if (pulseRng() < 0.45) spawnPulse();
    },
    setPointer(nx, ny) {
      pointerTarget = [clamp(nx, -1, 1), clamp(ny, -1, 1)];
    },
    setPalette(input) {
      palette = resolvePalette(input);
      applyPalette();
      if (reducedStatic || !running) renderOnce();
    },
    getState() {
      return {
        phase,
        energy: energy.x,
        coherence: coherence.x,
        entropy,
        tokens,
        streaming,
        active: [...activeClusters].sort(),
        pulses: pulses.reduce((n, p) => n + (p.alive ? 1 : 0), 0)
      };
    },
    projectClusters() {
      return projected.map((p, i) => ({ ...p, weight: clusterW[i].x }));
    },
    snapshot() {
      return {
        v: 1,
        seed,
        phase,
        energy: energy.x,
        coherence: coherence.x,
        clusterW: clusterW.map((s) => s.x),
        bundleAct: bundleAct.map((s) => s.x),
        bundleFront: bundleFront.map((s) => s.x),
        active: [...activeClusters],
        harm,
        time,
        at: Date.now()
      };
    },
    start,
    stop,
    renderStatic,
    resize,
    destroy,
    get running() {
      return running;
    }
  };

  /* ---------------- simulation ---------------- */
  const projected = layout.clusters.map(() => ({ x: 0.5, y: 0.5 }));

  function update(dt) {
    time += dt;
    energy.step(dt);
    coherence.step(dt);
    clusterW.forEach((s) => s.step(dt));
    bundleAct.forEach((s) => s.step(dt));
    bundleFront.forEach((s) => s.step(dt));
    entropy *= Math.exp(-dt / 0.35);
    harm += dt * (0.05 + 0.5 * energy.x);

    if (pokeTimer > 0) {
      pokeTimer -= dt;
      if (pokeTimer <= 0 && !streaming) api.onComplete();
    }

    if (phase === "ingesting") {
      let sum = 0;
      let n = 0;
      for (let b = 0; b < bundleCount; b++) {
        if (bundleAct[b].target > 0.05) {
          sum += bundleFront[b].x;
          n++;
        }
      }
      if (n && sum / n > 0.85) {
        phase = "resolving";
        if (streaming) {
          energy.target = 0.95;
          coherence.target = 0.85;
        }
      }
    }

    if (phase === "decaying") {
      const liveP = pulses.some((p) => p.alive);
      if (energy.x < DORMANT_FLOOR + 0.015 && !liveP) {
        phase = "dormant";
        activeClusters.clear();
        bundleFront.forEach((s) => (s.target = 0));
      }
    }

    pointerYaw = lerp(pointerYaw, pointerTarget[0] * 0.08, 1 - Math.exp(-dt * 2));
    pointerPitch = lerp(pointerPitch, pointerTarget[1] * 0.05, 1 - Math.exp(-dt * 2));

    let near = 0;
    for (const p of pulses) {
      if (!p.alive) continue;
      p.t += p.dir * p.speed * dt;
      if (p.t < -0.05 || p.t > 1.05) {
        p.alive = false;
        continue;
      }
      if (1 - Math.abs(p.t * 2 - 1) > 0.72) near++;
    }
    const targetFlare = Math.min(1, near / q.flareNorm);
    flare = lerp(flare, targetFlare, 1 - Math.exp(-dt * 5));
  }

  /* ---------------- render ---------------- */
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let quality = 1;
  let vp = null;
  let eye = [0, 0, 7];
  const tmp = [0, 0, 0];

  function resize() {
    if (lost || destroyed) return;
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, rect.width);
    cssH = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, q.dprCap) * quality;
    const w = Math.max(2, Math.round(cssW * dpr));
    const h = Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h || !targets.scene) {
      canvas.width = w;
      canvas.height = h;
      allocTargets(w, h);
    }
    if (!running) renderOnce();
  }

  function camera() {
    const aspect = canvas.width / canvas.height;
    const tanH = Math.tan(FOV / 2);
    const D = Math.max(FIT_H / tanH, FIT_W / (aspect * tanH)) + 1.2;
    const yaw = 0.06 * Math.sin(time * 0.05) + pointerYaw;
    const pitch = 0.04 * Math.sin(time * 0.037) + pointerPitch;
    eye = [D * Math.sin(yaw) * Math.cos(pitch), D * Math.sin(pitch), D * Math.cos(yaw) * Math.cos(pitch)];
    const proj = perspective(FOV, aspect, 0.1, 60);
    const view = lookAt(eye, [0, 0, 0], [0, 1, 0]);
    vp = mul4(proj, view);
    layout.clusters.forEach((cl, i) => {
      const [x, y, z] = cl.c;
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      projected[i].x = (cx / cw) * 0.5 + 0.5;
      projected[i].y = 1 - ((cy / cw) * 0.5 + 0.5);
    });
  }

  function drawScene() {
    const E = energy.x;
    const sizeScale = clamp(canvas.height / 620, 0.6, 2.2);
    for (let i = 0; i < MAX_CLUSTERS; i++) wArr[i] = clusterW[i].x;
    for (let b = 0; b < MAX_BUNDLES; b++) {
      actArr[b] = bundleAct[b].x;
      frontArr[b] = bundleFront[b].x;
    }
    const gainScale = floatTargets ? 1 : 0.6;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene.fb);
    gl.viewport(0, 0, targets.scene.w, targets.scene.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    // 2. Interference manifold
    {
      const pr = progs.shell;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u("uVP"), false, vp);
      gl.uniform3fv(pr.u("uEye"), eye);
      gl.uniform1f(pr.u("uTime"), time);
      gl.uniform1f(pr.u("uAmp"), 0.25 + 0.95 * E);
      gl.uniform1f(pr.u("uNoise"), (0.05 + 0.25 * E) * (1.2 - coherence.x * 0.7));
      gl.uniform1f(pr.u("uEntropy"), entropy);
      gl.uniform1f(pr.u("uHarm"), harm);
      gl.uniform2f(pr.u("uGrid"), q.grid[0], q.grid[1]);
      const shellGain = (0.21 + 0.76 * E) * gainScale * (tier === "lite" ? 1.1 : 1);
      gl.bindVertexArray(shellMesh.vao);
      for (let s = 0; s < q.shells; s++) {
        const sh = layout.shells[s];
        const spinA = sh.tilt[2] + time * sh.spin * (0.4 + E) + harm * 0.15 * Math.sign(sh.spin);
        gl.uniformMatrix3fv(pr.u("uRot"), false, euler3(sh.tilt[0], sh.tilt[1], spinA));
        gl.uniform4f(pr.u("uP0"), sh.R0, sh.W, sh.squash, sh.twist);
        gl.uniform4f(pr.u("uP1"), sh.k[0], sh.k[1], sh.k[2], sh.phase);
        gl.uniform3fv(pr.u("uColA"), palette[sh.colors[0]]);
        gl.uniform3fv(pr.u("uColB"), palette[sh.colors[1]]);
        gl.uniform1i(pr.u("uVeil"), 0);
        gl.uniform1f(pr.u("uGain"), shellGain);
        gl.drawElements(gl.TRIANGLES, shellCount, gl.UNSIGNED_SHORT, 0);
        if (quality >= 0.8) {
          gl.uniform1i(pr.u("uVeil"), 1);
          gl.uniform1f(pr.u("uGain"), shellGain * 0.155);
          gl.drawElements(gl.TRIANGLES, veilCount, gl.UNSIGNED_SHORT, shellCount * Uint16Array.BYTES_PER_ELEMENT);
        }
      }
    }

    // 4. Filament conduits
    {
      const pr = progs.fil;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u("uVP"), false, vp);
      gl.uniform1f(pr.u("uTime"), time);
      gl.uniform1f(pr.u("uEnergy"), E);
      // Full tier packs 56 threads/bundle; thin them out on small canvases so the knot never washes out.
      const density = tier === "full" ? clamp(cssW / 1100, 0.5, 1) : 1;
      gl.uniform1f(pr.u("uGain"), (tier === "lite" ? 2.2 : 1) * gainScale * density);
      gl.uniform1fv(pr.u("uAct"), actArr);
      gl.uniform1fv(pr.u("uFront"), frontArr);
      gl.uniform3fv(pr.u("uColA"), bundleColA);
      gl.uniform3fv(pr.u("uColB"), bundleColB);
      gl.bindVertexArray(filMesh.vao);
      gl.drawArrays(gl.LINES, 0, filVerts);
    }

    // 3. Peripheral constellations (edges, then nodes)
    {
      const pr = progs.edge;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u("uVP"), false, vp);
      gl.uniform1f(pr.u("uEnergy"), E);
      gl.uniform1f(pr.u("uTime"), time);
      gl.uniform1f(pr.u("uGain"), gainScale);
      gl.uniform1fv(pr.u("uW"), wArr);
      gl.uniform3fv(pr.u("uCol"), clusterCol);
      gl.bindVertexArray(edgeMesh.vao);
      gl.drawArrays(gl.LINES, 0, edgePos.length / 3);
    }
    {
      const pr = progs.point;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u("uVP"), false, vp);
      gl.uniform1f(pr.u("uTime"), time);
      gl.uniform1f(pr.u("uEnergy"), E);
      gl.uniform1f(pr.u("uSizeScale"), sizeScale * Math.max(1, dpr / 1.25));
      gl.uniform1f(pr.u("uGain"), gainScale);
      gl.uniform1fv(pr.u("uW"), wArr);
      gl.uniform3fv(pr.u("uCol"), clusterCol);
      gl.bindVertexArray(pointMesh.vao);
      gl.drawArrays(gl.POINTS, 0, ptCl.length);
    }

    // 5. Signal pulses + focal flare
    {
      let n = 0;
      const put = (x, y, z, c, inten, size) => {
        const o = n * sparkStride;
        sparkData[o] = x; sparkData[o + 1] = y; sparkData[o + 2] = z;
        sparkData[o + 3] = c[0]; sparkData[o + 4] = c[1]; sparkData[o + 5] = c[2];
        sparkData[o + 6] = inten; sparkData[o + 7] = size;
        n++;
      };
      const pc = [0, 0, 0];
      for (const p of pulses) {
        if (!p.alive) continue;
        const bA = bundleColA.subarray(p.th.bundle * 3, p.th.bundle * 3 + 3);
        const bB = bundleColB.subarray(p.th.bundle * 3, p.th.bundle * 3 + 3);
        for (let k = 0; k <= q.trail; k++) {
          const tt = p.t - p.dir * k * 0.014;
          if (tt < 0 || tt > 1) continue;
          samplePos(p.th, tt, tmp);
          for (let c = 0; c < 3; c++) pc[c] = lerp(bA[c], bB[c], tt) * 0.75 + 0.3;
          const fade = 1 - k / (q.trail + 1);
          put(tmp[0], tmp[1], tmp[2], pc, (k === 0 ? 0.67 : 0.25) * fade * fade * gainScale, k === 0 ? 5.2 : 4);
        }
      }
      if (flare > 0.01) {
        put(0, 0, 0, [1, 0.93, 0.8], flare * 0.11 * gainScale, 14 + 66 * flare);
      }
      if (n) {
        const pr = progs.spark;
        gl.useProgram(pr.p);
        gl.uniformMatrix4fv(pr.u("uVP"), false, vp);
        gl.uniform1f(pr.u("uSizeScale"), sizeScale * Math.max(1, dpr / 1.25));
        gl.bindVertexArray(sparkMesh.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, sparkMesh.buffers[0]);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparkData.subarray(0, n * sparkStride));
        gl.drawArrays(gl.POINTS, 0, n);
      }
    }
    gl.bindVertexArray(null);
  }

  function pass(prog, target, setup) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height);
    setup(prog);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function bindTex(prog, name, unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.u(name), unit);
  }

  function blur(src, tmpT) {
    pass(progs.blur, tmpT, (pr) => {
      bindTex(pr, "uTex", 0, src.tex);
      gl.uniform2f(pr.u("uDir"), 1 / src.w, 0);
    });
    pass(progs.blur, src, (pr) => {
      bindTex(pr, "uTex", 0, tmpT.tex);
      gl.uniform2f(pr.u("uDir"), 0, 1 / tmpT.h);
    });
  }

  function renderFrame() {
    if (!targets.scene) resize();
    camera();
    drawScene();
    gl.disable(gl.BLEND);
    const sc = targets.scene;
    pass(progs.bright, targets.b1, (pr) => {
      bindTex(pr, "uTex", 0, sc.tex);
      gl.uniform2f(pr.u("uTexel"), 0.5 / sc.w, 0.5 / sc.h);
      gl.uniform1f(pr.u("uThresh"), floatTargets ? 0.35 : 0.3);
    });
    blur(targets.b1, targets.b1t);
    if (targets.b2) {
      pass(progs.copy, targets.b2, (pr) => {
        bindTex(pr, "uTex", 0, targets.b1.tex);
        gl.uniform2f(pr.u("uTexel"), 0.5 / targets.b1.w, 0.5 / targets.b1.h);
      });
      blur(targets.b2, targets.b2t);
      blur(targets.b2, targets.b2t);
    }
    pass(progs.composite, null, (pr) => {
      bindTex(pr, "uScene", 0, sc.tex);
      bindTex(pr, "uBloom1", 1, targets.b1.tex);
      bindTex(pr, "uBloom2", 2, (targets.b2 || targets.b1).tex);
      gl.uniform1f(pr.u("uB1"), 1.3);
      gl.uniform1f(pr.u("uB2"), targets.b2 ? 0.7 : 0);
      gl.uniform1f(pr.u("uExposure"), floatTargets ? 1.05 : 1.6);
      gl.uniform3fv(pr.u("uBgIn"), palette.bgIn);
      gl.uniform3fv(pr.u("uBgOut"), palette.bgOut);
      gl.uniform2f(pr.u("uRes"), canvas.width, canvas.height);
    });
  }

  function renderOnce() {
    if (lost || destroyed) return;
    renderFrame();
    onFrame?.(api.getState(), api);
  }

  /* Reduced-motion / poster: one crystallized frame, no loop. */
  let reducedStatic = false;
  function renderStatic(opts = {}) {
    if (lost || destroyed) return;
    reducedStatic = Boolean(opts.reduced);
    if (reducedStatic) {
      stop();
      streaming = false;
      pokeTimer = 0;
      phase = "static";
      // A static trace is complete even though no token timers ran.
      if (opts.trace) {
        tokens = opts.trace.tokens.length;
        activate(chooseClusters(opts.trace.input), 1);
      }
    }
    const crystallized = opts.state ?? (phase === "dormant" ? (opts.reduced ? "dormant" : "resolving") : "resolving");
    const saved = { time };
    time = opts.time ?? 12.4;
    if (crystallized === "dormant") {
      energy.set(DORMANT_FLOOR + 0.04);
      coherence.set(0.25);
      clusterW.forEach((s) => s.set(0));
      bundleAct.forEach((s) => s.set(0));
      bundleFront.forEach((s) => s.set(0));
      pulses.forEach((p) => (p.alive = false));
      flare = 0;
      entropy = 0;
    } else {
      const chosen = activeClusters.size ? [...activeClusters] : [0, 3, 4];
      activate(chosen, 1);
      energy.set(opts.energy ?? 0.78);
      coherence.set(0.8);
      clusterW.forEach((s) => s.set(s.target));
      bundleAct.forEach((s) => s.set(s.target));
      bundleFront.forEach((s, b) => s.set(bundleAct[b].x > 0.05 ? 1.2 : 0));
      entropy = 0.35;
      pulses.forEach((p) => (p.alive = false));
      const prng = mulberry32(seed ^ 0x1234567);
      const live = threads.filter((t) => bundleAct[t.bundle].x > 0.05);
      const count = Math.min(q.pulses, tier === "full" ? 90 : 12);
      for (let i = 0; i < count && live.length; i++) {
        const slot = pulses[i] || (pulses[i] = {});
        slot.th = live[Math.floor(prng() * live.length)];
        slot.dir = prng() < 0.5 ? 1 : -1;
        slot.t = 0.08 + prng() * 0.84;
        slot.speed = 0.4;
        slot.alive = true;
      }
      let near = 0;
      for (const p of pulses) if (p.alive && 1 - Math.abs(p.t * 2 - 1) > 0.72) near++;
      flare = Math.min(1, near / q.flareNorm);
    }
    renderOnce();
    if (opts.restoreTime) time = saved.time;
  }

  /* ---------------- loop ---------------- */
  let running = false;
  let rafId = 0;
  let last = 0;
  let acc = 0;
  let slowFrames = 0;
  function tick(now) {
    rafId = 0;
    if (!running || lost || destroyed) return;
    const idle = phase === "dormant" && !pulses.some((p) => p.alive);
    const interval = 1000 / (idle ? q.dormantFps : q.fps);
    const elapsed = now - last;
    if (elapsed >= interval - 1) {
      const dt = Math.min(0.05, elapsed / 1000);
      last = now;
      const t0 = performance.now();
      update(dt);
      renderFrame();
      onFrame?.(api.getState(), api);
      const cost = performance.now() - t0;
      acc = lerp(acc, cost, 0.1);
      if (acc > (tier === "full" ? 14 : 9)) slowFrames++;
      else slowFrames = Math.max(0, slowFrames - 1);
      if (slowFrames > 90 && quality > 0.6) {
        quality = Math.max(0.6, quality * 0.8);
        slowFrames = 0;
        resize();
      }
    }
    rafId = requestAnimationFrame(tick);
  }
  function start() {
    if (running || lost || destroyed) return;
    if (reducedStatic) {
      // Discard the frozen pose, retaining the last run's count.
      reducedStatic = false;
      phase = "dormant";
      activeClusters.clear();
      renderStatic({ state: "dormant", time });
    }
    running = true;
    last = performance.now();
    rafId = requestAnimationFrame(tick);
  }
  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /* ---------------- lifecycle ---------------- */
  let lost = false;
  let destroyed = false;
  const onContextLost = () => {
    lost = true;
    stop();
    onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  const ro = "ResizeObserver" in window ? new ResizeObserver(() => resize()) : null;
  ro?.observe(canvas);

  function destroy() {
    if (destroyed) return;
    stop();
    destroyed = true;
    ro?.disconnect();
    canvas.removeEventListener("webglcontextlost", onContextLost);
    for (const key of Object.keys(targets)) freeTarget(targets[key]);
    for (const mesh of [shellMesh, pointMesh, edgeMesh, filMesh, sparkMesh]) {
      mesh.buffers.forEach((b) => gl.deleteBuffer(b));
      if (mesh.ibo) gl.deleteBuffer(mesh.ibo);
      gl.deleteVertexArray(mesh.vao);
    }
    gl.deleteVertexArray(emptyVao);
    Object.values(progs).forEach((pr) => gl.deleteProgram(pr.p));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  resize();
  if (lost) {
    destroy();
    return null;
  }
  return api;
}

/* ------------------------------------------------------------------ */
/* Both sources use milliseconds from the start of the run (t) and a
 * normalized entropy signal (e). Recorded samples also retain raw bits. */
export function simulateTrace(text, { maxTokens = 140, rate = 44 } = {}) {
  const input = String(text ?? "").slice(0, 400);
  const h = hashStr(input || "mind");
  const rng = mulberry32(h ^ 0x51ed270b);
  const words = input.split(/\s+/).filter(Boolean).length;
  const n = Math.min(maxTokens, 32 + Math.floor(rng() * 60) + words * 2);
  const tokens = [];
  let t = 180 + rng() * 160;
  for (let i = 0; i < n; i++) {
    if (i > 0 && rng() < 0.06) t += 120 + rng() * 220;
    t += (1000 / rate) * (0.55 + rng() * 0.9);
    const spike = rng() < 0.1;
    tokens.push({ t: Math.round(t), e: Number((spike ? 0.75 + rng() * 0.25 : 0.12 + rng() * 0.45).toFixed(3)) });
  }
  return { version: 1, source: "simulated", label: "SIMULATED · NO MODEL CONNECTED", input, tokens };
}

export function playTrace(mind, trace, { onToken, onDone, speed = 1 } = {}) {
  const list = Array.isArray(trace?.tokens) ? trace.tokens : [];
  let i = 0;
  let timer = 0;
  let done = false;
  const t0 = performance.now();
  mind.onInput(trace?.input ?? "", { stream: true });
  const step = () => {
    if (done) return;
    const elapsed = (performance.now() - t0) * speed;
    while (i < list.length && list[i].t <= elapsed) {
      mind.onToken(list[i].e);
      onToken?.(list[i], i, list.length);
      i++;
    }
    if (i >= list.length) {
      done = true;
      mind.onComplete();
      onDone?.(list.length);
      return;
    }
    timer = setTimeout(step, 16);
  };
  timer = setTimeout(step, 16);
  return {
    cancel({ silent = false } = {}) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!silent) mind.onComplete();
    },
    get done() {
      return done;
    }
  };
}
