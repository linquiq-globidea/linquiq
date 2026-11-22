// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import UploadArea from "./UploadArea";
import { useFileStore } from "../State Manager/appManager";
import { extractImageText } from "@/lib/client/extractImageText";

vi.mock("@/lib/client/extractImageText", () => ({
  extractImageText: vi.fn(),
}));

describe("UploadArea", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(extractImageText).mockResolvedValue("Jane Doe - AI Expo");
    useFileStore.setState({
      error: null,
      uploadFiles: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("handles file selection, clear all, and close", () => {
    const onClose = vi.fn();
    const { container } = render(<UploadArea onClose={onClose} />);

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const imgFile = new File(["img"], "badge.png", { type: "image/png" });

    fireEvent.change(fileInput, { target: { files: [imgFile] } });
    expect(screen.getByText("badge.png")).toBeTruthy();
    expect(screen.getByText("1 / 10")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByText("badge.png")).toBeNull();
    expect(screen.getByText("0 / 10")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("extracts OCR text from a selected image and saves it as a linked note", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/files/upload-helper")) {
        return new Response(
          JSON.stringify({
            urls: ["https://s3.example/1", "https://s3.example/2"],
            keys: ["k1", "k2"],
            contentTypes: ["image/png", "text/plain"],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/files/verify")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "img-1", name: "badge.png", type: "png" },
              { id: "note-1", name: "OCR - badge.txt", type: "txt" },
            ],
          }),
          { status: 201 }
        );
      }
      if (url.includes("/api/files/connect")) {
        return new Response(
          JSON.stringify({ data: { linq: { id: "linq-1", name: "Image OCR", type: "linq" } } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ okay: true }), { status: 200 });
    });

    const onClose = vi.fn();
    const { container } = render(<UploadArea onClose={onClose} />);

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const imgFile = new File(["img"], "badge.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [imgFile] } });

    fireEvent.click(screen.getByRole("button", { name: "Extract Text (OCR)" }));
    expect(await screen.findByDisplayValue("Jane Doe - AI Expo")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save as Note" }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });
});