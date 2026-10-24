import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type EntryRow } from "@/db/schema";
import { isEntryUuid } from "@/lib/linqType";

/** Row only if `file_id` exists and `owner_id` matches (for auth-aware reads). */
export const getFileDataForUser = async (
  file_id: string,
  user_id: string
): Promise<EntryRow | null> => {
  const id = String(file_id ?? "").trim();
  if (!isEntryUuid(id)) return null;

  try {
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const cursor = await db.query<EntryRow>(aql`
      FOR e IN ${entriesCol}
        FILTER e.id == ${id} AND e.owner_id == ${user_id}
        LIMIT 1
        RETURN e
    `);
    const file = await cursor.next();
    return file ?? null;
  } catch {
    return null;
  }
};

export const getFileData = async (file_id: string): Promise<EntryRow | null> => {
  const id = String(file_id ?? "").trim();
  if (!isEntryUuid(id)) return null;

  try {
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const cursor = await db.query<EntryRow>(aql`
      FOR e IN ${entriesCol}
        FILTER e.id == ${id}
        LIMIT 1
        RETURN e
    `);
    const file = await cursor.next();
    return file ?? null;
  } catch {
    return null;
  }
};