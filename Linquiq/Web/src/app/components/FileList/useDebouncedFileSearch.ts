"use client"

import { useCallback, useRef } from "react"
import { useFileStore } from "../State Manager/appManager"
import { isQueryAsymmetric } from "@/lib/server/queryIntent"

/** Owns debounced /api/files/search — mount in exactly one place (e.g. dashboard header). */
export function useDebouncedFileSearch() {
    const searchQuery = useFileStore((state) => state.searchQuery)
    const SetSearchQuery = useFileStore((state) => state.SetSearchQuery)
    const SetSearchResults = useFileStore((state) => state.SetSearchResults)

    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const ragDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const abortControllerRef = useRef<AbortController | null>(null)
    const searchGenRef = useRef(0)

    const runSearch = useCallback(
        (query: string) => {
            if (debounceRef.current) clearTimeout(debounceRef.current)
            if (ragDebounceRef.current) clearTimeout(ragDebounceRef.current)
            if (abortControllerRef.current) abortControllerRef.current.abort()

            const q = query.trim()
            if (!q) {
                SetSearchResults(null)
                useFileStore.setState({ qaAnswer: null, qaSources: [], qaStatus: null })
                return
            }

            const currentGen = ++searchGenRef.current

            debounceRef.current = setTimeout(async () => {
                const controller = new AbortController()
                abortControllerRef.current = controller

                // Hybrid Search
                try {
                    const res = await fetch(`/api/files/search?q=${encodeURIComponent(q)}`, {
                        signal: controller.signal,
                    })
                    const { data } = await res.json()
                    if (currentGen === searchGenRef.current) {
                        SetSearchResults(data)
                    }
                } catch (error: unknown) {
                    if (error instanceof Error && error.name !== "AbortError") {
                        SetSearchResults(null)
                    }
                } finally {
                    if (currentGen === searchGenRef.current) {
                        useFileStore.setState({ searchLoading: false })
                    }
                }

                // GraphRAG (only runs if query is still active and asymmetric)
                if (currentGen === searchGenRef.current) {
                    if (isQueryAsymmetric(q)) {
                        useFileStore.getState().askQuestion(q)
                    } else {
                        useFileStore.setState({ qaAnswer: null, qaSources: [], qaStatus: null })
                    }
                }
            }, 350)
        },
        [SetSearchResults]
    )

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value
        SetSearchQuery(val)
        if (val.trim()) {
            SetSearchResults(null)
            useFileStore.setState({ searchLoading: false })
        }
        runSearch(val)
    }

    const clearSearch = () => {
        if (debounceRef.current) clearTimeout(debounceRef.current)
        if (ragDebounceRef.current) clearTimeout(ragDebounceRef.current)
        if (abortControllerRef.current) abortControllerRef.current.abort()
        SetSearchQuery("")
        SetSearchResults(null)
        useFileStore.setState({ qaAnswer: null, qaSources: [], qaStatus: null })
    }

    return { searchQuery, handleSearchChange, clearSearch }
}