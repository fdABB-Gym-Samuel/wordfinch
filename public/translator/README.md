# Translation engine

Mozilla's Bergamot translation engine (the one in Firefox), unchanged, under the MPL-2.0:

- `bergamot-translator.js`: the JavaScript that drives the engine, copied from Firefox's source,
  toolkit/components/translations/bergamot-translator/bergamot-translator.js (see its header;
  BERGAMOT_VERSION_FULL v0.6.0+eea6e5a8).
- `bergamot-translator.wasm`: the engine, bergamot-translator 3.0 as Firefox downloads it from
  Mozilla's Remote Settings (collection `translations-wasm`, record
  4fd32605-9889-4dd9-9fc7-577ad1136746):
  https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-wasm/05082c31-aee8-4249-9e01-c1865afd7520.wasm
  sha256 a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc (a test checks the built add-on's copy).

It ships inside Wordfinch because add-ons may not run downloaded code. The translation models
(data) are downloaded from Mozilla per language pair at first use.
