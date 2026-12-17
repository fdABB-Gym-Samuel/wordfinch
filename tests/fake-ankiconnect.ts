// A stand-in for desktop Anki with the AnkiConnect add-on (API version 6): just the actions
// Wordfinch uses, over an in-memory collection. Used by unit tests (as `fetch`) and by the
// e2e fixture server (as an HTTP handler).

export interface FakeCard { model: string; fields: Record<string, string>; type: number; queue: number; interval: number }
interface Model { fields: string[]; css: string; templates: { Name: string; Front: string; Back: string }[] }
interface Note { id: number; model: string; deck: string; fields: Record<string, string>; tags: string[] }

export function fakeAnkiConnect(opts: { models?: Record<string, string[]>; cards?: FakeCard[]; allow?: boolean; requireKey?: boolean } = {}) {
  const models = new Map<string, Model>(Object.entries(opts.models ?? {}).map(([n, f]) => [n, { fields: f, css: "", templates: [] }]));
  const cards = (opts.cards ?? []).map((c, i) => ({ ...c, id: 1000 + i }));
  const notes: Note[] = [];
  const decks = new Set<string>(["Default"]);
  const media = new Map<string, string>();
  const state = { running: true, allow: opts.allow ?? true, requireKey: opts.requireKey ?? false, permissionRequests: 0, calls: [] as string[] };
  let nextId = 1;

  const wrap = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).map(([k, v], order) => [k, { value: v, order }]));
  const noteQuery = (q: string) => /"note:((?:\\.|[^"\\])*)"/.exec(q)?.[1].replace(/\\(.)/g, "$1");

  function act(action: string, p: Record<string, unknown>): unknown {
    switch (action) {
      case "requestPermission":
        state.permissionRequests++;
        return state.allow ? { permission: "granted", requireApikey: state.requireKey, version: 6 } : { permission: "denied" };
      case "version": return 6;
      case "modelNames": return [...models.keys()];
      case "modelFieldNames": {
        const m = models.get(p.modelName as string);
        if (!m) throw new Error(`model was not found: ${p.modelName}`);
        return m.fields;
      }
      case "findCards": {
        const q = p.query as string;
        const model = noteQuery(q);
        return cards.filter((c) => c.model === model && (!q.includes("-is:new") || c.type !== 0)).map((c) => c.id);
      }
      case "cardsInfo":
        return (p.cards as number[]).map((id) => cards.find((c) => c.id === id)).filter(Boolean).map((c) => ({
          cardId: c!.id, modelName: c!.model, type: c!.type, queue: c!.queue, interval: c!.interval,
          fields: Object.fromEntries(Object.entries(c!.fields).map(([k, v], order) => [k, { value: v, order }])),
          question: "<div>…</div>".repeat(20), answer: "<div>…</div>".repeat(20),
        }));
      case "createModel": {
        const name = p.modelName as string;
        if (models.has(name)) throw new Error("Model name already exists");
        models.set(name, { fields: p.inOrderFields as string[], css: p.css as string, templates: p.cardTemplates as Model["templates"] });
        return { name };
      }
      case "modelFieldAdd": {
        const m = models.get(p.modelName as string);
        if (!m) throw new Error("model was not found");
        m.fields.splice(p.index as number, 0, p.fieldName as string);
        return null;
      }
      case "modelTemplates": {
        const m = models.get(p.modelName as string);
        if (!m) throw new Error(`model was not found: ${p.modelName}`);
        return Object.fromEntries(m.templates.map((t) => [t.Name, { Front: t.Front, Back: t.Back }]));
      }
      case "modelStyling": {
        const m = models.get(p.modelName as string);
        if (!m) throw new Error(`model was not found: ${p.modelName}`);
        return { css: m.css };
      }
      case "updateModelTemplates": {
        const { name, templates } = p.model as { name: string; templates: Record<string, { Front: string; Back: string }> };
        const m = models.get(name)!;
        m.templates = m.templates.map((t) => (templates[t.Name] ? { Name: t.Name, ...templates[t.Name] } : t));
        return null;
      }
      case "updateModelStyling": {
        const { name, css } = p.model as { name: string; css: string };
        models.get(name)!.css = css;
        return null;
      }
      case "createDeck": decks.add(p.deck as string); return 1;
      case "storeMediaFile": {
        const name = p.filename as string;
        media.set(name, p.data as string);
        return name;
      }
      case "findNotes": {
        const q = p.query as string;
        const model = noteQuery(q);
        // studied cards' notes (each fake card is its own note): Anki's card searches
        const ivl = /prop:ivl>=(\d+)/.exec(q);
        if (q.includes("is:review") || q.includes("-is:new")) {
          return cards.filter((c) => c.model === model
            && (!q.includes("is:review") || c.type === 2)
            && (!ivl || c.interval >= Number(ivl[1]))
            && (!q.includes("-is:new") || c.type !== 0)
            && (!q.includes("-is:suspended") || c.queue !== -1)).map((c) => c.id);
        }
        const word = /"Word:((?:\\.|[^"\\])*)"/.exec(q)?.[1].replace(/\\(.)/g, "$1");
        return notes.filter((n) => n.model === model && (word === undefined || n.fields.Word === word)).map((n) => n.id);
      }
      case "notesInfo":
        return (p.notes as number[]).map((id) => {
          const n = notes.find((x) => x.id === id);
          if (n) return { noteId: n.id, modelName: n.model, fields: wrap(n.fields) };
          const c = cards.find((x) => x.id === id);
          return c ? { noteId: c.id, modelName: c.model, fields: wrap(c.fields) } : {};
        });
      case "addNote": {
        const n = p.note as { deckName: string; modelName: string; fields: Record<string, string>; tags?: string[] };
        const m = models.get(n.modelName);
        if (!m) throw new Error(`model was not found: ${n.modelName}`);
        if (!decks.has(n.deckName)) throw new Error(`deck was not found: ${n.deckName}`);
        const note = { id: nextId++, model: n.modelName, deck: n.deckName, fields: n.fields, tags: n.tags ?? [] };
        notes.push(note);
        return note.id;
      }
      default: throw new Error("unsupported action");
    }
  }

  /** One AnkiConnect request body → its reply body. */
  function handle(body: { action: string; version?: number; params?: Record<string, unknown> }) {
    state.calls.push(body.action);
    try {
      return { result: act(body.action, body.params ?? {}), error: null };
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : String(e) };
    }
  }

  const fetch = async (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (!state.running) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(handle(JSON.parse(String(init?.body)))), { headers: { "content-type": "application/json" } });
  };

  return { state, notes, models, decks, media, handle, fetch };
}
