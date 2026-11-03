import { getAuthedUserId } from "@/lib/server/getAuthedUserId"
import { NextResponse } from "next/server"
import { aql } from "arangojs"
import { db } from "@/db"
import { COLLECTIONS, type EntryRow} from "@/db/schema"
import { EmbeddingsPipeline } from "@/lib/server/embeddings"
import { MAX_SEARCH_QUERY_CHARS } from "@/lib/server/uploadValidation" 

export async function GET(request) { 

    const userId = await getAuthedUserId(request) 

    if(!userId) { 
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    } 

    const q = request.nextUrl.searchParams.get("q")?.trim()
    if (!q || q.length === 0) { 
        return NextResponse.json({ message: "Missing search query" }, { status: 400 });
    }
    if (q.length > MAX_SEARCH_QUERY_CHARS) {
        return NextResponse.json({ message: `Max query length is ${MAX_SEARCH_QUERY_CHARS} characters` }, { status: 400 });
    }

    try { 
        // vector user search query 
        const queryVector = await EmbeddingsPipeline.generateVector(q);
        const entriesCol = db.collection(COLLECTIONS.ENTRIES);
        let cursor;

        // Hybrid search logic
        if (queryVector) {
            cursor = await db.query<EntryRow>(aql` 
                FOR e IN ${entriesCol} 
                    FILTER e.owner_id == ${userId} 

                    // Semantic Similarity 
                    LET embedVec = IS_ARRAY(e.embedding) ? e.embedding : ${new Array(384).fill(0)}
                    LET semanticScore = IS_ARRAY(e.embedding) ? COSINE_SIMILARITY(embedVec, ${queryVector}) : 0

                    // equalize query case
                    LET queryLower = LOWER(${q}) 
                    LET nameMatch = LIKE(LOWER(e.name), CONCAT("%", queryLower, "%"))
                    LET descMatch = e.description != null AND LIKE(LOWER(e.description), CONCAT("%", queryLower, "%"))


                    // Keyword
                    LET keywordScore = nameMatch OR descMatch ? 0.3 : 0

                    // Combination score
                    LET finalScore = semanticScore + keywordScore;

                    FILTER finalScore > 0.4 
                    SORT finalScore DESC
                    LIMIT 15 

                    RETURN { 
                        file: {  
                            id: e.id, 
                            file_id: e.file_id, 
                            name: e.name, 
                            type: e.type, 
                            createdAt: e.createdAt, 
                            creator_id: e.creator_id,
                            creator_email: e.creator_email
                        }, 
                        matchedIn: semanticScore > keywordScore ? "content" : "name",
                        snippet: e.description != null ? SUBSTRING(e.description, 0, 100) : null
                    }
            `);
        } else { 
            // keyword search in case semantic fails
            cursor = await db.query(aql` 
                FOR e IN ${entriesCol} 
                    FILTER e.owner_id == ${userId} 
                    FILTER LIKE(LOWER(e.name), CONCAT("%", LOWER(${q}), "%")) 
                    SORT e.name 
                    LIMIT 15 
                    RETURN { 
                        file: {  
                            id: e.id, 
                            file_id: e.file_id, 
                            name: e.name, 
                            type: e.type, 
                            createdAt: e.createdAt, 
                            creator_id: e.creator_id,
                            creator_email: e.creator_email
                        }, 
                        matchedIn: "name",
                        snippet: e.description != null ? SUBSTRING(e.description, 0, 100) : null
                    }
            `);
        }
    

        // actual search
        const results = await cursor.all();
        return NextResponse.json({ data: results }, { status: 200 });

    } catch (error) { 
        console.error("GET /api/files/search Error:", error);
        return NextResponse.json({ message: "Internal Server Error, Search failed", error: String(error) }, { status: 500 });
    }

}
