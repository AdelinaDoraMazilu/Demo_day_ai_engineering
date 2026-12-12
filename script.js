// ============================================================
//  CONFIG — edit here
// ============================================================

// Each company links to https://<slug>.<BASE_DOMAIN>, unless it has its own url.
const BASE_DOMAIN = "aiengineeringpractical.com";

// One panel per slot, clockwise from the upper-right panel (13:00).
// done: true switches that panel's light on. When every light is on, the gate opens.
const SLOTS = [
  { type: "company", name: "ACLO",      slug: "aclo",      logo: "logos/aclo_logo.png",      start: "13:00", end: "13:20", done: false },
  { type: "company", name: "Memorylab", slug: "memorylab", logo: "logos/memorylab_logo.svg", start: "13:20", end: "13:40", done: false },
  { type: "company", name: "OneThird",  slug: "onethird",  logo: "logos/onethird_logo.webp", start: "13:40", end: "14:00", done: false },
  { type: "break",   name: "BREAK",                                                         start: "14:00", end: "14:20", done: false },
  { type: "company", name: "Youwe",     slug: "youwe",     logo: "logos/youwe_logo.png",     start: "14:20", end: "14:40", done: false },
  { type: "company", name: "Hulo",      slug: "hulo",      logo: "logos/hulo_logo.png",      start: "14:40", end: "15:00", done: false },
  { type: "company", name: "Gasunie",   slug: "gasunie",   logo: "logos/gasunie_logo.webp",  start: "15:00", end: "15:20", done: false },
  { type: "company", name: "Valtes",    slug: "valtes",    url: "https://valteswhatsthepoint.com", logo: "logos/valtes_logo.png", start: "15:20", end: "15:40", done: false },
];

// To try it out without editing this file, add to the address:
//   ?test        buttons to switch each light on and off
//   ?lights=on   every light starts on, so the gate opens

// ============================================================
//  START
// ============================================================

(function boot() {
  const params = readParams();
  setupLayers();
  buildDefs();
  buildHull();
  buildInterior();
  buildDoor();
  buildMount();
  buildGate();
  buildGlow();
  buildForeground();
  initParticles();
  initParallax();
  linkHover();
  initTestPanel(params);
  powerOn();
})();
