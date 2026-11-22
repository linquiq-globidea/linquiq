// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FileItem } from "./index";
import { useFileStore, type File as AppFile } from "../State Manager/appManager";

const sampleNote: AppFile = {
  id: "file-1",
  creator_id: "user-1",
  name: "2026 AI Expo.txt",
  type: "txt",
  description: "Notes",
  file_id: "s3-1",
  createdAt: "2026-11-20T12:00:00.000Z",
  creator_email: "test@example.com",
};

describe("FileItem", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      files: new Map([[sampleNote.id, sampleNote]]),
      selectedFiles: new Set(),
      layoutState: 0,
      previewedFile: undefined,
      editingFile: undefined,
      viewMode: "list",
      graphFocusNodeId: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("triggers checkbox callback, Peek, Edit, and Open in Graph actions", () => {
    const onCheckboxChange = vi.fn();
    render(<FileItem file={sampleNote} rowIndex={0} onCheckboxChange={onCheckboxChange} />);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(onCheckboxChange).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: "file-1", rowIndex: 0, checked: true })
    );

    fireEvent.click(screen.getByRole("button", { name: /Peek 2026 AI Expo/i }));
    expect(useFileStore.getState().layoutState).toBe(1);
    expect(useFileStore.getState().previewedFile?.id).toBe("file-1");

    fireEvent.click(screen.getByRole("button", { name: /Edit 2026 AI Expo/i }));
    expect(useFileStore.getState().layoutState).toBe(2);
    expect(useFileStore.getState().editingFile?.id).toBe("file-1");

    fireEvent.click(screen.getByRole("button", { name: /Open 2026 AI Expo in Graph View/i }));
    expect(useFileStore.getState().viewMode).toBe("graph");
    expect(useFileStore.getState().graphFocusNodeId).toBe("file-1");
  });

  it("supports inline rename commit and escape cancel", async () => {
    const renameSpy = vi.fn().mockResolvedValue(true);
    useFileStore.setState({ renameFile: renameSpy });

    render(<FileItem file={sampleNote} rowIndex={0} onCheckboxChange={vi.fn()} />);

    // Open rename and cancel with Escape
    fireEvent.click(screen.getByRole("button", { name: /Rename 2026 AI Expo/i }));
    const input = screen.getByRole("textbox", { name: /Rename 2026 AI Expo/i });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();

    // Open rename and commit with Enter
    fireEvent.click(screen.getByRole("button", { name: /Rename 2026 AI Expo/i }));
    const input2 = screen.getByRole("textbox", { name: /Rename 2026 AI Expo/i });
    fireEvent.change(input2, { target: { value: "Keynote Summary" } });
    fireEvent.keyDown(input2, { key: "Enter" });

    await waitFor(() => {
      expect(renameSpy).toHaveBeenCalledWith("file-1", "Keynote Summary");
    });
  });
});