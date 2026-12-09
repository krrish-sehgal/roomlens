import { geminiJsonCall, activeProvider } from "@/lib/ai";
import { assembleDesign } from "@/lib/design";
import type {
  Category,
  FloorStats,
  RoomAnalysis,
  RoomDesign,
} from "@/lib/types";

const CATEGORIES: Category[] = [
  "sofa", "armchair", "coffee-table", "side-table", "floor-lamp", "rug",
  "bookshelf", "bed", "dining-chair", "dining-table", "tv-unit", "plant-stand", "ottoman",
];

const DESIGN_PROMPT = (analysis: RoomAnalysis, stats: FloorStats, budget: number) => `You are an interior designer writing a shopping list for a room, reasoning over structured geometry and budget (LayoutGPT-style).

Room brief (measured and analyzed — trust these numbers):
${JSON.stringify({
  roomType: analysis.roomType,
  style: analysis.style,
  palette: analysis.palette.slice(0, 4),
  lighting: analysis.lighting,
  mood: analysis.mood,
  alreadyInRoom: analysis.detected,
  horizonY: Number(stats.horizonY.toFixed(2)),
  nearMeters: Number(stats.nearMeters.toFixed(1)),
  floorCoverage: stats.floorCoverage,
  budgetINR: budget,
})}

Rules:
1. 3-5 slots, most important first. NEVER include a category that is already in alreadyInRoom — complement what exists instead.
2. First slot is the anchor: the biggest-impact piece for this room type that is NOT already present.
3. Use standard designer templates per room type (e.g. living: sofa/armchair/coffee-table/rug/floor-lamp; bedroom: bed/side-table/rug/bookshelf; dining: dining-table/dining-chair/rug).
4. maxWidthCm: a conservative maximum width in cm that actually fits the visible open space, given horizonY and nearMeters. Be honest, not generous.
5. budgetShare: fraction of the total budget for this slot; all shares must sum to ~1.0. The anchor gets the largest share.
6. colorRole: "anchor" for the hero piece, "neutral" for supporting pieces, "accent" for at most one bold piece.
7. why: one short shopper-friendly sentence for the slot.

Reply with ONLY JSON:
{"name": "3-5 word design name", "concept": "one sentence for a shopper", "slots": [{"id": "slug", "title": "short label", "category": "one of the allowed categories", "why": "...", "maxWidthCm": 200, "budgetShare": 0.45, "colorRole": "anchor|neutral|accent"}]}
Allowed categories: ${CATEGORIES.join(", ")}`;

function normalizeSlots(raw: Record<string, unknown>, budget: number) {
  const seen = new Set<string>();
  const rawSlots = Array.isArray(raw.slots) ? (raw.slots as Record<string, unknown>[]) : [];
  const slots = [];
  let shareSum = 0;
  for (const s of rawSlots) {
    const category = s.category as Category;
    if (!CATEGORIES.includes(category) || seen.has(category)) continue;
    seen.add(category);
    const share = Math.min(0.8, Math.max(0.05, Number(s.budgetShare) || 0.2));
    shareSum += share;
    slots.push({
      id: String(s.id ?? category),
      title: String(s.title ?? category).slice(0, 40),
      category,
      why: String(s.why ?? "").slice(0, 140),
      maxWidthCm: Math.min(420, Math.max(40, Number(s.maxWidthCm) || 180)),
      budgetShare: share,
      colorRole: s.colorRole === "anchor" || s.colorRole === "accent" ? s.colorRole : "neutral",
    });
  }
  if (slots.length === 0) return null;
  const scale = shareSum > 0 ? 1 / shareSum : 1;
  for (const s of slots) s.budgetShare = Math.round(s.budgetShare * scale * 100) / 100;
  return {
    name: String(raw.name ?? "Your room design").slice(0, 60),
    concept: String(raw.concept ?? "").slice(0, 200),
    slots,
  };
}

function fallbackSlots(analysis: RoomAnalysis, budget: number) {
  const has = (kw: string) =>
    analysis.detected.some((d) => d.toLowerCase().includes(kw));
  const templates: Record<string, Array<Partial<{ category: Category; title: string; share: number; role: "anchor" | "accent" | "neutral"; w: number }>>> = {
    living: [
      { category: "sofa", title: "Anchor seating", share: 0.45, role: "anchor", w: 220 },
      { category: "rug", title: "Grounding rug", share: 0.2, role: "neutral", w: 240 },
      { category: "coffee-table", title: "Coffee table", share: 0.15, role: "neutral", w: 120 },
      { category: "floor-lamp", title: "Evening light", share: 0.1, role: "neutral", w: 45 },
      { category: "armchair", title: "Accent seat", share: 0.1, role: "accent", w: 90 },
    ],
    bedroom: [
      { category: "bed", title: "The bed", share: 0.55, role: "anchor", w: 180 },
      { category: "side-table", title: "Night stand", share: 0.15, role: "neutral", w: 50 },
      { category: "rug", title: "Soft landing", share: 0.2, role: "neutral", w: 200 },
      { category: "bookshelf", title: "Storage", share: 0.1, role: "neutral", w: 90 },
    ],
    dining: [
      { category: "dining-table", title: "The table", share: 0.5, role: "anchor", w: 180 },
      { category: "dining-chair", title: "Seating", share: 0.3, role: "neutral", w: 50 },
      { category: "rug", title: "Under the set", share: 0.2, role: "neutral", w: 240 },
    ],
    studio: [
      { category: "sofa", title: "Multi-use sofa", share: 0.45, role: "anchor", w: 180 },
      { category: "bookshelf", title: "Storage wall", share: 0.25, role: "neutral", w: 90 },
      { category: "floor-lamp", title: "Task light", share: 0.15, role: "neutral", w: 45 },
      { category: "rug", title: "Zone divider", share: 0.15, role: "accent", w: 170 },
    ],
  };
  const list = templates[analysis.roomType] ?? templates.living;
  const slots = [];
  for (const t of list) {
    if (t.category && has(t.category.replace("-", " ").split(" ")[0])) continue;
    if (!t.category) continue;
    slots.push({
      id: t.category,
      title: t.title ?? t.category,
      category: t.category,
      why: `Standard ${analysis.roomType} template slot — planner unavailable, designer defaults used.`,
      maxWidthCm: t.w ?? 180,
      budgetShare: t.share ?? 0.2,
      colorRole: t.role ?? "neutral",
    });
  }
  return slots.length ? { name: "Designer defaults", concept: "", slots } : null;
}

export async function POST(request: Request) {
  let body: {
    image?: string;
    analysis?: RoomAnalysis;
    floorStats?: FloorStats;
    budget?: number;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { image, analysis: rawAnalysis, floorStats, budget: rawBudget } = body ?? {};
  if (!rawAnalysis || !floorStats) {
    return Response.json({ error: "analysis and floorStats are required" }, { status: 400 });
  }
  const budget = Math.min(2_000_000, Math.max(5_000, Math.round(Number(rawBudget) || 75000)));
  const analysis = rawAnalysis;

  let plan: { name: string; concept: string; slots: Array<Record<string, unknown>> } | null = null;
  let fallback: string | undefined;

  if (activeProvider() !== "demo") {
    try {
      const raw = await geminiJsonCall(
        image
          ? [{ text: DESIGN_PROMPT(analysis, floorStats, budget) }, await toInline(image)]
          : [{ text: DESIGN_PROMPT(analysis, floorStats, budget) }],
        60000,
      );
      plan = normalizeSlots(raw, budget);
    } catch (err) {
      console.error("[design] planner error:", String(err));
      fallback = `planner unavailable (${String(err).slice(0, 100)}) — designer defaults used`;
    }
  } else {
    fallback = "demo mode — designer defaults used";
  }

  if (!plan) plan = fallbackSlots(analysis, budget);
  if (!plan) {
    return Response.json({ error: "no slots could be derived" }, { status: 422 });
  }

  const design: RoomDesign = {
    ...assembleDesign(plan.slots as never, analysis, budget),
    name: plan.name,
    concept: plan.concept,
  };
  return Response.json({ design, fallback });
}

async function toInline(dataUrl: string) {
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(dataUrl);
  if (!m) throw new Error("bad image");
  return { inlineData: { mimeType: m[1], data: m[2] } };
}
