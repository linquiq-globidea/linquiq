"use server"

import { aql } from "arangojs";
import { db } from "@/db"; 
import { COLLECTIONS } from "@/db/schema";
import { getAuthedUserId } from "./getAuthedUserId";
import { linkFiles } from "./linkFiles";
import { clerkClient } from "@clerk/nextjs/server";
import { randomUUID } from "crypto";

export const uploadNote = async (title: string, content: string, parentBundleId?: string) => {
    const userId = await getAuthedUserId();
    if (!userId) throw new Error("Unauthorized");

    // Fetch user information 
    const client = await clerkClient(); 
    const user = await client.users.getUser(userId);
    const email = user.primaryEmailAddress?.emailAddress ?? ""

    const noteId = randomUUID();
    const entriesCol = db.collection(COLLECTIONS.ENTRIES);

    // Insert transcription as a Note into ArangoDB
    const cursor = await db.query(aql`
        INSERT {
            _key: ${noteId},
            id: ${noteId},
            name: ${title},
            content: ${content},
            type: "Note",
            contentType: "txt",
            owner_id: ${userId},
            creator_id: ${userId},
            creator_email: ${email},
            createdAt: DATE_ISO8601(DATE_NOW())
        } INTO ${entriesCol}
        RETURN NEW
    `);
    
    const newNote = await cursor.next();

    // If recorded inside a Linq bundle, link them automatically
    if (parentBundleId && newNote) {
        await linkFiles([newNote._key], parentBundleId, userId);
    }

    return newNote;
}