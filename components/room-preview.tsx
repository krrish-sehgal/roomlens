"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Product, RenderResponse } from "@/lib/types";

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
  render,
  onBack,
}: {
  imageDataUrl: string;
  product: Product;
  render: { loading: boolean; response: RenderResponse | null };
  onBack: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomImgRef = useRef<HTMLImageElement | null>(null);
  const productImgRef = useRef<HTMLImageElement | null>(null);
  const [showAfter, setShowAfter] = useState(true);

  // Draw the room photo as soon as we have it.
  useEffect(() => {
    let cancelled = false;
    void loadImage(imageDataUrl).then((img) => {
      if (cancelled) return;
      roomImgRef.current = img;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const maxW = 1600;
      const scale = Math.min(1, maxW / img.width);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    });
    return () => {
      cancelled = true;
    };
  }, [imageDataUrl]);

  const redraw = useCallback(async () => {
    const canvas = canvasRef.current;
    const room = roomImgRef.current;
    if (!canvas || !room) return;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(room, 0, 0, canvas.width, canvas.height);

    const response = render.response;
    if (!showAfter || !response) return;

    if (response.mode === "image" && response.image) {
      const ai = await loadImage(response.image);
      ctx.drawImage(ai, 0, 0, canvas.width, canvas.height);
      return;
    }

    if (response.mode === "composite" && response.placement) {
      if (!productImgRef.current) {
        productImgRef.current = await loadImage(product.image);
      }
      const p = productImgRef.current;
      const { x, y, w, flip } = response.placement;
      const wPx = w * canvas.width;
      const hPx = (wPx / product.aspect) * 0.62; // svg has padding; compress height a touch
      const cx = x * canvas.width;
      const baseY = y * canvas.height;

      // contact shadow
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.filter = "blur(6px)";
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.ellipse(cx, baseY - hPx * 0.04, wPx * 0.42, hPx * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      if (flip) {
        ctx.translate(cx, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(p, -wPx / 2, baseY - hPx, wPx, hPx);
      } else {
        ctx.drawImage(p, cx - wPx / 2, baseY - hPx, wPx, hPx);
      }
      ctx.restore();
    }
  }, [product.aspect, product.image, render.response, showAfter]);

  useEffect(() => {
    void redraw();
  }, [redraw]);

  const modeLabel =
    render.response?.mode === "image"
      ? "Live AI render"
      : render.response?.mode === "composite"
        ? "Demo composite"
        : null;

  return (
    <div className="w-full max-w-4xl">
      <div className="relative overflow-hidden rounded-3xl border border-line bg-panel">
        <canvas ref={canvasRef} className="block h-auto w-full" />
        {render.loading && (
          <>
            <div className="scanline" />
            <div className="absolute inset-0 flex items-end justify-center bg-background/30 pb-8">
              <span className="rounded-full bg-panel px-5 py-2 text-sm text-muted">
                Rendering {product.name} into your room…
              </span>
            </div>
          </>
        )}
        {!render.loading && modeLabel && (
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <button
              onMouseDown={() => setShowAfter(false)}
              onMouseUp={() => setShowAfter(true)}
              onTouchStart={() => setShowAfter(false)}
              onTouchEnd={() => setShowAfter(true)}
              className="rounded-full border border-line bg-background/70 px-4 py-1.5 text-xs backdrop-blur transition hover:border-accent"
            >
              Hold to see before
            </button>
            <span className="rounded-full bg-accent-soft px-4 py-1.5 text-xs text-accent">
              {modeLabel}
            </span>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl">{product.name} in your room</h3>
          <p className="text-sm text-muted">
            ${product.price} · {product.material}
            {render.response?.fallback ? ` · ${render.response.fallback}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setShowAfter((s) => !s)}
            className="rounded-full border border-line px-5 py-2 text-sm transition hover:border-accent"
          >
            {showAfter ? "Show original" : "Show styled"}
          </button>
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
