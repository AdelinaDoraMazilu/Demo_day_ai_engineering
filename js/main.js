// Starts the page: lights and links from script.js, the 3D room, and the loop that keeps it alive.
import { Stage } from "./engine/stage.js";
import { Player } from "./engine/player.js";
import { Input } from "./engine/input.js";
import { Room } from "./room.js";
import { light } from "./engine/materials.js";

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search), STORE = "demo-day-lights";
const href = (s) => s.url || `https://${s.slug}.${BASE_DOMAIN}`;

// ---------- which lights are on: script.js decides, key presses on this device are remembered on top of it
const start = SLOTS.map((s) => !!s.done);
const lights = (() => {
  if (query.get("lights") === "on") return SLOTS.map(() => true); if (query.get("lights") === "off") return SLOTS.map(() => false);
  try { const m = JSON.parse(localStorage.getItem(STORE)); if (m && m.start === start.join()) return m.now; } catch {}
  return [...start];
})();
const remember = () => { try { localStorage.setItem(STORE, JSON.stringify({ start: start.join(), now: lights })); } catch {} };

// ---------- links: real ones, in time order, for the keyboard, screen readers and browsers without 3D
const links = SLOTS.map((s, i) => {
  const li = document.createElement("li"), n = document.createElement(s.type === "company" ? "a" : "span"); if (n.tagName === "A") n.href = href(s);
  n.textContent = `${s.name}, ${s.start} to ${s.end}`; li.append(n); $("programme").append(li); return n;
});
const label = () => links.forEach((n, i) => { n.textContent = `${SLOTS[i].name}, ${SLOTS[i].start} to ${SLOTS[i].end}${lights[i] ? ", finished" : ""}`; n.classList.toggle("done", lights[i]); });
label();

let room = null, player, stage, input;
function toggle(i, on = !lights[i]) { lights[i] = on; room?.set(i, on, player?.calm); remember(); label(); buttons?.forEach((b, k) => b.setAttribute("aria-pressed", lights[k])); }
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; const m = /^(?:Digit|Numpad)([0-8])$/.exec(e.code);
  if (m && m[1] !== "0") toggle(m[1] - 1); else if (m && e.shiftKey) { start.forEach((v, i) => toggle(i, v)); } else if (e.code === "Home" && player) { player.home(); stage.dirty = true; }
});

// ---------- buttons for trying out the lights: add ?test to the address
let buttons = null;
if (query.has("test")) {
  const p = $("test"); p.hidden = false; buttons = SLOTS.map((s, i) => { const b = document.createElement("button"); b.textContent = s.name; b.setAttribute("aria-pressed", lights[i]); b.onclick = () => toggle(i); p.append(b); return b; });
  for (const [t, v] of [["All on", true], ["All off", false]]) { const b = document.createElement("button"); b.textContent = t; b.onclick = () => SLOTS.forEach((_, i) => toggle(i, v)); p.append(b); }
}

// ---------- the room
async function begin() {
  const canvas = $("view"); stage = new Stage(canvas); room = await Room.load(stage, SLOTS); player = new Player(room.info, stage.camera);
  lights.forEach((on, i) => on && setTimeout(() => lights[i] && room.set(i, true, player.calm), 700 + i * 130));
  const aim = (x, y) => (x < 0 ? {} : room.pick((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2)), company = (t) => t.panel !== undefined && SLOTS[t.panel].type === "company";
  const hot = (i) => { if (room.hot !== i) { room.hot = i; stage.dirty = true; } }, visit = (i) => { location.href = href(SLOTS[i]); };
  let gaze = false;                                                      // with a controller or a captured mouse, the panel in the middle of the view is the chosen one
  input = new Input(canvas, {
    look(dx, dy) { const k = (stage.camera.fov / 57.3 / innerHeight) * 1.25; player.yaw -= dx * k; player.pitch = Math.max(-1.25, Math.min(1.3, player.pitch + dy * k)); stage.dirty = true; },
    hover(x, y, kind) { if (kind === "touch") return; gaze = false; const t = aim(x, y), on = company(t); hot(on ? t.panel : -1); canvas.style.cursor = on || (t.door && player.open) ? "pointer" : "grab"; },
    tap(x, y) {
      const t = aim(x, y); if (company(t)) return visit(t.panel);
      if (t.door) player.enter(); else if (t.floor) player.go(t.floor.x, t.floor.y);
    },
    act() { const t = room.pick(0, 0); if (room.hot >= 0) visit(room.hot); else if (company(t)) visit(t.panel); },
    device(name) { gaze = name === "pad"; room.guide(name); },
  });
  links.forEach((n, i) => { n.addEventListener("focus", () => { gaze = false; hot(i); }); n.addEventListener("blur", () => hot(-1)); });
  addEventListener("resize", () => { stage.resize(); room.shape(); });
  if (matchMedia("(pointer: coarse)").matches) room.guide("touch");

  let last = performance.now(), was = "", calm = 0;
  const frame = (now) => {
    const ms = now - last, dt = Math.min(0.05, ms / 1000); last = now; player.open = room.stairs > 0.97 && room.door > 0.9; player.up = room.stairs; player.narrow = room.narrow;
    player.step(dt, input.read()); room.animate(dt, player); player.place();
    if (gaze || document.pointerLockElement) { const t = room.pick(0, 0); hot(company(t) ? t.panel : -1); }
    const c = stage.camera, key = [c.position.x, c.position.y, c.position.z, c.rotation.x, c.rotation.y, c.fov].map((v) => v.toFixed(4)).join(); if (key !== was) { was = key; stage.dirty = true; }
    stage.mirror.y = light.uMirrorY.value = player.y > 0.2 ? room.info.sill : room.info.floor;
    if (stage.dirty) { stage.draw(); stage.adapt(ms); calm = 0; } else if ((calm += ms) > 220) stage.rest();
    requestAnimationFrame(frame);
  };
  player.place(); stage.calibrate(); document.body.classList.add("ready"); document.documentElement.dataset.ready = 1; requestAnimationFrame(frame);
  window.demo = { stage, room, player, input, toggle };                  // handy in the browser's console
}
begin().catch((e) => { console.error(e); document.body.classList.add("plain"); document.documentElement.dataset.ready = "plain"; });
