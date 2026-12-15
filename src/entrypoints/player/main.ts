// Wordfinch's player for video files on this computer: the same subtitles, keys, transcript and
// cards as on video sites. The files stay in the browser (object URLs), nothing is uploaded.
import { ContentScriptContext } from "wxt/utils/content-script-context";
import { runWordfinch } from "../../page/app";
import { LocalSite, type LocalFiles } from "../../sites/local/site";

const stage = document.getElementById("stage")!;
const side = document.getElementById("side")!;
const video = stage.querySelector("video")!;
const status = document.querySelector<HTMLElement>("[data-player-status]")!;
const site = new LocalSite(stage, side, (text) => { status.textContent = text; });

const isSubtitle = (f: File) => /\.(srt|vtt|ass|ssa)$/i.test(f.name);
let videoUrl: string | null = null;

function use(files: Partial<LocalFiles>) {
  const newVideo = files.video;
  if (newVideo) {
    // another video: its own subtitle files (those of the last one don't belong to it). Subtitles
    // picked before the first video are kept: they're for it.
    if (videoUrl) files = { subtitles: null, translation: null, ...files };
    for (const input of document.querySelectorAll<HTMLInputElement>("input[data-pick='subtitles'], input[data-pick='translation']")) {
      if (files[input.dataset.pick as keyof LocalFiles] === null) input.value = "";
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(newVideo);
    video.src = videoUrl;
    document.title = `${newVideo.name} · Wordfinch player`;
  }
  site.setFiles(files);
}

for (const input of document.querySelectorAll<HTMLInputElement>("input[data-pick]")) {
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    if (f) use({ [input.dataset.pick as keyof LocalFiles]: f });
  });
}

// dropped files: the video, then the first subtitle file, then a second as the translation
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
addEventListener("dragleave", () => document.body.classList.remove("dragging"));
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const files = [...(e.dataTransfer?.files ?? [])];
  const subs = files.filter(isSubtitle);
  use({
    ...(files.find((f) => !isSubtitle(f)) ? { video: files.find((f) => !isSubtitle(f))! } : {}),
    ...(subs[0] ? { subtitles: subs[0] } : {}),
    ...(subs[1] ? { translation: subs[1] } : {}),
  });
});

const tab = await browser.tabs.getCurrent().catch(() => undefined);
// "content": the popup's styles are the content script's
await runWordfinch(new ContentScriptContext("content"), site, { tabId: tab?.id ?? -1 });
