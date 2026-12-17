import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { BROWSERS, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const FIXTURE = resolve(import.meta.dirname, "anki_fixture.py");
const PY = process.env.WORDFINCH_PYTHON ?? "python3";
const py = (...args: string[]) => execFileSync(PY, [FIXTURE, ...args], { encoding: "utf8" });
const lines = (out: string) => out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, string>);
const scratch = (p: string) => mkdtempSync(join(tmpdir(), p));
const text = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.innerText ?? "", sel);

/** A local Anki sync server standing in for AnkiWeb (user u, password p). */
async function syncServer(): Promise<{ endpoint: string; stop(): void }> {
  const port = await new Promise<number>((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  const proc: ChildProcess = spawn(PY, [FIXTURE, "server", scratch("wordfinch-srv-"), String(port)], { stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    const up = await new Promise<boolean>((ok) => { const c = createConnection(port, "127.0.0.1", () => { c.end(); ok(true); }); c.on("error", () => ok(false)); });
    if (up) return { endpoint: `http://127.0.0.1:${port}/`, stop: () => proc.kill() };
    await sleep(200);
  }
  proc.kill();
  throw new Error("sync server did not start");
}

describe.each(BROWSERS)("%s", (name) => {
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); });
  afterAll(async () => { await server?.close(); });

  test("without the helper, the options page says how to install it", async () => {
    const ctx = await launch(name, server);
    try {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true } } });
      await ctx.bg({ type: "ankiSync" });
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-anki-state]");
      await eventually(async () => /isn't installed/.test(await text(opts, "[data-anki-state]")), 3000, "no helper message");
      // the download for this computer (the tests run on Linux x86-64), with how to open it
      await opts.waitForSelector('[data-helper-download="wordfinch-helper-linux-x64"]');
      const href = await opts.$eval("[data-helper-link]", (a) => (a as HTMLAnchorElement).href);
      expect(href).toBe("https://github.com/fdABB-Gym-Samuel/wordfinch/releases/latest/download/wordfinch-helper-linux-x64");
      expect(await text(opts, "[data-helper-download]")).toMatch(/chmod \+x/);
      // or one command that downloads and sets it up, wherever downloads go
      expect(await text(opts, "[data-helper-command]")).toBe("mkdir -p ~/.local/bin && curl -fL -o ~/.local/bin/wordfinch-helper "
        + "https://github.com/fdABB-Gym-Samuel/wordfinch/releases/latest/download/wordfinch-helper-linux-x64 && chmod +x ~/.local/bin/wordfinch-helper && ~/.local/bin/wordfinch-helper install");
    } finally { await ctx.close(); }
  });

  test("desktop Anki through AnkiConnect: permission, statuses, cards; Anki closed means waiting", async () => {
    await fetch(server.url("__ankiconnect/setup"), { method: "POST", body: JSON.stringify({
      models: { Vocab: ["Word", "Back"] },
      cards: [{ model: "Vocab", fields: { Word: "学习", Back: "study" }, type: 2, queue: 2, interval: 60 }],
    }) });
    const ctx = await launch(name, server);
    try {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true, via: "ankiconnect", ankiConnectUrl: server.url("__ankiconnect") } } });
      await eventually(async () => (await ctx.bg({ type: "ankiStatus" }) as { state: string }).state === "ready", 10000, "connected");
      const state = await (await fetch(server.url("__ankiconnect/state"))).json();
      expect(state.permissionRequests).toBeGreaterThan(0);
      // a word from a "Word" field with no language: counted for Chinese, whose dictionary has it
      const [[token]] = await ctx.bg({ type: "analyze", lang: "zh", texts: ["学习"] }) as { status?: string }[][];
      expect(token.status).toBe("known");

      const opts = await ctx.extensionPage("options.html");
      await eventually(async () => /Connected to Anki/.test(await text(opts, "[data-anki-state]")), 5000, "connected text");
      expect(await opts.$("[data-anki-user]")).toBeNull();   // no AnkiWeb login with AnkiConnect

      await ctx.bg({ type: "saveCard", lang: "zh", word: "中文", sentence: "我学习中文。", url: "https://example.com/" });
      await eventually(async () => (await (await fetch(server.url("__ankiconnect/state"))).json()).notes.length === 1, 10000, "card in Anki");
      const note = (await (await fetch(server.url("__ankiconnect/state"))).json()).notes[0];
      expect(note).toMatchObject({ model: "wordfinch", deck: "wordfinch", tags: ["wordfinch"] });
      expect(note.fields.Sentence).toBe("我学习<b>中文</b>。");

      // Anki closed (nothing listening): offline, the card waits
      await ctx.bg({ type: "__saveSettings", patch: { anki: { ankiConnectUrl: "http://127.0.0.1:9/" } } });
      await ctx.bg({ type: "saveCard", lang: "zh", word: "学习", sentence: "", url: "" });
      await eventually(async () => {
        const s = await ctx.bg({ type: "ankiSync" }) as { state: string; message: string; queued: number };
        return s.state === "offline" && /Anki isn't open/.test(s.message) && s.queued === 1;
      }, 10000, "offline with a waiting card");
    } finally { await ctx.close(); }
  });

  test("setup guide: choosing desktop Anki connects; choosing the helper without it shows the download", async () => {
    await fetch(server.url("__ankiconnect/setup"), { method: "POST", body: "{}" });
    const ctx = await launch(name, server);
    try {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { ankiConnectUrl: server.url("__ankiconnect") } } });
      const setup = await ctx.extensionPage("setup.html");
      if (name === "chromium") await setup.bringToFront();   // background tabs there neither paint nor take clicks
      await setup.waitForSelector("[data-use-ankiconnect]");
      await setup.click("[data-use-ankiconnect]");
      await eventually(async () => /Connected/.test(await text(setup, "[data-setup-anki-state]")), 10000, "connected");
      await setup.click("[data-use-helper]");
      await setup.waitForSelector('[data-helper-download="wordfinch-helper-linux-x64"]', { timeout: 10000 });
    } finally { await ctx.close(); }
  });

  describe("with the helper and an existing AnkiWeb collection", () => {
    let ctx: Launched;
    let data: string;
    let ankiweb: Awaited<ReturnType<typeof syncServer>>;
    const status = () => ctx.bg<{ state: string; queued: number; message: string }>({ type: "ankiStatus" });
    const serverNotes = () => lines(py("server-notes", scratch("wordfinch-dev-"), ankiweb.endpoint));

    beforeAll(async () => {
      ankiweb = await syncServer();
      py("upload", scratch("wordfinch-phone-"), ankiweb.endpoint);   // the user's collection, from another device
      data = scratch("wordfinch-data-");                               // wordfinch's copy starts empty
      ctx = await launch(name, server, { helperData: data });
    });
    afterAll(async () => { await ctx?.close(); ankiweb?.stop(); });

    test("a card saved before Anki is set up waits", async () => {
      expect(await ctx.bg({ type: "saveCard", lang: "zh", word: "公园", sentence: "我们去公园散步吧。", url: "https://example.com/" })).toEqual({ queued: true });
      expect((await status()).queued).toBe(1);
    });

    test("a wrong password says so", async () => {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true } } });
      await ctx.bg({ type: "ankiSync" });   // the sync that switching Anki on starts; done before logging in
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-anki-user]");
      await opts.evaluate((ep) => {
        const set = (sel: string, v: string) => { const el = document.querySelector<HTMLInputElement>(sel)!; el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
        set("[data-anki-user]", "u"); set("[data-anki-pass]", "wrong"); set("[data-anki-endpoint]", ep);
      }, ankiweb.endpoint);
      await opts.waitForFunction(() => !document.querySelector<HTMLButtonElement>("form button[type=submit]")!.disabled);
      await opts.evaluate(() => document.querySelector<HTMLButtonElement>("form button[type=submit]")!.click());
      await eventually(async () => /didn't accept/.test(await text(opts, "[data-anki-state]")), 10_000, "login error shown");
    });

    test("first login downloads the collection and then sends the waiting card", async () => {
      const s = await ctx.bg<{ state: string }>({ type: "ankiLogin", username: "u", password: "p", endpoint: ankiweb.endpoint });
      expect(s.state).toBe("ready");                 // no conflict: wordfinch's copy was empty
      expect((await status()).queued).toBe(0);
      const titles = serverNotes().map((n) => n.Word);
      expect(titles).toEqual(["公园"]);              // the card reached "AnkiWeb"…
      await ctx.bg({ type: "__ankiClose" });
      await sleep(500);
      expect(lines(py("notes", data)).map((n) => n.Word)).toEqual(["公园"]);
    });

    test("statuses from the downloaded reviews show on pages", async () => {
      const page = await ctx.open(server.url("zh-simple.html"));
      await eventually(async () => (await rangesIn(page, "wordfinch-known")).includes("学习"), 5000, "学习 known");
      expect(await rangesIn(page, "wordfinch-learning")).toContain("中文");
    });

    test("save a card from the popup", async () => {
      const page = await ctx.open(server.url("zh-simple.html"));
      await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("天气"), 5000, "painted");
      const c = await wordCenter(page, "#s2", "天气");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => (await popupText(page))?.includes("天气") ?? false, 3000, "popup");
      await page.keyboard.press("s");
      await eventually(async () => /saved/i.test((await popupText(page)) ?? ""), 5000, "saved message");
      await eventually(async () => (await rangesIn(page, "wordfinch-learning")).includes("天气"), 3000, "天气 learning");
      await eventually(async () => (await status()).queued === 0, 20_000, "card sent");
      const n = serverNotes().find((x) => x.Word === "天气");
      expect(n).toBeTruthy();
      expect(n!.Sentence).toContain("<b>天气</b>");
      expect(n!.Source).toBe(server.url("zh-simple.html"));
      expect(n!.Reading).toBe('tiānqì <span class="tts">[anki:tts lang=zh_CN]天气[/anki:tts]</span>');   // with the word spoken by Anki
    });

    test("save a tracked word from the list", async () => {
      await ctx.bg({ type: "setStatus", lang: "zh", changes: { 散步: "tracked" } });
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-save-tracked='散步']");
      await opts.evaluate(() => document.querySelector<HTMLButtonElement>("[data-save-tracked='散步']")!.click());
      await eventually(async () => /saved/i.test(await text(opts, "[data-tracked]")), 5000, "saved");
      await eventually(async () => (await status()).queued === 0, 20_000, "card sent");
      expect(serverNotes().some((x) => x.Word === "散步")).toBe(true);
    });

    test("save a card from a video: the line, its translation, a clip of it with the screenshot as its still, the line's audio", async () => {
      const page = await ctx.open(server.url("youtube.html?v=vid1"));
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await page.evaluate(() => { const v = document.querySelector("video")!; v.muted = true; v.currentTime = 4; });
      await eventually(async () => page.evaluate(() => !!document.querySelector("[data-wordfinch-line] wordfinch-word")), 8000, "subtitle words");
      const c = await wordCenter(page, "[data-wordfinch-line]", "天气");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => (await popupText(page))?.includes("tiānqì") ?? false, 3000, "popup");
      await page.keyboard.press("s");
      await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved after recording");
      expect(await page.evaluate(() => document.querySelector("video")!.currentTime)).toBeCloseTo(4, 0);   // put back
      await eventually(async () => (await status()).queued === 0, 30_000, "card sent");
      const n = serverNotes().find((x) => x.Word === "天气" && x.SentenceTranslation);
      expect(n).toBeTruthy();
      expect(n!.Sentence).toContain("<b>天气</b>");
      expect(n!.SentenceTranslation).toBe("The weather is nice today.");
      expect(n!.SentenceReading).toBe("jīn tiān tiān qì hěn hǎo。");   // the sentence's pinyin, syllable by syllable
      expect(n!.Source).toMatch(/v=vid1.*t=3s/);
      const [, clip, img] = /<video src="([^"]+)" poster="([^"]+)"/.exec(n!.Screenshot)!;
      const snd = /\[sound:([^\]]+)\]/.exec(n!.Audio)?.[1];
      expect(snd).toBeTruthy();
      await ctx.bg({ type: "__ankiClose" });
      await sleep(500);
      const shot = JSON.parse(py("media", data, img));
      expect(shot.head.slice(0, 8)).toBe("52494646");          // RIFF…
      expect(shot.head.slice(16, 24)).toBe("57454250");        // …WEBP
      const audio = JSON.parse(py("media", data, snd!));
      expect(audio.head.slice(0, 8)).toBe("1a45dfa3");         // WebM (EBML)
      expect(audio.size).toBeGreaterThan(1000);
      const video = JSON.parse(py("media", data, clip));
      expect(video.head.slice(0, 8)).toBe("1a45dfa3");         // WebM, with the picture
      expect(video.size).toBeGreaterThan(audio.size);
    });

    test("save a card from a video file: a clip and audio too, no link", async () => {
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: false } } });
      const page = await ctx.extensionPage("player.html");
      await page.evaluate(async (urls) => {   // dropped on the player page
        const dt = new DataTransfer();
        for (const u of urls) dt.items.add(new File([await (await fetch(u)).blob()], u.split("/").pop()!));
        dispatchEvent(new DragEvent("drop", { dataTransfer: dt, cancelable: true }));
      }, ["media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt"].map((f) => server.url(f)));
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await page.evaluate(() => { const v = document.querySelector("video")!; v.muted = true; v.currentTime = 4; });
      await eventually(async () => page.evaluate(() => !!document.querySelector("[data-wordfinch-line] wordfinch-word")), 8000, "subtitle words");
      const c = await wordCenter(page, "[data-wordfinch-line]", "天气");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => (await popupText(page))?.includes("tiānqì") ?? false, 3000, "popup");
      await page.keyboard.press("s");
      await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved after recording");
      await eventually(async () => (await status()).queued === 0, 30_000, "card sent");
      // (the YouTube test saved the same word and line: this card is the one without a link)
      const n = serverNotes().find((x) => x.Word === "天气" && x.SentenceTranslation === "The weather is nice today." && x.Source === "");
      expect(n).toBeTruthy();
      expect(n!.Screenshot).toMatch(/<video src="[^"]+" poster=/);
      expect(n!.Audio).toMatch(/\[sound:/);
      // another word from the same line: the same recording, not a second one (no replay, one file in Anki)
      await page.keyboard.press("Escape");
      await page.evaluate(() => { document.querySelector("video")!.currentTime = 4; });
      const d = await wordCenter(page, "[data-wordfinch-line]", "今天");
      await page.mouse.click(d.x, d.y);
      await eventually(async () => (await popupText(page))?.includes("jīntiān") ?? false, 3000, "popup");
      const before = Date.now();
      await page.keyboard.press("s");
      await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved");
      expect(Date.now() - before).toBeLessThan(2500);   // the line (3 s) wasn't played again
      await eventually(async () => (await status()).queued === 0, 30_000, "second card sent");
      const m = serverNotes().find((x) => x.Word === "今天" && x.Source === "");
      expect(m).toBeTruthy();
      expect(m!.Audio).toBe(n!.Audio);
      expect(m!.Screenshot).toBe(n!.Screenshot);
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: true } } });
    });

    test("while a line is recorded, another word's popup neither pauses it nor changes the word saved", async () => {
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: false } } });
      const page = await ctx.extensionPage("player.html");
      await page.evaluate(async (urls) => {
        const dt = new DataTransfer();
        for (const u of urls) dt.items.add(new File([await (await fetch(u)).blob()], u.split("/").pop()!));
        dispatchEvent(new DragEvent("drop", { dataTransfer: dt, cancelable: true }));
      }, ["media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt"].map((f) => server.url(f)));
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await page.evaluate(() => { const v = document.querySelector("video")!; v.muted = true; v.currentTime = 1; });
      await eventually(async () => page.evaluate(() => !!document.querySelector("[data-wordfinch-line] wordfinch-word")), 8000, "subtitle words");
      const a = await wordCenter(page, "[data-wordfinch-line]", "学习");
      await page.mouse.click(a.x, a.y);
      await eventually(async () => (await popupText(page))?.includes("xuéxí") ?? false, 3000, "popup");
      await page.keyboard.press("s");
      await sleep(400);                                         // recording: the line plays again
      // (the line wraps here: inside the word's first box, not the middle of both)
      const b = await page.evaluate(() => {
        const r = [...document.querySelectorAll("[data-wordfinch-line] wordfinch-word")].find((w) => w.textContent === "中文")!.getClientRects()[0];
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await page.mouse.click(b.x, b.y);
      await eventually(async () => /zhōngwén/i.test((await popupText(page)) ?? ""), 3000, "other popup");
      await sleep(400);
      expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(false);   // still recording
      await eventually(async () => (await status()).queued === 0 && serverNotes().some((x) => x.Word === "学习" && x.Source === ""),
        30_000, "the first word's card sent");
      expect(serverNotes().some((x) => x.Word === "中文")).toBe(false);
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: true } } });
    });

    test("pausing the video while a line is recorded pauses the recording; playing goes on with it", async () => {
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: false } } });
      const page = await ctx.extensionPage("player.html");
      await page.evaluate(async (urls) => {
        const dt = new DataTransfer();
        for (const u of urls) dt.items.add(new File([await (await fetch(u)).blob()], u.split("/").pop()!));
        dispatchEvent(new DragEvent("drop", { dataTransfer: dt, cancelable: true }));
      }, ["media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt"].map((f) => server.url(f)));
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await page.evaluate(() => { const v = document.querySelector("video")!; v.muted = true; v.currentTime = 1; });
      await eventually(async () => page.evaluate(() => !!document.querySelector("[data-wordfinch-line] wordfinch-word")), 8000, "subtitle words");
      const c = await wordCenter(page, "[data-wordfinch-line]", "你们");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => /nǐmen/i.test((await popupText(page)) ?? ""), 3000, "popup");
      await page.keyboard.press("s");
      await sleep(500);
      await page.evaluate(() => document.querySelector("video")!.pause());    // the user pauses
      await sleep(1500);
      expect(await popupText(page)).toMatch(/Saving/);                       // still recording, waiting
      await page.evaluate(() => document.querySelector("video")!.play());
      await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved once played to the end");
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: true } } });
    });

    test("a saved word's popup closes when the word is clicked again (its line redrawn meanwhile)", async () => {
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: false } } });
      const page = await ctx.extensionPage("player.html");
      await page.evaluate(async (urls) => {
        const dt = new DataTransfer();
        for (const u of urls) dt.items.add(new File([await (await fetch(u)).blob()], u.split("/").pop()!));
        dispatchEvent(new DragEvent("drop", { dataTransfer: dt, cancelable: true }));
      }, ["media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt"].map((f) => server.url(f)));
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await page.evaluate(() => { const v = document.querySelector("video")!; v.muted = true; v.currentTime = 1; });
      await eventually(async () => page.evaluate(() => !!document.querySelector("[data-wordfinch-line] wordfinch-word")), 8000, "subtitle words");
      const c = await wordCenter(page, "[data-wordfinch-line]", "家里");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => /jiā/i.test((await popupText(page)) ?? ""), 3000, "popup");
      await page.keyboard.press("s");
      await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved");
      const d = await wordCenter(page, "[data-wordfinch-line]", "家里");
      await page.mouse.click(d.x, d.y);
      await eventually(async () => (await popupText(page)) === null, 3000, "closed");
      await ctx.bg({ type: "__saveSettings", patch: { video: { engine: true } } });
    });

    test("the toolbar shows Anki's state", async () => {
      // the cards above may still be syncing: the toolbar shows the state when it opens
      await eventually(async () => { const s = await status(); return s.state === "ready" && s.queued === 0; }, 30_000, "synced");
      const tb = await ctx.extensionPage("popup.html");
      await tb.waitForSelector("[data-anki-line]");
      expect(await text(tb, "[data-anki-line]")).toMatch(/synced/i);
    });
  });
});
