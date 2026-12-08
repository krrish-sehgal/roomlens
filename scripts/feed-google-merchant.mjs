// Google Merchant feed (CSV or XML) → StanzaProduct JSON.
// Usage: node scripts/feed-google-merchant.mjs <feed.csv|feed.xml> [--out file] [--limit N] [--currency INR]
import { readFileSync, writeFileSync } from "node:fs";
import {
  mapCategory, mapMaterial, colorsFromText, parseDimensions, saneDimensions,
  makeStanzaProduct, priceFromText,
} from "./feed-common.mjs";

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
if (!input) {
  console.error("Usage: node scripts/feed-google-merchant.mjs <feed.csv|feed.xml> [--out file] [--limit N] [--currency INR]");
  process.exit(1);
}
const outIdx = args.indexOf("--out");
const out = outIdx > -1 ? args[outIdx + 1] : input.replace(/\.(csv|xml)$/i, ".stanza.json");
const limitIdx = args.indexOf("--limit");
const limit = limitIdx > -1 ? parseInt(args[limitIdx + 1]) : Infinity;
const curIdx = args.indexOf("--currency");
const defaultCurrency = curIdx > -1 ? args[curIdx + 1] : "INR";

const raw = readFileSync(input, "utf8");
const rows = [];
const skipped = { noCategory: 0, noDims: 0, noImage: 0 };

function pushRow(obj) {
  if (rows.length >= limit) return;
  const text = [obj.title, obj.description, obj.product_type, obj.google_product_category].join(" ");
  const category = mapCategory(text);
  if (!category) { skipped.noCategory++; return; }
  const parsed = parseDimensions(obj.size, obj.title, obj.description);
  const dimensions = saneDimensions(category, parsed, [obj.size, obj.title, obj.description]);
  if (!dimensions || dimensions.w <= 0) { skipped.noDims++; return; }
  const dimsEstimated = dimensions !== parsed;
  if (!obj.image_link) { skipped.noImage++; return; }
  const priced = priceFromText(obj.price) ?? { price: 0, currency: null };
  rows.push(makeStanzaProduct({
    sku: obj.id || obj.item_group_id || obj.link,
    name: obj.title,
    category,
    price: Math.round(priced.price),
    currency: priced.currency || defaultCurrency,
    url: obj.link || "",
    image: obj.image_link,
    dimensions,
    dimsEstimated,
    material: obj.material || mapMaterial(text),
    colors: colorsFromText([obj.color, obj.title, obj.description].join(" ")),
    stock: (obj.availability || "in stock").toLowerCase().includes("in"),
  }));
}

if (/\.xml$/i.test(input)) {
  const items = raw.split(/<item>/i).slice(1);
  for (const block of items) {
    const get = (tag) => {
      const m = new RegExp(`<(?:g:)?${tag}[^>]*>([\\s\\S]*?)</(?:g:)?${tag}>`, "i").exec(block);
      return m ? m[1].trim().replace(/<!\[CDATA\[|\]\]>/g, "") : "";
    };
    pushRow({
      id: get("id"), title: get("title"), description: get("description"),
      link: get("link"), image_link: get("image_link"), price: get("price"),
      availability: get("availability"), brand: get("brand"),
      product_type: get("product_type"), google_product_category: get("google_product_category"),
      color: get("color"), material: get("material"), size: get("size"),
      item_group_id: get("item_group_id"),
    });
    if (rows.length >= limit) break;
  }
} else {
  const parseCsvLine = (line) => {
    const cells = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQ) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') inQ = false;
        else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === ",") { cells.push(cur); cur = ""; }
      else cur += c;
    }
    cells.push(cur);
    return cells;
  };
  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  const headers = parseCsvLine(lines[0]).map((h) => h.replace(/^g:/i, "").trim().toLowerCase());
  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, i) => (obj[h] = (cells[i] ?? "").trim()));
    pushRow(obj);
    if (rows.length >= limit) break;
  }
}

writeFileSync(out, JSON.stringify(rows, null, 2));
console.log(`\n✓ ${rows.length} products → ${out}`);
console.log(`  skipped: ${skipped.noCategory} no-category, ${skipped.noDims} no-dimensions, ${skipped.noImage} no-image`);
const byCat = {};
for (const s of rows) byCat[s.category] = (byCat[s.category] || 0) + 1;
console.log("  categories:", Object.entries(byCat).map(([k, v]) => `${k}:${v}`).join(", "));
