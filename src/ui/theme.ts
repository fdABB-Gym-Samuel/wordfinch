import type { Settings } from "../core/settings";
import { STATUSES } from "../core/types";

const safe = (v: string) => v.replace(/[;{}<>\n\r\\]/g, "");

/** CSS custom properties for wordfinch's UI, from the settings. */
export function themeCss(settings: Settings): string {
  const vars: string[] = [];
  for (const [k, v] of Object.entries(settings.theme.colors)) vars.push(`--wordfinch-${k}: ${safe(v)}`);
  vars.push(`--wordfinch-font: ${safe(settings.theme.font)}`);
  for (const s of STATUSES) vars.push(`--wordfinch-status-${s}: ${safe(settings.statusColors[s] ?? settings.theme.colors.subtext0)}`);
  settings.readings.classColors.forEach((c, i) => vars.push(`--wordfinch-class-${i + 1}: ${safe(c)}`));
  return `:host, :root { ${vars.join("; ")}; }`;
}
