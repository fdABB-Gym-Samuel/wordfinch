# wordfinch phase 3 (YouTube) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On YouTube, wordfinch shows its own clickable subtitles (target language plus a translation line) with study controls, a transcript with the video's comprehension score, and saves cards with the line's screenshot and audio.

**Architecture:** YouTube's subtitle files need a proof-of-origin token since 2025, which only YouTube's player has. A small script in the page's own world (`world: "MAIN"`) asks the player to turn on the wanted track and passes on the subtitle file the player downloads (fetch/XHR responses for `/api/timedtext`), plus the track list from the player response. The translation line is the same request with `tlang=` added. The content script parses `json3`, draws the subtitle line as ordinary page text inside the player (so phase 1's word layer underlines it and the popup works on it), hides YouTube's own captions, and runs the study controls on the `<video>` element.

**Spec:** `docs/superpowers/specs/2026-12-14-wordfinch-design.md` → "Phase 3: YouTube".

## Global Constraints

- Only on `www.youtube.com/watch` and `m.youtube.com/watch`; test builds also on fixture pages that carry `#movie_player[data-wordfinch-fake]`.
- The main-world script does nothing but: hook fetch/XHR for `/api/timedtext` responses, read `movie_player.getPlayerResponse()`, call `loadModule("captions")`/`setOption("captions","track",…)`, fetch a translated variant of a captured URL. It talks to the content script with `window.postMessage` messages tagged `wordfinch-yt`; the content script treats everything from it as untrusted data.
- Track choice for a pack: language codes starting with the pack's `bcp47` (`zh`, `zh-Hans`, `zh-CN`, `zh-Hant`, `zh-TW`, …), manual tracks before auto-generated ones.
- Keys (only on watch pages, never while typing): `a` previous line, `d` next line, `r` replay line, `q` auto-pause on/off, `e` translation shown → blurred → hidden. Existing popup keys unchanged.
- Settings `youtube: { enabled: true, translation: "en", translationMode: "blurred", autoPause: false, showSubs: "always" | "unknown" ("unknown": only lines with unknown words) }`.
- Cards from a video: Sentence = the line, SentenceTranslation = the translation line, Source = video URL with `&t=<s>s`, Screenshot = the frame (WebP, ≤ 640 px wide), Audio = the line (WebM/Opus, recorded by replaying the line).
- Helper media sync is a setting `anki.syncMedia` (default true now that cards carry media; options page says it downloads the decks' media).

## Review Focus

1. **Videos without target-language subtitles:** no overlay, YouTube's captions untouched, a one-line notice in the toolbar popup.
2. **SPA navigation** between videos: old subtitles never show over the new video.
3. **Ads / seeking / speed changes:** the current line follows `currentTime`, never a stale timer.
4. **Saving while the video plays or is paused:** position and play state restored after recording.
5. **Typing in YouTube's comment box or search:** study keys do nothing.

## Tasks

1. **Fixtures and parsing** — a 12 s test video (ffmpeg, WebM/Opus with a tone), `tests/fixtures/pages/youtube.html` with a fake `#movie_player` (player response with tracks, `loadModule`, `setOption` that fetches `/api/timedtext?…&pot=…&fmt=json3` like YouTube), fixture-server route for `/api/timedtext` by `lang`/`tlang`; `src/youtube/json3.ts` `parseJson3(json) → Line[] { start, end, text }` (unit: manual track, ASR word segments, overlapping windows, empty/newline events); `Settings.youtube`.
2. **Bridge and overlay** — `src/entrypoints/youtube-main.content.ts` (main world), `src/youtube/bridge.ts` (content side), `src/youtube/controller.ts` (load tracks, current line from `timeupdate` + `requestAnimationFrame`, overlay inside the player, hide YouTube's captions, SPA re-init on `yt-navigate-finish`/URL change). E2E: subtitle line shown and underlined; popup on a subtitle word; translation line; video without Chinese track untouched; navigation swaps tracks.
3. **Study controls** — keys, auto-pause at line end, show-only-when-unknown, translation modes. E2E for each.
4. **Transcript and score** — a panel in YouTube's right column (`#secondary`), lines clickable to seek, current line highlighted, video score at the top (and in the toolbar popup via `getScore`). E2E.
5. **Cards from videos** — screenshot + audio capture, popup "Save card" from the overlay includes them; queued cards carry media; helper `configure {syncMedia}`. E2E: note in the collection has an image and a sound file with the right content types.
6. **Docs, review, merge.**
