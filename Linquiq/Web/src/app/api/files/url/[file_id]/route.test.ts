import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { getFileDataForUser } from "@/lib/server/getFileData";
import { genPresignedUrl } from "@/lib/server/s3/module.genPresignedUrl";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/getFileData", () => ({
  getFileDataForUser: vi.fn(),
}));

vi.mock("@/lib/server/s3/module.genPresignedUrl", () => ({
  genPresignedUrl: vi.fn().mockResolvedValue("https://s3.example.com/signed-get"),
}));

vi.mock("@/lib/safeLog", () => ({
  logSafeError: vi.fn(),
}));

const params = { params: Promise.resolve({ file_id: "file-1" }) };

describe("GET /api/files/url/[file_id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/files/url/file-1"), params);
    expect(res.status).toBe(401);
  });

  it("returns 404 when file is not found or not owned", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/files/url/file-1"), params);
    expect(res.status).toBe(404);
  });

  it("returns 200 with a presigned GET URL", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Notes.txt",
      type: "txt",
    });

    const res = await GET(new NextRequest("http://localhost:3000/api/files/url/file-1"), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://s3.example.com/signed-get" });
    expect(genPresignedUrl).toHaveBeenCalledWith({
      profile_id: "mock_user_123",
      key: "s3-key-1",
      method: "GET",
      expirationInSec: 300,
    });
  });

  it("returns 500 when presign generation throws", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Notes.txt",
      type: "txt",
    });
    vi.mocked(genPresignedUrl).mockRejectedValueOnce(new Error("S3 error"));

    const res = await GET(new NextRequest("http://localhost:3000/api/files/url/file-1"), params);
    expect(res.status).toBe(500);
  });
});