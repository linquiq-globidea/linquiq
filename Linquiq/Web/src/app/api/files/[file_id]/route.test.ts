import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH, DELETE } from "./route";
import { db } from "@/db";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { getFileDataForUser } from "@/lib/server/getFileData";
import { getFileUrl } from "@/lib/server/getFileUrl";
import { deleteFile } from "@/lib/server/deleteFile";
import { s3Client } from "@/lib/server/s3/module.s3client";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/getFileData", () => ({
  getFileDataForUser: vi.fn(),
}));

vi.mock("@/lib/server/getFileUrl", () => ({
  getFileUrl: vi.fn().mockResolvedValue([{ url: "https://s3.example/file", data: {} }]),
}));

vi.mock("@/lib/server/deleteFile", () => ({
  deleteFile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/server/s3/module.s3client", () => ({
  s3Client: { send: vi.fn().mockResolvedValue({}) },
  bucketName: "test-bucket",
}));

vi.mock("@/lib/server/embeddings", () => ({
  EmbeddingsPipeline: {
    generateVector: vi.fn().mockResolvedValue(new Array(384).fill(0.2)),
  },
}));

vi.mock("@/db", () => ({
  db: {
    collection: vi.fn().mockReturnValue("mock_collection"),
    query: vi.fn().mockResolvedValue({
      next: vi.fn().mockResolvedValue({ id: "file-1", name: "Renamed.txt" }),
    }),
  },
}));

const params = { params: Promise.resolve({ file_id: "file-1" }) };

describe("/api/files/[file_id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns 404 when file is not found or not owned", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/files/file-1"), params);
    expect(res.status).toBe(404);
  });

  it("GET returns 200 with Parent and Linked URLs", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Notes.txt",
      type: "txt",
    });

    const res = await GET(new NextRequest("http://localhost:3000/api/files/file-1"), params);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.Parent.id).toBe("file-1");
    expect(getFileUrl).toHaveBeenCalled();
  });

  it("PATCH rejects content edits on non-text files with 400", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Photo.png",
      type: "png",
    });

    const req = new NextRequest("http://localhost:3000/api/files/file-1", {
      method: "PATCH",
      body: JSON.stringify({ content: "new text" }),
    });

    const res = await PATCH(req, params);
    expect(res.status).toBe(400);
    expect(s3Client.send).not.toHaveBeenCalled();
  });

  it("PATCH overwrites S3 object and regenerates embeddings for S3-backed text files", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Notes.txt",
      type: "txt",
    });

    const req = new NextRequest("http://localhost:3000/api/files/file-1", {
      method: "PATCH",
      body: JSON.stringify({ name: "Updated.txt", content: "<p>Hello world</p>" }),
    });

    const res = await PATCH(req, params);
    expect(res.status).toBe(200);
    expect(s3Client.send).toHaveBeenCalledTimes(1);
    expect(EmbeddingsPipeline.generateVector).toHaveBeenCalledWith("Hello world");
    expect(db.query).toHaveBeenCalled();
  });

  it("PATCH updates ArangoDB-only notes without calling S3", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: null,
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Voice Note",
      type: "note",
    });

    const req = new NextRequest("http://localhost:3000/api/files/file-1", {
      method: "PATCH",
      body: JSON.stringify({ content: "Edited transcript" }),
    });

    const res = await PATCH(req, params);
    expect(res.status).toBe(200);
    expect(s3Client.send).not.toHaveBeenCalled();
    expect(EmbeddingsPipeline.generateVector).toHaveBeenCalledWith("Edited transcript");
  });

  it("DELETE removes DB record and deletes S3 object when file_id exists", async () => {
    vi.mocked(getFileDataForUser).mockResolvedValueOnce({
      id: "file-1",
      file_id: "s3-key-1",
      owner_id: "mock_user_123",
      creator_id: "mock_user_123",
      creator_email: "test@example.com",
      name: "Notes.txt",
      type: "txt",
    });

    const res = await DELETE(new NextRequest("http://localhost:3000/api/files/file-1", { method: "DELETE" }), params);
    expect(res.status).toBe(200);
    expect(deleteFile).toHaveBeenCalledWith("file-1");
    expect(s3Client.send).toHaveBeenCalledTimes(1);
  });

  it("DELETE returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const res = await DELETE(new NextRequest("http://localhost:3000/api/files/file-1", { method: "DELETE" }), params);
    expect(res.status).toBe(401);
  });
});