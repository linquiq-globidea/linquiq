import * as FileSystem from "expo-file-system/legacy";
import { classifyQrPayloads, type QrLink } from "./qrLinks";

export async function extractQrLinks(imageUri: string): Promise<QrLink[]> {
  let CameraModule: any;
  try {
    CameraModule = await import("expo-camera");
  } catch {
    throw new Error(
      "QR scanning needs a Linquiq development build. It is not available in Expo Go."
    );
  }
  
  const scan:
  | ((uri: string, types?: string[]) => Promise<Array<{ data?: unknown }>>)
  | undefined =
  CameraModule.scanFromURLAsync ??
  CameraModule.CameraView?.scanFromURLAsync?.bind(CameraModule.CameraView) ??
  CameraModule.Camera?.scanFromURLAsync?.bind(CameraModule.Camera);

  if (!scan) {
    throw new Error("QR scanning is not supported on this device.");
  }

  let localUri = imageUri;
  let temporaryUri: string | null = null;

  try {
    if (/^https?:\/\//i.test(imageUri)) {
      const cacheDirectory = FileSystem.cacheDirectory;
      if (!cacheDirectory) throw new Error("Image cache is unavailable.");

      const extension =
        imageUri.split("?")[0].match(/\.(png|jpe?g|webp|heic|heif|bmp)$/i)?.[0] ?? ".jpg";
      temporaryUri = `${cacheDirectory}qr-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}${extension}`;

      const download = await FileSystem.downloadAsync(imageUri, temporaryUri);
      if (download.status < 200 || download.status >= 300) {
        throw new Error("Could not download the image to scan.");
      }
      const info = await FileSystem.getInfoAsync(download.uri);
      if (!info.exists || (info.size ?? 0) === 0) {
        throw new Error("The downloaded image is empty.");
      }
      localUri = download.uri;
    }

    const results = await scan(localUri, ["qr"]);
    return classifyQrPayloads((results ?? []).map((r) => r?.data));
  } finally {
    if (temporaryUri) {
      try {
        await FileSystem.deleteAsync(temporaryUri, { idempotent: true });
      } catch {
    
      }
    }
  }
}