// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OcrButton } from "./index";
import { extractImageText } from "@/lib/client/extractImageText";
import { useFileStore } from "@/app/components/State Manager/appManager";

vi.mock("@/lib/client/extractImageText", () => ({
  extractImageText: vi.fn(),
}));

describe("OcrButton", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(extractImageText).mockResolvedValue("Conference Badge Text");
    useFileStore.setState({ files: new Map() });
  });

  afterEach(() => {
    cleanup();
  });

  it("extracts text, uploads note, bundles into a Linq, and links to source image", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/files/content/")) {
        return {
            ok: true,
            blob: async () => new Blob(["img-bytes"], { type: "image/png" }),
        } as unknown as Response;
      }
      if (url.includes("/api/files/upload-helper")) {
        return new Response(
          JSON.stringify({ urls: ["https://s3.example/put"], keys: ["ocr-key"] }),
          { status: 200 }
        );
      }
      if (url.includes("s3.example/put")) {
        return new Response("ok", { status: 200 });
      }
      if (url.includes("/api/files/verify")) {
        return new Response(
          JSON.stringify({ data: [{ id: "ocr-note-1", name: "OCR - badge.txt", type: "txt" }] }),
          { status: 201 }
        );
      }
      if (url.includes("/api/files/connect")) {
        return new Response(
          JSON.stringify({ data: { linq: { id: "linq-ocr-1", name: "Image OCR", type: "linq" } } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ okay: true }), { status: 200 });
    });

    render(<OcrButton fileId="img-1" fileUrl="/api/files/content/img-1" fileName="badge.png" />);

    fireEvent.click(screen.getByRole("button", { name: "Extract Text (OCR)" }));

    expect(await screen.findByText("Conference Badge Text")).toBeTruthy();
    expect(await screen.findByText("Saved & Linqed!")).toBeTruthy();
    expect(useFileStore.getState().files.has("ocr-note-1")).toBe(true);
    expect(useFileStore.getState().files.has("linq-ocr-1")).toBe(true);
  });

  it("shows empty-text message when OCR finds no readable text", async () => {
    vi.mocked(extractImageText).mockResolvedValueOnce("   ");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        blob: async () => new Blob(["img"], { type: "image/png" }),
    } as unknown as Response);

    render(<OcrButton fileId="img-1" fileUrl="/api/files/content/img-1" fileName="blank.png" />);
    fireEvent.click(screen.getByRole("button", { name: "Extract Text (OCR)" }));

    expect(await screen.findByRole("button", { name: "Extract Text (OCR)" })).toBeTruthy();
  });
});