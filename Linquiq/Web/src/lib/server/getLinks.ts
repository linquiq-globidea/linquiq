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
  const linksCol = db.collection(COLLECTIONS.LINKS);
  const entriesCol = db.collection(COLLECTIONS.ENTRIES);

  const cursor = await db.query<JoinedLinkResult>(aql`
    FOR l IN ${linksCol}
      FILTER l.from_id == ${file_id}
      FOR e IN ${entriesCol}
        FILTER e.id == l.to_id
        RETURN {
          links: l,
          entries: e,
          linkTable: l,
          entryTable: e
        }
  `);

  return await cursor.all();
};