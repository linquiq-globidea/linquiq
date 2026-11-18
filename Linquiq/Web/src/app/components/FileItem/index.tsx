"use client"
import { useState, useEffect, useRef } from "react"
import type { File } from "../State Manager/appManager"
import { useFileStore } from "../State Manager/appManager"
import { FileType } from "../TypeTags"
import { getDisplayFileName, getFileType } from "@/lib/client/getFileType"
import { SquareArrowOutUpRight, Eye, Copy, Check, Pencil, PencilLine, X, Network } from "lucide-react"

export type FileItemCheckboxPayload = {
    fileId: string
    rowIndex: number
    shiftKey: boolean
    checked: boolean
}

export const FileItem = ({
    file,
    rowIndex,
    onCheckboxChange,
}: {
    file: File
    rowIndex: number
    onCheckboxChange: (payload: FileItemCheckboxPayload) => void
}) => {
    const [onEnter, SetOnEnter] = useState({ width: "100%" })
    const [viewportWidth, setViewportWidth] = useState(
        typeof window !== "undefined" ? window.innerWidth : 0
    )
    const [copied, setCopied] = useState(false)

    // Inline title editing state
    const [isRenaming, setIsRenaming] = useState(false)
    const [titleDraft, setTitleDraft] = useState("")
    const [isSavingTitle, setIsSavingTitle] = useState(false)
    const titleInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        const handleResize = () => {
            setViewportWidth(window.innerWidth)
        }

        window.addEventListener("resize", handleResize)
        return () => window.removeEventListener("resize", handleResize)
    }, [])

    const isSelected = useFileStore((state) => state.selectedFiles.has(file.id))
    const checkboxRef = useRef<HTMLInputElement>(null)

    const SetPreviewFile = useFileStore((state) => state.SetPreviewedFile)
    const SetLayoutState = useFileStore((state) => state.SetLayoutState)
    const layoutState = useFileStore((state) => state.layoutState)
    const previewedFile = useFileStore((state) => state.previewedFile)
    const editingFile = useFileStore((state) => state.editingFile)
    const SetEditingFile = useFileStore((state) => state.SetEditingFile)
    const renameFile = useFileStore((state) => state.renameFile)
    const openInGraph = useFileStore((state) => state.openInGraph)

    const peekOpenForThisFile = layoutState === 1 && previewedFile?.id === file.id
    const editorOpenForThisFile = layoutState === 2 && editingFile?.id === file.id
    const isTextFile = getFileType(file.type) === "Note"

    useEffect(() => {
        if (checkboxRef?.current) {
            checkboxRef.current.checked = isSelected
        }
    }, [isSelected])

    useEffect(() => {
        SetOnEnter({ width: "0%" })
    }, [])

    useEffect(() => {
        if (isRenaming) {
            titleInputRef.current?.focus()
            titleInputRef.current?.select()
        }
    }, [isRenaming])

    const displayName = getDisplayFileName(file.name, file.type)

    const togglePeek = () => {
        if (peekOpenForThisFile) {
            SetLayoutState(0)
            SetPreviewFile(undefined)
            return
        }
        SetPreviewFile(file)
        SetLayoutState(1)
    }

    const toggleEditNote = () => {
        if (editorOpenForThisFile) {
            SetLayoutState(0)
            SetEditingFile(undefined)
            return
        }
        SetEditingFile(file)
        SetLayoutState(2)
    }

    const startRenaming = (e: React.MouseEvent) => {
        e.stopPropagation()
        setTitleDraft(displayName || file.name)
        setIsRenaming(true)
    }

    const cancelRenaming = (e?: React.MouseEvent) => {
        e?.stopPropagation()
        setIsRenaming(false)
        setTitleDraft("")
    }

    const commitRename = async (e?: React.SyntheticEvent) => {
        e?.stopPropagation()
        const trimmed = titleDraft.trim()
        if (!trimmed || trimmed === displayName) {
            setIsRenaming(false)
            return
        }
        setIsSavingTitle(true)
        try {
            await renameFile(file.id, trimmed)
            setIsRenaming(false)
        } finally {
            setIsSavingTitle(false)
        }
    }

    return (
        <div>
            <div className={`row${isSelected ? " row-selected" : ""}`} style={{ cursor: "default" }}>
                <label className={"select-column"} onClick={(e) => e.stopPropagation()}>
                    <input
                        type={"checkbox"}
                        ref={checkboxRef}
                        onChange={(e) => {
                            e.stopPropagation()
                            const ne = e.nativeEvent as MouseEvent
                            onCheckboxChange({
                                fileId: file.id,
                                rowIndex,
                                shiftKey: Boolean(ne.shiftKey),
                                checked: e.target.checked,
                            })
                        }}
                    />
                </label>
                <div
                    className={"column column--file-actions"}
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-start",
                        minWidth: 0,
                    }}
                >
                    <div className="file-item-actions" role="group" aria-label="File actions">
                        <button
                            type="button"
                            className="file-item-action"
                            title="Open in Graph View and locate cluster"
                            aria-label={`Open ${displayName} in Graph View`}
                            onClick={(e) => {
                                e.stopPropagation()
                                openInGraph(file.id)
                            }}>
                            <span>Graph</span>
                            <Network size={13} strokeWidth={2.25} aria-hidden />
                        </button>
                        <button
                            type="button"
                            className="file-item-action"
                            title="Open in new tab"
                            aria-label={`Open ${displayName} in new tab`}
                            onClick={(e) => {
                                e.stopPropagation()
                                window.open(`${window.location.origin}/preview/${file.id}`, "_blank")
                            }}
                        >
                            <span>Open</span>
                            <SquareArrowOutUpRight size={13} strokeWidth={2.25} aria-hidden />
                        </button>
                        <button
                            type="button"
                            className="file-item-action"
                            title={copied ? "Copied!" : "Copy file URL"}
                            aria-label={copied ? "Copied!" : `Copy link to ${displayName}`}
                            onClick={(e) => {
                                e.stopPropagation()
                                navigator.clipboard
                                    .writeText(`${window.location.origin}/preview/${file.id}`)
                                    .then(() => {
                                        setCopied(true)
                                        setTimeout(() => setCopied(false), 1500)
                                    })
                            }}
                        >
                            {copied ? (
                                <Check size={13} strokeWidth={2.25} aria-hidden />
                            ) : (
                                <Copy size={13} strokeWidth={2.25} aria-hidden />
                            )}
                        </button>
                        <button
                            type="button"
                            className="file-item-action"
                            title={peekOpenForThisFile ? "Close peek" : "Peek — side preview"}
                            aria-label={
                                peekOpenForThisFile
                                    ? `Close peek for ${displayName}`
                                    : `Peek ${displayName} in side panel`
                            }
                            aria-pressed={peekOpenForThisFile}
                            onClick={(e) => {
                                e.stopPropagation()
                                togglePeek()
                            }}
                        >
                            <span>Peek</span>
                            <Eye size={13} strokeWidth={2.25} aria-hidden />
                        </button>
                        {isTextFile && (
                            <button
                                type="button"
                                className="file-item-action"
                                title={editorOpenForThisFile ? "New Note" : "Edit text file"}
                                aria-label={
                                    editorOpenForThisFile
                                        ? `Close editor for ${displayName}`
                                        : `Edit ${displayName}`
                                }
                                aria-pressed={editorOpenForThisFile}
                                onClick={(e) => {
                                    e.stopPropagation()
                                    toggleEditNote()
                                }}
                            >
                                <span>Edit</span>
                                <PencilLine size={13} strokeWidth={2.25} aria-hidden />
                            </button>
                        )}
                    </div>
                </div>
                <div className={"column"}>{new Date(file.createdAt).toLocaleString()}</div>
                <div className={"column"}>
                    {FileType(file.type, layoutState == 0 || viewportWidth < 768, true)}
                </div>
                <div className={"column"}>{file.creator_email}</div>
                <div
                    className={"column"}
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.35rem",
                        minWidth: 0,
                    }}
                    onDoubleClick={startRenaming}
                >
                    {isRenaming ? (
                        <div
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "0.25rem",
                                width: "100%",
                                minWidth: 0,
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <input
                                ref={titleInputRef}
                                type="text"
                                value={titleDraft}
                                disabled={isSavingTitle}
                                maxLength={80}
                                aria-label={`Rename ${displayName}`}
                                onChange={(e) => setTitleDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault()
                                        commitRename(e)
                                    } else if (e.key === "Escape") {
                                        e.preventDefault()
                                        cancelRenaming()
                                    }
                                }}
                                style={{
                                    flex: 1,
                                    minWidth: 0,
                                    padding: "0.2rem 0.45rem",
                                    fontSize: "0.75rem",
                                    borderRadius: "calc(var(--border-rad) * 0.75)",
                                    border: "1px solid var(--bundle-color-2)",
                                    background: "rgba(0, 0, 0, 0.28)",
                                    color: "var(--foreground)",
                                    outline: "none",
                                }}
                            />
                            <button
                                type="button"
                                className="file-item-action"
                                title="Save title"
                                aria-label="Save title"
                                disabled={isSavingTitle}
                                onClick={commitRename}
                                style={{ padding: "0.2rem 0.35rem" }}
                            >
                                <Check size={12} strokeWidth={2.5} aria-hidden />
                            </button>
                            <button
                                type="button"
                                className="file-item-action"
                                title="Cancel rename"
                                aria-label="Cancel rename"
                                disabled={isSavingTitle}
                                onClick={cancelRenaming}
                                style={{ padding: "0.2rem 0.35rem" }}
                            >
                                <X size={12} strokeWidth={2.5} aria-hidden />
                            </button>
                        </div>
                    ) : (
                        <>
                            <span
                                title={`${displayName} (double-click to rename)`}
                                style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                    flex: "0 1 auto",
                                    minWidth: 0,
                                }}
                            >
                                {displayName}
                            </span>
                            <button
                                type="button"
                                className="file-item-title-edit"
                                title={`Rename ${displayName}`}
                                aria-label={`Rename ${displayName}`}
                                onClick={startRenaming}
                            >
                                <Pencil size={12} strokeWidth={2} aria-hidden />
                            </button>
                        </>
                    )}
                </div>
                <div
                    style={{
                        position: "absolute",
                        right: "0",
                        height: "100%",
                        ...onEnter,
                        backgroundColor: "var(--background)",
                        borderRadius: "var(--border-rad)",
                        transition: "width 0.5s ease-in-out 0.2s",
                        pointerEvents: "none",
                    }}
                    aria-hidden
                />
            </div>
        </div>
    )
}