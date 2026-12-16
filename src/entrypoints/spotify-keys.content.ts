// Spotify takes some keys for itself before the page's other listeners hear them ("q"), so Wordfinch's
// study keys on its lyrics view are listened for here, before Spotify's scripts run. The lyrics adapter
// (src/sites/spotify/lyrics.ts, in the main content script, which shares this script's world) answers them.
export const KEY_HANDLER = "wordfinchSpotifyKey";

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://open.spotify.com/*", "http://127.0.0.1/*"] : ["*://open.spotify.com/*"],
  runAt: "document_start",
  main() {
    addEventListener("keydown", (e) => {
      const handle = (globalThis as Record<string, unknown>)[KEY_HANDLER] as ((e: KeyboardEvent) => boolean) | undefined;
      if (handle?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true });
  },
});
