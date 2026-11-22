import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { db } from "@/db";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/db", () => ({
  db: {
    collection: vi.fn().mockReturnValue("mock_collection"),
    query: vi.fn(),
  },
}));

type QueryResult = Awaited<ReturnType<typeof db.query>>;

describe("/api/graph", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns empty nodes and links when user has no entries", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue([]),
    } as unknown as QueryResult);

    const res = await GET(new NextRequest("http://localhost:3000/api/graph"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { nodes: [], links: [] } });
  });

  it("GET strips 'entries/' prefix from edge source and target IDs", async () => {
    vi.mocked(db.query)
      .mockResolvedValueOnce({
        all: vi.fn().mockResolvedValue([
          { id: "n1", name: "Note 1", type: "txt", description: null, file_id: null, createdAt: "", creator_email: "" },
          { id: "n2", name: "Note 2", type: "txt", description: null, file_id: null, createdAt: "", creator_email: "" },
        ]),
      } as unknown as QueryResult)
      .mockResolvedValueOnce({
        all: vi.fn().mockResolvedValue([
          { id: "e1", from: "entries/n1", to: "entries/n2", relationship: "RELATED_TO" },
        ]),
      } as unknown as QueryResult);

    const res = await GET(new NextRequest("http://localhost:3000/api/graph"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.links).toEqual([
      { id: "e1", source: "n1", target: "n2", relationship: "RELATED_TO" },
    ]);
  });

  it("POST rejects self-loops with 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/graph", {
      method: "POST",
      body: JSON.stringify({ from_id: "n1", to_id: "n1" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("POST returns 403 if user does not own both endpoints", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      next: vi.fn().mockResolvedValue(1),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/graph", {
      method: "POST",
      body: JSON.stringify({ from_id: "n1", to_id: "n2", relationship: "REFERENCES" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("PATCH returns 400 for empty node name", async () => {
    const req = new NextRequest("http://localhost:3000/api/graph", {
      method: "PATCH",
      body: JSON.stringify({ type: "node", id: "n1", name: "   " }),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(400);
  });

  it("DELETE returns 200 and removes the edge", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({} as unknown as QueryResult);
    const req = new NextRequest("http://localhost:3000/api/graph", {
      method: "DELETE",
      body: JSON.stringify({ edge_id: "edge-1" }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ okay: true });
  });

  it("GET ?clusters=true returns observed AQL clusters and unlinked members", async () => {
    const clusterPayload = {
      clusters: [{ clusterId: "linq-1", centroidName: "Expo", memberCount: 2 }],
      unlinkedCount: 1,
      unlinkedMembers: [{ id: "n3", name: "Orphan.txt", type: "txt" }],
    };
    vi.mocked(db.query).mockResolvedValueOnce({
      next: vi.fn().mockResolvedValue(clusterPayload),
    } as unknown as QueryResult);

    const res = await GET(new NextRequest("http://localhost:3000/api/graph?clusters=true"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: clusterPayload });
  });

  it("GET ?rootKey=... performs 1-2 hop traversal from the root node", async () => {
    const traversalPayload = {
      root: { id: "n1", name: "Root.txt", type: "txt" },
      neighbors: [{ vertex: { id: "n2", name: "Neighbor.txt", type: "txt" }, hop: 1 }],
    };
    vi.mocked(db.query).mockResolvedValueOnce({
      next: vi.fn().mockResolvedValue(traversalPayload),
    } as unknown as QueryResult);

    const res = await GET(new NextRequest("http://localhost:3000/api/graph?rootKey=n1&depth=2"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: traversalPayload });
  });

  it("POST creates/upserts an edge when user owns both endpoints", async () => {
    vi.mocked(db.query)
      .mockResolvedValueOnce({ next: vi.fn().mockResolvedValue(2) } as unknown as QueryResult)
      .mockResolvedValueOnce({
        next: vi.fn().mockResolvedValue({ _key: "e1", from_id: "n1", to_id: "n2", relationship: "REFERENCES" }),
      } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/graph", {
      method: "POST",
      body: JSON.stringify({ from_id: "n1", to_id: "n2", relationship: "REFERENCES" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect((await res.json()).okay).toBe(true);
  });

  it("PATCH updates node name and edge relationship labels", async () => {
    vi.mocked(db.query).mockResolvedValue({} as unknown as QueryResult);

    const nodeRes = await PATCH(
      new NextRequest("http://localhost:3000/api/graph", {
        method: "PATCH",
        body: JSON.stringify({ type: "node", id: "n1", name: "Renamed Node" }),
      })
    );
    expect(nodeRes.status).toBe(200);

    const edgeRes = await PATCH(
      new NextRequest("http://localhost:3000/api/graph", {
        method: "PATCH",
        body: JSON.stringify({ type: "edge", id: "e1", relationship: "FOLLOW_UP" }),
      })
    );
    expect(edgeRes.status).toBe(200);
    expect(db.query).toHaveBeenCalledTimes(2);
  });
});