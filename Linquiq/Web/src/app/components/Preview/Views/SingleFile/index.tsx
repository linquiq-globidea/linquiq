"use client"

import { useEffect, useRef, useState } from "react";
import { getFileType } from "@/lib/client/getFileType";
import { sanitizeHtml } from "@/lib/client/sanitizeHtml";
import { PrivateDocumentPreview } from "@/app/components/Preview/PrivateDocumentPreview";
import { privateFileSrc } from "@/lib/client/privateFileSrc";
import { VideoTranscript } from "@/app/components/Preview/VideoTranscript";
import { VideoOCRButton } from "@/app/components/VideoOCRButton";
import { SuggestedLinks } from "@/app/components/Preview/SuggestedLinks";

const NoteView = ({ fileUrl }: { fileUrl: string }) => {
    const [fileSrc, setFileSrc] = useState<string | undefined>(undefined);

    useEffect(() => {
        const getFileSrc = async () => {
            const fileSrcRes = await fetch(fileUrl);
            const fileText = await fileSrcRes.text();
            setFileSrc(sanitizeHtml(fileText));
        };
        getFileSrc();
    }, [fileUrl]);

    if (!fileSrc) return <div>Loading...</div>;

    return (
        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div dangerouslySetInnerHTML={{ __html: fileSrc }} />
        </div>
    );
};

export const SingleFilePreview = ({
    fileType,
    fileId,
    fileName,
}: {
    fileUrl?: string;
    fileType: string;
    fileId?: string;
    fileName?: string;
}) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const displayType = getFileType(fileType);
    const privateSrc = privateFileSrc(fileId);
    const mediaSrc = privateSrc;

    if (!mediaSrc && displayType !== "Document") {
        return <div>File not found.</div>;
    }

    switch (displayType) {
        case "Document":
            return (
                <PrivateDocumentPreview
                    fileId={fileId}
                    fileType={fileType}
                    fileName={fileName}
                />
            );
        case "Image":
            return (
                <img
                    src={mediaSrc}
                    alt=""
                    style={{
                        width: "100%",
                        borderRadius: "var(--border-rad)",
                        objectFit: "contain",
                        objectPosition: "center",
                    }}
                />
            );
        case "Recording":
            return (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                <video
                src={mediaSrc}
                ref={videoRef}
                autoPlay
                muted
                style={{
                    width: "100%",
                    borderRadius: "var(--border-rad)",
                    objectFit: "contain",
                    objectPosition: "center",
                }}
                controls
                />
                <VideoTranscript src={mediaSrc!} />
                <VideoOCRButton key={fileId} src={mediaSrc!} fileId={fileId!} fileName={fileName} videoRef={videoRef} />
                </div>
                );

        case "Note":
            return privateSrc ? ( 
                <div style={{display: "flex", flexDirection: "column", height: "100%" }}> 
                    <NoteView fileUrl={privateSrc} />
                    <SuggestedLinks currentFileId={fileId!} />
                </div>
            ) : <div>File not found.</div>;
        default:
            return <div>Unsupported preview type.</div>;
    }
};
