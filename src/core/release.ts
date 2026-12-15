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
