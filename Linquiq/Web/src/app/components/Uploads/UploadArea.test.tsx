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
});