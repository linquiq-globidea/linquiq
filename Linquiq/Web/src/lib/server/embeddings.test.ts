import { describe, expect, it, vi, beforeEach } from "vitest";
import { pipeline } from "@huggingface/transformers";
import { EmbeddingsPipeline } from "./embeddings";

vi.mock("@huggingface/transformers", () => {
    return {
        pipeline: vi.fn().mockResolvedValue(
            vi.fn().mockResolvedValue({ data: new Float32Array(384).fill(0.123) })
        ),
        env: { allowLocalModels: false },
        FeatureExtractionPipeline: vi.fn()
    };
});

describe("EmbeddingsPipeline", () => {
    beforeEach(() => {
        EmbeddingsPipeline.instance = null;
    });

    it("generates a 384-dimensional vector array", async () => {
        const vector = await EmbeddingsPipeline.generateVector("test query");
        expect(vector).toBeInstanceOf(Array);
        expect(vector?.length).toBe(384);
        expect(vector?.[0]).toBeCloseTo(0.123);
    });

    it("returns null on error", async () => {
        vi.mocked(pipeline).mockRejectedValueOnce(new Error("Network Error"));
        const vector = await EmbeddingsPipeline.generateVector("fail test");
        expect(vector).toBeNull();
    });

    it("recovers after a failed load", async () => {
    vi.mocked(pipeline).mockRejectedValueOnce(new Error("Network Error"));
    expect(await EmbeddingsPipeline.generateVector("first")).toBeNull();
    const vector = await EmbeddingsPipeline.generateVector("second");
    expect(vector).toHaveLength(384);
    });
});
