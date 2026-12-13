"use client";
import { useEffect, useState } from "react";
import { FileType } from "@/app/components/TypeTags";
import { getDisplayFileName } from "@/lib/client/getFileType";
import { useFileStore } from "@/app/components/State Manager/appManager";

type Suggestion = { id: string; name: string; type: string; score: number };

export function SuggestedLinks({ currentFileId }: { currentFileId: string }) {
    const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
    const [loading, setLoading] = useState(true);
    const SetActionLoading = useFileStore((state) => state.SetActionLoading);

    useEffect(() => {
        const fetchSuggestions = async () => {
            setLoading(true);
            try {
                const res = await fetch(`/api/files/${currentFileId}/suggested`);
                if (res.ok) {
                    const data = await res.json();
                    setSuggestions(data.suggestions || []);
                }
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchSuggestions();
    }, [currentFileId]);

    const refreshGraph = useFileStore((state) => state.refreshGraph);
    const handleLink = async (suggestedId: string) => {
        SetActionLoading(true, "Linking files...");
        try {
            const res = await fetch('/api/files/link', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    links: [{ file_from: currentFileId, file_to: suggestedId, relationship: "RELATED_TO" }]
                })
            });
            if (res.ok) {
                setSuggestions(prev => prev.filter(s => s.id !== suggestedId));
                refreshGraph();
            }
        } finally {
            SetActionLoading(false);
        }
    };

    if (loading) return <div style={{ fontSize: "0.8rem", opacity: 0.6 }}>Looking for related notes...</div>;
    if (suggestions.length === 0) return null;

    return (
        <div style={{
            marginTop: "1.5rem",
            padding: "1rem",
            backgroundColor: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "var(--border-rad)"
        }}>
            <h4 style={{ margin: "0 0 0.75rem 0", fontSize: "0.85rem", opacity: 0.8 }}>Suggested Connections</h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {suggestions.map(s => (
                    <div key={s.id} style={{ 
                        display: "flex", alignItems: "center", justifyContent: "space-between", 
                        padding: "0.5rem", backgroundColor: "rgba(0,0,0,0.2)", borderRadius: "0.4rem" 
                    }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            {FileType(s.type, false, true)}
                            <span style={{ fontSize: "0.85rem" }}>{getDisplayFileName(s.name, s.type)}</span>
                        </div>
                        <button 
                            onClick={() => handleLink(s.id)}
                            style={{
                                background: "transparent", border: "1px solid var(--bundle-color-2)", 
                                color: "var(--bundle-color-2)", borderRadius: "99px", padding: "0.2rem 0.6rem", 
                                fontSize: "0.75rem", cursor: "pointer"
                            }}
                        >
                            + Link
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
}