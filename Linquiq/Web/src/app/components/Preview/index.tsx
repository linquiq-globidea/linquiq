"use client"

import { useEffect, useState, useRef } from "react";
import type { File } from "../State Manager/appManager";
import { useFileStore } from "../State Manager/appManager";
import { FileUrlResult } from "@/lib/server/getFileUrl";
import { getFileType } from "@/lib/client/getFileType"
import { VerticalDiv } from "../UILayout";
import LinqPreview from "./Views/Linq";
import { sanitizeHtml } from "@/lib/client/sanitizeHtml";
import { PrivateDocumentPreview } from "@/app/components/Preview/PrivateDocumentPreview";
import { privateFileSrc } from "@/lib/client/privateFileSrc";
import { TranscribeButton } from "@/app/components/TranscribeButton";
import { VideoOCRButton } from "@/app/components/VideoOCRButton";
import { OcrButton } from "@/app/components/OcrButton";
import { QrLinks } from "@/app/components/QrLinks"; 
import { SuggestedLinks } from "@/app/components/Preview/SuggestedLinks";

const NoteView = ({ fileUrl, refreshKey }: { fileUrl: string; refreshKey?: string | null }) => {
    const [fileSrc, setFileSrc] = useState<string | undefined>(undefined)
    useEffect(()=>{
        const GetFileSrc = async () => {
            const fileSrc = await fetch(fileUrl as string, { cache: "no-store" })
            const fileText = await fileSrc.text()
            setFileSrc(sanitizeHtml(fileText))
        }
        GetFileSrc()
    }, [fileUrl, refreshKey])

    if(!fileSrc){
        return <div>
            Loading...
        </div>
    }
    return (
        <div style={{
            width : "100%",
            height : "100%",
            display : "flex",
            flexDirection : "column",
            gap : "1rem",
            alignItems : "left",
        }}>
            
            <div dangerouslySetInnerHTML={{__html: fileSrc}} />
        </div>
    )
}

export const Preview = () => {
    const previewedFile = useFileStore((state) => state.previewedFile)
    const layoutState = useFileStore((state)=>state.layoutState)

    const [fileUrl, SetFileUrl] = useState<FileUrlResult[] | undefined>(undefined);
    const fileType = getFileType(previewedFile?.type || "");

    const videoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => {
        let cancelled = false
        SetFileUrl(undefined)

        if (!previewedFile || getFileType(previewedFile.type) !== "Linq") {
            return
        }

        const loadLinqMembers = async (file: File) => {
            try {
                const res = await fetch(`/api/files/${encodeURIComponent(file.id)}`, {
                    credentials: "include",
                    cache: "no-store",
                })
                if (!res.ok) throw new Error(`HTTP ${res.status}`)
                const json = await res.json()
                if (!cancelled) {
                    SetFileUrl(Array.isArray(json.Linked) ? json.Linked : [])
                }
            } catch (err) {
                console.error("Failed to load linq preview:", err)
                if (!cancelled) SetFileUrl([])
            }
        }

        loadLinqMembers(previewedFile)
        return () => {
            cancelled = true
        }
    }, [previewedFile])

    useEffect(()=>{
        if(layoutState === 1 && videoRef.current){
            videoRef.current.play().catch(() => {})
        }
        else if(layoutState === 0 && videoRef.current){
            videoRef.current.pause()
        }
    }, [layoutState, videoRef])

    const DisplayFile = () => {
        const id = previewedFile?.id
        const privateSrc = privateFileSrc(id)
        const mediaSrc = privateSrc

        if(fileType === "Linq") {
            if(!fileUrl || fileUrl.length === 0) {
                return <div>This linq has no files yet.</div>
            }
            return <LinqPreview linq_data={fileUrl} />
        }

        if(!mediaSrc && fileType !== "Document"){
            return (<div>
                File not Found or something else when wrong...sorrry!
            </div>)
        }
        switch (fileType){
            case "Document": {
                const entry = fileUrl?.[0]?.data as { id?: string; name?: string; type?: string } | null
                return (
                    <div style={{
                        width : "100%",
                        display : "flex",
                        flexDirection : "column",
                        gap : "1rem",
                    }}>
                        <PrivateDocumentPreview
                            fileId={entry?.id || previewedFile?.id}
                            fileType={previewedFile?.type || entry?.type || "pdf"}
                            fileName={previewedFile?.name || entry?.name}
                        />
                    </div>
                )
            }

            case "Image" : {
                return (
                    <div style={{
                        width : "100%",
                        display : "flex",
                        flexDirection : "column",
                        gap : "1rem",
                    }}>
                        <img src={mediaSrc} alt="" style={{
                            width : "100%",
                            borderRadius : "var(--border-rad)",
                            objectFit : "contain",
                            objectPosition : "center",
                        }} />
                        <QrLinks imageSrc={mediaSrc!} fileId={id!} fileName={previewedFile?.name} />

                        <OcrButton
                            fileId={id!}
                            fileUrl={mediaSrc!}
                            fileName={previewedFile?.name}
                        />
                        <QrLinks imageSrc={mediaSrc!} />
                    </div>
                )
            }

            case "Recording": {
                // ADD THE TRANSCRIBE BUTTON TO MEDIA PREVIEWS
                return (
                    <div style={{
                        width: "100%",
                        display: "flex",
                        flexDirection: "column",
                        gap: "1rem"
                    }}>
                        <video src={mediaSrc} ref={videoRef} autoPlay={true} muted={true} style={{
                            width: "100%",
                            borderRadius: "var(--border-rad)",
                            objectFit: "contain",
                            objectPosition: "center",
                        }} controls={true} />
                        
                        <TranscribeButton fileId={id!} fileUrl={mediaSrc!} />
                        <VideoOCRButton key={id} src={mediaSrc!} fileId={id!} fileName={previewedFile?.name} videoRef={videoRef} />
                    </div>
                )
            }

            case "Note" : {
                return mediaSrc ? (
                    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                        <NoteView fileUrl={mediaSrc} refreshKey={previewedFile?.description}/>
                        <SuggestedLinks currentFileId={id!} />
                    </div>
                ) : <div>File not Found or something else when wrong...sorrry!</div>
            }

            default: {
                return <div>
                    File type unexpected.
                </div>
            }
        }
    }

    return (
        <VerticalDiv style={{width : "100%", height : "100%", minHeight : 0, padding : "1rem", boxSizing : "border-box", overflowY : "auto", overscrollBehaviorY : "none"}}> 
            {fileType==="Linq" && fileUrl !== undefined ? (
                <LinqPreview linq_data={fileUrl} />
            ) : (DisplayFile())}
        </VerticalDiv>
    )
}