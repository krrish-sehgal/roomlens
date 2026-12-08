// Generates flat-design furniture SVGs into public/products/.
// Run: node scripts/gen-products.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "products");
mkdirSync(OUT, { recursive: true });

const W = 400;
const H = 300;
const GROUND = 268; // baseline where furniture sits

const wrap = (body, shadowY = GROUND) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="sh" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="rgba(0,0,0,0.28)"/>
      <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
    </radialGradient>
  </defs>
  <ellipse cx="${W / 2}" cy="${shadowY}" rx="${W * 0.36}" ry="12" fill="url(#sh)"/>
  ${body}
</svg>`;

const r = (x, y, w, h, rad, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}" fill="${fill}" ${extra}/>`;

// ---- shape templates -------------------------------------------------------

function sofa({ a, b, c, seats = 3 }) {
  const w = 340;
  const x = (W - w) / 2;
  const top = GROUND - 128;
  const sw = (w - 40) / seats;
  let cushions = "";
  for (let i = 0; i < seats; i++) {
    cushions += r(x + 20 + i * sw, top + 52, sw - 6, 44, 10, b);
  }
  return wrap(`
    ${r(x, top + 96, w, 34, 12, a)}
    ${r(x, top, w, 60, 16, a)}
    ${cushions}
    ${r(x + 4, top + 26, 22, 74, 10, b)}
    ${r(x + w - 26, top + 26, 22, 74, 10, b)}
    <rect x="${x + 30}" y="${GROUND - 4}" width="12" height="10" rx="3" fill="${c}"/>
    <rect x="${x + w - 42}" y="${GROUND - 4}" width="12" height="10" rx="3" fill="${c}"/>
  `);
}

function sofaL({ a, b, c }) {
  return wrap(`
    ${r(30, GROUND - 108, 210, 40, 12, a)}
    ${r(30, GROUND - 128, 210, 24, 12, a)}
    ${r(30, GROUND - 96, 52, 96, 12, b)}
    ${r(118, GROUND - 88, 64, 40, 8, b)}
    ${r(210, GROUND - 136, 148, 66, 16, a)}
    ${r(210, GROUND - 84, 148, 52, 12, b)}
    ${r(228, GROUND - 132, 112, 44, 10, b)}
    <rect x="52" y="${GROUND - 4}" width="12" height="10" rx="3" fill="${c}"/>
    <rect x="330" y="${GROUND - 4}" width="12" height="10" rx="3" fill="${c}"/>
  `);
}

function armchair({ a, b, c }) {
  const x = 120;
  return wrap(`
    ${r(x, GROUND - 96, 160, 34, 12, a)}
    ${r(x, GROUND - 134, 160, 48, 16, a)}
    ${r(x + 26, GROUND - 116, 108, 34, 10, b)}
    ${r(x, GROUND - 128, 24, 66, 10, b)}
    ${r(x + 136, GROUND - 128, 24, 66, 10, b)}
    <rect x="${x + 18}" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
    <rect x="${x + 132}" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
  `);
}

function tableRound({ a, c }) {
  return wrap(`
    <ellipse cx="${W / 2}" cy="${GROUND - 96}" rx="120" ry="22" fill="${a}"/>
    <ellipse cx="${W / 2}" cy="${GROUND - 100}" rx="120" ry="22" fill="${c}" opacity="0.35"/>
    <rect x="${W / 2 - 10}" y="${GROUND - 92}" width="20" height="88" rx="6" fill="${c}"/>
    <ellipse cx="${W / 2}" cy="${GROUND - 6}" rx="34" ry="7" fill="${c}" opacity="0.5"/>
  `);
}

function tableRect({ a, c }) {
  const x = 60;
  return wrap(`
    ${r(x, GROUND - 104, 280, 20, 8, a)}
    ${r(x + 22, GROUND - 84, 16, 80, 5, c)}
    ${r(x + 242, GROUND - 84, 16, 80, 5, c)}
    ${r(x + 132, GROUND - 84, 16, 80, 5, c)}
  `);
}

function sideTable({ a, c }) {
  return wrap(`
    <ellipse cx="${W / 2}" cy="${GROUND - 84}" rx="62" ry="13" fill="${a}"/>
    <rect x="${W / 2 - 7}" y="${GROUND - 80}" width="14" height="76" rx="5" fill="${c}"/>
    <ellipse cx="${W / 2}" cy="${GROUND - 6}" rx="26" ry="6" fill="${c}" opacity="0.5"/>
  `);
}

function lamp({ a, c }) {
  return wrap(`
    <path d="M ${W / 2 - 70} ${GROUND - 190} L ${W / 2 + 70} ${GROUND - 190} L ${W / 2 + 46} ${GROUND - 130} L ${W / 2 - 46} ${GROUND - 130} Z" fill="${a}"/>
    <rect x="${W / 2 - 4}" y="${GROUND - 132}" width="8" height="126" rx="4" fill="${c}"/>
    <path d="M ${W / 2 - 48} ${GROUND - 12} Q ${W / 2} ${GROUND - 30} ${W / 2 + 48} ${GROUND - 12} L ${W / 2 + 48} ${GROUND - 6} L ${W / 2 - 48} ${GROUND - 6} Z" fill="${c}"/>
    <ellipse cx="${W / 2}" cy="${GROUND - 128}" rx="42" ry="10" fill="#F5E6C8" opacity="0.5"/>
  `);
}

function rug({ a, b }) {
  return wrap(`
    ${r(30, GROUND - 56, 340, 62, 14, a)}
    ${r(48, GROUND - 44, 304, 38, 10, b)}
    ${r(64, GROUND - 34, 272, 18, 8, a)}
    ${r(30, GROUND - 60, 340, 6, 3, b, 'opacity="0.6"')}
  `, GROUND - 6);
}

function shelf({ a, c }) {
  const x = 90;
  let planks = "";
  for (let i = 0; i < 4; i++) {
    planks += r(x, GROUND - 210 + i * 52, 220, 10, 4, a);
    if (i > 0) {
      planks += r(x + 14, GROUND - 200 + i * 52 - 16, 30, 14, 3, c);
      planks += r(x + 150, GROUND - 200 + i * 52 - 20, 22, 18, 3, c, 'opacity="0.75"');
    }
  }
  return wrap(`
    ${planks}
    ${r(x, GROUND - 212, 10, 208, 4, c)}
    ${r(x + 210, GROUND - 212, 10, 208, 4, c)}
  `);
}

function bed({ a, b, c }) {
  return wrap(`
    ${r(50, GROUND - 84, 300, 40, 10, a)}
    ${r(50, GROUND - 128, 300, 52, 12, b)}
    ${r(66, GROUND - 158, 90, 36, 10, "#F4EFE6")}
    ${r(170, GROUND - 156, 78, 32, 10, "#EDE4D6")}
    ${r(34, GROUND - 172, 20, 90, 8, c)}
    <rect x="${GROUND !== undefined ? 34 : 34}" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
    <rect x="366" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
  `);
}

function diningChair({ a, b, c }) {
  const x = 140;
  return wrap(`
    ${r(x + 14, GROUND - 74, 92, 12, 5, a)}
    ${r(x + 14, GROUND - 150, 92, 76, 12, b)}
    ${r(x + 14, GROUND - 154, 92, 18, 8, b)}
    <rect x="${x + 18}" y="${GROUND - 66}" width="9" height="70" rx="4" fill="${c}"/>
    <rect x="${x + 92}" y="${GROUND - 66}" width="9" height="70" rx="4" fill="${c}"/>
  `);
}

function tvUnit({ a, c }) {
  return wrap(`
    ${r(56, GROUND - 88, 288, 62, 10, a)}
    ${r(74, GROUND - 74, 110, 34, 5, c, 'opacity="0.85"')}
    ${r(216, GROUND - 74, 110, 34, 5, c, 'opacity="0.85"')}
    ${r(76, GROUND - 64, 40, 8, 4, "#F4EFE6", 'opacity="0.5"')}
    ${r(218, GROUND - 64, 40, 8, 4, "#F4EFE6", 'opacity="0.5"')}
    ${r(96, GROUND - 178, 208, 84, 8, "#1D1B18")}
    ${r(102, GROUND - 172, 196, 72, 5, "#2B2825")}
    <rect x="70" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
    <rect x="322" y="${GROUND - 6}" width="10" height="12" rx="4" fill="${c}"/>
  `);
}

function plantStand({ a, c }) {
  return wrap(`
    <ellipse cx="${W / 2}" cy="${GROUND - 60}" rx="58" ry="12" fill="${a}"/>
    ${r(W / 2 - 46, GROUND - 56, 92, 10, 4, a)}
    ${r(W / 2 - 4, GROUND - 48, 8, 44, 3, c)}
    <path d="M ${W / 2} ${GROUND - 130} q -46 -6 -50 -56 q 52 4 50 56 Z" fill="#5E6B4F"/>
    <path d="M ${W / 2} ${GROUND - 130} q 46 -6 50 -56 q -52 4 -50 56 Z" fill="#6E7C58"/>
    <path d="M ${W / 2} ${GROUND - 138} q -34 -34 -14 -78 q 26 30 14 78 Z" fill="#7C8A64"/>
  `);
}

function ottoman({ a, b, c }) {
  const x = 120;
  return wrap(`
    ${r(x, GROUND - 72, 160, 56, 22, a)}
    ${r(x + 12, GROUND - 78, 136, 18, 9, b)}
    <rect x="${x + 24}" y="${GROUND - 22}" width="10" height="26" rx="4" fill="${c}"/>
    <rect x="${x + 126}" y="${GROUND - 22}" width="10" height="26" rx="4" fill="${c}"/>
  `);
}

// ---- colorways -------------------------------------------------------------

const PAL = {
  oat: { a: "#D9CFC0", b: "#C4B6A2", c: "#8A6F52" },
  charcoal: { a: "#3A3F45", b: "#2E3238", c: "#1E2126" },
  terracotta: { a: "#B4593B", b: "#9E4A2F", c: "#5C3324" },
  walnut: { a: "#6E4F38", b: "#5C4230", c: "#3D2C1F" },
  rattan: { a: "#C89B6A", b: "#B0814F", c: "#7A5A38" },
  oak: { a: "#B98F5F", b: "#A5794B", c: "#6E5133" },
  sand: { a: "#D8C7A8", b: "#C6B28D", c: "#8A744F" },
  clay: { a: "#A65B41", b: "#8F4A32", c: "#5C3324" },
  ivory: { a: "#E8E0D2", b: "#D6CBB8", c: "#8A6F52" },
  forest: { a: "#5E6B4F", b: "#4C5840", c: "#2E3626" },
  black: { a: "#26241F", b: "#1B1916", c: "#111009" },
  fog: { a: "#B9B3AA", b: "#A5A096", c: "#6E6A62" },
  ash: { a: "#D3C3A3", b: "#BFAE8C", c: "#7A6A48" },
  mustard: { a: "#C99A3F", b: "#B1872F", c: "#6E5320" },
  linen: { a: "#CDC3B4", b: "#B9AE9D", c: "#7A6A48" },
  marble: { a: "#E9E6E0", b: "#D8D4CC", c: "#9A958B" },
  sage: { a: "#A8B39A", b: "#93A086", c: "#5C6650" },
};

// ---- catalog ---------------------------------------------------------------

const catalog = [
  { id: "hubo-sofa-3", tpl: () => sofa({ ...PAL.oat, seats: 3 }), aspect: 4 / 3 },
  { id: "arlo-sofa-2", tpl: () => sofa({ ...PAL.fog, seats: 2 }), aspect: 4 / 3 },
  { id: "mira-sofa-2", tpl: () => sofa({ ...PAL.terracotta, seats: 2 }), aspect: 4 / 3 },
  { id: "vesta-sofa-l", tpl: () => sofaL(PAL.charcoal), aspect: 4 / 3 },
  { id: "odin-armchair", tpl: () => armchair(PAL.walnut), aspect: 4 / 3 },
  { id: "wren-armchair", tpl: () => armchair(PAL.rattan), aspect: 4 / 3 },
  { id: "rune-armchair", tpl: () => armchair(PAL.forest), aspect: 4 / 3 },
  { id: "kolo-coffee-round", tpl: () => tableRound(PAL.oak), aspect: 4 / 3 },
  { id: "palla-coffee-round", tpl: () => tableRound(PAL.marble), aspect: 4 / 3 },
  { id: "slab-coffee-rect", tpl: () => tableRect(PAL.black), aspect: 4 / 3 },
  { id: "milo-side-table", tpl: () => sideTable(PAL.walnut), aspect: 4 / 3 },
  { id: "halo-floor-lamp", tpl: () => lamp(PAL.ivory), aspect: 4 / 3 },
  { id: "sol-floor-lamp", tpl: () => lamp(PAL.black), aspect: 4 / 3 },
  { id: "drift-rug-sand", tpl: () => rug(PAL.sand), aspect: 4 / 3 },
  { id: "drift-rug-clay", tpl: () => rug(PAL.clay), aspect: 4 / 3 },
  { id: "fen-bookshelf", tpl: () => shelf(PAL.oak), aspect: 4 / 3 },
  { id: "kest-bookshelf", tpl: () => shelf(PAL.ash), aspect: 4 / 3 },
  { id: "nord-bed", tpl: () => bed(PAL.oak), aspect: 4 / 3 },
  { id: "lune-bed", tpl: () => bed(PAL.linen), aspect: 4 / 3 },
  { id: "luma-dining-chair", tpl: () => diningChair(PAL.ivory), aspect: 4 / 3 },
  { id: "aster-dining-table", tpl: () => tableRect(PAL.charcoal), aspect: 4 / 3 },
  { id: "vega-tv-unit", tpl: () => tvUnit(PAL.walnut), aspect: 4 / 3 },
  { id: "pino-plant-stand", tpl: () => plantStand(PAL.rattan), aspect: 4 / 3 },
  { id: "tulo-ottoman", tpl: () => ottoman(PAL.mustard), aspect: 4 / 3 },
];

for (const p of catalog) {
  writeFileSync(join(OUT, `${p.id}.svg`), p.tpl());
}
console.log(`Wrote ${catalog.length} product SVGs to ${OUT}`);
