// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FilesList } from "./index";
import { FileListFilterProvider } from "./fileListFilterContext";
import { DashboardFilterButton } from "./DashboardFilterButton";
import { DashboardSearchField } from "./DashboardSearchField";
import { useFileStore } from "../State Manager/appManager";

const mockFiles = [
  {
    id: "f1",
    creator_id: "u1",
    name: "Expo Notes.txt",
    type: "txt",
    description: "Graph notes",
    file_id: "k1",
    createdAt: new Date().toISOString(),
    creator_email: "test@example.com",
  },
  {
    id: "f2",
    creator_id: "u1",
    name: "Memo.webm",
    type: "webm",
    description: null,
    file_id: "k2",
    createdAt: "2025-01-01T00:00:00.000Z",
    creator_email: "test@example.com",
  },
];

describe("FilesList + Filters + Search", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      files: new Map(),
      selectedFiles: new Set(),
      searchQuery: "",
      searchResults: null,
      searchLoading: false,
      qaAnswer: null,
      qaSources: [],
      qaStatus: null,
      initLlmWorker: vi.fn(),
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: mockFiles }), { status: 200 })
    );  
    
    vi.mock("@/lib/server/Linq/createLinq", () => ({
      default: vi.fn().mockResolvedValue({ linq: null, bundle: null, links: [] }),
    }));
    
    vi.mock("@/lib/server/embeddings", () => ({
      EmbeddingsPipeline: {
        getEmbedding: vi.fn().mockResolvedValue(null),
      },
    }));
    
  });

  afterEach(() => {
    cleanup();
  });

  it("loads files, filters by type/time, toggles sort order, and renders GraphRAG answers", async () => {
    render(
      <FileListFilterProvider>
        <DashboardSearchField />
        <DashboardFilterButton />
        <FilesList />
      </FileListFilterProvider>
    );

    expect(await screen.findByText("Expo Notes")).toBeTruthy();
    expect(screen.getByText("Memo.webm")).toBeTruthy();

    // Filter to Recording only
    fireEvent.click(screen.getByRole("button", { name: "Open filters" }));
    fireEvent.click(screen.getByLabelText("Recording"));
    expect(screen.queryByText("Expo Notes")).toBeNull();
    expect(screen.getByText("Memo.webm")).toBeTruthy();

    // Clear filters
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Expo Notes")).toBeTruthy();

    // Toggle sort order
    fireEvent.click(screen.getByText("When:"));

    // Render GraphRAG answer & source button
    useFileStore.setState({
      qaAnswer: "Edge AI was the main topic.",
      qaSources: [mockFiles[0]],
    });

    await waitFor(() => {
      expect(screen.getByText("Edge AI was the main topic.")).toBeTruthy();
      expect(screen.getByRole("button", { name: /\[1\] Expo Notes/i })).toBeTruthy();
    });
  });
});