import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { POST } from "./route";
import { s3Client } from "@/lib/server/s3/module.s3client";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { createFile } from "@/lib/server/createFile";
import { assertCanAddFiles, QuotaExceededError } from "@/lib/server/userQuota";
import { EntryIdConflictError } from "@/lib/server/entryIdConflict";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/s3/module.s3client", () => ({
  s3Client: { send: vi.fn() },
  bucketName: "test-bucket",
}));

vi.mock("@/lib/server/createFile", () => ({
  createFile: vi.fn().mockResolvedValue([
    { id: "created-1", name: "notes.txt", type: "txt", file_id: "key-1" },
  ]),
}));

vi.mock("@/lib/server/userQuota", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/userQuota")>();
  return {
    ...actual,
    assertCanAddFiles: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("@/lib/safeLog", () => ({
  logSafeError: vi.fn(),
  logSafeWarn: vi.fn(),
}));

describe("POST /api/files/verify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["k1"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when keys and fileNames lengths differ", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["k1", "k2"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 and cleans up orphan S3 object for invalid file name", async () => {
    vi.mocked(s3Client.send).mockResolvedValueOnce({} as never);
    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["bad-key"], fileNames: ["virus.exe"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(s3Client.send).toHaveBeenCalledWith(expect.any(DeleteObjectCommand));
  });

  it("returns 404 when uploaded object is missing from S3", async () => {
    vi.mocked(s3Client.send).mockRejectedValueOnce(new Error("NotFound"));
    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["missing-key"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(404);
  });

  it("returns 201 and extracts text for valid uploaded .txt file", async () => {
    vi.mocked(s3Client.send).mockImplementation(async (cmd) => {
      if (cmd instanceof HeadObjectCommand) {
        return { ContentLength: 24, ContentType: "text/plain" } as never;
      }
      if (cmd instanceof GetObjectCommand) {
        return {
          Body: {
            transformToByteArray: async () => new TextEncoder().encode("Hello Expo 2026!"),
            transformToString: async () => "<p>Hello Expo 2026!</p>",
          },
        } as never;
      }
      return {} as never;
    });

    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["key-1"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    const json = await res.json();
    expect(json.okay).toBe(true);
    expect(json.data).toHaveLength(1);
    expect(assertCanAddFiles).toHaveBeenCalledWith("mock_user_123", 1, 24);
    expect(createFile).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          name: "notes.txt",
          type: "txt",
          file_id: "key-1",
          description: " Hello Expo 2026! ",
        }),
      ],
      "mock_user_123"
    );
  });

  it("returns 429 and deletes orphan S3 object when quota is exceeded", async () => {
    vi.mocked(s3Client.send).mockImplementation(async (cmd) => {
      if (cmd instanceof HeadObjectCommand) {
        return { ContentLength: 100, ContentType: "text/plain" } as never;
      }
      if (cmd instanceof GetObjectCommand) {
        return {
          Body: {
            transformToByteArray: async () => new TextEncoder().encode("hello"),
            transformToString: async () => "hello",
          },
        } as never;
      }
      return {} as never;
    });
    vi.mocked(assertCanAddFiles).mockRejectedValueOnce(new QuotaExceededError("storage"));

    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["key-1"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(s3Client.send).toHaveBeenCalledWith(expect.any(DeleteObjectCommand));
  });

  it("returns 409 on EntryIdConflictError", async () => {
    vi.mocked(s3Client.send).mockImplementation(async (cmd) => {
      if (cmd instanceof HeadObjectCommand) {
        return { ContentLength: 10, ContentType: "text/plain" } as never;
      }
      if (cmd instanceof GetObjectCommand) {
        return {
          Body: {
            transformToByteArray: async () => new TextEncoder().encode("hi"),
            transformToString: async () => "hi",
          },
        } as never;
      }
      return {} as never;
    });
    vi.mocked(createFile).mockRejectedValueOnce(new EntryIdConflictError());

    const req = new NextRequest("http://localhost:3000/api/files/verify", {
      method: "POST",
      body: JSON.stringify({ keys: ["key-1"], fileNames: ["notes.txt"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);
  });
});