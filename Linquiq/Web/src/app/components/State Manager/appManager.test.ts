import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFileStore, type File as AppFile } from "./appManager";

vi.mock("@/lib/safeLog", () => ({
  idForLog: vi.fn((id: string) => id),
  logSafeError: vi.fn(),
}));

const sampleNote: AppFile = {
  id: "file-1",
  creator_id: "user-1",
  name: "Expo Notes.txt",
  type: "txt",
  description: "Initial notes",
  file_id: "s3-key-1",
  createdAt: "2026-11-20T12:00:00.000Z",
  creator_email: "test@example.com",
};

const sampleLinq: AppFile = {
  id: "linq-1",
  creator_id: "user-1",
  name: "Conference Bundle",
  type: "linq",
  description: null,
  file_id: null,
  createdAt: "2026-11-20T13:00:00.000Z",
  creator_email: "test@example.com",
};

describe("useFileStore (appManager)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      layoutState: 0,
      files: new Map(),
      loading: false,
      selectedFiles: new Set(),
      previewedFile: undefined,
      error: null,
      searchQuery: "",
      searchResults: null,
      searchLoading: false,
      actionLoading: false,
      actionLabel: "",
      qaAnswer: null,
      qaSources: [],
      qaStatus: null,
      llmWorkerReady: false,
      editingFile: undefined,
      viewMode: "list",
      graphFocusNodeId: null,
    });
  });

  it("manages files, layout, selection, and view mode state", () => {
    const store = useFileStore.getState();

    store.SetFiles([sampleNote]);
    expect(useFileStore.getState().files.size).toBe(1);

    store.UpdateFiles([sampleLinq]);
    expect(useFileStore.getState().files.size).toBe(2);

    store.SelectFile("file-1", true);
    expect(useFileStore.getState().selectedFiles.has("file-1")).toBe(true);

    store.SetSelectionForIds(["file-1", "linq-1"], true);
    expect(useFileStore.getState().selectedFiles.size).toBe(2);

    store.SetSelectionForIds(["file-1"], false);
    expect(useFileStore.getState().selectedFiles.has("file-1")).toBe(false);

    store.ClearSelection();
    expect(useFileStore.getState().selectedFiles.size).toBe(0);

    store.SetLayoutState(1);
    store.SetPreviewedFile(sampleNote);
    store.SetEditingFile(sampleNote);
    store.SetActionLoading(true, "Saving...");
    store.openInGraph("file-1");

    const state = useFileStore.getState();
    expect(state.layoutState).toBe(1);
    expect(state.previewedFile?.id).toBe("file-1");
    expect(state.editingFile?.id).toBe("file-1");
    expect(state.actionLoading).toBe(true);
    expect(state.actionLabel).toBe("Saving...");
    expect(state.viewMode).toBe("graph");
    expect(state.graphFocusNodeId).toBe("file-1");
  });

  it("renameFile preserves extension for non-Linq files and updates store + preview", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ okay: true, name: "Keynote.txt" }), { status: 200 })
    );

    useFileStore.getState().SetFiles([sampleNote]);
    useFileStore.getState().SetPreviewedFile(sampleNote);

    const ok = await useFileStore.getState().renameFile("file-1", "Keynote");
    expect(ok).toBe(true);

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ name: "Keynote.txt" });
    expect(useFileStore.getState().files.get("file-1")?.name).toBe("Keynote.txt");
    expect(useFileStore.getState().previewedFile?.name).toBe("Keynote.txt");
  });

  it("renameFile returns false on empty name or server error", async () => {
    useFileStore.getState().SetFiles([sampleNote]);
    expect(await useFileStore.getState().renameFile("file-1", "   ")).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 })
    );

    const ok = await useFileStore.getState().renameFile("file-1", "New Name");
    expect(ok).toBe(false);
    expect(useFileStore.getState().error).toBe("Forbidden");
  });

  it("updateTextFile sends PATCH with content and sanitized name", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ okay: true, name: "Revised-Title.txt", description: "Updated body" }),
        { status: 200 }
      )
    );

    useFileStore.getState().SetFiles([sampleNote]);
    const ok = await useFileStore
      .getState()
      .updateTextFile("file-1", "<p>Updated body</p>", "Revised/Title");

    expect(ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      content: "<p>Updated body</p>",
      name: "Revised-Title.txt",
    });
    expect(useFileStore.getState().files.get("file-1")?.description).toBe("Updated body");
  });

  it("deleteFiles removes only successfully deleted files and clears selection", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ okay: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Failed" }), { status: 500 }));

    useFileStore.getState().SetFiles([sampleNote, sampleLinq]);
    useFileStore.getState().SetSelectionForIds(["file-1", "linq-1"], true);

    await useFileStore.getState().deleteFiles();

    const state = useFileStore.getState();
    expect(state.files.has("file-1")).toBe(false);
    expect(state.files.has("linq-1")).toBe(true);
    expect(state.selectedFiles.size).toBe(0);
  });

  it("askQuestion handles empty context and fetch failures", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ contextBlock: null, sources: [] }), { status: 200 })
    );

    await useFileStore.getState().askQuestion("What did we discuss?");
    expect(useFileStore.getState().qaAnswer).toBe("No relevant files or connections found.");
    expect(useFileStore.getState().qaStatus).toBeNull();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Server error" }), { status: 500 })
    );

    await useFileStore.getState().askQuestion("Another question?");
    expect(useFileStore.getState().qaAnswer).toBe("Error processing request.");
  });
});