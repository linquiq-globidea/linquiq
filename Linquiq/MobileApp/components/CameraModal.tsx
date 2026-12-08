/**
 * Camera Modal component:
 *
 * full screen capture surface:
 * - asks for camera permission as soon as it opens
 * - takes a photo, or records a short video, and hands the uri back to the caller
 * - closes back to the home screen
 *
 */
import React, { useState, useEffect, useRef } from "react";
import { View, Text, TouchableOpacity, Alert, StyleSheet, Modal, Platform } from "react-native";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { FontAwesomeIcon } from "./AppIcon";
import { faXmark, faCamera, faRotate, faVideo, faStop } from "@fortawesome/free-solid-svg-icons";
import { track } from "../utils/perfLog";
import { logSafeWarn } from "../utils/safeLog";
import "../global.css";

/** keps clips well under the server's 50 MB upload limit  */
const MAX_VIDEO_SECONDS = 60;
const MAX_VIDEO_BYTES = 45 * 1024 * 1024;
const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

interface CameraModalProps {
  isVisible: boolean;
  onClose: () => void;
  onPhotoTaken: (photoUri: string) => void;
  onVideoRecorded?: (videoUri: string) => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({
  isVisible,
  onClose,
  onPhotoTaken,
  onVideoRecorded,
}) => {
  const [facing, setFacing] = useState<"front" | "back">("back");
  const [isReady, setIsReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<any>(null);
  const [mode, setMode] = useState<"photo" | "video">("photo");
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const discardRecordingRef = useRef(false);

  useEffect(() => {
    if (isVisible && permission && !permission.granted && permission.canAskAgain) {
      requestPermission().catch((e) =>
        logSafeWarn("[camera] permission request failed", e)
      );
    }
  }, [isVisible, permission, requestPermission]);

  // a reopened camera has to report ready again before capture is safe.
  useEffect(() => {
    if (!isVisible) {
      setIsReady(false);
      setMode("photo");
      setIsRecording(false);
    }
  }, [isVisible]);

  // ask for the microphone the first time video mode is opened.
  useEffect(() => {
    if (mode === "video" && micPermission && !micPermission.granted && micPermission.canAskAgain) {
      requestMicPermission().catch((e) =>
        logSafeWarn("[camera] microphone permission request failed", e)
      );
    }
  }, [mode, micPermission, requestMicPermission]);

  // recording clock.
  useEffect(() => {
    if (!isRecording) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  const takePicture = async () => {
    if (!cameraRef.current || !isReady || isCapturing) return;
    setIsCapturing(true);
    const t = track("TAKE PHOTO");
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        base64: false,
      });
      if (!photo?.uri) throw new Error("Camera returned no image");
      t.done();
      onPhotoTaken(photo.uri);
      onClose();
    } catch (error) {
      t.fail("capture", error);
      Alert.alert("Error", "Failed to take picture");
    } finally {
      setIsCapturing(false);
    }
  };

  const startRecording = async () => {
    if (!cameraRef.current || !isReady || isRecording) return;
    discardRecordingRef.current = false;
    setIsRecording(true);
    const t = track("RECORD VIDEO");
    try {
      const video = await cameraRef.current.recordAsync({
        maxDuration: MAX_VIDEO_SECONDS,
        maxFileSize: MAX_VIDEO_BYTES,
        // iOS records QuickTime files; ask for H.264 so browsers can play them.
        ...(Platform.OS === "ios" ? { codec: "avc1" } : {}),
      });
      if (discardRecordingRef.current) return;
      if (!video?.uri) throw new Error("Camera returned no video");
      t.done();
      onVideoRecorded?.(video.uri);
      onClose();
    } catch (error) {
      if (!discardRecordingRef.current) {
        t.fail("record", error);
        Alert.alert("Error", "Failed to record video");
      }
    } finally {
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    cameraRef.current?.stopRecording();
  };

  // closing mid recording throws the clip away instead of saving it.
  const handleClose = () => {
    if (isRecording) {
      discardRecordingRef.current = true;
      cameraRef.current?.stopRecording();
    }
    onClose();
  };

  const switchCamera = () =>
    setFacing((current) => (current === "back" ? "front" : "back"));

  let body: React.ReactNode = <View className="flex-1 bg-black" />;
  if (isVisible) {
    if (!permission || !permission.granted) {
      body = (
        <View className="flex-1 bg-black items-center justify-center px-6">
          <Text className="text-white text-lg text-center mb-4">
            We need your permission to show the camera
          </Text>
          {permission ? (
            <TouchableOpacity
              onPress={requestPermission}
              className="bg-button-outline rounded-md py-3 px-6"
              style={{ minHeight: 48, justifyContent: "center" }}
              delayPressIn={0}
              accessibilityRole="button"
            >
              <Text className="text-black font-semibold">Grant Permission</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={onClose}
            style={styles.cancelButton}
            delayPressIn={0}
            accessibilityRole="button"
          >
            <Text className="text-gray-400">Cancel</Text>
          </TouchableOpacity>
        </View>
      );
    } else {
      body = (
        <View className="flex-1 bg-black">
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode={mode === "video" ? "video" : "picture"}
            videoQuality="720p"
            mute={!micPermission?.granted}
            onCameraReady={() => setIsReady(true)}
          />

          <View className="absolute top-12 left-0 right-0 flex-row justify-between items-center px-6">
            <TouchableOpacity
              onPress={handleClose}
              style={styles.iconButton}
              delayPressIn={0}
              accessibilityRole="button"
              accessibilityLabel="Close camera"
            >
              <FontAwesomeIcon icon={faXmark} size={20} color="white" />
            </TouchableOpacity>

            <Text className="text-white text-lg font-semibold">
              {isRecording
                ? `● ${formatClock(elapsed)} / ${formatClock(MAX_VIDEO_SECONDS)}`
                : mode === "video"
                  ? "Video"
                  : "Camera"}
            </Text>

            <TouchableOpacity
              onPress={switchCamera}
              disabled={isRecording}
              style={[styles.iconButton, isRecording ? styles.captureBusy : undefined]}
              delayPressIn={0}
              accessibilityRole="button"
              accessibilityLabel="Switch camera"
            >
              <FontAwesomeIcon icon={faRotate} size={20} color="white" />
            </TouchableOpacity>
          </View>

          <View className="absolute bottom-12 left-0 right-0 items-center">
            {onVideoRecorded ? (
              <View className="flex-row mb-6">
                {(["photo", "video"] as const).map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setMode(m)}
                    disabled={isRecording}
                    delayPressIn={0}
                    accessibilityRole="button"
                    accessibilityLabel={m === "photo" ? "Photo mode" : "Video mode"}
                    style={{ paddingHorizontal: 16, paddingVertical: 8, opacity: isRecording ? 0.4 : 1 }}
                  >
                    <Text className={mode === m ? "text-white font-bold" : "text-gray-400"}>
                      {m === "photo" ? "PHOTO" : "VIDEO"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <TouchableOpacity
              onPress={mode === "photo" ? takePicture : isRecording ? stopRecording : startRecording}
              disabled={!isReady || isCapturing}
              className={`w-20 h-20 rounded-full border-4 border-white items-center justify-center ${
                mode === "video" ? "" : isReady ? "bg-white" : "bg-gray-400"
              }`}
              style={[
                isCapturing ? styles.captureBusy : undefined,
                mode === "video" ? { backgroundColor: isReady ? "#dc2626" : "#9ca3af" } : undefined,
              ]}
              delayPressIn={0}
              accessibilityRole="button"
              accessibilityLabel={
                mode === "photo" ? "Take a photo" : isRecording ? "Stop recording" : "Start recording"
              }
            >
              <FontAwesomeIcon
                icon={mode === "photo" ? faCamera : isRecording ? faStop : faVideo}
                size={30}
                color={mode === "video" || !isReady ? "white" : "black"}
              />
            </TouchableOpacity>
          </View>
        </View>
      );
    }
  }

  return (
    <Modal
      visible={isVisible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
      supportedOrientations={["portrait", "landscape"]}
    >
      {body}
    </Modal>
  );
};

const styles = StyleSheet.create({
  iconButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  captureBusy: {
    opacity: 0.6,
  },
  cancelButton: {
    marginTop: 16,
    minHeight: 48,
    justifyContent: "center",
  },
});