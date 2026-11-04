import { getAuthedUserId } from "@/lib/server/getAuthedUserId"
import { NextResponse, NextRequest } from "next/server"
import { aql } from "arangojs"
import { db } from "@/db"
import { COLLECTIONS, type EntryRow} from "@/db/schema"
import { EmbeddingsPipeline } from "@/lib/server/embeddings"
import { MAX_SEARCH_QUERY_CHARS } from "@/lib/server/uploadValidation" 

export async function GET(request: NextRequest) { 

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
        const linksCol = db.collection(COLLECTIONS.LINKS);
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
                    LET contentMatch = e.description != null AND LIKE(LOWER(e.description), CONCAT("%", queryLower, "%"))

                    // Keyword
                    LET keywordScore = nameMatch OR contentMatch ? 0.3 : 0

                    // Combination score
                    LET selfScore = semanticScore + keywordScore

                    // Score Linked (Files with no text content, Linqs)
                    LET linkedMatches = ( 
                        FOR v IN 1..1 OUTBOUND e._id ${linksCol} 
                            LET linkedEmbedVec = IS_ARRAY(v.embedding) ? v.embedding : ${new Array(384).fill(0)}
                            LET linkedSemanticScore = IS_ARRAY(v.embedding) ? COSINE_SIMILARITY(linkedEmbedVec, ${queryVector}) : 0
                            LET linkedText = v.description != null ? v.description : v.content
                            LET linkedNameMatch = LIKE(LOWER(v.name), CONCAT("%", queryLower, "%"))
                            LET linkedContentMatch = linkedText != null AND LIKE(LOWER(linkedText), CONCAT("%", queryLower, "%"))
                            LET linkedKeywordScore = linkedNameMatch OR linkedContentMatch ? 0.3 : 0
                            LET linkedFinalScore = linkedSemanticScore + linkedKeywordScore
                            RETURN { 
                                score: linkedFinalScore,
                                name: v.name,
                                snippet: linkedText != null ? SUBSTRING(linkedText, 0, 100) : null
                            }
                    )

                    LET bestLink = LENGTH(linkedMatches) > 0 ? linkedMatches[0] : {score: 0, name: null, snippet: null}

                    LET finalScore = MAX([selfScore, bestLink.score])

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

                    // Score Self
                    LET queryLower = LOWER(${q})
                    LET textBody = e.description != null ? e.description : e.content
                    LET nameMatch = LIKE(LOWER(e.name), CONCAT("%", queryLower, "%"))
                    LET descMatch = textBody != null AND LIKE(LOWER(textBody), CONCAT("%", queryLower, "%"))
                    LET selfScore = nameMatch OR descMatch ? 0.7 : 0

                    // Score Links
                    LET linkedMatches = (
                        FOR v IN 1..1 OUTBOUND e ${linksCol}
                            LET linkedText = v.description != null ? v.description : v.content
                            LET linkedNameMatch = LIKE(LOWER(v.name), CONCAT("%", queryLower, "%"))
                            LET linkedDescMatch = linkedText != null AND LIKE(LOWER(linkedText), CONCAT("%", queryLower, "%"))
                            LET linkedScore = linkedNameMatch OR linkedDescMatch ? 0.7 : 0
                            FILTER linkedScore > 0.4
                            SORT linkedScore DESC
                            RETURN { 
                                score: linkedScore, 
                                name: v.name, 
                                snippet: linkedText != null ? SUBSTRING(linkedText, 0, 100) : null 
                            }
                    )

                    LET bestLink = LENGTH(linkedMatches) > 0 ? linkedMatches[0] : {score: 0, name: null, snippet: null}
                    LET finalScore = MAX([selfScore, bestLink.score])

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
                        matchedIn: finalScore == bestLink.score AND finalScore > selfScore ? bestLink.name : null,
                        matchedLinkName: finalScore == bestLink.score AND finalScore > selfScore ? bestLink.name : null,
                        snippet: finalScore == bestLink.score AND finalScore > selfScore ? bestLink.snippet : (textBody != null ? SUBSTRING(textBody, 0, 100) : null)
                    }
            `);
        }
    

        // return search results
        const results = await cursor.all();
        return NextResponse.json({ data: results }, { status: 200 });

    } catch (error) { 
        console.error("GET /api/files/search Error:", error);
        return NextResponse.json({ message: "Internal Server Error, Search failed", error: String(error) }, { status: 500 });
    }

}
