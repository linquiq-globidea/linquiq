import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Slider from "@react-native-community/slider";
import { getTranscriptionForFile } from "../db/transcriptionRepo";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Platform,
  Alert,
  Clipboard,
  Dimensions,
  StyleSheet,
  Modal,
  TextInput,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { FontAwesomeIcon } from "./AppIcon";
import { faXmark, faCopy, faPen } from "@fortawesome/free-solid-svg-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  getDisplayFileNameForUi,
  getFilePreviewUrl,
  isSitePreviewUrl,
  isOfflineImageOrPdfPreviewBlocked,
  previewFixingMessage,
  formatLinqCreatedDisplay,
  isLikelyNoteFile,
} from "../utils/helpers";
import { logSafeError } from "../utils/safeLog";  
import { openHttpUrl } from "../utils/openHttpUrl";
import { extractQrLinks } from "../utils/extractQrLinks";
import { qrWarningText, type QrLink } from "../utils/qrLinks";
import { PreviewFallbackBanner } from "./PreviewFallbackBanner";
import { OfflinePreviewNotice } from "./OfflinePreviewNotice";
import { CollapsibleFileDetails } from "./LinqMetadataSection";
import { SuggestedLinks } from "./SuggestedLinks";
import "../global.css";
import { pdfOriginWhitelist } from "../utils/pdfWebView";
import { FullscreenImageOverlay } from "./FullscreenImageOverlay";
import { useNetInfo } from "@react-native-community/netinfo";

type FileDetailModalProps = {
  isVisible: boolean;
  selectedFile: any;
  onClose: () => void;
  getTypeColor: (color: string) => string;
  /** Presigned file URL (same as BundleModal) — used on Android so PDF WebView gets https, not blank file:// */
  fetchUrl?: (fileId: string) => Promise<string | null>;
  /** When true, open directly in fullscreen (e.g. linq child). Back from fullscreen dismisses to the linq, not compact preview. */
  startFullscreen?: boolean;
  /**
   * Render as an absolute-fill overlay inside the parent's own <Modal> instead of
   * mounting a second native Modal. Stacking two RN Modals on iOS leaves the outer
   * Modal's touch handler broken after the inner one closes (buttons go dead/offset
   * everywhere until the app restarts) — see BundleModal's nested usage.
   */
  hostedInModal?: boolean;
  onRename?: (name: string) => void | Promise<void>;
    /** Saves a QR link as a note and groups it with the image. Throws on failure. */
    onCreateQrNote?: (info: {
      link: string;
      host?: string;
      imageId: string;
      imageName?: string;
    }) => void | Promise<void>;
  onExtractText?: (imageUri: string) => void | Promise<void>;
};

// Strip HTML to plain text and preserve line breaks (web app uses <p>, <br>, etc.)
function stripHtml(html: string): string {
  if (typeof html !== "string") return "";
  let s = html;
  // Convert line/paragraph breaks to newlines before stripping tags
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/p>\s*<p[^>]*>/gi, "\n\n");
  s = s.replace(/<\/div>\s*<div[^>]*>/gi, "\n\n");
  s = s.replace(/<\/p>/gi, "\n");
  s = s.replace(/<\/div>/gi, "\n");
  s = s.replace(/<[^>]*>/g, "");
  // Decode common entities
  s = s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
  return s.trim();
}

// Small text viewer (used for .txt and .md); match BundleModal linq note card (gray panel)
const TextFileViewer = ({ text }: { text: string }) => (
  <View className="bg-gray-600 rounded-lg p-3 w-full">
    <Text
      className="text-white text-sm leading-5 whitespace-pre-line"
      selectable
    >
      {text}
    </Text>
  </View>
);

// Isolated video component so its hook usage is safe
function InlineVideo({
  fileUrl,
  height = 220,
}: {
  fileUrl: string;
  height?: number;
}) {
  const player = useVideoPlayer(fileUrl, (p) => {
    p.loop = false;
  });
  return (
    <VideoView
      style={{ width: "100%", height, borderRadius: 12 }}
      player={player}
      allowsPictureInPicture
      contentFit="contain"
    />
  );
}
function AudioTranscript({ fileId }: { fileId: string }) {
  const [transcript, setTranscript] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadTranscript = async () => {
      try {
        const result = await getTranscriptionForFile(fileId);
        if (active) setTranscript(result?.text ?? null);
      } catch (error) {
        logSafeError("Failed to load transcription", error);
      }
    };

    void loadTranscript();

    return () => {
      active = false;
    };
  }, [fileId]);

  if (!transcript) return null;

  return (
    <View className="bg-gray-600 rounded-lg p-3 mt-3">
      <Text className="text-white font-bold mb-2">
        Transcription
      </Text>
      <Text className="text-white" selectable>
        {transcript}
      </Text>
    </View>
  );
}

// Isolated audio component to safely hook into expo-audio player state
function InlineAudioPlayer({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const isDraggingRef = useRef(false);
  const [sliderVal, setSliderVal] = useState(0);

  // Sync slider with player position unless user is actively dragging
  useEffect(() => {
    if (!isDraggingRef.current && status.currentTime !== undefined) {
      setSliderVal(status.currentTime * 1000);
    }
  }, [status.currentTime]);

  const durationMs = (status.duration ?? 0) * 1000;

  const togglePlayPause = () => {
    if (status.playing) {
      player.pause();
    } else {
      if (status.didJustFinish) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const handleSliderSlidingComplete = (valMs: number) => {
    isDraggingRef.current = false;
    player.seekTo(valMs / 1000);
  };

  const formatDuration = (ms: number) => {
    if (!ms || ms <= 0) return "0:00";
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  };

  return (
    <View style={styles.audioBlock}>
      <TouchableOpacity
        onPress={togglePlayPause}
        style={styles.audioButton}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause audio" : "Play audio"}
      >
        <Text style={styles.audioButtonText}>
          {status.playing ? "Pause" : "Play"}
        </Text>
      </TouchableOpacity>

      {durationMs > 0 && (
        <Slider
          style={styles.audioSlider}
          minimumValue={0}
          maximumValue={durationMs}
          value={sliderVal}
          minimumTrackTintColor="#D7827E"
          maximumTrackTintColor="#666666"
          thumbTintColor="#D7827E"
          onValueChange={(val) => {
            isDraggingRef.current = true;
            setSliderVal(val);
          }}
          onSlidingComplete={handleSliderSlidingComplete}
        />
      )}
      <Text style={styles.audioTime}>
        {formatDuration(sliderVal)} / {formatDuration(durationMs)}
      </Text>
    </View>
  );
}

export const FileDetailModal: React.FC<FileDetailModalProps> = ({
  isVisible,
  selectedFile,
  onClose,
  getTypeColor,
  fetchUrl,
  startFullscreen = false,
  hostedInModal = false,
  onRename,
  onCreateQrNote,
  onExtractText,
}) => {
  // ⚠️ Do NOT return before hooks; decide rendering after hooks run.
  const hidden = !isVisible || !selectedFile;

  const localUri =
    selectedFile?.local_uri && String(selectedFile.local_uri).trim() !== ""
      ? String(selectedFile.local_uri)
      : undefined;
  // Never trust `selectedFile.url` here — it's a presigned S3 link cached from
  // whenever this row was last synced/hydrated, and can be well past its
  // expiry by the time the user opens it. Only a real on-device copy
  // (`localUri`) is safe to reuse indefinitely; everything remote is always
  // re-fetched fresh below when online, matching the web app's behavior.
  const fileUrl: string | undefined =
    localUri && !isSitePreviewUrl(localUri) ? localUri : undefined;
  const previewUrl = getFilePreviewUrl(selectedFile?.id) || undefined;
  /** Prefer direct media URL / local_uri. Site preview is share-only, not for RN media. */
  const [hydratedRemoteUrl, setHydratedRemoteUrl] = useState<string | undefined>(
    undefined
  );
  const [linkCopied, setLinkCopied] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [qrScan, setQrScan] = useState<{
    status: "idle" | "scanning" | "done" | "error";
    links: QrLink[];
    message?: string;
  }>({ status: "idle", links: [] });
  const qrScanToken = useRef(0);
  const [qrNotes, setQrNotes] = useState<Record<string, "saving" | "saved" | "error">>({});
  const displayMediaUri: string | undefined = (() => {
    const primary = fileUrl && String(fileUrl).trim() !== "" ? fileUrl : undefined;
    if (primary) return primary;
    const hydrated =
      hydratedRemoteUrl && String(hydratedRemoteUrl).trim() !== ""
        ? hydratedRemoteUrl
        : undefined;
    return hydrated && !isSitePreviewUrl(hydrated) ? hydrated : undefined;
  })();

  const [isExtractingText, setIsExtractingText] = useState(false);
  const typeLabel = (selectedFile?.type ?? "").toString().toLowerCase();
  useEffect(() => {
    qrScanToken.current += 1;
    setQrScan({ status: "idle", links: [] });
    setQrNotes({});
  }, [selectedFile?.id, isVisible]);
    setIsExtractingText(false);
  }, [selectedFile?.id, isVisible]); 

  const handleExtractText = async () => { 
    if (!displayMediaUri || !onExtractText || isExtractingText) return;
    setIsExtractingText(true); 
    try { 
      await onExtractText(displayMediaUri);
    } finally { 
      setIsExtractingText(false);
    }
  }

  const handleScanQr = async () => {
    if (!displayMediaUri || qrScan.status === "scanning") return;
    const token = ++qrScanToken.current;
    setQrScan({ status: "scanning", links: [] });
    try {
      const links = await extractQrLinks(displayMediaUri);
      if (token !== qrScanToken.current) return;
      setQrScan({ status: "done", links });
    } catch (e: any) {
      if (token !== qrScanToken.current) return;
      logSafeError("qr scan failed", e);
      setQrScan({
        status: "error",
        links: [],
        message: e?.message ?? "Could not scan this image.",
      });
    }
  };

  const confirmOpenQrLink = (link: QrLink) => {
    if (link.kind !== "web" || !link.url) return;
    const warn = link.warnings.map(qrWarningText);
    Alert.alert(
      "Open this link?",
      `${link.url}${warn.length ? `\n\n⚠️ ${warn.join("\n⚠️ ")}` : ""}\n\nThis address came from a QR code in the image. Only open it if you trust the source.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open", onPress: () => void openHttpUrl(link.url) },
      ]
    );
  };

    // Remove one result. Closing the last one returns to the scan button.
    const dismissQrLink = (raw: string) => {
      setQrScan((prev) => {
        const links = prev.links.filter((l) => l.raw !== raw);
        return links.length > 0 ? { ...prev, links } : { status: "idle", links: [] };
      });
    };
  
    const createQrNote = async (link: QrLink) => {
      if (!onCreateQrNote || !selectedFile?.id) return;
      const current = qrNotes[link.raw];
      if (current === "saving" || current === "saved") return;
      setQrNotes((p) => ({ ...p, [link.raw]: "saving" }));
      try {
        await onCreateQrNote({
          link: link.url ?? link.raw,
          host: link.host,
          imageId: String(selectedFile.id),
          imageName: selectedFile.name,
        });
        setQrNotes((p) => ({ ...p, [link.raw]: "saved" }));
      } catch (e) {
        logSafeError("qr note failed", e);
        setQrNotes((p) => ({ ...p, [link.raw]: "error" }));
      }
    };

  const bundleLikeRow =
    typeLabel === "link" ||
    typeLabel === "bundle" ||
    typeLabel === "linq";
  const headerTitle = getDisplayFileNameForUi(
    selectedFile?.name,
    selectedFile?.type,
    selectedFile?.contentType
  );

  // Derive extension hints (use displayMediaUri so extension works with preview-only URLs)
  const urlExt = (() => {
    try {
      return (displayMediaUri ?? "").split("?")[0].split(".").pop()?.toLowerCase();
    } catch {
      return "";
    }
  })();

  const nameLower = String(selectedFile?.name ?? "").toLowerCase();
  const serverExt = (selectedFile?.contentType ?? urlExt ?? "").toLowerCase();
  const mediaType = (selectedFile?.mediaType ?? "").toLowerCase();
  const filePathLower = String(displayMediaUri ?? "").split("?")[0].toLowerCase();
  const isPdfLike =
    typeLabel.includes("pdf") ||
    serverExt === "pdf" ||
    serverExt === "application/pdf" ||
    /\.pdf$/i.test(nameLower) ||
    /\.pdf$/i.test(filePathLower);

  // Preview detectors (type-based so we can hydrate a URL before displayMediaUri exists)
  const isImageLike =
    typeLabel.includes("image") ||
    ["png", "jpg", "jpeg", "gif", "bmp", "webp", "heic"].includes(serverExt) ||
    /\.(png|jpg|jpeg|gif|bmp|webp|heic)$/i.test(nameLower) ||
    /\.(png|jpe?g|gif|bmp|webp|heic)$/i.test(filePathLower);

  const isImagePreview = Boolean(isImageLike);

  const isAudioPreview = Boolean(
    displayMediaUri &&
      (mediaType === "audio" ||
        typeLabel.includes("audio") ||
        typeLabel.includes("recording") ||
        ["m4a", "mp3", "wav", "aac", "caf", "ogg"].includes(serverExt))
  );

  const isVideoPreview = Boolean(
    displayMediaUri &&
      !isAudioPreview &&
      (mediaType === "video" ||
        typeLabel.includes("video") ||
        ["mp4", "mov", "m4v", "avi", "wmv", "webm"].includes(serverExt))
  );

  /** Note body already on the row (offline-first saves) — no S3 URL yet */
  const inlineBody =
    selectedFile?.content != null &&
    typeof selectedFile?.content === "string" &&
    String(selectedFile?.content).trim() !== "";

  const isTextPreview = Boolean(
    !isPdfLike &&
      ((fileUrl && serverExt === "txt") ||
        (inlineBody &&
          (serverExt === "txt" ||
            typeLabel.includes("note") ||
            typeLabel === "note" ||
            /\.txt$/i.test(nameLower))))
  );
  const isMarkdownPreview = Boolean(
    !isPdfLike &&
      ((fileUrl && serverExt === "md") ||
        (inlineBody && (serverExt === "md" || /\.md$/i.test(nameLower))))
  );
  const isPdfPreview = Boolean(isPdfLike);
  
  const isNoteFile = isLikelyNoteFile(
    selectedFile?.name,
    selectedFile?.type,
    selectedFile?.contentType
  );

  const isDocPreview = Boolean(
    serverExt === "doc" ||
      serverExt === "docx" ||
      /\.docx?$/i.test(nameLower) ||
      serverExt === "application/msword" ||
      serverExt ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
  // ---- Text / Markdown content (inline body or fetch from URL) ----
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);

  useEffect(() => {
    if (!isVisible) {
      setTextContent(null);
      return;
    }

    // Offline / local note: show `content` without network fetch
    if (inlineBody && (isTextPreview || isMarkdownPreview)) {
      setLoadingText(false);
      setTextContent(stripHtml(String(selectedFile?.content)));
      return;
    }

    if (!(isTextPreview || isMarkdownPreview)) {
      setTextContent(null);
      return;
    }

    if (!fileUrl) {
      setTextContent(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        setLoadingText(true);
        const res = await fetch(fileUrl);
        const txt = await res.text();
        if (!cancelled) setTextContent(stripHtml(txt));
      } catch {
        if (!cancelled) setTextContent("");
      } finally {
        if (!cancelled) setLoadingText(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isVisible,
    fileUrl,
    inlineBody,
    isTextPreview,
    isMarkdownPreview,
    selectedFile?.content,
    nameLower,
  ]);

  // --- PDF WebView config (simple & robust) ---
  const [pdfError, setPdfError] = useState<string | null>(null);
  /** Android: presigned https for WebView; `null` = still resolving (local file:// only). */
  const [androidPdfResolvedUri, setAndroidPdfResolvedUri] = useState<string | null>(
    null
  );
  const [fullscreenImageUri, setFullscreenImageUri] = useState<string | null>(null);
  const netInfo = useNetInfo();
  const isOnline = netInfo.isConnected !== false;

  // Hydrate a presigned media URL when openFileDetail could not supply one.
  useEffect(() => {
    if (!isVisible) {
      setHydratedRemoteUrl(undefined);
      return;
    }
    setHydratedRemoteUrl(undefined);
    if (fileUrl) return;
    if (!fetchUrl) return;
    const id = String(selectedFile?.id ?? "").trim();
    if (!id || id.startsWith("opt-")) return;
    if (!isOnline) return;

    let cancelled = false;
    void fetchUrl(id)
      .then((remote) => {
        if (cancelled) return;
        const u = String(remote ?? "").trim();
        if (u && !isSitePreviewUrl(u)) setHydratedRemoteUrl(u);
      })
      .catch(() => {
        /* non-fatal — fallback banner handles missing media */
      });
    return () => {
      cancelled = true;
    };
  }, [isVisible, fileUrl, selectedFile?.id, fetchUrl, isOnline]);
  /** Image preview: avoid a blank tile while decoding or on failure. */
  const [imagePreviewStatus, setImagePreviewStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  /**
   * User toggled fullscreen vs compact. When `undefined`, use props so the first paint
   * after open matches `startFullscreen` (no compact flash before useLayoutEffect).
   */
  const [fullscreenOverride, setFullscreenOverride] = useState<boolean | undefined>(
    undefined
  );
  const insets = useSafeAreaInsets();

  // Standalone host uses a real fullScreen Modal (no transparent sheet). Nested
  // host (Bundle) keeps the existing startFullscreen / override behavior.
  const contentFullscreen = !hostedInModal
    ? true
    : fullscreenOverride !== undefined
      ? fullscreenOverride
      : Boolean(isVisible && startFullscreen);

  useEffect(() => {
    if (!isVisible) {
      setIsEditingName(false);
      setFullscreenImageUri(null);
    }
  }, [isVisible]);

  useEffect(() => {
    setIsEditingName(false);
  }, [selectedFile?.id]);

  useEffect(() => {
    if (!isVisible || !isImagePreview) return;
    setImagePreviewStatus("loading");
  }, [isVisible, isImagePreview, selectedFile?.id, displayMediaUri]);

  useEffect(() => {
    if (!isVisible) setFullscreenOverride(undefined);
  }, [isVisible]);

  useLayoutEffect(() => {
    if (!isVisible || !isPdfPreview || !displayMediaUri) {
      setAndroidPdfResolvedUri(null);
      return;
    }
    if (Platform.OS !== "android") {
      setAndroidPdfResolvedUri(null);
      return;
    }
    const id = String(selectedFile?.id ?? "").trim();
    if (!id || id.startsWith("opt-") || Number(selectedFile?.dirty) === 1) {
      setAndroidPdfResolvedUri(null);
      return;
    }

    // Remote PDF: WebView loads https directly (Drive viewer embed often blanks for S3).
    if (/^https?:\/\//i.test(displayMediaUri)) {
      setAndroidPdfResolvedUri(displayMediaUri);
      return;
    }

    if (!fetchUrl) {
      setAndroidPdfResolvedUri(displayMediaUri);
      return;
    }

    setAndroidPdfResolvedUri(null);
    let cancelled = false;
    void fetchUrl(id)
      .then((remote) => {
        if (cancelled) return;
        const u = String(remote ?? "").trim();
        if (u && /^https?:\/\//i.test(u)) setAndroidPdfResolvedUri(u);
        else setAndroidPdfResolvedUri(displayMediaUri);
      })
      .catch(() => {
        if (!cancelled) setAndroidPdfResolvedUri(displayMediaUri);
      });
    return () => {
      cancelled = true;
    };
  }, [isVisible, isPdfPreview, displayMediaUri, selectedFile?.id, fetchUrl]);

  const needsAndroidPresignedPdf =
    Platform.OS === "android" &&
    isPdfPreview &&
    isOnline &&
    Boolean(displayMediaUri) &&
    Boolean(fetchUrl) &&
    !/^https?:\/\//i.test(String(displayMediaUri));

  const pdfUriForWebView =
    !isPdfPreview || !displayMediaUri
      ? undefined
      : Platform.OS === "android" && !!localUri && !isOnline
        ? undefined
      : Platform.OS !== "android"
        ? displayMediaUri
        : !needsAndroidPresignedPdf
          ? displayMediaUri
          : androidPdfResolvedUri !== null
            ? androidPdfResolvedUri
            : undefined;

  const displayFileName =
    getDisplayFileNameForUi(
      selectedFile?.name,
      selectedFile?.type,
      selectedFile?.contentType
    ).trim() || "this file";

  const winH = Dimensions.get("window").height;
  const largePreview = contentFullscreen;
  // Compact (non-fullscreen) previews stay small so the sheet fits neatly on screen.
  const videoPreviewHeight = largePreview ? Math.round(winH * 0.5) : 200;
  const pdfPreviewHeight = largePreview ? Math.round(winH * 0.66) : 360;
  const imagePreviewHeight = largePreview
    ? Math.min(Math.round(winH * 0.56), 620)
    : Math.round(winH * 0.26);

  const previewLink = getFilePreviewUrl(selectedFile?.id);

  const canCopyLink = Boolean(previewLink);

  const handleCopyLink = () => {
    if (!previewLink) return;
    Clipboard.setString(previewLink);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const offlineImageOrPdfBlocked = isOfflineImageOrPdfPreviewBlocked(
    isOnline,
    localUri,
    isImagePreview,
    isPdfPreview
  );

  // Nested View overlay can unmount when closed. Standalone Modal must stay
  // mounted with visible={false} so iOS hit-testing is not left offset.
  if (hostedInModal && hidden) return null;
  if (!selectedFile) return null;

  /** Collapsed line: the two facts worth scanning without opening details. */
  const detailsSummary = [
    bundleLikeRow ? "linq" : String(selectedFile?.type ?? "File"),
    formatLinqCreatedDisplay(selectedFile?.createdAt, selectedFile?.date),
  ]
    .filter((part) => String(part ?? "").trim())
    .join("  ·  ");

  const metadataSection = (
    <CollapsibleFileDetails
      summary={detailsSummary}
      displayName={
        bundleLikeRow
          ? undefined
          : getDisplayFileNameForUi(
              selectedFile.name,
              selectedFile.type,
              selectedFile.contentType
            )
      }
      id={selectedFile.id}
      createdAt={selectedFile.createdAt}
      date={selectedFile.date}
      creator={selectedFile.creator}
      dirty={selectedFile.dirty}
      isOnline={isOnline}
    />
  );

  const overlay = (
    <View
      className={contentFullscreen ? "bg-background" : undefined}
      style={[
        hostedInModal
          ? { ...StyleSheet.absoluteFillObject, zIndex: 50, elevation: 50 }
          : { flex: 1 },
        contentFullscreen
          ? undefined
          : {
              backgroundColor: "rgba(0,0,0,0.75)",
              justifyContent: "center",
              alignItems: "center",
            },
      ]}
    >
      <View
        className={contentFullscreen ? "" : "bg-background rounded-lg mx-4 w-11/12"}
        style={
          contentFullscreen
            ? { flex: 1, width: "100%" }
            : { maxHeight: "72%" }
        }
      >
        {/* Header: title, one action, nothing else */}
        <View
          className="flex-row items-center border-b border-gray-600"
          style={{
            paddingTop: contentFullscreen ? Math.max(insets.top, 8) + 4 : 10,
            paddingBottom: 8,
            paddingHorizontal: 10,
          }}
        >
          <View className="flex-row items-center flex-1 mx-1" style={{ minWidth: 0 }}>
            <View
              className={`w-2.5 h-2.5 rounded-full ${getTypeColor(selectedFile.typeColor)} mr-2.5`}
            />
            {isEditingName ? (
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                autoFocus
                maxLength={80}
                style={{
                  flex: 1,
                  color: "#fff",
                  fontSize: 18,
                  fontWeight: "600",
                  minHeight: 44,
                }}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const next = String(nameDraft ?? "").trim().slice(0, 80);
                  setIsEditingName(false);
                  if (next && onRename) void onRename(next);
                }}
                onBlur={() => {
                  const next = String(nameDraft ?? "").trim().slice(0, 80);
                  setIsEditingName(false);
                  if (next && onRename) void onRename(next);
                }}
              />
            ) : onRename ? (
              
              <TouchableOpacity
                onPress={() => {
                  setNameDraft(headerTitle);
                  setIsEditingName(true);
                }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                }}
                accessibilityRole="button"
                accessibilityLabel={`Rename ${headerTitle}`}
              >
                <Text
                  className="text-white text-lg font-semibold"
                  numberOfLines={1}
                  style={{ flexShrink: 1 }}
                >
                  {headerTitle}
                </Text>
                <FontAwesomeIcon
                  icon={faPen}
                  size={12}
                  color="#9CA3AF"
                  style={{ marginLeft: 8 }}
                />
              </TouchableOpacity>
            ) : (
              <Text
                className="text-white text-lg font-semibold"
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {headerTitle}
              </Text>
            )}
          </View>

          <View className="flex-row items-center flex-shrink-0" style={{ gap: 14 }}>
            {canCopyLink ? (
              <TouchableOpacity
                onPress={handleCopyLink}
                style={styles.copyLinkButton}
                accessibilityLabel="Copy file link"
                accessibilityRole="button"
              >
                <FontAwesomeIcon
                  icon={faCopy}
                  size={13}
                  color={linkCopied ? "#86EFAC" : "#9CA3AF"}
                />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "500",
                    color: linkCopied ? "#86EFAC" : "#9CA3AF",
                    marginLeft: 4,
                  }}
                >
                  {linkCopied ? "Copied!" : "Copy"}
                </Text>
              </TouchableOpacity>
            ) : null}
            {/* Always the same X, same slot, same size — never swaps icon or side
                based on fullscreen state, so the button never appears to move. */}
            <TouchableOpacity
              onPress={() => {
                if (!contentFullscreen) {
                  onClose();
                  return;
                }
                if (startFullscreen || !hostedInModal) {
                  onClose();
                  return;
                }
                setFullscreenOverride(false);
              }}
              style={styles.headerButton}
              accessibilityLabel={
                !contentFullscreen
                  ? "Close file details"
                  : startFullscreen
                    ? "Back to linq"
                    : !hostedInModal
                      ? "Close file details"
                      : "Back to file preview"
              }
              accessibilityRole="button"
            >
              <FontAwesomeIcon icon={faXmark} size={20} color="white" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Body */}
        <ScrollView
          style={contentFullscreen ? { flex: 1 } : undefined}
          contentContainerStyle={[
            styles.bodyContent,
            contentFullscreen
              ? { flexGrow: 1, paddingBottom: insets.bottom + 16 }
              : undefined,
          ]}
        >
          <View style={{ marginBottom: 10 }}>{metadataSection}</View>

          {(isTextPreview || isMarkdownPreview) && !loadingText && (
            <View className="mb-3">
              {textContent != null && String(textContent).trim() !== "" ? (
                <TextFileViewer text={textContent} />
              ) : (
                <PreviewFallbackBanner
                  message={previewFixingMessage(displayFileName)}
                />
              )}
            </View>
          )}
          
          {
          isNoteFile && isOnline && !selectedFile?.dirty && selectedFile?.id ? (
          <SuggestedLinks
          key={String(selectedFile.id)}
          currentFileId={String(selectedFile.id)}
          />
          ) : null}

          {offlineImageOrPdfBlocked ? (
            <View className="mb-3">
              <OfflinePreviewNotice />
            </View>
          ) : null}

          {!offlineImageOrPdfBlocked && displayMediaUri ? (
            <View className="mb-3">
              {isImagePreview &&
                (imagePreviewStatus === "error" ? (
                  <PreviewFallbackBanner
                    message={previewFixingMessage(displayFileName)}
                  />
                ) : (
                  <TouchableOpacity
                    activeOpacity={0.92}
                    onPress={() => setFullscreenImageUri(displayMediaUri)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`View ${displayFileName} full screen`}
                  >
                    <View
                      style={[
                        styles.mediaFrame,
                        { height: imagePreviewHeight },
                      ]}
                    >
                      <Image
                        source={{ uri: displayMediaUri }}
                        style={{ width: "100%", height: "100%" }}
                        resizeMode={largePreview ? "contain" : "cover"}
                        onLoad={() => setImagePreviewStatus("ready")}
                        onError={() => setImagePreviewStatus("error")}
                      />
                    </View>
                  </TouchableOpacity>
                ))}

{isImagePreview && displayMediaUri && imagePreviewStatus !== "error" && (
                <View style={{ marginTop: 12 }}>
                  {onExtractText && (
                    <TouchableOpacity
                      onPress={() => void handleExtractText()}
                      disabled={isExtractingText}
                      accessibilityRole="button"
                      accessibilityLabel="Extract text from image"
                      style={{
                        backgroundColor: "#D7827E",
                        borderRadius: 10,
                        paddingVertical: 12,
                        alignItems: "center",
                        marginBottom: 10,
                        opacity: isExtractingText ? 0.6 : 1,
                      }}
                    >
                      <Text style={{ color: "white", fontSize: 15, fontWeight: "600" }}>
                        {isExtractingText ? "Extracting Text…" : "Extract Text"}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => void handleScanQr()}
                    disabled={qrScan.status === "scanning"}
                    accessibilityRole="button"
                    accessibilityLabel="Scan image for QR codes"
                    style={{
                      backgroundColor: "#D7827E",
                      borderRadius: 10,
                      paddingVertical: 12,
                      alignItems: "center",
                      opacity: qrScan.status === "scanning" ? 0.6 : 1,
                    }}
                  >
                    <Text style={{ color: "white", fontSize: 15, fontWeight: "600" }}>
                      {qrScan.status === "scanning" ? "Scanning…" : "Scan QR Code"}
                    </Text>
                  </TouchableOpacity>

                  {qrScan.status === "error" && (
                    <Text style={{ marginTop: 8, color: "#F87171", fontSize: 13 }}>
                      {qrScan.message}
                    </Text>
                  )}
                  {qrScan.status === "done" && qrScan.links.length === 0 && (
                    <Text style={{ marginTop: 8, color: "#fff", fontSize: 13 }}>
                      No QR code found in this image.
                    </Text>
                  )}

                  {qrScan.links.map((link, i) => {
                    const noteState = qrNotes[link.raw];
                    return (
                      <View
                        key={`${i}-${link.raw}`}
                        style={{
                          marginTop: 10,
                          padding: 12,
                          paddingRight: 44,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: "rgba(255,255,255,0.35)",
                        }}
                      >
                        <TouchableOpacity
                          onPress={() => dismissQrLink(link.raw)}
                          accessibilityRole="button"
                          accessibilityLabel="Close link"
                          style={{ position: "absolute", top: 4, right: 4, padding: 10 }}
                        >
                          <Text style={{ color: "#fff", fontSize: 16 }}>✕</Text>
                        </TouchableOpacity>

                        {link.kind === "web" && (
                          <Text style={{ fontWeight: "700", fontSize: 15, color: "#fff" }}>
                            {link.host}
                          </Text>
                        )}
                        {link.kind === "unsafe" && (
                          <Text style={{ fontWeight: "700", color: "#F87171", fontSize: 13 }}>
                            ⚠️ Unsafe link type ({link.scheme}:) — not openable
                          </Text>
                        )}
                        {link.warnings.map((w) => (
                          <Text key={w} style={{ color: "#F87171", fontSize: 12, marginTop: 2 }}>
                            ⚠️ {qrWarningText(w)}
                          </Text>
                        ))}
                        <Text selectable style={{ marginTop: 4, fontSize: 13, color: "#fff" }}>
                          {link.raw}
                        </Text>

                        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
                          {link.kind === "web" && (
                            <TouchableOpacity
                              onPress={() => confirmOpenQrLink(link)}
                              accessibilityRole="button"
                              accessibilityLabel={`Open link to ${link.host}`}
                              style={{ marginRight: 16, paddingVertical: 4 }}
                            >
                              <Text style={{ color: "#D7827E", fontWeight: "600" }}>Open</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            onPress={() => Clipboard.setString(link.raw)}
                            accessibilityRole="button"
                            accessibilityLabel="Copy QR code contents"
                            style={{ marginRight: 16, paddingVertical: 4 }}
                          >
                            <Text style={{ color: "#D7827E", fontWeight: "600" }}>Copy</Text>
                          </TouchableOpacity>
                          {onCreateQrNote && link.kind !== "unsafe" && (
                            <TouchableOpacity
                              onPress={() => void createQrNote(link)}
                              disabled={noteState === "saving" || noteState === "saved"}
                              accessibilityRole="button"
                              accessibilityLabel="Create a note for this link"
                              style={{ marginRight: 16, paddingVertical: 4 }}
                            >
                              <Text
                                style={{
                                  color: noteState === "error" ? "#F87171" : "#D7827E",
                                  fontWeight: "600",
                                }}
                              >
                                {noteState === "saving"
                                  ? "Saving…"
                                  : noteState === "saved"
                                    ? "Note saved & linked"
                                    : noteState === "error"
                                      ? "Retry note"
                                      : "Create note"}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {noteState === "saved" && (
                            <TouchableOpacity
                              onPress={onClose}
                              accessibilityRole="button"
                              accessibilityLabel="Close note"
                              style={{ paddingVertical: 4 }}
                            >
                              <Text style={{ color: "#D7827E", fontWeight: "600" }}>Close note</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {isVideoPreview && displayMediaUri && (
                <View
                  style={[styles.mediaFrame, { minHeight: videoPreviewHeight }]}
                >
                  <InlineVideo
                    fileUrl={displayMediaUri}
                    height={videoPreviewHeight}
                  />
                </View>
              )}

              {isPdfPreview &&
                displayMediaUri &&
                needsAndroidPresignedPdf &&
                androidPdfResolvedUri === null && (
                  <View
                    className="mb-3"
                    style={[styles.mediaFrame, { height: pdfPreviewHeight }]}
                  />
                )}

              {isPdfPreview && Platform.OS === "android" && localUri && !isOnline && (
                <View className="mb-3">
                  <OfflinePreviewNotice />
                </View>
              )}

              {/* PDF inline viewer — direct URI only (no Google viewer / no JS). */}
              {isPdfPreview && pdfUriForWebView && (() => {
                const sourceUri = pdfUriForWebView;
                return (
                <View style={[styles.mediaFrame, { height: pdfPreviewHeight }]}>
                  <WebView
                    source={{ uri: sourceUri }}
                    originWhitelist={pdfOriginWhitelist(sourceUri)}
                    onLoadStart={() => setPdfError(null)}
                    onError={(e) =>
                      setPdfError(
                        e?.nativeEvent?.description ?? "Failed to load PDF"
                      )
                    }
                    javaScriptEnabled={false}
                    allowFileAccess={false}
                    scalesPageToFit
                    {...(Platform.OS === "android"
                      ? { mixedContentMode: "never" as const }
                      : {})}
                  />
                  {pdfError ? (
                    <View style={styles.previewErrorOverlay}>
                      <Text style={styles.previewErrorText}>
                        {previewFixingMessage(displayFileName)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                );
              })()}

              {/* DOC / DOCX — in-app preview removed until a later update */}
              {isDocPreview && (
                <View>
                  <PreviewFallbackBanner
                    message={previewFixingMessage(displayFileName)}
                  />
                </View>
              )}

              {isAudioPreview && displayMediaUri && (
  <>
    <InlineAudioPlayer uri={displayMediaUri} />
    <AudioTranscript fileId={String(selectedFile?.id ?? "")} />
  </>
)}

              {displayMediaUri &&
                !isImagePreview &&
                !isVideoPreview &&
                !isPdfPreview &&
                !isDocPreview &&
                !isAudioPreview &&
                !(isTextPreview || isMarkdownPreview) && (
                  <PreviewFallbackBanner
                    message={previewFixingMessage(displayFileName)}
                  />
                )}
            </View>
          ) : !offlineImageOrPdfBlocked &&
            !(
              isTextPreview ||
              isMarkdownPreview ||
              String(previewUrl ?? "").trim() ||
              String(selectedFile?.url ?? "").trim()
            ) ? (
            <PreviewFallbackBanner
              message={previewFixingMessage(displayFileName)}
            />
          ) : !offlineImageOrPdfBlocked &&
            !displayMediaUri &&
            !(isTextPreview || isMarkdownPreview) &&
            (String(previewUrl ?? "").trim() ||
              String(selectedFile?.url ?? "").trim()) ? (
            <View className="mb-3">
              <PreviewFallbackBanner
                message={previewFixingMessage(displayFileName)}
              />
            </View>
          ) : null}

        </ScrollView>
      </View>
      <FullscreenImageOverlay
        imageUri={fullscreenImageUri}
        visible={Boolean(fullscreenImageUri)}
        onClose={() => setFullscreenImageUri(null)}
      />
    </View>
  );

  if (hostedInModal) {
    return overlay;
  }

  return (
    <Modal
      visible={isVisible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      supportedOrientations={["portrait", "landscape"]}
    >
      {overlay}
    </Modal>
  );
};

const styles = StyleSheet.create({
  headerButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  copyLinkButton: {
    height: 48,
    paddingHorizontal: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  bodyContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 16,
  },
  mediaFrame: {
    width: "100%",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#111",
  },
  previewErrorOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 16,
  },
  previewErrorText: {
    color: "#fff",
    marginBottom: 12,
    textAlign: "center",
  },
  primaryButton: {
    backgroundColor: "#3B82F6",
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "600",
  },
  accentButton: {
    backgroundColor: "#D7827E",
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 8,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  accentButtonText: {
    color: "#111827",
    fontWeight: "700",
  },
  centeredButton: {
    alignSelf: "center",
    marginTop: 12,
  },
  offlinePdfPanel: {
    width: "100%",
    minHeight: 130,
    borderRadius: 10,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  offlinePdfText: {
    color: "#F9FAFB",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 10,
    fontSize: 13,
  },
  audioBlock: {
    marginTop: 4,
  },
  audioButton: {
    backgroundColor: "#D7827E",
    borderRadius: 10,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  audioButtonText: {
    color: "#111827",
    fontWeight: "700",
    fontSize: 15,
  },
  audioSlider: {
    width: "100%",
    height: 40,
    marginTop: 10,
  },
  audioTime: {
    color: "#9CA3AF",
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
  },
});