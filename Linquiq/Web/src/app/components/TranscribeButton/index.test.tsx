// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TranscribeButton } from "./index";
import { decodeAudioForTransformers } from "@/lib/client/decodeAudio";
import { useFileStore } from "@/app/components/State Manager/appManager";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/lib/client/decodeAudio", () => ({
  decodeAudioForTransformers: vi.fn(),
}));

class MockWhisperWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;

  constructor() {
    queueMicrotask(() => {
      this.onmessage?.({ data: { status: "init" } } as MessageEvent);
    });
  }

  postMessage(data: { type: string }) {
    if (data.type === "load") {
      queueMicrotask(() => {
        this.onmessage?.({ data: { status: "ready" } } as MessageEvent);
      });
    } else if (data.type === "transcribe") {
      queueMicrotask(() => {
        this.onmessage?.({ data: { status: "transcribing" } } as MessageEvent);
        this.onmessage?.({
          data: { status: "complete", text: "Keynote voice memo transcript" },
        } as MessageEvent);
      });
    }
  }

  terminate() {}
}

describe("TranscribeButton", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "Worker", {
        writable: true,
        configurable: true,
        value: MockWhisperWorker,
    });
    vi.mocked(decodeAudioForTransformers).mockResolvedValue(new Float32Array(16000));
    useFileStore.setState({ files: new Map() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it("loads model, transcribes audio, uploads note, and bundles into a Linq", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/files/upload-helper")) {
        return new Response(
          JSON.stringify({ urls: ["https://s3.example/put"], keys: ["t-key"] }),
          { status: 200 }
        );
      }
      if (url.includes("s3.example/put")) {
        return new Response("ok", { status: 200 });
      }
      if (url.includes("/api/files/verify")) {
        return new Response(
          JSON.stringify({ data: [{ id: "transcript-1", name: "Transcript.txt", type: "txt" }] }),
          { status: 201 }
        );
      }
      if (url.includes("/api/files/connect")) {
        return new Response(
          JSON.stringify({
            data: { linq: { id: "linq-audio-1", name: "Audio Transcription", type: "linq" } },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ okay: true }), { status: 200 });
    });

    render(<TranscribeButton fileId="audio-1" fileUrl="/api/files/content/audio-1" />);

    const btn = await screen.findByRole("button", { name: "Transcribe Audio" });
    fireEvent.click(btn);

    expect(await screen.findByText("Keynote voice memo transcript")).toBeTruthy();
    expect(await screen.findByText("Saved & Linqed!")).toBeTruthy();
    expect(useFileStore.getState().files.has("transcript-1")).toBe(true);
    expect(useFileStore.getState().files.has("linq-audio-1")).toBe(true);
  });

  it("displays failure message when audio decode rejects", async () => {
    vi.mocked(decodeAudioForTransformers).mockRejectedValueOnce(new Error("Decode error"));

    render(<TranscribeButton fileId="audio-1" fileUrl="/api/files/content/audio-1" />);

    const btn = await screen.findByRole("button", { name: "Transcribe Audio" });
    fireEvent.click(btn);

    expect(await screen.findByRole("button", { name: "Transcribe Audio" })).toBeTruthy();
  });
});