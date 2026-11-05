
"use server";

import { randomUUID } from "crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { aql } from "arangojs";

import { db } from "@/db";
import { COLLECTIONS } from "@/db/schema";
import { getAuthedUserId } from "./getAuthedUserId";
import { linkFiles } from "./linkFiles";
import { clerkClient } from "@clerk/nextjs/server";
import { randomUUID } from "crypto";

export const uploadNote = async (
    title: string,
    content: string,
    parentBundleId?: string
) => {
    const userId = await getAuthedUserId();

    if (!userId) throw new Error("Unauthorized");

    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const email = user.primaryEmailAddress?.emailAddress ?? "";

    const entryId = randomUUID();
    const timestamp = new Date().toISOString();

    const entriesCol = db.collection(COLLECTIONS.ENTRIES);
    const linksCol = db.collection(COLLECTIONS.LINKS);

    const cursor = await db.query(aql`
        INSERT {
            _key: ${entryId},
            id: ${entryId},
            owner_id: ${userId},
            creator_id: ${userId},
            creator_email: ${email},
            creator: ${userId},
            name: ${title},
            content: ${content},
            type: "Note",
            contentType: "txt",
            file_id: null,
            createdAt: ${timestamp},
            created_at: ${timestamp}
        } INTO ${entriesCol}
        RETURN NEW
    `);

    const newNote = await cursor.next();

    if (newNote) {
        await db.query(aql`
            INSERT {
                _from: CONCAT("users/", ${userId}),
                _to: ${newNote._id},
                synced_at: DATE_NOW()
            } INTO ${linksCol}
        `);
    }

    if (parentBundleId && newNote) {
        await linkFiles([newNote._key], parentBundleId, userId);
    }

    return newNote;
};
