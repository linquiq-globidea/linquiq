"use client"
import { create } from 'zustand'
import { idForLog, logSafeError } from '@/lib/safeLog'

// Updated File type to match your Drizzle schema
export type File = {
    id: string,
    creator_id: string,
    name: string,
    type: string,
    description: string | null,
    file_id: string | null, // S3 key
    createdAt: string,
    creator_email : string | null
}

export type SearchResult = {
    file: File,
    matchedIn: "name" | "content" | "linked-content",
    snippet: string | null,
    matchedChildName?: string
}

interface FileManagerState {
    layoutState: number,
    SetLayoutState: (layoutNum: number) => void,
    files: Map<string, File>,
    SetFiles: (files: File[]) => void,
    UpdateFiles: (files: File[]) => void,
    uploadFiles: (files: FileList, onProgress: null | ((name: string, percent: number) => void)) => Promise<void>,
    deleteFiles: () => Promise<void>,
    loading: boolean,
    SetLoading: (loading: boolean) => void,
    selectedFiles: Set<string>,
    SelectFile: (fileId: string, selected: boolean) => void,
    SetSelectionForIds: (fileIds: string[], selected: boolean) => void,
    ClearSelection: () => void,
    previewedFile : File | undefined,
    SetPreviewedFile : (file : File | undefined) => void,
    error: string | null,
    SetError: (error: string | null) => void,
    searchQuery: string,
    SetSearchQuery: (query: string) => void,
    searchResults: SearchResult[] | null,
    SetSearchResults: (results: SearchResult[] | null) => void,
    searchLoading: boolean,
    actionLoading: boolean,
    actionLabel: string,
    SetActionLoading: (loading: boolean, label?: string) => void,
    qaAnswer: string | null,
    qaSources: File[],
    qaStatus: string | null,
    llmWorkerReady: boolean,
    initLlmWorker: () => void,
    askQuestion: (query: string) => Promise<void>,
    editingFile: File | undefined,
    SetEditingFile: (file: File | undefined) => void,
    renameFile: (fileId: string, newName: string) => Promise<boolean>,
    updateTextFile: (fileId: string, content: string, newName?: string) => Promise<boolean>,
    viewMode: "list" | "graph",
    SetViewMode: (mode: "list" | "graph") => void,
    graphFocusNodeId: string | null,
    SetGraphFocusNodeId: (nodeId: string | null) => void,
    openInGraph: (nodeId: string) => void,
    graphRefreshKey: number, 
    refreshGraph: () => void,
}

type UploadJob = {
    displayName: string,
    uploadFile: globalThis.File,
    storedName: string,
}

const isHeicFile = (file: globalThis.File): boolean => {
    const extension = file.name.split(".").pop()?.toLowerCase();
    const mimeType = file.type.toLowerCase();

    return (
        extension === "heic" ||
        extension === "heif" ||
        mimeType === "image/heic" ||
        mimeType === "image/heif"
    );
};

const toJpgName = (name: string): string => {
    return name.replace(/\.[^.]+$/, ".jpg");
};

const isStillImageFile = (file: globalThis.File): boolean => {
    const type = String(file.type || "").toLowerCase();
    if (type.startsWith("image/") && !type.includes("heic") && !type.includes("heif")) {
        return true;
    }
    return /\.(jpe?g|png|webp|gif)$/i.test(file.name);
};

/** Re-encode still images in the browser so EXIF/GPS is not uploaded. */
const stripImageExif = async (file: globalThis.File): Promise<globalThis.File> => {
    if (!isStillImageFile(file) || typeof createImageBitmap !== "function") {
        return file;
    }
    try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0);
        const png = /\.png$/i.test(file.name) || file.type === "image/png";
        const outType = png ? "image/png" : "image/jpeg";
        const blob: Blob | null = await new Promise((resolve) =>
            canvas.toBlob(resolve, outType, 0.92)
        );
        bitmap.close();
        if (!blob) return file;
        return new globalThis.File([blob], file.name, {
            type: outType,
            lastModified: file.lastModified,
        });
    } catch {
        return file;
    }
};

const convertHeicToJpeg = async (file: globalThis.File): Promise<UploadJob> => {
    if (!isHeicFile(file)) {
        const stripped = await stripImageExif(file);
        return {
            displayName: stripped.name,
            uploadFile: stripped,
            storedName: stripped.name,
        };
    }

    const heic2anyModule = await import("heic2any");
    const conversionResult = await heic2anyModule.default({
        blob: file,
        toType: "image/jpeg",
        quality: 0.9,
    });

    const convertedBlob = Array.isArray(conversionResult) ? conversionResult[0] : conversionResult;
    const jpgName = toJpgName(file.name);
    const convertedFile = new globalThis.File([convertedBlob], jpgName, {
        type: "image/jpeg",
        lastModified: file.lastModified,
    });

    return {
        displayName: file.name,
        uploadFile: convertedFile,
        storedName: jpgName,
    };
};


//Variable is global to the module so that it persists across re-renders of the Zustand store
let llmWorker: Worker | null = null;

export const useFileStore = create<FileManagerState>()((set, get) => ({
    layoutState: 0,
    SetLayoutState: (layoutNum) => set(() => ({ layoutState: layoutNum })),
    
    graphRefreshKey: 0, 
    refreshGraph: () => set((state) => ({ graphRefreshKey: state.graphRefreshKey + 1 })),

    files: new Map<string, File>(),
    SetFiles: (newFiles) => {
        const newMap = new Map<string, File>();
        newFiles.forEach((f: File) => {
            newMap.set(f.id, f)
        })
        set({ files: newMap })
    },
    
    UpdateFiles: (newFiles) => {
        set((state) => {
            const updatedFiles = new Map(state.files);
            newFiles.forEach((file) => {
                updatedFiles.set(file.id, file);
            });
            return { files: updatedFiles };
        });
    },
    
    loading: false,
    SetLoading: (loading) => set({ loading }),

    selectedFiles: new Set<string>(),
    SelectFile: (fileId, selected) => {
        set((state) => {
            const newSelectedFiles = new Set(state.selectedFiles);
            if (selected) {
                newSelectedFiles.add(fileId);
            } else {
                newSelectedFiles.delete(fileId);
            }
            return { selectedFiles: newSelectedFiles };
        });
    },
    SetSelectionForIds: (fileIds, selected) => {
        set((state) => {
            const next = new Set(state.selectedFiles);
            for (const id of fileIds) {
                if (selected) next.add(id);
                else next.delete(id);
            }
            return { selectedFiles: next };
        });
    },
    ClearSelection: () => set({ selectedFiles: new Set() }),

    previewedFile : undefined,
    SetPreviewedFile : ( file ) => {
        set({previewedFile : file})
    },

    error: null,
    SetError: (error) => set({ error }),

    searchQuery: "",
    SetSearchQuery: (query) => set({ searchQuery: query }),
    searchResults: null,
    SetSearchResults: (results) => set({ searchResults: results }),
    searchLoading: false,
    actionLoading: false,
    actionLabel: "",
    SetActionLoading: (loading, label = "") => set({ actionLoading: loading, actionLabel: label }),

    qaAnswer: null,
    qaSources: [],
    qaStatus: null,
    llmWorkerReady: false,

    initLlmWorker: () => {
        if (llmWorker) return;
        if (typeof window === 'undefined') return;

        llmWorker = new Worker(new URL('@/lib/client/llm.worker.ts', import.meta.url), { type: 'module' });
        
        llmWorker.onmessage = (e) => {
            const { status, message, text, error } = e.data;
            if (status === 'init' || status === 'progress') set({ qaStatus: message || 'Loading model...' });
            if (status === 'ready') set({ llmWorkerReady: true, qaStatus: null });
            if (status === 'chunk') set((state) => ({ qaAnswer: (state.qaAnswer || "") + text }));
            if (status === 'complete') set({ qaStatus: null });
            if (status === 'error') set({ qaStatus: `Error: ${error}` });
        };
        
        llmWorker.postMessage({ type: 'load' });
    },

    askQuestion: async (query: string) => {
        const { files, initLlmWorker, llmWorkerReady } = get();
        
        if (!llmWorkerReady) {
            initLlmWorker();
        }

        set({ qaAnswer: "", qaSources: [], qaStatus: "Retrieving connected context..." });

        try {
            // Fetches graph context
            const res = await fetch('/api/files/ask', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: query })
            });
            
            if (!res.ok) throw new Error("Failed retrieval");
            
            const { contextBlock, sources } = await res.json();

            if (!contextBlock) {
                set({ qaAnswer: "No relevant files or connections found.", qaStatus: null });
                return;
            }

            const hydratedSources = sources
                .map((src: { id: string }) => files.get(src.id))
                .filter(Boolean) as File[];
                
            set({ qaSources: hydratedSources, qaStatus: "Generating response..." });

            // Dispatches context to the worker
            llmWorker?.postMessage({ 
                type: 'generate', 
                context: contextBlock, 
                question: query 
            });

        } catch (error) {
            logSafeError("askQuestion failed", error);
            set({ qaAnswer: "Error processing request.", qaStatus: null });
        }
    },

    uploadFiles: async (files, onProgress = null) => {
        const { SetLoading, SetError, UpdateFiles } = get();
        
        SetLoading(true);
        SetError(null);

        try {
            const uploadJobs = await Promise.all(
                Array.from(files).map(async (file) => {
                    return await convertHeicToJpeg(file);
                })
            );

            // Get bounded presigned URLs (Content-Type + Content-Length signed)
            const response = await fetch(`/api/files/upload-helper`, {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    files: uploadJobs.map((uploadJob) => ({
                        fileName: uploadJob.storedName,
                        contentType:
                            uploadJob.uploadFile.type || "application/octet-stream",
                        contentLength: uploadJob.uploadFile.size,
                    })),
                }),
            });

            if (!response.ok) {
                throw new Error("Failed to get upload URLs");
            }

            const { urls, keys, contentTypes } = await response.json();

            // Upload each file to S3
            const uploadPromises = uploadJobs.length > 0 ? uploadJobs.map(async (uploadJob, index) => {
                return new Promise<void>((resolve, reject) => {
                    const xhr = new XMLHttpRequest();
                    xhr.open("PUT", urls[index]);
                    // Must match the signed Content-Type. Do not set Content-Length
                    // manually — browsers forbid it and set it from the body.
                    xhr.setRequestHeader(
                        "Content-Type",
                        contentTypes?.[index] ||
                            uploadJob.uploadFile.type ||
                            "application/octet-stream"
                    );

                    xhr.onload = async () => {
                        if (xhr.status === 200) {
                            if (onProgress) {
                                onProgress(uploadJob.displayName, 100);
                            }
                            
                            const fileVerResponse = await fetch("/api/files/verify", {
                                method: "POST",
                                credentials: "include",
                                headers: {
                                    "Content-Type": "application/json",
                                },
                                body: JSON.stringify({
                                    keys: [keys[index]],
                                    fileNames: [uploadJob.storedName],
                                }),
                            })

                            if (!fileVerResponse.ok) {
                                const errorData = await fileVerResponse.json();
                                throw new Error("Failed to verify files", errorData);
                            }

                            const { data, message} = await fileVerResponse.json();

                            // Set success message based on response
                            if (message.includes("All files")) {
                                SetError("✅ All files uploaded successfully!");
                            } else {
                                SetError("⚠️ Some files uploaded successfully");
                            }
                            
                            // Update the store with the new files
                            UpdateFiles(data);
                            resolve();
                        } else {
                            reject(new Error(`Failed to upload ${uploadJob.displayName}`));
                        }
                    };

                    xhr.onerror = () => {
                        reject(new Error(`XHR error for ${uploadJob.displayName}`));
                    };

                    xhr.upload.onprogress = (event) => {
                        if (event.lengthComputable && onProgress) {
                            const percent = (event.loaded / event.total) * 100;
                            onProgress(uploadJob.displayName, percent);
                        }
                    };

                    xhr.send(uploadJob.uploadFile);
                });
            }) : [];

            // Wait for all uploads to complete
            await Promise.all(uploadPromises);

        } catch (error) {
            logSafeError("upload", error);
            SetError(`❌ Upload failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        } finally {
            SetLoading(false);
        }
    },

    deleteFiles: async () => {
        const { selectedFiles, SetFiles, ClearSelection } = get();
        const fileIds = Array.from(selectedFiles);
        const successfulDeletes = new Set<string>();

        for (const fileId of fileIds) {
            const response = await fetch(`/api/files/${fileId}`, {
                method: "DELETE",
                credentials: "include",
            });

            if (!response.ok) {
                logSafeError(`delete file id${idForLog(fileId)}`);
            } else { 
                successfulDeletes.add(fileId);
            }
        }
        // Update the store to remove deleted files
        SetFiles(Array.from(get().files.values()).filter(file => !successfulDeletes.has(file.id)));
        ClearSelection();
    },

    // Extends components so that items can be renamed 
    editingFile: undefined,
    SetEditingFile: (file) => set({ editingFile: file }),

    renameFile: async (fileId, newName) => {
        const trimmed = newName.trim();
        if (!trimmed) return false;

        const { files, SetError } = get();
        const existing = files.get(fileId);
        if (!existing) return false;

        // Preserves file extension for non-Linq files if the user omitted it
        const extMatch = existing.name.match(/(\.[^./\\]+)$/);
        let finalName = trimmed;
        if (
            extMatch &&
            !["linq", "link", "bundle"].includes(existing.type.toLowerCase()) &&
            !trimmed.toLowerCase().endsWith(extMatch[1].toLowerCase())
        ) {
            finalName = `${trimmed}${extMatch[1]}`;
        }

        try {
            const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: finalName }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || "Failed to rename file");
            }

            const { name: savedName } = await res.json();
            const updatedFile: File = { ...existing, name: savedName };

            set((state) => {
                const nextFiles = new Map(state.files);
                nextFiles.set(fileId, updatedFile);

                const nextSearchResults = state.searchResults
                    ? state.searchResults.map((r) =>
                          r.file.id === fileId ? { ...r, file: updatedFile } : r
                      )
                    : null;

                return {
                    files: nextFiles,
                    searchResults: nextSearchResults,
                    previewedFile:
                        state.previewedFile?.id === fileId ? updatedFile : state.previewedFile,
                    editingFile:
                        state.editingFile?.id === fileId ? updatedFile : state.editingFile,
                };
            });

            return true;
        } catch (error) {
            logSafeError("renameFile", error);
            SetError(error instanceof Error ? error.message : "Failed to rename file");
            return false;
        }
    },

    updateTextFile: async (fileId, content, newName) => {
        const { files, SetError } = get();
        const existing = files.get(fileId);
        if (!existing) return false;

        let resolvedName: string | undefined;
        if (newName !== undefined && newName.trim()) {
            const trimmed = newName.trim().replace(/[\\/:*?"<>|]/g, "-");
            const extMatch = existing.name.match(/(\.(txt|md|text))$/i);
            const ext = extMatch ? extMatch[1] : ".txt";
            resolvedName =
                existing.type.toLowerCase() === "note" ||
                trimmed.toLowerCase().endsWith(ext.toLowerCase())
                    ? trimmed
                    : `${trimmed}${ext}`;
        }

        try {
            const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    content,
                    ...(resolvedName ? { name: resolvedName } : {}),
                }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || "Failed to update text file");
            }

            const { name: savedName, description: savedDesc } = await res.json();
            const updatedFile: File = {
                ...existing,
                name: savedName ?? existing.name,
                description: savedDesc !== undefined ? savedDesc : existing.description,
            };

            set((state) => {
                const nextFiles = new Map(state.files);
                nextFiles.set(fileId, updatedFile);

                const nextSearchResults = state.searchResults
                    ? state.searchResults.map((r) =>
                          r.file.id === fileId ? { ...r, file: updatedFile } : r
                      )
                    : null;

                return {
                    files: nextFiles,
                    searchResults: nextSearchResults,
                    previewedFile:
                        state.previewedFile?.id === fileId ? updatedFile : state.previewedFile,
                    editingFile:
                        state.editingFile?.id === fileId ? updatedFile : state.editingFile,
                };
            });

            return true;
        } catch (error) {
            logSafeError("updateTextFile", error);
            SetError(error instanceof Error ? error.message : "Failed to save note");
            return false;
        }
    },

    viewMode: "list",
        SetViewMode: (mode) => set({ viewMode: mode }),
        graphFocusNodeId: null,
        SetGraphFocusNodeId: (nodeId) => set({ graphFocusNodeId: nodeId }),
        openInGraph: (nodeId) =>
            set({
                viewMode: "graph",
                graphFocusNodeId: nodeId,
            }),
}));