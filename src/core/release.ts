// Where Wordfinch's releases are, and which wordfinch-helper download fits this computer.

export const REPOSITORY = "https://github.com/fdABB-Gym-Samuel/wordfinch";
const LATEST = `${REPOSITORY}/releases/latest/download/`;

export interface HelperDownload { os: "windows" | "macos" | "linux"; url: string; file: string }

/** The helper for runtime.getPlatformInfo()'s os and arch, or null where there's none. */
export function helperDownload(os: string, arch: string): HelperDownload | null {
  const arm = arch === "arm64" || arch === "aarch64";
  let file: string | null = null;
  let name: HelperDownload["os"] | null = null;
  if (os === "win") { name = "windows"; file = "wordfinch-helper-windows-x64.exe"; }   // Windows on ARM runs x64 programs
  else if (os === "mac") { name = "macos"; file = `wordfinch-helper-macos-${arm ? "arm64" : "x64"}.zip`; }
  else if (os === "linux" && (arm || arch === "x86-64")) { name = "linux"; file = `wordfinch-helper-linux-${arm ? "arm64" : "x64"}`; }
  return name && file ? { os: name, url: LATEST + file, file } : null;
}

/** Linux and macOS: one command that downloads the helper program and sets it up. No download folder to find,
 *  nothing left behind, and on macOS a file curl downloads isn't marked as from the internet, so Gatekeeper
 *  doesn't stop the unsigned program. Linux: straight into ~/.local/bin, where it sets itself up anyway; macOS:
 *  a temporary file (it copies itself to ~/Library/Application Support/wordfinch). Null elsewhere. */
export function installCommand(os: string, arch: string): string | null {
  const dl = helperDownload(os, arch);
  if (!dl || dl.os === "windows") return null;
  if (dl.os === "macos") {
    const file = dl.file.replace(/\.zip$/, "");   // the program itself (released next to the zip)
    return `f="${"${TMPDIR:-/tmp}"}/wordfinch-helper" && curl -fL -o "$f" ${LATEST}${file} && chmod +x "$f" && "$f" install; rm -f "$f"`;
  }
  const bin = "~/.local/bin/wordfinch-helper";
  return `mkdir -p ~/.local/bin && curl -fL -o ${bin} ${dl.url} && chmod +x ${bin} && ${bin} install`;
}

/** A Linux helper downloaded with the browser: set up from the downloads folder (XDG's, wherever it was moved). */
export function downloadedCommand(file: string): string {
  return `cd "$(xdg-user-dir DOWNLOAD 2>/dev/null || echo ~/Downloads)" && chmod +x ${file} && ./${file} install`;
}
