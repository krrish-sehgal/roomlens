import type { FloorStats } from "@/lib/types";

export type { FloorStats };

export interface DepthResult {
  width: number;
  height: number;
  disparity: Float32Array;
}

export interface SceneObject {
  id: number;
  label: string;
  bbox: { x: number; y: number; w: number; h: number };
  mask: Uint8Array;
  mw: number;
  mh: number;
}

export interface SceneScan {
  imageWidth: number;
  imageHeight: number;
  depth: DepthResult;
  floor: FloorStats;
  objects: SceneObject[];
}

export const VISION_API =
  process.env.NEXT_PUBLIC_VISION_API_URL ?? "http://localhost:5055";

const NEAR_METERS = 1.4;

export function focalPx(imageWidth: number): number {
  return 0.79 * imageWidth;
}

export function depthMetersAt(nearDisparity: number, disparity: number): number {
  const a = nearDisparity * NEAR_METERS;
  const d = Math.max(disparity, 1e-3);
  return Math.min(14, Math.max(0.3, a / d));
}

export function sampleDisparity(
  depth: DepthResult,
  x01: number,
  y01: number,
): number {
  const { width: w, height: h, disparity } = depth;
  const x = Math.min(w - 1, Math.max(0, Math.round(x01 * w)));
  const y = Math.min(h - 1, Math.max(0, Math.round(y01 * h)));
  return disparity[y * w + x];
}

export function rowOcclusionDisparity(
  depth: DepthResult,
  x01: number,
  w01: number,
  yRow: number,
): number {
  const x0 = x01 - w01 * 0.3;
  const x1 = x01 + w01 * 0.3;
  const w = depth.width;
  const h = depth.height;
  const cx0 = Math.max(0, Math.floor(x0 * w));
  const cx1 = Math.min(w - 1, Math.floor(x1 * w));
  const cy = Math.min(h - 1, Math.max(0, Math.floor(yRow * h)));
  const cy1 = Math.min(h - 1, cy + Math.max(1, Math.round(0.008 * h)));
  const samples: number[] = [];
  const step = Math.max(1, Math.floor((cx1 - cx0) / 40));
  for (let y = cy; y <= cy1; y++) {
    for (let x = cx0; x <= cx1; x += step) samples.push(depth.disparity[y * w + x]);
  }
  if (!samples.length) return 0;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

export function depthToCanvas(depth: DepthResult): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = depth.width;
  canvas.height = depth.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(depth.width, depth.height);
  for (let i = 0; i < depth.disparity.length; i++) {
    const v = Math.round(depth.disparity[i] * 255);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = Math.round(v * 0.65);
    img.data[i * 4 + 2] = Math.round(255 - v * 0.4);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export type ScanProgress = {
  stage: "depth" | "segmentation";
  status: "initiate" | "progress" | "done" | "error";
  file?: string;
  progress?: number;
  message?: string;
};

type ProgressCb = (p: ScanProgress) => void;
const progressCbs = new Set<ProgressCb>();

export function onScanProgress(cb: ProgressCb): () => void {
  progressCbs.add(cb);
  return () => progressCbs.delete(cb);
}

function emit(stage: ScanProgress["stage"], status: ScanProgress["status"], message?: string) {
  progressCbs.forEach((cb) => cb({ stage, status, message }));
}

type ObjectsCb = (scan: SceneScan) => void;
const objectUpdateCbs = new Set<ObjectsCb>();

export function onObjectsUpdate(cb: ObjectsCb): () => void {
  objectUpdateCbs.add(cb);
  return () => objectUpdateCbs.delete(cb);
}

let lastScan: SceneScan | null = null;

function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

async function decodeGrayscale(dataUrl: string): Promise<{ data: Uint8Array; width: number; height: number }> {
  const img = await loadImageEl(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const out = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < out.length; i++) out[i] = pixels[i * 4];
  return { data: out, width: canvas.width, height: canvas.height };
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${VISION_API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`vision ${path}: ${res.status}`);
  return (await res.json()) as T;
}

export async function analyzeScene(dataUrl: string): Promise<SceneScan> {
  emit("depth", "progress");
  const d = await post<{
    width: number;
    height: number;
    depthPng: string;
    floor: FloorStats;
  }>("/depth", { image: dataUrl });
  const { data, width, height } = await decodeGrayscale(d.depthPng);
  const disparity = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) disparity[i] = data[i] / 255;
  const scan: SceneScan = {
    imageWidth: d.width,
    imageHeight: d.height,
    depth: { width, height, disparity },
    floor: d.floor,
    objects: [],
  };
  lastScan = scan;
  emit("depth", "done");
  return scan;
}

export async function analyzeObjects(dataUrl: string): Promise<void> {
  emit("segmentation", "progress");
  const d = await post<{
    objects: { id: number; label: string; bbox: SceneObject["bbox"]; maskPng: string }[];
    floor: { floorCoverage: number | null; wallCoverage: number | null; segmented: boolean };
  }>("/objects-sam3", { image: dataUrl });
  const objects: SceneObject[] = [];
  for (const o of d.objects) {
    const { data, width, height } = await decodeGrayscale(o.maskPng);
    const mask = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) mask[i] = data[i] > 127 ? 1 : 0;
    objects.push({ id: o.id, label: o.label, bbox: o.bbox, mask, mw: width, mh: height });
  }
  if (lastScan) {
    const merged: SceneScan = {
      ...lastScan,
      floor: { ...lastScan.floor, ...d.floor },
      objects,
    };
    lastScan = merged;
    objectUpdateCbs.forEach((cb) => cb(merged));
  }
  emit("segmentation", "done");
}

export async function removeObjects(
  dataUrl: string,
  objects: SceneObject[],
): Promise<string> {
  const payload = objects.map((o) => {
    const canvas = document.createElement("canvas");
    canvas.width = o.mw;
    canvas.height = o.mh;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(o.mw, o.mh);
    for (let i = 0; i < o.mask.length; i++) {
      img.data[i * 4 + 3] = o.mask[i] ? 255 : 0;
      img.data[i * 4] = 255;
      img.data[i * 4 + 1] = 255;
      img.data[i * 4 + 2] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { maskPng: canvas.toDataURL("image/png") };
  });
  const d = await post<{ jpeg: string }>("/remove", {
    image: dataUrl,
    objects: payload,
  });
  return d.jpeg;
}

export async function removeByPrompt(dataUrl: string, prompt: string): Promise<string> {
  const d = await post<{ jpeg: string }>("/remove-prompt", {
    image: dataUrl,
    prompt,
  });
  return d.jpeg;
}
