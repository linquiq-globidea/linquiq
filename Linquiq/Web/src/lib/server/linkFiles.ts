import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type LinkRow } from "@/db/schema";
import { isFileOwner } from "./getFileOwnership";

export const linkFiles = async (
    to_ids: string[],
    from_id: string,
    userId: string
): Promise<LinkRow[]> => {
    if (!(await isFileOwner(from_id, userId))) {
        throw new Error("FORBIDDEN");
    }

    for (const to_id of to_ids) {
        if (!(await isFileOwner(to_id, userId))) {
            throw new Error("FORBIDDEN");
        }
    }

    const linksCol = db.collection(COLLECTIONS.LINKS);
    const createdLinks: LinkRow[] = [];

    for (const to_id of to_ids) {
        if (to_id === from_id) continue;

        const fromVertex = `${COLLECTIONS.ENTRIES}/${from_id}`;
        const toVertex = `${COLLECTIONS.ENTRIES}/${to_id}`;

        const cursor = await db.query<LinkRow>(aql`
            INSERT {    
                _from: ${fromVertex},
                _to: ${toVertex},
                from_id: ${from_id},
                to_id: ${to_id},
                owner_id: ${userId},
                relationship: "CONTAINS",
                createdAt: DATE_ISO8601(DATE_NOW())
            } INTO ${linksCol}
            RETURN NEW
        `);
        const inserted = await cursor.next();
        if (inserted) {
            createdLinks.push(inserted);
        }
    }

    return createdLinks;
};