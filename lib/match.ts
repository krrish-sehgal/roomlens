import catalog from "@/data/products.json";
import type {
  OpenSpot,
  Product,
  Recommendation,
  RoomAnalysis,
  Style,
} from "@/lib/types";

export const PRODUCTS = catalog as Product[];

const STYLE_RELATIONS: Record<Style, Style[]> = {
  minimal: ["scandinavian", "japandi", "modern"],
  scandinavian: ["minimal", "japandi", "bohemian"],
  japandi: ["minimal", "scandinavian"],
  modern: ["minimal", "industrial", "mid-century"],
  industrial: ["modern"],
  "mid-century": ["bohemian", "modern"],
  bohemian: ["scandinavian", "mid-century"],
};

// https://www.w3.org/TR/WCAG20/#relativeluminancedefs — distance in a simple
// perceptual-ish space is enough for palette harmony heuristics.
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h,
    16,
  );
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr ** 2 + 4 * dg ** 2 + (2 + (255 - rm) / 256) * db ** 2);
}

function paletteHarmony(product: Product, palette: string[]): number {
  // Best-matching palette distance for primary + accent, mapped to 0-20.
  const dists = product.colors.map((c) =>
    Math.min(...palette.map((p) => colorDistance(c, p))),
  );
  const primary = dists[0] ?? 255;
  const score = Math.max(0, 1 - primary / 260) * 14;
  const accent = dists[1] ?? 255;
  return score + Math.max(0, 1 - accent / 300) * 6;
}

const PALETTE_WORDS: Record<string, string> = {
  warm: "warm neutrals",
  cool: "cool tones",
  dark: "deep moody tones",
  light: "airy light tones",
};

function paletteWord(palette: string[]): string {
  const rgbs = palette.map(hexToRgb);
  const avgL = rgbs.reduce((s, [r, g, b]) => s + (r + g + b) / 3, 0) / rgbs.length;
  const avgR = rgbs.reduce((s, [r]) => s + r, 0) / rgbs.length;
  const avgB = rgbs.reduce((s, [, , b]) => s + b, 0) / rgbs.length;
  return avgL > 150
    ? PALETTE_WORDS.light
    : avgL < 80
      ? PALETTE_WORDS.dark
      : avgR > avgB
        ? PALETTE_WORDS.warm
        : PALETTE_WORDS.cool;
}

function reasonFor(
  product: Product,
  analysis: RoomAnalysis,
  spot: OpenSpot | undefined,
  styleExact: boolean,
  harmony: number,
): string {
  const pw = paletteWord(analysis.palette);
  const material = product.material.split(",")[0].toLowerCase();
  const place = spot
    ? `Sits naturally in the ${spot.hint}`
    : `Well proportioned for a ${analysis.roomType}`;
  const blend = styleExact
    ? `keeps your ${analysis.style} language intact`
    : harmony > 12
      ? `blends into your ${pw}`
      : `adds a deliberate contrast to your ${pw}`;
  return `${place} and ${blend} — ${material}, ${product.dimensions.w}cm wide.`;
}

export function rankProducts(
  analysis: RoomAnalysis,
  limit = 4,
): Recommendation[] {
  const rgbs = analysis.palette.map(hexToRgb);
  const avgL =
    rgbs.reduce((s, [r, g, b]) => s + (r + g + b) / 3, 0) / (rgbs.length || 1);

  const scored = PRODUCTS.map((product) => {
    const spot = analysis.openSpots.find((s) => s.forCategory === product.category);
    let score = 0;

    if (spot) score += 42;
    else if (analysis.openSpots.length === 0) score += 8;

    const styleExact = product.styleTags.includes(analysis.style);
    const styleRelated =
      !styleExact &&
      product.styleTags.some((t) =>
        STYLE_RELATIONS[analysis.style]?.includes(t as Style),
      );
    if (styleExact) score += 24;
    else if (styleRelated) score += 14;
    else score += 4;

    const harmony = paletteHarmony(product, analysis.palette);
    score += harmony;

    if (product.fits.includes(analysis.roomType)) score += 10;

    const lowLight = /dim|low|evening|moody/i.test(analysis.lighting);
    if (lowLight && product.category === "floor-lamp") score += 6;
    if (!lowLight && product.category === "floor-lamp") score -= 3;

    if (product.colorFamily === "neutral") score += 5;
    else if (product.colorFamily === "dark" && avgL < 80) score += 4;
    else if (product.colorFamily === "light" && avgL > 150) score += 4;
    else if (product.colorFamily === "accent") score += 3;

    if (spot) {
      if (spot.w >= 0.32) {
        if (product.visualWeight === "heavy") score += 4;
        else if (product.visualWeight === "medium") score += 2;
      } else {
        if (product.visualWeight === "light") score += 3;
        else if (product.visualWeight === "medium") score += 1;
      }
    }

    score = Math.max(12, Math.min(98, Math.round(score)));
    return { product, score, harmony, styleExact, styleRelated, spot };
  });

  // Prefer distinct categories so a spread of ideas shows up.
  const seen = new Set<string>();
  const picks = scored
    .sort((a, b) => b.score - a.score)
    .filter((s) => {
      if (seen.has(s.product.category)) return false;
      seen.add(s.product.category);
      return true;
    })
    .slice(0, limit);

  return picks.map(({ product, score, harmony, styleExact, spot }) => ({
    product,
    score,
    placement: spot ?? analysis.openSpots[0] ?? { x: 0.5, y: 0.95, w: 0.3, forCategory: product.category, hint: "centre of the room" },
    reason: reasonFor(product, analysis, spot, styleExact, harmony),
  }));
}
