import { connection } from "next/server";
import { adminConfigured, isAdmin } from "@/lib/admin";
import {
  deleteModel,
  listModels,
  s3Configured,
  type ModelEntry,
} from "@/lib/s3";

export async function GET() {
  await connection();
  const configured = s3Configured();
  if (!configured) {
    return Response.json({ configured, admin: adminConfigured(), models: [] });
  }
  try {
    const models: ModelEntry[] = await listModels();
    return Response.json({ configured, admin: adminConfigured(), models });
  } catch (err) {
    return Response.json({
      configured,
      admin: adminConfigured(),
      models: [],
      error: `Couldn't list models — ${String(err).slice(0, 200)}`,
    });
  }
}

export async function DELETE(request: Request) {
  if (!isAdmin(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!s3Configured()) {
    return Response.json({ error: "S3 is not configured" }, { status: 503 });
  }
  let key: unknown;
  try {
    ({ key } = (await request.json()) as { key?: string });
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (typeof key !== "string" || !/\.(glb|gltf)$/i.test(key)) {
    return Response.json({ error: "key must be a .glb/.gltf object" }, { status: 400 });
  }
  try {
    await deleteModel(key);
    return Response.json({ ok: true, key });
  } catch (err) {
    return Response.json(
      { error: `Delete failed — ${String(err).slice(0, 200)}` },
      { status: 502 },
    );
  }
}
