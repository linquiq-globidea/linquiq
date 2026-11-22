// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LinqPreview from "./index";
import type { FileUrlResult } from "@/lib/server/getFileUrl";

describe("LinqPreview", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<p>Child note content</p>", { status: 200 })
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders child cards for Note, Image, Recording, and Document entries and copies URLs", async () => {
    const linqData: FileUrlResult[] = [
      {
        url: undefined,
        data: {
          id: "n1",
          owner_id: "u1",
          creator_id: "u1",
          name: "Meeting.txt",
          type: "txt",
          file_id: "k1",
          createdAt: "2026-11-20T12:00:00.000Z",
          creator_email: "test@example.com",
        },
      },
      {
        url: undefined,
        data: {
          id: "i1",
          owner_id: "u1",
          creator_id: "u1",
          name: "Badge.png",
          type: "png",
          file_id: "k2",
          createdAt: "2026-11-20T12:01:00.000Z",
          creator_email: "test@example.com",
        },
      },
      {
        url: undefined,
        data: {
          id: "r1",
          owner_id: "u1",
          creator_id: "u1",
          name: "Voice.webm",
          type: "webm",
          file_id: "k3",
          createdAt: "2026-11-20T12:02:00.000Z",
          creator_email: "test@example.com",
        },
      },
      {
        url: undefined,
        data: {
          id: "d1",
          owner_id: "u1",
          creator_id: "u1",
          name: "Deck.pdf",
          type: "pdf",
          file_id: "k4",
          createdAt: "2026-11-20T12:03:00.000Z",
          creator_email: "test@example.com",
        },
      },
    ];

    render(<LinqPreview linq_data={linqData} />);

    expect(await screen.findByText("Child note content")).toBeTruthy();
    expect(screen.getByText("Badge.png")).toBeTruthy();
    expect(screen.getByText("Voice.webm")).toBeTruthy();
    expect(screen.getByTitle("Deck.pdf")).toBeTruthy();

    const copyButtons = screen.getAllByTitle("Copy URL");
    fireEvent.click(copyButtons[0]);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
  });
});