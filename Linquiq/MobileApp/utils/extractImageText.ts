import * as FileSystem from "expo-file-system/legacy";

export async function extractImageText(imageUri: string): Promise<string> {
  let TextExtractor;

  try {
    // Load native OCR only when requested.
    TextExtractor = await import("expo-text-extractor");
  } catch (error: any) {
    if (String(error?.message ?? error).includes("ExpoTextExtractor")) {
      throw new Error(
        "OCR requires a Linquiq development build. It is not available in Expo Go."
      );
    }
    throw error;
  }

  if (!TextExtractor.isSupported) {
    throw new Error("Text recognition is not supported on this device.");
  }

  let localUri = imageUri;
  let temporaryUri: string | null = null;

  try {
    // Download remote images before running on-device OCR.
    if (/^https?:\/\//i.test(imageUri)) {
      const cacheDirectory = FileSystem.cacheDirectory;

      if (!cacheDirectory) {
        throw new Error("Image cache is unavailable.");
      }

      const extension =
        imageUri.split("?")[0].match(/\.(png|jpe?g|webp|heic|heif|bmp)$/i)?.[0] ??
        ".jpg";

      temporaryUri =
        `${cacheDirectory}ocr-${Date.now()}-` +
        `${Math.random().toString(36).slice(2)}${extension}`;

      const download = await FileSystem.downloadAsync(
        imageUri,
        temporaryUri
      );

      if (download.status < 200 || download.status >= 300) {
        throw new Error("Could not download the image for OCR.");
      }

      const info = await FileSystem.getInfoAsync(download.uri);

      if (!info.exists || (info.size ?? 0) === 0) {
        throw new Error("The downloaded image is empty.");
      }

      localUri = download.uri;
    }

    // Recognition happens locally on the device.
    const lines = await TextExtractor.extractTextFromImage(localUri);
    const text = lines.join("\n").trim();

    if (!text) {
  throw new Error("No readable text was detected in this image.");
}

return text;
  } finally {
    // Remove temporary OCR downloads.
    if (temporaryUri) {
      try {
        await FileSystem.deleteAsync(temporaryUri, {
          idempotent: true,
        });
      } catch {
        // Temporary file cleanup should not hide an OCR result.
      }
    }
  }
}
