import { useState, useRef, useEffect } from "react";
import { Platform, Alert } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { useAudioRecorder, AudioModule, RecordingPresets } from "expo-audio";
import { initWhisper } from 'whisper.rn';
import { formatDateTime } from "../utils/helpers";
import {
  ensureMicrophonePermission,
  enterRecordingAudioMode,
  exitRecordingAudioMode,
} from "../utils/permissions";
import { track } from "../utils/perfLog";
import { logSafeError, logSafeWarn } from "../utils/safeLog";
const whisperModel = require("../assets/models/ggml-tiny.en-q5_1.bin");

export type FileItem = {
  id: number;
  name: string;
  date: string;
  type: string;
  typeColor: string;
  number: string;
  createdAt: string;
  creator: string;
  url: string;
  /** Added so App.tsx can read recordingItem?.uri without type errors */
  uri?: string;
  content: string;
  durationMs?: number;
  mediaType?: string;
};

interface VoiceRecordProps {
  onRecordingSaved: (recordingItem: FileItem) => void;
  defaultFiles: FileItem[];
  bundles: FileItem[];
  notes: FileItem[];
  currentUserEmail?: string;
  /** Countdown seconds before auto-start (0 to start immediately) */
  recordingDuration?: number;
}

/** Small helper to produce a short random id */
function shortId(len = 4) {
  return Math.random().toString(16).slice(2, 2 + len);
}

/** Builds a unique, human-friendly .m4a filename */
function buildUniqueMp3Name(now = new Date()) {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const sid = shortId();

  // use iOS .wav and Android .m4a for whisper compatibility
  const ext = Platform.OS === "ios" ? ".wav" : ".m4a";
  return `voice_${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}_${sid}${ext}`;
}

type NativeVoiceRecorder = {
  startRecording(): Promise<string>;
  stopRecording(): Promise<string>;
};

export const useVoiceRecord = ({
  onRecordingSaved,
  defaultFiles,
  bundles,
  notes,
  currentUserEmail,
  recordingDuration = 60,
}: VoiceRecordProps) => {
  const [isRecordingActive, setIsRecordingActive] = useState(false);
  const [isAudioRequesting, setIsAudioRequesting] = useState(false);
  const [isCountdownActive, setIsCountdownActive] = useState(false);
  const [countdownSeconds, setCountdownSeconds] = useState(recordingDuration);
  const [recordingElapsed, setRecordingElapsed] = useState(0);

  // Initialize expo-audio recorder using high quality preset
  // const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const audioRecorder = useAudioRecorder({ 
    isMeteringEnabled: true, 
    extension: Platform.OS === "ios" ? ".wav" : ".m4a",
    sampleRate: 16000, 
    numberOfChannels: 1,
    bitRate: 256000,
    ios: { 
      extension: '.wav', 
      audioQuality: 127, 
      linearPCMBitDepth: 16, 
      linearPCMIsBigEndian: false, 
      linearPCMIsFloat: false, 
    }, 
    android: { 
      extension: '.m4a',
      outputFormat: 'mpeg4',
      audioEncoder: 'aac',
      sampleRate: 16000,
    }, 
    web: { 
      mimeType: 'audio/webm', 
      bitsPerSecond: 128000,
    },
  })
  
  const nativeRecorderRef = useRef<NativeVoiceRecorder | null>(null);
  const activeRecorderRef = useRef<"native" | "expo" | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const isPreparingRef = useRef<boolean>(false);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearCountdown = () => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setIsCountdownActive(false);
    setCountdownSeconds(recordingDuration);
  };

  const beginCountdown = () => {
    if (isCountdownActive || isRecordingActive) return;
    setIsCountdownActive(true);
    setCountdownSeconds(recordingDuration);
    countdownIntervalRef.current = setInterval(() => {
      setCountdownSeconds((prev) => {
        if (prev <= 1) {
          clearCountdown();
          startRecordingAsync();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const startRecordingAsync = async () => {
    if (isAudioRequesting || isRecordingActive || isPreparingRef.current) return;

    setIsAudioRequesting(true);
    isPreparingRef.current = true;
    const t = track("START RECORDING");

    try {
      const allowed = await ensureMicrophonePermission();
      if (!allowed) {
        t.fail("microphone not allowed");
        Alert.alert("Permission required", "Microphone permission is needed to record audio.");
        return;
      }

      t.step("microphone allowed");

      let startedNative = false;

      if (Platform.OS === "ios") {
        try {
          const native = requireOptionalNativeModule(
            "LinquiqNoiseSuppression"
          ) as NativeVoiceRecorder | null;

          if (native) {
            await native.startRecording();
            nativeRecorderRef.current = native;
            activeRecorderRef.current = "native";
            startedNative = true;
            t.step("Apple voice processing enabled");
          } else {
            console.warn("[VoiceRecord] Native noise suppression unavailable; using expo-audio");
          }
        } catch (nativeError) {
          logSafeWarn("Noise suppression start failed; using expo-audio", nativeError);
        }
      }

      if (!startedNative) {
        await enterRecordingAudioMode();
        t.step("audio session ready");

        await audioRecorder.prepareToRecordAsync();
        t.step("recorder prepared");

        await audioRecorder.record();
        activeRecorderRef.current = "expo";
      }

      recordingStartedAtRef.current = Date.now();
      setRecordingElapsed(0);
      setIsRecordingActive(true);
      t.done(startedNative ? "recording with noise suppression" : "recording with expo-audio");
    } catch (err) {
      t.fail("could not start", err);
      logSafeError("Failed to start recording", err);

      if (nativeRecorderRef.current) {
        try {
          await nativeRecorderRef.current.stopRecording();
        } catch {}
      }

      nativeRecorderRef.current = null;
      activeRecorderRef.current = null;
      recordingStartedAtRef.current = null;
      await exitRecordingAudioMode().catch(() => {});
      Alert.alert("Error", "Failed to start recording.");
    } finally {
      setIsAudioRequesting(false);
      isPreparingRef.current = false;
      setCountdownSeconds(recordingDuration);
    }
  };

  const stopRecordingAsync = async () => {
    if (!isRecordingActive) {
      setIsRecordingActive(false);
      setRecordingElapsed(0);
      setCountdownSeconds(recordingDuration);
      return;
    }

    setIsAudioRequesting(true);
    const t = track("STOP RECORDING");

    try {
      let uri = "";
      const startedAt = recordingStartedAtRef.current;
      let durationMs = startedAt
        ? Math.max(0, Date.now() - startedAt)
        : Math.round(recordingElapsed * 1000);

      if (activeRecorderRef.current === "native") {
        const native = nativeRecorderRef.current;
        if (!native) throw new Error("Native recorder unavailable during stop.");

        uri = await native.stopRecording();
        nativeRecorderRef.current = null;
        t.step("noise-suppressed recorder closed");
      } else {
        await audioRecorder.stop();
        uri = audioRecorder.uri ?? "";

        const expoDurationMs = Math.round((audioRecorder.currentTime ?? 0) * 1000);
        if (expoDurationMs > 0) durationMs = expoDurationMs;

        t.step("expo-audio recorder closed");
      }

      activeRecorderRef.current = null;
      recordingStartedAtRef.current = null;

      await exitRecordingAudioMode().catch((err) => {
        logSafeWarn("Could not reset audio session", err);
      });

      if (!uri) throw new Error("Recording returned no audio file URI.");

      console.log("[Whisper] Actual recording URI:", uri);
      t.step("length measured");
      t.step("running local transcription");

      const whisperContext = await initWhisper({
        filePath: whisperModel,
      });

      let transcribedText: string;
      try {
        const { promise } = whisperContext.transcribe(uri, {
          language: "en",
          tokenTimestamps: false,
        });
        const response = await promise;
        transcribedText = response.result;
      } finally {
        await whisperContext.release();
      }

      console.log("[Whisper] Raw Output:", JSON.stringify(transcribedText));
      t.step("transcription complete");

      const now = new Date();
      const formattedDate = formatDateTime(now);
      const timestampISO = now.toISOString();
      const referenceNumber = (
        defaultFiles.length + bundles.length + notes.length + 241
      ).toString();

      const uniqueName = buildUniqueMp3Name(now);

      const newRecordingItem: FileItem = {
        id: now.getTime(),
        name: uniqueName,
        date: formattedDate,
        type: "Audio",
        typeColor: "red",
        number: referenceNumber,
        createdAt: timestampISO,
        creator: currentUserEmail ?? "me",
        url: uri,
        uri,
        content: transcribedText,
        durationMs,
        mediaType: "audio",
      };

      t.done(`${Math.round(durationMs / 1000)}s clip handed to the app`);
      onRecordingSaved?.(newRecordingItem);
    } catch (err) {
      t.fail("could not save", err);
      logSafeError("Failed to stop recording", err);

      if (nativeRecorderRef.current) {
        try {
          await nativeRecorderRef.current.stopRecording();
        } catch {}
      }

      await exitRecordingAudioMode().catch(() => {});
      Alert.alert("Error", "Failed to save the recording.");
    } finally {
      nativeRecorderRef.current = null;
      activeRecorderRef.current = null;
      recordingStartedAtRef.current = null;
      setIsRecordingActive(false);
      setRecordingElapsed(0);
      setCountdownSeconds(recordingDuration);
      setIsAudioRequesting(false);
    }
  };

  const cancelCountdown = () => {
    clearCountdown();
  };

  const handleMicrophonePress = async () => {
    if (isAudioRequesting) return;

    if (isRecordingActive) {
      await stopRecordingAsync();
      return;
    }
    if (isCountdownActive) {
      cancelCountdown();
      return;
    }
    if (recordingDuration <= 0) {
      await startRecordingAsync();
      return;
    }
    beginCountdown();
  };

  useEffect(() => {
    if (isRecordingActive) {
      recordingTimerRef.current = setInterval(() => {
        setRecordingElapsed((prev) => Number((prev + 0.1).toFixed(1)));
      }, 100);
    } else if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
    };
  }, [isRecordingActive]);

  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (nativeRecorderRef.current) {
        const native = nativeRecorderRef.current;
        nativeRecorderRef.current = null;
        void native.stopRecording().catch((err) => {
          logSafeWarn("Failed to cleanup native recording", err);
        });
      }
      if (audioRecorder.isRecording) {
        try {
          audioRecorder.stop();
        } catch (err) {
          logSafeWarn("Failed to cleanup recording on unmount", err);
        }
      }
    };
  }, [audioRecorder]);

  return {
    handleMicrophonePress,
    isRecordingActive,
    isCountdownActive,
    countdownSeconds,
    recordingElapsed,
    isAudioRequesting,
  };
};

export const VoiceRecord = useVoiceRecord;