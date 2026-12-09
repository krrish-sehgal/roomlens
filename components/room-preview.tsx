"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Placement, Product, RenderResponse } from "@/lib/types";
import type { SceneScan } from "@/lib/vision-client";
import {
  depthMetersAt,
  depthToCanvas,
  focalPx,
  rowOcclusionDisparity,
  sampleDisparity,
} from "@/lib/vision-client";

const NEAR_METERS = 1.4;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export default function RoomPreview({
  imageDataUrl,
  product,
  placement: initialPlacement,
  reasoning,
  spotHint,
  wallAdjacency,
  sceneScan,
  scanLoading,
  render,
  onMove,
  onBack,
}: {
  imageDataUrl: string;
  product: Product;
  placement: Placement;
  reasoning: string;
  spotHint: string;
  wallAdjacency: string;
  sceneScan: SceneScan | null;
  scanLoading: boolean;
  render: { loading: boolean; response: RenderResponse | null };
  onMove: (p: Placement, scale: number) => void;
  onBack: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomImgRef = useRef<HTMLImageElement | null>(null);
  const productImgRef = useRef<HTMLImageElement | null>(null);
  const [placement, setPlacement] = useState<Placement>(initialPlacement);
  const [scale, setScale] = useState(1);
  const [wipe, setWipe] = useState(1);
  const [showDepth, setShowDepth] = useState(false);
  const [placedMeters, setPlacedMeters] = useState<number | null>(null);

  const computeMetrics = useCallback(
    (p: Placement, canvasW: number) => {
      const scan = sceneScan;
      if (!scan) return null;
      const near = scan.floor.nearDisparity;
      const dPlace = sampleDisparity(scan.depth, p.x, p.y);
      if (dPlace <= 0.01) return null;
      const meters = depthMetersAt(near, dPlace);
      const widthPx = Math.min(
        canvasW * 0.8,
        Math.max(
          canvasW * 0.04,
          ((focalPx(canvasW) * (product.dimensions.w / 100)) / meters) * scale,
        ),
      );
      return { dPlace, meters, widthPx };
    },
    [product.dimensions.w, scale, sceneScan],
  );

  const draw = useCallback(async () => {
    const canvas = canvasRef.current;
    const room = roomImgRef.current;
    if (!canvas || !room) return;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(room, 0, 0, canvas.width, canvas.height);

    const response = render.response;
    if (response?.mode === "image" && response.image) {
      const ai = await loadImage(response.image);
      ctx.drawImage(ai, 0, 0, canvas.width, canvas.height);
      return;
    }
    if (showDepth && sceneScan) {
      const dImg = await new Promise<HTMLCanvasElement>((r) =>
        setTimeout(() => r(depthToCanvas(sceneScan.depth)), 0),
      );
      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.drawImage(dImg, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      return;
    }
    if (!sceneScan || !placement) return;

    const W = canvas.width;
    const H = canvas.height;
    const metrics = computeMetrics(placement, W);
    if (!metrics) return;
    const { meters, widthPx } = metrics;
    setPlacedMeters(meters);
    const cx = placement.x * W;
    const baseY = placement.y * H;
    const w01 = widthPx / W;

    if (!productImgRef.current) {
      productImgRef.current = await loadImage(product.image);
    }
    const p = productImgRef.current;
    const isDemoSvg = product.image.endsWith(".svg");
    const imgAspect =
      p.naturalWidth > 0 && p.naturalHeight > 0
        ? p.naturalWidth / p.naturalHeight
        : product.aspect;
    const hPx = isDemoSvg ? (widthPx / imgAspect) * 0.62 : widthPx / imgAspect;
    const off = document.createElement("canvas");
    off.width = Math.max(2, Math.round(widthPx));
    off.height = Math.max(2, Math.round(hPx));
    const octx = off.getContext("2d")!;
    if (placement.flip) {
      octx.translate(off.width, 0);
      octx.scale(-1, 1);
    }
    octx.drawImage(productImgRef.current, 0, 0, off.width, off.height);

    const near = sceneScan.floor.nearDisparity;
    const rowStep = 2;
    for (let ry = 0; ry < off.height; ry += rowStep) {
      const t = (off.height - ry) / off.height;
      const rowY01 = (baseY - t * hPx) / H;
      const rowDepthM = meters + t * (product.dimensions.d / 100) * 0.8;
      const dProd = (near * NEAR_METERS) / rowDepthM;
      const sceneD = rowOcclusionDisparity(sceneScan.depth, placement.x, w01, rowY01);
      if (sceneD > dProd * 1.12) {
        octx.clearRect(0, ry, off.width, rowStep);
      }
    }

    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.filter = `blur(${Math.max(3, widthPx * 0.02)}px)`;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(cx, baseY - hPx * 0.02, widthPx * 0.44, hPx * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.drawImage(off, cx - off.width / 2, baseY - off.height, off.width, off.height);

    if (wipe < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W * wipe, H);
      ctx.clip();
      ctx.drawImage(room, 0, 0, W, H);
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillRect(W * wipe - 1, 0, 2, H);
    }
  }, [
    computeMetrics,
    placement,
    product.aspect,
    product.dimensions.d,
    product.image,
    render.response,
    sceneScan,
    showDepth,
    wipe,
  ]);

  useEffect(() => {
    let cancelled = false;
    void loadImage(imageDataUrl).then((img) => {
      if (cancelled) return;
      roomImgRef.current = img;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const scaleF = Math.min(1, 1600 / img.width);
      canvas.width = Math.round(img.width * scaleF);
      canvas.height = Math.round(img.height * scaleF);
      void draw();
    });
    return () => {
      cancelled = true;
    };
  }, [draw, imageDataUrl]);

  useEffect(() => {
    void draw();
  }, [draw]);

  const pointerToCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(0.95, Math.max(0.05, ((e.clientX - rect.left) / rect.width))),
      y: Math.min(
        0.96,
        Math.max(
          (sceneScan?.floor.horizonY ?? 0.5) + 0.04,
          (e.clientY - rect.top) / rect.height,
        ),
      ),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (render.response?.mode === "image" || showDepth || !sceneScan) return;
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const { x, y } = pointerToCanvas(e);
    setPlacement((p) => ({ ...p, x, y }));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (render.response?.mode === "image" || showDepth || !sceneScan) return;
    if (!(e.buttons & 1)) return;
    const { x, y } = pointerToCanvas(e);
    setPlacement((p) => ({ ...p, x, y }));
  };
  const onPointerUp = () => {
    onMove(placement, scale);
  };

  const modeLabel =
    render.response?.mode === "image"
      ? "Live AI render"
      : "Depth-aware placement";

  return (
    <div className="w-full max-w-4xl">
      <div className="relative overflow-hidden rounded-3xl border border-line bg-panel">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          className={`mx-auto block h-auto max-h-[62vh] w-auto object-contain ${sceneScan && render.response?.mode !== "image" && !showDepth ? "cursor-move" : ""}`}
        />
        {(render.loading || scanLoading) && (
          <>
            <div className="scanline" />
            <div className="absolute inset-0 flex items-end justify-center bg-background/30 pb-8">
              <span className="rounded-full bg-panel px-5 py-2 text-sm text-muted">
                {scanLoading
                  ? "Running depth scan — first load pulls a small model…"
                  : `Rendering ${product.name} into your room…`}
              </span>
            </div>
          </>
        )}
        {!render.loading && !scanLoading && (
          <div className="absolute right-4 top-4 flex flex-wrap items-center justify-end gap-2">
            {sceneScan && (
              <button
                onClick={() => setShowDepth((s) => !s)}
                className="rounded-full border border-line bg-background/70 px-4 py-1.5 text-xs backdrop-blur transition hover:border-accent"
              >
                {showDepth ? "Exit scan view" : "Scan view"}
              </button>
            )}
            <span className="rounded-full bg-accent-soft px-4 py-1.5 text-xs text-accent">
              {modeLabel}
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
        <label className="flex flex-1 min-w-52 items-center gap-2">
          Compare
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={wipe}
            onChange={(e) => setWipe(Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="flex flex-1 min-w-52 items-center gap-2">
          Size
          <input
            type="range"
            min={0.7}
            max={1.35}
            step={0.01}
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        {placedMeters && (
          <span className="whitespace-nowrap">
            {product.dimensions.w}cm at ~{placedMeters.toFixed(1)}m from camera
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-lg">
          <h3 className="font-display text-xl">{product.name} in your room</h3>
          <p className="text-sm text-muted">
            ${product.price} · {product.material} ·{" "}
            {spotHint || "placed on the open floor"}
            {wallAdjacency === "against-wall" ? " · against the wall" : ""}
          </p>
          {reasoning && (
            <p className="mt-1 text-xs leading-relaxed text-muted/80">
              {reasoning}
              {render.response?.fallback ? ` · ${render.response.fallback}` : ""}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={onBack}
            className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-background transition hover:brightness-110"
          >
            Back to ideas
          </button>
        </div>
      </div>
    </div>
  );
}
