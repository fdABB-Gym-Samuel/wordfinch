import { readFileSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";
import { ANKI_CLOSED, createAnkiConnect } from "../../src/core/anki-connect";
import { BACK, CSS, FIELDS, FRONT, OLD_LAYOUTS } from "../../src/core/anki-note";
import { createAnkiSync } from "../../src/core/anki-sync";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "../../src/core/settings";
import { StatusStore } from "../../src/core/statuses";
import { createZhPack } from "../../src/packs/zh";
import { ZhDictionary } from "../../src/packs/zh/dictionary";
import { fakeAnkiConnect, type FakeCard } from "../fake-ankiconnect";
import { FIXTURE_ROWS } from "./zh-fixture";

function make(anki: ReturnType<typeof fakeAnkiConnect>) {
  const added = new Map<string, number>();
  return createAnkiConnect({
    url: async () => "http://127.0.0.1:8765",
    fetch: anki.fetch,
    added: { get: async (k) => added.get(k), set: async (k, v) => { added.set(k, v); } },
  });
}

const card = (model: string, fields: Record<string, string>, type: number, queue: number, interval: number): FakeCard =>
  ({ model, fields, type, queue, interval });

test("version: asks Anki for permission and speaks protocol 1", async () => {
  const anki = fakeAnkiConnect();
  expect(await make(anki).request("version")).toMatchObject({ protocol: 1 });
  expect(anki.state.permissionRequests).toBe(1);
});

test("version: a refusal or an API key requirement is a readable error", async () => {
  await expect(make(fakeAnkiConnect({ allow: false })).request("version")).rejects.toThrow(/didn't allow/);
  await expect(make(fakeAnkiConnect({ requireKey: true })).request("version")).rejects.toThrow(/API key/);
});

test("Anki not running is ANKI_CLOSED", async () => {
  const anki = fakeAnkiConnect();
  anki.state.running = false;
  await expect(make(anki).request("version")).rejects.toThrow(ANKI_CLOSED);
});

test("word statuses: guessed Word fields (any language), configured note types, studied cards only", async () => {
  const anki = fakeAnkiConnect({
    models: { "Basic vocab": ["Word", "Back"], "Spanish": ["Front", "Back"], "Other": ["Front", "Back"] },
    cards: [
      card("Basic vocab", { Word: "<b>chat</b>", Back: "cat" }, 2, 2, 30),          // review, long interval: known
      card("Basic vocab", { Word: "chien&nbsp;", Back: "dog" }, 2, 2, 5),            // review, short: learning
      card("Basic vocab", { Word: "oiseau[sound:o.mp3]", Back: "bird" }, 1, 1, 0),  // learning
      card("Basic vocab", { Word: "neuf", Back: "new" }, 0, 0, 0),                   // new: nothing
      card("Basic vocab", { Word: "pause", Back: "paused" }, 1, -1, 0),             // suspended learning: nothing
      card("Spanish", { Front: "perro", Back: "dog" }, 2, 2, 40),
      card("Other", { Front: "ignored", Back: "x" }, 2, 2, 40),                      // no Word field, not configured
    ],
  });
  const link = make(anki);
  await link.request("configure", { noteTypes: [{ noteType: "Spanish", field: "Front", lang: "es" }], knownInterval: 21 });
  const r = await link.request("wordStatuses", { offset: 0, limit: 5000 });
  expect(r).toEqual({ words: { "": { chat: "known", chien: "learning", oiseau: "learning" }, es: { perro: "known" } }, next: null });
  // without cardsInfo, which makes Anki render every card's question and answer
  expect(anki.state.calls).not.toContain("cardsInfo");
});

test("addNote: creates the note type and deck once, stores media, bolds the word, adds each card once", async () => {
  const anki = fakeAnkiConnect();
  const link = make(anki);
  const fields = { Word: "perro", Meaning: "dog", Sentence: "El perro <ladra>.", Source: "https://e.com/" };
  const media = [{ field: "Screenshot", name: "../shot.jpg", data: "AAAA" }, { field: "Audio", name: "a.webm", data: "BBBB" }];
  const r1 = await link.request<{ noteId: number; duplicate: boolean }>("addNote", { deck: "Spanish::wordfinch", fields, media, cardId: "uid-1" });
  expect(r1.duplicate).toBe(false);
  const again = await link.request<{ noteId: number }>("addNote", { deck: "Spanish::wordfinch", fields, media, cardId: "uid-1" });
  expect(again.noteId).toBe(r1.noteId);
  expect(anki.notes).toHaveLength(1);
  const note = anki.notes[0];
  expect(note.model).toBe("wordfinch");
  expect(note.deck).toBe("Spanish::wordfinch");
  expect(note.fields.Sentence).toBe("El <b>perro</b> &lt;ladra&gt;.");
  expect(note.fields.Screenshot).toBe('<img src="shot.jpg">');
  expect(note.fields.Audio).toBe("[sound:a.webm]");
  expect(anki.media.get("shot.jpg")).toBe("AAAA");
  expect(anki.models.get("wordfinch")!.fields).toEqual(FIELDS);

  const r2 = await link.request<{ duplicate: boolean }>("addNote", { deck: "Spanish::wordfinch", fields, media: [], cardId: "uid-2" });
  expect(r2.duplicate).toBe(true);
  expect(anki.state.calls.filter((a) => a === "createModel")).toHaveLength(1);
});

test("a note type with the first layout (sentence on the front) gets the new one; one changed by hand is kept", async () => {
  const anki = fakeAnkiConnect();
  const old = OLD_LAYOUTS[0];
  anki.models.set("wordfinch", { fields: FIELDS, css: old.css, templates: [{ Name: "Recognition", Front: old.front, Back: old.back }] });
  const link = make(anki);
  await link.request("addNote", { fields: { Word: "perro" }, media: [], cardId: "u1" });
  expect(anki.models.get("wordfinch")!.templates[0]).toMatchObject({ Front: FRONT, Back: BACK });
  expect(anki.models.get("wordfinch")!.css).toBe(CSS);
  anki.models.get("wordfinch")!.templates[0].Front = "<b>mine {{Word}}</b>";
  await link.request("addNote", { fields: { Word: "gato" }, media: [], cardId: "u2" });
  expect(anki.models.get("wordfinch")!.templates[0].Front).toBe("<b>mine {{Word}}</b>");
});

test("Anki that doesn't answer (a dialog open, busy) times out instead of hanging the sync", async () => {
  const hang = (_u: unknown, init?: RequestInit) => new Promise<Response>((_, reject) =>
    init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError"))));
  const link = createAnkiConnect({ url: async () => "http://127.0.0.1:8765", fetch: hang as typeof fetch, timeoutMs: 50,
    added: { get: async () => undefined, set: async () => {} } });
  await expect(link.request("wordStatuses", {})).rejects.toThrow(/didn't answer/);
});

test("the helper's commands that need AnkiWeb aren't there", async () => {
  await expect(make(fakeAnkiConnect()).request("login", { username: "u", password: "p" })).rejects.toThrow(/AnkiConnect/);
});

test("the card template is the helper's", () => {
  const py = readFileSync(new URL("../../helper/wordfinch_helper/notes.py", import.meta.url), "utf8");
  const block = (name: string) => new RegExp(`${name} = """([\\s\\S]*?)"""`).exec(py)![1];
  expect(FRONT).toBe(block("FRONT"));
  expect(BACK).toBe(block("BACK"));
  expect(FRONT).toBe('<div class="word">{{Word}}</div>');   // the word on the front, the rest on the back
  expect(CSS).toBe(block("CSS"));
  expect(py).toContain(`FIELDS = ${JSON.stringify(FIELDS).replace(/,/g, ", ")}`);
});

// ----- through the sync, as the extension uses it -----

let n = 0;
let store: StatusStore;
let settings: Settings;
beforeEach(async () => {
  store = await StatusStore.open(`ac${n++}`);
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true, via: "ankiconnect" } }).settings;
});
const pack = createZhPack(async () => ZhDictionary.fromRows(FIXTURE_ROWS, 60_101_967));
const sync = (anki: ReturnType<typeof fakeAnkiConnect>) => createAnkiSync({
  link: make(anki),
  store: async () => store,
  settings: async () => settings,
  getPack: async (id) => { if (id !== "zh") throw new Error("no pack"); await pack.load(); return pack; },
  languages: ["zh"],
  broadcast: () => {},
});

test("sync through AnkiConnect: statuses from Anki; with Anki closed, offline and cards wait", async () => {
  const anki = fakeAnkiConnect({ models: { Vocab: ["Word"] }, cards: [card("Vocab", { Word: "学习" }, 2, 2, 50)] });
  const s = sync(anki);
  expect((await s.sync()).state).toBe("ready");
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("known");

  anki.state.running = false;
  await s.saveCard({ lang: "zh", word: "中文", sentence: "我学习中文。", url: "https://e.com/" });
  const offline = await s.sync();
  expect(offline.state).toBe("offline");
  expect(offline.message).toMatch(/Anki isn't open/);
  expect(offline.queued).toBe(1);

  anki.state.running = true;
  const back = await s.sync();
  expect(back).toMatchObject({ state: "ready", queued: 0 });
  expect(anki.notes.map((x) => x.fields.Word)).toEqual(["中文"]);
});

test("a clip shows where the screenshot is, with the screenshot as its still image", async () => {
  const anki = fakeAnkiConnect();
  await make(anki).request("addNote", { fields: { Word: "perro" }, cardId: "c1",
    media: [{ field: "Screenshot", name: "s.webp", data: "AA" }, { field: "Audio", name: "a.webm", data: "BB" }, { field: "Video", name: "c.webm", data: "CC" }] });
  expect(anki.notes[0].fields.Screenshot).toBe('<video src="c.webm" poster="s.webp" controls playsinline preload="metadata"></video>');
  expect(anki.notes[0].fields.Audio).toBe("[sound:a.webm]");
});

test("the spoken word: Anki's play button in Anki, nothing (not the raw tag) in viewers that don't know it", async () => {
  const anki = fakeAnkiConnect();
  await make(anki).request("addNote", { fields: { Word: "流利", Reading: "liúlì [anki:tts lang=zh_CN]流利[/anki:tts]" }, cardId: "t1", media: [] });
  expect(anki.notes[0].fields.Reading).toBe('liúlì <span class="tts">[anki:tts lang=zh_CN]流利[/anki:tts]</span>');
  expect(CSS).toMatch(/\.tts \{[^}]*font-size: 0/);
});

test("a wordfinch note type without the sentence's reading gets that field, once", async () => {
  const anki = fakeAnkiConnect();
  anki.models.set("wordfinch", { fields: FIELDS.filter((f) => f !== "SentenceReading"), css: CSS, templates: [{ Name: "Recognition", Front: FRONT, Back: BACK }] });
  await make(anki).request("addNote", { fields: { Word: "a", SentenceReading: "wǒ" }, media: [], cardId: "r1" });
  expect(anki.models.get("wordfinch")!.fields).toContain("SentenceReading");
  expect(anki.notes.at(-1)!.fields.SentenceReading).toBe("wǒ");
});

test("the first word-on-the-front layout gets the speech tag hidden; the current layout isn't rewritten", async () => {
  const anki = fakeAnkiConnect();
  anki.models.set("wordfinch", { fields: FIELDS, css: OLD_LAYOUTS[1].css, templates: [{ Name: "Recognition", Front: FRONT, Back: BACK }] });
  await make(anki).request("addNote", { fields: { Word: "a" }, media: [], cardId: "x1" });
  expect(anki.models.get("wordfinch")!.css).toBe(CSS);
  const fresh = fakeAnkiConnect();
  fresh.models.set("wordfinch", { fields: FIELDS, css: CSS, templates: [{ Name: "Recognition", Front: FRONT, Back: BACK }] });
  await make(fresh).request("addNote", { fields: { Word: "a" }, media: [], cardId: "x2" });
  expect(fresh.state.calls.filter((c) => c.startsWith("updateModel"))).toEqual([]);
});
