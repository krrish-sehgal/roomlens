"use client";

import { useCallback, useEffect, useRef, useState } from "react";

function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode failed"));
    img.src = src;
  });
}

const isHeic = (file: File) =>
  /image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

async function decodeHeic(file: File): Promise<Blob> {
  const heic2any = (await import("heic2any")).default;
  const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}

async function toScaledDataUrl(source: Blob | HTMLVideoElement, max = 1600): Promise<string> {
  let drawable: CanvasImageSource;
  let width: number;
  let height: number;
  let objectUrl: string | null = null;
  if (source instanceof Blob) {
    objectUrl = URL.createObjectURL(source);
    try {
      const img = await loadImgElement(objectUrl);
      drawable = img;
      width = img.naturalWidth;
      height = img.naturalHeight;
    } catch {
      try {
        const bitmap = await createImageBitmap(source);
        drawable = bitmap;
        width = bitmap.width;
        height = bitmap.height;
      } catch {
        throw new Error(
          "This image format can't be read here — export it as JPG or PNG and try again.",
        );
      }
    }
  } else {
    drawable = source;
    width = source.videoWidth;
    height = source.videoHeight;
  }
  const scale = Math.min(1, max / width);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(drawable, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  return dataUrl;
}

export default function CaptureStage({
  onImage,
}: {
  onImage: (dataUrl: string) => void;
}) {
  const [camOn, setCamOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOn(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const startCamera = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamOn(true);
    } catch {
      setErr(
        "Camera unavailable — check permissions, or upload a photo instead.",
      );
    }
  };

  const capture = async () => {
    if (!videoRef.current?.videoWidth) return;
    try {
      const dataUrl = await toScaledDataUrl(videoRef.current);
      stopCamera();
      onImage(dataUrl);
    } catch (err) {
      setErr(String(err instanceof Error ? err.message : err));
    }
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file || (!file.type.startsWith("image/") && !isHeic(file))) return;
    setErr(null);
    try {
      let blob: Blob = file;
      if (isHeic(file)) {
        blob = await decodeHeic(file);
      }
      onImage(await toScaledDataUrl(blob));
    } catch (err) {
      setErr(
        err instanceof Error && /format can't be read/.test(err.message)
          ? err.message
          : "Couldn't read that photo — try converting it to JPG first.",
      );
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFile(e.dataTransfer.files?.[0]);
      }}
      className={`rounded-3xl border p-6 sm:p-10 text-center transition-colors ${
        dragging
          ? "border-accent bg-accent-soft"
          : "border-dashed border-line bg-panel"
      }`}
    >
      {camOn ? (
        <div className="space-y-5">
          <div className="relative overflow-hidden rounded-2xl border border-line">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-video w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-10 bottom-6 h-24 rounded-xl border-2 border-white/40" />
          </div>
          <div className="flex items-center justify-center gap-4">
            <button
              onClick={capture}
              className="group flex h-14 items-center gap-3 rounded-full bg-accent px-8 font-medium text-background transition hover:brightness-110"
            >
              <span className="h-3.5 w-3.5 rounded-full border-2 border-background" />
              Capture room
            </button>
            <button
              onClick={stopCamera}
              className="rounded-full border border-line px-5 py-2.5 text-sm text-muted transition hover:text-foreground"
            >
              Stop
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6 py-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-panel-2">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-accent">
              <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" strokeLinecap="round" />
              <circle cx="12" cy="12" r="3.2" />
            </svg>
          </div>
          <div>
            <h2 className="font-display text-2xl">Scan your room</h2>
            <p className="mt-1 text-sm text-muted">
              Point at the wall or corner you want to furnish. Works best side-on
              with the floor visible.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={startCamera}
              className="rounded-full bg-accent px-7 py-3 font-medium text-background transition hover:brightness-110"
            >
              Open camera
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="rounded-full border border-line px-7 py-3 font-medium transition hover:border-accent hover:text-accent"
            >
              Upload photo
            </button>
          </div>
          <p className="text-xs text-muted">
            or drop an image anywhere in this box
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>
      )}
      {err && (
        <p className="mt-4 rounded-xl bg-panel-2 px-4 py-2 text-sm text-accent">
          {err}
        </p>
      )}
    </div>
  );
}
