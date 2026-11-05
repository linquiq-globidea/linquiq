import { NextRequest, NextResponse } from "next/server";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";

export async function GET(request: NextRequest) {
    try {
        const userId = await getAuthedUserId(request);

        if (!userId) {
            return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
        }

        const entriesCol = db.collection(COLLECTIONS.ENTRIES);
        const linksCol = db.collection(COLLECTIONS.LINKS);

        const cursor = await db.query(aql`
            FOR e IN ${entriesCol}
                FILTER e.owner_id == ${userId}
                LET created = e.createdAt != null ? e.createdAt : e.created_at
                SORT created DESC
                LET bundledFileIds = (  
                    FOR v IN 1..1 OUTBOUND e._id ${linksCol} 
                    FILTER v != null 
                    RETURN v._key
                )
                RETURN {
                    id: e._key,
                    creator_id: e.creator_id,
                    creator_email: e.creator_email,
                    createdAt: created,
                    file_id: e.file_id,
                    type: e.type,
                    name: e.name,
                    description: e.description != null ? LEFT(e.description, 200) : null, 
                    bundledFileIds: bundledFileIds
                }
        `);
        
        const data = await cursor.all();

        return NextResponse.json({ data }, { status: 200 });

    } catch (err) {
        console.error("GET /api/files Error:", err);
        return NextResponse.json(
            { message: "Internal Server Error", error: String(err) }, 
            { status: 500 }
        );
    }
}