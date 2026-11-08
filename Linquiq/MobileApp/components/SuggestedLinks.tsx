import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { getSuggestedLinks, linkFiles, type SuggestedLink } from "../api/files";
import { getDisplayFileNameForUi } from "../utils/helpers";
import { categoryFromExt } from "../utils/fileHelpers";
import { logSafeWarn } from "../utils/safeLog";

export function SuggestedLinks({ currentFileId }: { currentFileId: string }) {
  const [suggestions, setSuggestions] = useState<SuggestedLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const list = await getSuggestedLinks(currentFileId);
        if (!cancelled) setSuggestions(list);
      } catch (e) {
        logSafeWarn("[suggested] fetch failed", e);
        if (!cancelled) setSuggestions([]); // fail quietly, like web
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentFileId]);

  const handleLink = async (suggestedId: string) => {
    if (linkingId) return; // blocks double taps
    setLinkingId(suggestedId);
    setError(null);
    try {
      await linkFiles(currentFileId, suggestedId);
      setSuggestions((prev) => prev.filter((s) => s.id !== suggestedId));
    } catch (e) {
      logSafeWarn("[suggested] link failed", e);
      setError("Couldn't link that note. Try again.");
    } finally {
      setLinkingId(null);
    }
  };

  if (loading) {
    return <Text style={styles.loading}>Looking for related notes...</Text>;
  }
  if (suggestions.length === 0) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Suggested Connections</Text>
      {suggestions.map((s) => (
        <View key={s.id} style={styles.row}>
          <View style={styles.info}>
            <Text style={styles.category}>{categoryFromExt(s.type)}</Text>
            <Text style={styles.name} numberOfLines={1}>
              {getDisplayFileNameForUi(s.name, s.type)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void handleLink(s.id)}
            disabled={linkingId !== null}
            accessibilityRole="button"
            accessibilityLabel={`Link ${getDisplayFileNameForUi(s.name, s.type)}`}
            style={[styles.linkBtn, linkingId !== null && { opacity: 0.5 }]}
          >
            {linkingId === s.id ? (
              <ActivityIndicator size="small" color="#D7827E" />
            ) : (
              <Text style={styles.linkBtnText}>+ Link</Text>
            )}
          </TouchableOpacity>
        </View>
      ))}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { color: "#9CA3AF", fontSize: 13, marginBottom: 12 },
  card: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  title: { color: "#F9FAFB", fontSize: 14, fontWeight: "600", marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(0,0,0,0.25)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 6,
    minHeight: 52,
  },
  info: { flex: 1, marginRight: 10 },
  category: { color: "#9CA3AF", fontSize: 11, marginBottom: 2 },
  name: { color: "#fff", fontSize: 14 },
  linkBtn: {
    borderColor: "#D7827E",
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 68,
    alignItems: "center",
  },
  linkBtnText: { color: "#D7827E", fontSize: 13, fontWeight: "600" },
  error: { color: "#FCA5A5", fontSize: 12, marginTop: 8 },
});