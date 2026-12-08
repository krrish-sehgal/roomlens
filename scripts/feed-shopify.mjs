// Shopify catalog → StanzaProduct JSON.
// Usage: node scripts/feed-shopify.mjs <store-base-url> [--out <file>] [--limit N] [--currency INR]
import { writeFileSync } from "node:fs";
import {
  mapCategory, mapMaterial, colorsFromText, parseDimensions,
  saneDimensions, estimateDimensions, makeStanzaProduct, fetchJson,
} from "./feed-common.mjs";

const args = process.argv.slice(2);
const storeUrl = args.find((a) => !a.startsWith("--"))?.replace(/\/+$/, "");
if (!storeUrl) {
  console.error("Usage: node scripts/feed-shopify.mjs <store-base-url> [--out file] [--limit N] [--currency INR]");
  process.exit(1);
}
const outIdx = args.indexOf("--out");
const out = outIdx > -1 && args[outIdx + 1] && !args[outIdx + 1].startsWith("--")
  ? args[outIdx + 1]
  : `data/feeds/${new URL(storeUrl).hostname.replace(/\W+/g, "-")}.stanza.json`;
const limitIdx = args.indexOf("--limit");
const limit = limitIdx > -1 ? parseInt(args[limitIdx + 1]) : Infinity;
const curIdx = args.indexOf("--currency");
const currency = curIdx > -1 ? args[curIdx + 1] : "INR";

const products = [];
let page = 1;
while (products.length < limit) {
  let batch;
  try {
    batch = await fetchJson(`${storeUrl}/products.json?limit=250&page=${page}`);
  } catch (err) {
    if (page === 1) {
      console.error(`✗ Could not read ${storeUrl}/products.json — is it a public Shopify store? (${String(err).slice(0, 140)})`);
      process.exit(1);
    }
    break;
  }
  const items = batch.products ?? [];
  if (items.length === 0) break;
  products.push(...items);
  console.log(`page ${page}: +${items.length} (total ${products.length})`);
  if (items.length < 250) break;
  page++;
}

const stanza = [];
let skipped = { noCategory: 0, noDims: 0, noImage: 0 };

for (const p of products) {
  const category = mapCategory(p.product_type, p.title, (p.tags || []).join(" "));
  if (!category) { skipped.noCategory++; continue; }

  const variant = (p.variants || []).find((v) => v.available) ?? p.variants?.[0];
  const optionTexts = [
    ...(p.options || []).map((o) => `${o.name}: ${(o.values || []).join("/")}`),
    variant?.title ?? "",
    variant?.option1 ?? "", variant?.option2 ?? "", variant?.option3 ?? "",
    p.title, p.body_html?.replace(/<[^>]+>/g, " "), (p.tags || []).join(" "),
  ];

  const dimensions = parseDimensions(...optionTexts, variant?.weight ? `${variant.weight}` : "");
  const price = parseFloat(variant?.price ?? "0");
  const image = p.featured_image || p.images?.[0]?.src || variant?.image?.src;

  const dims = saneDimensions(category, dimensions, optionTexts);
  const dimsEstimated = dims !== dimensions;
  if (!dims) { skipped.noDims++; continue; }
  if (!image) { skipped.noImage++; continue; }

  const colorsFromOption = colorsFromText((p.options || []).filter((o) => /colou?r/i.test(o.name)).map((o) => o.values.join(" ")).join(" ") + " " + p.title);

  stanza.push(makeStanzaProduct({
    sku: `shopify-${p.id}${variant && p.variants.length > 1 ? `-${variant.id}` : ""}`,
    name: p.variants?.length > 1 && variant?.title && variant.title !== "Default Title"
      ? `${p.title} (${variant.title})`
      : p.title,
    category,
    price: Math.round(price),
    currency,
    url: `${storeUrl}/products/${p.handle}`,
    image,
    dimensions: dims,
    dimsEstimated,
    material: mapMaterial(p.title, p.body_html?.replace(/<[^>]+>/g, " "), (p.tags || []).join(" ")),
    colors: colorsFromOption,
    stock: variant?.available ?? true,
    collection: p.vendor || undefined,
  }));
  if (stanza.length >= limit) break;
}

writeFileSync(out, JSON.stringify(stanza, null, 2));
console.log(`\n✓ ${stanza.length} products → ${out}`);
console.log(`  skipped: ${skipped.noCategory} no-category, ${skipped.noDims} no-dims,
    dimsEstimated, ${skipped.noImage} no-image`);
const byCat = {};
for (const s of stanza) byCat[s.category] = (byCat[s.category] || 0) + 1;
console.log("  categories:", Object.entries(byCat).map(([k, v]) => `${k}:${v}`).join(", "));
