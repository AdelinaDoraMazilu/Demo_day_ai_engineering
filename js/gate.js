// ============================================================
//  The gate: collar, panels (logo + light strip), door, the
//  corridor behind the door, the glow layer and the foreground
// ============================================================

const PLAQUE = { w: 108, h: 56 };
const PLAQUE_R = 230; // distance of each logo plaque from the centre, along its panel
const STRIP = { r: 163, len: 86, thick: 11 }; // each panel's light, along the edge of the doorway

const ICON_CUP = [
  "M -20 -8 h 32 v 14 a 13 13 0 0 1 -13 13 h -6 a 13 13 0 0 1 -13 -13 z",
  "M 12 -3 h 5 a 7 7 0 0 1 0 14 h -6",
  "M -12 -14 q -4 -5 0 -10 q 4 -5 0 -10",
  "M -4 -14 q -4 -5 0 -10 q 4 -5 0 -10",
  "M 4 -14 q -4 -5 0 -10 q 4 -5 0 -10",
  "M -26 24 h 44",
];

function buildGate() {
  const svg = document.getElementById("layer-gate");
  const defs = el("defs", {}, svg);
  const { rIn, rOut, rCol } = GATE;

  // outer collar
  const collarFace = bevel(svg, octagon(rCol), 13, { hi: "#ffffff", mid: "#d5dbe1", lo: "#76818d" });
  const ring = pathOf(collarFace) + pathOf(octagon(rOut - 6));
  el("path", { d: ring, "fill-rule": "evenodd", fill: "url(#gCollarFace)" }, svg);
  el("path", { d: ring, "fill-rule": "evenodd", fill: "url(#gSheen)", opacity: 0.6 }, svg);
  el("path", { d: ring, "fill-rule": "evenodd", fill: "url(#texPanel)", opacity: 0.6 }, svg);
  const mid = (rOut * COS8 + (rCol * COS8 - 13)) / 2 / COS8; // corner radius of the collar's centre line
  const line = octagon(mid);
  line.forEach((p, k) => {
    const q = line[(k + 1) % 8];
    el("use", { href: "#bolt", x: fmt(p[0]), y: fmt(p[1]) }, svg);
    [0.25, 0.5, 0.75].forEach((f) => el("use", { href: "#rivet", x: fmt(p[0] + (q[0] - p[0]) * f), y: fmt(p[1] + (q[1] - p[1]) * f) }, svg));
  });

  // backplate that shows in the seams between panels
  el("path", { d: pathOf(octagon(rOut)) + pathOf(octagon(rIn - 6)), "fill-rule": "evenodd", fill: "#4a535d" }, svg);

  // the frame lip shades the edge of the doorway (deeper at the top, where the light comes from)
  const opening = octagon(rIn);
  const deep = insetPolygon(opening, 30);
  const nrm = outwardNormals(opening);
  opening.forEach((p, k) => {
    const q = opening[(k + 1) % 8];
    const mx = (p[0] + q[0]) / 2;
    const my = (p[1] + q[1]) / 2;
    const strength = 0.3 + 0.7 * ((facing(nrm[k]) + 1) / 2);
    linear(defs, `gRecess${k}`, [[0, "#1c2630", 0.6 * strength], [1, "#1c2630", 0]], { gradientUnits: "userSpaceOnUse", x1: mx, y1: my, x2: mx - nrm[k][0] * 30, y2: my - nrm[k][1] * 30 });
    el("path", { d: pathOf([p, q, deep[(k + 1) % 8], deep[k]]), fill: `url(#gRecess${k})` }, svg);
  });

  SLOTS.forEach((slot, i) => buildPanel(svg, defs, slot, i));
}

// Turns a point into the light strip's own coordinates (along it, across it)
function stripLocal([x, y], m) {
  const [sx, sy] = polar(STRIP.r, m);
  const t = rad(m + 90);
  const dx = x - sx, dy = y - sy;
  return [dx * Math.cos(t) + dy * Math.sin(t), -dx * Math.sin(t) + dy * Math.cos(t)];
}

function buildPanel(svg, defs, slot, i) {
  const a0 = GATE.start + i * 45;
  const m = a0 + 22.5;
  const poly = insetPolygon([polar(GATE.rOut, a0), polar(GATE.rOut, a0 + 45), polar(GATE.rIn, a0 + 45), polar(GATE.rIn, a0)], 2.5);
  const isLink = slot.type === "company";
  const isBreak = slot.type === "break";
  const label = `${slot.name}, ${slot.start} to ${slot.end}`;

  const group = isLink
    ? el("a", { href: slot.url || `https://${slot.slug}.${BASE_DOMAIN}`, "aria-label": label }, svg)
    : el("g", { "aria-label": label, role: "img" }, svg);
  group.setAttribute("class", `panel ${isLink ? "panel--link" : "panel--static"}`);
  group.setAttribute("data-slot", i);

  el("path", { d: pathOf(poly.map(([x, y]) => [x + 3, y + 6])), fill: "#1c2630", opacity: 0.35 }, group);

  const tones = isBreak ? { hi: "#f4f4f8", mid: "#a9aeb4", lo: "#51565d" } : { hi: "#ffffff", mid: "#e2e6ea", lo: "#808b97" };
  const face = bevel(group, poly, 12, tones);
  const facePath = pathOf(face);
  el("path", { d: facePath }, el("clipPath", { id: `clipFace${i}` }, defs));

  el("path", { d: facePath, fill: isBreak ? "url(#gPanelFaceBreak)" : "url(#gPanelFace)" }, group);
  el("path", { d: facePath, fill: "url(#gSheen)" }, group);
  el("path", { d: facePath, fill: "url(#texPanel)", opacity: 0.55 }, group);
  el("path", { d: facePath, class: "panel__lit", fill: "#7feaff" }, group);

  const stripAt = polar(STRIP.r, m);
  const plaqueAt = polar(PLAQUE_R, m);
  el("circle", { cx: fmt(stripAt[0]), cy: fmt(stripAt[1]), r: 120, fill: "url(#gSpill)", class: "spill", "data-lamp": i, "clip-path": `url(#clipFace${i})` }, group);

  // bolts around the face, kept clear of the light strip and the plaque
  const rivetLine = insetPolygon(face, 8);
  rivetLine.forEach((p, k) => {
    const q = rivetLine[(k + 1) % rivetLine.length];
    const n = Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 30));
    for (let s = 0; s < n; s++) {
      const pt = [p[0] + ((q[0] - p[0]) * s) / n, p[1] + ((q[1] - p[1]) * s) / n];
      const [u, v] = stripLocal(pt, m);
      if (Math.abs(u) < STRIP.len / 2 + 14 && Math.abs(v) < STRIP.thick / 2 + 12) continue;
      if (Math.abs(pt[0] - plaqueAt[0]) < PLAQUE.w / 2 + 10 && Math.abs(pt[1] - plaqueAt[1]) < PLAQUE.h / 2 + 10) continue;
      el("use", { href: "#rivet", x: fmt(pt[0]), y: fmt(pt[1]) }, group);
    }
  });

  if (isLink) buildPlaque(group, slot, plaqueAt);
  else buildStencil(group, slot, plaqueAt);
  buildStrip(group, i, m);

  el("path", { d: pathOf(poly), class: "panel__rim", fill: "none", stroke: "#22d3ee", "stroke-width": 3, "stroke-linejoin": "round" }, group);
}

function buildPlaque(parent, slot, [x, y]) {
  const { w, h } = PLAQUE;
  const g = el("g", { class: "plaque" }, parent);
  const L = x - w / 2, T = y - h / 2;
  el("rect", { x: L - 1, y: T + 1, width: w + 8, height: h + 8, rx: 11, fill: "#1c2630", opacity: 0.3 }, g);
  el("rect", { x: L - 4, y: T - 4, width: w + 8, height: h + 8, rx: 11, fill: "url(#gPlaqueFrame)" }, g);
  el("rect", { x: L, y: T, width: w, height: h, rx: 8, fill: "url(#gPlaqueGlass)" }, g);
  el("image", { href: slot.logo, x: L + 8, y: T + 7, width: w - 16, height: h - 14, preserveAspectRatio: "xMidYMid meet" }, g);
  el("rect", { x: L, y: T, width: w, height: h, rx: 8, fill: "none", stroke: "#4a5560", "stroke-width": 1.4, opacity: 0.45 }, g);
  el("path", { d: `M${L + 5} ${T + 3}h${w * 0.5}l${-w * 0.22} ${h * 0.45}h${-w * 0.28}z`, fill: "#fff", opacity: 0.3 }, g);
}

// The break panel: no logo, just paint sprayed through a stencil
function buildStencil(parent, slot, [x, y]) {
  const g = el("g", { class: "stencil", opacity: 0.92 }, parent);
  const cup = el("g", { transform: `translate(${fmt(x)} ${fmt(y - 16)}) scale(0.8)`, fill: "none", stroke: "#39424c", "stroke-width": 3.6, "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
  ICON_CUP.forEach((d) => el("path", { d }, cup));
  el("text", { x: fmt(x), y: fmt(y + 28), "text-anchor": "middle", "font-family": "'Saira Stencil One', Orbitron, sans-serif", "font-size": 27, "letter-spacing": 3, fill: "#39424c", text: slot.name }, g);
}

// Each panel's light: a glass strip set into the panel, along the edge of the doorway
function buildStrip(parent, i, m) {
  const [x, y] = polar(STRIP.r, m);
  const { len: L, thick: T } = STRIP;
  const g = el("g", { class: "lamp", "data-lamp": i, transform: `translate(${fmt(x)} ${fmt(y)}) rotate(${fmt(m + 90)})` }, parent);
  el("rect", { x: -L / 2 - 5, y: -T / 2 - 5, width: L + 10, height: T + 10, rx: (T + 10) / 2, fill: "#5d6874" }, g);
  el("rect", { x: -L / 2 - 5, y: -T / 2 - 5, width: L + 10, height: T + 10, rx: (T + 10) / 2, fill: "none", stroke: "#fff", "stroke-width": 1.2, opacity: 0.55, transform: "translate(0 1.2)" }, g);
  el("rect", { x: -L / 2, y: -T / 2, width: L, height: T, rx: T / 2, fill: "url(#gStripOff)" }, g);
  el("rect", { x: -L / 2, y: -T / 2, width: L, height: T, rx: T / 2, class: "lamp__on", fill: "url(#gStripOn)" }, g);
  el("rect", { x: -L / 2 + 6, y: -T / 2 + 2, width: L - 12, height: 2.2, rx: 1.1, fill: "#fff", opacity: 0.75 }, g);
}

// ---------- door ----------

function buildDoor() {
  const svg = document.getElementById("layer-door");
  const defs = el("defs", {}, svg);
  const { cx, cy, rIn } = GATE;
  const R = rIn + 18;
  const o = octagon(R);
  const A = R * COS8;
  const step = 22, knee = 40; // the stepped seam where the halves meet
  const seam = [[cx - step, cy - A], [cx - step, cy - knee], [cx + step, cy + knee], [cx + step, cy + A]];
  const halves = {
    l: { poly: [o[0], ...seam, o[5], o[6], o[7]], dir: -1 },
    r: { poly: [seam[0], o[1], o[2], o[3], o[4], seam[3], seam[2], seam[1]], dir: 1 },
  };
  el("path", { d: pathOf(octagon(GATE.rOut - 10)) }, el("clipPath", { id: "clipDoor" }, defs));
  radial(defs, "gLedRed", [[0, "#ff6b5b", 0.9], [1, "#ff2a1a", 0]]);
  radial(defs, "gLedGreen", [[0, "#7ff6ff", 0.9], [1, "#22d3ee", 0]]);
  const slant = (Math.atan2(2 * knee, 2 * step) * 180) / Math.PI - 90; // bars run parallel to the seam

  const wrap = el("g", { "clip-path": "url(#clipDoor)" }, svg);
  const both = el("g", { class: "door-halves" }, wrap);

  for (const [side, { poly, dir }] of Object.entries(halves)) {
    const g = el("g", { class: `door-half door-half--${side}` }, both);
    const face = bevel(g, poly, 6, { hi: "#ffffff", mid: "#d3d9df", lo: "#5d6875" });
    const fp = pathOf(face);
    el("path", { d: fp, fill: "url(#gDoorFace)" }, g);

    // a recessed panel line that follows the seam
    const groove = pathOf(insetPolygon(face, 20));
    el("path", { d: groove, fill: "none", stroke: "#8f9aa6", "stroke-width": 2 }, g);
    el("path", { d: groove, fill: "none", stroke: "#fff", "stroke-width": 1, opacity: 0.8, transform: "translate(1 1.4)" }, g);

    // glowing bars next to the seam (dim while locked, cyan once unlocked)
    const bx = cx + dir * 74, by = cy + dir * 18;
    for (let k = 0; k < 4; k++) {
      const x = bx + dir * (k - 1.5) * 13;
      const bar = el("g", { transform: `translate(${fmt(x)} ${fmt(by)}) rotate(${fmt(slant)})` }, g);
      el("rect", { x: -5, y: -31, width: 10, height: 62, rx: 5, fill: "#5d6874" }, bar);
      el("rect", { x: -3, y: -28, width: 6, height: 56, rx: 3, fill: "#aab4bf" }, bar);
      el("rect", { x: -3, y: -28, width: 6, height: 56, rx: 3, fill: "url(#gStripOn)", class: "door-bar" }, bar);
    }

    // lock status light
    const lx = cx + dir * 70, ly = cy - 100;
    el("rect", { x: lx - 11, y: ly - 6, width: 22, height: 12, rx: 6, fill: "#39424c" }, g);
    el("circle", { cx: lx, cy: ly, r: 16, fill: "url(#gLedRed)", class: "led led--red" }, g);
    el("circle", { cx: lx, cy: ly, r: 16, fill: "url(#gLedGreen)", class: "led led--green" }, g);
    el("rect", { x: lx - 7, y: ly - 2.5, width: 14, height: 5, rx: 2.5, fill: "#ff5444", class: "led led--red" }, g);
    el("rect", { x: lx - 7, y: ly - 2.5, width: 14, height: 5, rx: 2.5, fill: "#9ff8ff", class: "led led--green" }, g);

    el("path", { d: fp, fill: "url(#gSheen)", opacity: 0.6 }, g);
    el("path", { d: fp, fill: "url(#texPanel)", opacity: 0.45 }, g);
  }
}

// ---------- the corridor behind the door ----------

function buildInterior() {
  const svg = document.getElementById("layer-interior");
  const defs = el("defs", {}, svg);
  const { cx, cy, rIn } = GATE;
  const R = rIn + 26;
  el("path", { d: pathOf(octagon(R)) }, el("clipPath", { id: "clipInterior" }, defs));
  radial(defs, "gTunnelEnd", [[0, "#ffffff"], [0.35, "#effdff"], [0.7, "#b4f4ff", 0.7], [1, "#8ff0ff", 0]]);

  const g = el("g", { "clip-path": "url(#clipInterior)" }, svg);
  const N = 9;
  const scale = (k) => 1 / (1 + k * 0.5);
  for (let k = 0; k <= N; k++) {
    const t = Math.pow(k / N, 0.6);
    el("path", { d: pathOf(octagon(R * scale(k))), fill: mix("#97a6bb", "#ffffff", t) }, g);
    el("path", { d: pathOf(octagon(R * scale(k) * 0.95)), fill: "none", stroke: mix("#5a6880", "#dff9ff", t), "stroke-width": fmt(10 * scale(k)) }, g);
  }
  const o1 = octagon(R);
  const o2 = octagon(R * scale(N));
  o1.forEach((p, k) => el("path", { d: `M${fmt(p[0])} ${fmt(p[1])}L${fmt(o2[k][0])} ${fmt(o2[k][1])}`, stroke: "#2e3b4d", "stroke-width": 2.5, opacity: 0.3 }, g));
  el("circle", { cx, cy, r: 84, fill: "url(#gTunnelEnd)" }, g);

  const t = el("g", { class: "welcome", "text-anchor": "middle", "font-family": "Orbitron, sans-serif", "font-weight": 900, fill: "#1d2836", "letter-spacing": 3 }, g);
  el("text", { x: cx, y: cy - 4, "font-size": 23, text: "WELCOME" }, t);
  el("text", { x: cx, y: cy + 24, "font-size": 23, text: "ABOARD" }, t);
}

// ---------- glow layer ----------

function buildGlow() {
  const svg = document.getElementById("layer-glow");
  const defs = el("defs", {}, svg);
  radial(defs, "gNavHalo", [[0, "#ff3a3a", 0.6], [0.3, "#ff2a2a", 0.2], [1, "#ff2a1a", 0]]);

  el("circle", { cx: GATE.cx, cy: GATE.cy, r: 860, fill: "url(#gDoorLight)", class: "door-light" }, svg);

  SLOTS.forEach((_, i) => {
    const m = slotMid(i);
    const [x, y] = polar(STRIP.r, m);
    el("ellipse", { rx: 84, ry: 30, fill: "url(#gHalo)", class: "halo", "data-lamp": i, transform: `translate(${fmt(x)} ${fmt(y)}) rotate(${fmt(m + 90)})` }, svg);
  });

  [[151, 300], [1769, 300]].forEach(([x, y], k) => {
    const g = el("g", { class: "blink", style: `animation-delay:${k * 1.3}s` }, svg);
    el("circle", { cx: x, cy: y, r: 34, fill: "url(#gNavHalo)" }, g);
    el("circle", { cx: x, cy: y, r: 4.5, fill: "#ff3b3b" }, g);
  });
}

// ---------- foreground silhouettes (blurred in CSS) ----------

function buildForeground() {
  const svg = document.getElementById("layer-fg");
  const ink = "#b4bcc5";
  el("rect", { x: -300, y: 1024, width: 640, height: 60, rx: 30, fill: ink }, svg);
  el("rect", { x: 250, y: 1002, width: 36, height: 110, rx: 6, fill: ink }, svg);
  el("rect", { x: 1590, y: 1034, width: 700, height: 52, rx: 26, fill: ink }, svg);
  el("rect", { x: 1640, y: 1008, width: 32, height: 104, rx: 6, fill: ink }, svg);
}
