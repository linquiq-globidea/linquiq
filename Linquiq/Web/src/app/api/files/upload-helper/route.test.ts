import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { genPresignedUrl } from "@/lib/server/s3/module.genPresignedUrl";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/s3/module.genPresignedUrl", () => ({
  genPresignedUrl: vi.fn().mockResolvedValue("https://s3.example.com/presigned-put"),
}));

vi.mock("@/lib/safeLog", () => ({
  logSafeError: vi.fn(),
}));

describe("POST /api/files/upload-helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: JSON.stringify({ files: [] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid JSON body", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: "{not-json",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Invalid JSON body");
  });

  it("returns 400 when files array is empty", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: JSON.stringify({ files: [] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 for disallowed file metadata", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: JSON.stringify({
        files: [{ fileName: "malware.exe", contentType: "application/x-msdownload", contentLength: 100 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 200 with presigned URLs and keys for valid files", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: JSON.stringify({
        files: [{ fileName: "notes.txt", contentType: "text/plain", contentLength: 128 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.okay).toBe(true);
    expect(json.urls).toEqual(["https://s3.example.com/presigned-put"]);
    expect(json.keys).toHaveLength(1);
    expect(json.contentTypes).toEqual(["text/plain"]);
    expect(json.contentLengths).toEqual([128]);
    expect(genPresignedUrl).toHaveBeenCalledTimes(1);
  });

  it("returns 500 when presign generation throws", async () => {
    vi.mocked(genPresignedUrl).mockRejectedValueOnce(new Error("S3 down"));
    const req = new NextRequest("http://localhost:3000/api/files/upload-helper", {
      method: "POST",
      body: JSON.stringify({
        files: [{ fileName: "notes.txt", contentType: "text/plain", contentLength: 128 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
  });
});