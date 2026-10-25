import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { getFileDataForUser } from "@/lib/server/getFileData";
import { s3Client, bucketName } from "../../../../lib/server/s3/module.s3client";
import { DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { deleteFile } from "@/lib/server/deleteFile";
import { getFileUrl } from "@/lib/server/getFileUrl";
import { sanitizeDisplayName } from "@/lib/server/uploadValidation";
import { readFile } from "fs/promises";
import path from "path";

export async function GET(
    request: NextRequest, 
    { params }: { params: Promise<{ file_id: string }> } 
) {
    const { userId } = await auth();
    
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
        }, false);

    return NextResponse.json({ "message": "Success", "Parent": fileData, "Linked": fileUrl }, { status: 200 });
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ file_id: string }> }
) {
    const { userId } = await auth();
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

    const name = sanitizeDisplayName(String((body as { name?: unknown })?.name ?? ""));
    if (!name) {
        return NextResponse.json(
            { message: "name must be 1–80 characters" },
            { status: 400 }
        );
    }

    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    await db.query(aql`
        FOR e IN ${entriesCol}
            FILTER e.id == ${file_id} AND e.owner_id == ${userId}
            UPDATE e WITH { name: ${name} } IN ${entriesCol}
    `);

    return NextResponse.json({ okay: true, name }, { status: 200 });
}

export async function DELETE(request : NextRequest, {params} : {params : Promise<{file_id : string}>}) {
    const { userId } = await auth()
    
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

    // Delete the file from our bucket if it has a file_id
    if (file_bucket_id) {
        const isDev = process.env.NODE_ENV === "development";
        
        if (isDev) {
            try {
                const fs = await import("fs/promises");
                const path = await import("path");
                const filePath = path.join(process.cwd(), "public", "uploads", file_bucket_id);
                await fs.unlink(filePath);
            } catch (err) {
                console.log("Local file missing or already deleted");
            }
        } else {
            const command = new DeleteObjectsCommand({
                Bucket: bucketName,
                Delete: {
                    Objects: [{ Key: `${userId}/${file_bucket_id}` }],
                },
            });
            await s3Client.send(command);
        }
    }
    
    return NextResponse.json({
        okay: true,
        message: "Successfully deleted files",
    }, {status : 200})
}