import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type EntryRow, type LinkRow } from "@/db/schema";

export interface JoinedLinkResult {
  links: LinkRow;
  entries: EntryRow;
  linkTable: LinkRow;
  entryTable: EntryRow;
}

export const getLinks = async (file_id: string): Promise<JoinedLinkResult[]> => {
  const entriesCol = db.collection(COLLECTIONS.ENTRIES);
  const linksCol = db.collection(COLLECTIONS.LINKS);
  const startVertex = `${COLLECTIONS.ENTRIES}/${file_id}`;

  const cursor = await db.query<JoinedLinkResult>(aql`
    WITH ${entriesCol}
    FOR v, e IN 1..1 OUTBOUND ${startVertex} ${linksCol}
      FILTER v != null
      RETURN {
        links: e,
        entries: v,
        linkTable: e,
        entryTable: v
      }
  `);

  return await cursor.all();
};