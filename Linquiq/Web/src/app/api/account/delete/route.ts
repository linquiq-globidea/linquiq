import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { getAuthedUserId } from "@/lib/server/getAuthedUserId";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { aql } from "arangojs";
import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { s3Client, bucketName } from "@/lib/server/s3/module.s3client";
import { logSafeError } from "@/lib/safeLog";

async function deleteS3Prefix(userId: string): Promise<void> {
  if (!bucketName) return;
  let token: string | undefined;
  do {
    const page = await s3Client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: `${userId}/`,
        ContinuationToken: token,
      })
    );
    const objects = (page.Contents ?? [])
      .map((obj) => obj.Key)
      .filter((key): key is string => Boolean(key))
      .map((Key) => ({ Key }));
    if (objects.length > 0) {
      await s3Client.send(
        new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: { Objects: objects },
        })
      );
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

/** Deletes this user's files, S3 objects, and Clerk account. */
export async function POST(request: NextRequest) {
  const userId = await getAuthedUserId(request);
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    // Fetch user file IDs
    const fileCursor = await db.query<{ id: string }>(aql`
      FOR e IN ${entriesCol}
        FILTER e.owner_id == ${userId}
        RETURN { id: e.id }
    `);
    const rows = await fileCursor.all();
    const ids = rows.map((r) => r.id);

    if (ids.length > 0) {
      // Remove links associated with user files
      await db.query(aql`
        FOR l IN ${linksCol}
          FILTER l.from_id IN ${ids} OR l.to_id IN ${ids}
          REMOVE l IN ${linksCol}
      `);

      // Remove user entries
      await db.query(aql`
        FOR e IN ${entriesCol}
          FILTER e.owner_id == ${userId}
          REMOVE e IN ${entriesCol}
      `);
    }

    try {
      await deleteS3Prefix(userId);
    } catch (err) {
      logSafeError("account delete s3", err);
    }

    const client = await clerkClient();
    await client.users.deleteUser(userId);

    return NextResponse.json({ okay: true }, { status: 200 });
  } catch (err) {
    logSafeError("account delete", err);
    return NextResponse.json(
      { message: "Could not delete account" },
      { status: 500 }
    );
  }
}