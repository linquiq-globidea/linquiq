import { pipeline, env } from '@xenova/transformers';

// skip local file checks in browser
env.allowLocalModels = false;

let transcriber: any = null;

self.addEventListener('message', async (e) => {
  const { type, audioData } = e.data;

  if (type === 'load') {
    // load lightweight english-only model for in-browser WASM
    transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en');
    self.postMessage({ status: 'ready' });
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