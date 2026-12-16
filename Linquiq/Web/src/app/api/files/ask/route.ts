import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { aql } from "arangojs";
import { isQueryAsymmetric } from "@/lib/server/queryIntent"; 

const MAX_DOC_CHARS = 600; 
const MAX_CONN_CHARS = 150;
const MIN_SCORE_THRESHOLD = 0.50;
const KEYWORD_BOOST = 0.25;

const STOPWORDS = new Set([
    "who", "what", "where", "when", "why", "how", "is", "are", "was", "were",
    "the", "a", "an", "and", "or", "to", "for", "of", "in", "on", "at", "my",
    "me", "i", "they", "theyd", "said", "did", "do", "does", "can", "about"
]);

interface RetrievedConnection {
    relation: string | null;
    nodeName: string | null;
    nodeType: string | null;
    nodeText: string;
}

interface RetrievedDoc {
    id: string;
    name: string | null;
    type: string | null;
    text: string;
    connections: RetrievedConnection[];
}

function extractKeywords(question: string): string[] {
    return question
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}

export async function POST(request: NextRequest) { 
    const userId = await getAuthedUserId(request); 
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); 

    const { question } = await request.json(); 
    if (!question || typeof question !== "string") {
        return NextResponse.json({ error: "Missing question" }, { status: 400 });
    }

    // Embeds vector after determining if asymmetric
    const isQuestion = isQueryAsymmetric(question); 
    const queryVector = await EmbeddingsPipeline.generateVector(question, isQuestion); 

    if (!queryVector) return NextResponse.json({ error: "Failed to embed question" }, { status: 500 });

    const keywords = extractKeywords(question);
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    // Obtains nodes and 1-hop connections using hybrid cosine similarity + keyword boost, sorted by score, limit 3
    const cursor = await db.query(aql` 
        FOR e IN ${entriesCol}
            FILTER e.owner_id == ${userId}
            FILTER IS_ARRAY(e.embedding) AND LENGTH(e.embedding) == 384
            LET vectorScore = COSINE_SIMILARITY(e.embedding, ${queryVector})
            LET searchableText = LOWER(CONCAT_SEPARATOR(" ", e.name || "", e.content || "", e.description || ""))
            LET keywordHits = LENGTH(
                FOR kw IN ${keywords}
                    FILTER CONTAINS(searchableText, kw)
                    RETURN 1
            )
            LET score = vectorScore + (keywordHits > 0 ? ${KEYWORD_BOOST} : 0)
            
            FILTER score > ${MIN_SCORE_THRESHOLD}
            SORT score DESC
            LIMIT 3

            LET connections = (
                FOR v, edge IN 1..1 ANY e._id ${linksCol}
                    FILTER v != null 
                    LIMIT 4
                    RETURN {
                        relation: edge.relationship,
                        nodeName: v.name,
                        nodeType: v.type,
                        nodeText: SUBSTRING(v.content != null ? v.content : (v.description || ""), 0, ${MAX_CONN_CHARS})
                    }
            )

            RETURN {
                id: e.id,
                name: e.name,
                type: e.type,
                text: SUBSTRING(e.content != null ? e.content : (e.description || ""), 0, ${MAX_DOC_CHARS}),
                connections: connections
            }
    `);

    const retrievedDocs: RetrievedDoc[] = await cursor.all();
    if (retrievedDocs.length === 0) { 
        return NextResponse.json({ contextBlock: null, sources: [] }, { status: 200 });
    } 

    // Turns retrievedDocs into context block for RAG 
    const contextBlock = retrievedDocs.map((doc) => {
        const title = doc.name ? `[${doc.name}] ` : "";
        let block = `- ${title}${doc.text || ""}\n`;

        if (doc.connections && doc.connections.length > 0) {
            for (const connection of doc.connections) {
                const connTitle = connection.nodeName ? `[${connection.nodeName}] ` : "";
                block += `  - ${connTitle}${connection.nodeText || ""}\n`;
            }
        }

        return block;
    }).join("");

    return NextResponse.json({ 
        contextBlock, 
        sources: retrievedDocs.map((doc) => ({ id: doc.id, name: doc.name, type: doc.type }))
    }, { status: 200 });
}