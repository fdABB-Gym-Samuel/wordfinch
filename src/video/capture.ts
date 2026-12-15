// A video's current frame and a stretch of its audio, for cards.

/** p, or a rejection after ms: no step of a recording may wait forever. */
const within = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took too long`)), ms))]);

// Data URLs, not typed arrays: in Firefox, a content script may not copy the bytes of the page's own
// Blobs into its own arrays ("Permission denied to access property constructor"); strings cross freely.
const toBase64 = (blob: Blob): Promise<string> => new Promise((ok, no) => {
  const r = new FileReader();
  r.addEventListener("load", () => ok(String(r.result).replace(/^data:[^,]*,/, "")));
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

function audioStream(video: HTMLVideoElement): { stream: MediaStream; done(): void } {
  const v = video as HTMLVideoElement & { captureStream?(): MediaStream; mozCaptureStream?(): MediaStream };
  const capture = typeof v.captureStream === "function" ? () => v.captureStream!()
    : typeof v.mozCaptureStream === "function" ? () => v.mozCaptureStream!() : null;
  if (capture) {
    const captured = capture();
    const stream = new MediaStream(captured.getAudioTracks());
    return { stream, done: () => captured.getTracks().forEach((t) => t.stop()) };   // don't leave captures running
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
  return { stream: dest.stream, done: () => g!.source.disconnect(dest) };
}

/** Play [start, end) and record its audio as WebM/Opus (base64); position and play state are put back. */
export async function recordAudio(video: HTMLVideoElement, start: number, end: number): Promise<string> {
  const was = { time: video.currentTime, paused: video.paused, rate: video.playbackRate };
  video.playbackRate = 1;   // the card's audio at normal speed
  const { stream, done } = audioStream(video);
  try {
    if (!stream.getAudioTracks().length) throw new Error("this video has no audio to record");
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    rec.addEventListener("dataavailable", (e) => { if (e.data.size) chunks.push(e.data); });
    const stopped = new Promise<void>((ok) => rec.addEventListener("stop", () => ok()));

    video.currentTime = start;
    await within(new Promise<void>((ok) => video.addEventListener("seeked", () => ok(), { once: true })), 5000, "seeking");
    rec.start();
    await within(video.play(), 3000, "starting playback");
    // a timer, not animation frames: those don't run while the tab is hidden
    await new Promise<void>((ok) => {
      const limit = setTimeout(finish, (end - start) * 1000 / Math.max(0.25, video.playbackRate) + 3000);
      const poll = setInterval(() => { if (video.currentTime >= end || video.paused || video.ended) finish(); }, 50);
      function finish() { clearTimeout(limit); clearInterval(poll); ok(); }
    });
    rec.stop();
    await within(stopped, 3000, "finishing the recording");
    return toBase64(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
  } finally {
    done();
    video.playbackRate = was.rate;
    video.currentTime = was.time;
    if (was.paused) video.pause(); else void video.play().catch(() => {});
  }
}
