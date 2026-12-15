// Chromium only: hosts the translation worker for the background service worker.
import { WorkerHost } from "../../mt/host";

const host = new WorkerHost();

browser.runtime.onMessage.addListener((msg: unknown) => {
  const m = msg as { target?: string; type?: string; reqId: number; from: string; to: string; texts: string[]; sources: { records: string; attachments: string } };
  if (m?.target !== "offscreen" || m.type !== "translate") return undefined;
  return host.translate(m.from, m.to, m.texts, m.sources, (loaded, total) => {
    void browser.runtime.sendMessage({ type: "mtProgressRelay", reqId: m.reqId, loaded, total }).catch(() => {});
  }).then((result) => ({ result }), (e) => ({ error: e instanceof Error ? e.message : String(e) }));
});
