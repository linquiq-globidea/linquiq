import { classifyQrPayloads, type QrLink } from "./qrLinks";

type BarcodeDetectorLike = {
  detect(image: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
};
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;

const MAX_DECODE_EDGE = 1600;

async function toBitmap(source: string | Blob): Promise<ImageBitmap> {
  let blob: Blob;
  if (typeof source === "string") {
    const res = await fetch(source, { credentials: "same-origin" });
    if (!res.ok) throw new Error("Could not load the image to scan.");
    blob = await res.blob();
  } else {
    blob = source;
  }
  try {
    return await createImageBitmap(blob);
  } catch {
    throw new Error("This image format can't be read by the browser.");
  }
}

function drawScaled(bitmap: ImageBitmap, maxEdge: number): ImageData {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not prepare the image for scanning.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

export async function extractQrLinks(source: string | Blob): Promise<QrLink[]> {
  const bitmap = await toBitmap(source);
  try {
    const payloads: string[] = [];

    const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (Detector) {
      try {
        const found = await new Detector({ formats: ["qr_code"] }).detect(bitmap);
        for (const f of found) if (f.rawValue) payloads.push(f.rawValue);
      } catch {

      }
    }

    if (payloads.length === 0) {
      const { default: jsQR } = await import("jsqr");
      for (const edge of [MAX_DECODE_EDGE, 800]) {
        const img = drawScaled(bitmap, edge);
        const code = jsQR(img.data, img.width, img.height, {
          inversionAttempts: "attemptBoth",
        });
        if (code?.data) {
          payloads.push(code.data);
          break;
        }
      }
    }

    return classifyQrPayloads(payloads);
  } finally {
    bitmap.close();
  }
}