# Releasing

GitHub Actions does the building (free on public repositories):

- **CI** (`.github/workflows/ci.yml`), on every push: type check, unit tests, a build,
  and the helper's tests on Linux, macOS and Windows.
- **Release** (`.github/workflows/release.yml`), on a `v*` tag: wordfinch-helper for
  Linux (x64, arm64), macOS (arm64, x64) and Windows (x64), each smoke-tested (started
  as a browser starts it, then installed and uninstalled; on Windows also the setup
  program, silently), plus the store zips and `SHA256SUMS`, in a **draft** GitHub release.
  Linux and macOS get a one-file program; Windows a folder build in an Inno Setup
  installer (`helper/windows/installer.iss`), because a one-file program unpacks itself
  to a temp folder on every start, which antivirus scanners slow down and distrust.

Publish the first release before submitting to the stores: until then the
settings' download button finds nothing.

## Cutting a release

1. Set the same version in `package.json` and `helper/wordfinch_helper/__init__.py`
   (a test checks they match; the workflow checks both against the tag).
2. If the extension now needs a helper command that older helpers lack, raise
   `PROTOCOL` in `helper/wordfinch_helper/__init__.py` and `HELPER_PROTOCOL` in
   `src/core/anki-sync.ts` together. Users with an older helper are then asked to
   update it in the settings.
3. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
4. When the workflow is done, check the draft under *Releases* and publish it.

The extension links to `releases/latest/download/<file>`, which only finds
**published** releases (not drafts or pre-releases); until the first release is
published, the download button in the settings leads to a 404.

A trial run without a tag: *Actions → Release → Run workflow*. It builds and tests
everything and keeps the files as workflow artifacts, without a release.

## Extension ids and the helper

The helper only answers extensions listed in `helper/wordfinch_helper/ids.json`
(also read by the flake). A store gives the extension its id, so:

1. Upload the extension to a store first (as a draft or unlisted is enough) to learn its id.
2. Add the id to `ids.json` (`chromium` for the Chrome Web Store and Edge Add-ons,
   which assign different ids; `firefox` is the add-on id in the manifest and doesn't change).
3. Release a helper with it. A helper from before that can't talk to the store version.

For the Chrome Web Store, also copy the item's public key (Developer Dashboard →
the item → *Package* → *View public key*) into `key` in `wxt.config.ts`. Unpacked
and Nix builds then get the same id as the store version, and `ids.json` needs only
that id (keep the old one for a while for existing unpacked installs).

## Stores

`pnpm zip` (also done by the Release workflow) makes `.output/wordfinch-<version>-firefox.zip`,
`-chrome.zip` (without the `key`, as the Chrome Web Store wants) and `-sources.zip`.

- **Firefox Add-ons (AMO)**: free. Submit `wordfinch-<version>-firefox.zip` as a
  listed add-on; because the code is bundled and minified, also upload
  `wordfinch-<version>-sources.zip` and give these build steps: Node 22 and pnpm,
  `pnpm install --frozen-lockfile && pnpm build`, output in `.output/firefox-mv3`.
  Privacy policy: paste `docs/PRIVACY.md` (or link it). Notes for reviewers:
  - native messaging is only for the optional Anki helper; `<all_urls>` is needed to
    read any page;
  - data collection is "none" by default; `websiteContent` and `authenticationInfo`
    are optional and asked for when AI explanations are turned on (page text →
    the AI provider the user chose: Anthropic, an OpenAI-compatible service, or a
    model on their own computer) or when logging in to AnkiWeb through the helper;
  - the three `innerHTML` warnings from `web-ext lint` are Svelte's runtime inserting
    its compiled, fixed templates; Wordfinch's own code never sets `innerHTML`.
  Check before submitting: `pnpm build && web-ext lint -s .output/firefox-mv3`
  (0 errors expected; 4 warnings: Svelte's three `innerHTML`, and Firefox for
  Android's minimum version, which doesn't matter while Wordfinch isn't offered
  for Android). Android: leave it unticked (no native messaging there, and
  Wordfinch isn't tested on Android). The manifest has no `gecko_android` on
  purpose: with it, AMO marks the add-on as Android-compatible and locks the box.
- **Chrome Web Store**: a one-time US$5 developer registration (not a signing
  fee). Submit `wordfinch-<version>-chrome.zip`. Permission justifications:
  `nativeMessaging` (optional Anki helper), `offscreen` (in-browser translation
  runs in an offscreen document), host access (reading pages and video subtitles),
  `unlimitedStorage` (downloaded dictionaries).
- **Microsoft Edge Add-ons**: free; the same Chrome zip.

## Signing

The helper is not code-signed (that needs paid certificates from Apple and for
Windows). Windows SmartScreen and macOS Gatekeeper therefore warn on first open;
the settings page and the README say how to get past that. PyInstaller's macOS
builds are ad-hoc signed, which Apple Silicon needs to run them at all.
