"use client";
import { useState, useRef, useEffect } from "react";
import { decodeAudioForTransformers } from "@/lib/client/decodeAudio";
import { Button, CircularProgress, Typography, Box } from "@mui/material";

export const TranscribeButton = ({ fileUrl, fileId }: { fileUrl: string; fileId: string }) => {
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [progress, setProgress] = useState<string>("Initializing worker...");
    const [transcript, setTranscript] = useState<string | null>(null);
    const [isModelReady, setIsModelReady] = useState(false);
    
    const workerRef = useRef<Worker | null>(null);

    const saveTranscriptAsNote = async (text: string) => {
        setProgress("Saving as note...");
        try {
            // Convert transcript string into text Blob
            const textBlob = new Blob([text], { type: 'text/plain' });
            const fileName = `Transcript.txt`;

            // Request secure AWS S3 upload URL
            const helperRes = await fetch('/api/files/upload-helper', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    files: [{
                        name: fileName,
                        contentType: 'text/plain',
                        contentLength: textBlob.size
                    }]
                })
            });

            if (!helperRes.ok) throw new Error("Failed to get upload URL");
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

            if (verifyRes.ok) {
                setProgress("Saved as Note!");
            } else {
                setProgress("Transcription complete (Failed to save to DB)");
            }
        } catch (error) {
            console.error("Failed to save note", error);
            setProgress("Transcription complete (Failed to save to DB)");
        }
    };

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
    }, []);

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