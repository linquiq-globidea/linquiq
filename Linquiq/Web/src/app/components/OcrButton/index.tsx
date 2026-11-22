"use client";
import { useState, useCallback } from "react";
import { extractImageText } from "@/lib/client/extractImageText";
import { Button, CircularProgress, Typography, Box } from "@mui/material";
import { useFileStore, type File } from "@/app/components/State Manager/appManager";

export const OcrButton = ({
    fileUrl,
    fileId,
    fileName,
}: {
    fileUrl: string;
    fileId: string;
    fileName?: string;
}) => {
    const [isExtracting, setIsExtracting] = useState(false);
    const [progress, setProgress] = useState<string>("Extract Text (OCR)");
    const [extractedText, setExtractedText] = useState<string | null>(null);

    const saveOcrAsNote = useCallback(async (text: string) => {
        setProgress("Saving as note...");
        try {
            const textBlob = new Blob([text], { type: "text/plain" });
            const baseName = (fileName || "Image")
                .replace(/\.[^.]+$/, "")
                .replace(/[\/\\..]/g, "_")
                .trim()
                .slice(0, 50) || "Image";
            const noteFileName = `OCR - ${baseName}.txt`;

            const payload = {
                name: noteFileName,
                fileName: noteFileName,
                type: "text/plain",
                contentType: "text/plain",
                size: textBlob.size,
                contentLength: textBlob.size,
            };

            // Requests presigned S3 PUT URL
            const helperRes = await fetch("/api/files/upload-helper", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ files: [payload] }),
            });

            if (!helperRes.ok) {
                const errData = await helperRes.json().catch(() => ({}));
                throw new Error(`Upload Helper Error: ${errData.message || helperRes.statusText}`);
            }

            const { urls, keys } = await helperRes.json();

            // Uploads text blob to S3
            const uploadRes = await fetch(urls[0], {
                method: "PUT",
                headers: { "Content-Type": "text/plain" },
                body: textBlob,
            });

            if (!uploadRes.ok) throw new Error("Failed to upload OCR text to S3");

            // Verifies upload & register in ArangoDB
            const verifyRes = await fetch("/api/files/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    keys: [keys[0]],
                    fileNames: [noteFileName],
                }),
            });

            if (!verifyRes.ok) {
                const errData = await verifyRes.json().catch(() => ({}));
                throw new Error(`Verify Error: ${errData.message || verifyRes.statusText}`);
            }

            setProgress("Grouping into a Linq...");

            const verifyData = await verifyRes.json();
            const createdFile =
                verifyData.files?.[0] || verifyData.data?.[0] || verifyData.data || verifyData;
            let newNoteId = createdFile.id || createdFile._key || createdFile._id;

            if (!newNoteId) {
                throw new Error("Could not extract new file ID from verify response");
            }

            if (newNoteId.includes("/")) {
                newNoteId = newNoteId.split("/").pop();
            }

            // Bundlse the source image and OCR note into a Linq
            const connectRes = await fetch("/api/files/connect", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    file_ids: [fileId, newNoteId],
                    name: "Image OCR",
                }),
            });

            if (!connectRes.ok) {
                const errData = await connectRes.json().catch(() => ({}));
                throw new Error(`Connect Error: ${errData.message || connectRes.statusText}`);
            }

            const connectData = await connectRes.json();
            const created = connectData.data;

            // Directly links OCR note to the source image in the graph
            await fetch("/api/files/link", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    links: [
                        {
                            file_from: newNoteId,
                            file_to: fileId,
                            relationship: "TRANSCRIPT_OF",
                        },
                    ],
                }),
            });

            setProgress("Saved & Linqed!");

            // Hydrates Zustand store immediately
            const { UpdateFiles } = useFileStore.getState();
            const newLinqRow = created?.linq ?? created?.bundle;
            const filesToUpdate: File[] = [];

            const mapToFileState = (data: unknown): File | null => {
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

            const mappedLinq = mapToFileState(newLinqRow);
            if (mappedLinq) filesToUpdate.push(mappedLinq);

            const mappedNote = mapToFileState(createdFile);
            if (mappedNote) filesToUpdate.push(mappedNote);

            if (filesToUpdate.length > 0) {
                UpdateFiles(filesToUpdate);
            }
        } catch (error) {
            const err = error as Error;
            console.error("Failed to save OCR note:", err);
            setProgress(`Failed to save to DB: ${err.message}`);
        }
    }, [fileId, fileName]);

    const handleExtractOcr = async () => {
        if (!fileUrl || isExtracting) return;

        try {
            setIsExtracting(true);
            setProgress("Downloading image...");

            const response = await fetch(fileUrl);
            if (!response.ok) throw new Error("Failed to fetch image file");
            const imageBlob = await response.blob();

            setProgress("Extracting text (0%)...");
            const text = await extractImageText(imageBlob, (pct) => {
                setProgress(`Extracting text (${pct}%)...`);
            });

            if (!text || !text.trim()) {
                setProgress("No readable text found in image.");
                setIsExtracting(false);
                return;
            }

            setExtractedText(text);
            setIsExtracting(false);
            await saveOcrAsNote(text);
        } catch (error) {
            console.error("OCR extraction failed:", error);
            setProgress("OCR extraction failed.");
            setIsExtracting(false);
        }
    };

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 2 }}>
            {!extractedText && (
                <Button
                    variant="contained"
                    onClick={handleExtractOcr}
                    disabled={isExtracting}
                    sx={{ width: "fit-content" }}
                >
                    {isExtracting ? progress : "Extract Text (OCR)"}
                </Button>
            )}

            {isExtracting && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                    <CircularProgress size={20} />
                    <Typography variant="body2" color="text.secondary">
                        {progress}
                    </Typography>
                </Box>
            )}

            {extractedText && (
                <Box sx={{ p: 2, bgcolor: "rgba(255,255,255,0.05)", borderRadius: 1 }}>
                    <Typography variant="subtitle2" color="primary" gutterBottom>
                        Extracted Text (OCR):
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                        {extractedText}
                    </Typography>
                    {!isExtracting && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                            {progress}
                        </Typography>
                    )}
                </Box>
            )}
        </Box>
    );
};