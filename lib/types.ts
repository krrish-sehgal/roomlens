export type Style =
  | "minimal"
  | "scandinavian"
  | "mid-century"
  | "industrial"
  | "bohemian"
  | "japandi"
  | "modern";

export type Category =
  | "sofa"
  | "armchair"
  | "coffee-table"
  | "side-table"
  | "floor-lamp"
  | "rug"
  | "bookshelf"
  | "bed"
  | "dining-chair"
  | "dining-table"
  | "tv-unit"
  | "plant-stand"
  | "ottoman";

export interface Product {
  id: string;
  name: string;
  category: Category;
  style: Style;
  colors: string[];
  material: string;
  price: number;
  dimensions: { w: number; d: number; h: number }; // cm
  fits: string[]; // room types: living, bedroom, dining, studio
  image: string; // /products/<id>.svg
  aspect: number; // image width / height, for canvas placement
}

export interface OpenSpot {
  x: number; // center X, 0-1 of image width
  y: number; // ground line Y, 0-1 of image height (1 = bottom)
  w: number; // target furniture width, 0-1 of image width
  forCategory: Category;
  hint: string;
}

export interface RoomAnalysis {
  roomType: string;
  style: Style;
  palette: string[]; // hex swatches, dominant first
  lighting: string;
  floorTone: string;
  detected: string[];
  mood: string;
  summary: string;
  openSpots: OpenSpot[];
}

export interface Recommendation {
  product: Product;
  score: number; // 0-100
  reason: string;
  placement: OpenSpot;
}

export interface FloorStats {
  horizonY: number;
  nearDisparity: number;
  nearMeters: number;
  floorCoverage: number | null;
  wallCoverage: number | null;
  segmented: boolean;
}

export interface Placement {
  x: number;
  y: number;
  flip: boolean;
}

export interface PlaceResponse {
  provider: Provider;
  placement: Placement;
  reasoning: string;
  spotHint: string;
  wallAdjacency: "against-wall" | "free-standing";
  fallback?: string;
}

export type Provider = "gemini" | "openai" | "demo";

export interface AnalyzeResponse {
  provider: Provider;
  fallback?: string; // set when a live provider errored and we fell back to demo
  analysis: RoomAnalysis;
}

export interface RenderResponse {
  provider: Provider;
  mode: "image" | "composite";
  image?: string; // data URL, when mode === "image" (live AI render)
  placement?: { x: number; y: number; w: number; flip: boolean };
  note?: string;
  fallback?: string;
}

export interface RenderRequest {
  image: string; // data URL of the room photo
  product: Product;
  spot: OpenSpot;
}

export const STYLE_LABEL: Record<Style, string> = {
  minimal: "Minimal",
  scandinavian: "Scandinavian",
  "mid-century": "Mid-century",
  industrial: "Industrial",
  bohemian: "Bohemian",
  japandi: "Japandi",
  modern: "Modern",
};
