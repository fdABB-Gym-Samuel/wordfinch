import { mount, type Component } from "svelte";
import { loadSettings } from "../core/settings";
import { fontFaces, themeCss, userCss } from "./theme";
import "./page.css";

/** Mount one of wordfinch's own pages with the theme applied (and kept up to date). */
export async function mountPage(component: Component): Promise<void> {
  const style = document.createElement("style");
  const fonts = document.createElement("style");
  fonts.textContent = fontFaces((p) => browser.runtime.getURL(p as "/"));
  // the person's own CSS last, after the pages' own styles (Svelte's are in <head> by now or come before it)
  const own = document.createElement("style");
  own.dataset.wordfinchUserCss = "";
  document.head.append(fonts, style);
  const apply = async () => {
    const s = await loadSettings();
    style.textContent = themeCss(s);
    own.textContent = userCss(s);
    document.documentElement.dataset.wordfinchTheme = s.theme.preset;
    document.head.append(own);
  };
  await apply();
  browser.storage.onChanged.addListener((changes) => { if ("settings" in changes) apply(); });
  mount(component, { target: document.getElementById("app")! });
}
