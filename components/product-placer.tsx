"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { prepareImageFile } from "@/lib/image";
import {
  analyzeScene,
  depthMetersAt,
  depthToCanvas,
  focalPx,
  removeByPrompt,
  rowOcclusionDisparity,
  sampleDisparity,
  type SceneScan,
} from "@/lib/vision-client";
import type { LampRenderer } from "@/lib/lamp3d";
import {
  BUILTIN_MODEL,
  fetchCatalog,
  productDims,
  type CatalogModel,
} from "@/lib/catalog-client";
import ModelCatalog from "@/components/model-catalog";

const BUILTIN_CUTOUT = "/products/lamp.png";
const NEAR_METERS = 1.4;

type Placement = { x: number; y: number };
type HistoryEntry = { image: string; scan: SceneScan | null };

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
  const [roomDataUrl, setRoomDataUrl] = useState<string | null>(null);
  const [past, setPast] = useState<HistoryEntry[]>([]);
  const [future, setFuture] = useState<HistoryEntry[]>([]);

  const [removePrompt, setRemovePrompt] = useState("");
  const [promptRemoving, setPromptRemoving] = useState(false);
  const [editNote, setEditNote] = useState<string | null>(null);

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

  const [models, setModels] = useState<CatalogModel[]>([BUILTIN_MODEL]);
  const [selectedKey, setSelectedKey] = useState<string>(BUILTIN_MODEL.key);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogConfigured, setCatalogConfigured] = useState(false);

  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [rendererVersion, setRendererVersion] = useState(0);
  const [usedModel, setUsedModel] = useState(false);
  const [use3D, setUse3D] = useState(true);
  const [yaw, setYaw] = useState(0);
  const [spriteImg, setSpriteImg] = useState<HTMLImageElement | null>(null);

  const activeModel =
    models.find((m) => m.key === selectedKey) ?? BUILTIN_MODEL;
  const dims = productDims(activeModel);
  const heightM = dims.heightCm / 100;
  const rendererReady = readyKey === activeModel.key;

  useEffect(() => {
    void loadImage(BUILTIN_CUTOUT)
      .then((img) => {
        productRef.current = img;
        setReady((v) => v + 1);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchCatalog().then(({ configured, models: list }) => {
      if (cancelled) return;
      setCatalogConfigured(configured);
      setModels([BUILTIN_MODEL, ...list]);
      setCatalogLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const key = activeModel.key;
    void import("@/lib/lamp3d")
      .then((m) => m.createLampRenderer(activeModel.url, heightM))
      .then((r) => {
        if (cancelled) {
          r.dispose();
          return;
        }
        rendererRef.current?.dispose();
        rendererRef.current = r;
        setUsedModel(r.usedModel);
        setSpriteImg(null);
        setReadyKey(key);
        setRendererVersion((v) => v + 1);
        if (!activeModel.builtin) setUse3D(true);
        if (!activeModel.builtin && !r.usedModel) {
          setEditNote("Couldn't load that model — check the S3 CORS settings.");
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [activeModel.url, activeModel.builtin, activeModel.key, heightM]);

  useEffect(
    () => () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!use3D || !rendererReady) return;
    const r = rendererRef.current;
    if (!r) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setSpriteImg(img);
    };
    try {
      img.src = r.renderSprite(yaw);
    } catch {
      /* keep previous sprite */
    }
    return () => {
      cancelled = true;
    };
  }, [use3D, rendererReady, yaw, rendererVersion]);

  const computeGeom = useCallback(
    (W: number, H: number) => {
      const product = use3D && spriteImg ? spriteImg : productRef.current;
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
          widthPx = (focalPx(W) * (dims.widthCm / 100)) / meters * nudge;
        }
      }
      widthPx = clamp(widthPx, W * 0.03, W * 0.95);
      const heightPx = widthPx / aspect;
      const cx = placement.x * W;
      const baseY = clamp(placement.y * H, heightPx, H);
      return { widthPx, heightPx, cx, baseY, meters, aspect };
    },
    [placement, width01, nudge, depthAware, scan, use3D, spriteImg, dims.widthCm],
  );

  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, W: number, H: number, showHandles: boolean) => {
      const product =
        use3D && spriteImg ? spriteImg : activeModel.builtin ? productRef.current : null;

      if (showDepth && scan) {
        const dImg = depthToCanvas(scan.depth);
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.drawImage(dImg, 0, 0, W, H);
        ctx.restore();
        return;
      }

      if (!product) return;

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
          const rowDepthM = meters + t * (dims.widthCm / 100) * 0.8;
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
    [computeGeom, flip, shadow, depthAware, scan, showDepth, placement.x, use3D, spriteImg, activeModel.builtin, dims.widthCm],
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

  const applyEdited = useCallback(async (dataUrl: string, scanToSet?: SceneScan | null) => {
    const img = await loadImage(dataUrl);
    roomRef.current = img;
    setRoomDataUrl(dataUrl);
    setReady((v) => v + 1);
    if (scanToSet !== undefined) {
      setScan(scanToSet);
      return;
    }
    setScanning(true);
    const s = await analyzeScene(dataUrl).catch(() => null);
    if (s) setScan(s);
    setScanning(false);
  }, []);

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setEditNote(null);
    try {
      const dataUrl = await prepareImageFile(file);
      const img = await loadImage(dataUrl);
      roomRef.current = img;
      setRoomDataUrl(dataUrl);
      setFileName(file.name);
      setHasImage(true);
      setPast([]);
      setFuture([]);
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
        err instanceof Error ? err.message : "Couldn't open that image. Try a JPG or PNG.",
      );
    }
  };

  const removeThing = async () => {
    const thing = removePrompt.trim();
    if (!roomDataUrl || !thing || promptRemoving) return;
    const prev: HistoryEntry = { image: roomDataUrl, scan };
    setPromptRemoving(true);
    setEditNote(null);
    try {
      const out = await removeByPrompt(roomDataUrl, thing);
      setPast((p) => [...p.slice(-19), prev]);
      setFuture([]);
      setRemovePrompt("");
      await applyEdited(out);
    } catch (err) {
      setEditNote(`Removal failed — ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPromptRemoving(false);
    }
  };

  const undo = async () => {
    if (!past.length || promptRemoving) return;
    const prev = past[past.length - 1];
    const current: HistoryEntry = { image: roomDataUrl ?? prev.image, scan };
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [current, ...f]);
    await applyEdited(prev.image, prev.scan);
  };

  const redo = async () => {
    if (!future.length || promptRemoving) return;
    const next = future[0];
    const current: HistoryEntry = { image: roomDataUrl ?? next.image, scan };
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, current]);
    await applyEdited(next.image, next.scan);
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
        setNudge((n) => clamp(n * (1 - e.deltaY * 0.0012), 0.4, 2));
      } else {
        setWidth01((w) => clamp(w * (1 - e.deltaY * 0.0012), 0.04, 0.95));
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
      a.download = "stanza-placement.png";
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  };

  const depthAvailable = !!scan && scan.floor.nearDisparity > 0.01;
  const spriteLoading = hasImage && use3D && !spriteImg && !activeModel.builtin;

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
          className={`mx-auto block h-auto max-h-[64vh] w-auto touch-none object-contain ${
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
              Upload a desk, shelf or floor shot. Remove clutter with a prompt, then
              drop any 3D model into the space.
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
            <div className="absolute right-3 top-3 flex flex-wrap items-center justify-end gap-2">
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
                  {showDepth ? "Exit depth" : "Depth view"}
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

            {spriteLoading && !scanning && (
              <div className="absolute inset-x-0 bottom-4 flex justify-center">
                <span className="rounded-full bg-panel px-5 py-2 text-sm text-muted">
                  Preparing 3D model…
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {hasImage && (
        <>
          <div className="mt-3 rounded-2xl border border-line bg-panel p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={removePrompt}
                onChange={(e) => setRemovePrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void removeThing();
                }}
                placeholder="Remove what? e.g. chair, clutter, cable"
                className="min-w-48 flex-1 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-foreground outline-none focus:border-accent"
              />
              <button
                onClick={() => void removeThing()}
                disabled={promptRemoving || !removePrompt.trim()}
                className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-background transition hover:brightness-110 disabled:opacity-50"
              >
                {promptRemoving ? "Removing…" : "Remove"}
              </button>
              <button
                onClick={() => void undo()}
                disabled={past.length === 0 || promptRemoving}
                className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-accent disabled:opacity-40"
              >
                ↩ Undo
              </button>
              <button
                onClick={() => void redo()}
                disabled={future.length === 0 || promptRemoving}
                className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-accent disabled:opacity-40"
              >
                ↪ Redo
              </button>
            </div>
            {editNote && <p className="mt-2 text-xs text-accent">{editNote}</p>}
          </div>

          <ModelCatalog
            models={models}
            selectedKey={selectedKey}
            onSelect={(m) => {
              setSelectedKey(m.key);
              setEditNote(null);
            }}
            loading={catalogLoading}
            configured={catalogConfigured}
          />

          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted">
            <label className="flex min-w-52 flex-1 items-center gap-2">
              {depthAvailable && depthAware ? "Size nudge" : "Size"}
              {depthAvailable && depthAware ? (
                <input
                  type="range"
                  min={0.4}
                  max={2}
                  step={0.01}
                  value={nudge}
                  onChange={(e) => setNudge(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              ) : (
                <input
                  type="range"
                  min={0.04}
                  max={0.95}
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
              disabled={!rendererReady || !activeModel.builtin}
              className={`rounded-full border px-4 py-1.5 text-xs transition disabled:opacity-40 ${
                use3D ? "border-accent text-accent" : "border-line text-muted hover:text-foreground"
              }`}
            >
              {use3D ? "3D on" : "3D model"}
            </button>
            <button
              onClick={() => {
                setPlacement({ x: 0.5, y: 0.82 });
                setWidth01(0.16);
                setNudge(1);
                setFlip(false);
                setYaw(0);
              }}
              className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
            >
              Reset
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-lg text-sm text-muted">
              <span className="text-foreground">{activeModel.name}</span>
              {" · "}
              {activeModel.builtin ? "Built-in" : "From catalogue"}
              {use3D && usedModel ? " · 3D" : ""}
              {placedMeters !== null && depthAware ? ` · ~${placedMeters.toFixed(1)}m away` : ""}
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
