import { activeProvider, analyzeRoomImage } from "@/lib/ai";
import { mockAnalyze } from "@/lib/mock-ai";
import type { AnalyzeResponse } from "@/lib/types";

export async function POST(request: Request) {
  let image: unknown;
  try {
    ({ image } = (await request.json()) as { image?: string });
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (typeof image !== "string" || !image.startsWith("data:image/")) {
    return Response.json(
      { error: "image must be a base64 data URL" },
      { status: 400 },
    );
  }

  const provider = activeProvider();
  try {
    const analysis = await analyzeRoomImage(image);
    return Response.json({ provider, analysis } satisfies AnalyzeResponse);
  } catch (err) {
    // Live provider failed — degrade to the demo profile so the demo never dies.
    return Response.json({
      provider,
      fallback: `live analysis failed (${String(err).slice(0, 160)}) — demo profile used`,
      analysis: mockAnalyze(image),
    } satisfies AnalyzeResponse);
  }
}
