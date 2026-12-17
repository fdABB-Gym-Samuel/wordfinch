// A video's current frame and a stretch of its audio, for cards.

/** p, or a rejection after ms: no step of a recording may wait forever. */
const within = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took too long`)), ms))]);

// Data URLs, not typed arrays: in Firefox, a content script may not copy the bytes of the page's own
// Blobs into its own arrays ("Permission denied to access property constructor"); strings cross freely.
const toBase64 = (blob: Blob): Promise<string> => new Promise((ok, no) => {
  const r = new FileReader();
  // up to ";base64,": a type can have commas in it (video/webm;codecs=vp9,opus)
  r.addEventListener("load", () => ok(String(r.result).replace(/^data:.*?;base64,/, "")));
  r.addEventListener("error", () => no(r.error));
  r.readAsDataURL(blob);
});

/** The frame on screen as WebP (base64), at most maxWidth pixels wide. */
export async function screenshot(video: HTMLVideoElement, maxWidth = 640): Promise<string> {
  const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((video.videoWidth || 640) * scale));
  canvas.height = Math.max(1, Math.round((video.videoHeight || 360) * scale));
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/webp", 0.8);
  if (!url.startsWith("data:image/webp")) throw new Error("this browser can't encode WebP screenshots");
  return url.replace(/^data:[^,]*,/, "");
}

// Chromium: captureStream(); Firefox: mozCaptureStream() (both leave what you hear alone; muting and
// volume only apply to the speakers). Last resort: Web Audio, once per element (the element then plays
// through wordfinch's audio graph, which also feeds recordings).
const graphs = new WeakMap<HTMLMediaElement, { ctx: AudioContext; source: MediaElementAudioSourceNode }>();

function audioStream(video: HTMLVideoElement): { stream: MediaStream; picture: MediaStreamTrack[]; done(): void } {
  const v = video as HTMLVideoElement & { captureStream?(): MediaStream; mozCaptureStream?(): MediaStream };
  const capture = typeof v.captureStream === "function" ? () => v.captureStream!()
    : typeof v.mozCaptureStream === "function" ? () => v.mozCaptureStream!() : null;
  if (capture) {
    const captured = capture();
    const stream = new MediaStream(captured.getAudioTracks());
    return { stream, picture: captured.getVideoTracks(), done: () => captured.getTracks().forEach((t) => t.stop()) };   // don't leave captures running
  }
  let g = graphs.get(video);
  if (!g) {
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(video);
    source.connect(ctx.destination);   // keep it audible
    graphs.set(video, (g = { ctx, source }));
  }
  const dest = g.ctx.createMediaStreamDestination();
  g.source.connect(dest);
  void g.ctx.resume().catch(() => {});
  return { stream: dest.stream, picture: [], done: () => g!.source.disconnect(dest) };
}

/** How long a recording waits for a paused video to play again. */
const PAUSED_LIMIT_MS = 60_000;

/** A line as recorded: its audio, and (when asked and the video allows) a short clip of it with sound. Base64. */
export interface RecordedLine { audio: string; clip?: string }

/** Play [start, end) and record its audio as WebM/Opus (base64); position and play state are put back. */
export async function recordAudio(video: HTMLVideoElement, start: number, end: number): Promise<string> {
  return (await recordLine(video, start, end, false)).audio;
}

/** Play [start, end) and record its audio (WebM/Opus) and, with clip, a video clip of it (WebM, VP9 or VP8 with
 *  Opus, about 0.7 Mbit/s: a few hundred kB for a line); position and play state are put back. */
export async function recordLine(video: HTMLVideoElement, start: number, end: number, clip: boolean): Promise<RecordedLine> {
  const was = { time: video.currentTime, paused: video.paused, rate: video.playbackRate };
  video.playbackRate = 1;   // the card's audio at normal speed
  const { stream, picture, done } = audioStream(video);
  try {
    if (!stream.getAudioTracks().length) throw new Error("this video has no audio to record");
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    rec.addEventListener("dataavailable", (e) => { if (e.data.size) chunks.push(e.data); });
    const stopped = new Promise<void>((ok) => rec.addEventListener("stop", () => ok()));
    // the clip: picture and sound together, from the same playback
    const clipType = clip && picture.length
      ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
    let clipRec: MediaRecorder | null = null;
    const clipChunks: Blob[] = [];
    let clipStopped: Promise<void> = Promise.resolve();
    if (clipType) {
      try {
        clipRec = new MediaRecorder(new MediaStream([...picture, ...stream.getAudioTracks()]),
          { mimeType: clipType, videoBitsPerSecond: 700_000, audioBitsPerSecond: 96_000 });
        clipRec.addEventListener("dataavailable", (e) => { if (e.data.size) clipChunks.push(e.data); });
        const r = clipRec;
        clipStopped = new Promise<void>((ok) => r.addEventListener("stop", () => ok()));
      } catch { clipRec = null; }   // this browser can't record the picture: audio only
    }

    video.currentTime = start;
    await within(new Promise<void>((ok) => video.addEventListener("seeked", () => ok(), { once: true })), 5000, "seeking");
    rec.start();
    clipRec?.start();
    await within(video.play(), 3000, "starting playback");
    // a timer, not animation frames: those don't run while the tab is hidden. Paused (by the user): the
    // recording pauses too and goes on with the video; seeking away, or a minute without playing, ends it.
    await new Promise<void>((ok) => {
      const recorders = [rec, clipRec].filter((r): r is MediaRecorder => r !== null);
      let waited = 0;
      const poll = setInterval(() => {
        const t = video.currentTime;
        if (t >= end || video.ended || t < start - 0.5 || waited > PAUSED_LIMIT_MS) return finish();
        if (video.paused) {
          waited += 50;
          for (const r of recorders) if (r.state === "recording") r.pause();
        } else {
          for (const r of recorders) if (r.state === "paused") r.resume();
        }
      }, 50);
      const limit = setTimeout(finish, (end - start) * 1000 / Math.max(0.25, video.playbackRate) + 3000 + PAUSED_LIMIT_MS);
      function finish() { clearTimeout(limit); clearInterval(poll); ok(); }
    });
    rec.stop();
    if (clipRec?.state === "recording") clipRec.stop();
    await within(stopped, 3000, "finishing the recording");
    await within(clipStopped, 5000, "finishing the clip").catch(() => {});
    const audio = await toBase64(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
    const clipData = clipChunks.length ? await toBase64(new Blob(clipChunks, { type: clipRec?.mimeType || "video/webm" })) : undefined;
    return { audio, ...(clipData ? { clip: clipData } : {}) };
  } finally {
    done();
    video.playbackRate = was.rate;
    video.currentTime = was.time;
    if (was.paused) video.pause(); else void video.play().catch(() => {});
  }
}
