"use client";
import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, IconButton, Typography } from "@mui/material";
import { extractQrLinks } from "@/lib/client/extractQrLinks";
import { qrWarningText, type QrLink } from "@/lib/client/qrLinks";
import { uploadNote } from "@/lib/server/uploadNote";
import createLinq from "@/lib/server/Linq/createLinq";
import { useFileStore, type File } from "@/app/components/State Manager/appManager";

type ScanState =
  | { status: "idle" }
  | { status: "scanning" }
  | { status: "done"; links: QrLink[] }
  | { status: "error"; message: string };

/** Progress of "Create note" for one link. */
type NoteState = "saving" | "saved" | "unlinked" | "error";

/** Shape of the Arango document uploadNote returns. */
type ArangoNote = { _key?: string; id?: string } | null;

type Props = {
  imageSrc: string;
  /** Entry id of the image. When given, the new note is grouped with it in a Linq. */
  fileId?: string;
  fileName?: string;
};

// Maps a backend row to the File shape the client store expects.
const toStoreFile = (data: unknown): File | null => {
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const id = String(obj.id ?? obj._key ?? "");
  if (!id) return null;
  return {
    id,
    creator_id: String(obj.creator_id ?? ""),
    name: String(obj.name ?? "Untitled"),
    type: String(obj.type ?? "unknown"),
    description: typeof obj.description === "string" ? obj.description : null,
    file_id: typeof obj.file_id === "string" ? obj.file_id : null,
    createdAt: String(obj.createdAt ?? obj.created_at ?? new Date().toISOString()),
    creator_email: typeof obj.creator_email === "string" ? obj.creator_email : null,
  };
};

const noteButtonLabel = (state: NoteState | undefined): string => {
  switch (state) {
    case "saving":
      return "Saving…";
    case "saved":
      return "Note saved & linked";
    case "unlinked":
      return "Note saved (not linked)";
    case "error":
      return "Retry note";
    default:
      return "Create note";
  }
};

/**
 * "Scan QR code" for an image preview. QR contents are untrusted, so:
 * - they are rendered as plain text (React escapes them),
 * - only http(s) links get an Open link, with rel="noopener noreferrer nofollow",
 * - nothing is ever opened or saved automatically.
 *
 * Each result can be saved as a note, which is grouped with the image in a Linq.
 */
export const QrLinks = ({ imageSrc, fileId, fileName }: Props) => {
  const [state, setState] = useState<ScanState>({ status: "idle" });
  const [copied, setCopied] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, NoteState>>({});

  // A different image invalidates the previous result.
  useEffect(() => {
    setState({ status: "idle" });
    setNotes({});
  }, [imageSrc]);

  const scan = async () => {
    const src = imageSrc;
    setNotes({});
    setState({ status: "scanning" });
    try {
      const links = await extractQrLinks(src);
      setState((prev) => (prev.status === "scanning" ? { status: "done", links } : prev));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not scan this image.";
      setState((prev) => (prev.status === "scanning" ? { status: "error", message } : prev));
    }
  };

  const copy = async (raw: string) => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(raw);
      setTimeout(() => setCopied((c) => (c === raw ? null : c)), 1500);
    } catch {
      // Clipboard can be blocked; the text is still selectable on screen.
    }
  };

  // Remove one result. Closing the last one returns to the scan button.
  const dismiss = (raw: string) => {
    setState((prev) => {
      if (prev.status !== "done") return prev;
      const links = prev.links.filter((l) => l.raw !== raw);
      return links.length > 0 ? { status: "done", links } : { status: "idle" };
    });
  };

  const createNote = async (link: QrLink) => {
    const current = notes[link.raw];
    if (current === "saving" || current === "saved" || current === "unlinked") return;
    setNotes((p) => ({ ...p, [link.raw]: "saving" }));

    try {
      const target = link.url ?? link.raw;
      const title = `QR link - ${link.host ?? link.raw.slice(0, 40)}`;
      const content = fileName ? `${target}\n\nFound in: ${fileName}` : target;

      const note = (await uploadNote(title, content)) as ArangoNote;
      const noteId = String(note?._key ?? note?.id ?? "");
      if (!noteId) throw new Error("The note was saved but its ID could not be read.");

      // Group the image and its note, like audio transcription and video OCR do.
      let created: Awaited<ReturnType<typeof createLinq>> | null = null;
      if (fileId) {
        try {
          created = await createLinq([fileId, noteId], "QR Link");
        } catch (linkError) {
          console.error("Saved note but could not link it:", linkError);
        }
      }

      const rows = [toStoreFile(created?.linq), toStoreFile(note)].filter(
        (row): row is File => row !== null
      );
      if (rows.length > 0) useFileStore.getState().UpdateFiles(rows);

      setNotes((p) => ({ ...p, [link.raw]: !fileId || created ? "saved" : "unlinked" }));
    } catch (e) {
      console.error("Failed to save QR link as a note:", e);
      setNotes((p) => ({ ...p, [link.raw]: "error" }));
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Button
        variant="contained"
        onClick={scan}
        disabled={state.status === "scanning"}
        sx={{ width: "fit-content" }}
      >
        {state.status === "scanning" ? "Scanning…" : "Scan QR code"}
      </Button>

      {state.status === "scanning" && <CircularProgress size={20} />}
      {state.status === "error" && <Alert severity="error">{state.message}</Alert>}
      {state.status === "done" && state.links.length === 0 && (
        <Typography variant="body2" sx={{ color: "common.white" }}>
          No QR code found in this image.
        </Typography>
      )}

      {state.status === "done" &&
        state.links.map((link, i) => {
          const noteState = notes[link.raw];
          const noteDone = noteState === "saved" || noteState === "unlinked";
          return (
            <Box
              key={`${i}-${link.raw}`}
              sx={{
                position: "relative",
                p: 1.5,
                pr: 5,
                border: "1px solid rgba(255,255,255,0.35)",
                borderRadius: 1,
                color: "common.white",
              }}
            >
              <IconButton
                size="small"
                onClick={() => dismiss(link.raw)}
                aria-label="Close link"
                sx={{ position: "absolute", top: 4, right: 4, color: "common.white" }}
              >
                ✕
              </IconButton>

              {link.kind === "web" && (
                <Typography variant="subtitle2" sx={{ color: "common.white" }}>
                  {link.host}
                </Typography>
              )}
              {link.kind === "unsafe" && (
                <Typography variant="body2" color="error">
                  Unsafe link type ({link.scheme}:) – not openable
                </Typography>
              )}
              {link.warnings.map((w) => (
                <Typography key={w} variant="caption" color="error" sx={{ display: "block" }}>
                  ⚠ {qrWarningText(w)}
                </Typography>
              ))}
              <Typography
                variant="body2"
                sx={{ wordBreak: "break-all", mt: 0.5, color: "common.white" }}
              >
                {link.raw}
              </Typography>

              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
                {link.kind === "web" && link.url && (
                  <Button
                    size="small"
                    component="a"
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    Open
                  </Button>
                )}
                <Button size="small" onClick={() => copy(link.raw)}>
                  {copied === link.raw ? "Copied" : "Copy"}
                </Button>
                {link.kind !== "unsafe" && (
                  <Button
                    size="small"
                    onClick={() => createNote(link)}
                    disabled={noteState === "saving" || noteDone}
                    color={noteState === "error" ? "error" : "primary"}
                  >
                    {noteButtonLabel(noteState)}
                  </Button>
                )}
                {noteDone && (
                  <Button
                    size="small"
                    onClick={() => useFileStore.getState().SetLayoutState(0)}
                  >
                    Close note
                  </Button>
                )}
              </Box>
            </Box>
          );
        })}
    </Box>
  );
};