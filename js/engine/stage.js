// Draws a scene: floor mirror, the picture itself in high dynamic range, glow around bright lights, then the final colours.
// Nothing is drawn unless something changed, and the resolution adapts to the visitor's graphics chip.
import * as THREE from "three";

const TRI = new THREE.BufferGeometry();
TRI.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const VERT = "out vec2 v; void main() { v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";
const pass = (frag, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: `in vec2 v; out vec4 o;\n${frag}`, uniforms, depthTest: false, depthWrite: false });

// keep only what is brighter than white, then blur it step by step into a soft halo
// first only the distances, so that no surface is coloured in and then painted over by a nearer one
const DEPTH = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "invariant gl_Position; void main() { vec4 w = modelMatrix * vec4(position, 1.); gl_Position = projectionMatrix * viewMatrix * w; }", fragmentShader: "void main() {}", colorWrite: false, side: THREE.DoubleSide });
const DOWN = `uniform sampler2D t; uniform vec2 px; uniform float cut;
void main() {
  vec3 c = texture(t, v).rgb * 4. + texture(t, v + px).rgb + texture(t, v - px).rgb + texture(t, v + vec2(px.x, -px.y)).rgb + texture(t, v + vec2(-px.x, px.y)).rgb;
  c = min(c / 8., 12.); if (cut > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(cut, cut + .6, l); } o = vec4(c, 1.);
}`;
const UP = `uniform sampler2D t; uniform vec2 px; uniform float k;
void main() {
  vec3 c = texture(t, v + vec2(-px.x * 2., 0.)).rgb + texture(t, v + vec2(px.x * 2., 0.)).rgb + texture(t, v + vec2(0., px.y * 2.)).rgb + texture(t, v - vec2(0., px.y * 2.)).rgb;
  c += 2. * (texture(t, v + px).rgb + texture(t, v - px).rgb + texture(t, v + vec2(px.x, -px.y)).rgb + texture(t, v + vec2(-px.x, px.y)).rgb); o = vec4(c / 12. * k, 1.);
}`;
const FINAL = `uniform sampler2D tScene, tGlow; uniform float exposure, glow, fade; uniform vec2 size;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = (texture(tScene, v).rgb + texture(tGlow, v).rgb * glow) * exposure;
  c = mix(c, .76 + .24 * (1. - exp(-(c - .76) / .24)), step(.76, c));          // highlights roll off instead of clipping
  c = pow(max(c, 0.), vec3(1. / 2.2));
  vec2 q = (v - .5) * vec2(min(size.x / size.y, 1.8) / 1.5, 1.); c *= 1. - dot(q, q) * .26;
  o = vec4(c * fade + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

// the pictures that lead to the final one: the room, the halo, and the mirrored room
class Layers {
  constructor(samples) {
    const half = { type: THREE.HalfFloatType, depthBuffer: false }; this.hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }); this.halo = [0, 1, 2, 3, 4, 5].map(() => new THREE.WebGLRenderTarget(4, 4, half));
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  }
  size(w, h) { this.hdr.setSize(w, h); this.halo.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)))); this.mirror.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); this.w = w; this.h = h; return this; }
  free() { for (const t of [this.hdr, this.mirror, ...this.halo]) t.dispose(); }
}

export class Stage {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" }));
    r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.setPixelRatio(1);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(54, 1, 0.06, 900); this.quad = new THREE.Mesh(TRI); this.quad.frustumCulled = false; this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mirror = { on: false, y: 0, cam: new THREE.PerspectiveCamera(), matrix: { value: new THREE.Matrix4() }, picture: { value: null }, hide: [] };
    this.down = pass(DOWN, { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
    this.up = pass(UP, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }); this.up.blending = THREE.AdditiveBlending; this.up.transparent = true;
    this.final = pass(FINAL, { tScene: { value: null }, tGlow: { value: null }, exposure: { value: 1 }, glow: { value: 0.34 }, fade: { value: 1 }, size: { value: new THREE.Vector2(1, 1) } });
    this.small = matchMedia("(pointer: coarse)").matches; this.cap = this.small ? 2.6e6 : 3.7e6; this.scale = 1; this.times = []; this.dirty = true; this.drawn = 0; this.still = true; this.inMirror = { value: 0 };
    this.live = new Layers(4); this.fine = null; this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, 2.5), k = Math.min(1, Math.sqrt(this.cap / (w * h * d * d))) * d; this.W = Math.max(2, Math.round(w * k)); this.H = Math.max(2, Math.round(h * k));
    this.renderer.setSize(this.W, this.H, false); if (this.fine) { this.fine.free(); this.fine = null; } this.final.uniforms.size.value.set(this.W, this.H); this.camera.aspect = w / h; this.quality();
  }

  // the layers used while things move; smaller ones are stretched to the same canvas
  quality(scale = this.scale, samples = this.live.hdr.samples) {
    this.scale = scale; if (samples !== this.live.hdr.samples) { this.live.free(); this.live = new Layers(samples); }
    this.live.size(Math.max(2, Math.round(this.W * scale)), Math.max(2, Math.round(this.H * scale))); this.dirty = true;
  }

  // twins of the big solid objects, sharing their shape and place, for the distance-first pass
  solid(objects) {
    this.pre = new THREE.Scene(); this.pre.matrixWorldAutoUpdate = false;
    for (const o of objects) { const g = new THREE.BufferGeometry(); g.setAttribute("position", o.geometry.getAttribute("position")); g.setIndex(o.geometry.getIndex()); const t = new THREE.Mesh(g, DEPTH); t.source = o; t.frustumCulled = false; t.matrixAutoUpdate = false; t.matrixWorld = o.matrixWorld; this.pre.add(t); }
  }

  blit(material, target) { this.quad.material = material; this.renderer.setRenderTarget(target); this.renderer.render(this.quad, this.flat); }

  // the floor is a mirror: draw the room once more from below it
  reflect(target) {
    const m = this.mirror, c = this.camera, cam = m.cam, y = m.y, p = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld), rot = new THREE.Matrix4().extractRotation(c.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(p), up = new THREE.Vector3(0, 1, 0).applyMatrix4(rot); p.y = 2 * y - p.y; look.y = 2 * y - look.y; up.y = -up.y;
    cam.position.copy(p); cam.up.copy(up); cam.lookAt(look); cam.updateMatrixWorld(); cam.projectionMatrix.copy(c.projectionMatrix);
    m.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // everything below the floor is cut off by moving the near plane onto it
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y - 0.004).applyMatrix4(cam.matrixWorldInverse), clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), e = cam.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    const was = m.hide.map((o) => o.visible); m.hide.forEach((o) => (o.visible = false)); this.inMirror.value = 1; m.picture.value = null;
    this.renderer.setRenderTarget(target); this.renderer.clear(); this.renderer.render(this.scene, cam); this.inMirror.value = 0; m.picture.value = target.texture; m.hide.forEach((o, i) => (o.visible = was[i]));
  }

  draw(L = this.live) {
    const r = this.renderer, f = this.final.uniforms; this.scene.updateMatrixWorld(); this.camera.updateMatrixWorld(); if (this.mirror.on) this.reflect(L.mirror);
    r.setRenderTarget(L.hdr); r.clear(); if (this.pre) { for (const o of this.pre.children) o.visible = o.source.visible; r.render(this.pre, this.camera); } r.render(this.scene, this.camera);
    let src = L.hdr; L.halo.forEach((t, i) => { const u = this.down.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.cut.value = i ? 0 : 0.95; this.blit(this.down, t); src = t; });
    for (let i = L.halo.length - 1; i > 0; i--) { const u = this.up.uniforms, t = L.halo[i]; u.t.value = t.texture; u.px.value.set(0.5 / t.width, 0.5 / t.height); u.k.value = 0.85; this.blit(this.up, L.halo[i - 1]); }
    f.tScene.value = L.hdr.texture; f.tGlow.value = L.halo[0].texture; this.blit(this.final, null); this.drawn++; this.dirty = false; this.still = L !== this.live || (this.scale === 1 && this.live.hdr.samples === 4);
  }

  // once everything stands still: one picture at full size and full smoothness
  rest() { if (this.still) return; if (!this.fine) this.fine = new Layers(4).size(this.W, this.H); this.draw(this.fine); }

  // time a few pictures before anyone sees them, and start with the quality this device can keep up with
  calibrate(goal = 13) {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), time = () => { this.draw(); done(); const t = performance.now(); this.draw(); this.draw(); done(); return (performance.now() - t) / 2; };
    let ms = time(); if (ms > goal) { this.quality(1, 2); ms = time(); } if (ms > goal) this.quality(Math.max(0.5, Math.sqrt(goal / ms))); this.times = [];
  }

  // called for every picture while something moves: too slow lowers the quality a step, comfortably fast raises it again
  adapt(ms) {
    if (ms > 250) return; this.times.push(ms); if (this.times.length < 40) return; const t = [...this.times].sort((a, b) => a - b)[20]; this.times = [];
    if (t > 18.5 && this.live.hdr.samples > 2) this.quality(this.scale, 2); else if (t > 20 && this.scale > 0.5) this.quality(Math.max(0.5, this.scale * 0.84)); else if (t < 9 && this.scale < 1) this.quality(Math.min(1, this.scale * 1.1));
  }
}
