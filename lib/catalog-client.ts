export type CatalogModel = {
  key: string;
  name: string;
  url: string;
  size: number;
  builtin?: boolean;
};

export type BuiltinModel = CatalogModel & {
  widthCm: number;
  heightCm: number;
};

export const BUILTIN_MODEL: BuiltinModel = {
  key: "builtin:lamp",
  name: "Ceramic Table Lamp",
  url: "/products/lamp.glb",
  size: 0,
  builtin: true,
  widthCm: 15,
  heightCm: 32,
};

function prettyName(fileName: string): string {
  const stripped = fileName
    .replace(/^[0-9a-z]+-[0-9a-z]+-/, "")
    .replace(/\.(glb|gltf)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return stripped ? stripped.replace(/\b\w/g, (c) => c.toUpperCase()) : "3D model";
}

export function productDims(model: CatalogModel): { widthCm: number; heightCm: number } {
  if (model.builtin) {
    return { widthCm: BUILTIN_MODEL.widthCm, heightCm: BUILTIN_MODEL.heightCm };
  }
  // Generic default for arbitrary catalogue models; the size nudge corrects it.
  return { widthCm: 55, heightCm: 80 };
}

export async function fetchCatalog(): Promise<{
  configured: boolean;
  models: CatalogModel[];
}> {
  try {
    const res = await fetch("/api/models", { cache: "no-store" });
    const json = (await res.json()) as {
      configured: boolean;
      models: { key: string; name: string; url: string; size: number }[];
    };
    const models = (json.models ?? []).map((m) => ({
      key: m.key,
      name: prettyName(m.name),
      url: m.url,
      size: m.size,
    }));
    return { configured: !!json.configured, models };
  } catch {
    return { configured: false, models: [] };
  }
}
