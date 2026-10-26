import OpenAI, { toFile } from "openai";
import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import { getFileDataForUser } from "@/lib/server/getFileData";
import { s3Client, bucketName } from "@/lib/server/s3/module.s3client";
import { readFile, stat } from "fs/promises";
import path from "path";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const AUDIO_EXTENSIONS = new Set([
  "mp3", "mp4", "mpeg", "mpga", "m4a", "wav", "webm", "ogg", "flac",
]);

export async function POST(request: NextRequest) {
  try {
    // Authenticate web or mobile user
    const userId = await getAuthedUserId(request);

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Read the uploaded recording's file ID
    let body: { fileId?: unknown };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const fileId = typeof body?.fileId === "string" ? body.fileId : "";

    if (!fileId) {
      return NextResponse.json({ error: "Missing fileId" }, { status: 400 });
    }

    // Verify file ownership
    const file = await getFileDataForUser(fileId, userId);

    if (!file?.file_id) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const fileName = String(file.name ?? "");
    const extension = fileName.split(".").pop()?.toLowerCase() ?? "";

    if (!AUDIO_EXTENSIONS.has(extension)) {
      return NextResponse.json({ error: "Unsupported audio format" }, { status: 400 });
    }

    const isDev = process.env.NODE_ENV === "development";
    let bytes: Uint8Array;
    let contentType = "application/octet-stream";

    if (isDev) {
      // LOCAL DEVELOPMENT BYPASS: Read audio from local uploads folder
      try {
        const filePath = path.join(process.cwd(), "public", "uploads", file.file_id);
        const fileStats = await stat(filePath);

        if (fileStats.size <= 0 || fileStats.size > MAX_AUDIO_BYTES) {
          return NextResponse.json(
            { error: "Audio must be between 1 byte and 25 MB" },
            { status: 413 }
          );
        }

        const fileBuffer = await readFile(filePath);
        bytes = new Uint8Array(fileBuffer);
        contentType = `audio/${extension === "mp3" ? "mpeg" : extension}`;
      } catch (err) {
        console.error("Local audio read failed", err);
        return NextResponse.json({ error: "Audio file missing locally" }, { status: 404 });
      }
    } else {
      // PRODUCTION AWS S3 LOGIC
      const objectKey = `${userId}/${file.file_id}`;

      const head = await s3Client.send(
        new HeadObjectCommand({ Bucket: bucketName, Key: objectKey })
      );

      const size = head.ContentLength ?? 0;

      if (size <= 0 || size > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          { error: "Audio must be between 1 byte and 25 MB" },
          { status: 413 }
        );
      }

      const object = await s3Client.send(
        new GetObjectCommand({ Bucket: bucketName, Key: objectKey })
      );

      if (!object.Body) {
        return NextResponse.json({ error: "Audio file is empty" }, { status: 404 });
      }

      bytes = await object.Body.transformToByteArray();

      if (bytes.length === 0 || bytes.length > MAX_AUDIO_BYTES) {
        return NextResponse.json({ error: "Invalid audio size" }, { status: 413 });
      }
      
      contentType = head.ContentType || "application/octet-stream";
    }

    // API key is read only on the backend
    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "Transcription service not configured" },
        { status: 503 }
      );
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    // Format the bytes for OpenAI Whisper ingestion
    const audioFile = await toFile(bytes, fileName, { type: contentType });

    // Send audio to Whisper
    const transcription = await openai.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-1",
    });

    return NextResponse.json({
      okay: true,
      fileId,
      text: transcription.text,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Transcription failed" }, { status: 500 });
  }
}