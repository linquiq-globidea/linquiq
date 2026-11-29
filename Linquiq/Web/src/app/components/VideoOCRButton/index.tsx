"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Alert, Box, Button, LinearProgress, TextField, Typography } from "@mui/material";
import { extractVideoText, type VideoOcrProgress } from "@/lib/client/extractVideoText";
import { uploadNote } from "@/lib/server/uploadNote";
import createLinq from "@/lib/server/Linq/createLinq";
import { useFileStore, type File } from "@/app/components/State Manager/appManager";

type Status = "idle" | "running" | "ready" | "saving" | "saved";

type ArangoNote = { _key?: string; id?: string } | null;

type Props = {
   
    src: string;
   
    fileId: string;
    fileName?: string;

    videoRef: RefObject<HTMLVideoElement | null>;
};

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


export const VideoOCRButton = ({ src, fileId, fileName, videoRef }: Props) => {
    const [hasVideoTrack, setHasVideoTrack] = useState(false);
    const [status, setStatus] = useState<Status>("idle");
    const [progress, setProgress] = useState<VideoOcrProgress | null>(null);
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const check = () => setHasVideoTrack(video.videoWidth > 0);
        check();
        video.addEventListener("loadedmetadata", check);
        return () => video.removeEventListener("loadedmetadata", check);
    }, [videoRef, src]);

   
    useEffect(() => () => abortRef.current?.abort(), []);

    const handleExtract = async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setStatus("running");
        setProgress(null);
        setText("");
        setError(null);
        setNotice(null);

        try {
            const result = await extractVideoText(src, {
                signal: controller.signal,
                onProgress: setProgress,
            });
            if (controller.signal.aborted) return;

            if (!result.text.trim()) {
                setStatus("idle");
                setNotice("No readable text was found in this video.");
                return;
            }
            setText(result.text);
            setStatus("ready");
        } catch (e) {
            if (e instanceof DOMException && e.name === "AbortError") {
                setStatus("idle");
                return;
            }
            console.error("Video OCR failed:", e);
            setError(e instanceof Error ? e.message : "Could not read text from this video.");
            setStatus("idle");
        }
    };

    const handleCancel = () => abortRef.current?.abort();

    const handleSave = async () => {
        const content = text.trim();
        if (!content || status === "saving") return;

        setStatus("saving");
        setError(null);
        setNotice(null);

        try {
            const title = `Video text - ${fileName?.trim() || "video"}`;
            const note = (await uploadNote(title, content)) as ArangoNote;
            const noteId = String(note?._key ?? note?.id ?? "");
            if (!noteId) throw new Error("The note was saved but its ID could not be read.");

            // Group the video and its note, like audio transcription does.
            let created: Awaited<ReturnType<typeof createLinq>> | null = null;
            try {
                created = await createLinq([fileId, noteId], "Video Text");
            } catch (linkError) {
                console.error("Saved note but could not link it:", linkError);
            }

            const rows = [toStoreFile(created?.linq), toStoreFile(note)].filter(
                (row): row is File => row !== null
            );
            if (rows.length > 0) useFileStore.getState().UpdateFiles(rows);

            setStatus("saved");
            setNotice(
                created
                    ? "Saved as a note and grouped with this video in a Linq."
                    : "Saved as a note, but it could not be linked to the video."
            );
        } catch (e) {
            console.error("Failed to save video text:", e);
            setError(e instanceof Error ? e.message : "Could not save the text as a note.");
            setStatus("ready");
        }
    };

    if (!hasVideoTrack) return null;

    const progressLabel =
        progress && progress.phase === "scanning"
            ? `Scanning frame ${progress.frame} of ${progress.totalFrames}…`
            : "Downloading video…";

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 2 }}>
            {status === "idle" && (
                <Button variant="contained" onClick={handleExtract} sx={{ width: "fit-content" }}>
                    Extract text from video
                </Button>
            )}

            {status === "running" && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                        {progressLabel}
                    </Typography>
                    <LinearProgress
                        variant={progress?.phase === "scanning" ? "determinate" : "indeterminate"}
                        value={progress?.percent ?? 0}
                    />
                    <Button size="small" onClick={handleCancel} sx={{ width: "fit-content" }}>
                        Cancel
                    </Button>
                </Box>
            )}

            {error && <Alert severity="error">{error}</Alert>}
            {notice && <Alert severity={status === "saved" ? "success" : "info"}>{notice}</Alert>}

            {(status === "ready" || status === "saving" || status === "saved") && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                    <TextField
                        label="Text found in video"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        disabled={status !== "ready"}
                        multiline
                        minRows={4}
                        maxRows={16}
                        fullWidth
                    />
                    {status !== "saved" && (
                        <Box sx={{ display: "flex", gap: 1 }}>
                            <Button
                                variant="contained"
                                onClick={handleSave}
                                disabled={status === "saving" || !text.trim()}
                            >
                                {status === "saving" ? "Saving…" : "Save as note"}
                            </Button>
                            <Button onClick={handleExtract} disabled={status === "saving"}>
                                Scan again
                            </Button>
                        </Box>
                    )}
                </Box>
            )}
        </Box>
    );
};