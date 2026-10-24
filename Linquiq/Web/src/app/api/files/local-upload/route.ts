import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";

export async function PUT(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const key = searchParams.get("key");

    if (!key) {
      return NextResponse.json({ error: "No key provided" }, { status: 400 });
    }

    // Read the file buffer from the request
    const buffer = Buffer.from(await request.arrayBuffer());
    
    // Ensure the public/uploads folder exists
    const uploadDir = path.join(process.cwd(), "public", "uploads");
    await mkdir(uploadDir, { recursive: true });

    // Save the file
    const filePath = path.join(uploadDir, key);
    await writeFile(filePath, buffer);

    return NextResponse.json({ success: true, key }, { status: 200 });
  } catch (error) {
    console.error("Local mock upload error:", error);
    return NextResponse.json({ error: "Failed to save file locally" }, { status: 500 });
  }
}