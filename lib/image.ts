export function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode failed"));
    img.src = src;
  });
}

export const isHeic = (file: File) =>
  /image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

export async function decodeHeic(file: File): Promise<Blob> {
  const heic2any = (await import("heic2any")).default;
  const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}

export async function toScaledDataUrl(
  source: Blob | HTMLVideoElement,
  max = 1600,
): Promise<string> {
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

/** Normalize any picked/captured file to a browser-safe JPEG data URL. */
export async function prepareImageFile(file: File, max = 1600): Promise<string> {
  const blob = isHeic(file) ? await decodeHeic(file) : file;
  return toScaledDataUrl(blob, max);
}
