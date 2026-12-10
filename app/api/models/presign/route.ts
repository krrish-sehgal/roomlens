import { isAdmin } from "@/lib/admin";
import { makeKey, presignPut, presignGet, s3Configured } from "@/lib/s3";

export async function POST(request: Request) {
  if (!isAdmin(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!s3Configured()) {
    return Response.json(
      { error: "S3 is not configured — set AWS_REGION, S3_BUCKET and keys." },
      { status: 503 },
    );
  }
  let fileName: unknown;
  let contentType: unknown;
  try {
    ({ fileName, contentType } = (await request.json()) as {
      fileName?: string;
      contentType?: string;
    });
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (typeof fileName !== "string" || !/\.(glb|gltf)$/i.test(fileName)) {
    return Response.json(
      { error: "fileName must end in .glb or .gltf" },
      { status: 400 },
    );
  }
  const type =
    typeof contentType === "string" && contentType
      ? contentType
      : /\.gltf$/i.test(fileName)
        ? "model/gltf+json"
        : "model/gltf-binary";

  try {
    const key = makeKey(fileName);
    const uploadUrl = await presignPut(key, type);
    const url = await presignGet(key);
    return Response.json({
      key,
      uploadUrl,
      url,
      contentType: type,
      headers: { "content-type": type },
    });
  } catch (err) {
    return Response.json(
      { error: `Couldn't create upload URL — ${String(err).slice(0, 200)}` },
      { status: 502 },
    );
  }
}
