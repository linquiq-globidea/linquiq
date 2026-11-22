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

describe("GET /api/files", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/files"));
    expect(res.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("returns 200 with the user's files", async () => {
    const mockRows = [{ id: "f1", name: "Expo.txt", type: "txt", bundledFileIds: [] }];
    vi.mocked(db.query).mockResolvedValueOnce({
      all: vi.fn().mockResolvedValue(mockRows),
    } as unknown as QueryResult);

    const res = await GET(new NextRequest("http://localhost:3000/api/files"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: mockRows });
  });

  it("returns 500 when the database throws", async () => {
    vi.mocked(db.query).mockRejectedValueOnce(new Error("DB offline"));
    const res = await GET(new NextRequest("http://localhost:3000/api/files"));
    expect(res.status).toBe(500);
  });
});