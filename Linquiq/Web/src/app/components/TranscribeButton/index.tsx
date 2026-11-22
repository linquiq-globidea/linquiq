"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { decodeAudioForTransformers } from "@/lib/client/decodeAudio";
import { Button, CircularProgress, Typography, Box } from "@mui/material";
import { useFileStore, type File } from "@/app/components/State Manager/appManager";

export const TranscribeButton = ({ fileUrl, fileId }: { fileUrl: string; fileId: string }) => {
    const router = useRouter();
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [progress, setProgress] = useState<string>("Initializing worker...");
    const [transcript, setTranscript] = useState<string | null>(null);
    const [isModelReady, setIsModelReady] = useState(false);
    
    const workerRef = useRef<Worker | null>(null);

    const saveTranscriptAsNote = useCallback(async (text: string) => {
        setProgress("Saving as note...");
        try {
            // Convert transcript string into text Blob
            const textBlob = new Blob([text], { type: 'text/plain' });
            const fileName = `Transcript.txt`;

            // Include common permutations of name/size/type to satisfy different potential validation schemas
            const payload = {
                name: fileName,
                fileName: fileName,
                type: 'text/plain',
                contentType: 'text/plain',
                size: textBlob.size,
                contentLength: textBlob.size
            };

            // Request secure AWS S3 upload URL
            const helperRes = await fetch('/api/files/upload-helper', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ files: [payload] })
            });

            // Extract the exact error message from your backend if validation fails
            if (!helperRes.ok) {
                const errData = await helperRes.json().catch(() => ({}));
                throw new Error(`Upload Helper Error: ${errData.message || helperRes.statusText}`);
            }
            
            const { urls, keys } = await helperRes.json();

            // Upload text blob directly to S3 bucket
            const uploadRes = await fetch(urls[0], {
                method: 'PUT',
                headers: { 'Content-Type': 'text/plain' },
                body: textBlob
            });

            if (!uploadRes.ok) throw new Error("Failed to upload to S3");

            // Let ArangoDB register it as a new file/note
            const verifyRes = await fetch('/api/files/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    keys: [keys[0]],
                    fileNames: [fileName]
                })
            });

            if (!verifyRes.ok) {
                const errData = await verifyRes.json().catch(() => ({}));
                throw new Error(`Verify Error: ${errData.message || verifyRes.statusText}`);
            }

            setProgress("Grouping into a Linq...");

            // Extract the new transcript's database ID
            const verifyData = await verifyRes.json();
            const createdFile = verifyData.files?.[0] || verifyData.data?.[0] || verifyData.data || verifyData;
            let newTranscriptId = createdFile.id || createdFile._key || createdFile._id;

            if (!newTranscriptId) {
                throw new Error("Could not extract new file ID from verify response");
            }
            
            // Strip collection prefix if present
            if (newTranscriptId.includes('/')) {
                newTranscriptId = newTranscriptId.split('/').pop();
            }

            const connectRes = await fetch('/api/files/connect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    file_ids: [fileId, newTranscriptId],
                    name: "Audio Transcription"
                })
            });
            
            if (!connectRes.ok) {
                const errData = await connectRes.json().catch(() => ({}));
                throw new Error(`Connect Error: ${errData.message || connectRes.statusText}`);
            }
            
            const connectData = await connectRes.json();
            const created = connectData.data;

            // Directly link audio and transcript
            await fetch('/api/files/link', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({   
                    links: [{ 
                        file_from : newTranscriptId,
                        file_to: fileId,
                        relationship: "TRANSCRIPT_OF"
                    }]
                })
            });

            setProgress("Saved & Linqed!");
            
            // Refresh the UI to show the new Linq
            const { UpdateFiles } = useFileStore.getState();
            const newLinqRow = created?.linq ?? created?.bundle; 
            const filesToUpdate: File[] = [];

            // maps the backend JSON response to the File type expected by the frontend state manager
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

            // map and push 
            const mappedLinq = mapToFileState(newLinqRow); 
            if (mappedLinq) filesToUpdate.push(mappedLinq);

            const mappedNote = mapToFileState(createdFile);
            if (mappedNote) filesToUpdate.push(mappedNote);

            if (filesToUpdate.length > 0) { 
                UpdateFiles(filesToUpdate);
            }

        } catch (error) {
            const err = error as Error;
            console.error("Failed to save note:", err);
            // Display the exact backend error in the UI
            setProgress(`Failed to save to DB: ${err.message}`);
        }
    }, [fileId, router]);

    useEffect(() => {
        workerRef.current = new Worker(new URL('@/lib/client/whisper.worker.ts', import.meta.url), {
            type: 'module'
        });

        workerRef.current.onmessage = (event) => {
            const { status, text, error } = event.data;
            
            if (status === "init") {
                setProgress("Loading AI Model (this may take a minute)...");
                workerRef.current?.postMessage({ type: 'load' });
            } else if (status === "ready") {
                setProgress("Model ready!");
                setIsModelReady(true);
            } else if (status === "transcribing") {
                setProgress("Transcribing...");
            } else if (status === "complete") {
                setTranscript(text);
                setIsTranscribing(false);
                saveTranscriptAsNote(text);
            } else if (status === "error") {
                console.error("Worker error:", error);
                setProgress("Error: " + error);
                setIsTranscribing(false);
            }
        };

        return () => {
            workerRef.current?.terminate();
        };
    }, [saveTranscriptAsNote]);

    const handleTranscribe = async () => {
        if (!workerRef.current || !fileUrl) return;
        
        try {
            setIsTranscribing(true);
            setProgress("Downloading audio...");

            const audioData = await decodeAudioForTransformers(fileUrl);
            
            setProgress("Starting transcription...");
            
            workerRef.current.postMessage({ 
                type: 'transcribe', 
                audioData: audioData 
            });
            
        } catch (error) {
            console.error("Transcription failed:", error);
            setProgress("Transcription failed.");
            setIsTranscribing(false);
        }
    };

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 2 }}>
            {!transcript && (
                <Button 
                    variant="contained" 
                    onClick={handleTranscribe} 
                    disabled={isTranscribing || !isModelReady}
                    sx={{ width: "fit-content" }}
                >
                    {isTranscribing 
                        ? progress 
                        : isModelReady 
                            ? "Transcribe Audio" 
                            : progress}
                </Button>
            )}

            {isTranscribing && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                    <CircularProgress size={20} />
                    <Typography variant="body2" color="text.secondary">
                        {progress}
                    </Typography>
                </Box>
            )}

            {transcript && (
                <Box sx={{ p: 2, bgcolor: "rgba(255,255,255,0.05)", borderRadius: 1 }}>
                    <Typography variant="subtitle2" color="primary" gutterBottom>
                        Transcription:
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                        {transcript}
                    </Typography>
                    {!isTranscribing && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                            {progress}
                        </Typography>
                    )}
                </Box>
            )}
        </Box>
    );
};