import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { db } from "@/db";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";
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

vi.mock("@/lib/server/embeddings", () => ({
  EmbeddingsPipeline: {
    generateVector: vi.fn().mockResolvedValue(new Array(384).fill(0.1)),
  },
}));

type QueryResult = Awaited<ReturnType<typeof db.query>>;

describe("POST /api/files/ask", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost:3000/api/files/ask", {
      method: "POST",
      body: JSON.stringify({ question: "What happened?" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("returns 400 when question is missing", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/ask", {
      method: "POST",
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Missing question");
  });

  it("returns 500 when embedding generation fails", async () => {
    vi.mocked(EmbeddingsPipeline.generateVector).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost:3000/api/files/ask", {
      method: "POST",
      body: JSON.stringify({ question: "Who spoke at the expo?" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("returns null contextBlock and empty sources when no docs match", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue([]),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/ask", {
      method: "POST",
      body: JSON.stringify({ question: "Any robotics notes?" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ contextBlock: null, sources: [] });
  });

  it("formats retrieved docs and 1-hop connections into contextBlock", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue([
        {
          id: "doc-1",
          name: "Keynote.txt",
          type: "txt",
          text: "Discussed edge AI.",
          connections: [
            {
              relation: "RELATED_TO",
              nodeName: "Badge.png",
              nodeType: "png",
              nodeText: "Jane Doe, CTO",
            },
          ],
        },
      ]),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/ask", {
      method: "POST",
      body: JSON.stringify({ question: "What was discussed in the keynote?" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(EmbeddingsPipeline.generateVector).toHaveBeenCalledWith(
      "What was discussed in the keynote?",
      true
    );
    expect(json.contextBlock).toBe("- Discussed edge AI.\n  - Jane Doe, CTO\n");
    expect(json.sources).toEqual([{ id: "doc-1", name: "Keynote.txt", type: "txt" }]);
  });
});