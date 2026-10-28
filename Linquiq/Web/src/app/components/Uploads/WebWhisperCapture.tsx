"use client";

import React, { useState, useEffect, useRef } from 'react';
import { uploadNote } from '@/lib/server/uploadNote';

export function WebWhisperCapture() {
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [workerReady, setWorkerReady] = useState(false);
  
  const workerRef = useRef<Worker | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Initialize the Web Worker
  useEffect(() => {
    workerRef.current = new Worker(
      new URL('../../../lib/client/whisper.worker.ts', import.meta.url), 
      { type: 'module' }
    );

    workerRef.current.onmessage = (e) => {
      if (e.data.status === 'ready') setWorkerReady(true);
      if (e.data.status === 'complete') {
        const text = e.data.text;
        setTranscript(text);
        // Save to ArangoDB once transcription is done
        uploadNote("Voice Memo Transcript", text);
      }
    };

    workerRef.current.postMessage({ type: 'load' });
    return () => workerRef.current?.terminate();
  }, []);

  const startRecording = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorderRef.current = new MediaRecorder(stream);
    audioChunksRef.current = [];

    mediaRecorderRef.current.ondataavailable = (e) => audioChunksRef.current.push(e.data);
    mediaRecorderRef.current.start();
    setIsRecording(true);
  };

  const stopRecording = async () => {
    if (!mediaRecorderRef.current) return;
    mediaRecorderRef.current.stop();
    setIsRecording(false);
    
    mediaRecorderRef.current.onstop = async () => {
      const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      
      // Upload raw audio using local-upload route
      const formData = new FormData();
      formData.append("file", audioBlob);
      const audioKey = `audio-${Date.now()}.webm`;
      await fetch(`/api/files/local-upload?key=${audioKey}`, {
        method: 'PUT',
        body: audioBlob
      });

      // Resample to 16kHz for Whisper Worker
      const arrayBuffer = await audioBlob.arrayBuffer();
      const audioCtx = new window.AudioContext({ sampleRate: 16000 });
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      const float32Data = audioBuffer.getChannelData(0); 
      
      workerRef.current?.postMessage({ type: 'transcribe', audioData: float32Data });
    };
  };

  return (
    <div className="flex flex-col gap-4 p-4 border rounded shadow-sm">
      <h3 className="font-semibold">Voice Capture</h3>
      <button 
        disabled={!workerReady}
        onMouseDown={startRecording}
        onMouseUp={stopRecording}
        className={`px-4 py-2 rounded text-white ${isRecording ? 'bg-red-500' : 'bg-blue-500'} disabled:bg-gray-400`}
      >
        {!workerReady ? 'Loading AI Model...' : isRecording ? 'Release to Stop' : 'Hold to Record'}
      </button>
      {transcript && (
        <div className="mt-2 p-3 bg-gray-50 rounded">
          <p className="text-sm text-gray-700"><strong>Transcript:</strong> {transcript}</p>
        </div>
      )}
    </div>
  );
}