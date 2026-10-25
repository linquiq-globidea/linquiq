import { logSafeError } from "@/lib/safeLog";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { s3Client, bucketName } from "@/lib/server/s3/module.s3client";
import { getFileDataForUser } from "@/lib/server/getFileData";
import {
  MAX_FILE_BYTES,
  mimeForFileName,
  normalizeMimeType,
  safeContentDispositionFilename,
} from "@/lib/server/uploadValidation";
import { readFile, stat } from "fs/promises";
import path from "path";

/**
 * Authenticated same-origin content stream.
 * Used for private PDF preview so the browser never sends S3 URLs to Google.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ file_id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { file_id } = await params;
  const fileData = await getFileDataForUser(file_id, userId);
  if (!fileData?.file_id) {
    return NextResponse.json({ message: "File not found" }, { status: 404 });
  }

  const safeName = safeContentDispositionFilename(fileData.name);
  const fallbackMime = mimeForFileName(fileData.name) || "application/octet-stream";
  const isDev = process.env.NODE_ENV === "development";

  // --- LOCAL DEVELOPMENT BYPASS ---
  if (isDev) {
    try {
      const filePath = path.join(process.cwd(), "public", "uploads", fileData.file_id);
      const fileStats = await stat(filePath);

      if (fileStats.size > MAX_FILE_BYTES) {
        return NextResponse.json({ message: "File too large" }, { status: 413 });
      }

      const fileBuffer = await readFile(filePath);

      return new NextResponse(fileBuffer, {
        status: 200,
        headers: {
          "Content-Type": fallbackMime,
          "Content-Length": String(fileStats.size),
          "Content-Disposition": `inline; filename="${safeName}"`,
          "Cache-Control": "private, max-age=60",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (err) {
      logSafeError("local content stream", err);
      return NextResponse.json(
        { message: "Error reading file content" },
        { status: 500 }
      );
    }
  }

  // --- PRODUCTION AWS S3 LOGIC ---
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
        "Cache-Control": "private, max-age=60",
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