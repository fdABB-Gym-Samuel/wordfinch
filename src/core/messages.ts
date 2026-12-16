import type { AnkiStatus } from "./anki-sync";
import type { CatalogueItem } from "../catalogue/catalogue";
import type { Installed } from "../catalogue/store";
import type { Score } from "./score";
import type { StatusExport } from "./statuses";
import type { Entry, ReadingSegment, Status, Token } from "./types";

export interface AnalyzedToken extends Token { status: Status; segments?: ReadingSegment[] }

/** Requests to the background. */
export type Request =
  | { type: "analyze"; lang: string; texts: string[] }
  | { type: "lookup"; lang: string; text: string }
  | { type: "setStatus"; lang: string; changes: Record<string, Status> }
  | { type: "score"; score: Score }
  | { type: "exportStatuses" }
  | { type: "importStatuses"; data: unknown; mode: "merge" | "replace" }
  | { type: "importWordList"; lang: string; text: string; column?: number; status: Status }
  | { type: "stats" }
  | { type: "listStatus"; lang: string; status: Status }
  | { type: "translate"; from: string; to: string; texts: string[]; /** the texts' language pack, to prepare them */ lang?: string }
  | { type: "explain"; lang: string; word: string; sentence: string; reading?: string; meanings?: string[] }
  | { type: "setAiKey"; key: string; /** default: claude */ provider?: string }
  | { type: "aiKeyStatus"; provider?: string }
  | { type: "aiModels"; provider: string }
  | { type: "catalogue" }
  | { type: "setVideoTracks"; id: string; data: unknown }
  | { type: "videoTracks" }
  | { type: "fetchSubtitle"; url: string }
  | { type: "installedLanguages" }
  | { type: "installDictionary"; id: string;
      /** The user's own copy of its first source: a link, or a file kept for the background (DictionaryStore.putUpload). */
      url?: string; upload?: string; name?: string }
  | { type: "removeDictionary"; id: string }
  | { type: "addList"; id: string; status: Status }
  | { type: "ankiStatus" }
  | { type: "ankiSync" }
  | { type: "ankiProbe" }
  | { type: "ankiLogin"; username: string; password: string; endpoint?: string }
  | { type: "ankiLogout" }
  | { type: "ankiResolve"; direction: "upload" | "download" }
  | { type: "saveCard"; lang: string; word: string; sentence: string; url: string; title?: string; translation?: string;
      media?: { field: string; name: string; data: string }[] };

export type ResponseOf<R extends Request> =
  R extends { type: "analyze" } ? AnalyzedToken[][]
  : R extends { type: "lookup" } ? Entry[]
  : R extends { type: "setStatus" } ? Record<string, Status>
  : R extends { type: "score" } ? null
  : R extends { type: "exportStatuses" } ? StatusExport
  : R extends { type: "importStatuses" | "importWordList" } ? number
  : R extends { type: "stats" } ? { analyze: number }
  : R extends { type: "ankiStatus" | "ankiSync" | "ankiProbe" | "ankiLogin" | "ankiLogout" | "ankiResolve" } ? AnkiStatus
  : R extends { type: "saveCard" } ? { queued: boolean }
  : R extends { type: "listStatus" } ? string[]
  : R extends { type: "translate" } ? string[]
  : R extends { type: "explain" } ? string
  : R extends { type: "setAiKey" } ? null
  : R extends { type: "aiKeyStatus" } ? { set: boolean; hint: string }
  : R extends { type: "aiModels" } ? string[]
  : R extends { type: "setVideoTracks" } ? null
  : R extends { type: "videoTracks" } ? { id: string; data: unknown } | null
  : R extends { type: "fetchSubtitle" } ? string
  : R extends { type: "catalogue" } ? { items: CatalogueItem[]; installed: Record<string, Installed> }
  : R extends { type: "installedLanguages" } ? string[]
  : R extends { type: "installDictionary" } ? { entries: number }
  : R extends { type: "removeDictionary" } ? null
  : R extends { type: "addList" } ? number
  : never;

/** Messages to content scripts. */
export type TabMessage =
  | { type: "statusesChanged"; lang: string; changes: Record<string, Status> }
  | { type: "collectUnknown" }
  | { type: "getScore" }
  | { type: "getVideo" }
  | { type: "mtProgress"; loaded: number; total: number }
  | { type: "languagesChanged" };

export type TabResponseOf<M extends TabMessage> =
  M extends { type: "collectUnknown" } ? { lang: string; keys: string[] } | null
  : M extends { type: "getScore" } ? Score | null
  : M extends { type: "getVideo" } ? { state: "loading" | "none" | "noDictionary" | "shown" | null } | null
  : null;

function unwrap<T>(reply: unknown): T {
  if (reply && typeof reply === "object" && "error" in reply) throw new Error(String((reply as { error: unknown }).error));
  return reply as T;
}

export async function send<R extends Request>(req: R): Promise<ResponseOf<R>> {
  return unwrap(await browser.runtime.sendMessage(req));
}

export async function sendToTab<M extends TabMessage>(tabId: number, msg: M): Promise<TabResponseOf<M>> {
  return unwrap(await browser.tabs.sendMessage(tabId, msg));
}
