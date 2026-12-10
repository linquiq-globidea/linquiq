/**
 * Outbox worker — drains pending upload/delete/bundle jobs from SQLite
 * and pushes them to the server using the existing api/upload.ts flow.
 *
 * Call drainOutbox() whenever a sync is triggered.
 * It is safe to call concurrently — a guard flag prevents double-runs.
 */

import { saveLocal } from '../sync/saveLocal';
import { uploadFile, uploadNoteText } from '../api/upload';
import { transcribeAudio } from '../api/transcribe';
import { logPerf } from '../utils/perfLog';
import { devLog, errorMessage } from '../utils/safeLog';
import { DEFAULT_LINQ_NAME, truncateNameForLog, newLocalFileId} from '../utils/helpers';
import { deleteFileById, renameFile } from '../api/files';
import { createBundle, addFilesToBundle, removeFilesFromBundle, invalidateBundleContentsCache } from '../api/bundles';
import {
  getPendingJobs,
  removeJob,
  incrementRetry,
  enqueue,
  type OutboxPayload,
} from '../db/outbox';
import type { OutboxRow } from '../db/schema';
import { markFileSynced, markBundleSynced, resolveChildIdsForBundle, getBundleById, upsertBundle, resolveSyncedFileId } from '../db/fileRepo';
import { migrateListThumbCache } from '../utils/listThumbCache';
import { extractImageText } from '../utils/extractImageText';

const MAX_RETRIES = 5;
const MAX_BUNDLE_OR_AUX_RETRIES = 3;

/** Uploads before deletes before create_bundle so child server ids exist when resolving. */
function sortOutboxJobs(jobs: OutboxRow[]): OutboxRow[] {
  const opRank = (op: string) => {
    if (op === 'upload_file' || op === 'upload_blob') return 0;
    if (op === 'transcribe_audio') return 1;
    if (op === 'ocr_image') return 1;
    if (op === 'delete') return 2;
    if (op === 'create_bundle') return 3;
    if (op === 'add_to_bundle' || op === 'remove_from_bundle' || op === 'rename_bundle' || op === 'rename_file') return 4;
    return 9;
  };
  return [...jobs].sort((a, b) => {
    const d = opRank(a.op) - opRank(b.op);
    return d !== 0 ? d : a.created_at - b.created_at;
  });
}

/** Exponential backoff delay in ms for a given retry count. */
function backoffMs(retries: number): number {
  return Math.min(1000 * 2 ** retries, 30_000); // max 30s
}

let _draining = false;

/**
 * Process all pending outbox jobs.
 * Each job is attempted once per call; if it fails the retry counter
 * increments and it will be re-tried on the next call.
 * Jobs that exceed MAX_RETRIES are removed from the queue (except create_bundle,
 * which may legitimately wait a long time for child uploads).
 */
export async function drainOutbox(opts?: { force?: boolean }): Promise<void> {
  if (_draining) return;
  _draining = true;
  const force = Boolean(opts?.force);
  const drainStarted = Date.now();
  try {
    const jobs = sortOutboxJobs(await getPendingJobs());

    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      let payload: OutboxPayload;
      try {
        payload = JSON.parse(job.payload) as OutboxPayload;
      } catch {
        console.warn(`[outbox] Job ${job.id} has invalid payload — removing`);
        await removeJob(job.id);
        continue;
      }

      const isAuxOrBundleOp =
        payload.op === 'create_bundle' ||
        payload.op === 'transcribe_audio' ||
        payload.op === 'ocr_image' ||
        payload.op === 'add_to_bundle' ||
        payload.op === 'remove_from_bundle' ||
        payload.op === 'rename_bundle' ||
        payload.op === 'rename_file';

      const maxAllowedRetries = isAuxOrBundleOp
        ? MAX_BUNDLE_OR_AUX_RETRIES
        : MAX_RETRIES;

      if (job.retries >= maxAllowedRetries) {
        console.warn(
          `[outbox] Dropping ${payload.op} job#${job.id} after ${job.retries} retries`
        );
        if (payload.op === 'create_bundle') {
          await markBundleSynced(payload.localBundleId).catch(() => undefined);
        }
        await removeJob(job.id);
        continue;
      }

      if (!force) {
        const ageMs = Date.now() - job.created_at;
        const minAge = job.retries > 0 ? backoffMs(job.retries - 1) : 0;
        if (ageMs < minAge) continue;
      }

      const jobLabel =
        payload.op === 'upload_file' || payload.op === 'upload_blob'
          ? truncateNameForLog((payload as any).name, 6)
          : payload.op === 'delete'
            ? `del id…${String((payload as any).serverId ?? '').slice(-6)}`
            : payload.op === 'create_bundle'
              ? 'create_linq'
              : payload.op === 'add_to_bundle'
                ? 'add_to_linq'
                : payload.op === 'remove_from_bundle'
                  ? 'remove_from_linq'
                  : payload.op === 'rename_bundle'
                    ? 'rename_linq'
                    : payload.op === 'rename_file'
                      ? 'rename_file'
                      : String(job.op);
      const jobStarted = Date.now();
      devLog(`[outbox] start ${payload.op} · ${jobLabel}`);
      try {
        await processJob(payload);
        await removeJob(job.id);
        if (payload.op === 'upload_file') {
          const pending = await getPendingJobs();
          const knownIds = new Set(jobs.map((j) => j.id));

          for (const newJob of sortOutboxJobs(pending)) {
            if (!knownIds.has(newJob.id)) {
              jobs.push(newJob);
              knownIds.add(newJob.id);
            }
          }
        }
        if (__DEV__) {
          logPerf('outbox', `${payload.op} ok · ${jobLabel}`, jobStarted);
        }
      } catch (err) {
        const msg = String((err as any)?.message ?? err);
        if (
          (payload.op === 'create_bundle' ||
            payload.op === 'add_to_bundle' ||
            payload.op === 'remove_from_bundle' ||
            payload.op === 'rename_bundle' ||
            payload.op === 'rename_file') &&
          (msg.includes('child not synced yet') ||
            msg.includes('bundle not synced yet') ||
            msg.includes('file not synced yet'))
        ) {
          console.warn(
            `[outbox] ${payload.op} · waiting on child uploads · job#${job.id} · ${jobLabel}`
          );
          await incrementRetry(job.id);
          continue;
        }
        console.warn(
          `[outbox] ${payload.op} failed · ${jobLabel} · job#${job.id} · ${Date.now() - jobStarted}ms · ${errorMessage(err)}`
        );
        await incrementRetry(job.id);
      }
    }
    if (__DEV__ && jobs.length > 0) {
      logPerf('outbox', `drain ${jobs.length} job(s)`, drainStarted);
    }
  } finally {
    _draining = false;
  }

  const remaining = await getPendingJobs();
    if (remaining.length > 0) {
      console.warn(
        '[outbox] remaining after drain:',
        remaining.map((j) => ({ id: j.id, op: j.op, retries: j.retries }))
      );
    }

}

async function processJob(payload: OutboxPayload): Promise<void> {
  switch (payload.op) {
    case 'upload_file': {

      const { localId, fileUri, name } = payload;
      // Extract base filename so backend validation passes
      const safeFilename = String(name ?? "").split(/[\/\\]/).pop() || "upload.bin";
      const { serverFileId } = await uploadFile(fileUri, safeFilename, localId);

      // The `url` returned by uploadFile is the presigned PUT URL (write-only).
      // Storing it as the display URL would cause PDFs/images to show garbage.
      // Pass null so the local file:// path stays as the display URL until
      // pullAndMerge fetches the correct presigned GET URL from the server.
      await markFileSynced(localId, serverFileId, undefined);

      if (serverFileId && serverFileId !== localId) {

        await migrateListThumbCache(localId, serverFileId).catch(() => undefined);
      }

       // Queue Whisper only for voice recordings.
      if (serverFileId && /^voice_.*\.(m4a|wav)$/i.test(safeFilename)) {
        await enqueue({
          op: 'transcribe_audio',
          serverFileId,
        });
      }

      break;
    }
    case 'transcribe_audio': {
      const { serverFileId } = payload;

      // PREVIOUSLY: Sends the audio to Whisper and saves the transcript in SQLite. 
      // CURRENTLY (Might be temporary): Sends the audio to Next.js backend to get text
      const text = await transcribeAudio(serverFileId);

      // Link transcription to a note
      if (text && text.trim()) { 
        const noteId = newLocalFileId();
        const bundleId = newLocalFileId(); 

        // create new note file locally
        await saveLocal({ 
          localId: noteId, 
          name: `Transcription.txt`, 
          type: "Note", 
          contentType: "txt", 
          content: text,
          creator: "me",
        }); 

        // create linq for original audio and new note 
        await upsertBundle({ 
          id: bundleId, 
          name: "Voice Memo", 
          type: "Link", 
          created_at: new Date().toISOString(), 
          creator: "me",
          child_ids: JSON.stringify([serverFileId, noteId]),
          dirty: 1,
          deleted: 0,
        }); 

        // Queue bundle creation to sync to ArangoDB 
        await enqueue({ 
          op: "create_bundle", 
          localBundleId: bundleId, 
          childLocalIds: [serverFileId, noteId],
        });
      }

      break;
    }

    case 'ocr_image': {
      const { localImageId, imageUri, imageName } = payload;
      const text = await extractImageText(imageUri);
      
      // Link OCR result to a note
      if (text && text.trim()) {
        const targetImageId = (await resolveSyncedFileId(localImageId)) ?? localImageId;
        const noteId = newLocalFileId();
        const bundleId = newLocalFileId();
        const cleanBase =
          String(imageName ?? 'Image')
            .replace(/\.[^.]+$/, '')
            .replace(/[\\/:*?"<>|]/g, '_')
            .trim()
            .slice(0, 45) || 'Image';

        // create new note file locally
        await saveLocal({
          localId: noteId,
          name: `OCR - ${cleanBase}.txt`,
          type: 'Note',
          contentType: 'txt',
          content: text,
          creator: 'me',
        });

        // create linq for original image and new note
        await upsertBundle({
          id: bundleId,
          name: 'Image OCR',
          type: 'Link',
          created_at: new Date().toISOString(),
          creator: 'me',
          child_ids: JSON.stringify([targetImageId, noteId]),
          dirty: 1,
          deleted: 0,
        });

        // Queue bundle creation to sync to ArangoDB
        await enqueue({
          op: 'create_bundle',
          localBundleId: bundleId,
          childLocalIds: [targetImageId, noteId],
        });
      }
      break;
    }

    case 'upload_blob': {
      const { localId, content, name } = payload;
      // String PUT — do not use Blob or FileSystem.uploadAsync on Expo Go.
      const { serverFileId } = await uploadNoteText(String(content ?? ''), name, localId);
      await markFileSynced(localId, serverFileId, undefined);
      break;
    }

    case 'delete': {
      const { serverId } = payload;
      // Ignore opt- ids that were never synced — nothing to delete on server
      if (String(serverId).startsWith('opt-')) return;
      try {
        await deleteFileById(serverId);
      } catch (e) {
        const msg = String((e as any)?.message ?? e);
        // Already deleted elsewhere (e.g. web) — treat as success so job completes.
        if (/\b404\b/i.test(msg) || /not\s*found/i.test(msg)) return;
        throw e;
      }
      break;
    }

    case 'create_bundle': {
      const { localBundleId } = payload;
      const row = await getBundleById(localBundleId);
      const childLocalIds =
        row?.bundledFileIds?.length
          ? row.bundledFileIds
          : payload.childLocalIds ?? [];
      const folderName = String(row?.name ?? "").trim() || DEFAULT_LINQ_NAME;
      const realIds =
        childLocalIds.length > 0
          ? await resolveChildIdsForBundle(childLocalIds)
          : [];
      const result = await createBundle(realIds, folderName, localBundleId);
      if (!result?.okay) throw new Error(result?.message ?? 'createBundle failed');
      const serverBundleId = result?.data?.bundle?.id;
      if (serverBundleId) {
        await markBundleSynced(localBundleId, serverBundleId, realIds);
        invalidateBundleContentsCache(String(serverBundleId));
      } else {
        await markBundleSynced(localBundleId, undefined, realIds);
      }
      break;
    }

    case 'add_to_bundle': {
      const { bundleId, childLocalIds } = payload;
      if (String(bundleId).startsWith('opt-')) {
        throw new Error('add_to_bundle: bundle not synced yet');
      }
      const realIds = await resolveChildIdsForBundle(childLocalIds);
      if (realIds.length === 0) return;
      await addFilesToBundle(bundleId, realIds);
      invalidateBundleContentsCache(bundleId);
      break;
    }

    case 'remove_from_bundle': {
      const { bundleId, childLocalIds } = payload;
      if (String(bundleId).startsWith('opt-')) {
        throw new Error('remove_from_bundle: bundle not synced yet');
      }
      const realIds = await resolveChildIdsForBundle(childLocalIds);
      if (realIds.length === 0) return;
      await removeFilesFromBundle(bundleId, realIds);
      invalidateBundleContentsCache(bundleId);
      break;
    }

    case 'rename_bundle': {
      const { bundleId, name } = payload;
      if (String(bundleId).startsWith('opt-')) {
        throw new Error('rename_bundle: bundle not synced yet');
      }
      await renameFile(bundleId, name);
      break;
    }

    case 'rename_file': {
      const { fileId, name } = payload;
      if (String(fileId).startsWith('opt-')) {
        throw new Error('rename_file: file not synced yet');
      }
      await renameFile(fileId, name);
      break;
    }

    default:
      console.warn(`[outbox] Unknown op: ${(payload as any).op}`);
  }
}
