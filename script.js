// ============================================================
//  CONFIG — edit here
// ============================================================

// Each company links to https://<slug>.<BASE_DOMAIN>, unless it defines a url override.
const BASE_DOMAIN = "aiengineeringpractical.com";

// Clockwise from the top (13:00). 8 equal slices.
// `logo` slots: w/h is the box the logo is fitted into (keeps aspect ratio).
const SLOTS = [
  { type: "company", name: "ACLO",      slug: "aclo",      logo: "logos/aclo_logo.png",      start: "13:00", end: "13:20", w: 135, h: 55 },
  { type: "company", name: "Memorylab", slug: "memorylab", logo: "logos/memorylab_logo.svg", start: "13:20", end: "13:40", w: 140, h: 55 },
  { type: "company", name: "OneThird",  slug: "onethird",  logo: "logos/onethird_logo.webp", start: "13:40", end: "14:00", w: 140, h: 55 },
  { type: "break",   name: "BREAK",                                                     start: "14:00", end: "14:20" },
  { type: "company", name: "Youwe",     slug: "youwe",     logo: "logos/youwe_logo.png",     start: "14:20", end: "14:40", w: 95,  h: 85 },
  { type: "company", name: "Hulo",      slug: "hulo",      logo: "logos/hulo_logo.png",      start: "14:40", end: "15:00", w: 130, h: 60 },
  { type: "company", name: "Gasunie",   slug: "gasunie",   logo: "logos/gasunie_logo.webp",  start: "15:00", end: "15:20", w: 140, h: 60 },
  { type: "company", name: "Valtes",    slug: "valtes",    url: "https://valteswhatsthepoint.com", logo: "logos/valtes_logo.png", start: "15:20", end: "15:40", w: 135, h: 55 },
];

// ============================================================
//  GEOMETRY
// ============================================================

const SVG_NS = "http://www.w3.org/2000/svg";
// The wheel is an octagon (8 sides). Radii below are to the corners.
const R_OUTER = 360;
const R_INNER = 170;
const SLICE = 360 / SLOTS.length;
const APOTHEM = Math.cos(((SLICE / 2) * Math.PI) / 180); // corner radius -> mid-edge distance
const R_MID = ((R_OUTER + R_INNER) / 2) * APOTHEM; // where logos sit
const R_ARROWS = 462; // corner radius of the octagon the time arrows run along
const HOVER_LIFT = 12; // how far a slice pops out on hover
const START_ANGLE = -90 + SLICE / 2; // rotated half a slice clockwise so the top and bottom edges are flat

const rad = (deg) => (deg * Math.PI) / 180;
const polar = (r, deg) => [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))];

function el(tag, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

// One trapezoid slice of the octagon between corner angles a0 and a1
function slicePath(a0, a1) {
  const pts = [polar(R_OUTER, a0), polar(R_OUTER, a1), polar(R_INNER, a1), polar(R_INNER, a0)];
  return `M ${pts.map(([x, y]) => `${x} ${y}`).join(" L ")} Z`;
}

// A full octagon with corner radius r
function octagonPath(r) {
  const pts = SLOTS.map((_, i) => polar(r, START_ANGLE + i * SLICE));
  return `M ${pts.map(([x, y]) => `${x} ${y}`).join(" L ")} Z`;
}

// Straight arrow along one side of an octagon (corner radius r), trimmed at both ends
function edgeArrowPath(r, a0, a1, trim = 0.2) {
  const [x0, y0] = polar(r, a0);
  const [x1, y1] = polar(r, a1);
  const lerp = (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  const [sx, sy] = lerp(trim);
  const [ex, ey] = lerp(1 - trim);
  return `M ${sx} ${sy} L ${ex} ${ey}`;
}

// Simple line icons (drawn around 0,0)
const ICONS = {
  break: [
    "M -20 -8 h 32 v 14 a 13 13 0 0 1 -13 13 h -6 a 13 13 0 0 1 -13 -13 z",
    "M 12 -3 h 5 a 7 7 0 0 1 0 14 h -6",
    "M -12 -14 q -4 -5 0 -10 q 4 -5 0 -10",
    "M -4 -14 q -4 -5 0 -10 q 4 -5 0 -10",
    "M 4 -14 q -4 -5 0 -10 q 4 -5 0 -10",
    "M -26 24 h 44",
  ],
};

// ============================================================
//  BUILD
// ============================================================

const svg = document.getElementById("wheel");

// defs
const defs = el("defs", {}, svg);
const hubGrad = el("radialGradient", { id: "hubGradient", cx: "50%", cy: "40%", r: "65%" }, defs);
el("stop", { offset: "0%", "stop-color": "#1a2160" }, hubGrad);
el("stop", { offset: "100%", "stop-color": "#060920" }, hubGrad);
const marker = el(
  "marker",
  { id: "arrow", viewBox: "0 0 10 10", refX: "6", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" },
  defs
);
el("path", { d: "M 0 0 L 10 5 L 0 10 z", class: "arrowhead" }, marker);

// decorative layers
el("path", { d: octagonPath(R_OUTER + 4), class: "ring-glow" }, svg);
el("circle", { r: R_OUTER + 22, class: "orbit" }, svg);
el("circle", { r: R_ARROWS + 10, class: "orbit orbit--rev" }, svg);

const arcsLayer = el("g", { class: "times" }, svg);
const slicesLayer = el("g", { class: "slices" }, svg);
const hubLayer = el("g", { class: "hub-layer" }, svg);

const arcs = [];
const timeLabels = [];

SLOTS.forEach((slot, i) => {
  const a0 = START_ANGLE + i * SLICE;
  const a1 = a0 + SLICE;
  const mid = (a0 + a1) / 2;
  const [cx, cy] = polar(R_MID, mid);
  const [dx, dy] = polar(HOVER_LIFT, mid);

  // --- slice ---
  const isLink = slot.type === "company";
  const group = isLink
    ? el("a", { href: slot.url || `https://${slot.slug}.${BASE_DOMAIN}`, "aria-label": `${slot.name} — ${slot.start} to ${slot.end}` }, slicesLayer)
    : el("g", { "aria-label": `${slot.name} — ${slot.start} to ${slot.end}` }, slicesLayer);
  group.classList.add("segment", isLink ? "segment--link" : "segment--static");
  group.style.setProperty("--dx", `${dx}px`);
  group.style.setProperty("--dy", `${dy}px`);

  const body = el("g", { class: "segment__body" }, group);
  el("path", { d: slicePath(a0, a1), class: "segment__shape" }, body);

  if (isLink) {
    el(
      "image",
      {
        href: slot.logo,
        x: cx - slot.w / 2,
        y: cy - slot.h / 2,
        width: slot.w,
        height: slot.h,
        preserveAspectRatio: "xMidYMid meet",
        class: "segment__logo",
      },
      body
    );
    // static, invisible hit area so the hover doesn't flicker when the slice pops out
    el("path", { d: slicePath(a0, a1), class: "segment__hit" }, group);
  } else {
    const iconG = el("g", { class: "segment__icon", transform: `translate(${cx} ${cy - 22})` }, body);
    ICONS[slot.type].forEach((d) => el("path", { d }, iconG));
    const label = el("text", { x: cx, y: cy + 34, class: "segment__label" }, body);
    label.textContent = slot.name;
  }

  // --- time label at the start boundary ---
  const labelR = R_OUTER + 30 + 22 * Math.abs(Math.cos(rad(a0)));
  const [tx, ty] = polar(labelR, a0);
  const tLabel = el("text", { x: tx, y: ty, class: "time-label" }, arcsLayer);
  tLabel.textContent = slot.start;
  timeLabels.push(tLabel);

  // --- straight arrow along this side, from this corner's time to the next ---
  const arc = el("path", { d: edgeArrowPath(R_ARROWS, a0, a1), class: "time-arc", "marker-end": "url(#arrow)" }, arcsLayer);
  arcs.push(arc);

  // --- hover wiring ---
  const activate = () => showSlot(i);
  const deactivate = () => showDefault();
  group.addEventListener("mouseenter", activate);
  group.addEventListener("mouseleave", deactivate);
  group.addEventListener("focus", activate);
  group.addEventListener("blur", deactivate);
});

// --- center hub ---
el("path", { d: octagonPath(R_INNER - 8), class: "hub" }, hubLayer);

const hubDefault = el("g", { class: "hub-text hub-default" }, hubLayer);
el("text", { y: -34, class: "hub-title" }, hubDefault).textContent = "DEMO";
el("text", { y: 38, class: "hub-title" }, hubDefault).textContent = "DAY";

const hubHover = el("g", { class: "hub-text hub-hover" }, hubLayer);
const hubTime = el("text", { y: -52, class: "hub-small" }, hubHover);
const hubName = el("text", { y: 0, class: "hub-name" }, hubHover);
const hubCta = el("text", { y: 50, class: "hub-cta" }, hubHover);

function showSlot(i) {
  const slot = SLOTS[i];
  hubTime.textContent = `${slot.start} – ${slot.end}`;
  hubName.textContent = slot.name;
  hubCta.textContent = slot.type === "company" ? "Open presentation →" : "Grab a coffee ☕";
  svg.classList.add("is-hovering");
  arcs.forEach((a, j) => a.classList.toggle("is-active", j === i));
  timeLabels.forEach((t, j) => t.classList.toggle("is-active", j === i || j === (i + 1) % SLOTS.length));
}

function showDefault() {
  svg.classList.remove("is-hovering");
  arcs.forEach((a) => a.classList.remove("is-active"));
  timeLabels.forEach((t) => t.classList.remove("is-active"));
}
