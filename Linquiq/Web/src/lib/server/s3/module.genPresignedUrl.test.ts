import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { genPresignedUrl } from "./module.genPresignedUrl";

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi.fn().mockResolvedValue("https://s3.example.com/signed"),
}));

vi.mock("./module.s3client.js", () => ({
  s3Client: {},
  bucketName: "test-bucket",
}));

vi.mock("../../safeLog", () => ({
  logSafeError: vi.fn(),
}));

describe("genPresignedUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("generates a presigned PUT URL with contentType and contentLength", async () => {
    const url = await genPresignedUrl({
      profile_id: "user-1",
      key: "file-key",
      method: "put",
      contentType: "text/plain",
      contentLength: 42,
    });
    expect(url).toBe("https://s3.example.com/signed");
    expect(getSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("throws TypeError when PUT is missing contentType or contentLength", async () => {
    await expect(
      genPresignedUrl({ profile_id: "user-1", key: "k", method: "PUT", contentLength: 10 })
    ).rejects.toBeInstanceOf(TypeError);

    await expect(
      genPresignedUrl({ profile_id: "user-1", key: "k", method: "PUT", contentType: "text/plain" })
    ).rejects.toBeInstanceOf(TypeError);
  });

  it("generates a presigned GET URL and rejects unsupported methods", async () => {
    const url = await genPresignedUrl({ profile_id: "user-1", key: "k", method: "GET" });
    expect(url).toBe("https://s3.example.com/signed");

    await expect(
      genPresignedUrl({ profile_id: "user-1", key: "k", method: "DELETE" })
    ).rejects.toBeInstanceOf(TypeError);
  });

  it("wraps getSignedUrl failures", async () => {
    vi.mocked(getSignedUrl).mockRejectedValueOnce(new Error("AWS failure"));
    await expect(
      genPresignedUrl({ profile_id: "user-1", key: "k", method: "GET" })
    ).rejects.toThrow("Couldn't generate presigned url");
  });
});