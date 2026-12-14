import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-svelte"],
  manifest: ({ browser }) => ({
    name: "glean",
    description: "Learn languages from the web you read",
    permissions: ["storage", "unlimitedStorage"],
    host_permissions: ["<all_urls>"],
    storage: browser === "firefox" ? undefined : { managed_schema: "managed-schema.json" },
    browser_specific_settings: browser === "firefox"
      ? { gecko: { id: "glean@fdabb-gym-samuel", strict_min_version: "140.0", data_collection_permissions: { required: ["none"] } } }
      : undefined,
  }),
});
