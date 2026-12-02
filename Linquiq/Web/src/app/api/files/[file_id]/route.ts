import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { getFileDataForUser } from "@/lib/server/getFileData";
import { s3Client, bucketName } from "../../../../lib/server/s3/module.s3client";
import { DeleteObjectsCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { deleteFile } from "@/lib/server/deleteFile";
import { getFileUrl } from "@/lib/server/getFileUrl";
import {
    isAllowedFileSize,
    mimeForFileName,
    sanitizeDisplayName,
    SEARCH_EXTRACT_MAX_CHARS,
} from "@/lib/server/uploadValidation";
import { EmbeddingsPipeline } from "@/lib/server/embeddings";

export async function GET(
    request: NextRequest, 
    { params }: { params: Promise<{ file_id: string }> } 
) {
    const userId = await getAuthedUserId(request);
    
    if (!userId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { file_id } = await params;

    const fileData = await getFileDataForUser(file_id, userId);
    if (!fileData) {
       //changed from 403 to 404 to prevent leaking information about the existence of the file
        return NextResponse.json({ "message": "Not found" }, { status: 404 });
    }

    const fileUrl = await getFileUrl({
            id: fileData.id, 
            file_id: fileData.file_id!, 
            type: fileData.type
        }, false, userId);

    return NextResponse.json({ "message": "Success", "Parent": fileData, "Linked": fileUrl }, { status: 200 });
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ file_id: string }> }
) {
    const userId = await getAuthedUserId(request);
    if (!userId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { file_id } = await params;
    const fileData = await getFileDataForUser(file_id, userId);
    if (!fileData) {
        return NextResponse.json({ message: "Not found" }, { status: 404 });
    }

    let body: unknown = {};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const rawName = (body as { name?: unknown })?.name;
    const rawContent = (body as { content?: unknown })?.content;

    const hasNameUpdate = rawName !== undefined;
    const hasContentUpdate = typeof rawContent === "string";

    if (!hasNameUpdate && !hasContentUpdate) {
        return NextResponse.json(
            { message: "Must provide name or content to update" },
            { status: 400 }
        );
    }

    const updates: Record<string, unknown> = {};

    if (hasNameUpdate) {
        const name = sanitizeDisplayName(String(rawName ?? ""));
        if (!name) {
            return NextResponse.json(
                { message: "name must be 1–80 characters" },
                { status: 400 }
            );
        }
        updates.name = name;
    }

    if (hasContentUpdate) {
        const fileTypeLower = String(fileData.type ?? "").toLowerCase();
        if (!["txt", "text", "md", "note"].includes(fileTypeLower)) {
            return NextResponse.json(
                { message: "Only text/note files can have their content edited" },
                { status: 400 }
            );
        }

        const contentBytes = Buffer.from(rawContent, "utf-8");
        if (!isAllowedFileSize(contentBytes.byteLength)) {
            return NextResponse.json(
                { message: "Content exceeds maximum allowed file size" },
                { status: 400 }
            );
        }

        // If backed by S3, overwrite the existing S3 object in-place
        if (fileData.file_id) {
            const contentType =
                mimeForFileName(fileData.name) ||
                mimeForFileName(`file.${fileTypeLower}`) ||
                "text/plain";

            await s3Client.send(
                new PutObjectCommand({
                    Bucket: bucketName,
                    Key: `${userId}/${fileData.file_id}`,
                    Body: contentBytes,
                    ContentType: contentType,
                })
            );
        } else {
            // Notes stored directly in ArangoDB
            updates.content = rawContent;
        }

        const plainExtract = rawContent
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, SEARCH_EXTRACT_MAX_CHARS);

        updates.description = plainExtract || null;
        updates.embedding = plainExtract
            ? await EmbeddingsPipeline.generateVector(plainExtract)
            : null;
    }

    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const cursor = await db.query(aql`
        FOR e IN ${entriesCol}
            FILTER e.id == ${file_id} AND e.owner_id == ${userId}
            UPDATE e WITH ${updates} IN ${entriesCol}
            RETURN NEW
    `);
    const updatedRow = await cursor.next();

    return NextResponse.json(
        {
            okay: true,
            name: updates.name ?? fileData.name,
            description: updates.description ?? fileData.description ?? null,
            data: updatedRow,
        },
        { status: 200 }
    );
}

export async function DELETE(request : NextRequest, {params} : {params : Promise<{file_id : string}>}) {
    const userId = await getAuthedUserId(request);
    
    if(!userId){
        return NextResponse.json({"message" : "Unauthorized"}, {status : 401})
    }

    const { file_id } = await params;

    const fileData = await getFileDataForUser(file_id, userId);

    if(!fileData){
        return NextResponse.json({"message" : "Not found"}, {status : 404})
    }

    const file_bucket_id = fileData.file_id;

    await deleteFile(file_id);

    // Delete the file from bucket if it has a file_id
    if (file_bucket_id) {
        const command = new DeleteObjectsCommand({
            Bucket: bucketName,
            Delete: {
                Objects: [{ Key: `${userId}/${file_bucket_id}` }],
            },
        });
        await s3Client.send(command);
    }
    
    return NextResponse.json({
        okay: true,
        message: "Successfully deleted files",
    }, {status : 200})
}