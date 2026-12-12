// The screen of the console that stands in front of you on a phone: the whole programme, with a light per slot.
// It is a texture on a real, slanted screen in the room, redrawn when a light changes.
import * as THREE from "three";

const W = 1248, H = 744, PAD = 22, GAP = 16, FOOT = 58, CELL = [(W - 2 * PAD - GAP) / 2, (H - 2 * PAD - FOOT - 3 * GAP) / 4];
const SEG = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g" };
const spot = (i) => [PAD + (i >> 2) * (CELL[0] + GAP), PAD + (i % 4) * (CELL[1] + GAP)];

function digits(g, text, x, y, h) {
  const w = h * 0.54, t = h * 0.14, gap = t * 1.7, e = t * 0.12, k = t / 2, m = h / 2;
  const across = (Y) => [[k + e, Y], [t + e, Y - k], [w - t - e, Y - k], [w - k - e, Y], [w - t - e, Y + k], [t + e, Y + k]], down = (X, a, b) => [[X, a + e], [X + k, a + k + e], [X + k, b - k - e], [X, b - e], [X - k, b - k - e], [X - k, a + k + e]];
  const S = { a: across(k), g: across(m), d: across(h - k), f: down(k, k, m), e: down(k, m, h - k), b: down(w - k, k, m), c: down(w - k, m, h - k) }, at = ([X, Y]) => [x + X - (Y - m) * 0.1, y + Y];
  for (const c of text) {
    if (c === ":") { for (const f of [0.3, 0.7]) { const [X, Y] = at([0, h * f]); g.fillRect(X, Y - k, t, t); } x += t + gap; continue; }
    for (const s of SEG[c] || "") { g.beginPath(); S[s].forEach((p, i) => g[i ? "lineTo" : "moveTo"](...at(p))); g.fill(); } x += w + gap;
  }
}

export class Board {
  constructor(info, slots, material) {
    this.slots = slots; this.canvas = document.createElement("canvas"); this.canvas.width = W; this.canvas.height = H; this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
    const c = info.corner, up = new THREE.Vector3(info.up[0], info.up[2], -info.up[1]), right = new THREE.Vector3(1, 0, 0), g = new THREE.PlaneGeometry(info.w, info.h); g.translate(info.w / 2, info.h / 2, 0);
    this.mesh = new THREE.Mesh(g, material(this.texture)); this.mesh.matrixAutoUpdate = true; this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, right.clone().cross(up))); this.home = new THREE.Vector3(c[0], c[2], -c[1]); this.mesh.position.copy(this.home); this.mesh.frustumCulled = false;
    this.info = info; this.state = ""; document.fonts.load('600 40px "Chakra Petch"').then(() => { this.state = ""; this.draw(this.last || []); });
  }

  draw(on) {
    this.last = [...on]; const s = this.last.map((v) => (v ? 1 : 0)).join(); if (s === this.state) return; this.state = s; const g = this.canvas.getContext("2d"), [w, h] = CELL; g.fillStyle = "#0c1828"; g.fillRect(0, 0, W, H); g.textBaseline = "alphabetic";
    this.slots.forEach((slot, i) => {
      const [x, y] = spot(i), lit = !!on[i], ink = lit ? "#43ecff" : "#dcecf6", c = 20; g.beginPath(); [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]].forEach((p, k) => g[k ? "lineTo" : "moveTo"](...p)); g.closePath();
      g.fillStyle = lit ? "#0f3346" : "#14253b"; g.fill(); g.lineWidth = 3; g.strokeStyle = lit ? "#1fcfe8" : "#3f5873"; g.stroke();
      g.fillStyle = ink; g.font = '600 47px "Chakra Petch", sans-serif'; g.fillText(slot.type === "company" ? slot.name : "Break", x + 30, y + 61); digits(g, `${slot.start}-${slot.end}`, x + 32, y + h - 63, 42);
      g.fillStyle = lit ? "#43ecff" : "#2d435c"; g.fillRect(x + w - 88, y + 32, 56, 16);
    });
    g.fillStyle = "#9fb9cd"; g.font = '600 33px "Chakra Petch", sans-serif'; g.textAlign = "center"; g.fillText("Tap a company to open it. Tap the floor to walk, drag to look.", W / 2, H - 26); g.textAlign = "left"; this.texture.needsUpdate = true;
  }

  // which slot is at this point of the screen? origin and direction of the view in world space
  pick(o, d) {
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.mesh.quaternion), t = this.mesh.position.clone().sub(o).dot(n) / d.dot(n); if (!(t > 0)) return -1;
    const p = this.mesh.worldToLocal(o.clone().addScaledVector(d, t)), x = (p.x / this.info.w) * W, y = (1 - p.y / this.info.h) * H; if (x < 0 || x > W || y < 0 || y > H) return -1;
    for (let i = 0; i < 8; i++) { const [a, b] = spot(i); if (x >= a && x <= a + CELL[0] && y >= b && y <= b + CELL[1]) return i; } return -2;
  }
}
