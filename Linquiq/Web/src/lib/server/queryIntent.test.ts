import { describe, expect, it } from "vitest";
import { isQueryAsymmetric } from "./queryIntent";

describe("isQueryAsymmetric", () => {
  it("returns true for queries ending with a question mark", () => {
    expect(isQueryAsymmetric("AI Expo notes?")).toBe(true);
    expect(isQueryAsymmetric("  budget 2026?  ")).toBe(true);
  });

  it("returns true for queries starting with question/instruction starters", () => {
    const queries = [
      "who attended the keynote",
      "What did we decide about ArangoDB",
      "Where is the vendor list",
      "when is the deadline",
      "why did we switch databases",
      "how does the pipeline work",
      "Can you list the action items",
      "Summarize the conference notes",
      "tell me about the sponsor booth",
      "explain the graph schema",
    ];

    for (const q of queries) {
      expect(isQueryAsymmetric(q)).toBe(true);
    }
  });

  it("returns false for standard keyword searches", () => {
    expect(isQueryAsymmetric("2026 AI Expo")).toBe(false);
    expect(isQueryAsymmetric("vendor contacts pdf")).toBe(false);
    expect(isQueryAsymmetric("meeting transcript")).toBe(false);
    expect(isQueryAsymmetric("")).toBe(false);
  });
});