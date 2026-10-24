import { NextRequest, NextResponse } from "next/server";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type EntryRow, type LinkRow } from "@/db/schema";
import { isLinqType } from "@/lib/linqType";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";

/** Keep list payloads small — full text is loaded on open/search. */
const LIST_DESCRIPTION_MAX = 200;

function truncateDescription(value: string | null | undefined): string | null {
    if (value == null) return null;
    const text = String(value);
    if (text.length <= LIST_DESCRIPTION_MAX) return text;
    return `${text.slice(0, LIST_DESCRIPTION_MAX)}…`;
}

export async function GET(request: NextRequest) {
    const userId = await getAuthedUserId(request);

    if (!userId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    const fileCursor = await db.query<EntryRow>(aql`
        FOR e IN ${entriesCol}
            FILTER e.owner_id == ${userId}
            SORT e.created_at DESC
            RETURN {
                id: e.id,
                creator_id: e.creator_id,
                creator_email: e.creator_email,
                createdAt: e.created_at,
                file_id: e.file_id,
                type: e.type,
                name: e.name,
                description: e.description
            }
    `);
    const files = await fileCursor.all();

    const linqIds = files
        .filter((f) => isLinqType(f.type))
        .map((f) => f.id);

    const childrenByLinq = new Map<string, string[]>();
    if (linqIds.length > 0) {
        const linkCursor = await db.query<LinkRow>(aql`
            FOR l IN ${linksCol}
                FILTER l.from_id IN ${linqIds}
                RETURN {
                    from_id: l.from_id,
                    to_id: l.to_id
                }
        `);
        const links = await linkCursor.all();

        for (const link of links) {
            const fromId = String(link.from_id);
            const toId = String(link.to_id);
            const list = childrenByLinq.get(fromId);
            if (list) list.push(toId);
            else childrenByLinq.set(fromId, [toId]);
        }
    }

    const data = files.map((f) => {
        const row: Record<string, unknown> = {
            ...f,
            description: truncateDescription(f.description),
        };
        if (isLinqType(f.type)) {
            row.bundledFileIds = childrenByLinq.get(String(f.id)) ?? [];
        }
        return row;
    });

    return NextResponse.json({ data }, { status: 200 })
}