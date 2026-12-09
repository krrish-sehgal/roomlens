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

type ObjectsCb = (scan: SceneScan) => void;
const objectUpdateCbs = new Set<ObjectsCb>();
const scanById = new Map<number, SceneScan>();

export function onObjectsUpdate(cb: ObjectsCb): () => void {
  objectUpdateCbs.add(cb);
  return () => objectUpdateCbs.delete(cb);
}

let worker: Worker | null = null;
let reqId = 0;
const pending = new Map<
  number,
  {
    resolve: (value: never) => void;
    reject: (err: Error) => void;
  }
>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./vision-worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        kind: string;
        id?: number;
        stage?: string;
        status?: ScanProgress["status"];
        file?: string;
        progress?: number;
        message?: string;
        depth?: { width: number; height: number; disparity: ArrayBuffer };
        floor?: FloorStats;
        jpeg?: ArrayBuffer;
        objects?: { id: number; label: string; bbox: { x: number; y: number; w: number; h: number }; mask: ArrayBuffer; mw: number; mh: number }[];
      };
      if (msg.kind === "progress") {
        const p: ScanProgress = {
          stage: (msg.stage as ScanProgress["stage"]) ?? "depth",
          status: msg.status ?? "progress",
          file: msg.file,
          progress: msg.progress,
          message: msg.message,
        };
        progressCbs.forEach((cb) => cb(p));
        return;
      }
      if (msg.kind === "stage") {
        progressCbs.forEach((cb) =>
          cb({ stage: msg.stage as ScanProgress["stage"], status: "progress" }),
        );
        return;
      }
      if (msg.kind === "depth-result" && msg.id != null) {
        const entry = pending.get(msg.id);
        if (!entry || !msg.depth || !msg.floor) return;
        pending.delete(msg.id);
        const scan: SceneScan = {
          imageWidth: msg.depth.width,
          imageHeight: msg.depth.height,
          depth: {
            width: msg.depth.width,
            height: msg.depth.height,
            disparity: new Float32Array(msg.depth.disparity),
          },
          floor: msg.floor,
          objects: [],
        };
        scanById.set(msg.id, scan);
        (entry.resolve as (v: SceneScan) => void)(scan);
        return;
      }
      if (msg.kind === "objects" && msg.id != null) {
        const base = scanById.get(msg.id);
        if (!base || !msg.floor) return;
        const merged: SceneScan = {
          ...base,
          floor: {
            ...base.floor,
            floorCoverage: msg.floor.floorCoverage,
            wallCoverage: msg.floor.wallCoverage,
            segmented: msg.floor.segmented,
          },
          objects: (msg.objects ?? []).map((o) => ({
            id: o.id,
            label: o.label,
            bbox: o.bbox,
            mask: new Uint8Array(o.mask),
            mw: o.mw,
            mh: o.mh,
          })),
        };
        scanById.set(msg.id, merged);
        objectUpdateCbs.forEach((cb) => cb(merged));
        return;
      }
      if (msg.kind === "result" && msg.id != null) {
        const entry = pending.get(msg.id);
        if (!entry || !msg.depth || !msg.floor) return;
        pending.delete(msg.id);
        const scan: SceneScan = {
          imageWidth: msg.depth.width,
          imageHeight: msg.depth.height,
          depth: {
            width: msg.depth.width,
            height: msg.depth.height,
            disparity: new Float32Array(msg.depth.disparity),
          },
          floor: msg.floor,
          objects: (msg.objects ?? []).map((o) => ({
            id: o.id,
            label: o.label,
            bbox: o.bbox,
            mask: new Uint8Array(o.mask),
            mw: o.mw,
            mh: o.mh,
          })),
        };
        (entry.resolve as (v: SceneScan) => void)(scan);
        return;
      }
      if (msg.kind === "patched" && msg.id != null) {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        const bytes = new Uint8Array(msg.jpeg as ArrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        (entry.resolve as (v: string) => void)(`data:image/jpeg;base64,${btoa(binary)}`);
        return;
      }
      if (msg.kind === "error" && msg.id != null) {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        entry.reject(new Error(msg.message ?? "scan failed"));
      }
    };
    worker.onerror = (e) => {
      pending.forEach((entry) => entry.reject(new Error(e.message || "worker error")));
      pending.clear();
    };
  }
  return worker;
}

export function analyzeScene(dataUrl: string): Promise<SceneScan> {
  const id = ++reqId;
  const w = getWorker();
  return new Promise<SceneScan>((resolve, reject) => {
    pending.set(id, { resolve: resolve as never, reject });
    w.postMessage({ kind: "scan", id, dataUrl });
  });
}

export function analyzeObjects(dataUrl: string): void {
  const id = ++reqId;
  const w = getWorker();
  w.postMessage({ kind: "objects", id, dataUrl });
}

export function removeObjects(
  dataUrl: string,
  objects: SceneObject[],
): Promise<string> {
  const id = ++reqId;
  const w = getWorker();
  return new Promise<string>((resolve, reject) => {
    pending.set(id, { resolve: resolve as never, reject });
    const objectMask = objects[0].mask.slice();
    w.postMessage(
      { kind: "remove", id, dataUrl, objectMask: objectMask.buffer, mw: objects[0].mw, mh: objects[0].mh },
      [objectMask.buffer],
    );
  });
}
