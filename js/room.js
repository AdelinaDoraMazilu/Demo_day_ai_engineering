// The docking bay: loads the model, runs the lights, the door, the stairs and the clocks, and knows what can be clicked.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { Board } from "./board.js";
import { light, loadLight, lit, glow, screen, sky, loadEarth } from "./engine/materials.js";

const ease = (t) => t * t * (3 - 2 * t), clamp = (v) => Math.min(1, Math.max(0, v));
const SEG = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g" };
const CYAN = [0.0, 1.22, 1.72], PALE = [0.80, 0.97, 1.08];

// the digits of one clock as thin, solid bars behind the glass frame
function digits(clock, text, group) {
  const pos = [], nor = [], uv = [], h = clock.h * 0.40, w = h * 0.54, t = h * 0.135, gap = t * 1.75, d = 0.02, lean = 0.1, ht = t / 2, e = t * 0.13;
  const H = (y) => [[ht + e, y], [t + e, y + ht], [w - t - e, y + ht], [w - ht - e, y], [w - t - e, y - ht], [t + e, y - ht]], V = (x, a, b) => [[x, b - e], [x + ht, b - ht - e], [x + ht, a + ht + e], [x, a + e], [x - ht, a + ht + e], [x - ht, b - ht - e]];
  const m = h / 2, S = { a: H(h - ht), g: H(m), d: H(ht), f: V(ht, m, h - ht), e: V(ht, ht, m), b: V(w - ht, m, h - ht), c: V(w - ht, ht, m) }, adv = (c) => (c === ":" ? t : c === "-" ? w : w) + gap;
  const at = (x, y, z) => [clock.p[0] + x + (y - m) * lean, clock.p[2] + y - m, -clock.p[1] + z];
  const bar = (poly, x0, power) => {
    const P = poly.map(([x, y]) => [x + x0, y]), tri = (a, b, c, n) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { nor.push(...n); uv.push(group / 32, 1 - power / 2); } };
    for (let i = 1; i < P.length - 1; i++) tri(at(...P[0], d), at(...P[i + 1], d), at(...P[i], d), [0, 0, 1]);
    P.forEach((p, i) => { const q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l, 0]; tri(at(...p, d), at(...q, d), at(...q, 0), n); tri(at(...p, d), at(...q, 0), at(...p, 0), n); });
  };
  let x = -[...text].reduce((s, c) => s + adv(c), -gap) / 2;
  for (const c of text) {
    if (c === ":") for (const y of [h * 0.3, h * 0.7]) bar([[0, y - ht], [0, y + ht], [t, y + ht], [t, y - ht]], x, 1);
    else for (const s of c === "-" ? "g" : "abcdefg") bar(S[s], x, (SEG[c] || "").includes(s) ? 1 : 0.035);
    x += adv(c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); return g;
}

export class Room {
  static async load(stage, slots, base = "assets/") {
    const draco = new DRACOLoader().setDecoderPath("js/vendor/draco/"), loader = new GLTFLoader().setDRACOLoader(draco);
    const [info, model] = await Promise.all([fetch(`${base}room.json`).then((r) => r.json()), loader.loadAsync(`${base}room.glb`), loadLight(base)]); draco.dispose();
    return new Room(stage, slots, info, model.scene);
  }

  constructor(stage, slots, info, model) {
    Object.assign(this, { stage, slots, info, hot: -1, part: {}, lamp: new Float32Array(9), want: new Float32Array(9), flick: new Float32Array(9), heat: new Float32Array(9), door: 0, seam: 0, stairs: 0, seal: 1, message: 0, clock: 0, opened: false });
    const eye = { value: stage.camera.position }, M = { gate: lit("gate", { eye }), logos: lit("gate", { eye, logo: true }), room: lit("room", { eye }), floor: lit("room", { eye, mirror: stage.mirror.picture }), deck: lit("deck", { eye }), deckfloor: lit("deck", { eye, mirror: stage.mirror.picture }), move: lit("move", { eye, moving: true }), step: lit("move", { eye, moving: true, mirror: stage.mirror.picture }), glow: glow({ eye }) };
    light.uMirrorM = stage.mirror.matrix; light.uInMirror = stage.inMirror; for (const m of Object.values(M)) { m.uniforms.uMirrorM = stage.mirror.matrix; m.uniforms.uInMirror = stage.inMirror; }
    model.traverse((o) => { if (!o.isMesh) return; const n = o.name.replace(/\d{3}$/, ""); this.part[n] = o; o.frustumCulled = false; o.material = n.startsWith("glow") ? M.glow : n.startsWith("step") ? M.step : M[n] || M.move; });
    stage.scene.add(model); stage.mirror.hide = [this.part.floor, this.part.deckfloor]; stage.mirror.on = true;
    slots.forEach((s, i) => { const c = info.clocks[i], m = new THREE.Mesh(digits(c, `${s.start}-${s.end}`, 17 + i), M.glow); m.frustumCulled = false; (c.zone === "plinth" ? (this.part.digits = m) : m); stage.scene.add(m); });
    this.board = new Board(info.console, slots, screen({ eye })); this.board.mesh.material.uniforms.uMirrorM = stage.mirror.matrix; stage.scene.add(this.board.mesh); this.shape();
    this.sky = stage.backdrop = sky(); stage.scene.add(this.sky);                          // the view is fetched once the room is on screen
    loadEarth("assets/", Math.min(innerWidth, innerHeight) * devicePixelRatio < 1000).then((t) => { this.sky.material.uniforms.tEarth.value = t; this.sky.material.uniforms.uReady.value = 1; stage.dirty = true; });
    stage.solid(["gate", "room", "floor", "deck", "deckfloor"].map((n) => this.part[n]));
    this.octagon = 2.24; this.guide("keys"); this.animate(0);
  }

  // tall screens get a console and a title sign instead of the side clocks and corner signs, which are out of view there
  shape() { this.narrow = innerWidth < innerHeight; for (const n of ["console", "glow_console", "title", "glow_title"]) if (this.part[n]) this.part[n].visible = this.narrow; this.board.mesh.visible = this.narrow; this.stage.dirty = true; }

  guide(device) { for (const n of ["keys", "touch", "pad"]) if (this.part[`glow_guide_${n}`]) this.part[`glow_guide_${n}`].visible = n === device; this.stage.dirty = true; }

  set(i, on, quick = false) { const k = i + 1; if ((this.want[k] === 1) === on) return; this.want[k] = on ? 1 : 0; this.flick[k] = on && !quick ? 1 : 0; if (quick) this.lamp[k] = this.want[k]; this.stage.dirty = true; }
  get done() { return this.want.reduce((a, b) => a + b, 0) === 8; }

  // moves everything that moves; returns true while something is still changing
  animate(dt, player) {
    this.clock += dt; let busy = false; const go = (k, to, speed) => { const d = to - this[k]; if (Math.abs(d) < 1e-4) return; this[k] += Math.sign(d) * Math.min(Math.abs(d), dt * speed); busy = true; };
    for (let i = 1; i < 9; i++) {
      const d = this.want[i] - this.lamp[i]; if (Math.abs(d) > 1e-3) { this.lamp[i] += Math.sign(d) * Math.min(Math.abs(d), dt / 0.4); busy = true; }
      if (this.flick[i] > 0) { this.flick[i] = Math.max(0, this.flick[i] - dt / 0.55); busy = true; }
      const h = (this.hot === i - 1 ? 1 : 0) - this.heat[i]; if (Math.abs(h) > 1e-3) { this.heat[i] += h * Math.min(1, dt * 12); busy = true; }
    }
    // all eight lit: the zigzag lights up, the door opens, the stand sinks, the stairs rise. It only closes when nobody is in the way
    const all = this.done && this.lamp.every((v, i) => !i || v > 0.99), open = all || (this.opened && player && player.inside);
    if (open) { this.wait = (this.wait || 0) + dt; busy = busy || this.stairs < 1; this.opened = true; if (this.wait > 0.5) go("seam", 1, 1.6); if (this.seam > 0.98) { go("door", 1, 1 / 2.8); go("seal", 0, 1 / 1.1); } if (this.seal < 0.05) go("stairs", 1, 1 / 2.4); }
    else { this.wait = 0; go("stairs", 0, 1 / 1.6); if (this.stairs < 0.02) { go("seal", 1, 1 / 1.0); go("door", 0, 1 / 2.0); } if (this.door < 0.02) go("seam", 0, 2); if (this.door === 0) this.opened = false; }
    go("message", this.door > 0.55 ? 1 : 0, 0.7);

    const P = this.part, d = ease(this.door), s = this.info.stairs; P.leafL.position.x = P.glow_leafL.position.x = -3.55 * d; P.leafR.position.x = P.glow_leafR.position.x = 3.55 * d;
    for (let i = 1; i <= s.steps; i++) { const t = ease(clamp(this.stairs * 1.5 - (i / s.steps) * 0.5)); P[`step${i}`].position.y = P[`glow_step${i}`].position.y = -(1 - t) * s.rise * i; }
    const sink = -1.4 * ease(1 - this.seal); for (const n of ["plinth", "glow_plinth", "digits", "glow_guide_keys", "glow_guide_touch", "glow_guide_pad"]) if (P[n]) P[n].position.y = sink;
    const low = -3.4 * ease(1 - this.seal); P.console.position.y = low; if (P.glow_console) P.glow_console.position.y = low; this.board.mesh.position.copy(this.board.home).y += low; if (this.narrow) { this.board.mesh.visible = P.console.visible = this.seal > 0.02; this.board.draw(this.want.slice(1)); }
    P.glow_message.position.y = 2.1 * ease(clamp(((player ? player.y : -17) + 7) / 12));   // it rises as you walk towards it, so it always floats above the horizon
    const out = this.door > 0 || (player && player.onDeck); this.sky.visible = P.deck.visible = P.deckfloor.visible = P.glow_message.visible = !!out;   // nothing behind a closed door is drawn

    const L = light.uLamp.value, G = light.uGlow.value, put = (i, c, k, on) => G[i].set(c[0] * k, c[1] * k, c[2] * k, on), seam = 0.42 + 0.58 * this.seam;
    for (let i = 1; i < 9; i++) {
      const f = this.flick[i], dip = f > 0 ? (f > 0.72 && f < 0.84) || (f > 0.4 && f < 0.5) ? 0.12 : 1 : 1, v = this.lamp[i] * dip, h = this.heat[i]; L[i] = v + h * 0.22 * (1 - v) + h * v * 0.15; put(i, CYAN, 1 + h * 0.35, Math.max(v, h * 0.45));
      put(16 + i, PALE.map((p, k) => p + ((k ? CYAN[k] * 0.92 : 0.10) - p) * v), 0.92 + h * 0.5, 1);
    }
    L[9] = seam; L[10] = d; light.uStairs.value = ease(this.stairs);
    put(0, [1.0, 1.0, 1.0], 2.5, 1); put(9, CYAN, 0.35 + 0.75 * seam, 0.35 + 0.65 * this.seam); put(10, CYAN, 0.75, 1); put(11, [0.12, 0.80, 0.95], 1.0, 1); put(12, [0.04, 0.98, 1.22], 0.96, 1);
    const run = this.stairs > 0.6 ? 1 : 0; put(13, CYAN, run ? 0.95 : 0, this.stairs); put(14, [0.86, 0.95, 1.0], 2.0, 1); put(15, PALE, 0.95, 1); put(16, [0.42, 1.12, 1.30], 1.15, this.message);
    if (busy) this.stage.dirty = true; return busy;
  }

  // what is under this point of the screen: a panel, the open doorway, or a spot on the floor
  pick(nx, ny) {
    const c = this.stage.camera, o = c.position, r = new THREE.Vector3(nx, ny, 0.5).unproject(c).sub(o).normalize(), z = 0.85, deck = o.z < -1.2;
    if (this.narrow && this.board.mesh.visible) { const i = this.board.pick(o, r); if (i >= 0) return { panel: i }; if (i === -2) return {}; }
    if (!deck && r.z < -1e-3) {
      const t = (z - o.z) / r.z, x = o.x + r.x * t, y = o.y + r.y * t, oct = Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) * Math.SQRT1_2);
      if (t > 0 && oct < 4.9) { if (oct < this.octagon) return { door: true }; const k = Math.round(((Math.atan2(x, y) * 180) / Math.PI - 45) / 45); return { panel: ((k % 8) + 8) % 8 }; }
    }
    if (r.y < -0.02) { const t = ((deck ? this.info.sill : this.info.floor) - o.y) / r.y; return { floor: { x: o.x + r.x * t, y: -(o.z + r.z * t) } }; }
    return {};
  }
}
