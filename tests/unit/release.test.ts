import { expect, test } from "vitest";
import { helperDownload } from "../../src/core/release";

const BASE = "https://github.com/fdABB-Gym-Samuel/wordfinch/releases/latest/download/";

test("the download for each system", () => {
  expect(helperDownload("win", "x86-64")).toEqual({ os: "windows", url: BASE + "wordfinch-helper-windows-x64.exe", file: "wordfinch-helper-windows-x64.exe" });
  expect(helperDownload("win", "arm64")?.file).toBe("wordfinch-helper-windows-x64.exe");   // runs under emulation
  expect(helperDownload("mac", "arm64")?.file).toBe("wordfinch-helper-macos-arm64.zip");
  expect(helperDownload("mac", "aarch64")?.file).toBe("wordfinch-helper-macos-arm64.zip");   // Firefox's name
  expect(helperDownload("mac", "x86-64")?.file).toBe("wordfinch-helper-macos-x64.zip");
  expect(helperDownload("linux", "x86-64")).toMatchObject({ os: "linux", file: "wordfinch-helper-linux-x64" });
  expect(helperDownload("linux", "aarch64")?.file).toBe("wordfinch-helper-linux-arm64");
  expect(helperDownload("linux", "arm")).toBeNull();
  expect(helperDownload("cros", "x86-64")).toBeNull();
  expect(helperDownload("android", "arm64")).toBeNull();
});
