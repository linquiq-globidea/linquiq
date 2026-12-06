
export type FramePlanOptions = {
   
    intervalSec?: number;

    maxFrames?: number;
  };
  
  const round2 = (n: number) => Math.round(n * 100) / 100;
  
  export function planFrameTimes(duration: number, opts: FramePlanOptions = {}): number[] {
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const intervalSec = Math.max(0.5, opts.intervalSec ?? 2);
    const maxFrames = Math.max(1, Math.floor(opts.maxFrames ?? 40));
  
    const start = Math.min(0.5, duration / 2);
    const last = Math.max(start, duration - 0.25);
    const span = last - start;
  
    const wanted = Math.floor(span / intervalSec) + 1;
    const count = Math.min(maxFrames, Math.max(1, wanted));
    if (count === 1) return [round2(start)];
  
    const step = span / (count - 1);
    const times: number[] = [];
    for (let i = 0; i < count; i++) {
      const t = round2(start + step * i);
      if (times.length === 0 || t > times[times.length - 1]) times.push(t);
    }
    return times;
  }
  

  export function formatTimestamp(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }
  

  export function frameDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
    if (a.length === 0 || a.length !== b.length) return 255;
    let total = 0;
    for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
    return total / a.length;
  }
  
  const alnumCount = (s: string) => (s.match(/[A-Za-z0-9]/g) ?? []).length;
  

  export function cleanLines(text: string): string[] {
    return text
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => {
        const a = alnumCount(line);
        return a >= 3 && a / line.length >= 0.5;
      });
  }
  
  const normalizeKey = (line: string) => line.toLowerCase().replace(/[^a-z0-9]/g, "");
  
  function bigrams(s: string): Map<string, number> {
    const out = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const b = s.slice(i, i + 2);
      out.set(b, (out.get(b) ?? 0) + 1);
    }
    return out;
  }
  
  function dice(a: string, b: string): number {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const A = bigrams(a);
    const B = bigrams(b);
    let shared = 0;
    for (const [k, n] of A) shared += Math.min(n, B.get(k) ?? 0);
    return (2 * shared) / (a.length - 1 + (b.length - 1));
  }
  
  function isDuplicate(a: string, b: string, threshold: number): boolean {
    if (a === b) return true;
    const da = a.replace(/\D/g, "");
    const db = b.replace(/\D/g, "");
    if (da && db && da !== db) return false;
    return dice(a, b) >= threshold;
  }
  
  export type FrameText = { time: number; text: string };
  export type MergedGroup = { time: number; lines: string[] };
  
  export function mergeFrameTexts(frames: FrameText[], similarity = 0.85): MergedGroup[] {
    const seen: string[] = [];
    const groups: MergedGroup[] = [];
  
    for (const frame of [...frames].sort((x, y) => x.time - y.time)) {
      const fresh: string[] = [];
      for (const line of cleanLines(frame.text)) {
        const key = normalizeKey(line);
        if (!key) continue;
        if (seen.some((s) => isDuplicate(s, key, similarity))) continue;
        seen.push(key);
        fresh.push(line);
      }
      if (fresh.length > 0) groups.push({ time: frame.time, lines: fresh });
    }
    return groups;
  }
  
  export function formatGroups(groups: MergedGroup[], withTimestamps = true): string {
    return groups
      .map((g) => (withTimestamps ? `[${formatTimestamp(g.time)}]\n` : "") + g.lines.join("\n"))
      .join("\n\n");
  }