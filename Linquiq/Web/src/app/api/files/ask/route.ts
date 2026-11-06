import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { aql } from "arangojs";
import { isQueryAsymmetric } from "@/lib/server/queryIntent"; 

export async function POST(request: NextRequest) { 
    const userId = await getAuthedUserId(request); 
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); 

    const { question } = await request.json(); 
    if (!question) return NextResponse.json({ error: "Missing question" }, { status: 400 });

    // Embeds vector after determining if asymmetric
    const isQuestion = isQueryAsymmetric(question); 
    const queryVector = await EmbeddingsPipeline.generateVector(question, isQuestion); 

    if (!queryVector) return NextResponse.json({ error: "Failed to embed question" }, { status: 500 });

    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    // Obtains nodes and 1-hop connections with cosine similarity > 0.60, sorted by score, limit 4
    const cursor = await db.query(aql` 
        FOR e IN ${entriesCol}
            FILTER e.owner_id == ${userId}
            LET embedVec = IS_ARRAY(e.embedding) ? e.embedding : ${new Array(384).fill(0)}
            LET score = COSINE_SIMILARITY(embedVec, ${queryVector})
            
            FILTER score > 0.60
            SORT score DESC
            LIMIT 4

            LET connections = (
                FOR v, edge IN 1..1 ANY e._id ${linksCol}
                    RETURN {
                        relation: edge.relationship,
                        nodeName: v.name,
                        nodeType: v.type,
                        nodeText: v.content != null ? v.content : v.description
                    }
            )

            RETURN {
                id: e.id,
                name: e.name,
                type: e.type,
                text: e.content != null ? e.content : e.description,
                connections: connections
            }
    `);

    const retrievedDocs = await cursor.all();
    if (retrievedDocs.length === 0) { 
        return NextResponse.json({ contextBlock: null, sources: [] }, { status: 200 });
    } 

    // Turns retrievedDocs into context block for RAG 
    const contextBlock = retrievedDocs.map((doc, idx) => {  

        let block = `[Source ${idx + 1}: ${doc.name} (Type: ${doc.type})]\nContent: ${doc.text || "None"}\n`;

        if (doc.connections && doc.connections.length > 0) { 
            block += `Connected Files:\n`;  
            for (const connection of doc.connections) { 
                block += ` - [${connection.relation}] -> ${connection.nodeName} (Type: ${connection.nodeType})\n   Content: ${(connection.nodeText || "None").slice(0,150)}...\n`;
            }
        }

        return block;
    }).join("\n---\n"); 

    return NextResponse.json({ 
        contextBlock, 
        sources: retrievedDocs.map(doc => ({ id: doc.id, name: doc.name, type: doc.type }))
    }, {status: 200});

}