// The person you are: eyes at 1.65 m, walks, climbs the stairs, and cannot walk through things.
// Positions use the model's own axes: x right, y towards the gate, height up. One unit is half a metre.
import * as THREE from "three";

const RADIUS = 0.7, SPEED = 5.2, RUN = 9.5;
const near = (v, lo, hi) => v > lo && v < hi;

export class Player {
  constructor(info, camera) {
    Object.assign(this, { info, camera, x: info.start[0], y: info.start[1], vx: 0, vy: 0, yaw: 0, pitch: 0, height: 0, stride: 0, goal: [], open: false, up: 0 });
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches; this.home(); this.height = this.ground(this.x, this.y);
  }

  home() { Object.assign(this, { x: this.info.start[0], y: this.info.start[1], vx: 0, vy: 0, yaw: 0, goal: [] }); this.pitch = Math.atan2((innerWidth < innerHeight ? -1.7 : -0.3) - (this.info.floor + this.info.eye), -this.y); }   // a phone looks a little lower, at its console

  get onDeck() { return this.y > 1.2; }
  get inside() { return this.y > this.foot - 0.4 && Math.abs(this.x) < 1.2 || this.onDeck; }   // on the stairs, in the doorway or beyond
  get foot() { const s = this.info.stairs; return s.y - s.steps * s.tread; }

  ground(x, y) {
    const { floor, sill, stairs: s } = this.info; if (y < this.foot - 0.35 || (Math.abs(x) > s.w + 0.2 && y < 0)) return floor;
    return floor + (sill - floor) * Math.min(1, Math.max(0, (y - this.foot + 0.35) / (s.y - this.foot + 0.1)));
  }

  free(x, y) {
    const s = this.info.stairs, deck = this.info.deck;
    if (this.open && near(y, this.foot - 0.9, -0.9) && Math.abs(x) < s.w - 0.5) return true;
    if (this.open && near(y, -1.4, 2.4) && Math.abs(x) < 0.85) return true;
    if (y > 1.4) {                                                       // the deck: inside its outline, up to the hand rail
      for (let i = 0; i < deck.length; i++) { const [ax, ay] = deck[i], [bx, by] = deck[(i + 1) % deck.length], dx = bx - ax, dy = by - ay; if ((dy * (x - ax) - dx * (y - ay)) / Math.hypot(dx, dy) < (i === deck.length - 1 ? 0.5 : 1.35)) return false; }
      return true;
    }
    if (!near(x, -8, 8) || !near(y, this.info.back + 1.1, -1.95)) return false;
    for (const b of this.blocks) if (near(x, b.x0, b.x1) && near(y, b.y0, b.y1)) return false;
    if (this.up > 0.02 && Math.abs(x) < s.w + RADIUS && y > this.foot - 0.1) return false;
    return true;
  }

  // what stands in the bay right now, grown by the size of a person
  get blocks() {
    if (this.up > 0.5) return []; const { plinth: p, console: c } = this.info, box = (w, y0, y1) => ({ x0: -w - RADIUS, x1: w + RADIUS, y0: y0 - RADIUS, y1: y1 + RADIUS });
    return [box(p.w, p.y0, p.y1), ...(this.narrow ? [box(c.half, c.y0, c.y1)] : [])];
  }

  // a path to a spot on the floor that goes around whatever stands in between
  go(x, y) {
    const path = []; let from = { x: this.x, y: this.y }; if (this.inside) { if (y > 1.6) { this.goal = [{ x, y }]; return; } path.push({ x: 0, y: 2 }, { x: 0, y: -0.6 }, { x: 0, y: this.foot - 1.6 }); if (this.y < 1.6) path.shift(); from = path[path.length - 1]; }
    x = Math.max(-7.9, Math.min(7.9, x)); y = Math.max(this.info.back + 1.2, Math.min(-2.1, y)); if (this.up > 0.5 && Math.abs(x) < this.info.stairs.w + 0.8) y = Math.min(y, this.foot - 0.9);
    for (const b of this.blocks.sort((a, c) => Math.abs(a.y0 - this.y) - Math.abs(c.y0 - this.y))) {
      if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) y = y > (b.y0 + b.y1) / 2 ? b.y1 + 0.1 : b.y0 - 0.1;
      const cut = [b.y0, b.y1].some((v) => { const t = (v - from.y) / (y - from.y); const q = from.x + (x - from.x) * t; return t > 0 && t < 1 && q > b.x0 && q < b.x1; }); if (!cut) continue;
      const side = (from.x + x) / 2 < 0 ? b.x0 - 0.25 : b.x1 + 0.25, first = y > from.y ? b.y0 : b.y1, last = y > from.y ? b.y1 : b.y0; path.push({ x: side, y: first }, { x: side, y: last }); from = { x: side, y: last };
    }
    this.goal = [...path, { x, y }];
  }

  // up the stairs and through the open gate
  enter() { if (this.open) this.goal = [...(this.inside ? [] : [{ x: 0, y: this.foot - 1.5, face: 0 }]), { x: 0, y: -0.8, face: 0 }, { x: 0, y: 4, face: 0 }]; }

  // forward/side between -1 and 1, turn and look in radians per second
  step(dt, { side = 0, forward = 0, turn = 0, look = 0, run = false } = {}) {
    if (side || forward) this.goal = [];
    if (this.goal.length) {                                              // walking to a tapped spot
      const g = this.goal[0], dx = g.x - this.x, dy = g.y - this.y, d = Math.hypot(dx, dy);
      if (d < 0.3 || (g.t = (g.t || 0) + dt) > 8) this.goal.shift();
      else { const f = Math.min(1, d / 0.9), s = Math.sin(this.yaw), c = Math.cos(this.yaw); side = ((dx * c - dy * s) / d) * f; forward = ((dx * s + dy * c) / d) * f; if (g.face !== undefined) this.yaw += wrap(g.face - this.yaw) * Math.min(1, dt * 2.5); }
    }
    this.yaw += turn * dt; this.pitch = Math.max(-1.25, Math.min(1.3, this.pitch + look * dt));
    const n = Math.max(1, Math.hypot(side, forward)), v = run ? RUN : SPEED, s = Math.sin(this.yaw), c = Math.cos(this.yaw), k = 1 - Math.exp(-dt * 9);
    this.vx += (((side * c + forward * s) / n) * v - this.vx) * k; this.vy += (((forward * c - side * s) / n) * v - this.vy) * k;
    if (Math.hypot(this.vx, this.vy) < 0.02) this.vx = this.vy = 0;
    const steps = Math.ceil((Math.hypot(this.vx, this.vy) * dt) / 0.2) || 0;
    for (let i = 0; i < steps; i++) {                                    // slide along whatever is in the way
      const x = this.x + (this.vx * dt) / steps, y = this.y + (this.vy * dt) / steps;
      if (this.free(x, y)) { this.x = x; this.y = y; } else if (this.free(x, this.y)) { this.x = x; this.vy *= 0.5; } else if (this.free(this.x, y)) { this.y = y; this.vx *= 0.5; } else { const o = this.x > 0 ? -0.02 : 0.02; if (this.free(this.x + o, y)) { this.x += o; this.y = y; } else this.vx = this.vy = 0; }
    }
    const g = this.ground(this.x, this.y); this.height += (g - this.height) * (1 - Math.exp(-dt * 14)); if (Math.abs(g - this.height) < 0.001) this.height = g;
    const speed = Math.hypot(this.vx, this.vy); this.stride += speed * dt;
  }

  place() {
    const c = this.camera, speed = Math.min(1, Math.hypot(this.vx, this.vy) / SPEED), bob = this.calm ? 0 : speed * 0.045;
    c.position.set(this.x + Math.cos(this.stride * 1.15) * bob * 0.5 * Math.cos(this.yaw), this.height + this.info.eye + Math.abs(Math.sin(this.stride * 1.15)) * bob, -this.y);
    c.rotation.set(this.pitch, -this.yaw, 0, "YXZ");
    // from the starting point, wide screens always show both signs, tall ones the gate with the title above and the console below
    const a = c.aspect, fov = THREE.MathUtils.radToDeg(2 * Math.atan(a < 1 ? Math.max(0.79, 0.392 / a) : Math.max(0.5095, 0.86 / a))); if (Math.abs(fov - c.fov) > 0.01) c.fov = fov; c.updateProjectionMatrix();
  }
}

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
