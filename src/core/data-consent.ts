// Firefox's data collection permissions: Wordfinch collects nothing by default; a feature that
// sends page content or login information somewhere asks first (manifest: optional
// data_collection_permissions). Chromium has no such permissions, and Firefox versions without
// them don't enforce them, so there the answer is always yes.

export type DataKind = "websiteContent" | "authenticationInfo";
/** AI explanations: the word and its sentence go to the AI provider the user chose. */
export const FOR_AI: DataKind[] = ["websiteContent"];
/** wordfinch-helper's AnkiWeb sync: the login, and cards with page sentences, go to AnkiWeb. */
export const FOR_ANKIWEB: DataKind[] = ["websiteContent", "authenticationInfo"];

export const NO_CONSENT_AI = "Firefox doesn't allow Wordfinch to send page text for AI explanations; allow it in the settings";
export const NO_CONSENT_ANKIWEB = "Firefox doesn't allow Wordfinch to send cards and your login to AnkiWeb; allow it in the settings";

interface PermissionsLike {
  request(p: { data_collection: string[] }): Promise<boolean>;
  contains(p: { data_collection: string[] }): Promise<boolean>;
}

export function dataConsent(perms: PermissionsLike | undefined, firefox: boolean) {
  const enforced = firefox && !!perms;
  return {
    /** Ask (call it straight from a click: Firefox only asks during user input). */
    async ask(kinds: DataKind[]): Promise<boolean> {
      if (!enforced) return true;
      try { return await perms!.request({ data_collection: kinds }); } catch { return true; }   // no such permissions here
    },
    async has(kinds: DataKind[]): Promise<boolean> {
      if (!enforced) return true;
      try { return await perms!.contains({ data_collection: kinds }); } catch { return true; }
    },
  };
}

/** For this browser. Test builds don't ask: a permission prompt would stop the browser tests. */
export function browserConsent() {
  const firefox = typeof navigator !== "undefined" && navigator.userAgent.includes("Firefox");
  return dataConsent(browser.permissions as unknown as PermissionsLike, firefox && import.meta.env.MODE !== "test");
}
