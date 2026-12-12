// ============================================================
//  CONFIG — edit here
// ============================================================

// Each company links to https://<slug>.<BASE_DOMAIN>, unless it has its own url.
const BASE_DOMAIN = "aiengineeringpractical.com";

// One panel per slot, clockwise from the upper-right panel (13:00). Times, names, links and lights can be changed
// freely. The logos on the panels are part of the 3D model, in this order: a new logo or a new order needs a
// new model, see render/README.md.
// done: true switches that panel's light on. When every light is on, the gate opens and you can walk through it.
const SLOTS = [
  { type: "company", name: "ACLO",      slug: "aclo",               start: "13:00", end: "13:20", done: false },
  { type: "company", name: "Memorylab", slug: "memorylab",          start: "13:20", end: "13:40", done: false },
  { type: "company", name: "OneThird",  slug: "onethird",           start: "13:40", end: "14:00", done: false },
  { type: "break",   name: "BREAK",                                 start: "14:00", end: "14:20", done: false },
  { type: "company", name: "Youwe",     slug: "competitoranalysis", start: "14:20", end: "14:40", done: false },
  { type: "company", name: "Hulo",      slug: "hulo",               start: "14:40", end: "15:00", done: false },
  { type: "company", name: "Gasunie",   slug: "gasunie",            start: "15:00", end: "15:20", done: false },
  { type: "company", name: "Valtes",    url: "https://valteswhatsthepoint.com", start: "15:20", end: "15:40", done: false },
];

// On the day, keys 1-8 switch the lights too (4 is the break), but only on the screen where you press them.
// Shift+0 goes back to the values above. To light a panel for every visitor, set done: true here and push.
//
// To try things out, add to the address:
//   ?test        buttons to switch each light on and off
//   ?lights=on   every light starts on, so the gate opens
