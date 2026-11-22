import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { isFileOwner } from "@/lib/server/getFileOwnership";
import { createFile } from "@/lib/server/createFile";
import { linkFiles } from "@/lib/server/linkFiles";
import { assertCanAddFiles, QuotaExceededError } from "@/lib/server/userQuota";
import { EntryIdConflictError } from "@/lib/server/entryIdConflict";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";

vi.mock("@/lib/server/getAuthedUserId", () => ({
  getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123"),
}));

vi.mock("@/lib/server/getFileOwnership", () => ({
  isFileOwner: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/server/createFile", () => ({
  createFile: vi.fn().mockResolvedValue([
    { id: "33333333-3333-4333-8333-333333333333", name: "Expo Bundle", type: "linq" },
  ]),
}));

vi.mock("@/lib/server/linkFiles", () => ({
  linkFiles: vi.fn().mockResolvedValue([
    {
      from_id: "33333333-3333-4333-8333-333333333333",
      to_id: "11111111-1111-4111-8111-111111111111",
    },
  ]),
}));

vi.mock("@/lib/server/userQuota", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/userQuota")>();
  return {
    ...actual,
    assertCanAddFiles: vi.fn().mockResolvedValue(undefined),
  };
});

describe("POST /api/files/connect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthedUserId).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: [UUID_1] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when a file_id is not a valid UUID", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: ["not-a-uuid"] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 403 when user does not own a requested file", async () => {
    vi.mocked(isFileOwner).mockResolvedValueOnce(false);
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: [UUID_1] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(createFile).not.toHaveBeenCalled();
  });

  it("returns 200 and links member files to the created Linq", async () => {
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: [UUID_1, UUID_2], name: "Expo Bundle" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.okay).toBe(true);
    expect(json.data.linq.name).toBe("Expo Bundle");
    expect(linkFiles).toHaveBeenCalledWith(
      [UUID_1, UUID_2],
      "33333333-3333-4333-8333-333333333333",
      "mock_user_123"
    );
  });

  it("returns 429 when user quota is exceeded", async () => {
    vi.mocked(assertCanAddFiles).mockRejectedValueOnce(new QuotaExceededError());
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: [], name: "Empty Linq" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(429);
  });

  it("returns 409 on EntryIdConflictError", async () => {
    vi.mocked(createFile).mockRejectedValueOnce(new EntryIdConflictError());
    const req = new NextRequest("http://localhost:3000/api/files/connect", {
      method: "POST",
      body: JSON.stringify({ file_ids: [], bundle_id: UUID_1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);
  });
});