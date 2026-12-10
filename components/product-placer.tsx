"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { prepareImageFile } from "@/lib/image";
import {
  analyzeScene,
  depthMetersAt,
  depthToCanvas,
  focalPx,
  rowOcclusionDisparity,
  sampleDisparity,
  type SceneScan,
} from "@/lib/vision-client";
import type { LampRenderer } from "@/lib/lamp3d";

const PRODUCT_IMAGE = "/products/lamp.png";
const PRODUCT = {
  name: "Ceramic Table Lamp",
  material: "Glazed ceramic",
  widthCm: 15,
  depthCm: 15,
  heightCm: 32,
};

const NEAR_METERS = 1.4;

type Placement = { x: number; y: number };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function ProductPlacer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomRef = useRef<HTMLImageElement | null>(null);
  const productRef = useRef<HTMLImageElement | null>(null);
  const rendererRef = useRef<LampRenderer | null>(null);
  const dragRef = useRef<{ offX: number; offY: number } | null>(null);

  const [ready, setReady] = useState(0);
  const [hasImage, setHasImage] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placement, setPlacement] = useState<Placement>({ x: 0.5, y: 0.82 });
  const [width01, setWidth01] = useState(0.16);
  const [nudge, setNudge] = useState(1);
  const [flip, setFlip] = useState(false);
  const [shadow, setShadow] = useState(true);
  const [hover, setHover] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [scan, setScan] = useState<SceneScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [depthAware, setDepthAware] = useState(true);
  const [showDepth, setShowDepth] = useState(false);
  const [placedMeters, setPlacedMeters] = useState<number | null>(null);

  const [rendererReady, setRendererReady] = useState(false);
  const [rendererVersion, setRendererVersion] = useState(0);
  const [usedModel, setUsedModel] = useState(false);
  const [use3D, setUse3D] = useState(true);
  const [yaw, setYaw] = useState(0);
  const [spriteImg, setSpriteImg] = useState<HTMLImageElement | null>(null);
  const [glbName, setGlbName] = useState<string | null>(null);

  useEffect(() => {
    void loadImage(PRODUCT_IMAGE)
      .then((img) => {
        productRef.current = img;
        setReady((v) => v + 1);
      })
      .catch(() => setError("Couldn't load the lamp image. Refresh the page."));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void import("@/lib/lamp3d")
      .then((m) => m.createLampRenderer())
      .then((r) => {
        if (cancelled || rendererRef.current) {
          r.dispose();
          return;
        }
        rendererRef.current = r;
        setUsedModel(r.usedModel);
        setRendererReady(true);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!use3D || !rendererReady) return;
    const r = rendererRef.current;
    if (!r) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setSpriteImg(img);
    };
    try {
      img.src = r.renderSprite(yaw);
    } catch {
      /* render failed; keep whatever sprite/fallback we have */
    }
    return () => {
      cancelled = true;
    };
  }, [use3D, rendererReady, yaw, rendererVersion]);

  const computeGeom = useCallback(
    (W: number, H: number) => {
      const product = (use3D ? spriteImg : null) ?? productRef.current;
      const aspect =
        product?.naturalWidth && product?.naturalHeight
          ? product.naturalWidth / product.naturalHeight
          : 0.494;
      let widthPx = width01 * W;
      let meters: number | null = null;
      if (depthAware && scan && scan.floor.nearDisparity > 0.01) {
        const d = sampleDisparity(scan.depth, placement.x, placement.y);
        if (d > 0.01) {
          meters = depthMetersAt(scan.floor.nearDisparity, d);
          widthPx = (focalPx(W) * (PRODUCT.widthCm / 100)) / meters * nudge;
        }
      }
      widthPx = clamp(widthPx, W * 0.03, W * 0.9);
      const heightPx = widthPx / aspect;
      const cx = placement.x * W;
      const baseY = clamp(placement.y * H, heightPx, H);
      return { widthPx, heightPx, cx, baseY, meters, aspect };
    },
    [placement, width01, nudge, depthAware, scan, use3D, spriteImg],
  );

  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, W: number, H: number, showHandles: boolean) => {
      const product = (use3D ? spriteImg : null) ?? productRef.current;
      if (!product) return;

      if (showDepth && scan) {
        const dImg = depthToCanvas(scan.depth);
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.drawImage(dImg, 0, 0, W, H);
        ctx.restore();
        return;
      }

      const { widthPx, heightPx, cx, baseY, meters } = computeGeom(W, H);
      if (meters !== null) setPlacedMeters(Math.round(meters * 10) / 10);

      if (shadow) {
        const dist = meters ?? 1;
        ctx.save();
        ctx.globalAlpha = clamp(0.4 - (dist - 0.4) * 0.08, 0.12, 0.4);
        ctx.filter = `blur(${Math.max(3, widthPx * 0.03)}px)`;
        ctx.fillStyle = "#000";
        ctx.beginPath();
        ctx.ellipse(cx, baseY - heightPx * 0.01, widthPx * 0.46, heightPx * 0.05, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const off = document.createElement("canvas");
      off.width = Math.max(2, Math.round(widthPx));
      off.height = Math.max(2, Math.round(heightPx));
      const octx = off.getContext("2d")!;
      if (flip) {
        octx.translate(off.width, 0);
        octx.scale(-1, 1);
      }
      octx.drawImage(product, 0, 0, off.width, off.height);

      if (depthAware && scan && meters !== null && scan.floor.nearDisparity > 0.01) {
        const near = scan.floor.nearDisparity;
        const w01 = widthPx / W;
        const rowStep = 2;
        for (let ry = 0; ry < off.height; ry += rowStep) {
          const t = (off.height - ry) / off.height;
          const rowY01 = (baseY - t * heightPx) / H;
          const rowDepthM = meters + t * (PRODUCT.depthCm / 100) * 0.8;
          const dProd = (near * NEAR_METERS) / Math.max(rowDepthM, 1e-3);
          const sceneD = rowOcclusionDisparity(scan.depth, placement.x, w01, rowY01);
          if (sceneD > dProd * 1.12) octx.clearRect(0, ry, off.width, rowStep);
        }
      }

      ctx.drawImage(off, cx - off.width / 2, baseY - off.height, off.width, off.height);

      if (showHandles) {
        ctx.save();
        ctx.strokeStyle = "rgba(201,111,74,0.9)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(cx - widthPx / 2, baseY - heightPx, widthPx, heightPx);
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(201,111,74,0.95)";
        ctx.beginPath();
        ctx.arc(cx, baseY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    },
    [computeGeom, flip, shadow, depthAware, scan, showDepth, placement.x, use3D, spriteImg],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const room = roomRef.current;
    if (!canvas || !room) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(room, 0, 0, canvas.width, canvas.height);
    paint(ctx, canvas.width, canvas.height, hover || dragging);
  }, [paint, hover, dragging]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const room = roomRef.current;
    if (!canvas || !room) return;
    const maxW = 1600;
    const s = Math.min(1, maxW / room.naturalWidth);
    canvas.width = Math.round(room.naturalWidth * s);
    canvas.height = Math.round(room.naturalHeight * s);
    draw();
  }, [ready, draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await prepareImageFile(file);
      const img = await loadImage(dataUrl);
      roomRef.current = img;
      setFileName(file.name);
      setHasImage(true);
      setScan(null);
      setPlacedMeters(null);
      setReady((v) => v + 1);
      setScanning(true);
      void analyzeScene(dataUrl)
        .then((s) => setScan(s))
        .catch(() => null)
        .finally(() => setScanning(false));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't open that image. Try a JPG or PNG.",
      );
    }
  };

  const onUploadGlb = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      setError("Please choose a .glb (or .gltf) model file.");
      return;
    }
    setError(null);
    const url = URL.createObjectURL(file);
    try {
      const m = await import("@/lib/lamp3d");
      const r = await m.createLampRenderer(url);
      if (!r.usedModel) {
        r.dispose();
        setError("Couldn't read that model — using the placeholder instead.");
        return;
      }
      rendererRef.current?.dispose();
      rendererRef.current = r;
      setUsedModel(true);
      setRendererReady(true);
      setUse3D(true);
      setGlbName(file.name);
      setRendererVersion((v) => v + 1);
    } catch {
      setError("Couldn't load that .glb file. Try exporting it again.");
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const { widthPx, heightPx, cx, baseY } = computeGeom(canvas.width, canvas.height);
    const inside =
      Math.abs(e.clientX - rect.left - cx) <= widthPx / 2 + 14 &&
      e.clientY - rect.top >= baseY - heightPx - 14 &&
      e.clientY - rect.top <= baseY + 14;

    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    dragRef.current = inside
      ? { offX: placement.x - px, offY: placement.y - py }
      : { offX: 0, offY: 0 };
    setDragging(true);
    if (!inside) setPlacement({ x: clamp(px, 0.03, 0.97), y: clamp(py, 0.02, 1) });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!dragRef.current) {
      const { widthPx, heightPx, cx, baseY } = computeGeom(canvas.width, canvas.height);
      const inside =
        Math.abs(e.clientX - rect.left - cx) <= widthPx / 2 + 14 &&
        e.clientY - rect.top >= baseY - heightPx - 14 &&
        e.clientY - rect.top <= baseY + 14;
      setHover(inside);
      return;
    }
    if (!(e.buttons & 1)) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setPlacement({
      x: clamp(px + dragRef.current.offX, 0.03, 0.97),
      y: clamp(py + dragRef.current.offY, 0.02, 1),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!roomRef.current) return;
      e.preventDefault();
      if (depthAware && scan) {
        setNudge((n) => clamp(n * (1 - e.deltaY * 0.0012), 0.6, 1.5));
      } else {
        setWidth01((w) => clamp(w * (1 - e.deltaY * 0.0012), 0.04, 0.9));
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [depthAware, scan]);

  const download = () => {
    const canvas = canvasRef.current;
    const room = roomRef.current;
    if (!canvas || !room) return;
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d");
    if (!octx) return;
    octx.drawImage(room, 0, 0, off.width, off.height);
    paint(octx, off.width, off.height, false);
    off.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "stanza-lamp-placement.png";
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  };

  const depthAvailable = !!scan && scan.floor.nearDisparity > 0.01;

  return (
    <div className="w-full">
      {error && (
        <div className="mb-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      <div className="relative overflow-hidden rounded-3xl border border-line bg-panel">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => setHover(false)}
          className={`mx-auto block h-auto max-h-[66vh] w-auto touch-none object-contain ${
            hasImage && !showDepth
              ? hover || dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : ""
          }`}
          style={{ display: hasImage ? "block" : "none" }}
        />

        {!hasImage && (
          <label className="flex min-h-[46vh] cursor-pointer flex-col items-center justify-center gap-3 p-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="m4 18 5-4 4 3 3-2 4 3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="font-display text-lg">Drop in your room photo</span>
            <span className="max-w-sm text-sm text-muted">
              A picture of your desk, shelf or floor. Depth is estimated on-device so the lamp
              scales to its spot — then drag, resize and download.
            </span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => void onUpload(e.target.files?.[0])}
            />
          </label>
        )}

        {hasImage && (
          <>
            <div className="absolute right-4 top-4 flex flex-wrap items-center justify-end gap-2">
              <label className="cursor-pointer rounded-full border border-line bg-background/70 px-4 py-1.5 text-xs backdrop-blur transition hover:border-accent">
                Change photo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void onUpload(e.target.files?.[0])}
                />
              </label>
              {depthAvailable && (
                <button
                  onClick={() => setShowDepth((s) => !s)}
                  className="rounded-full border border-line bg-background/70 px-4 py-1.5 text-xs backdrop-blur transition hover:border-accent"
                >
                  {showDepth ? "Exit depth view" : "Depth view"}
                </button>
              )}
              <span className="rounded-full bg-accent-soft px-4 py-1.5 text-xs text-accent">
                {depthAvailable && depthAware ? "Depth-aware" : "Manual"} · Free
              </span>
            </div>

            {scanning && (
              <>
                <div className="scanline" />
                <div className="absolute inset-x-0 bottom-4 flex justify-center">
                  <span className="rounded-full bg-panel px-5 py-2 text-sm text-muted">
                    Estimating depth on-device…
                  </span>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {hasImage && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
            <label className="flex min-w-52 flex-1 items-center gap-2">
              {depthAvailable && depthAware ? "Size nudge" : "Size"}
              {depthAvailable && depthAware ? (
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.01}
                  value={nudge}
                  onChange={(e) => setNudge(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              ) : (
                <input
                  type="range"
                  min={0.04}
                  max={0.9}
                  step={0.005}
                  value={width01}
                  onChange={(e) => setWidth01(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              )}
            </label>
            {use3D && (
              <label className="flex min-w-40 flex-1 items-center gap-2">
                Rotate
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={1}
                  value={yaw}
                  onChange={(e) => setYaw(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            )}
            <button
              onClick={() => setFlip((f) => !f)}
              className={`rounded-full border px-4 py-1.5 text-xs transition ${
                flip ? "border-accent text-accent" : "border-line text-muted hover:text-foreground"
              }`}
            >
              Mirror
            </button>
            <button
              onClick={() => setShadow((s) => !s)}
              className={`rounded-full border px-4 py-1.5 text-xs transition ${
                shadow ? "border-accent text-accent" : "border-line text-muted hover:text-foreground"
              }`}
            >
              Shadow
            </button>
            <button
              onClick={() => setDepthAware((d) => !d)}
              disabled={!depthAvailable}
              className={`rounded-full border px-4 py-1.5 text-xs transition disabled:opacity-40 ${
                depthAware && depthAvailable
                  ? "border-accent text-accent"
                  : "border-line text-muted hover:text-foreground"
              }`}
            >
              Depth-aware
            </button>
            <button
              onClick={() => setUse3D((v) => !v)}
              disabled={!rendererReady}
              className={`rounded-full border px-4 py-1.5 text-xs transition disabled:opacity-40 ${
                use3D
                  ? "border-accent text-accent"
                  : "border-line text-muted hover:text-foreground"
              }`}
            >
              {use3D ? "3D on" : "3D model"}
            </button>
            <label className="cursor-pointer rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:border-accent hover:text-foreground">
              Upload .glb
              <input
                type="file"
                accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                className="sr-only"
                onChange={(e) => {
                  void onUploadGlb(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              onClick={() => {
                setPlacement({ x: 0.5, y: 0.82 });
                setWidth01(0.16);
                setNudge(1);
                setFlip(false);
              }}
              className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
            >
              Reset
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-lg text-sm text-muted">
              <span className="text-foreground">{PRODUCT.name}</span> · {PRODUCT.material} ·{" "}
              {PRODUCT.widthCm}cm wide × {PRODUCT.heightCm}cm tall
              {use3D
                ? usedModel
                  ? ` · 3D model${glbName ? ` (${glbName})` : ""}`
                  : " · 3D placeholder"
                : ""}
              {placedMeters !== null && depthAware
                ? ` · ~${placedMeters.toFixed(1)}m away`
                : ""}
              {fileName ? ` · ${fileName}` : ""}
            </p>
            <button
              onClick={download}
              className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-background transition hover:brightness-110"
            >
              Download image
            </button>
          </div>
        </>
      )}
    </div>
  );
}
