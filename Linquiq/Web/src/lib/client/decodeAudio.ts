// Tell TypeScript that the global Window object might have this property
declare global {
    interface Window {
        webkitAudioContext?: typeof AudioContext;
    }
}

/**
 * Fetches an audio file from a URL, decodes it, and resamples it to 16kHz mono.
 * Returns the Float32Array required by Transformers.js Whisper models.
 */
export async function decodeAudioForTransformers(url: string): Promise<Float32Array> {
    // Fetches the audio file from S3
    const response = await fetch(url);
    if (!response.ok) throw new Error("Failed to fetch audio file");
    const arrayBuffer = await response.arrayBuffer();

    // Cleanly falls back to Safari's webkitAudioContext without casting
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
        throw new Error("AudioContext is not supported in this browser.");
    }

    // Initializes AudioContext at 16kHz (Whisper's required sample rate)
    const audioContext = new AudioContextClass({
        sampleRate: 16000,
    });

    // Decodes the audio data
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    // Extracts the first channel (mono) as a Float32Array
    const audioData = audioBuffer.getChannelData(0);

    return audioData;
}