// Keyboard, mouse, touch and game controller, turned into the same few intentions.
const KEYS = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", KeyD: "right", ArrowLeft: "turnL", ArrowRight: "turnR", ShiftLeft: "run", ShiftRight: "run" };
const dead = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);

export class Input {
  // on: { look(dx, dy), tap(x, y), hover(x, y, kind), act(), device(name) }
  constructor(el, on) {
    this.el = el; this.on = on; this.held = new Set(); this.drag = null; this.pad = { act: false }; this.device = "";
    addEventListener("keydown", (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = KEYS[e.code]; if (k) { this.held.add(k); if (e.code.startsWith("Arrow")) e.preventDefault(); this.use("keys"); } else if (e.code === "KeyE" && !e.repeat) on.act(); });
    addEventListener("keyup", (e) => this.held.delete(KEYS[e.code])); addEventListener("blur", () => this.held.clear());
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => { if (this.drag) return; this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, t: performance.now(), button: e.button }; el.setPointerCapture(e.pointerId); this.use(e.pointerType === "touch" ? "touch" : "keys"); });
    el.addEventListener("pointermove", (e) => {
      if (document.pointerLockElement === el) return on.look(-e.movementX * 1.15, -e.movementY * 1.15);
      const d = this.drag; if (!d || d.id !== e.pointerId) return on.hover(e.clientX, e.clientY, e.pointerType);
      const dx = e.clientX - d.x, dy = e.clientY - d.y; d.far += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY; if (d.far > 6) on.look(dx, dy);
    });
    const end = (e) => { const d = this.drag; if (!d || d.id !== e.pointerId) return; this.drag = null; if (e.type === "pointerup" && d.far <= 6 && performance.now() - d.t < 600) { if (d.button === 2) document.pointerLockElement ? document.exitPointerLock() : el.requestPointerLock?.()?.catch?.(() => {}); else if (document.pointerLockElement === el) on.act(); else on.tap(e.clientX, e.clientY); } };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end); el.addEventListener("pointerleave", (e) => !this.drag && on.hover(-1, -1, e.pointerType));
    addEventListener("gamepadconnected", () => this.use("pad"));
  }

  use(name) { if (name !== this.device) { this.device = name; this.on.device(name); } }

  read() {
    const h = (k) => (this.held.has(k) ? 1 : 0), out = { side: h("right") - h("left"), forward: h("up") - h("down"), turn: (h("turnR") - h("turnL")) * 1.7, look: 0, run: h("run") === 1 };
    const g = navigator.getGamepads && [...navigator.getGamepads()].find((p) => p && p.connected && p.axes.length >= 2);
    if (g) {
      const b = (i) => (g.buttons[i] && g.buttons[i].pressed ? 1 : 0), x = dead(g.axes[0]) + b(15) - b(14), y = -dead(g.axes[1]) + b(12) - b(13), tx = dead(g.axes[2] || 0), ty = dead(g.axes[3] || 0);
      if (x || y || tx || ty || b(0)) this.use("pad"); out.side += x; out.forward += y; out.turn += tx * Math.abs(tx) * 2.6 + tx * 0.5; out.look -= ty * 1.5; out.run = out.run || b(10) === 1 || b(7) === 1;
      if (b(0) && !this.pad.act) this.on.act(); this.pad.act = b(0) === 1;
    }
    return out;
  }
}
