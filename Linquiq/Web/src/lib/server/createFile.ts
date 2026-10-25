import { randomUUID } from "crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { aql } from "arangojs";
import { COLLECTIONS, entryTable, type EntryRow } from "@/db/schema";
import { db } from "@/db";
import type { FileData } from "../Types/Types";
import { EntryIdConflictError, isUniqueViolation } from "./entryIdConflict";
import { isLinqType, LINQ_TYPE } from "@/lib/linqType";

const CLIENT_ENTRY_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const createFile = async (
  files: FileData[],
  userId: string
): Promise<(typeof entryTable.$inferSelect)[]> => {
  const sentFiles: EntryRow[] = [];

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const email = user.primaryEmailAddress?.emailAddress ?? "oops, no email here";

  for (const file of files) {
    const typeRaw = String(file.type ?? "").toLowerCase();
    const isLinq = isLinqType(typeRaw);

    // Honor offline-generated UUIDs so mobile preview URLs stay stable across sync.
    const clientId = typeof file.id === "string" ? file.id.trim() : "";
    const entryId =
      clientId && CLIENT_ENTRY_ID_RE.test(clientId) ? clientId : randomUUID();

    const row: EntryRow = {
      _key: entryId,
      id: entryId,
      owner_id: userId,
      creator_id: userId,
      name: file.name,
      type: isLinq ? LINQ_TYPE : file.name.split(".").pop() || "unknown",
      file_id: file.file_id ?? null,
      creator_email: email,
      created_at: new Date().toISOString(),
    };

    if (file.description != null && String(file.description).trim() !== "") {
      row.description = String(file.description).slice(0, 64 * 1024);
    }

    sentFiles.push(row);
  }

  const entriesCol = db.collection(COLLECTIONS.ENTRIES);
  const edgesCol = db.collection(COLLECTIONS.LINKS);

  try {
    const cursor = await db.query<EntryRow>(aql`
      FOR doc IN ${sentFiles}
        // insert the file document
        INSERT doc INTO ${entriesCol}
        LET newEntry = NEW
        
        // draw the graph edge connecting the User to the File
        // _from and _to must be full document IDs (like 'users/user_2ABC...')
        INSERT {
          _from: CONCAT('users/', ${userId}), 
          _to: newEntry._id,
          synced_at: DATE_NOW()
        } INTO ${edgesCol}
        
        // return the file document for the frontend state
        RETURN newEntry
    `);
    return await cursor.all();
  } catch (err) {
    // Retry after a successful verify can hit unique(_key/id) — return existing rows
    // only when they belong to this user.
    const ids = sentFiles
      .map((f) => f.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    if (ids.length === 0) throw err;

    const ownedCursor = await db.query<EntryRow>(aql`
      FOR e IN ${entriesCol}
        FILTER e.id IN ${ids} AND e.owner_id == ${userId}
        RETURN e
    `);
    const existingOwned = await ownedCursor.all();
    if (existingOwned.length === sentFiles.length) return existingOwned;

    const anyCursor = await db.query<{ id: string; owner_id: string }>(aql`
      FOR e IN ${entriesCol}
        FILTER e.id IN ${ids}
        RETURN { id: e.id, owner_id: e.owner_id }
    `);
    const anyRows = await anyCursor.all();
    if (anyRows.some((row) => row.owner_id !== userId)) {
      throw new EntryIdConflictError();
    }

    if (isUniqueViolation(err)) {
      throw new EntryIdConflictError();
    }
    throw err;
  }
};