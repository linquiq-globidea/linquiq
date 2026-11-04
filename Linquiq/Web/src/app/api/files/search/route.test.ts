import { describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { NextRequest } from "next/server";
import { beforeEach } from "vitest";
import { db } from "@/db";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";

beforeEach(() => {
    vi.clearAllMocks();
});

vi.mock("@/lib/server/getAuthedUserId", () => ({
    getAuthedUserId: vi.fn().mockResolvedValue("mock_user_123")
}));

vi.mock("@/db", () => ({
    db: {
        collection: vi.fn().mockReturnValue("mock_collection"),
        query: vi.fn().mockResolvedValue({ all: vi.fn().mockResolvedValue([{ file: { id: "mock_doc", name: "Doc" }, matchedIn: "content", snippet: "found it" }]) })
    }
}));

vi.mock("@/lib/server/embeddings", () => ({
    EmbeddingsPipeline: {
        generateVector: vi.fn().mockResolvedValue(new Array(384).fill(0.1))
    }
}));

describe("GET /api/files/search", () => {
    it("returns 400 if query is missing", async () => {
        const req = new NextRequest("http://localhost:3000/api/files/search");
        const res = await GET(req);
        expect(res.status).toBe(400);
        
        const json = await res.json();
        expect(json.message).toBe("Missing search query");
    });

    it("returns 400 if query exceeds max length", async () => {
        const longQuery = "a".repeat(101);
        const req = new NextRequest(`http://localhost:3000/api/files/search?q=${longQuery}`);
        const res = await GET(req);
        expect(res.status).toBe(400);
    });

    it("returns 200 and performs hybrid search with valid query", async () => {
        const req = new NextRequest("http://localhost:3000/api/files/search?q=test");
        const res = await GET(req);
        expect(res.status).toBe(200);
        
        const json = await res.json();
        expect(json.data).toHaveLength(1);
        expect(json.data[0].file.id).toBe("mock_doc");
        expect(json.data[0].matchedIn).toBe("content");
    }); 

    it("accepts a query of exactly the max length", async () => {
    const req = new NextRequest(`http://localhost:3000/api/files/search?q=${"a".repeat(100)}`);
    const res = await GET(req);
    expect(res.status).toBe(200);
    });

    it("returns 400 for an empty or whitespace-only query", async () => {
        for (const q of ["", "%20%20"]) {
            const res = await GET(new NextRequest(`http://localhost:3000/api/files/search?q=${q}`));
            expect(res.status).toBe(400);
        }
    });

    it("rejects unauthenticated requests", async () => {
        vi.mocked(getAuthedUserId).mockResolvedValueOnce(null); 
        const res = await GET(new NextRequest("http://localhost:3000/api/files/search?q=test"));
        expect(res.status).toBe(401);
        expect(db.query).not.toHaveBeenCalled();
    });

    it("returns an empty list when nothing matches", async () => {
        vi.mocked(db.query).mockResolvedValueOnce({ all: vi.fn().mockResolvedValue([]) } as unknown as Awaited<ReturnType<typeof db.query>> );
        const res = await GET(new NextRequest("http://localhost:3000/api/files/search?q=zzz"));
        expect(res.status).toBe(200);
        expect((await res.json()).data).toEqual([]);
    });

    it("handles embedding failure", async () => {
        vi.mocked(EmbeddingsPipeline.generateVector).mockResolvedValueOnce(null);
        const res = await GET(new NextRequest("http://localhost:3000/api/files/search?q=test"));
        expect(res.status).toBe(200);
        expect((await res.json()).data).toHaveLength(1);
        expect(db.query).toHaveBeenCalled();
    });

    it("returns 500 when the database throws", async () => {
        vi.mocked(db.query).mockRejectedValueOnce(new Error("db down"));
        const res = await GET(new NextRequest("http://localhost:3000/api/files/search?q=test"));
        expect(res.status).toBe(500);
    });

    it("passes the query to the embedder and scopes the search to the user", async () => {
        await GET(new NextRequest("http://localhost:3000/api/files/search?q=hello%20world"));
        expect(EmbeddingsPipeline.generateVector).toHaveBeenCalledWith("hello world");
        expect(JSON.stringify(vi.mocked(db.query).mock.calls)).toContain("mock_user_123");
    });
});
