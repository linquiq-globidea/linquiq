import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { aql } from "arangojs";

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ file_id: string }> }
) {
    const userId = await getAuthedUserId(request);
    if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    const { file_id } = await params;
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    try {
        const cursor = await db.query(aql`
            // Gets target file and embedding
            LET target = DOCUMENT(${entriesCol}, ${file_id})
            FILTER target != null AND target.owner_id == ${userId}
            
            // Stops if no embedding
            LET targetVec = IS_ARRAY(target.embedding) ? target.embedding : null
            FILTER targetVec != null

            // Finds similar files
            FOR e IN ${entriesCol}
                FILTER e.owner_id == ${userId} AND e._id != target._id
                
                // 1-hop check
                LET isLinked = LENGTH(
                    FOR v IN 1..1 ANY target._id ${linksCol}
                        FILTER v._id == e._id
                        RETURN 1
                ) > 0
                FILTER !isLinked

                LET eVec = IS_ARRAY(e.embedding) ? e.embedding : null
                FILTER eVec != null
                LET score = COSINE_SIMILARITY(eVec, targetVec) 

                // Calculates recency bias
                LET eCreatedAt = e.createdAt != null ? e.createdAt : e.created_at
                LET ageMinutes = eCreatedAt != null ? (nowMs - DATE_TIMESTAMP(eCreatedAt)) / 60000 : 9999 

                LET recencyBias = ageMinutes <= 30 ? 1.25 : 1.0 
                LET finalScore = score * recencyMultiplier
                
                FILTER finalScore > 0.50
                SORT finalScore DESC
                LIMIT 5

                RETURN {
                    id: e.id,
                    name: e.name,
                    type: e.type,
                    score: finalScore
                }
        `);

        const suggestions = await cursor.all();
        return NextResponse.json({ suggestions }, { status: 200 });
    } catch (error) {
        console.error("Suggested links error:", error);
        return NextResponse.json({ message: "Failed to fetch suggestions" }, { status: 500 });
    }
}