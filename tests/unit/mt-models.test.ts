import { expect, test } from "vitest";
import { mozillaLang, pickFiles, pickWasm } from "../../src/mt/models";
import models from "../fixtures/mt/models-records.json";
import wasm from "../fixtures/mt/wasm-records.json";

test("YouTube's language codes map to Mozilla's", () => {
  expect(mozillaLang("zh-Hans")).toBe("zh-Hans");
  expect(mozillaLang("zh-CN")).toBe("zh-Hans");
  expect(mozillaLang("zh")).toBe("zh-Hans");
  expect(mozillaLang("zh-TW")).toBe("zh-Hant");
  expect(mozillaLang("zh-HK")).toBe("zh-Hant");
  expect(mozillaLang("de-DE")).toBe("de");
  expect(mozillaLang("en")).toBe("en");
});

test("the desktop model files for a pair, newest release version", () => {
  const files = pickFiles(models.data, "zh-Hans", "en")!;
  expect(Object.keys(files).sort()).toEqual(["lex", "model", "vocab"]);
  expect(files.model.version).toBe("2.0");                       // 2.1 is Android-only; 2.0a* are pre-releases
  expect(files.model.attachment.hash).toBe("3535442962ec8f4a553cc19b206befcac689ee9cddaea44fa91e21527fc30ac2");
  expect(files.lex.version).toBe("2.0");
});

test("no model for a pair: null", () => {
  expect(pickFiles(models.data, "xx", "en")).toBeNull();
});

test("the engine: newest bergamot-translator", () => {
  expect(pickWasm(wasm.data)!.version).toBe("3.0");
});
