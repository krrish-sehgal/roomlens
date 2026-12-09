/// <reference lib="webworker" />
import {
  AutoModel,
  AutoProcessor,
  RawImage,
  env,
  pipeline,
} from "@huggingface/transformers";

env.allowLocalModels = false;

const NEAR_METERS = 1.4;
const DEPTH_MODEL = "onnx-community/depth-anything-v2-small";
const SEG_MODEL = "onnx-community/segformer-b3-finetuned-ade-512-512-ONNX";
const ADE = { wall: 0, floor: 3 };

const useGpu = typeof navigator !== "undefined" && "gpu" in navigator;

const FURNITURE_RE =
  /sofa|couch|chair|table|bed\b|lamp|television|tv|monitor|wardrobe|closet|cabinet|shelf|bookcase|stool|ottoman|dresser|chest|drawer|plant|flower|rug|carpet|desk|bench/i;

type DepthPipeline = (
  image: RawImage,
) => Promise<{ depth: RawImage; predicted_depth: unknown }>;

type SegModel = {
  (input: Record<string, unknown>): Promise<{
    logits: {
      dims: number[];
      data: Float32Array;
      argmax: (o: { dim: number }) => Promise<{ dims: number[]; data: ArrayLike<number> }>;
    };
  }>;
  config?: { id2label?: Record<string, string> };
};

let depthPromise: Promise<DepthPipeline> | null = null;
let segPromise: Promise<{ model: SegModel; processor: (image: RawImage) => Promise<Record<string, unknown>>; labels: Record<string, string> } | null> | null = null;

function report(payload: Record<string, unknown>, transfer?: Transferable[]) {
  (self as unknown as Worker).postMessage(payload, transfer ?? []);
}

function progressCb(stage: string) {
  return (p: { status: string; file?: string; progress?: number }) => {
    if (p.status === "progress" || p.status === "done" || p.status === "initiate") {
      report({ kind: "progress", stage, status: p.status, file: p.file, progress: p.progress });
    }
  };
}

function getDepth(): Promise<DepthPipeline> {
  if (!depthPromise) {
    depthPromise = pipeline("depth-estimation", DEPTH_MODEL, {
      device: useGpu ? "webgpu" : "wasm",
      dtype: useGpu ? "fp16" : "q8",
      progress_callback: progressCb("depth"),
    }) as Promise<DepthPipeline>;
  }
  return depthPromise;
}

function getSeg() {
  if (!segPromise) {
    segPromise = (async () => {
      try {
        const model = (await AutoModel.from_pretrained(SEG_MODEL, {
          device: useGpu ? "webgpu" : "wasm",
          dtype: useGpu ? "fp16" : "q8",
          progress_callback: progressCb("segmentation"),
        })) as unknown as SegModel;
        const processor = (await AutoProcessor.from_pretrained(SEG_MODEL)) as unknown as (
          image: RawImage,
        ) => Promise<Record<string, unknown>>;
        const labels = (model.config?.id2label ?? {}) as Record<string, string>;
        return { model, processor, labels };
      } catch (err) {
        report({ kind: "progress", stage: "segmentation", status: "error", message: String(err).slice(0, 120) });
        return null;
      }
    })();
  }
  return segPromise;
}

async function rawImage(dataUrl: string, maxSide: number): Promise<RawImage> {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return RawImage.fromCanvas(canvas);
}

async function imageToCanvas(dataUrl: string): Promise<OffscreenCanvas> {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

function medianAt(
  disparity: Float32Array,
  w: number,
  h: number,
  cx0: number,
  cx1: number,
  cy0: number,
  cy1: number,
): number {
  const samples: number[] = [];
  const step = Math.max(1, Math.floor(((cx1 - cx0) * (cy1 - cy0)) / 900));
  for (let y = cy0; y <= cy1; y += 2) {
    for (let x = cx0; x <= cx1; x += step) samples.push(disparity[y * w + x]);
  }
  if (!samples.length) return 0;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

function findHorizon(disparity: Float32Array, w: number, h: number): number {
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
  let bestY = Math.floor(h * 0.55);
  let bestDrop = 0;
  for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.82); y++) {
    const drop = means[y] - means[Math.max(0, y - 4)];
    if (drop > bestDrop) {
      bestDrop = drop;
      bestY = y;
    }
  }
  return bestY / h;
}

interface SceneObject {
  id: number;
  label: string;
  bbox: { x: number; y: number; w: number; h: number };
  mask: Uint8Array;
  mw: number;
  mh: number;
}

function extractObjects(
  ids: ArrayLike<number>,
  w: number,
  h: number,
  labels: Record<string, string>,
  horizonY: number,
): SceneObject[] {
  const labelOf = new Int32Array(w * h).fill(-1);
  const furniture = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const name = labels[String(ids[i])] ?? "";
    if (FURNITURE_RE.test(name) && !/floor|wall|ceiling|sky|curtain|window|door|painting|wardrobe|closet/i.test(name)) {
      furniture[i] = 1;
      labelOf[i] = ids[i] as number;
    }
  }

  const visited = new Uint8Array(w * h);
  const objects: SceneObject[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h && objects.length < 15; start++) {
    if (!furniture[start] || visited[start]) continue;
    stack.length = 0;
    stack.push(start);
    visited[start] = 1;
    const member: number[] = [];
    let minL = w, maxL = 0, minT = h, maxB = 0;
    const labelCounts = new Map<number, number>();
    while (stack.length) {
      const p = stack.pop()!;
      member.push(p);
      const px = p % w;
      const py = (p / w) | 0;
      if (px < minL) minL = px;
      if (px > maxL) maxL = px;
      if (py < minT) minT = py;
      if (py > maxB) maxB = py;
      const lid = labelOf[p];
      if (lid >= 0) labelCounts.set(lid, (labelCounts.get(lid) ?? 0) + 1);
      const neighbors = [
        px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1,
        py > 0 ? p - w : -1, py < h - 1 ? p + w : -1,
      ];
      for (const q of neighbors) {
        if (q >= 0 && furniture[q] && !visited[q] && labelOf[q] === labelOf[start]) {
          visited[q] = 1;
          stack.push(q);
        }
      }
    }
    if (member.length < 160) continue;
    if (maxB - minT < 12 || maxL - minL < 12) continue;
    const bw = maxL - minL + 1;
    const bh = maxB - minT + 1;
    const fill = member.length / (bw * bh);
    if (fill < 0.18) continue;
    if ((maxB + 1) / h < horizonY - 0.03) continue;
    let bestLabel = -1;
    let bestCount = 0;
    labelCounts.forEach((count, lid) => {
      if (count > bestCount) { bestCount = count; bestLabel = lid; }
    });
    const mask = new Uint8Array(w * h);
    for (const p of member) mask[p] = 1;
    objects.push({
      id: objects.length,
      label: (labels[String(bestLabel)] ?? "object").split(/[;,]/)[0],
      bbox: { x: minL / w, y: minT / h, w: bw / w, h: bh / h },
      mask,
      mw: w,
      mh: h,
    });
  }
  objects.sort((a, b) => b.bbox.w * b.bbox.h - a.bbox.w * a.bbox.h);
  return objects.slice(0, 12).map((o, i) => ({ ...o, id: i }));
}

function maskBBox(mask: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1, y1 };
}

function dilate(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  const bb = maskBBox(mask, w, h);
  const x0 = Math.max(0, bb.x0 - radius);
  const x1 = Math.min(w - 1, bb.x1 + radius);
  const y0 = Math.max(0, bb.y0 - radius);
  const y1 = Math.min(h - 1, bb.y1 + radius);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (out[y * w + x]) continue;
      let hit = false;
      for (let dy = -radius; dy <= radius && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const reach = Math.floor(Math.sqrt(radius * radius - dy * dy));
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w && mask[ny * w + nx]) {
            hit = true;
            break;
          }
        }
      }
      if (hit) out[y * w + x] = 1;
    }
  }
  return out;
}

function patchFill(
  ctx: OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  mask: Uint8Array,
) {
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const bb = maskBBox(mask, w, h);
  const bx0 = Math.max(0, bb.x0 - 2);
  const bx1 = Math.min(w - 1, bb.x1 + 2);
  const by0 = Math.max(0, bb.y0 - 2);
  const by1 = Math.min(h - 1, bb.y1 + 2);
  const filled = new Uint8Array(w * h);
  const queue: number[] = [];
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const p = y * w + x;
      if (mask[p]) continue;
      filled[p] = 1;
      let touches = false;
      if (x > 0 && mask[p - 1]) touches = true;
      else if (x < w - 1 && mask[p + 1]) touches = true;
      else if (y > 0 && mask[p - w]) touches = true;
      else if (y < h - 1 && mask[p + w]) touches = true;
      if (touches) queue.push(p);
    }
  }
  let head = 0;
  while (head < queue.length) {
    const p = queue[head++];
    const px = p % w;
    const py = (p / w) | 0;
    let r = 0, g = 0, b = 0, count = 0;
    const neighbors = [
      px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1,
      py > 0 ? p - w : -1, py < h - 1 ? p + w : -1,
      px > 0 && py > 0 ? p - w - 1 : -1, px < w - 1 && py > 0 ? p - w + 1 : -1,
      px > 0 && py < h - 1 ? p + w - 1 : -1, px < w - 1 && py < h - 1 ? p + w + 1 : -1,
    ];
    for (const q of neighbors) {
      if (q < 0 || !filled[q]) continue;
      r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2];
      count++;
    }
    if (count === 0) continue;
    data[p * 4] = r / count;
    data[p * 4 + 1] = g / count;
    data[p * 4 + 2] = b / count;
    data[p * 4 + 3] = 255;
    filled[p] = 1;
    for (const q of neighbors) {
      if (q >= 0 && mask[q] && !filled[q]) queue.push(q);
    }
  }
  const radius = 2;
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const p = y * w + x;
      if (!mask[p]) continue;
      let r = 0, g = 0, b = 0, count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2];
          count++;
        }
      }
      if (count) {
        data[p * 4] = data[p * 4] * 0.4 + (r / count) * 0.6;
        data[p * 4 + 1] = data[p * 4 + 1] * 0.4 + (g / count) * 0.6;
        data[p * 4 + 2] = data[p * 4 + 2] * 0.4 + (b / count) * 0.6;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data as {
    kind: string;
    id: number;
    dataUrl?: string;
    objectMask?: ArrayBuffer;
    mw?: number;
    mh?: number;
  };
  const id = msg.id;

  if (msg.kind === "scan" && msg.dataUrl) {
    try {
      report({ kind: "stage", id, stage: "depth" });
      const estimator = await getDepth();
      const image = await rawImage(msg.dataUrl, 768);
      const out = await estimator(image);
      const d = out.depth;
      const n = d.width * d.height;
      const ch = d.channels || 1;
      const disparity = new Float32Array(n);
      for (let i = 0; i < n; i++) disparity[i] = d.data[i * ch] / 255;

      const near = medianAt(disparity, d.width, d.height,
        Math.floor(d.width * 0.2), Math.floor(d.width * 0.8),
        Math.floor(d.height * 0.92), d.height - 1);
      const horizonY = findHorizon(disparity, d.width, d.height);

      report({
        kind: "depth-result",
        id,
        depth: { width: d.width, height: d.height, disparity: disparity.buffer },
        floor: {
          horizonY,
          nearDisparity: near,
          nearMeters: NEAR_METERS,
          floorCoverage: null,
          wallCoverage: null,
          segmented: false,
        },
      }, [disparity.buffer]);

      report({ kind: "stage", id, stage: "objects" });

      const seg = await getSeg();
      let objects: SceneObject[] = [];
      let segmented = false;
      let floorCoverage: number | null = null;
      let wallCoverage: number | null = null;
      if (seg) {
        try {
          const segImage = await rawImage(msg.dataUrl, 640);
          const inputs = await seg.processor(segImage);
          const output = await seg.model(inputs);
          const logits = output.logits;
          const ldims = logits.dims;
          const C = ldims[1] ?? 150;
          const sh = ldims[ldims.length - 2] ?? 0;
          const sw = ldims[ldims.length - 1] ?? 0;
          if (sw > 1 && sh > 1) {
            const ldata = logits.data as Float32Array;
            const ids = new Uint16Array(sh * sw);
            for (let i = 0; i < sh * sw; i++) {
              let best = 0;
              let bestV = -Infinity;
              for (let c = 0; c < C; c++) {
                const v = ldata[c * sh * sw + i];
                if (v > bestV) {
                  bestV = v;
                  best = c;
                }
              }
              ids[i] = best;
            }
            objects = extractObjects(ids, sw, sh, seg.labels, horizonY);
            let floor = 0;
            let wall = 0;
            const total = ids.length;
            for (let i = 0; i < total; i++) {
              if (ids[i] === ADE.floor) floor++;
              else if (ids[i] === ADE.wall) wall++;
            }
            floorCoverage = floor / total;
            wallCoverage = wall / total;
            segmented = true;
          }
          report({
            kind: "progress",
            stage: "objects",
            status: "done",
            message: `${objects.length} objects`,
          });
        } catch (err) {
          report({
            kind: "progress",
            stage: "objects",
            status: "error",
            message: String(err).slice(0, 120),
          });
          segmented = false;
        }
      }

      report({
        kind: "objects",
        id,
        floor: {
          horizonY,
          nearDisparity: near,
          nearMeters: NEAR_METERS,
          floorCoverage,
          wallCoverage,
          segmented,
        },
        objects: objects.map((o) => ({
          id: o.id,
          label: o.label,
          bbox: o.bbox,
          mask: o.mask.buffer,
          mw: o.mw,
          mh: o.mh,
        })),
      }, objects.map((o) => o.mask.buffer));
      return;
    } catch (err) {
      report({ kind: "error", id, message: String(err).slice(0, 200) });
      return;
    }
  }

  if (msg.kind === "remove" && msg.dataUrl && msg.objectMask && msg.mw && msg.mh) {
    try {
      const canvas = await imageToCanvas(msg.dataUrl);
      const ctx = canvas.getContext("2d")!;
      const w = canvas.width;
      const h = canvas.height;
      const small = new Uint8Array(new Uint8Array(msg.objectMask));
      const scale = Math.max(w / msg.mw, h / msg.mh);
      const fw = Math.round(msg.mw * scale);
      const fh = Math.round(msg.mh * scale);
      const full = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        const sy = Math.min(msg.mh - 1, Math.floor((y / fh) * msg.mh));
        for (let x = 0; x < w; x++) {
          const sx = Math.min(msg.mw - 1, Math.floor((x / fw) * msg.mw));
          if (small[sy * msg.mw + sx]) full[y * w + x] = 1;
        }
      }
      const grown = dilate(full, w, h, Math.min(10, Math.max(4, Math.round(w * 0.012))));
      patchFill(ctx, w, h, grown);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
      const buf = await blob.arrayBuffer();
      report({ kind: "patched", id, jpeg: buf }, [buf]);
    } catch (err) {
      report({ kind: "error", id, message: String(err).slice(0, 200) });
    }
  }
};
