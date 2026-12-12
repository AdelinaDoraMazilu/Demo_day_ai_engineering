// Surfaces. The room's light was calculated once in Blender and is stored in light maps, one layer per lamp that can be
// switched. Here those layers are mixed, coloured by the surface, and given reflections that move with the viewer.
import * as THREE from "three";

// shared by every surface, so one assignment updates the whole room
export const light = {
  uLamp: { value: new Float32Array(11) },            // 1-8 the slots, 9 the zigzag, 10 what comes in through the open gate
  uStairs: { value: 0 }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorY: { value: 0 }, uInMirror: { value: 0 }, uTime: { value: 0 },
  uCyan: { value: new THREE.Color(0, 0.72, 1) }, uDoorTint: { value: new THREE.Color(0.72, 0.87, 1) }, uGlow: { value: Array.from({ length: 32 }, () => new THREE.Vector4()) },
};

const VERT = `invariant gl_Position; attribute vec2 uv1; out vec3 vW, vN; out vec4 vC; out vec2 vL, vU;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = mat3(modelMatrix) * normal; vC = color;
  #ifdef LOGO
  vU = uv; vL = uv1;
  #else
  vU = uv; vL = uv;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const COMMON = `in vec3 vW, vN; in vec4 vC; in vec2 vL, vU; out vec4 o;
uniform sampler2D tBase, tA, tB, tC, tD, tEnv, tEnvLit, tDetail, tLogo, tMirror;
uniform float uPeak, uLamp[11], uStairs, uInMirror; uniform vec3 uS[4], uCyan, uDoorTint, uMin, uMax, uProbe, uEye; uniform mat4 uMirrorM; uniform float uMirrorY;
vec2 around(vec3 d) { d = normalize(d); return vec2(atan(d.x, -d.z) / 6.2831853 + .5, asin(clamp(d.y, -1., 1.)) / 3.14159265 + .5); }
vec3 env(sampler2D t, vec2 q, float lod) { vec3 c = textureLod(t, q, lod).rgb; return c * c * 8.; }
// a picture of the room taken from one point, corrected for where this surface really is
vec3 boxed(vec3 p, vec3 r) { vec3 a = (uMax - p) / r, b = (uMin - p) / r, m = max(a, b); return p + r * min(min(m.x, m.y), m.z) - uProbe; }
`;

const LIT = `${COMMON}
void main() {
  vec3 N = normalize(vN), V = normalize(uEye - vW); if (!gl_FrontFacing) N = -N;
  vec3 an = abs(N); vec2 dq = an.y > .6 ? vW.xz : an.x > .6 ? vW.zy : vW.xy; vec4 dirt = texture(tDetail, dq * .21);
  vec3 albedo = vC.rgb; float rough = clamp(vC.a + (dirt.r - .5) * .22, .04, 1.);
  #ifdef LOGO
  albedo = texture(tLogo, vU).rgb; rough = .24 + (dirt.r - .5) * .12;
  #endif
  albedo *= 1. - .07 * smoothstep(.45, 1., dirt.g);

  vec3 b = texture(tBase, vL).rgb, l = b * b * uPeak; float cy = 0., door = 0.;
  #if defined(LAMPS_ALL)
  vec3 a1 = texture(tA, vL).rgb, a2 = texture(tB, vL).rgb, a3 = texture(tC, vL).rgb, a4 = texture(tD, vL).rgb; a1 *= a1; a2 *= a2; a3 *= a3;
  cy = dot(a1 * uS[0], vec3(uLamp[1], uLamp[2], uLamp[3])) + dot(a2 * uS[1], vec3(uLamp[4], uLamp[5], uLamp[6])) + dot(a3 * uS[2], vec3(uLamp[7], uLamp[8], uLamp[9]));
  door = a4.r * a4.r * uS[3].x * uLamp[10]; float st = a4.g * 2.;
  #ifdef MOVING
  l *= mix(st, 1., uStairs);
  #else
  l *= mix(1., st, uStairs);
  #endif
  #elif defined(LAMPS_FAR)
  vec3 a1 = texture(tA, vL).rgb, a2 = texture(tB, vL).rgb; a1 *= a1;
  cy = dot(a1 * uS[0], vec3((uLamp[1] + uLamp[2] + uLamp[3]) / 3., (uLamp[4] + uLamp[8]) / 2., (uLamp[5] + uLamp[6] + uLamp[7]) / 3.)); door = a2.r * a2.r * uS[1].x * uLamp[10]; l *= mix(1., a2.g * 2., uStairs);
  #elif defined(LAMPS_DECK)
  vec3 a1 = texture(tA, vL).rgb; door = a1.r * a1.r * uS[0].x * uLamp[10];
  #endif
  l += cy * uCyan + door * uDoorTint;
  vec3 c = albedo * l;

  if (uInMirror < .5) {
    float nv = clamp(dot(N, V), 0., 1.), lum = dot(l, vec3(.3, .55, .15)), lit = (uLamp[1] + uLamp[2] + uLamp[3] + uLamp[4] + uLamp[5] + uLamp[6] + uLamp[7] + uLamp[8]) / 8.;
    vec3 R = reflect(-V, N); vec2 q = around(boxed(vW, R)); float lod = 8.4 * pow(rough, .58);   // the rougher, the blurrier
    vec3 e = env(tEnv, q, lod);
    #ifndef LAMPS_DECK
    e += env(tEnvLit, q, lod) * lit;
    #endif
    float f = .045 + (max(1. - rough, .045) - .045) * pow(1. - nv, 5.);
    #ifdef MIRROR
    vec4 m = uMirrorM * vec4(vW, 1.); vec2 mq = m.xy / m.w; float far = length(uEye - vW);
    float ml = 1.1 + rough * 5. + (dirt.r - .5) * 2.6; vec2 wob = (dirt.rg - .5) * .006;
    vec3 refl = textureLod(tMirror, mq + wob, clamp(ml, 0., 6.)).rgb * .62 + textureLod(tMirror, mq + wob, clamp(ml + 2.2, 0., 7.)).rgb * .38;
    // only the floor the mirror was made for; the other level, and stairs that have left the floor, reflect the panorama
    float own = step(abs(vW.y - uMirrorY), .06) * step(.9, N.y) * step(vC.a, .3);
    float fm = (.10 + .62 * pow(1. - nv, 3.6)) * (1. - .25 * smoothstep(.5, 1., dirt.g)); e = mix(e * smoothstep(0., .42, lum), min(refl, vec3(6.)), own); f = mix(f, fm, own);
    c = c * (1. - f * .7) + e * f;
    #else
    c = c * (1. - f) + e * f * smoothstep(0., .42, lum);
    #endif
  }
  o = vec4(c, 1.);
}`;

// tubes, digits and light lines: dark glass while off, saturated light with a hot core while on
const GLOW = `${COMMON} uniform vec4 uGlow[32];
void main() {
  vec4 g = uGlow[int(vU.x * 32. + .5)]; vec3 N = normalize(vN), V = normalize(uEye - vW); float nv = abs(dot(N, V)), on = g.a;
  vec3 off = mix(vec3(.020, .045, .075), vec3(.16, .23, .30), pow(1. - nv, 2.5)); if (uInMirror < .5) off += env(tEnv, around(boxed(vW, reflect(-V, N))), 2.) * .05;
  vec3 hot = g.rgb * ((1. - vU.y) * 2.) * mix(.72, 1.08, nv * nv); o = vec4(mix(off, hot, on), 1.);
}`;

// the real Earth (NASA, 22 March 2022) below the deck, and stars where it is dark. AZ and EL: the part of the sky the picture covers
const SKY = `in vec3 vD; out vec4 o; uniform sampler2D tEarth; uniform float uReady;
float h1(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vD); vec2 q = vec2((degrees(atan(d.x, -d.z)) + 128.) / 256., (degrees(asin(d.y)) + 52.) / 61.);
  vec3 c = vec3(0.); if (q.x > 0. && q.x < 1. && q.y < 1.) { c = textureLod(tEarth, vec2(q.x, max(q.y, 0.)), 0.).rgb; c = pow(c, vec3(2.2)) * 1.22 * uReady; }
  vec3 g = d * 62., i = floor(g), f = fract(g) - .5, j = vec3(h1(i), h1(i + 7.), h1(i + 13.)) - .5; float s = h1(i + 21.);
  c += smoothstep(.10 + .05 * s, .0, length(f - j * .6)) * step(.74, s) * (.25 + 1.5 * pow(h1(i + 31.), 5.)) * mix(vec3(.75, .86, 1.), vec3(1.), s) * (1. - smoothstep(.0, .06, c.b));
  o = vec4(c, 1.);
}`;
export function sky() {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "out vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }", fragmentShader: SKY, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: { tEarth: { value: null }, uReady: { value: 0 } } });
  const o = new THREE.Mesh(new THREE.IcosahedronGeometry(50, 3), m); o.frustumCulled = false; o.renderOrder = -1; return o;
}
export async function loadEarth(base, small) { const t = data(await new THREE.TextureLoader().loadAsync(`${base}earth${small ? "-small" : ""}.webp`)); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }

// a display: its picture shines, with a little reflection of the room on the glass
const SCREEN = (c) => `${c} uniform sampler2D tMap; void main() { vec3 N = normalize(vN), V = normalize(uEye - vW); vec3 m = texture(tMap, vU).rgb; o = vec4(m * 1.18 + env(tEnv, around(boxed(vW, reflect(-V, N))), 1.5) * (.03 + .5 * pow(1. - abs(dot(N, V)), 5.)), 1.); }`;
export const screen = ({ eye }) => (map) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT.replace("attribute vec2 uv1;", "in vec2 uv1;").replace("vC = color;", "vC = vec4(1.);"), fragmentShader: SCREEN(COMMON), uniforms: { ...light, tMap: { value: map }, tEnv: { value: T.env_bay }, uMin: { value: BAY.uMin }, uMax: { value: BAY.uMax }, uProbe: { value: BAY.uProbe }, uEye: eye } });

const T = {};
const data = (t, mip = true) => { t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = 4; return t; };

export function detail(size = 256) {
  // fine wear for every surface: smudges that change the shine, and a little grime. Made here, so nothing has to be downloaded
  const rnd = ((a) => () => ((a = (a * 16807) % 2147483647) - 1) / 2147483646)(77), layer = (n) => { const g = new Float32Array(n * n).map(rnd); return (x, y) => { x *= n; y *= n; const x0 = Math.floor(x), y0 = Math.floor(y), s = (t) => t * t * (3 - 2 * t), fx = s(x - x0), fy = s(y - y0), at = (i, j) => g[((j + n) % n) * n + ((i + n) % n)]; return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy; }; };
  const L = [4, 8, 16, 32, 64, 128].map(layer), M = [5, 11, 23, 47, 96].map(layer), px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4, a = L.reduce((s, f, k) => s + f(u, v) * 0.5 ** (k * 0.75), 0) / L.reduce((s, _, k) => s + 0.5 ** (k * 0.75), 0), b = M.reduce((s, f, k) => s + f(u, v) * 0.5 ** (k * 0.6), 0) / M.reduce((s, _, k) => s + 0.5 ** (k * 0.6), 0);
    px[i] = Math.max(0, Math.min(255, (a - 0.5) * 420 + 128)); px[i + 1] = Math.max(0, Math.min(255, (b - 0.5) * 480 + 110)); px[i + 2] = 128; px[i + 3] = 255;
  }
  const t = data(new THREE.DataTexture(px, size, size)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export async function loadLight(base) {
  // the model counts picture rows from the top, the panoramas are read from the bottom
  const L = new THREE.TextureLoader(), get = async (n) => { const t = data(await L.loadAsync(`${base}light/${n}.webp`), n.startsWith("env")); t.flipY = n.startsWith("env"); t.needsUpdate = true; return t; }, info = await (await fetch(`${base}light.json`)).json();
  const names = ["gate", "gate_a", "gate_b", "gate_c", "gate_d", "room", "room_a", "room_b", "move", "move_a", "move_b", "move_c", "move_d", "deck", "deck_a", "env_bay", "env_lit", "env_deck"];
  (await Promise.all(names.map((n) => get(n)))).forEach((t, i) => (T[names[i]] = t)); for (const n of ["env_bay", "env_lit", "env_deck"]) T[n].wrapS = THREE.RepeatWrapping;
  T.logo = await L.loadAsync(`${base}logos.webp`); T.logo.colorSpace = THREE.SRGBColorSpace; T.logo.anisotropy = 8; T.logo.flipY = false; T.logo.needsUpdate = true; T.detail = detail(); T.info = info; return T;
}

// the reflected picture of the bay and of the deck, and the box each one covers (x, up, towards the player)
const BAY = { uMin: new THREE.Vector3(-10.8, -5.75, 0), uMax: new THREE.Vector3(10.8, 6.1, 24), uProbe: new THREE.Vector3(0, -1.2, 10), env: "env_bay" };
const DECK = { uMin: new THREE.Vector3(-5.6, -2.24, -30), uMax: new THREE.Vector3(5.6, 4.7, -1.4), uProbe: new THREE.Vector3(0, 1, -6), env: "env_deck" };

export function lit(map, { eye, mirror = null, logo = false, moving = false } = {}) {
  const box = map === "deck" ? DECK : BAY, s = T.info.lamps[map], v = (i) => new THREE.Vector3(s[i] || 0, s[i + 1] || 0, s[i + 2] || 0), defines = { [map === "deck" ? "LAMPS_DECK" : map === "room" ? "LAMPS_FAR" : "LAMPS_ALL"]: 1 };
  if (logo) defines.LOGO = 1; if (moving) defines.MOVING = 1; if (mirror) defines.MIRROR = 1;
  const t = (n) => ({ value: T[`${map}_${n}`] || null });
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT.replace("attribute", "in"), fragmentShader: LIT, defines, vertexColors: true, side: THREE.DoubleSide, uniforms: { ...light, tBase: { value: T[map] }, tA: t("a"), tB: t("b"), tC: t("c"), tD: t("d"), tEnv: { value: T[box.env] }, tEnvLit: { value: T.env_lit }, tDetail: { value: T.detail }, tLogo: { value: T.logo }, tMirror: mirror || { value: null }, uPeak: { value: T.info.peak }, uS: { value: [v(0), v(3), v(6), v(9)] }, uMin: { value: box.uMin }, uMax: { value: box.uMax }, uProbe: { value: box.uProbe }, uEye: eye } });
}

export function glow({ eye }) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT.replace("attribute vec2 uv1;", "in vec2 uv1;").replace("vC = color;", "vC = vec4(1.);"), fragmentShader: GLOW, side: THREE.DoubleSide, uniforms: { ...light, tEnv: { value: T.env_bay }, uMin: { value: BAY.uMin }, uMax: { value: BAY.uMax }, uProbe: { value: BAY.uProbe }, uEye: eye } });
}
