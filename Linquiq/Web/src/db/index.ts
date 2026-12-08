import { Database } from "arangojs";

// Initialization of ArangoDB connection instance
export const db = new Database({
  url: process.env.ARANGO_URL || "http://localhost:8530",
  auth: {
    username: process.env.ARANGO_USER || "root",
    password: process.env.ARANGO_PASSWORD || "1234",
  },
  agentOptions: {
    pipelining: 0,
  },
});

export async function ensureGraphIndexes() {
  try {
    const entries = db.collection("entries");
    const links = db.collection("links");

    if (!(await entries.exists())) {
      await db.createCollection("entries");
    }

    if (!(await links.exists())) {
      await db.createEdgeCollection("links");
    }

    // don't run initial collection scan every time
    await entries.ensureIndex({
      type: "persistent",
      fields: ["owner_id", "createdAt"],
    });

    // don't run text through model every time
    await entries.ensureIndex({
      type: "persistent",
      fields: ["embedding"],
    });

    // prevents duplicate edges
    await links.ensureIndex({
      type: "persistent",
      fields: ["_from", "_to"],
      unique: true,
    });

    console.log("ArangoDB collections and persistent indexes verified.");
  } catch (err) {
    console.error("Failed to create persistent indexes:", err);
  }
}

if (
  process.env.NODE_ENV !== "test" &&
  process.env.NEXT_PHASE !== "phase-production-build"
) {
  ensureGraphIndexes();
}