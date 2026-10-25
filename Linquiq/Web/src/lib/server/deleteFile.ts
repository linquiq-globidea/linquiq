import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";

export const deleteFile = async (file_id: string) => {
  const linksCol = db.collection(COLLECTIONS.LINKS);
  const entriesCol = db.collection(COLLECTIONS.ENTRIES);

  await db.query(aql`
    FOR l IN ${linksCol}
      FILTER l.from_id == ${file_id} OR l.to_id == ${file_id}
      REMOVE l IN ${linksCol}
  `);

  await db.query(aql`
    FOR e IN ${entriesCol}
      FILTER e.id == ${file_id}
      REMOVE e IN ${entriesCol}
  `);

  return;
};