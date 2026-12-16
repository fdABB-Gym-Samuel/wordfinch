import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-svelte"],
  manifest: ({ browser }) => ({
    name: "Wordfinch",
    description: "Learn languages from the web you read",
    // the toolbar button; 16 px is the plain finch (the letters behind it turn to noise that small)
    action: { default_icon: Object.fromEntries([16, 32, 48, 96, 128].map((s) => [s, `icon/${s}.png`])) },
    permissions: browser === "firefox"
      ? ["storage", "unlimitedStorage", "nativeMessaging", "alarms"]
      : ["storage", "unlimitedStorage", "nativeMessaging", "alarms", "offscreen"],
    // the translation engine is WebAssembly
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    // Fixes the Chromium extension id (aajfjahoceomhabkoicfdbecgfeclnmo): the native host allows it by id,
    // and statuses stay with the extension wherever it's loaded from.
    // A fixed id for unpacked and Nix builds (the helper only answers known ids). Store zips leave it out
    // (WORDFINCH_STORE=1): the Chrome Web Store assigns the id; see docs/RELEASING.md.
    key: browser === "firefox" || process.env.WORDFINCH_STORE ? undefined : "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA215Ya7TEACKfy5cnCWlApAaDWVmCjVsZEqg+Rh5dr/Lf2wCFaDpMBgO3L8Gz7lthAoUdCFNPUqAUL3zdNdX21VVlJImFQ7WQUKGRIk3uMa6ezIgncRdyO2+zLOStg5KYquDGR+eeVgvYikX2i4vlFOK9cZh4TDLTHWKnIHsCoPq2TSiVMnLMT+aczXI8YREOjOcf0R/MALXybCXWEQXbXYOcUQG3mY5cypeIr+4NXescOuR7Tkmyn6E+DDhbxkSn9NZ3/JEzR6HCRvKfg1XY7Ewaqy6dSUW3cOtNARw3hCOYQ2okeNkf47C/dJj6ml3e2KpHJ1Z+O7ditvWNZ7UVVQIDAQAB",
    host_permissions: ["<all_urls>"],
    // the theme's font (Recursive), for the popup and subtitles on pages. Chromium: only under a per-session
    // id, so a site can't tell Wordfinch is installed by asking for the file.
    web_accessible_resources: [{ resources: ["fonts/*.woff2"], matches: ["<all_urls>"],
      ...(browser === "firefox" ? {} : { use_dynamic_url: true }) }],
    storage: browser === "firefox" ? undefined : { managed_schema: "managed-schema.json" },
    browser_specific_settings: browser === "firefox"
      // No gecko_android: that would mark Wordfinch as made for Firefox for Android on AMO, where it
      // isn't tested (and the Anki helper can't run). web-ext lint then warns about Android's minimum version.
      ? { gecko: { id: "wordfinch@fdabb-gym-samuel", strict_min_version: "140.0", data_collection_permissions: {
        required: ["none"],
        // asked for when turned on: AI explanations (page text → Anthropic), the helper's AnkiWeb login and sync
        optional: ["websiteContent", "authenticationInfo"],
      } } }
      : undefined,
  }),
});
