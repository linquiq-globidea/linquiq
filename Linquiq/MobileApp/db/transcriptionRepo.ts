
import { getDb } from "./index";

export type SavedTranscription = {
  file_id: string;
  text: string;
  status: string;
  created_at: number;
};

/** Save or update a completed transcription. */
export async function saveTranscription(
  fileId: string,
  text: string
): Promise<void> {
  const db = getDb();

  await db.runAsync(
    `INSERT INTO transcriptions
       (file_id, text, status, created_at)
     VALUES (?, ?, 'completed', ?)
     ON CONFLICT(file_id) DO UPDATE SET
       text = excluded.text,
       status = excluded.status,
       created_at = excluded.created_at`,
    [fileId, text, Date.now()]
  );
}

/** Retrieve a transcription by its server file ID. */
export async function getTranscription(
  fileId: string
): Promise<SavedTranscription | null> {
  const db = getDb();

  return db.getFirstAsync<SavedTranscription>(
    `SELECT file_id, text, status, created_at
     FROM transcriptions
     WHERE file_id = ?`,
    [fileId]
  );
}
export async function getTranscriptionForFile(
  fileId: string
): Promise<SavedTranscription | null> {
  const db = getDb();

  return db.getFirstAsync<SavedTranscription>(
    `SELECT t.file_id, t.text, t.status, t.created_at
     FROM transcriptions t
     LEFT JOIN files f
       ON t.file_id = f.id
     WHERE t.file_id = ?
        OR f.client_id = ?
     LIMIT 1`,
    [fileId, fileId]
  );
}
