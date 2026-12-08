// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Dashboard } from "./client";
import { useFileStore } from "@/app/components/State Manager/appManager";

vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <div data-testid="mock-user-button" />,
}));

vi.mock("@/app/components/FileList", () => ({
  FilesList: () => <div data-testid="mock-files-list">Files List</div>,
}));

vi.mock("@/app/components/GraphCanvas", () => ({
  GraphCanvas: () => <div data-testid="mock-graph-canvas">Graph Canvas</div>,
}));

vi.mock("@/app/components/Preview", () => ({
  Preview: () => <div data-testid="mock-preview">Preview Panel</div>,
}));

vi.mock("@/app/components/TextEditor", () => ({
  TextEditor: () => <div data-testid="mock-text-editor">Text Editor</div>,
}));

vi.mock("@/app/components/Uploads/UploadArea", () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="mock-upload-area">
      <button type="button" onClick={onClose}>
        Close Upload
      </button>
    </div>
  ),
}));

describe("Dashboard client", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      layoutState: 0,
      viewMode: "list",
      files: new Map(),
      selectedFiles: new Set(),
      previewedFile: undefined,
      editingFile: undefined,
      graphFocusNodeId: null,
      deleteFiles: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("toggles between List View and Graph View, and opens/closes Upload modal", () => {
    render(<Dashboard />);

    expect(screen.getByTestId("mock-files-list")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Graph View" }));
    expect(screen.getByTestId("mock-graph-canvas")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "List View" }));
    expect(screen.getByTestId("mock-files-list")).toBeTruthy();

    // Open and close Upload popup
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(screen.getByTestId("mock-upload-area")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close Upload" }));
    expect(screen.queryByTestId("mock-upload-area")).toBeNull();
  });

  it("toggles New Note editor, handles preview panel actions, and deletes selected files", async () => {
    const deleteSpy = vi.fn().mockResolvedValue(undefined);
    useFileStore.setState({
      selectedFiles: new Set(["file-1"]),
      deleteFiles: deleteSpy,
      previewedFile: {
        id: "file-1",
        creator_id: "u1",
        name: "Expo Notes.txt",
        type: "txt",
        description: "Summary",
        file_id: "k1",
        createdAt: "2026-11-20T12:00:00.000Z",
        creator_email: "test@example.com",
      },
    });

    render(<Dashboard />);

    // Open and close New Note editor
    fireEvent.click(screen.getAllByRole("button", { name: "New Note" })[0]);
    expect(useFileStore.getState().layoutState).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Close Editor" }));
    expect(useFileStore.getState().layoutState).toBe(0);

    // Preview panel actions: Open in Graph & Close preview
    fireEvent.click(screen.getByRole("button", { name: /Open in Graph/i }));
    expect(useFileStore.getState().viewMode).toBe("graph");
    expect(useFileStore.getState().graphFocusNodeId).toBe("file-1");

    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    expect(useFileStore.getState().layoutState).toBe(0);

    // DeleteButton triggers deleteFiles when files are selected
    const deleteBtn = screen.getByRole("button", { name: "1" });
    fireEvent.click(deleteBtn);
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("renames the previewed file from the side peek header", async () => {
    const renameSpy = vi.fn().mockResolvedValue(true);
    useFileStore.setState({
      renameFile: renameSpy,
      previewedFile: {
        id: "file-1",
        creator_id: "u1",
        name: "Expo Notes.txt",
        type: "txt",
        description: "Summary",
        file_id: "k1",
        createdAt: "2026-11-20T12:00:00.000Z",
        creator_email: "test@example.com",
      },
    });
  
    render(<Dashboard />);
  
    fireEvent.click(screen.getByRole("button", { name: /Rename Expo Notes/i }));
    const input = screen.getByRole("textbox", { name: /Rename Expo Notes/i });
    fireEvent.change(input, { target: { value: "Updated Expo Notes" } });
    fireEvent.keyDown(input, { key: "Enter" });
  
    await waitFor(() => {
      expect(renameSpy).toHaveBeenCalledWith("file-1", "Updated Expo Notes");
    });
  });
});