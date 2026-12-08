import type { OpenSpot, Product, RoomAnalysis } from "@/lib/types";

// Deterministic demo "vision" — hashes the image bytes so every photo gets a
// stable but distinct room profile. Zero API keys needed.

function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 7) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

interface Profile {
  roomType: string;
  style: RoomAnalysis["style"];
  palette: string[];
  lighting: string;
  floorTone: string;
  detected: string[];
  mood: string;
  summary: string;
  openSpots: Omit<OpenSpot, "forCategory">[];
  spotCategories: OpenSpot["forCategory"][];
}

const PROFILES: Profile[] = [
  {
    roomType: "living",
    style: "minimal",
    palette: ["#D9CFC0", "#B9B3AA", "#8A8177", "#EDE6DC", "#6E6A62"],
    lighting: "bright, diffused daylight from the left",
    floorTone: "light oak",
    detected: ["TV wall", "side table", "sheer curtains"],
    mood: "calm, editorial",
    summary: "A calm minimal living room with warm greys and an open centre floor that wants one grounded anchor piece.",
    openSpots: [
      { x: 0.38, y: 0.9, w: 0.42, hint: "open wall opposite the window" },
      { x: 0.68, y: 0.95, w: 0.2, hint: "gap beside the sofa line" },
    ],
    spotCategories: ["sofa", "floor-lamp"],
  },
  {
    roomType: "living",
    style: "scandinavian",
    palette: ["#EDE6DC", "#C4B6A2", "#A8B39A", "#D8C7A8", "#6E5133"],
    lighting: "soft natural light, airy",
    floorTone: "pale pine",
    detected: ["floor-to-ceiling curtains", "small plant", "wall art"],
    mood: "fresh, uncluttered",
    summary: "Bright Scandinavian space in whites and pale woods — the corner by the window is begging for texture.",
    openSpots: [
      { x: 0.7, y: 0.92, w: 0.24, hint: "corner by the window" },
      { x: 0.35, y: 0.96, w: 0.3, hint: "bare floor between furniture" },
    ],
    spotCategories: ["armchair", "rug"],
  },
  {
    roomType: "studio",
    style: "industrial",
    palette: ["#3A3F45", "#26241F", "#8A8177", "#5C3324", "#B98F5F"],
    lighting: "dim, warm evening light",
    floorTone: "polished concrete",
    detected: ["exposed brick", "metal frame window", "loose cables"],
    mood: "moody, urban",
    summary: "A moody industrial room in charcoal and brick tones — needs warm material and a task light to soften it.",
    openSpots: [
      { x: 0.32, y: 0.88, w: 0.4, hint: "long bare wall" },
      { x: 0.72, y: 0.94, w: 0.18, hint: "dark corner near the window" },
    ],
    spotCategories: ["sofa", "floor-lamp"],
  },
  {
    roomType: "living",
    style: "bohemian",
    palette: ["#A65B41", "#C89B6A", "#C99A3F", "#5E6B4F", "#D8C7A8"],
    lighting: "golden late-afternoon sun",
    floorTone: "warm terracotta tile",
    detected: ["hanging plants", "rattan basket", "textile wall hanging"],
    mood: "sunlit, layered",
    summary: "A sunlit boho lounge in terracotta and rattan — layered but with an empty seating pocket to fill.",
    openSpots: [
      { x: 0.55, y: 0.93, w: 0.3, hint: "seating pocket by the textiles" },
      { x: 0.78, y: 0.97, w: 0.16, hint: "corner under the hanging plant" },
    ],
    spotCategories: ["armchair", "plant-stand"],
  },
  {
    roomType: "bedroom",
    style: "japandi",
    palette: ["#CDC3B4", "#D3C3A3", "#8A6F52", "#EDE6DC", "#5E6B4F"],
    lighting: "soft ambient, low glare",
    floorTone: "light ash",
    detected: ["low platform", "paper lantern", "linen curtains"],
    mood: "serene, restful",
    summary: "A serene japandi bedroom in linen and ash — the bed wall is clean and can take a quiet statement frame.",
    openSpots: [
      { x: 0.5, y: 0.9, w: 0.46, hint: "clean bed wall" },
      { x: 0.8, y: 0.95, w: 0.14, hint: "narrow gap beside the bed" },
    ],
    spotCategories: ["bed", "side-table"],
  },
  {
    roomType: "living",
    style: "modern",
    palette: ["#3A3F45", "#1E2126", "#9A958B", "#E9E6E0", "#C9A86A"],
    lighting: "mixed — bright ceiling plus one lamp",
    floorTone: "grey walnut laminate",
    detected: ["wall-mounted TV", "console", "metal accents"],
    mood: "sleek, confident",
    summary: "A sleek modern den in charcoal and marble tones — the media wall has room for lower storage and softening.",
    openSpots: [
      { x: 0.5, y: 0.94, w: 0.36, hint: "media wall below the TV" },
      { x: 0.25, y: 0.9, w: 0.3, hint: "open floor ahead of the console" },
    ],
    spotCategories: ["tv-unit", "coffee-table"],
  },
  {
    roomType: "living",
    style: "mid-century",
    palette: ["#B4593B", "#5E6B4F", "#C4B6A2", "#6E4F38", "#C99A3F"],
    lighting: "warm interior light, evening",
    floorTone: "honey parquet",
    detected: ["starburst clock", "record player", "splayed-leg cabinet"],
    mood: "retro, social",
    summary: "A mid-century room in terracotta and olive — strong bones, but the conversation corner is unfinished.",
    openSpots: [
      { x: 0.62, y: 0.9, w: 0.3, hint: "conversation corner by the cabinet" },
      { x: 0.3, y: 0.96, w: 0.26, hint: "centre floor between pieces" },
    ],
    spotCategories: ["armchair", "rug"],
  },
  {
    roomType: "studio",
    style: "japandi",
    palette: ["#EDE6DC", "#C4B6A2", "#6E4F38", "#A8B39A", "#3A3F45"],
    lighting: "bright with warm bounce",
    floorTone: "light bamboo",
    detected: ["desk nook", "futon", "sliding door"],
    mood: "compact, intentional",
    summary: "A compact japandi studio — every corner works hard; a small-profile piece would earn its place here.",
    openSpots: [
      { x: 0.45, y: 0.9, w: 0.3, hint: "multi-use open corner" },
      { x: 0.75, y: 0.96, w: 0.14, hint: "slim gap by the sliding door" },
    ],
    spotCategories: ["sofa", "bookshelf"],
  },
];

export function mockAnalyze(imageDataUrl: string): RoomAnalysis {
  const seed = fnv1a(imageDataUrl.slice(0, 4000) + imageDataUrl.slice(-400));
  const profile = PROFILES[seed % PROFILES.length];

  // Rotate palette order slightly per-image so swatches feel photo-specific.
  const rot = (seed >> 8) % profile.palette.length;
  const palette = [
    ...profile.palette.slice(rot),
    ...profile.palette.slice(0, rot),
  ];

  const openSpots: OpenSpot[] = profile.openSpots.map((s, i) => ({
    ...s,
    forCategory: profile.spotCategories[i],
  }));

  return {
    roomType: profile.roomType,
    style: profile.style,
    palette: palette.slice(0, 5),
    lighting: profile.lighting,
    floorTone: profile.floorTone,
    detected: profile.detected,
    mood: profile.mood,
    summary: profile.summary,
    openSpots,
  };
}

// Where a chosen product lands on the photo in demo (composite) mode.
export function mockPlacement(
  product: Product,
  spot: OpenSpot,
  seed: number,
): { x: number; y: number; w: number; flip: boolean } {
  return {
    x: spot.x,
    y: spot.y,
    w: Math.min(spot.w, 0.55),
    flip: seed % 2 === 1 && product.category !== "sofa",
  };
}

export function seedFrom(imageDataUrl: string): number {
  return fnv1a(imageDataUrl.slice(-600));
}
