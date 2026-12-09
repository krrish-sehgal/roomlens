import type {
  Category,
  DesignSlot,
  RoomAnalysis,
  RoomDesign,
  SlotPick,
  StanzaProduct,
} from "@/lib/types";
import { PRODUCTS } from "@/lib/match";

const STYLE_RELATIONS: Record<string, string[]> = {
  minimal: ["scandinavian", "japandi", "modern"],
  scandinavian: ["minimal", "japandi", "bohemian"],
  japandi: ["minimal", "scandinavian"],
  modern: ["minimal", "industrial", "mid-century"],
  industrial: ["modern"],
  "mid-century": ["bohemian", "modern"],
  bohemian: ["scandinavian", "mid-century"],
};

const COLOR_ROLE_BONUS: Record<
  DesignSlot["colorRole"],
  Record<string, number>
> = {
  anchor: { anchor: 10, accent: 6, dark: 4, neutral: 2, light: 2 },
  accent: { accent: 10, anchor: 6, dark: 3, neutral: 2, light: 2 },
  neutral: { neutral: 10, light: 6, dark: 3, anchor: 1, accent: 1 },
};

function styleScore(product: StanzaProduct, analysis: RoomAnalysis): number {
  if (product.styleTags.includes(analysis.style)) return 20;
  if (product.styleTags.some((t) => STYLE_RELATIONS[analysis.style]?.includes(t)))
    return 12;
  return 4;
}

function budgetVerdict(product: StanzaProduct, slot: DesignSlot, budget: number): { pts: number; label: string } {
  const share = slot.budgetShare * budget;
  if (product.price <= share) return { pts: 8, label: `within its ₹${Math.round(share).toLocaleString("en-IN")} slot` };
  if (product.price <= share * 1.3) return { pts: 3, label: `slightly over its slot` };
  return { pts: -10, label: `above its slot budget` };
}

export function scoreForSlot(
  product: StanzaProduct,
  slot: DesignSlot,
  analysis: RoomAnalysis,
  budget: number,
  chosenSkus: string[],
): { score: number; reason: string } {
  let score = 0;
  const notes: string[] = [];

  const st = styleScore(product, analysis);
  score += st;
  if (st >= 20) notes.push(`keeps the ${analysis.style} language`);
  else if (st >= 12) notes.push(`harmonises with your ${analysis.style} base`);

  const role = COLOR_ROLE_BONUS[slot.colorRole][product.colorFamily] ?? 2;
  score += role;
  if (role >= 6)
    notes.push(
      slot.colorRole === "neutral"
        ? "stays quiet so the anchor pieces lead"
        : `brings the ${slot.colorRole} the slot wants`,
    );

  if (slot.maxWidthCm >= 160) {
    if (product.visualWeight === "heavy") { score += 6; notes.push("carries a large wall"); }
    else if (product.visualWeight === "medium") score += 3;
  } else if (slot.maxWidthCm >= 100) {
    if (product.visualWeight === "medium") { score += 6; notes.push("right-sized for the gap"); }
  } else {
    if (product.visualWeight === "light") { score += 5; notes.push("light footprint for a tight spot"); }
    else if (product.visualWeight === "medium") score += 2;
  }

  const bv = budgetVerdict(product, slot, budget);
  score += bv.pts;
  notes.push(bv.label);

  if ((product.pairsWith ?? []).some((s) => chosenSkus.includes(s))) {
    score += 8;
    notes.push("designed to pair with a piece already chosen");
  }
  if (product.pairsWith?.length) score += 2;

  const reason = notes.slice(0, 3).join(", ");
  return { score, reason: reason ? reason.replace(/^./, (c) => c.toUpperCase()) + "." : "" };
}

function candidatesForSlot(
  slot: DesignSlot,
  analysis: RoomAnalysis,
  budget: number,
  chosenSkus: string[],
): StanzaProduct[] {
  const pool = PRODUCTS.filter(
    (p) => p.category === slot.category && p.stock,
  );
  const fits = pool.filter(
    (p) =>
      p.dimensions.w <= slot.maxWidthCm * 1.1 &&
      p.fits.includes(analysis.roomType),
  );
  const usable = fits.length > 0 ? fits : pool;
  return usable;
}

export function pickForSlot(
  slot: DesignSlot,
  analysis: RoomAnalysis,
  budget: number,
  chosenSkus: string[],
  count = 3,
): SlotPick[] {
  const pool = candidatesForSlot(slot, analysis, budget, chosenSkus);
  return pool
    .map((product) => {
      const { score, reason } = scoreForSlot(product, slot, analysis, budget, chosenSkus);
      return { product, score, reason };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

export function assembleDesign(
  slots: DesignSlot[],
  analysis: RoomAnalysis,
  budget: number,
): RoomDesign {
  const resolved: DesignSlot[] = slots.map((s) => ({
    ...s,
    picks: pickForSlot(s, analysis, budget, [], 3),
  }));

  for (let i = 1; i < resolved.length; i++) {
    const chosenSkus = resolved
      .slice(0, i)
      .map((s) => s.picks[0]?.product.sku)
      .filter(Boolean) as string[];
    resolved[i].picks = pickForSlot(resolved[i], analysis, budget, chosenSkus, 3);
  }

  let total = resolved.reduce((sum, s) => sum + (s.picks[0]?.product.price ?? 0), 0);

  const byPriority = [...resolved].sort(
    (a, b) => a.budgetShare - b.budgetShare,
  );
  let guard = 0;
  while (total > budget && guard < resolved.length * 3) {
    const slot = byPriority[guard % resolved.length];
    const chosen = slot.picks[0];
    const cheaper = slot.picks.find((p) => p.product.price < (chosen?.product.price ?? 0));
    if (chosen && cheaper) {
      total += cheaper.product.price - chosen.product.price;
      slot.picks = [cheaper, ...slot.picks.filter((p) => p !== cheaper)];
    }
    guard++;
  }

  return {
    name: "",
    concept: "",
    budget,
    totalChosen: total,
    slots: resolved,
  };
}
