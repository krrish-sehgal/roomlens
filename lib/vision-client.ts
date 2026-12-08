import {
  AutoModel,
  AutoProcessor,
  RawImage,
  env,
  pipeline,
} from "@huggingface/transformers";
import type { FloorStats } from "@/lib/types";

env.allowLocalModels = false;

export type { FloorStats };

export interface DepthResult {
  width: number;
  height: number;
  disparity: Float32Array;
}

export interface SceneScan {
  imageWidth: number;
  imageHeight: number;
  depth: DepthResult;
  floor: FloorStats;
}

const NEAR_METERS = 1.4;
const DEPTH_MODELS = ["onnx-community/depth-anything-v2-small"];
const SEG_MODELS = ["onnx-community/segformer-b3-finetuned-ade-512-512-ONNX"];
const ADE = { wall: 0, floor: 3, ceiling: 5 };

type DepthPipeline = (
  image: RawImage | string,
) => Promise<{ depth: RawImage; predicted_depth: unknown }>;

type SegModelFn = (
  input: Record<string, unknown>,
) => Promise<{
  logits: {
    argmax: (o: { dim: number }) => Promise<{ dims: number[]; data: ArrayLike<number> }>;
  };
}>;
type SegProcessorFn = (
  image: RawImage,
) => Promise<Record<string, unknown>>;

let depthPromise: Promise<DepthPipeline> | null = null;
let segPromise: Promise<{
  model: SegModelFn;
  processor: SegProcessorFn;
} | null> | null = null;

async function getDepthPipeline(): Promise<DepthPipeline> {
  if (!depthPromise) {
    const useGpu = typeof navigator !== "undefined" && "gpu" in navigator;
    depthPromise = pipeline("depth-estimation", DEPTH_MODELS[0], {
      device: useGpu ? "webgpu" : "wasm",
      dtype: useGpu ? "fp16" : "q8",
    }) as Promise<DepthPipeline>;
  }
  return depthPromise;
}

function getSeg(): typeof segPromise {
  if (!segPromise) {
    segPromise = (async () => {
      for (const id of SEG_MODELS) {
        try {
          const model = (await AutoModel.from_pretrained(id, {
            device: "wasm",
            dtype: "q8",
          })) as unknown as SegModelFn;
          const processor = (await AutoProcessor.from_pretrained(
            id,
          )) as unknown as SegProcessorFn;
          return { model, processor };
        } catch {
          continue;
        }
      }
      return null;
    })();
  }
  return segPromise;
}

async function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

// RawImage.fromURL goes through createImageBitmap, which can fail with
// "The source image could not be decoded." Decoding via <img> + canvas and
// reading pixels directly is the reliable path.
async function rawImageFromDataUrl(dataUrl: string): Promise<RawImage> {
  const img = await loadImageEl(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  return RawImage.fromCanvas(canvas);
}

export async function estimateDepth(dataUrl: string): Promise<DepthResult> {
  const estimator = await getDepthPipeline();
  const image = await rawImageFromDataUrl(dataUrl);
  const out = await estimator(image);
  const d = out.depth;
  const n = d.width * d.height;
  const disparity = new Float32Array(n);
  const ch = d.channels || 1;
  for (let i = 0; i < n; i++) disparity[i] = d.data[i * ch] / 255;
  return { width: d.width, height: d.height, disparity };
}

function rowMeanDisparity(depth: DepthResult): Float32Array {
  const { width: w, height: h, disparity } = depth;
  const means = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    let count = 0;
    for (let x = Math.floor(w * 0.15); x < w * 0.85; x += 4) {
      sum += disparity[y * w + x];
      count++;
    }
    means[y] = count > 0 ? sum / count : 0;
  }
  return means;
}

function findHorizon(depth: DepthResult): number {
  const { height: h } = depth;
  const means = rowMeanDisparity(depth);
  let bestY = Math.floor(h * 0.55);
  let bestDrop = 0;
  const from = Math.floor(h * 0.3);
  const to = Math.floor(h * 0.82);
  for (let y = from; y < to; y++) {
    const drop = means[y] - means[Math.max(0, y - 4)];
    if (drop > bestDrop) {
      bestDrop = drop;
      bestY = y;
    }
  }
  return bestY / h;
}

function medianDisparity(
  depth: DepthResult,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): number {
  const { width: w, disparity } = depth;
  const samples: number[] = [];
  const cx0 = Math.max(0, Math.floor(x0 * w));
  const cx1 = Math.min(w - 1, Math.floor(x1 * w));
  const cy0 = Math.max(0, Math.floor(y0 * depth.height));
  const cy1 = Math.min(depth.height - 1, Math.floor(y1 * depth.height));
  const step = Math.max(1, Math.floor(((cx1 - cx0) * (cy1 - cy0)) / 900));
  for (let y = cy0; y <= cy1; y += 2) {
    for (let x = cx0; x <= cx1; x += step) {
      samples.push(disparity[y * w + x]);
    }
  }
  if (samples.length === 0) return 0;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

async function segmentShares(
  dataUrl: string,
): Promise<{ floor: number; wall: number } | null> {
  const seg = await getSeg();
  if (!seg) return null;
  try {
    const image = await rawImageFromDataUrl(dataUrl);
    const inputs = await seg.processor(image);
    const output = await seg.model(inputs);
    const ids = await output.logits.argmax({ dim: 1 });
    const data = ids.data;
    let floor = 0;
    let wall = 0;
    const total = data.length;
    for (let i = 0; i < total; i++) {
      const v = Number(data[i]);
      if (v === ADE.floor) floor++;
      else if (v === ADE.wall) wall++;
    }
    if (total === 0) return null;
    return { floor: floor / total, wall: wall / total };
  } catch {
    return null;
  }
}

export function depthMetersAt(nearDisparity: number, disparity: number): number {
  const a = nearDisparity * NEAR_METERS;
  const d = Math.max(disparity, 1e-3);
  return Math.min(14, Math.max(0.3, a / d));
}

export function focalPx(imageWidth: number): number {
  return 0.79 * imageWidth;
}

export async function analyzeScene(dataUrl: string): Promise<SceneScan> {
  const [depth, seg] = await Promise.all([
    estimateDepth(dataUrl),
    segmentShares(dataUrl).catch(() => null),
  ]);
  const near = medianDisparity(depth, 0.2, 0.8, 0.92, 1.0);
  const horizonY = findHorizon(depth);
  return {
    imageWidth: depth.width,
    imageHeight: depth.height,
    depth,
    floor: {
      horizonY,
      nearDisparity: near,
      nearMeters: depthMetersAt(near, near),
      floorCoverage: seg?.floor ?? null,
      wallCoverage: seg?.wall ?? null,
      segmented: seg !== null,
    },
  };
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
  return medianDisparity(depth, x0, x1, yRow, yRow + 0.008);
}
