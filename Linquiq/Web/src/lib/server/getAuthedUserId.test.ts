import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { clerkAuthorizedParties, getAuthedUserId } from "./getAuthedUserId";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
}));

describe("getAuthedUserId & clerkAuthorizedParties", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes Expo exp:// azp from Bearer JWT in authorized parties", () => {
    const payload = Buffer.from(JSON.stringify({ azp: "exp://10.0.0.5:8081" })).toString("base64");
    const parties = clerkAuthorizedParties(`Bearer header.${payload}.sig`);
    expect(parties).toContain("exp://10.0.0.5:8081");
    expect(parties).toContain("https://linquiq.com");
  });

  it("returns userId directly from Clerk auth() when present", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user_cookie_1" } as never);
    expect(await getAuthedUserId()).toBe("user_cookie_1");
  });

  it("falls back to Bearer token authentication when auth() has no userId", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as never);
    vi.mocked(clerkClient).mockResolvedValueOnce({
      authenticateRequest: vi.fn().mockResolvedValue({
        isAuthenticated: true,
        toAuth: () => ({ userId: "user_bearer_2" }),
      }),
    } as never);

    const req = new NextRequest("http://localhost:3000/api/files", {
      headers: { authorization: "Bearer fake.jwt.token" },
    });

    expect(await getAuthedUserId(req)).toBe("user_bearer_2");
  });
});