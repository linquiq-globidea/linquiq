// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Preview } from "./index";
import { useFileStore } from "../State Manager/appManager";

vi.mock("@/lib/server/getFileUrl", () => ({
  getFileUrl: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/app/components/TranscribeButton", () => ({
  TranscribeButton: () => <div data-testid="mock-transcribe-btn">Transcribe</div>,
}));

vi.mock("@/app/components/OcrButton", () => ({
  OcrButton: () => <div data-testid="mock-ocr-btn">OCR</div>,
}));

vi.mock("@/lib/server/Linq/createLinq", () => ({
  default: vi.fn().mockResolvedValue({ linq: null, bundle: null, links: [] }),
}));

describe("Preview + SuggestedLinks + PrivateDocumentPreview", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      layoutState: 1,
      previewedFile: undefined,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders a Note preview, fetches SuggestedLinks, and links a suggestion", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/files/content/")) {
        return new Response("<p>Hello Expo</p>", { status: 200 });
      }
      if (url.includes("/suggested")) {
        return new Response(
          JSON.stringify({
            suggestions: [{ id: "s1", name: "Vendor.pdf", type: "pdf", score: 0.92 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/files/link")) {
        return new Response(JSON.stringify({ okay: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    useFileStore.setState({
      previewedFile: {
        id: "note-1",
        creator_id: "u1",
        name: "Expo.txt",
        type: "txt",
        description: "Hello Expo",
        file_id: "k1",
        createdAt: new Date().toISOString(),
        creator_email: "test@example.com",
      },
    });

    render(<Preview />);

    expect(await screen.findByText("Hello Expo")).toBeTruthy();
    expect(await screen.findByText("Suggested Connections")).toBeTruthy();
    expect(screen.getByText("Vendor.pdf")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "+ Link" }));
    await waitFor(() => {
      expect(screen.queryByText("Vendor.pdf")).toBeNull();
    });
  });

  it("renders PDF iframe and Office fallback in PrivateDocumentPreview", () => {
    useFileStore.setState({
      previewedFile: {
        id: "doc-1",
        creator_id: "u1",
        name: "Slides.pdf",
        type: "pdf",
        description: null,
        file_id: "k2",
        createdAt: new Date().toISOString(),
        creator_email: "test@example.com",
      },
    });

    const { rerender } = render(<Preview />);
    expect(screen.getByTitle("Slides.pdf")).toBeTruthy();

    useFileStore.setState({
      previewedFile: {
        id: "doc-2",
        creator_id: "u1",
        name: "Budget.xlsx",
        type: "xlsx",
        description: null,
        file_id: "k3",
        createdAt: new Date().toISOString(),
        creator_email: "test@example.com",
      },
    });
    rerender(<Preview />);
    expect(screen.getByText(/Office files stay inside Linquiq/i)).toBeTruthy();
  });

  it("renders Image preview with OcrButton and Recording preview with TranscribeButton", () => {
    useFileStore.setState({
      previewedFile: {
        id: "img-1",
        creator_id: "u1",
        name: "Badge.png",
        type: "png",
        description: null,
        file_id: "k4",
        createdAt: new Date().toISOString(),
        creator_email: "test@example.com",
      },
    });

    const { rerender } = render(<Preview />);
    expect(screen.getByTestId("mock-ocr-btn")).toBeTruthy();

    useFileStore.setState({
      previewedFile: {
        id: "rec-1",
        creator_id: "u1",
        name: "Memo.webm",
        type: "webm",
        description: null,
        file_id: "k5",
        createdAt: new Date().toISOString(),
        creator_email: "test@example.com",
      },
    });
    rerender(<Preview />);
    expect(screen.getByTestId("mock-transcribe-btn")).toBeTruthy();
  });
});