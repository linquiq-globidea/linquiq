import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { db } from "@/db";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/db", () => ({
  db: {
    collection: vi.fn((name: string) => `mock_${name}`),
    query: vi.fn(),
  },
}));

type QueryResult = Awaited<ReturnType<typeof db.query>>;

const makeParams = (file_id: string) => ({
  params: Promise.resolve({ file_id }),
});

describe("GET /api/files/[file_id]/suggested", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/files/file-1/suggested");
    const res = await GET(req, makeParams("file-1"));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: "Unauthorized" });
    expect(db.query).not.toHaveBeenCalled();
  });

  it("returns 200 with ranked semantic suggestions", async () => {
    const mockSuggestions = [
      { id: "file-2", name: "Vendor Contacts.pdf", type: "pdf", score: 0.94 },
      { id: "file-3", name: "Follow-up Notes.txt", type: "txt", score: 0.78 },
    ];

    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue(mockSuggestions),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/file-1/suggested");
    const res = await GET(req, makeParams("file-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ suggestions: mockSuggestions });
  });

  it("returns an empty suggestions array when no similar unlinked files exist", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue([]),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/file-1/suggested");
    const res = await GET(req, makeParams("file-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ suggestions: [] });
  });

  it("scopes the AQL query to the authenticated user and target file_id", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue([]),
    } as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/target-uuid-99/suggested");
    await GET(req, makeParams("target-uuid-99"));

    expect(db.collection).toHaveBeenCalledWith("entries");
    expect(db.collection).toHaveBeenCalledWith("links");
    expect(db.query).toHaveBeenCalledTimes(1);

    const serializedCall = JSON.stringify(vi.mocked(db.query).mock.calls[0]);
    expect(serializedCall).toContain("mock_user_123");
    expect(serializedCall).toContain("target-uuid-99");
  });

  it("returns 500 when the database query throws", async () => {
    vi.mocked(db.query).mockRejectedValueOnce(new Error("ArangoDB unreachable"));

    const req = new NextRequest("http://localhost:3000/api/files/file-1/suggested");
    const res = await GET(req, makeParams("file-1"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ message: "Failed to fetch suggestions" });
  });
});