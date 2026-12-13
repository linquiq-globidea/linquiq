// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GraphCanvas, type GraphLink, type GraphNode } from "./index";
import { useFileStore } from "../State Manager/appManager";

type StubForceGraphProps = {
  graphData: { nodes: GraphNode[]; links: GraphLink[] };
  nodeColor?: (node: GraphNode) => string;
  linkColor?: (link: GraphLink) => string;
  onNodeClick?: (node: GraphNode) => void;
  onLinkClick?: (link: GraphLink) => void;
  onNodeRightClick?: (node: GraphNode) => void;
  onLinkRightClick?: (link: GraphLink) => void;
};

vi.mock("next/dynamic", () => ({
  default: () => {
    const MockForceGraph = ({
      graphData,
      nodeColor,
      linkColor,
      onNodeClick,
      onLinkClick,
    }: StubForceGraphProps) => (
      <div data-testid="mock-force-graph">
        {graphData.nodes.map((node) => (
          <button
            key={node.id}
            type="button"
            data-testid={`node-${node.id}`}
            data-color={nodeColor?.(node)}
            onClick={() => onNodeClick?.(node)}
          >
            {node.name}
          </button>
        ))}
        {graphData.links.map((link) => (
          <button
            key={link.id}
            type="button"
            data-testid={`link-${link.id}`}
            data-color={linkColor?.(link)}
            onClick={() => onLinkClick?.(link)}
          >
            {link.relationship}
          </button>
        ))}
      </div>
    );
    return MockForceGraph;
  },
}));

const mockGraphPayload = {
  data: {
    nodes: [
      {
        id: "n1",
        name: "Expo Notes.txt",
        type: "txt",
        createdAt: "2026-11-20T12:00:00.000Z",
        creator_email: "test@example.com",
      },
      {
        id: "n2",
        name: "Memo.webm",
        type: "webm",
        createdAt: "2026-11-20T12:05:00.000Z",
        creator_email: "test@example.com",
      },
    ],
    links: [{ id: "e1", source: "n1", target: "n2", relationship: "RELATED_TO" }],
  },
};

const mockClustersPayload = {
  data: {
    clusters: [
      {
        clusterId: "n1",
        centroidName: "Expo Cluster",
        clusterType: "linq_bundle",
        createdAt: "2026-11-20T12:00:00.000Z",
        memberCount: 2,
        memberIds: ["n1", "n2"],
        typeBreakdown: [{ type: "txt", count: 1 }],
      },
    ],
    unlinkedCount: 0,
    unlinkedMembers: [],
  },
};

describe("GraphCanvas", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useFileStore.setState({
      graphFocusNodeId: null,
      searchQuery: "",
      searchResults: null,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("clusters=true")) {
        return new Response(JSON.stringify(mockClustersPayload), { status: 200 });
      }
      if (url.endsWith("/api/graph") && method === "GET") {
        return new Response(JSON.stringify(mockGraphPayload), { status: 200 });
      }
      if (url.endsWith("/api/graph") && (method === "POST" || method === "PATCH" || method === "DELETE")) {
        return new Response(JSON.stringify({ okay: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
  });

  afterEach(() => {
    cleanup();
    useFileStore.setState({
      graphFocusNodeId: null,
      searchQuery: "",
      searchResults: null,
    });
  });

  it("loads graph nodes, filters by media type, and toggles Cluster Observer", async () => {
    render(<GraphCanvas />);

    expect(await screen.findByTestId("node-n1")).toBeTruthy();
    expect(screen.getByTestId("node-n2")).toBeTruthy();

    // Toggle Recording filter off
    fireEvent.click(screen.getByRole("button", { name: "Recording" }));
    expect(screen.queryByTestId("node-n2")).toBeNull();
    expect(screen.getByTestId("node-n1")).toBeTruthy();

    // Open Cluster Observer
    fireEvent.click(screen.getByRole("button", { name: "Observe Clusters (AQL)" }));
    expect(await screen.findByText("Observed Graph Clusters (1)")).toBeTruthy();
    expect(screen.getByText("Expo Cluster")).toBeTruthy();
  });

  it("focuses a node, creates a new edge, and edits/deletes an existing edge", async () => {
    render(<GraphCanvas />);

    // Focus node n1
    const nodeBtn = await screen.findByTestId("node-n1");
    fireEvent.click(nodeBtn);
    expect(screen.getByText("Relationships (1)")).toBeTruthy();

    // Create edge from inspector
    const select = screen.getByDisplayValue("Select target entry...");
    fireEvent.change(select, { target: { value: "n2" } });
    fireEvent.click(screen.getByRole("button", { name: "Link" }));

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/graph",
        expect.objectContaining({ method: "POST" })
      );
    });

    // Click edge to open Edge Editor
    fireEvent.click(screen.getByTestId("link-e1"));
    expect(screen.getByText("Edit Edge Relationship")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "REFERENCES" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/graph",
        expect.objectContaining({ method: "PATCH" })
      );
    });

    // Delete edge
    fireEvent.click(screen.getByRole("button", { name: "Delete Relationship Edge" }));
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/graph",
        expect.objectContaining({ method: "DELETE" })
      );
    });
  });

  it("updates the local graph search input value", async () => {
    render(<GraphCanvas />);

    expect(await screen.findByTestId("node-n1")).toBeTruthy();

    const searchInput = screen.getByRole("searchbox", { name: "Search graph" }) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Expo" } });

    expect(searchInput.value).toBe("Expo");
  });

  it("filters and lists matching nodes when storeSearchQuery is set in useFileStore", async () => {
    render(<GraphCanvas />);

    expect(await screen.findByTestId("node-n1")).toBeTruthy();
    expect(screen.getByTestId("node-n2")).toBeTruthy();

    useFileStore.setState({ searchQuery: "Expo", searchResults: null });

    expect(await screen.findByText("1 match")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Expo Notes\.txt/i })).toBeTruthy();
    expect(screen.getByTestId("node-n1").dataset.color).toBe("#fbbf24");
    expect(screen.getByTestId("node-n2").dataset.color).not.toBe("#fbbf24");

    // Non-matching query shows empty state
    useFileStore.setState({ searchQuery: "nonexistent-xyz", searchResults: null });
    expect(await screen.findByText("0 matches")).toBeTruthy();
    expect(screen.getByText("No matching nodes in graph.")).toBeTruthy();
  });

  it("focuses a matching node and opens its relationships when clicked in search results", async () => {
    render(<GraphCanvas />);

    expect(await screen.findByTestId("node-n2")).toBeTruthy();

    useFileStore.setState({ searchQuery: "Memo", searchResults: null });

    const matchButton = await screen.findByRole("button", { name: /Memo\.webm/i });
    fireEvent.click(matchButton);

    expect(screen.getByText("Relationships (1)")).toBeTruthy();
  });

  it("includes storeSearchResults from useFileStore and highlights matched nodes/links", async () => {
    useFileStore.setState({
      graphFocusNodeId: null,
      searchQuery: "store-hit",
      searchResults: [
        {
          file: {
            id: "n2",
            creator_id: "u1",
            name: "Memo.webm",
            type: "webm",
            description: null,
            file_id: null,
            createdAt: "2026-11-20T12:05:00.000Z",
            creator_email: "test@example.com",
          },
          matchedIn: "name",
          snippet: null,
        },
      ],
    });

    render(<GraphCanvas />);

    expect(await screen.findByTestId("node-n2")).toBeTruthy();
    expect(screen.getByText("1 match")).toBeTruthy();
    expect(screen.getByTestId("node-n2").dataset.color).toBe("#fbbf24");
    expect(screen.getByTestId("node-n1").dataset.color).not.toBe("#fbbf24");
    expect(screen.getByTestId("link-e1").dataset.color).toBe("#fbbf24");
  });
});