const WHISPER_RATE = 16000;

/** Downloads a video/audio file and returns its audio */
export async function extractAudio16k(src: string): Promise<Float32Array> {
    const res = await fetch(src);
    if (!res.ok) throw new Error("Could not download the video.");
    const data = await res.arrayBuffer();

    const ctx = new AudioContext();
    let decoded: AudioBuffer;
    try {
        decoded = await ctx.decodeAudioData(data);
    } catch {
        throw new Error("This browser can't read the audio in this video.");
    } finally {
        void ctx.close();
    }

    const frames = Math.ceil(decoded.duration * WHISPER_RATE);
    const offline = new OfflineAudioContext(1, frames, WHISPER_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
}