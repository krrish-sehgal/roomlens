import { renderInRoom } from "@/lib/ai";
import type { Category, OpenSpot, Product, RenderRequest } from "@/lib/types";

export async function POST(request: Request) {
  let body: RenderRequest;
  try {
    body = (await request.json()) as RenderRequest;
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { image, product, spot } = body ?? {};
  if (
    typeof image !== "string" ||
    !image.startsWith("data:image/") ||
    !product?.sku ||
    typeof product.category !== "string" ||
    typeof product.material !== "string" ||
    typeof product.dimensions?.w !== "number" ||
    !spot
  ) {
    return Response.json(
      { error: "image (data URL), full product and spot are required" },
      { status: 400 },
    );
  }

  const safeSpot: OpenSpot = {
    x: Number(spot.x) || 0.5,
    y: Number(spot.y) || 0.92,
    w: Number(spot.w) || 0.3,
    forCategory: (spot.forCategory as Category) ?? "sofa",
    hint: String(spot.hint ?? "open area"),
  };

  return Response.json(await renderInRoom(image, product as Product, safeSpot));
}
