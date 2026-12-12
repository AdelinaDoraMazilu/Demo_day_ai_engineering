// ============================================================
//  Background hull, the title sign and the digital clocks
// ============================================================

const CLOCK = { w: 240, h: 64, gap: 30 };

// Clock centres: just outside the collar, next to their panel, always upright.
function clockPositions() {
  const aCol = GATE.rCol * COS8;
  return SLOTS.map((_, i) => {
    const m = rad(slotMid(i));
    const dx = Math.cos(m);
    const dy = Math.sin(m);
    const t = aCol + CLOCK.gap + (Math.abs(dx) * CLOCK.w) / 2 + (Math.abs(dy) * CLOCK.h) / 2;
    return [GATE.cx + dx * t, GATE.cy + dy * t];
  });
}

// ---------- hull: layered white plating ----------

function buildHull() {
  const svg = document.getElementById("layer-hull");
  const defs = el("defs", {}, svg);
  const all = { x: -1300, y: -800, width: 4520, height: 2680 }; // far past the viewBox, for wide screens + parallax

  // plain plating for the far edges, only seen on very wide or tall screens
  const pat = el("pattern", { id: "hullPlates", patternUnits: "userSpaceOnUse", width: 320, height: 200 }, defs);
  el("rect", { width: 320, height: 200, fill: "#e3e7eb" }, pat);
  el("path", { d: "M0 1H320M1 0V200", stroke: "#9aa4ae", "stroke-width": 2, fill: "none" }, pat);
  el("path", { d: "M0 3.5H320M3.5 0V200", stroke: "#fff", "stroke-width": 1.5, fill: "none" }, pat);

  linear(defs, "gHullShade", [[0, "#ffffff", 0.3], [0.45, "#ffffff", 0], [1, "#2c3844", 0.3]], { gradientUnits: "userSpaceOnUse", x1: 0, y1: -100, x2: 0, y2: 1250 });
  radial(defs, "gSignSpill", [[0, "#7ff3ea", 0.16], [1, "#7ff3ea", 0]]);
  linear(defs, "gRibFace", [[0, "#ffffff"], [0.35, "#dde3e8"], [1, "#98a2ac"]], { x1: "0", y1: "0", x2: "1", y2: "0" });

  el("rect", { ...all, fill: "url(#hullPlates)" }, svg);
  greebles(svg, [-380, -260, 2680, 1600]);
  el("rect", { ...all, fill: "url(#texHull)", opacity: 0.8 }, svg);
  el("rect", { ...all, fill: "url(#gHullShade)" }, svg);
  el("ellipse", { cx: 960, cy: 60, rx: 1000, ry: 520, fill: "url(#gSignSpill)" }, svg);

  // the gate sits in a recessed bay and throws a soft shadow into it
  const bay = bevel(svg, octagon(GATE.rCol + 34), 10, { hi: "#ffffff", mid: "#aab4be", lo: "#5d6874" }, { sunken: true });
  el("path", { d: pathOf(bay), fill: "#a7b1bb" }, svg);
  el("path", { d: pathOf(bay), fill: "url(#texHull)" }, svg);
  el("path", { d: pathOf(octagon(GATE.rCol + 6, GATE.cx + 14, GATE.cy + 24)), fill: "#1c2630", opacity: 0.55, filter: "url(#fBlur22)" }, svg);
  el("path", { d: pathOf(octagon(GATE.rCol + 2)), fill: "none", stroke: "#1c2630", "stroke-width": 8, opacity: 0.45, filter: "url(#fBlur3)" }, svg);
}

// Splits the wall into plates of different sizes, some raised, some sunk, with small details.
function greebles(svg, [x0, y0, w0, h0]) {
  const r = rng(11);
  el("rect", { x: x0, y: y0, width: w0, height: h0, fill: "#76818c" }, svg); // shows in the seams
  const layers = {
    shadow: el("g", { fill: "#1c2630", opacity: 0.4, filter: "url(#fBlur8)" }, svg),
    plate: el("g", {}, svg),
    red: el("g", {}, svg),
  };
  const leaves = [];
  (function split(x, y, w, h, d) {
    const canCut = w > 170;
    const canSlice = h > 130;
    if (d > 7 || (!canCut && !canSlice) || (d > 3 && r() < 0.18)) return leaves.push([x, y, w, h]);
    const cut = canCut && (!canSlice || r() < (w / h > 1.2 ? 0.75 : 0.4));
    const f = 0.3 + r() * 0.4;
    if (cut) {
      const a = Math.round(w * f);
      split(x, y, a, h, d + 1);
      split(x + a, y, w - a, h, d + 1);
    } else {
      const a = Math.round(h * f);
      split(x, y, w, a, d + 1);
      split(x, y + a, w, h - a, d + 1);
    }
  })(x0, y0, w0, h0, 0);
  leaves.forEach(([x, y, w, h]) => greeblePlate(layers, r, x + 3, y + 3, w - 6, h - 6, true));
}

function rectPoly(x, y, w, h, c = 0, corner = 0) {
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  if (!c) return pts;
  const out = [];
  pts.forEach((p, i) => {
    if (i !== corner) return out.push(p);
    const toward = (q) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) / l) * c, p[1] + ((q[1] - p[1]) / l) * c];
    };
    out.push(toward(pts[(i + 3) % 4]), toward(pts[(i + 1) % 4]));
  });
  return out;
}

function greeblePlate(layers, r, x, y, w, h, top) {
  if (w < 18 || h < 18) return;
  const chamfer = r() < 0.35 ? Math.min(w, h) * (0.15 + r() * 0.2) : 0;
  const poly = rectPoly(x, y, w, h, chamfer, Math.floor(r() * 4));
  const raised = r() < 0.75;
  const depth = top ? 3 + Math.round(r() * 4) : 3;
  if (raised) el("path", { d: pathOf(poly.map(([px, py]) => [px + (top ? 5 : 3), py + (top ? 9 : 5)])) }, layers.shadow);
  const tone = mix("#f4f6f8", "#c3cbd3", r() * 0.8);
  const face = bevel(layers.plate, poly, depth, { hi: "#ffffff", mid: tone, lo: "#6a7581" }, { sunken: !raised });
  el("path", { d: pathOf(face), fill: tone }, layers.plate);
  if (!top) return;

  const [fx, fy] = [x + depth, y + depth];
  const [fw, fh] = [w - 2 * depth, h - 2 * depth];
  const roll = r();
  if (roll < 0.34 && fw > 90 && fh > 70) {
    // a smaller plate stacked on top
    const ix = 10 + r() * fw * 0.25, iy = 10 + r() * fh * 0.25;
    greeblePlate(layers, r, fx + ix, fy + iy, fw - ix - 10 - r() * fw * 0.25, fh - iy - 10 - r() * fh * 0.25, false);
  } else if (roll < 0.58) {
    // engraved lines along the long side
    const n = 2 + Math.floor(r() * 3);
    const horizontal = fw >= fh;
    for (let k = 0; k < n; k++) {
      const o = 10 + k * 7;
      const d = horizontal ? `M${fx + 12} ${fy + o}H${fx + fw * (0.4 + r() * 0.5)}` : `M${fx + o} ${fy + 12}V${fy + fh * (0.4 + r() * 0.5)}`;
      el("path", { d, stroke: "#9aa4ae", "stroke-width": 1.6, fill: "none" }, layers.plate);
      el("path", { d, stroke: "#fff", "stroke-width": 1, fill: "none", transform: "translate(1 1.4)" }, layers.plate);
    }
  } else if (roll < 0.7 && fw > 70 && fh > 44) {
    // little vent
    const vw = Math.min(fw - 24, 60 + r() * 60), vh = Math.min(fh - 24, 26 + r() * 30);
    const vx = fx + 12, vy = fy + fh - vh - 12;
    const inner = bevel(layers.plate, rectPoly(vx, vy, vw, vh), 3, { hi: "#ffffff", mid: "#b7c0c8", lo: "#6b7682" }, { sunken: true });
    el("path", { d: pathOf(inner), fill: "#59636e" }, layers.plate);
    for (let sy = vy + 6; sy < vy + vh - 6; sy += 7) el("rect", { x: vx + 5, y: sy, width: vw - 10, height: 3, rx: 1.5, fill: "#c3cbd2" }, layers.plate);
  }
  if (r() < 0.12 && fw > 60) {
    // thin red light strip
    const len = fw * (0.25 + r() * 0.35), sx = fx + 10 + r() * (fw - len - 20), sy = r() < 0.5 ? fy + 6 : fy + fh - 10;
    el("rect", { x: sx, y: sy, width: len, height: 4, fill: "#ff2a32", filter: "url(#fBlur3)", opacity: 0.75 }, layers.red);
    el("rect", { x: sx, y: sy, width: len, height: 4, rx: 1, fill: "#e3242b" }, layers.red);
  }
  if (r() < 0.3 && fw > 50 && fh > 40) {
    [[fx + 8, fy + 8], [fx + fw - 8, fy + 8], [fx + 8, fy + fh - 8], [fx + fw - 8, fy + fh - 8]].forEach(([sx, sy]) =>
      el("use", { href: "#screw", x: fmt(sx), y: fmt(sy) }, layers.plate)
    );
  }
}

// ---------- sign + clocks (mounted on the hull) ----------

function buildMount() {
  const svg = document.getElementById("layer-mount");
  const defs = el("defs", {}, svg);
  const scan = el("pattern", { id: "pScan", patternUnits: "userSpaceOnUse", width: 4, height: 4 }, defs);
  el("rect", { y: 3, width: 4, height: 1, fill: "#000", opacity: 0.22 }, scan);

  buildSign(svg);
  const pos = clockPositions();
  SLOTS.forEach((slot, i) => buildClock(svg, slot, i, pos[i]));
}

function buildSign(svg) {
  const x = 370, y = 18, w = 1180, h = 104;
  const g = el("g", { class: "sign" }, svg);

  // hanging brackets
  [960 - 430, 960 + 430].forEach((bx) => {
    el("rect", { x: bx - 9 + 5, y: -160, width: 18, height: y + 180, fill: "#1c2630", opacity: 0.25, filter: "url(#fBlur3)" }, g);
    el("rect", { x: bx - 9, y: -160, width: 18, height: y + 172, fill: "url(#gRibFace)" }, g);
  });

  el("rect", { x: x + 8, y: y + 14, width: w, height: h, rx: 24, fill: "#1c2630", opacity: 0.35, filter: "url(#fBlur8)" }, g);
  el("rect", { x, y, width: w, height: h, rx: 24, fill: "url(#gSignHousing)" }, g);
  el("rect", { x: x + 1.5, y: y + 1.5, width: w - 3, height: h - 3, rx: 22.5, fill: "none", stroke: "url(#gRimLight)", "stroke-width": 3 }, g);
  el("rect", { x, y, width: w, height: h, rx: 24, fill: "url(#texPanel)", opacity: 0.6 }, g);

  const gx = x + 14, gy = y + 14, gw = w - 28, gh = h - 28;
  el("rect", { x: gx - 3, y: gy - 3, width: gw + 6, height: gh + 6, rx: 16, fill: "#8d97a1" }, g);
  el("rect", { x: gx, y: gy, width: gw, height: gh, rx: 14, fill: "url(#gSignGlass)" }, g);
  el("rect", { x: gx, y: gy, width: gw, height: gh, rx: 14, fill: "url(#pScan)" }, g);

  const text = el("g", { class: "sign__text", filter: "url(#fGlowText)", "text-anchor": "middle", "font-family": "Orbitron, sans-serif" }, g);
  const line1 = el("text", { x: 960, y: 73, "font-size": 34, "font-weight": 700, "letter-spacing": 3, fill: "#effffc", text: "DEMO DAY — AI ENGINEERING PRACTICAL" }, text);
  el("text", { x: 960, y: 99, "font-size": 18, "font-weight": 500, "letter-spacing": 9, fill: "#8ff7ea", text: "2026 – 2027" }, text);

  el("rect", { x: gx, y: gy, width: gw, height: gh, rx: 14, fill: "none", stroke: "#000", "stroke-width": 4, opacity: 0.5 }, g);
  el("rect", { x: gx + 6, y: gy + 3, width: gw - 12, height: gh * 0.42, rx: 10, fill: "url(#gGlare)", opacity: 0.22 }, g);
  [[x + 22, y + 9], [x + w - 22, y + 9], [x + 22, y + h - 9], [x + w - 22, y + h - 9]].forEach(([sx, sy]) =>
    el("use", { href: "#screw", x: sx, y: sy }, g)
  );

  // keep the title inside the glass whatever font the browser ends up using
  const fit = () => {
    line1.removeAttribute("textLength");
    if (line1.getComputedTextLength() > gw - 48) {
      line1.setAttribute("textLength", gw - 48);
      line1.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
  };
  fit();
  if (document.fonts) document.fonts.ready.then(fit);
}

function buildClock(svg, slot, i, [cx, cy]) {
  const { w, h } = CLOCK;
  const g = el("g", { class: "clock", "data-clock": i, transform: `translate(${fmt(cx)} ${fmt(cy)})` }, svg);
  const box = { x: -w / 2, y: -h / 2, width: w, height: h, rx: h / 2 };

  el("rect", { ...box, x: box.x + 6, y: box.y + 10, fill: "#1c2630", opacity: 0.35, filter: "url(#fBlur8)" }, g);
  el("rect", { ...box, fill: "url(#gCasing)" }, g);
  el("rect", { ...box, fill: "url(#texPanel)", opacity: 0.5 }, g);
  el("rect", { x: box.x + 1.5, y: box.y + 1.5, width: w - 3, height: h - 3, rx: h / 2 - 1.5, fill: "none", stroke: "url(#gCasingRim)", "stroke-width": 3 }, g);
  // yellow trim, like the outline in the sketch
  el("rect", { x: box.x + 5.5, y: box.y + 5.5, width: w - 11, height: h - 11, rx: h / 2 - 5.5, fill: "none", stroke: "#f2b42c", "stroke-width": 3.2 }, g);
  el("rect", { x: box.x + 5.5, y: box.y + 5.5, width: w - 11, height: h - 11, rx: h / 2 - 5.5, class: "clock__hot", fill: "none", stroke: "#ffe27a", "stroke-width": 4.5 }, g);

  const sw = 200, sh = 42;
  el("rect", { x: -sw / 2 - 3, y: -sh / 2 - 3, width: sw + 6, height: sh + 6, rx: 13, fill: "#5f6973" }, g);
  el("rect", { x: -sw / 2, y: -sh / 2, width: sw, height: sh, rx: 10, fill: "url(#gScreen)" }, g);

  const digits = el("g", { transform: "skewX(-7)" }, g);
  sevenSegment(digits, `${slot.start}-${slot.end}`, 0, -12);

  el("rect", { x: -sw / 2, y: -sh / 2, width: sw, height: sh, rx: 10, fill: "url(#gScreenGlare)" }, g);
  el("rect", { x: -sw / 2, y: -sh / 2, width: sw, height: sh, rx: 10, fill: "none", stroke: "#000", "stroke-width": 2.5, opacity: 0.6 }, g);
  [-(w / 2 - 15), w / 2 - 15].forEach((sx) => el("use", { href: "#screw", x: sx, y: 0 }, g));
}

// ---------- 7-segment digits ----------

const SEGMENTS = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g" };

function segmentShapes(w, h, t) {
  const ht = t / 2, gp = 0.7, m = h / 2;
  const H = (y) => [[ht + gp, y], [t + gp, y - ht], [w - t - gp, y - ht], [w - ht - gp, y], [w - t - gp, y + ht], [t + gp, y + ht]];
  const V = (x, y0, y1) => [[x, y0 + gp], [x + ht, y0 + ht + gp], [x + ht, y1 - ht - gp], [x, y1 - gp], [x - ht, y1 - ht - gp], [x - ht, y0 + ht + gp]];
  return { a: H(ht), g: H(m), d: H(h - ht), f: V(ht, ht, m), e: V(ht, m, h - ht), b: V(w - ht, ht, m), c: V(w - ht, m, h - ht) };
}

// Draws `text` centred on x, top at y. Unlit segments stay faintly visible, like a real display.
function sevenSegment(parent, text, x, y, { w = 14, h = 24, t = 3.2, gap = 3.6 } = {}) {
  const off = el("g", { fill: "#7ffbea", opacity: 0.08 }, parent);
  const on = el("g", { class: "clock__glow", fill: "#a8fff4", filter: "url(#fGlowDigits)" }, parent);
  const digit = segmentShapes(w, h, t);
  const dash = segmentShapes(w * 0.9, h, t);
  const widthOf = (ch) => (ch === ":" ? 4 : ch === "-" ? w * 0.9 + 8 : w);
  const chars = [...text];
  const total = chars.reduce((s, ch) => s + widthOf(ch), 0) + gap * (chars.length - 1);

  let cx = x - total / 2;
  for (const ch of chars) {
    if (ch === ":") {
      [h * 0.3, h * 0.7].forEach((yy) => el("rect", { x: cx, y: y + yy - 2, width: 4, height: 4, rx: 0.8 }, on));
    } else {
      const shapes = ch === "-" ? dash : digit;
      const ox = ch === "-" ? cx + 4 : cx;
      const lit = SEGMENTS[ch] || "";
      for (const s of ch === "-" ? "g" : "abcdefg") {
        const poly = shapes[s].map(([px, py]) => [ox + px, y + py]);
        el("path", { d: pathOf(poly) }, lit.includes(s) ? on : off);
      }
    }
    cx += widthOf(ch) + gap;
  }
}
