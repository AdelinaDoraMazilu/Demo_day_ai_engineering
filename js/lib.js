// ============================================================
//  Shared helpers: geometry, lighting, SVG builders, textures
// ============================================================

const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW = { w: 1920, h: 1080 }; // every layer uses this coordinate system

// Gate geometry (viewBox units). Octagon corners sit at -112.5° + k·45°,
// so the top and bottom edges are flat.
const GATE = {
  cx: 960,
  cy: 596,
  rIn: 146, // corner radius of the door opening
  rOut: 336, // corner radius of the ring of panels
  rCol: 382, // corner radius of the outer collar
  start: -67.5, // the first slot starts here and the rest follow clockwise
};
const COS8 = Math.cos(Math.PI / 8); // corner radius -> distance to the middle of an edge

// Key light: from the top, a little to the left (unit vector pointing at the light).
const LIGHT = (() => {
  const l = Math.hypot(0.35, 1);
  return [-0.35 / l, -1 / l];
})();

const rad = (deg) => (deg * Math.PI) / 180;
const polar = (r, deg, cx = GATE.cx, cy = GATE.cy) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))];
const octagon = (r, cx = GATE.cx, cy = GATE.cy) =>
  Array.from({ length: 8 }, (_, k) => polar(r, -112.5 + k * 45, cx, cy));
const fmt = (n) => Math.round(n * 10) / 10;
const pathOf = (poly) => `M${poly.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join("L")}Z`;
const slotMid = (i) => GATE.start + i * 45 + 22.5;

function el(tag, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  if (parent) parent.appendChild(node);
  return node;
}

// Seeded random numbers, so the scene looks the same on every visit
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- polygons ----------

function signedArea(poly) {
  let a = 0;
  poly.forEach(([x0, y0], i) => {
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  });
  return a / 2;
}

// Outward unit normal of each edge (edge i runs from poly[i] to poly[i + 1])
function outwardNormals(poly) {
  const s = Math.sign(signedArea(poly));
  return poly.map(([x0, y0], i) => {
    const [x1, y1] = poly[(i + 1) % poly.length];
    const len = Math.hypot(x1 - x0, y1 - y0);
    return [(s * (y1 - y0)) / len, (-s * (x1 - x0)) / len];
  });
}

// Shrink a convex polygon by d on every side (mitred corners)
function insetPolygon(poly, d) {
  const n = outwardNormals(poly);
  const lines = poly.map(([x, y], i) => {
    const [x1, y1] = poly[(i + 1) % poly.length];
    return { p: [x - n[i][0] * d, y - n[i][1] * d], v: [x1 - x, y1 - y] };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i - 1 + lines.length) % lines.length];
    const cross = prev.v[0] * cur.v[1] - prev.v[1] * cur.v[0];
    const t = ((cur.p[0] - prev.p[0]) * cur.v[1] - (cur.p[1] - prev.p[1]) * cur.v[0]) / cross;
    return [prev.p[0] + prev.v[0] * t, prev.p[1] + prev.v[1] * t];
  });
}

// ---------- colour + light ----------

const hexRgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
};
const facing = (n) => n[0] * LIGHT[0] + n[1] * LIGHT[1]; // -1 (away from light) .. 1 (towards it)

function shadeFor(n, { hi, mid, lo }) {
  const d = facing(n);
  return d >= 0 ? mix(mid, hi, Math.pow(d, 0.8)) : mix(mid, lo, Math.pow(-d, 0.8));
}

// Raised plate: paints the bevel facets around `poly`, lit by LIGHT, and
// returns the inner polygon (the flat face). `sunken` flips the lighting.
function bevel(parent, poly, depth, tones, { sunken = false, cls = "bevel" } = {}) {
  const inner = insetPolygon(poly, depth);
  const n = outwardNormals(poly);
  const g = el("g", { class: cls }, parent);
  poly.forEach((p, i) => {
    const j = (i + 1) % poly.length;
    const normal = sunken ? [-n[i][0], -n[i][1]] : n[i];
    const fill = shadeFor(normal, tones);
    el("path", { d: pathOf([p, poly[j], inner[j], inner[i]]), fill, stroke: fill, "stroke-width": 0.6 }, g);
  });
  return inner;
}

// ---------- defs: gradients, patterns, symbols ----------

function linear(defs, id, stops, attrs = {}) {
  const g = el("linearGradient", { id, ...attrs }, defs);
  stops.forEach(([o, c, a = 1]) => el("stop", { offset: o, "stop-color": c, "stop-opacity": a }, g));
  return g;
}

function radial(defs, id, stops, attrs = {}) {
  const g = el("radialGradient", { id, ...attrs }, defs);
  stops.forEach(([o, c, a = 1]) => el("stop", { offset: o, "stop-color": c, "stop-opacity": a }, g));
  return g;
}

function blurFilter(defs, id, std) {
  const f = el("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
  el("feGaussianBlur", { stdDeviation: std }, f);
}

function glowFilter(defs, id, std, layers = 2) {
  const f = el("filter", { id, x: "-30%", y: "-60%", width: "160%", height: "220%" }, defs);
  el("feGaussianBlur", { in: "SourceGraphic", stdDeviation: std, result: "b" }, f);
  const m = el("feMerge", {}, f);
  for (let k = 0; k < layers; k++) el("feMergeNode", { in: "b" }, m);
  el("feMergeNode", { in: "SourceGraphic" }, m);
}

// Painted-metal wear: speckle, grime blotches, drips and scratches on a transparent tile
function wearTexture(size, seed, o) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const r = rng(seed);

  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r();
    const light = v > 0.5;
    const a = Math.abs(v - 0.5) * 2;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 0;
    img.data[i + 3] = a * a * a * (light ? o.speckLight : o.speckDark) * 255;
  }
  g.putImageData(img, 0, 0);

  // draw something at (x, y) and at its wrapped copies, so the tile repeats seamlessly
  const wrap = (x, y, reach, draw) => {
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        const X = x + dx;
        const Y = y + dy;
        if (X > -reach && X < size + reach && Y > -reach && Y < size + reach) draw(X, Y);
      }
  };

  for (let k = 0; k < o.blotches; k++) {
    const x = r() * size, y = r() * size, rr = 18 + r() * 80, a = 0.03 + r() * o.blotchAlpha;
    wrap(x, y, rr, (X, Y) => {
      const gr = g.createRadialGradient(X, Y, 0, X, Y, rr);
      gr.addColorStop(0, `rgba(10,12,16,${a})`);
      gr.addColorStop(1, "rgba(10,12,16,0)");
      g.fillStyle = gr;
      g.fillRect(X - rr, Y - rr, rr * 2, rr * 2);
    });
  }

  for (let k = 0; k < o.drips; k++) {
    const x = r() * size, y = r() * size, len = 30 + r() * 140, w = 1 + r() * 4, a = 0.05 + r() * o.dripAlpha;
    wrap(x, y, len + 10, (X, Y) => {
      const gr = g.createLinearGradient(X, Y, X, Y + len);
      gr.addColorStop(0, `rgba(12,9,6,${a})`);
      gr.addColorStop(1, "rgba(12,9,6,0)");
      g.fillStyle = gr;
      g.fillRect(X - w / 2, Y, w, len);
    });
  }

  g.lineCap = "round";
  for (let k = 0; k < o.scratches; k++) {
    const x = r() * size, y = r() * size, ang = r() * Math.PI, len = 5 + r() * 34;
    const a = 0.05 + r() * o.scratchAlpha, w = 0.5 + r() * 0.9;
    wrap(x, y, len, (X, Y) => {
      g.strokeStyle = `rgba(235,245,255,${a})`;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(X, Y);
      g.lineTo(X + Math.cos(ang) * len, Y + Math.sin(ang) * len);
      g.stroke();
    });
  }
  return c.toDataURL("image/png");
}

function imagePattern(defs, id, href, size, extra = {}) {
  const p = el("pattern", { id, patternUnits: "userSpaceOnUse", width: size, height: size, ...extra }, defs);
  el("image", { href, width: size, height: size }, p);
}

function buildDefs() {
  const svg = document.getElementById("defs");
  const d = el("defs", {}, svg);
  const { cx, cy } = GATE;

  // textures
  imagePattern(d, "texPanel", wearTexture(512, 7, { speckLight: 0.2, speckDark: 0.16, blotches: 40, blotchAlpha: 0.05, drips: 22, dripAlpha: 0.06, scratches: 90, scratchAlpha: 0.1 }), 512);
  imagePattern(d, "texHull", wearTexture(512, 21, { speckLight: 0.15, speckDark: 0.12, blotches: 50, blotchAlpha: 0.05, drips: 26, dripAlpha: 0.05, scratches: 40, scratchAlpha: 0.08 }), 512, { patternTransform: "scale(1.6)" });

  // metal faces, lit as one surface across the whole gate
  const across = { gradientUnits: "userSpaceOnUse", x1: cx - 260, y1: cy - 400, x2: cx + 220, y2: cy + 400 };
  linear(d, "gPanelFace", [[0, "#ffffff"], [0.45, "#e8ecf0"], [1, "#bcc5ce"]], across);
  linear(d, "gPanelFaceBreak", [[0, "#b9bec3"], [0.45, "#959ba1"], [1, "#686e75"]], across);
  linear(d, "gSheen", [[0, "#fff", 0], [0.36, "#fff", 0], [0.43, "#e8fbff", 0.2], [0.47, "#fff", 0.05], [0.53, "#e8fbff", 0.14], [0.6, "#fff", 0]], { gradientUnits: "userSpaceOnUse", x1: cx - 380, y1: cy - 300, x2: cx + 380, y2: cy + 300 });
  linear(d, "gCollarFace", [[0, "#ffffff"], [0.5, "#dde2e7"], [1, "#a9b2bb"]], { gradientUnits: "userSpaceOnUse", x1: cx - 200, y1: cy - 400, x2: cx + 200, y2: cy + 400 });
  linear(d, "gDoorFace", [[0, "#f7f9fb"], [0.5, "#dbe0e6"], [1, "#a9b3bd"]], { gradientUnits: "userSpaceOnUse", x1: cx - 120, y1: cy - 160, x2: cx + 120, y2: cy + 160 });

  // small round parts
  radial(d, "gRivet", [[0, "#ffffff"], [0.3, "#eef2f5"], [0.68, "#a3adb7"], [1, "#59636d"]], { cx: "0.36", cy: "0.32", r: "0.75" });
  linear(d, "gStripOff", [[0, "#f3f6f9"], [0.5, "#c3ccd6"], [1, "#9aa6b3"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gStripOn", [[0, "#ffffff"], [0.45, "#a6f7ff"], [1, "#19c6e6"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  radial(d, "gHalo", [[0, "#5fe6ff", 0.55], [0.3, "#3fd8f5", 0.22], [0.65, "#22c8ea", 0.05], [1, "#22c8ea", 0]]);
  radial(d, "gSpill", [[0, "#7feaff", 0.5], [0.45, "#4fdcf5", 0.15], [1, "#22c8ea", 0]]);

  // plaques for the logos
  linear(d, "gPlaqueGlass", [[0, "#fbfdff"], [0.55, "#e6eef4"], [1, "#c6d3dd"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gPlaqueFrame", [[0, "#f4f7f9"], [0.5, "#aeb8c1"], [1, "#69737d"]], { x1: "0.3", y1: "0", x2: "0.7", y2: "1" });
  linear(d, "gGlare", [[0, "#fff", 0.55], [0.5, "#fff", 0.08], [1, "#fff", 0]], { x1: "0", y1: "0", x2: "0", y2: "1" });

  // clocks
  linear(d, "gCasing", [[0, "#ffffff"], [0.4, "#eef1f4"], [0.8, "#c8cfd6"], [1, "#949ea8"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gCasingRim", [[0, "#ffffff", 0.9], [0.35, "#fff", 0], [0.7, "#000", 0], [1, "#2a3440", 0.5]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gScreen", [[0, "#02090c"], [1, "#072128"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gScreenGlare", [[0, "#bff", 0.16], [0.45, "#bff", 0.04], [0.5, "#bff", 0]], { x1: "0", y1: "0", x2: "0", y2: "1" });

  // sign
  linear(d, "gSignHousing", [[0, "#ffffff"], [0.5, "#dfe4e9"], [1, "#a3adb7"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gSignGlass", [[0, "#22343f"], [0.55, "#121f28"], [1, "#0a141b"]], { x1: "0", y1: "0", x2: "0", y2: "1" });
  linear(d, "gRimLight", [[0, "#ffffff", 0.9], [0.3, "#fff", 0], [0.75, "#000", 0], [1, "#26303a", 0.45]], { x1: "0", y1: "0", x2: "0", y2: "1" });

  // light pouring out of the open door
  // (clear in the middle so the corridor stays visible, brightest where it spills over the frame)
  radial(d, "gDoorLight", [[0, "#e9fdff", 0], [0.13, "#bff6ff", 0.05], [0.17, "#8eeeff", 0.24], [0.24, "#6fe3fa", 0.1], [0.45, "#6fe3fa", 0.03], [1, "#6fe3fa", 0]]);

  blurFilter(d, "fBlur3", 3);
  blurFilter(d, "fBlur8", 8);
  blurFilter(d, "fBlur22", 22);
  glowFilter(d, "fGlowText", 4, 1);
  glowFilter(d, "fGlowDigits", 2.6);

  // rivet, bolt and screw symbols (drawn around 0,0)
  const rivet = el("g", { id: "rivet" }, d);
  el("ellipse", { cx: 1.3, cy: 1.8, rx: 4.3, ry: 4, fill: "#1c2630", opacity: 0.3 }, rivet);
  el("circle", { r: 3.6, fill: "url(#gRivet)" }, rivet);

  const rivetSmall = el("g", { id: "rivetSmall" }, d);
  el("ellipse", { cx: 1, cy: 1.4, rx: 3.2, ry: 3, fill: "#1c2630", opacity: 0.25 }, rivetSmall);
  el("circle", { r: 2.6, fill: "url(#gRivet)", opacity: 0.85 }, rivetSmall);

  const bolt = el("g", { id: "bolt" }, d);
  el("circle", { cx: 2, cy: 3, r: 10, fill: "#1c2630", opacity: 0.32 }, bolt);
  el("path", { d: pathOf(Array.from({ length: 6 }, (_, k) => polar(9, k * 60 + 30, 0, 0))), fill: "url(#gRivet)" }, bolt);
  el("circle", { r: 4.2, fill: "none", stroke: "#1b232b", "stroke-width": 1.2, opacity: 0.7 }, bolt);

  const screw = el("g", { id: "screw" }, d);
  el("circle", { cx: 0.6, cy: 0.9, r: 3.3, fill: "#000", opacity: 0.4 }, screw);
  el("circle", { r: 2.8, fill: "url(#gRivet)" }, screw);
  el("path", { d: "M-1.8 -0.9L1.8 0.9", stroke: "#1d252d", "stroke-width": 0.9 }, screw);
}
