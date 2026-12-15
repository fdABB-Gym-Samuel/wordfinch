import { mount, type Component } from "svelte";
import { loadSettings } from "../core/settings";
import { themeCss } from "./theme";
import "./page.css";

/** Mount one of wordfinch's own pages with the theme applied (and kept up to date). */
export async function mountPage(component: Component): Promise<void> {
  const style = document.createElement("style");
  document.head.append(style);
  const apply = async () => { style.textContent = themeCss(await loadSettings()); };
  await apply();
  browser.storage.onChanged.addListener((changes) => { if ("settings" in changes) apply(); });
  mount(component, { target: document.getElementById("app")! });
}
