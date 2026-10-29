import { useState, useRef, useEffect } from "react";
import { Platform, Alert } from "react-native";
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

      await enterRecordingAudioMode();
t.step("audio session ready");

// Prepare the recorder before starting
await audioRecorder.prepareToRecordAsync();
t.step("recorder prepared");

await audioRecorder.record();
      t.step("recorder prepared");

      setRecordingElapsed(0);
      setIsRecordingActive(true);
      t.done("now recording");
    } catch (err) {
      t.fail("could not start", err);
      logSafeError("Failed to start recording", err);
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
      // Stop the recorder and fetch the stored URI/duration from it
      await audioRecorder.stop();
      t.step("recorder closed");
      await exitRecordingAudioMode();

      const uri = audioRecorder.uri ?? "";
      console.log("[Whisper] Actual recording URI:", uri);
      // expo-audio records the duration in seconds on the recorder object
      const durationMs = Math.round((audioRecorder.currentTime ?? 0) * 1000);
      t.step("length measured");

      // run whisper locally 
      t.step("running local transcription"); 
      const whisperContext = await initWhisper({ 
        filePath: whisperModel,
      }); 

      // transcribe local file instantly 

      const { promise } = whisperContext.transcribe(uri, { 
        language: 'en', 
        tokenTimestamps: false,
      });

      const { result: transcribedText } = await promise;

      console.log("[Whisper] Raw Output:", `"${transcribedText}"`);

      // release model 
      await whisperContext.release();
      t.step("transcription complete");

      const now = new Date();
      const formattedDate = formatDateTime(now);
      const timestampISO = now.toISOString();
      const referenceNumber = (
        defaultFiles.length + bundles.length + notes.length + 241
      ).toString();

      // Build a unique .m4a filename
      const uniqueName = buildUniqueMp3Name(now);

      const newRecordingItem: FileItem = {
        id: now.getTime(),
        name: uniqueName, // e.g., voice_2026-10-23_12-00-00_ab12.m4a
        date: formattedDate,
        type: "Audio",               // show as Audio in your UI / filters
        typeColor: "red",
        number: referenceNumber,
        createdAt: timestampISO,
        creator: currentUserEmail ?? "me",
        url: uri,                    // local file:// URI (used by upload step in App.tsx)
        uri,                         // added for compatibility with App.tsx (recordingItem?.uri)
        content: transcribedText,
        durationMs,
        mediaType: "audio",
      };

      t.done(`${Math.round(durationMs / 1000)}s clip handed to the app`);
      onRecordingSaved?.(newRecordingItem);
    } catch (err) {
      t.fail("could not save", err);
      logSafeError("Failed to stop recording", err);
      Alert.alert("Error", "Failed to save the recording.");
    } finally {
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