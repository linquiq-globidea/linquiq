import { logSafeError } from "@/lib/safeLog";
import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { s3Client, bucketName } from "@/lib/server/s3/module.s3client";
import { getFileDataForUser } from "@/lib/server/getFileData";
import {
  MAX_FILE_BYTES,
  mimeForFileName,
  normalizeMimeType,
  safeContentDispositionFilename,
} from "@/lib/server/uploadValidation";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ file_id: string }> }
) {
  const userId = await getAuthedUserId(_request);
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { file_id } = await params;
  const fileData = await getFileDataForUser(file_id, userId);
  if (!fileData) {
    return NextResponse.json(
        { message: "File not found" },
        { status: 404 }
    );
}

// Notes created from OCR or transcription store their text in ArangoDB.
if (!fileData.file_id) {
    const content = (
        fileData as typeof fileData & { content?: unknown }
    ).content;

    if (
        String(fileData.type).toLowerCase() !== "note" ||
        typeof content !== "string"
    ) {
        return NextResponse.json(
            { message: "File not found" },
            { status: 404 }
        );
    }

    // Escape HTML and preserve line breaks for the existing note preview.
    const safeHtml = content
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
        .replace(/\r\n|\r|\n/g, "<br />");

    return new NextResponse(safeHtml, {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
}

  const safeName = safeContentDispositionFilename(fileData.name);
  const fallbackMime = mimeForFileName(fileData.name) || "application/octet-stream";

  // Only get from S3
  try {
    const objectKey = `${userId}/${fileData.file_id}`;
    const head = await s3Client.send(
      new HeadObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
      })
    );
    if ((head.ContentLength ?? 0) > MAX_FILE_BYTES) {
      return NextResponse.json({ message: "File too large" }, { status: 413 });
    }

    const result = await s3Client.send(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
      })
    );

    if (!result.Body) {
      return NextResponse.json({ message: "Empty object" }, { status: 404 });
    }

    const bytes = await result.Body.transformToByteArray();
    const contentType = normalizeMimeType(result.ContentType) || fallbackMime;

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    logSafeError("content stream", err);
    return NextResponse.json(
      { message: "Error reading file content" },
      { status: 500 }
    );
  }
}