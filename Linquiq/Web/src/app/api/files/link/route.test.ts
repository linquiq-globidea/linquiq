import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST, DELETE } from "./route";
import { db } from "@/db";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { isFileOwner } from "@/lib/server/getFileOwnership";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/getFileOwnership", () => ({
  isFileOwner: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/db", () => ({
  db: {
    collection: vi.fn().mockReturnValue("mock_collection"),
    query: vi.fn(),
  },
}));

type QueryResult = Awaited<ReturnType<typeof db.query>>;

describe("/api/files/link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST returns 400 when links is not an array", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/link", {
      method: "POST",
      body: JSON.stringify({ links: "invalid" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("POST returns 403 if user does not own one of the files", async () => {
    vi.mocked(isFileOwner).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const req = new NextRequest("http://localhost:3000/api/files/link", {
      method: "POST",
      body: JSON.stringify({
        links: [{ file_from: "a", file_to: "b", relationship: "RELATED_TO" }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("POST inserts a new link when no duplicate or cycle exists", async () => {
    vi.mocked(db.query)
      .mockResolvedValueOnce({ next: vi.fn().mockResolvedValue(undefined) } as unknown as QueryResult) // existing check
      .mockResolvedValueOnce({ next: vi.fn().mockResolvedValue(undefined) } as unknown as QueryResult) // cycle check
      .mockResolvedValueOnce({} as unknown as QueryResult); // insert

    const req = new NextRequest("http://localhost:3000/api/files/link", {
      method: "POST",
      body: JSON.stringify({
        links: [{ file_from: "a", file_to: "b", relationship: "TRANSCRIPT_OF" }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  it("POST skips insertion if a cycle would be created", async () => {
    vi.mocked(db.query)
      .mockResolvedValueOnce({ next: vi.fn().mockResolvedValue(undefined) } as unknown as QueryResult) // existing check
      .mockResolvedValueOnce({ next: vi.fn().mockResolvedValue(1) } as unknown as QueryResult); // cycle detected

    const req = new NextRequest("http://localhost:3000/api/files/link", {
      method: "POST",
      body: JSON.stringify({
        links: [{ file_from: "a", file_to: "b" }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it("DELETE removes the specified link", async () => {
    vi.mocked(db.query).mockResolvedValueOnce({} as unknown as QueryResult);

    const req = new NextRequest("http://localhost:3000/api/files/link", {
      method: "DELETE",
      body: JSON.stringify({ links: [{ file_from: "a", file_to: "b" }] }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});