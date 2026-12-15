# Helper for everyone, and AnkiConnect — Plan

**Goal:** Store users can connect Anki without Python or Nix: a self-installing
`wordfinch-helper` binary per platform built by GitHub Actions, or AnkiConnect
with desktop Anki and no helper at all.

## Decisions (from the conversation)
- No code signing (no paid certificates). Document the Windows SmartScreen and
  macOS "Open Anyway" steps instead.
- AnkiConnect is a second way to connect, chosen in the settings / setup guide.
- Never push; the user pushes and tags releases.

## Tasks
1. **Helper portability:** per-OS data dir (Windows `%APPDATA%`, macOS
   `~/Library/Application Support`, else XDG); binary stdio on Windows;
   `version` command `{version, protocol}`; `wordfinch-helper install|uninstall`
   (copies itself to a stable place, writes manifests for Firefox and the
   Chromium family; Windows registry under HKCU); started without arguments
   (double-click) it installs; started by a browser it serves. Extension ids in
   one module, `ids.py`. pytest for each.
2. **Packaging:** `helper/pyproject.toml` (anki pinned to nixpkgs' version),
   PyInstaller spec, `helper/scripts/smoke.py` (talks native messaging to a
   built binary, installs into a temp home). Workflows: `ci.yml` (unit, types,
   helper tests) and `release.yml` (on `v*` tags: helper for linux x64/arm64,
   macOS arm64/x64, windows x64, plus the extension zips, attached to the
   GitHub release under fixed names so `releases/latest/download/<name>` works).
3. **Extension, helper version and download:** state `oldHelper` when the helper
   is missing `version` or reports an older protocol; a download panel (platform
   from `runtime.getPlatformInfo`) in settings and the setup guide, with the
   unsigned-binary steps and "Check again".
4. **AnkiConnect:** `anki.via: "helper" | "ankiconnect"`, `anki.ankiConnectUrl`.
   `src/core/anki-connect.ts` answers the helper's commands through AnkiConnect
   (requestPermission, findCards/cardsInfo for statuses, createModel/createDeck/
   storeMediaFile/addNote for cards; manual statuses stay in the browser).
   "Anki isn't open" → state `offline`, cards wait. Unit tests with a fake
   AnkiConnect; one e2e against a fake on the fixture server.
5. **Language-neutral note types:** a guessed field (`Word`, …) or a mapping
   without a language no longer means Chinese: its words go to each installed
   language whose dictionary has them.
6. **Docs, flake, review, merge:** README Anki section, `docs/RELEASING.md`
   (tags, Chrome Web Store key → fixed id, AMO), flake manifests from `ids`.
