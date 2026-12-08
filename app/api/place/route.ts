import { placeInRoom } from "@/lib/ai";
import type { FloorStats, Product } from "@/lib/types";

export async function POST(request: Request) {
  let body: { image?: string; product?: Product; floorStats?: FloorStats };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { image, product, floorStats } = body ?? {};
  if (
    typeof image !== "string" ||
    !image.startsWith("data:image/") ||
    !product?.sku ||
    typeof product.category !== "string" ||
    typeof product.dimensions?.w !== "number" ||
    !floorStats ||
    typeof floorStats.horizonY !== "number"
  ) {
    return Response.json(
      { error: "image, product and floorStats (from the depth scan) are required" },
      { status: 400 },
    );
  }

  const safeStats: FloorStats = {
    horizonY: Math.min(0.95, Math.max(0.05, Number(floorStats.horizonY) || 0.55)),
    nearDisparity: Math.min(1, Math.max(0.01, Number(floorStats.nearDisparity) || 0.4)),
    nearMeters: Math.min(10, Math.max(0.3, Number(floorStats.nearMeters) || 1.4)),
    floorCoverage: floorStats.floorCoverage ?? null,
    wallCoverage: floorStats.wallCoverage ?? null,
    segmented: floorStats.segmented === true,
  };

  return Response.json(
    await placeInRoom(image, product as Product, safeStats),
  );
}
