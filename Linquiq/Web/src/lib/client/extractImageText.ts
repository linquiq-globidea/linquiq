

type OcrResult = {
  name: string;
  text: string;
  confidence: number;
  score: number;
};

function prepareImage(
  image: ImageBitmap | HTMLCanvasElement,
  cropToCenter: boolean
): HTMLCanvasElement {
  const sx = cropToCenter ? Math.round(image.width * 0.17) : 0;
  const sy = cropToCenter ? Math.round(image.height * 0.12) : 0;

  const sw = cropToCenter
    ? Math.round(image.width * 0.66)
    : image.width;

  const sh = cropToCenter
    ? Math.round(image.height * 0.76)
    : image.height;

  // Enlarge small text, but limit memory usage.
  const scale = Math.min(3, 2400 / Math.max(sw, sh));

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));

  const ctx = canvas.getContext("2d", {
    willReadFrequently: true,
  });

  if (!ctx) {
    throw new Error("Could not prepare image for OCR");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.drawImage(
    image,
    sx,
    sy,
    sw,
    sh,
    0,
    0,
    canvas.width,
    canvas.height
  );

  // Convert to grayscale and improve contrast.
  const imageData = ctx.getImageData(
    0,
    0,
    canvas.width,
    canvas.height
  );

  const pixels = imageData.data;

  for (let i = 0; i < pixels.length; i += 4) {
    const gray =
      pixels[i] * 0.299 +
      pixels[i + 1] * 0.587 +
      pixels[i + 2] * 0.114;

    const contrast = Math.max(
      0,
      Math.min(255, (gray - 128) * 1.6 + 128)
    );

    pixels[i] = contrast;
    pixels[i + 1] = contrast;
    pixels[i + 2] = contrast;
  }

  ctx.putImageData(imageData, 0, 0);

  return canvas;
}

function rotateImage(
  image: ImageBitmap,
  degrees: number
): HTMLCanvasElement {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(image.width * cos + image.height * sin);
  canvas.height = Math.ceil(image.width * sin + image.height * cos);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not rotate image for OCR");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(radians);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);

  return canvas;
}

function makeResult(
  name: string,
  text: string,
  confidence: number
): OcrResult {
  const cleanText = text.trim();
  const characters = cleanText.replace(/\s/g, "").length;

  // Favor confident results with a useful amount of text.
  const score =
    confidence * Math.min(characters / 35, 1) +
    Math.min(characters, 100) * 0.08;

  return {
    name,
    text: cleanText,
    confidence,
    score,
  };
}

export async function extractImageText(
  file: File | Blob,
  onProgress?: (percent: number) => void
): Promise<string> {
  const { createWorker, PSM } = await import("tesseract.js");

  let completed = 0;

  const worker = await createWorker("eng", 1, {
    logger: (message) => {
      if (message.status === "recognizing text") {
        const progress = (completed + message.progress) / 3;
        onProgress?.(Math.round(progress * 100));
      }
    },
  });
  let bitmap: ImageBitmap | null = null;
  try {
    // Start with automatic page segmentation.
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });
    const results: OcrResult[] = [];

    // Attempt 1: Original image.
    try {
        const original = await worker.recognize(file);

        results.push(
          makeResult(
            "Original",
            original.data.text,
            original.data.confidence
          )
        ); 
    } catch (error) { 
        console.warn("Raw ocr failure", error); 
    }

    completed = 1;
    onProgress?.(33);

    try {
      bitmap = await createImageBitmap(file);

      // Attempt 2: Enhanced full image.
      const enhanced = prepareImage(bitmap, false);
      const enhancedResult = await worker.recognize(enhanced);

      results.push(
        makeResult(
          "Enhanced",
          enhancedResult.data.text,
          enhancedResult.data.confidence
        )
      );

      completed = 2;
      onProgress?.(67);

      // Attempt 3: Enhanced center crop.
      const cropped = prepareImage(bitmap, true);
      const croppedResult = await worker.recognize(cropped);

      results.push(
        makeResult(
          "Center crop",
          croppedResult.data.text,
          croppedResult.data.confidence
        )
      );
    } catch (error) {
      // Keep the original result if preprocessing fails.
      console.warn("OCR preprocessing failed:", error);
    }

    results.sort((a, b) => b.score - a.score);

// Retry with single-block mode if automatic recognition performs poorly.
const bestAuto = results[0];
const characterCount =
  bestAuto?.text.replace(/\s/g, "").length ?? 0;

if (!bestAuto || bestAuto.score < 60 || characterCount < 60) {
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    });

    const fallbackImages: {
      name: string;
      image: Blob | HTMLCanvasElement;
    }[] = [{ name: "PSM 6 Original", image: file }];

    if (bitmap) {
      fallbackImages.push(
        {
          name: "PSM 6 Enhanced",
          image: prepareImage(bitmap, false),
        },
        {
          name: "PSM 6 Center crop",
          image: prepareImage(bitmap, true),
        }
      );
    }

    for (const candidate of fallbackImages) {
      try {
        const attempt = await worker.recognize(candidate.image);

        results.push(
          makeResult(
            candidate.name,
            attempt.data.text,
            attempt.data.confidence
          )
        );
      } catch (error) {
        console.warn("OCR fallback attempt failed:", error);
      }
    }
  } catch (error) {
    console.warn("PSM 6 fallback failed:", error);
  }

  results.sort((a, b) => b.score - a.score);
}

    // Try small rotations only when the existing results are weak.
    if (bitmap && (results[0]?.score ?? 0) < 60) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      });

      for (const degrees of [-8, 8]) {
        try {
          const rotated = rotateImage(bitmap, degrees);
          const enhancedRotated = prepareImage(rotated, false);
          const attempt = await worker.recognize(enhancedRotated);

          results.push(
            makeResult(
              `Rotated ${degrees} degrees`,
              attempt.data.text,
              attempt.data.confidence
            )
          );
        } catch (error) {
          console.warn("Rotated OCR attempt failed:", error);
        }
      }

      results.sort((a, b) => b.score - a.score);
    }

    // Log comparison metrics without exposing extracted text.
    console.table(
      results.map((result) => ({
        version: result.name,
        confidence: Math.round(result.confidence),
        characters: result.text.replace(/\s/g, "").length,
        score: Math.round(result.score),
      }))
    );

    onProgress?.(100);

    const bestResult = results.find((result) => result.text.length > 0);

    if (!bestResult) {
      throw new Error("No readable text was detected in this image.");
    }

    return bestResult.text;
  } finally {
    bitmap?.close();
    await worker.terminate();
  }
}
