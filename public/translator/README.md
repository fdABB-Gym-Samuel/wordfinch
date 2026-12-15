# Translation engine

`bergamot-translator.js` is the JavaScript that drives Mozilla's Bergamot translation engine (the one in
Firefox), copied unchanged from Firefox's source:
toolkit/components/translations/bergamot-translator/bergamot-translator.js (MPL-2.0, see its header).
It matches bergamot-translator wasm 3.0, which wordfinch downloads from Mozilla at first use, with the models.
