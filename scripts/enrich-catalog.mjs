// AI enrichment: fills design-intelligence fields on a Stanza catalog.
// Usage: node scripts/enrich-catalog.mjs <catalog.json> [--limit N] [--force] [--out file] [--pairs]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
if (!input) {
  console.error("Usage: node scripts/enrich-catalog.mjs <catalog.json> [--limit N] [--force] [--out file] [--pairs]");
  process.exit(1);
}
const flag = (name) => {
  const i = args.indexOf(name);
  return i > -1 ? args[i + 1] : null;
};
const limit = parseInt(flag("--limit") ?? "Infinity");
const force = args.includes("--force");
const pairs = args.includes("--pairs");
const out = flag("--out") ?? input;

function loadEnv() {
  const envPath = join(ROOT, ".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
loadEnv();
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) {
  console.error("✗ GEMINI_API_KEY not set (add it to .env.local)");
  process.exit(1);
}

const ANALYZE_MODELS = [
  process.env.GEMINI_ANALYZE_MODEL ?? "gemini-4-hydrogen",
  process.env.GEMINI_FALLBACK_MODEL ?? "gemini-3.5-flash-lite",
];

const catalogPath = input.startsWith("/") ? input : join(ROOT, input);
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function imageToInline(image) {
  if (/^https?:\/\//.test(image)) {
    const res = await fetch(image, { headers: { "user-agent": "StanzaEnricher/0.1" } });
    if (!res.ok) throw new Error(`image fetch ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get("content-type") || "image/jpeg";
    return { mime_type: type, data: buf.toString("base64") };
  }
  const p = join(ROOT, "public", image.replace(/^\//, ""));
  const buf = readFileSync(p);
  return { mime_type: image.endsWith(".svg") ? "image/svg+xml" : "image/jpeg", data: buf.toString("base64") };
}

const ENRICH_PROMPT = (p) => `You are a merchandising data enricher for a furniture retail catalog. Look at this product image and its listing details, and reply with ONLY JSON:
{
  "styleTags": 1-2 tags from ["minimal","scandinavian","mid-century","industrial","bohemian","japandi","modern"],
  "colorsHex": 1-2 dominant hex colors of the PRODUCT itself (not the background),
  "colorFamily": one of ["anchor","accent","neutral","dark","light"] — anchor = statement color, accent = bold pop, neutral = earthy wood/neutral tone, dark, light,
  "visualWeight": one of ["light","medium","heavy"] — visual/physical bulk of the piece,
  "fits": rooms from ["living","bedroom","dining","studio","office"] where this piece makes sense
}
Product: ${p.name} | category: ${p.category} | material: ${p.material || "unknown"} | dimensions: ${p.dimensions.w}x${p.dimensions.d}x${p.dimensions.h} cm | listed colors: ${p.colors?.join(", ") || "none"}`;

async function geminiJson(parts, signalTimeout = 45000) {
  for (const model of ANALYZE_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": KEY },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(signalTimeout),
        },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`${res.status} ${body.slice(0, 120)}`);
      }
      const json = await res.json();
      const text = (json?.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("");
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start === -1) throw new Error("no JSON in response");
      return JSON.parse(text.slice(start, end + 1));
    } catch (err) {
      if (model === ANALYZE_MODELS[ANALYZE_MODELS.length - 1]) throw err;
      await sleep(1200);
    }
  }
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const FAMILIES = ["anchor", "accent", "neutral", "dark", "light"];
const WEIGHTS = ["light", "medium", "heavy"];
const STYLES = ["minimal", "scandinavian", "mid-century", "industrial", "bohemian", "japandi", "modern"];
const ROOMS = ["living", "bedroom", "dining", "studio", "office"];

function isEnriched(p) {
  return (p.styleTags?.length > 0) && (p.colors?.length > 0) && WEIGHTS.includes(p.visualWeight);
}

let done = 0;
let failed = 0;
for (const p of catalog) {
  if (done >= limit) break;
  if (!force && isEnriched(p)) continue;
  process.stdout.write(`enriching ${p.sku} (${p.name.slice(0, 34)})… `);
  try {
    const image = await imageToInline(p.image);
    const raw = await geminiJson([
      { text: ENRICH_PROMPT(p) },
      { inline_data: image },
    ]);
    if (Array.isArray(raw.styleTags)) {
      p.styleTags = raw.styleTags.filter((t) => STYLES.includes(t)).slice(0, 2);
    }
    if (Array.isArray(raw.colorsHex)) {
      p.colors = raw.colorsHex.filter((c) => HEX_RE.test(c)).slice(0, 2);
    }
    if (FAMILIES.includes(raw.colorFamily)) p.colorFamily = raw.colorFamily;
    if (WEIGHTS.includes(raw.visualWeight)) p.visualWeight = raw.visualWeight;
    if (Array.isArray(raw.fits)) {
      p.fits = raw.fits.filter((r) => ROOMS.includes(r)).slice(0, 3);
    }
    if (!p.colors.length) p.colors = ["#B9B3AA"];
    if (!p.styleTags.length) p.styleTags = ["modern"];
    done++;
    console.log("✓", p.styleTags.join("/"), p.colorFamily, p.visualWeight, p.colors.join(" "));
  } catch (err) {
    failed++;
    console.log("✗", String(err).slice(0, 90));
  }
  writeFileSync(out.startsWith("/") ? out : join(ROOT, out), JSON.stringify(catalog, null, 2));
  await sleep(1500);
}

if (pairs && done + catalog.filter(isEnriched).length > 2) {
  console.log("\nbuilding pairsWith graph…");
  const list = catalog
    .map((p) => `${p.sku} | ${p.category} | ${p.name.slice(0, 30)} | ${p.styleTags.join("/")}`)
    .join("\n");
  try {
    const raw = await geminiJson([
      { text: `Given this furniture catalog, suggest co-design pairs: SKUs that look good together in the same room (mixed categories, consistent style). Reply ONLY JSON {"pairs": [["sku-a","sku-b"], ...]} with 10-25 pairs.\n\n${list}` },
    ], 60000);
    const index = new Map(catalog.map((p) => [p.sku, p]));
    let pairCount = 0;
    for (const [a, b] of raw.pairs ?? []) {
      if (index.has(a) && index.has(b)) {
        const pa = index.get(a);
        const pb = index.get(b);
        pa.pairsWith = [...new Set([...(pa.pairsWith ?? []), b])].slice(0, 6);
        pb.pairsWith = [...new Set([...(pb.pairsWith ?? []), a])].slice(0, 6);
        pairCount++;
      }
    }
    console.log(`✓ ${pairCount} pairs written`);
    writeFileSync(out.startsWith("/") ? out : join(ROOT, out), JSON.stringify(catalog, null, 2));
  } catch (err) {
    console.log("✗ pairs failed:", String(err).slice(0, 90));
  }
}

console.log(`\ndone: ${done} enriched, ${failed} failed → ${out}`);
