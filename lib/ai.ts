import type {
  Category,
  FloorStats,
  OpenSpot,
  PlaceResponse,
  Product,
  Provider,
  RenderResponse,
  RoomAnalysis,
  Style,
} from "@/lib/types";
import { mockAnalyze, mockPlacement, seedFrom } from "@/lib/mock-ai";

export function activeProvider(): Provider {
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return "demo";
}

// Overridable so model renames don't need code changes.
const GEMINI_ANALYZE_MODEL = process.env.GEMINI_ANALYZE_MODEL ?? "gemini-3.8-flash";
const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL ?? "gemini-3.5-flash-lite";
const GEMINI_RENDER_MODEL =
  process.env.GEMINI_RENDER_MODEL ?? "gemini-3.1-flash-image";

function parseDataUrl(dataUrl: string): { mime: string; data: string } {
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(dataUrl);
  if (!m) throw new Error("image must be a base64 data URL");
  return { mime: m[1], data: m[2] };
}

const ANALYZE_PROMPT = `You are an interior design vision engine for a furniture retailer.
Analyze this room photo and reply with ONLY a JSON object matching this schema:
{
  "roomType": "living" | "bedroom" | "dining" | "studio" | "office",
  "style": one of ["minimal","scandinavian","mid-century","industrial","bohemian","japandi","modern"],
  "palette": 4-6 hex colors dominant in the room, most dominant first,
  "lighting": short phrase describing light (e.g. "bright diffused daylight", "dim warm evening"),
  "floorTone": short phrase (e.g. "light oak", "polished concrete"),
  "detected": 3-6 short labels of existing furniture/features,
  "mood": 2-4 words,
  "summary": one sentence a shopper would enjoy reading,
  "openSpots": 1-3 objects, places where a furniture piece could reasonably go:
    { "x": center X of the spot, 0-1 of image width, "y": ground line Y where the piece's feet would rest, 0-1 (1 = bottom edge),
      "w": suggested furniture width as 0-1 of image width, "forCategory": one of ["sofa","armchair","coffee-table","side-table","floor-lamp","rug","bookshelf","bed","dining-chair","dining-table","tv-unit","plant-stand","ottoman"], "hint": short description of the spot }
Be conservative with spots: only where a real designer would place furniture. No markdown, JSON only.`;

const CATEGORIES: Category[] = [
  "sofa", "armchair", "coffee-table", "side-table", "floor-lamp", "rug",
  "bookshelf", "bed", "dining-chair", "dining-table", "tv-unit", "plant-stand", "ottoman",
];
const STYLES: Style[] = [
  "minimal", "scandinavian", "mid-century", "industrial", "bohemian", "japandi", "modern",
];

const clamp01 = (n: unknown, dflt: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : dflt;

function normalizeAnalysis(raw: Record<string, unknown>): RoomAnalysis {
  const spots = Array.isArray(raw.openSpots) ? raw.openSpots : [];
  const openSpots: OpenSpot[] = spots
    .slice(0, 3)
    .map((s, i) => {
      const o = (s ?? {}) as Record<string, unknown>;
      const cat = CATEGORIES.includes(o.forCategory as Category)
        ? (o.forCategory as Category)
        : CATEGORIES[i % CATEGORIES.length];
      return {
        x: clamp01(o.x, 0.5),
        y: clamp01(o.y, 0.92),
        w: Math.min(0.55, Math.max(0.08, clamp01(o.w, 0.3))),
        forCategory: cat,
        hint: typeof o.hint === "string" ? o.hint.slice(0, 60) : "open area",
      };
    });
  return {
    roomType: typeof raw.roomType === "string" ? raw.roomType : "living",
    style: STYLES.includes(raw.style as Style) ? (raw.style as Style) : "modern",
    palette:
      Array.isArray(raw.palette) &&
      raw.palette.every((c) => typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c))
        ? raw.palette.slice(0, 6)
        : ["#B9B3AA", "#EDE6DC", "#6E6A62"],
    lighting: typeof raw.lighting === "string" ? raw.lighting : "ambient",
    floorTone: typeof raw.floorTone === "string" ? raw.floorTone : "neutral floor",
    detected: Array.isArray(raw.detected)
      ? raw.detected.filter((d): d is string => typeof d === "string").slice(0, 6)
      : [],
    mood: typeof raw.mood === "string" ? raw.mood : "undefined",
    summary: typeof raw.summary === "string" ? raw.summary : "",
    openSpots,
  };
}

async function extractJson(res: Response): Promise<Record<string, unknown>> {
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${res.status} ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as Record<string, unknown>;
  const text =
    (Array.isArray(json.choices) &&
      (json.choices[0] as { message?: { content?: string } })?.message?.content) ||
    (Array.isArray(json.candidates) &&
      ((json.candidates[0] as { content?: { parts?: { text?: string }[] } })
        ?.content?.parts ?? []
      ).map((p) => p.text ?? "").join("")) ||
    "";
  const cleaned = String(text).replace(/^```(?:json)?\s*|\s*```$/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("no JSON in model response");
  return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
}

export async function geminiJsonCall(parts: unknown[], timeoutMs = 45000): Promise<Record<string, unknown>> {
  const models = [GEMINI_ANALYZE_MODEL, GEMINI_FALLBACK_MODEL];
  let lastErr = "";
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY!,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      return await extractJson(res);
    } catch (err) {
      lastErr = String(err).slice(0, 140);
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error(lastErr || "gemini call failed");
}

export async function analyzeRoomImage(
  imageDataUrl: string,
): Promise<RoomAnalysis> {
  const provider = activeProvider();
  if (provider === "demo") return mockAnalyze(imageDataUrl);
  const { mime, data } = parseDataUrl(imageDataUrl);

  if (provider === "gemini") {
    const geminiBody = () =>
      JSON.stringify({
        contents: [
          {
            parts: [
              { text: ANALYZE_PROMPT },
              { inlineData: { mimeType: mime, data } },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
      });

    // Primary model, then one retry on the lite model (also free tier) —
    // high-demand 503s on the primary must not kill a scan.
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_ANALYZE_MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY!,
          },
          body: geminiBody(),
          signal: AbortSignal.timeout(30000),
        },
      );
      return normalizeAnalysis(await extractJson(res));
    } catch (err) {
      if (!/503|429|timeout/i.test(String(err))) throw err;
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_FALLBACK_MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY!,
          },
          body: geminiBody(),
          signal: AbortSignal.timeout(30000),
        },
      );
      return normalizeAnalysis(await extractJson(res));
    }
  }

  // openai
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens: 1000,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: ANALYZE_PROMPT },
            { type: "image_url", image_url: { url: imageDataUrl, detail: "low" } },
          ],
        },
      ],
    }),
  });
  return normalizeAnalysis(await extractJson(res));
}

function renderPrompt(product: Product, spot: OpenSpot): string {  return `Edit this room photo: place this exact ${product.category.replace("-", " ")} (${product.material}, ${product.name}) into the scene around the ${spot.hint}, sitting on the floor naturally with correct perspective and scale (it is ${product.dimensions.w}cm wide). Match the room's lighting and shadows. Photorealistic, keep every other element of the photo unchanged.`;
}

export async function renderInRoom(
  imageDataUrl: string,
  product: Product,
  spot: OpenSpot,
): Promise<RenderResponse> {
  const provider = activeProvider();
  if (provider === "demo") {
    return {
      provider,
      mode: "composite",
      placement: mockPlacement(product, spot, seedFrom(imageDataUrl)),
    };
  }

  try {
    if (provider === "gemini") {
      const { mime, data } = parseDataUrl(imageDataUrl);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_RENDER_MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY!,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: renderPrompt(product, spot) },
                  { inlineData: { mimeType: mime, data } },
                ],
              },
            ],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
          }),
        },
      );
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] } }[];
      };
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      const img = parts.find((p) => p.inlineData?.data ?? p.inline_data?.data);
      const inline = img?.inlineData ?? img?.inline_data;
      const b64 = inline?.data;
      const mimeType = (inline as { mimeType?: string; mime_type?: string })?.mimeType ??
        (inline as { mimeType?: string; mime_type?: string })?.mime_type ?? "image/png";
      if (!b64) throw new Error("no image in gemini response");
      return { provider, mode: "image", image: `data:${mimeType};base64,${b64}` };
    }

    // openai gpt-image-1 edit
    const { data } = parseDataUrl(imageDataUrl);
    const bytes = Buffer.from(data, "base64");
    const form = new FormData();
    form.append("model", "gpt-image-1");
    form.append("prompt", renderPrompt(product, spot));
    form.append("size", "1536x1024");
    form.append(
      "image",
      new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }),
      "room.jpg",
    );
    const res = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`openai ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as { data?: { b64_json?: string }[] };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new Error("no image in openai response");
    return { provider, mode: "image", image: `data:image/png;base64,${b64}` };
  } catch (err) {
    return {
      provider,
      mode: "composite",
      placement: mockPlacement(product, spot, seedFrom(imageDataUrl)),
      fallback: `live render failed (${String(err).slice(0, 120)}) — showing demo composite`,
      note: "Set a valid API key to get photorealistic in-room renders.",
    };
  }
}

const PLACE_PROMPT = (stats: FloorStats, product: Product) => `You are a spatial layout planner for furniture placement, in the style of LayoutGPT: reason over structured geometry, output structured JSON.

You receive a room photo, scene geometry MEASURED by a monocular depth model, and one product. Decide where this product should stand in the photo.

Measured scene geometry (computed from a real depth scan — trust these numbers, do not re-derive them):
- horizonY: floor/wall boundary as a fraction of image height. The floor lies BELOW this line.
- nearMeters: approximate distance (m) from the camera to the bottom edge of the frame.
- floorCoverage / wallCoverage: fraction of the image that is floor / wall${stats.segmented ? " (from a segmentation model)" : " (unavailable)"}.
${JSON.stringify({
  horizonY: Number(stats.horizonY.toFixed(3)),
  nearMeters: Number(stats.nearMeters.toFixed(2)),
  floorCoverage: stats.floorCoverage,
  wallCoverage: stats.wallCoverage,
})}

Product to place: ${product.name} (${product.category.replace("-", " ")}), real footprint ${product.dimensions.w} x ${product.dimensions.d} cm, height ${product.dimensions.h} cm, style ${product.styleTags[0]}.

Placement rules:
1. (x, y) is the base point where the product's feet touch the floor. y must be strictly BELOW the horizon (y > horizonY + 0.05) and at most 0.96.
2. Apparent size is computed automatically from the depth scan at the base point — never use position to fake size. Choose position purely by interior-design logic: sightlines, breathing room, walkway clearance.
3. Do not overlap existing furniture. Prefer the largest clear floor patch that suits the product's purpose.
4. flip: set true only if the product reads better mirrored toward the room's focal point.
5. wallAdjacency: "against-wall" if a designer would push this piece against a wall in this room, else "free-standing".

Reply with ONLY this JSON:
{"x": 0-1, "y": 0-1, "flip": true|false, "wallAdjacency": "against-wall"|"free-standing", "reasoning": "one confident sentence a shopper would enjoy", "spotHint": "3-6 words describing where it lands"}`;

function normalizePlacement(raw: Record<string, unknown>): Omit<
  PlaceResponse,
  "provider"
> {
  const clamp = (n: unknown, dflt: number) =>
    typeof n === "number" && Number.isFinite(n) ? n : dflt;
  return {
    placement: {
      x: Math.min(0.95, Math.max(0.05, clamp(raw.x, 0.5))),
      y: Math.min(0.96, Math.max(0.15, clamp(raw.y, 0.88))),
      flip: raw.flip === true,
    },
    reasoning:
      typeof raw.reasoning === "string" ? raw.reasoning.slice(0, 200) : "",
    spotHint: typeof raw.spotHint === "string" ? raw.spotHint.slice(0, 60) : "",
    wallAdjacency: raw.wallAdjacency === "free-standing" ? "free-standing" : "against-wall",
  };
}

async function geminiPlace(
  imageDataUrl: string,
  product: Product,
  stats: FloorStats,
  model: string,
): Promise<Omit<PlaceResponse, "provider">> {
  const { mime, data } = parseDataUrl(imageDataUrl);
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY!,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: PLACE_PROMPT(stats, product) },
              { inlineData: { mimeType: mime, data } },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
      }),
      signal: AbortSignal.timeout(30000),
    },
  );
  return normalizePlacement(await extractJson(res));
}

export async function placeInRoom(
  imageDataUrl: string,
  product: Product,
  stats: FloorStats,
): Promise<PlaceResponse> {
  const provider = activeProvider();
  if (provider === "demo") {
    return {
      provider,
      placement: mockPlacement(product, { x: 0.5, y: 0.9, w: 0.35, forCategory: product.category, hint: "open floor" }, seedFrom(imageDataUrl)),
      reasoning: "Demo mode — using a centred floor placement.",
      spotHint: "centre floor",
      wallAdjacency: "free-standing",
    };
  }
  const models =
    provider === "gemini"
      ? [GEMINI_ANALYZE_MODEL, GEMINI_FALLBACK_MODEL]
      : [];
  let lastErr = "";
  for (const model of models) {
    try {
      return { provider, ...(await geminiPlace(imageDataUrl, product, stats, model)) };
    } catch (err) {
      lastErr = String(err).slice(0, 140);
    }
  }
  if (provider === "openai") {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          max_tokens: 400,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: PLACE_PROMPT(stats, product) },
                { type: "image_url", image_url: { url: imageDataUrl, detail: "low" } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });
      return {
        provider,
        ...(await normalizePlacement(await extractJson(res))),
      };
    } catch (err) {
      lastErr = String(err).slice(0, 140);
    }
  }
  return {
    provider,
    placement: { x: 0.5, y: Math.min(0.94, stats.horizonY + 0.24), flip: false },
    reasoning: "Planner unavailable — placed on the open floor below the horizon.",
    spotHint: "open floor",
    wallAdjacency: "free-standing",
    fallback: `live placement failed (${lastErr}) — geometric default used`,
  };
}
