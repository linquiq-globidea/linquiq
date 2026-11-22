"use client"

import { logSafeError } from "@/lib/safeLog"
import "./style.css"
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight"
import Placeholder from "@tiptap/extension-placeholder"
import StarterKit from "@tiptap/starter-kit"
import { EditorContent, useEditor } from "@tiptap/react"

import { all, createLowlight } from "lowlight"
import React, { useEffect, useState } from "react"

import { useFileStore } from "@/app/components/State Manager/appManager"
import { sanitizeHtml } from "@/lib/client/sanitizeHtml"
import { getDisplayFileName } from "@/lib/client/getFileType"
import { privateFileSrc } from "@/lib/client/privateFileSrc"

const lowlight = createLowlight(all)

const PLACEHOLDER = "Start typing...."

/** Convert plain-text files (e.g. .txt/.md transcripts or OCR notes) into safe HTML paragraphs if they don't already contain HTML tags. */
function formatContentForEditor(raw: string): string {
    if (/<\/?[a-z][\s\S]*>/i.test(raw)) {
        return sanitizeHtml(raw)
    }
    const escaped = raw
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\r\n|\r|\n/g, "<br />")
    return `<p>${escaped}</p>`
}

export const TextEditor = () => {
    const uploadFilesAction = useFileStore((state) => state.uploadFiles)
    const updateTextFile = useFileStore((state) => state.updateTextFile)
    const editingFile = useFileStore((state) => state.editingFile)
    const SetEditingFile = useFileStore((state) => state.SetEditingFile)
    const SetLayoutState = useFileStore((state) => state.SetLayoutState)
    const SetActionLoading = useFileStore((state) => state.SetActionLoading)

    const [noteTitle, setNoteTitle] = useState("")
    const [loadingContent, setLoadingContent] = useState(false)

    const editor = useEditor({
        extensions: [
            StarterKit,
            CodeBlockLowlight.configure({
                lowlight,
            }),
            Placeholder.configure({
                placeholder: PLACEHOLDER,
                showOnlyWhenEditable: true,
            }),
        ],
        content: ``,
        immediatelyRender: false,
    })

    useEffect(() => {
        if (!editor) return

        if (!editingFile) {
            setNoteTitle("")
            editor.commands.clearContent()
            return
        }

        let cancelled = false
        const displayTitle = getDisplayFileName(editingFile.name, editingFile.type) || ""
        setNoteTitle(displayTitle)

        const loadExistingContent = async () => {
            const url = privateFileSrc(editingFile.id)
            if (!url) return
            setLoadingContent(true)
            try {
                const res = await fetch(url, { cache: "no-store" })
                if (!res.ok) throw new Error("Failed to load file content")
                const text = await res.text()
                if (!cancelled) {
                    editor.commands.setContent(formatContentForEditor(text))
                }
            } catch (err) {
                logSafeError("load note for edit", err)
            } finally {
                if (!cancelled) {
                    setLoadingContent(false)
                }
            }
        }

        loadExistingContent()

        return () => {
            cancelled = true
        }
    }, [editingFile?.id, editor])

    if (!editor) {
        return null
    }

    return (
        <div className="text-editor-root">
            <div className="text-editor-body">
                <input
                    type="text"
                    className="text-editor-title-input"
                    placeholder={editingFile ? "Note title..." : "Note title (optional)..."}
                    value={noteTitle}
                    maxLength={80}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    aria-label="Note title"
                />
                {loadingContent ? (
                    <div style={{ padding: "1rem", opacity: 0.65, fontSize: "0.85rem" }}>
                        Loading file content...
                    </div>
                ) : (
                    <EditorContent editor={editor} className="text-editor-content-root" />
                )}
            </div>
            <button
                type="button"
                className="text-editor-save"
                disabled={loadingContent}
                onClick={async () => {
                    const noteText = sanitizeHtml(editor.getHTML())
                    const plainText = editor.getText().replace(/\s+/g, " ").trim()
                    const customTitle = noteTitle.trim()

                    if (editingFile) {
                        try {
                            SetActionLoading(true, "Updating note...")
                            const ok = await updateTextFile(
                                editingFile.id,
                                noteText,
                                customTitle || getDisplayFileName(editingFile.name, editingFile.type)
                            )
                            if (ok) {
                                SetEditingFile(undefined)
                                SetLayoutState(0)
                            }
                        } catch (err) {
                            logSafeError("note update", err)
                        } finally {
                            SetActionLoading(false)
                        }
                        return
                    }

                    const fallbackTitle =
                        customTitle.length > 0
                            ? customTitle
                            : plainText.length >= 15
                              ? plainText.slice(0, 15)
                              : plainText.length >= 4
                                ? plainText
                                : plainText.length > 0
                                  ? plainText
                                  : "Untitled Note"
                    const resolvedTitle = fallbackTitle.replace(/[\\/:*?"<>|]/g, "-")

                    const notefile = new File([noteText], resolvedTitle + ".txt", {
                        type: "text/plain",
                    })
                    const dataTransfer = new DataTransfer()
                    dataTransfer.items.add(notefile)
                    const fileList = dataTransfer.files
                    try {
                        SetActionLoading(true, "Saving note...")
                        await uploadFilesAction(fileList, null)
                        editor.commands.clearContent()
                        setNoteTitle("")
                    } catch (err) {
                        logSafeError("note upload", err)
                    } finally {
                        SetActionLoading(false)
                    }
                }}
            >
                {editingFile ? "Save Changes" : "Save"}
            </button>
        </div>
    )
}