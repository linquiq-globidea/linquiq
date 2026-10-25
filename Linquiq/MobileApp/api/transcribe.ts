import { saveTranscription } from "../db/transcriptionRepo";
import { apiPost } from "./client";

export type TranscriptionResult = {
  okay: boolean;
  fileId: string;
  text: string;
};

/**
 * Transcribe an audio recording that has already
 * been uploaded to Linquiq's server.
 */
export async function transcribeAudio(
  serverFileId: string
): Promise<string> {
  const result = await apiPost<TranscriptionResult>(
    "/transcribe",
    { fileId: serverFileId }
  );

  if (!result.okay) {
    throw new Error("Audio transcription failed");
  }

await saveTranscription(serverFileId, result.text);
return result.text;
}
