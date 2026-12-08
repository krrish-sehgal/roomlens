// Shared mapping helpers: raw feed fields → StanzaProduct.

const CATEGORY_RULES = [
  ["dining-table", /dining\s*table|dining\s*set|dining/i],
  ["dining-chair", /dining\s*chair|chair\s*set/i],
  ["coffee-table", /coffee\s*table|centre\s*table|center\s*table|tea\s*table|centerpiece\s*table/i],
  ["side-table", /side\s*table|end\s*table|night\s*stand|nightstand|bedside\s*table/i],
  ["tv-unit", /tv\s*unit|tv\s*stand|tv\s*console|tv\s*cabinet|entertainment\s*unit|media\s*console/i],
  ["bookshelf", /book\s*shelf|bookshelf|book\s*case|bookcase|shelving|shelf\s*unit|ladder\s*shelf/i],
  ["floor-lamp", /floor\s*lamp|arc\s*lamp|tripod\s*lamp/i],
  ["rug", /\brug|\brugs|carpet|dhurrie/i],
  ["sofa", /sofa|couch|sectional|settee|futon/i],
  ["bed", /\bbed\b|bed\s*frame|platform\s*bed|\bbunk\b/i],
  ["armchair", /arm\s*chair|armchair|accent\s*chair|lounge\s*chair|recliner|wing\s*chair|rocking\s*chair|easy\s*chair/i],
  ["ottoman", /ottoman|pouf|pouffe|foot\s*stool|footstool/i],
  ["plant-stand", /plant\s*stand|planter|flower\s*pot\s*stand/i],
];

const DEFAULT_DIMS = {
  sofa: { w: 200, d: 90, h: 80 }, armchair: { w: 85, d: 85, h: 75 },
  "coffee-table": { w: 110, d: 60, h: 45 }, "side-table": { w: 45, d: 45, h: 55 },
  "floor-lamp": { w: 40, d: 40, h: 150 }, rug: { w: 160, d: 230, h: 2 },
  bookshelf: { w: 90, d: 35, h: 180 }, bed: { w: 160, d: 200, h: 100 },
  "dining-chair": { w: 48, d: 52, h: 82 }, "dining-table": { w: 160, d: 85, h: 75 },
  "tv-unit": { w: 150, d: 40, h: 50 }, "plant-stand": { w: 40, d: 40, h: 70 },
  ottoman: { w: 65, d: 55, h: 40 },
};

const MATERIAL_RULES = [
  ["velvet", /velvet/i], ["bouclé", /boucl|boucle/i], ["leather", /leather|pu leather|faux leather/i],
  ["cane", /cane|rattan|wicker/i], ["marble", /marble/i], ["glass", /glass/i],
  ["brass", /brass/i], ["steel", /steel|stainless|metal|iron|wrought/i],
  ["sheesham", /sheesham|sheesham wood/i], ["walnut", /walnut/i], ["oak", /\boak\b/i],
  ["teak", /teak/i], ["ash", /\bash\b/i], ["pine", /pine/i],
  ["engineered wood", /engineered wood|plywood|mdf/i], ["solid wood", /solid wood|hardwood/i],
  ["wool", /wool/i], ["jute", /jute/i], ["microfiber", /micro\s?fiber/i],
  ["fabric", /fabric|linen|cotton blend|polyester/i],
];

const COLOR_HEX = {
  grey: "#808080", gray: "#808080", "light grey": "#C8C8C8", "dark grey": "#4A4A4A",
  charcoal: "#3A3F45", graphite: "#3F434A", smoke: "#8A8A85", silver: "#B8BCC0",
  black: "#26241F", white: "#F5F2EC", offwhite: "#EFEAE0", ivory: "#E8E0D2",
  cream: "#EDE6DC", beige: "#D8C7A8", oat: "#D9CFC0", sand: "#D8C7A8", taupe: "#B4A692",
  brown: "#6E4F38", walnut: "#6E4F38", oak: "#B98F5F", teak: "#8A6F52", honey: "#C4A97D",
  tan: "#C89B6A", cognac: "#9E5A2F", camel: "#B98F5F", natural: "#C4A97D",
  navy: "#2B3A55", blue: "#4A6FA5", teal: "#3E7C7B", indigo: "#3E5578",
  green: "#5E6B4F", olive: "#6B7048", sage: "#A8B39A", emerald: "#2E6E4E",
  mustard: "#C99A3F", yellow: "#D9B23F", ochre: "#C1873B",
  terracotta: "#B4593B", rust: "#A65B41", orange: "#C96F4A", copper: "#B06A45",
  pink: "#C98A8A", blush: "#D9A7A0", red: "#A03A2E", maroon: "#6E3B30", burgundy: "#5C2E35",
  purple: "#6E5A8A", mauve: "#9A7E8A",
};

export function mapCategory(...texts) {
  const hay = texts.filter(Boolean).join(" ");
  for (const [cat, re] of CATEGORY_RULES) if (re.test(hay)) return cat;
  return null;
}

export function mapMaterial(...texts) {
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  for (const [mat, re] of MATERIAL_RULES) if (re.test(hay)) return mat;
  return "";
}

export function colorsFromText(text) {
  const hay = (text || "").toLowerCase();
  const found = [];
  for (const [name, hex] of Object.entries(COLOR_HEX)) {
    if (hay.includes(name) && !found.includes(hex)) found.push(hex);
    if (found.length >= 2) break;
  }
  return found;
}

export function parseDimensions(...texts) {
  const hay = (texts.filter(Boolean).join(" "));
  const cmMatch = /(\d{2,4}(?:\.\d)?)\s*(?:cm)?\s*[x×*]\s*(\d{2,4}(?:\.\d)?)\s*(?:cm)?\s*[x×*]\s*(\d{2,4}(?:\.\d)?)\s*(cm)?/i.exec(hay);
  if (cmMatch) {
    let [w, d, h] = [parseFloat(cmMatch[1]), parseFloat(cmMatch[2]), parseFloat(cmMatch[3])];
    if (!cmMatch[4] && Math.max(w, d, h) < 130) {
      w *= 2.54; d *= 2.54; h *= 2.54;
    }
    return { w: Math.round(w), d: Math.round(d), h: Math.round(h) };
  }
  const pairMatch = /(\d{2,4}(?:\.\d)?)\s*(?:cm)?\s*[x×*]\s*(\d{2,4}(?:\.\d)?)\s*(cm)?/i.exec(hay);
  if (pairMatch) {
    let w = parseFloat(pairMatch[1]);
    let h = parseFloat(pairMatch[2]);
    if (!pairMatch[3] && Math.max(w, h) < 130) { w *= 2.54; h *= 2.54; }
    return { w: Math.round(w), d: Math.round(w * 0.6), h: Math.round(h) };
  }
  return null;
}

const FITS_BY_CATEGORY = {
  sofa: ["living", "studio"], armchair: ["living", "bedroom"],
  "coffee-table": ["living"], "side-table": ["living", "bedroom"],
  "floor-lamp": ["living", "bedroom", "studio"], rug: ["living", "bedroom", "dining"],
  bookshelf: ["living", "studio"], bed: ["bedroom"],
  "dining-chair": ["dining"], "dining-table": ["dining"],
  "tv-unit": ["living"], "plant-stand": ["living", "bedroom", "studio"],
  ottoman: ["living", "bedroom"],
};

export function saneDimensions(category, dims, texts = []) {
  const base = DEFAULT_DIMS[category];
  if (!dims || dims.w <= 0) return estimateDimensions(category, texts);
  if (base && dims.w < base.w * 0.55) {
    return estimateDimensions(category, texts);
  }
  return dims;
}

export function estimateDimensions(category, texts = []) {
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  const base = DEFAULT_DIMS[category];
  if (!base) return null;
  let w = base.w, d = base.d, h = base.h;
  const seater = /(\d{1,2})\s*seater|(\d{1,2})\s*seat/i.exec(hay);
  const seats = seater ? parseInt(seater[1] || seater[2]) : null;
  if (seats) {
    if (category === "sofa") w = 110 + seats * 32;
    if (category === "dining-table") w = 60 + seats * 24;
  }
  if (category === "bed") {
    if (/\bking\b/.test(hay)) w = 183;
    else if (/\bqueen\b/.test(hay)) w = 152;
    else if (/\bsingle\b/.test(hay)) w = 92;
    else if (/\bdouble\b/.test(hay)) w = 135;
    d = w + 40;
  }
  if (category === "rug") {
    const rx = /(\d{2,3})\s*[x×]\s*(\d{2,3})/.exec(hay);
    if (rx) { w = parseInt(rx[1]); d = parseInt(rx[2]); }
  }
  return { w: Math.round(w), d: Math.round(d), h: Math.round(h) };
}

export function makeStanzaProduct(base) {
  const cat = base.category;
  return {
    sku: base.sku,
    name: base.name,
    category: cat,
    price: base.price,
    currency: base.currency || "INR",
    url: base.url,
    image: base.image,
    aspect: base.aspect || 1.0,
    dimensions: base.dimensions || { w: 0, d: 0, h: 0 },
    dimsEstimated: base.dimsEstimated ?? false,
    material: base.material || "",
    colors: base.colors || [],
    styleTags: base.styleTags || [],
    colorFamily: base.colorFamily || "neutral",
    visualWeight: base.visualWeight || "medium",
    fits: base.fits || FITS_BY_CATEGORY[cat] || ["living"],
    stock: base.stock ?? true,
    collection: base.collection,
    pairsWith: base.pairsWith,
  };
}

export function priceFromText(text) {
  const m = /([\d,]+(?:\.\d+)?)\s*([A-Z]{3})?/.exec(text || "");
  if (!m) return null;
  const price = parseFloat(m[1].replace(/,/g, ""));
  return { price, currency: m[2] || null };
}

export async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "StanzaFeedAdapter/0.1 (+catalog ingest)" },
    ...opts,
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}
