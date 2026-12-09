"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SceneObject } from "@/lib/vision-client";

const TINTS = [
  "rgba(201,111,74,0.38)",
  "rgba(110,146,74,0.38)",
  "rgba(74,111,165,0.38)",
  "rgba(146,74,140,0.38)",
  "rgba(201,160,74,0.38)",
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

export default function RoomEditor({
  imageDataUrl,
  objects,
  busy,
  error,
  onRemove,
  onClose,
}: {
  imageDataUrl: string;
  objects: SceneObject[];
  busy: boolean;
  error?: string | null;
  onRemove: (selected: SceneObject[]) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomImgRef = useRef<HTMLImageElement | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const draw = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!roomImgRef.current) {
      roomImgRef.current = await loadImage(imageDataUrl);
    }
    const img = roomImgRef.current;
    const maxW = 1200;
    const scale = Math.min(1, maxW / img.width);
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const obj of objects) {
      const w = canvas.width;
      const h = canvas.height;
      const tintCanvas = document.createElement("canvas");
      tintCanvas.width = w;
      tintCanvas.height = h;
      const tctx = tintCanvas.getContext("2d")!;
      const tintData = tctx.createImageData(w, h);
      const isSel = selected.has(obj.id);
      const color = isSel ? [255, 82, 82] : [201, 111, 74];
      for (let y = 0; y < h; y++) {
        const sy = Math.min(obj.mh - 1, Math.floor((y / h) * obj.mh));
        for (let x = 0; x < w; x++) {
          const sx = Math.min(obj.mw - 1, Math.floor((x / w) * obj.mw));
          if (!obj.mask[sy * obj.mw + sx]) continue;
          const i = (y * w + x) * 4;
          tintData.data[i] = color[0];
          tintData.data[i + 1] = color[1];
          tintData.data[i + 2] = color[2];
          tintData.data[i + 3] = 165;
        }
      }
      tctx.putImageData(tintData, 0, 0);
      ctx.drawImage(tintCanvas, 0, 0);
    }
  }, [imageDataUrl, objects, selected]);

  useEffect(() => {
    void draw();
  }, [draw]);

  const hitTest = (e: React.PointerEvent<HTMLCanvasElement>): SceneObject | null => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const hits = objects.filter((obj) => {
      const mx = Math.min(obj.mw - 1, Math.floor(nx * obj.mw));
      const my = Math.min(obj.mh - 1, Math.floor(ny * obj.mh));
      return obj.mask[my * obj.mw + mx] === 1;
    });
    hits.sort((a, b) => a.bbox.w * a.bbox.h - b.bbox.w * b.bbox.h);
    return hits[0] ?? null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (busy) return;
    const hit = hitTest(e);
    if (!hit) {
      setSelected(new Set());
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(hit.id)) next.delete(hit.id);
      else next.add(hit.id);
      return next;
    });
  };

  return (
    <div className="w-full max-w-4xl">
      <div className="relative overflow-hidden rounded-3xl border border-line bg-panel">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          className={`mx-auto block h-auto max-h-[60vh] w-auto object-contain ${busy ? "" : "cursor-pointer"}`}
        />
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60">
            <span className="rounded-full bg-panel px-5 py-2 text-sm text-muted">
              Erasing… patching wall and floor behind the objects
            </span>
          </div>
        )}
        <div className="absolute left-4 top-4 flex flex-wrap gap-2">
          {objects.slice(0, 8).map((obj, i) => (
            <button
              key={obj.id}
              onClick={() => {
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(obj.id)) next.delete(obj.id);
                  else next.add(obj.id);
                  return next;
                });
              }}
              className={`rounded-full px-3 py-1 text-xs backdrop-blur transition ${
                selected.has(obj.id)
                  ? "bg-red-500 text-white"
                  : "border border-line bg-background/70 text-muted hover:text-foreground"
              }`}
              style={
                selected.has(obj.id)
                  ? undefined
                  : { borderColor: TINTS[i % TINTS.length] }
              }
            >
              {obj.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {selected.size
            ? `${selected.size} object${selected.size > 1 ? "s" : ""} selected — they'll be patched with wall/floor behind them`
            : "Tap objects on the photo (or the chips) to select what to remove"}
          {" · free patch quality — walls look clean, textured floors smear"}
        </p>
        <div className="flex gap-2">
          {error && (
            <span className="mr-2 self-center text-xs text-red-400">
              Erase failed: {error}
            </span>
          )}
          <button
            onClick={onClose}
            className="rounded-full border border-line px-5 py-2 text-sm transition hover:border-accent"
          >
            Cancel
          </button>
          <button
            onClick={() => onRemove(objects.filter((o) => selected.has(o.id)))}
            disabled={!selected.size || busy}
            className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-background transition hover:brightness-110 disabled:opacity-40"
          >
            Remove {selected.size || ""} {selected.size === 1 ? "object" : "objects"}
          </button>
        </div>
      </div>
    </div>
  );
}
