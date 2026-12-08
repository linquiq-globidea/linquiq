"use client"

import { useEffect, useRef, useState } from "react";
import { extractAudio16k } from "@/lib/client/extractAudio";

type Phase = "idle" | "extracting" | "loading" | "transcribing" | "done" | "error";

const AudioTranscript = ({ src }: { src: string }) => {
    const [phase, setPhase] = useState<Phase>("idle");
    const [progress, setProgress] = useState<number | null>(null);
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const workerRef = useRef<Worker | null>(null);

    useEffect(() => () => workerRef.current?.terminate(), []);

    const run = async () => {
        setError(null);
        setText("");
        setProgress(null);
        try {
            setPhase("extracting");
            const audio = await extractAudio16k(src);

            const worker = new Worker(
                new URL("../../../lib/client/whisper.worker.ts", import.meta.url),
                { type: "module" }
            );
            workerRef.current = worker;

            worker.onmessage = (e: MessageEvent) => {
                const d = e.data;
                if (d.status === "loading") {
                    setPhase("loading");
                } else if (d.status === "progress") {
                    if (typeof d.progress?.progress === "number") setProgress(Math.round(d.progress.progress));
                } else if (d.status === "transcribing") {
                    setPhase("transcribing");
                    setProgress(null);
                } else if (d.status === "complete") {
                    if (d.text) {
                        setText(d.text);
                        setPhase("done");
                    } else {
                        setError("No speech was detected in this video.");
                        setPhase("error");
                    }
                    worker.terminate();
                } else if (d.status === "error") {
                    setError("Transcription failed. Try again.");
                    setPhase("error");
                    worker.terminate();
                }
            };

            worker.postMessage({ type: "transcribe", audio });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Transcription failed.");
            setPhase("error");
        }
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setError("Couldn't copy. Select the text and copy it manually.");
        }
    };

    const busy = phase === "extracting" || phase === "loading" || phase === "transcribing";
    const status =
        phase === "extracting" ? "Reading audio from video..."
        : phase === "loading" ? `Downloading speech model${progress !== null ? ` (${progress}%)` : ""}...`
        : phase === "transcribing" ? "Transcribing..."
        : "";

    if (phase === "done") {
        return (
            <div style={{ border: "1px solid rgba(255,255,255,0.15)", borderRadius: "var(--border-rad)", padding: "0.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                    <strong>Transcript</strong>
                    <button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
                </div>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{text}</p>
            </div>
        );
    }

    return (
        <div>
            <button type="button" onClick={run} disabled={busy}>
                {busy ? status : "Transcribe video"}
            </button>
            {error && <p role="alert" style={{ color: "#f87171", marginTop: "0.5rem" }}>{error}</p>}
        </div>
    );
};


export const VideoTranscript = ({ src }: { src: string }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <AudioTranscript src={src} />
    </div>
);