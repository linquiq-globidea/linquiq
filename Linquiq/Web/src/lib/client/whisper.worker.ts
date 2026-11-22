import { pipeline, env } from '@huggingface/transformers';

// Skip local file checks in browser
env.allowLocalModels = false;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

// Define the signature for the Whisper model
type WhisperTranscriber = (
  audio: Float32Array,
  options?: { chunk_length_s?: number; stride_length_s?: number }
) => Promise<{ text: string }>;

let transcriber: WhisperTranscriber | null = null;

self.postMessage({ status: 'init' });

self.addEventListener('message', async (e) => {
  const { type, audioData } = e.data;

  if (type === 'load') {
    try {
      console.log("[Worker] Downloading Whisper model weights from Hugging Face...");
      
      const pipe = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', {
        progress_callback: (progress) => {
          // Check if properties exist on this specific member
          const file = progress && typeof progress === 'object' && 'file' in progress ? String(progress.file) : 'model';
          const pct = progress && typeof progress === 'object' && 'progress' in progress ? Number(progress.progress) : 0;
          console.log(`[Model Download] ${file}: ${Math.round(pct)}%`);
          if (pct > 0) {
            self.postMessage({ status: 'progress', file, progress: pct });
          }
        }
      });

      // Cast the pipeline to ignature
      transcriber = pipe as unknown as WhisperTranscriber;

      console.log("[Worker] Model loaded successfully!");
      self.postMessage({ status: 'ready' });
    } catch (err) {
      console.error("[Worker] Failed to load model:", err);
      // extract error message
      const errorMessage = err instanceof Error ? err.message : String(err);
      self.postMessage({ status: 'error', error: errorMessage });
    }
  } 
  
  if (type === 'transcribe' && transcriber) {
    self.postMessage({ status: 'transcribing' });
    try {
      // audioData must be 16kHz Float32Array
      const result = await transcriber(audioData, {
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      
      self.postMessage({ status: 'complete', text: result.text });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      self.postMessage({ status: 'error', error: errorMessage });
    }
  }

  if (type === 'transcribe' && !transcriber) {
    self.postMessage({ status: 'error', error: 'Model is not loaded yet.' });
  }
  
});