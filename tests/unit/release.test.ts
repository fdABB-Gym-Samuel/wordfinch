import { expect, test } from "vitest";
import { downloadedCommand, helperDownload, installCommand } from "../../src/core/release";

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

test("Linux and macOS: one command that downloads the helper and sets it up", () => {
  const linux = installCommand("linux", "x86-64")!;
  expect(linux).toBe(`mkdir -p ~/.local/bin && curl -fL -o ~/.local/bin/wordfinch-helper ${BASE}wordfinch-helper-linux-x64`
    + " && chmod +x ~/.local/bin/wordfinch-helper && ~/.local/bin/wordfinch-helper install");
  // macOS: it sets itself up in ~/Library/Application Support, so the download is a temporary file
  expect(installCommand("mac", "arm64")).toBe(`f="${"${TMPDIR:-/tmp}"}/wordfinch-helper" && curl -fL -o "$f" ${BASE}wordfinch-helper-macos-arm64`
    + ' && chmod +x "$f" && "$f" install; rm -f "$f"');   // the program itself, not the zip
  expect(installCommand("mac", "x86-64")).toContain("wordfinch-helper-macos-x64 ");
  expect(installCommand("win", "x86-64")).toBeNull();   // Windows has its setup program
  expect(installCommand("linux", "arm")).toBeNull();
});

test("a downloaded Linux helper set up from the downloads folder, wherever that is", () => {
  expect(downloadedCommand("wordfinch-helper-linux-x64")).toBe(
    'cd "$(xdg-user-dir DOWNLOAD 2>/dev/null || echo ~/Downloads)" && chmod +x wordfinch-helper-linux-x64 && ./wordfinch-helper-linux-x64 install');
});
