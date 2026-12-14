/** Split one CSV/TSV line into fields (handles "quoted, fields"). */
function fields(line: string): string[] {
  if (line.includes("\t")) return line.split("\t");
  if (!line.includes(",")) return [line];
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Words from a pasted list or file: one per line, or one column of CSV/TSV. */
export function parseWordList(text: string, column = 0): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const f = fields(line);
    if (column >= f.length) continue;
    const w = f[column].replace(/<[^>]*>/g, "").trim().replace(/^"(.*)"$/, "$1").trim();
    if (w && !seen.has(w)) { seen.add(w); out.push(w); }
  }
  return out;
}
