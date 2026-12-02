// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TextEditor } from "./index";
import { useFileStore } from "@/app/components/State Manager/appManager";

const mockEditor = {
  getHTML: vi.fn(() => "<p>Updated expo notes</p>"),
  getText: vi.fn(() => "Updated expo notes"),
  commands: {
    clearContent: vi.fn(),
    setContent: vi.fn(),
  },
};

vi.mock("@tiptap/react", () => ({
  useEditor: vi.fn(() => mockEditor),
  EditorContent: () => <div data-testid="mock-editor-content" />,
}));

vi.mock("@/lib/safeLog", () => ({
  logSafeError: vi.fn(),
}));

class MockDataTransfer {
  private list: File[] = [];
  items = {
    add: (file: File) => {
      this.list.push(file);
    },
  };
  get files(): FileList {
    return this.list as unknown as FileList;
  }
}

describe("TextEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("DataTransfer", MockDataTransfer);
    useFileStore.setState({
      editingFile: undefined,
      layoutState: 2,
      uploadFiles: vi.fn().mockResolvedValue(undefined),
      updateTextFile: vi.fn().mockResolvedValue(true),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it("creates and uploads a new note with a sanitized title", async () => {
    const uploadSpy = vi.fn().mockResolvedValue(undefined);
    useFileStore.setState({ uploadFiles: uploadSpy });

    render(<TextEditor />);

    fireEvent.change(screen.getByLabelText("Note title"), {
      target: { value: "Keynote/Notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledTimes(1);
    });
    expect(mockEditor.commands.clearContent).toHaveBeenCalled();
  });

  it("loads existing note content and saves changes via updateTextFile", async () => {
    const updateSpy = vi.fn().mockResolvedValue(true);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Plain text line 1\nLine 2", { status: 200 })
    );

    useFileStore.setState({
      updateTextFile: updateSpy,
      editingFile: {
        id: "note-1",
        creator_id: "u1",
        name: "Expo.txt",
        type: "txt",
        description: "Plain text",
        file_id: "k1",
        createdAt: "2026-11-20T12:00:00.000Z",
        creator_email: "test@example.com",
      },
    });

    render(<TextEditor />);

    await waitFor(() => {
      expect(mockEditor.commands.setContent).toHaveBeenCalledWith(
        "<p>Plain text line 1<br />Line 2</p>"
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("note-1", "<p>Updated expo notes</p>", "Expo");
    });
    expect(useFileStore.getState().editingFile).toBeUndefined();
    expect(useFileStore.getState().layoutState).toBe(0);
  });
});