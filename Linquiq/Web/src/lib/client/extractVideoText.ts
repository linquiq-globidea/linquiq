import {
    formatGroups,
    frameDifference,
    mergeFrameTexts,
    planFrameTimes,
    type FrameText,
    type MergedGroup,
  } from "./videoOcr";
  
  export type VideoOcrProgress = {
    phase: "loading" | "scanning";
   
    frame: number;
    totalFrames: number;
    percent: number;
  };
  
  export type VideoOcrOptions = {
    signal?: AbortSignal;
    onProgress?: (progress: VideoOcrProgress) => void;
   
    intervalSec?: number;
   
    maxFrames?: number;
    
    minConfidence?: number;
  };
  
  export type VideoOcrResult = {
    
    text: string;
    groups: MergedGroup[];
    framesSampled: number;
    framesRecognized: number;
  };
  
  const MAX_EDGE = 1600;
  const SIGNATURE_W = 32;
  const SIGNATURE_H = 18;
  
  const UNCHANGED_THRESHOLD = 4;
  
 
  type OcrWorker = {
    recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string; confidence: number } }>;
    terminate: () => Promise<unknown>;
  };
  
  const abortError = () => new DOMException("Video OCR cancelled", "AbortError");
  
  function throwIfAborted(signal?: AbortSignal) {
    if (signal?.aborted) throw abortError();
  }
  
  function once(
    target: HTMLVideoElement,
    okEvent: string,
    timeoutMs: number,
    timeoutMessage: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        target.removeEventListener(okEvent, onOk);
        target.removeEventListener("error", onError);
      };
      const onOk = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error("This video format can't be read by the browser."));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(timeoutMessage));
      }, timeoutMs);
      target.addEventListener(okEvent, onOk);
      target.addEventListener("error", onError);
    });
  }
  
  async function seekTo(video: HTMLVideoElement, time: number): Promise<void> {
    
    if (Math.abs(video.currentTime - time) < 0.001) return;
    const done = once(video, "seeked", 8000, "Timed out while seeking in the video.");
    video.currentTime = time;
    await done;

    await new Promise((r) => setTimeout(r, 30));
  }
  

  async function resolveDuration(video: HTMLVideoElement): Promise<number> {
    if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        video.removeEventListener("durationchange", onChange);
        resolve();
      };
      const onChange = () => {
        if (Number.isFinite(video.duration)) finish();
      };
      const timer = setTimeout(finish, 5000);
      video.addEventListener("durationchange", onChange);
      video.currentTime = 1e101;
    });
  
    await seekTo(video, 0);
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error("Could not determine the length of this video.");
    }
    return video.duration;
  }
  
  function signature(video: HTMLVideoElement, canvas: HTMLCanvasElement): Uint8ClampedArray {
    canvas.width = SIGNATURE_W;
    canvas.height = SIGNATURE_H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not prepare the video frame.");
    ctx.drawImage(video, 0, 0, SIGNATURE_W, SIGNATURE_H);
    const { data } = ctx.getImageData(0, 0, SIGNATURE_W, SIGNATURE_H);
    const gray = new Uint8ClampedArray(SIGNATURE_W * SIGNATURE_H);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    }
    return gray;
  }
  
  function frameToCanvas(video: HTMLVideoElement, canvas: HTMLCanvasElement): HTMLCanvasElement {
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not prepare the video frame.");
  
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      const gray = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
      const v = Math.max(0, Math.min(255, (gray - 128) * 1.6 + 128));
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
  
  export async function extractVideoText(
    src: string,
    options: VideoOcrOptions = {}
  ): Promise<VideoOcrResult> {
    const { signal, onProgress, intervalSec, maxFrames, minConfidence = 45 } = options;
    throwIfAborted(signal);
  
    onProgress?.({ phase: "loading", frame: 0, totalFrames: 0, percent: 0 });
  
    const res = await fetch(src, { credentials: "same-origin", signal });
    if (!res.ok) throw new Error("Could not load the video.");
    const blob = await res.blob();
    throwIfAborted(signal);
  
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
  
    let worker: OcrWorker | null = null;
  
    try {
      const loaded = once(video, "loadedmetadata", 15000, "Timed out loading the video.");
      video.src = objectUrl;
      await loaded;
      throwIfAborted(signal);
  
      if (video.videoWidth === 0 || video.videoHeight === 0) {
        throw new Error("This file has no video track to read text from.");
      }
  
      const duration = await resolveDuration(video);
      const times = planFrameTimes(duration, { intervalSec, maxFrames });
      if (times.length === 0) throw new Error("This video is too short to scan.");
  
      const { createWorker } = await import("tesseract.js");
      const ocr = (await createWorker("eng")) as unknown as OcrWorker;
      worker = ocr;
      throwIfAborted(signal);
  
      const frameCanvas = document.createElement("canvas");
      const thumbCanvas = document.createElement("canvas");
      const frames: FrameText[] = [];
      let previousSignature: Uint8ClampedArray | null = null;
      let recognized = 0;
  
      for (let i = 0; i < times.length; i++) {
        throwIfAborted(signal);
        const time = times[i];
  
        await seekTo(video, time);
        throwIfAborted(signal);
  
        const sig = signature(video, thumbCanvas);
        const unchanged =
          previousSignature !== null && frameDifference(sig, previousSignature) < UNCHANGED_THRESHOLD;
  
        if (!unchanged) {
          previousSignature = sig;
          const result = await ocr.recognize(frameToCanvas(video, frameCanvas));
          recognized++;
          if (result.data.confidence >= minConfidence && result.data.text.trim()) {
            frames.push({ time, text: result.data.text });
          }
        }
  
        onProgress?.({
          phase: "scanning",
          frame: i + 1,
          totalFrames: times.length,
          percent: Math.round(((i + 1) / times.length) * 100),
        });
      }
  
      const groups = mergeFrameTexts(frames);
      return {
        text: formatGroups(groups),
        groups,
        framesSampled: times.length,
        framesRecognized: recognized,
      };
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(objectUrl);
    }
  }