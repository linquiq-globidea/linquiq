import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type EntryRow } from "@/db/schema";
import { genPresignedUrl } from "@/lib/server/s3/module.genPresignedUrl";
import { isEntryUuid, isLinqType } from "@/lib/linqType";

const MAX_IDS = 40;

/**
- POST /api/files/urls
- Body: { ids: string[] }
- Returns: { urls: Record<string, string> } — missing/unauthorized ids omitted.
 */
export async function POST(req: NextRequest) {
  const userId = await getAuthedUserId(req);
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }

  const idsFromBody =
    body && typeof body === "object" && "ids" in body
      ? (body as { ids?: unknown }).ids
      : undefined;
  const rawIds = Array.isArray(idsFromBody) ? idsFromBody : [];
  const ids = [
    ...new Set(
      rawIds
        .map((id: unknown) => String(id ?? "").trim())
        .filter((id: string) => id.length > 0 && !id.startsWith("opt-") && isEntryUuid(id))
    ),
  ].slice(0, MAX_IDS);

  if (ids.length === 0) {
    return NextResponse.json({ urls: {} }, { status: 200 });
  }

  const entriesCol = db.collection(COLLECTIONS.ENTRIES);
  const cursor = await db.query<EntryRow>(aql`
    FOR e IN ${entriesCol}
      FILTER e.owner_id == ${userId} AND e.id IN ${ids}
      RETURN {
        id: e.id,
        file_id: e.file_id,
        type: e.type
      }
  `);
  const rows = await cursor.all();

  const urls: Record<string, string> = {};
  await Promise.all(
    rows.map(async (row) => {
      const s3Key = String(row.file_id ?? "").trim();
      if (!s3Key) return;
      if (isLinqType(row.type)) return;
      try {
        const url = await genPresignedUrl({
          profile_id: userId,
          key: s3Key,
          method: "GET",
          expirationInSec: 300,
        });
        if (url) urls[String(row.id)] = url;
      } catch {
        // Omit failed ids; caller falls back to single-url fetch.
      }
    })
  );

  return NextResponse.json({ urls }, { status: 200 });
}