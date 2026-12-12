// ============================================================
//  Motion: layout, parallax, particles, lights and the door
// ============================================================

const VIEWPORT = { s: 1, ox: 0, oy: 0 }; // how the 1920×1080 viewBox sits on the screen
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sceneEl = () => document.getElementById("scene");
const toScreen = ([x, y]) => [VIEWPORT.ox + x * VIEWPORT.s, VIEWPORT.oy + y * VIEWPORT.s];

function setupLayers() {
  document.querySelectorAll("svg.layer").forEach((svg) => {
    svg.setAttribute("viewBox", `0 0 ${VIEW.w} ${VIEW.h}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  });
  layout();
  addEventListener("resize", layout);
}

function layout() {
  const W = innerWidth;
  const H = innerHeight;
  const s = Math.min(W / VIEW.w, H / VIEW.h);
  Object.assign(VIEWPORT, { s, ox: (W - VIEW.w * s) / 2, oy: (H - VIEW.h * s) / 2 });
  const st = sceneEl().style;
  st.setProperty("--s", s);
  st.setProperty("--gx", `${VIEWPORT.ox + GATE.cx * s}px`);
  st.setProperty("--gy", `${VIEWPORT.oy + GATE.cy * s}px`);
  sizeParticles();
}

// ---------- parallax: near layers move more than far ones ----------

function initParallax() {
  if (REDUCED_MOTION) return;
  const layers = [...document.querySelectorAll("[data-depth]")].map((n) => ({ n, d: parseFloat(n.dataset.depth) }));
  let tx = 0, ty = 0, x = 0, y = 0;
  addEventListener("pointermove", (e) => {
    tx = (e.clientX / innerWidth) * 2 - 1;
    ty = (e.clientY / innerHeight) * 2 - 1;
  });
  document.documentElement.addEventListener("pointerleave", () => (tx = ty = 0));

  const frame = (t) => {
    const idleX = Math.sin(t / 4100) * 0.18;
    const idleY = Math.cos(t / 5300) * 0.12;
    x += (tx + idleX - x) * 0.05;
    y += (ty + idleY - y) * 0.05;
    const k = 30 * VIEWPORT.s;
    for (const { n, d } of layers) {
      n.style.transform = `translate3d(${(-x * d * k).toFixed(2)}px, ${(-y * d * k * 0.6).toFixed(2)}px, 0)`;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- particles: dust, steam, light pouring out ----------

const PT = { c: null, g: null, w: 0, h: 0, motes: [], puffs: [], stream: [], streaming: false, last: 0, sprites: {} };

function sizeParticles() {
  if (!PT.c) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  PT.w = innerWidth;
  PT.h = innerHeight;
  PT.c.width = PT.w * dpr;
  PT.c.height = PT.h * dpr;
  PT.g.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function sprite(rgb, core) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(core, `rgba(${rgb},0.4)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function initParticles() {
  PT.c = document.getElementById("layer-particles");
  PT.g = PT.c.getContext("2d");
  PT.sprites = {
    warm: sprite("255,255,255", 0.25),
    cool: sprite("120,215,240", 0.25),
    gold: sprite("80,220,250", 0.3),
    steam: sprite("236,242,247", 0.5),
  };
  sizeParticles();
  for (let i = 0; i < 80; i++) PT.motes.push(newMote(true));
  if (!REDUCED_MOTION) requestAnimationFrame(tickParticles);
}

function newMote(anywhere) {
  return {
    x: Math.random() * PT.w,
    y: anywhere ? Math.random() * PT.h : PT.h + 20,
    z: Math.random(),
    vx: (Math.random() - 0.5) * 8,
    vy: -(5 + Math.random() * 12),
    ph: Math.random() * 6.3,
    kind: Math.random() < 0.55 ? "warm" : "cool",
    big: Math.random() < 0.08,
  };
}

function newStreamMote() {
  const s = VIEWPORT.s;
  const [gx, gy] = toScreen([GATE.cx, GATE.cy]);
  const a = Math.random() * Math.PI * 2;
  const r0 = Math.random() * GATE.rIn * 0.55 * s;
  const sp = (30 + Math.random() * 120) * s;
  return { x: gx + Math.cos(a) * r0, y: gy + Math.sin(a) * r0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 2 + Math.random() * 2.5, size: 1 + Math.random() * 2.6 };
}

function steam() {
  const s = VIEWPORT.s;
  const [gx, gy] = toScreen([GATE.cx, GATE.cy]);
  const A = GATE.rIn * COS8 * s;
  for (let k = 0; k < 28; k++) {
    const dir = k % 2 ? 1 : -1;
    PT.puffs.push({
      x: gx + (Math.random() - 0.5) * 30 * s,
      y: gy + dir * (A - 12 * s),
      vx: (Math.random() - 0.5) * 160 * s,
      vy: dir * (20 + Math.random() * 70) * s,
      life: 0,
      max: 1.3 + Math.random() * 1.3,
      r0: 12 * s,
      r1: (60 + Math.random() * 80) * s,
      delay: Math.random() * 0.3,
    });
  }
}

function tickParticles(t) {
  const dt = Math.min(0.05, (t - (PT.last || t)) / 1000);
  PT.last = t;
  const g = PT.g;
  const s = VIEWPORT.s;
  g.clearRect(0, 0, PT.w, PT.h);

  g.globalCompositeOperation = "source-over";
  for (const m of PT.motes) {
    const sp = 0.4 + m.z;
    m.x += (m.vx + Math.sin(t / 1900 + m.ph) * 6) * dt * sp;
    m.y += m.vy * dt * sp;
    if (m.y < -40 || m.x < -40 || m.x > PT.w + 40) Object.assign(m, newMote(false));
    const r = (m.big ? 10 + m.z * 16 : 1.4 + m.z * 3.6) * s * 1.4;
    g.globalAlpha = (m.big ? 0.12 : 0.25 + 0.4 * m.z) * (0.6 + 0.4 * Math.sin(t / 700 + m.ph));
    g.drawImage(PT.sprites[m.kind], m.x - r, m.y - r, r * 2, r * 2);
  }

  if (PT.streaming && PT.stream.length < 150) PT.stream.push(newStreamMote(), newStreamMote());
  PT.stream = PT.stream.filter((p) => (p.life += dt) < p.max);
  for (const p of PT.stream) {
    p.vx *= 1 + dt * 0.6;
    p.vy *= 1 + dt * 0.6;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const k = p.life / p.max;
    const r = p.size * (1 + k * 3) * s * 2;
    g.globalAlpha = Math.min(1, k * 5) * (1 - k) * 0.9;
    g.drawImage(PT.sprites.gold, p.x - r, p.y - r, r * 2, r * 2);
  }

  g.globalCompositeOperation = "source-over";
  PT.puffs = PT.puffs.filter((p) => p.delay > 0 || p.life < p.max);
  for (const p of PT.puffs) {
    if (p.delay > 0) {
      p.delay -= dt;
      continue;
    }
    p.life += dt;
    const k = Math.min(1, p.life / p.max);
    p.vx *= 0.97;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const r = p.r0 + (p.r1 - p.r0) * (1 - Math.pow(1 - k, 3));
    g.globalAlpha = 0.55 * (1 - k) * Math.min(1, k * 6);
    g.drawImage(PT.sprites.steam, p.x - r, p.y - r, r * 2, r * 2);
  }
  g.globalAlpha = 1;
  requestAnimationFrame(tickParticles);
}

// ---------- lights and the door ----------

const DOOR = { state: "closed", timers: [] };
const later = (ms, fn) => DOOR.timers.push(setTimeout(fn, ms));

function setLamp(i, on) {
  document.querySelectorAll(`[data-lamp="${i}"]`).forEach((n) => n.classList.toggle("is-on", on));
}

// The door opens once every light is on, and closes again if one goes off.
function refreshDoor() {
  const all = SLOTS.every((s) => s.done);
  if (all && DOOR.state === "closed") openDoor();
  if (!all && DOOR.state !== "closed") closeDoor();
}

function openDoor() {
  DOOR.state = "opening";
  const sc = sceneEl();
  later(400, () => sc.classList.add("is-unlocked")); // status lights go green, the door clunks
  later(1000, steam);
  later(1200, () => {
    sc.classList.add("is-open");
    PT.streaming = true;
    DOOR.state = "open";
  });
}

function closeDoor() {
  DOOR.timers.forEach(clearTimeout);
  DOOR.timers = [];
  sceneEl().classList.remove("is-open", "is-unlocked");
  PT.streaming = false;
  DOOR.state = "closed";
}

// On load, the lights that are already done switch on one after another.
function powerOn() {
  const done = SLOTS.map((s, i) => (s.done ? i : -1)).filter((i) => i >= 0);
  done.forEach((i, k) => setTimeout(() => setLamp(i, true), 700 + k * 260));
  setTimeout(refreshDoor, 700 + done.length * 260 + 500);
}

// Hovering a panel also lights up its clock.
function linkHover() {
  document.querySelectorAll(".panel").forEach((p) => {
    const i = p.getAttribute("data-slot");
    const hot = (on) => document.querySelectorAll(`[data-clock="${i}"]`).forEach((n) => n.classList.toggle("is-hot", on));
    p.addEventListener("mouseenter", () => hot(true));
    p.addEventListener("mouseleave", () => hot(false));
    p.addEventListener("focus", () => hot(true));
    p.addEventListener("blur", () => hot(false));
  });
}

// ---------- test helpers: ?lights=on|off and ?test ----------

function readParams() {
  const q = new URLSearchParams(location.search);
  if (q.get("lights") === "on") SLOTS.forEach((s) => (s.done = true));
  if (q.get("lights") === "off") SLOTS.forEach((s) => (s.done = false));
  return q;
}

function initTestPanel(q) {
  if (!q.has("test")) return;
  const panel = document.getElementById("test-panel");
  panel.hidden = false;
  const title = document.createElement("strong");
  title.textContent = "Test the lights";
  panel.append(title);

  const set = (i, on) => {
    SLOTS[i].done = on;
    buttons[i].setAttribute("aria-pressed", String(on));
    setLamp(i, on);
    refreshDoor();
  };
  const button = (label, onClick, cls) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", onClick);
    panel.append(b);
    return b;
  };
  const buttons = SLOTS.map((s, i) => {
    const b = button(s.name, () => set(i, !SLOTS[i].done));
    b.setAttribute("aria-pressed", String(s.done));
    return b;
  });
  button("All on", () => SLOTS.forEach((_, i) => set(i, true)), "all");
  button("All off", () => SLOTS.forEach((_, i) => set(i, false)), "all");
}
