import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS, type LinkRow } from "@/db/schema";
import { isFileOwner } from "@/lib/server/getFileOwnership";
import { MAX_LINK_BATCH } from "@/lib/server/userQuota";

type FileLinkRequest = {
    file_to: string;
    file_from: string;
    relationship?: string;
};

/** Creates Link */
export async function POST(request: NextRequest) {
    const userId = await getAuthedUserId(request);
    if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const linksArray: FileLinkRequest[] = body.links;

    if (!Array.isArray(linksArray)) {
        return NextResponse.json({ error: "Bad request", message: "links must be an array" }, { status: 400 });
    }

    if (linksArray.length > MAX_LINK_BATCH) {
        return NextResponse.json(
            { error: "Bad request", message: `links must have at most ${MAX_LINK_BATCH} items` },
            { status: 400 }
        );
    }

    const linksCol = db.collection(COLLECTIONS.LINKS);

    for (const link of linksArray) {
        const { file_to, file_from } = link;
        if (typeof file_to !== "string" || typeof file_from !== "string") {
            return NextResponse.json(
                { error: "Bad request", message: "file_to and file_from must be strings" },
                { status: 400 }
            );
        }

        if (file_from === file_to) continue;
        
        const ownsTo = await isFileOwner(file_to, userId);
        const ownsFrom = await isFileOwner(file_from, userId);
        if (!ownsTo || !ownsFrom) {
            return NextResponse.json(
                { error: "Forbidden", message: "You do not own one or more of the linked files" },
                { status: 403 }
            );
        }

        // Check for existing link
        const existingCursor = await db.query<LinkRow>(aql`
            FOR l IN ${linksCol}
                FILTER l.to_id == ${file_to} AND l.from_id == ${file_from}
                LIMIT 1
                RETURN l
        `);
        const existingLink = await existingCursor.next();

        if (existingLink) {
            continue;
        }

        const entriesCol = db.collection(COLLECTIONS.ENTRIES);
        const fromVertex = `${COLLECTIONS.ENTRIES}/${file_from}`;
        const toVertex = `${COLLECTIONS.ENTRIES}/${file_to}`;

        // Check for if file_from is already linked to file_to (skip if it is)
        const alreadyReachable = await db.query<LinkRow>(aql`  
            WITH ${entriesCol}
            For v IN 1..10 OUTBOUND ${toVertex} ${linksCol}
                FILTER v._id == ${fromVertex} 
                LIMIT 1 
                RETURN 1
        `);
        const cycle = await alreadyReachable.next(); 
        if (cycle) { 
            continue;
        }

        // insert query
        await db.query(aql`
            INSERT {
                _from: ${fromVertex},
                _to: ${toVertex},
                from_id: ${file_from},
                to_id: ${file_to},
                owner_id: ${userId}, 
                relationship: ${link.relationship || "RELATED_TO"},
                createdAt: DATE_ISO8601(DATE_NOW())
            } INTO ${linksCol}
        `);
    }

    return NextResponse.json(
        { message: `Successfully linked ${linksArray.length} files` },
        { status: 200 }
    );
}

/** Remove membership links only — does not delete either entry. */
export async function DELETE(request: NextRequest) {
    const userId = await getAuthedUserId(request);
    if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown = {};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            { error: "Bad request", message: "Invalid JSON" },
            { status: 400 }
        );
    }

    const linksArray = Array.isArray((body as { links?: unknown }).links)
        ? ((body as { links: FileLinkRequest[] }).links ?? [])
        : [];

    if (!linksArray.length) {
        return NextResponse.json(
            { error: "Bad request", message: "links must be a non-empty array" },
            { status: 400 }
        );
    }

    if (linksArray.length > MAX_LINK_BATCH) {
        return NextResponse.json(
            { error: "Bad request", message: `links must have at most ${MAX_LINK_BATCH} items` },
            { status: 400 }
        );
    }

    const linksCol = db.collection(COLLECTIONS.LINKS);

    for (const link of linksArray) {
        const { file_to, file_from } = link;
        if (typeof file_to !== "string" || typeof file_from !== "string") {
            return NextResponse.json(
                { error: "Bad request", message: "file_to and file_from must be strings" },
                { status: 400 }
            );
        }

        const ownsTo = await isFileOwner(file_to, userId);
        const ownsFrom = await isFileOwner(file_from, userId);
        if (!ownsTo || !ownsFrom) {
            return NextResponse.json(
                { error: "Forbidden", message: "You do not own one or more of the linked files" },
                { status: 403 }
            );
        }

        const fromVertex = `${COLLECTIONS.ENTRIES}/${file_from}`;
        const toVertex = `${COLLECTIONS.ENTRIES}/${file_to}`;

        // Delete the link
        await db.query(aql`
            FOR l IN ${linksCol}
                FILTER l._from == ${fromVertex} AND l._to == ${toVertex}
                REMOVE l IN ${linksCol}
        `);
    }

    return NextResponse.json(
        { okay: true, message: `Removed ${linksArray.length} link(s)` },
        { status: 200 }
    );
}