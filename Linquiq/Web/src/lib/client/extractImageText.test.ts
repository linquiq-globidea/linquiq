// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractImageText } from "./extractImageText";

const mockRecognize = vi.fn();
const mockTerminate = vi.fn();

vi.mock("tesseract.js", () => ({
  createWorker: vi.fn(async (_lang: string, _oem: number, opts?: { logger?: (m: { status: string; progress: number }) => void }) => {
    opts?.logger?.({ status: "recognizing text", progress: 0.5 });
    return {
      recognize: mockRecognize,
      terminate: mockTerminate,
    };
  }),
}));

describe("extractImageText", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "table").mockImplementation(() => {});

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({
        width: 200,
        height: 100,
        close: vi.fn(),
      })
    );

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      imageSmoothingEnabled: true,
      imageSmoothingQuality: "high",
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([100, 120, 140, 255, 200, 210, 220, 255]),
      })),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs 3 OCR passes, picks the highest-scoring result, and terminates the worker", async () => {
    mockRecognize
      .mockResolvedValueOnce({ data: { text: "short", confidence: 40 } })
      .mockResolvedValueOnce({
        data: { text: "Jane Doe - Senior Engineer at Globidea Expo 2026", confidence: 92 },
      })
      .mockResolvedValueOnce({ data: { text: "Jane Doe", confidence: 70 } });

    const progressSpy = vi.fn();
    const blob = new Blob(["fake-image"], { type: "image/png" });

    const result = await extractImageText(blob, progressSpy);

    expect(result).toBe("Jane Doe - Senior Engineer at Globidea Expo 2026");
    expect(mockRecognize).toHaveBeenCalledTimes(3);
    expect(progressSpy).toHaveBeenCalledWith(100);
    expect(mockTerminate).toHaveBeenCalledTimes(1);
  });
});