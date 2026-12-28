/**
 * Mic → 16 kHz mono WAV, recorded with Web Audio.
 *
 * Why not MediaRecorder: in the macOS webview it records AAC/MP4, which Saaras
 * rejects. Raw PCM wrapped in a WAV header works everywhere, needs no ffmpeg,
 * and at 16 kHz a 10 s clip is only ~320 KB.
 *
 * Stops by itself after ~1.3 s of silence once you've spoken, or at 30 s.
 */

const RATE = 16000;
const SILENCE_MS = 1300;
const MAX_MS = 30000;
const LOUD = 0.02; // RMS above this counts as speech

/* On a Mac, echo cancellation makes WebKit open the mic through Apple's voice-processing unit,
 * which turns every other app's sound down while the mic is on and cuts it for a moment when the
 * mic closes. A single mic press needs none of that: plain capture leaves your music and videos
 * alone. Voice mode and calls, which keep listening while Sightgeist talks, ask for it (echo). */
const isMac = navigator.userAgent.includes("Mac");
const MIC: MediaTrackConstraints = isMac
  ? { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  : { channelCount: 1, echoCancellation: true, noiseSuppression: true };

export type Recording = { stop: () => void; cancel: () => void };

/** hold: keep listening through pauses until stop() (hold-to-dictate), still capped at 30 s. */
/** echo: cancel the speakers' sound (voice mode and calls, which listen while Sightgeist talks). On
 * a Mac this lowers other audio while the mic is open, as on a phone call; a single mic press doesn't. */
export async function record(onDone: (wav: Blob) => void, onLevel?: (rms: number) => void,
                             hold = false, echo = false): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: echo ? { ...MIC, echoCancellation: true } : MIC });
  } catch (err) {
    // Some (Windows) drivers reject these settings: a plain request still works there.
    if ((err as Error).name === "NotAllowedError") throw err;
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  }
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const started = performance.now();
  let spoke = false, lastLoud = started, finished = false;

  proc.onaudioprocess = (ev) => {
    const data = new Float32Array(ev.inputBuffer.getChannelData(0));
    chunks.push(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    const rms = Math.sqrt(sum / data.length);
    onLevel?.(rms);
    const now = performance.now();
    if (rms > LOUD) { spoke = true; lastLoud = now; }
    if ((!hold && spoke && now - lastLoud > SILENCE_MS) || now - started > MAX_MS) finish(true);
  };
  src.connect(proc);
  proc.connect(ctx.destination); // WebKit only runs the processor when it's connected

  function finish(keep: boolean) {
    if (finished) return;
    finished = true;
    proc.disconnect(); src.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    const rate = ctx.sampleRate;
    ctx.close();
    if (keep && spoke) onDone(toWav(resample(join(chunks), rate, RATE), RATE));
    else onDone(new Blob()); // nothing said, or cancelled: whoever waits on it moves on
  }
  return { stop: () => finish(true), cancel: () => finish(false) };
}

function join(parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Linear resample; fine for speech going to an STT model. */
function resample(x: Float32Array, from: number, to: number) {
  if (from === to) return x;
  const n = Math.floor(x.length * to / from), out = new Float32Array(n), k = from / to;
  for (let i = 0; i < n; i++) {
    const p = i * k, j = Math.floor(p), f = p - j;
    out[i] = x[j] * (1 - f) + (x[j + 1] ?? x[j]) * f;
  }
  return out;
}

function toWav(x: Float32Array, rate: number) {
  const buf = new ArrayBuffer(44 + x.length * 2), v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([buf], { type: "audio/wav" });
}

export async function toBase64(b: Blob) {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * A long recording (a meeting or lecture), handed over in pieces so nothing large sits in
 * memory or goes over the socket at once. Echo cancellation is off: the other side of a call
 * comes out of the speakers, and it would otherwise be cancelled out of the recording.
 */
export async function recordLong(onPiece: (wav: Blob, seq: number) => void, pieceMs = 120_000,
                                 onLevel?: (rms: number) => void): Promise<{ stop: () => void }> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC, echoCancellation: false } });
  } catch (err) {
    if ((err as Error).name === "NotAllowedError") throw err;
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  }
  const ctx = new AudioContext();
  const rate = ctx.sampleRate;
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  let chunks: Float32Array[] = [], since = performance.now(), seq = 0;
  const flush = () => {
    if (!chunks.length) return;
    onPiece(toWav(resample(join(chunks), rate, RATE), RATE), seq++);
    chunks = [];
  };
  proc.onaudioprocess = (ev) => {
    const data = new Float32Array(ev.inputBuffer.getChannelData(0));
    chunks.push(data);
    if (onLevel) { let sum = 0; for (const v of data) sum += v * v; onLevel(Math.sqrt(sum / data.length)); }
    if (performance.now() - since > pieceMs) { flush(); since = performance.now(); }
  };
  src.connect(proc);
  proc.connect(ctx.destination);
  return { stop: () => {
    proc.disconnect(); src.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
    flush();
  } };
}
