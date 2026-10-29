import { pipeline, type Pipeline, env } from '@huggingface/transformers';

// Skip local file checks in browser
env.allowLocalModels = false;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

let transcriber: Pipeline | null = null;

self.postMessage({ status: 'init' });

// Define an interface for the Hugging Face progress payload
interface ModelProgress {
  file: string;
  progress?: number;
  status?: string;
  name?: string;
  loaded?: number;
  total?: number;
}

self.addEventListener('message', async (e) => {
  const { type, audioData } = e.data;

  if (type === 'load') {
    try {
      console.log("[Worker] Downloading Whisper model weights from Hugging Face...");
      
      transcriber = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', {
        progress_callback: (progress: ModelProgress) => {
          console.log(`[Model Download] ${progress.file}: ${Math.round(progress.progress || 0)}%`);
        }
      });

      console.log("[Worker] Model loaded successfully!");
      self.postMessage({ status: 'ready' });
    } catch (err) {
      console.error("[Worker] Failed to load model:", err);
      self.postMessage({ status: 'error', error: String(err) });
    }
  } 
  
  if (type === 'transcribe' && transcriber) {
    self.postMessage({ status: 'transcribing' });
    try {
      // audioData must be 16kHz Float32Array
      const result = await transcriber(audioData);
      self.postMessage({ status: 'complete', text: result.text });
    } catch (err) {
      self.postMessage({ status: 'error', error: String(err) });
    }
  }
});