import { PNG } from "pngjs";
import type { Page } from "puppeteer-core";

/** Words shown with a status ("wordfinch-unknown" → unknown), as their text (pinyin left out). */
export function rangesIn(page: Page, name: string): Promise<string[]> {
  return page.evaluate((status) => {
    const text = (el: Element) => {
      let out = "";
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest("rt")) out += (n as Text).data;
      return out;
    };
    return Array.from(document.querySelectorAll(`wordfinch-word[data-wordfinch-status="${status}"]`), text);
  }, name.replace(/^wordfinch-/, ""));
}

/** Whether any wordfinch word element is inside the element matching selector. */
export function highlightInside(page: Page, _name: string, selector: string): Promise<boolean> {
  return page.evaluate((sel) => !!document.querySelector(sel)?.querySelector("wordfinch-word"), selector);
}

/** Client rect of the first occurrence of `text` in the element matching selector (may span word elements; pinyin ignored). */
export function wordRect(page: Page, selector: string, word: string): Promise<{ x: number; y: number; width: number; height: number }> {
  return page.evaluate((sel, w) => {
    const el = document.querySelector(sel)!;
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest("rt")) nodes.push(n as Text);
    const all = nodes.map((n) => n.data).join("");
    const i = all.indexOf(w);
    if (i < 0) throw new Error(`"${w}" not found in ${sel}`);
    const at = (pos: number, end: boolean): [Text, number] => {
      let acc = 0;
      for (const n of nodes) {
        if (pos < acc + n.data.length || (end && pos === acc + n.data.length)) return [n, pos - acc];
        acc += n.data.length;
      }
      const last = nodes[nodes.length - 1];
      return [last, last.data.length];
    };
    const r = document.createRange();
    r.setStart(...at(i, false));
    r.setEnd(...at(i + w.length, true));
    const b = r.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }, selector, word);
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** Whether a pixel close to `color` (#rrggbb) appears in the band just below `word`. */
export async function colorBelow(page: Page, selector: string, word: string, color: string): Promise<boolean> {
  const r = await wordRect(page, selector, word);
  const png = PNG.sync.read(Buffer.from(await page.screenshot({
    clip: { x: Math.floor(r.x) + 2, y: Math.floor(r.y + r.height) - 6, width: Math.max(4, Math.floor(r.width) - 4), height: 14 },
    type: "png",
  })));
  return hasColor(png, color);
}

/** Whether a pixel close to `color` appears inside the word's own box. */
export async function colorIn(page: Page, selector: string, word: string, color: string): Promise<boolean> {
  const r = await wordRect(page, selector, word);
  const png = PNG.sync.read(Buffer.from(await page.screenshot({
    clip: { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }, type: "png",
  })));
  return hasColor(png, color);
}

function hasColor(png: PNG, color: string): boolean {
  const [R, G, B] = hex(color);
  for (let i = 0; i < png.data.length; i += 4) {
    const d = Math.abs(png.data[i] - R) + Math.abs(png.data[i + 1] - G) + Math.abs(png.data[i + 2] - B);
    if (d < 40) return true;
  }
  return false;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll fn until it returns true (or throw after timeout). */
export async function eventually(fn: () => Promise<boolean>, timeout = 5000, what = "condition"): Promise<void> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The word popup's text, or null when it isn't shown. */
export function popupText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.querySelector("wordfinch-ui")?.shadowRoot?.querySelector<HTMLElement>("[data-popup]");
    return el && el.getClientRects().length > 0 ? el.innerText : null;
  });
}

/** Computed style property of an element inside the popup. */
export function popupStyle(page: Page, selector: string, prop: string): Promise<string | null> {
  return page.evaluate((sel, p) => {
    const el = document.querySelector("wordfinch-ui")?.shadowRoot?.querySelector(sel);
    return el ? getComputedStyle(el).getPropertyValue(p) : null;
  }, selector, prop);
}

/** Centre of a word on screen. */
export async function wordCenter(page: Page, selector: string, word: string): Promise<{ x: number; y: number }> {
  const r = await wordRect(page, selector, word);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Text of wordfinch's subtitle line / translation line (pinyin left out). */
export const subs = (p: Page) => p.evaluate(() => {
  const text = (el: Element | null) => {
    if (!el) return null;
    let out = "";
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest("rt")) out += (n as Text).data;
    return out;
  };
  const box = document.querySelector("[data-wordfinch-subs]");
  return box ? { line: text(box.querySelector("[data-wordfinch-line]")), translation: text(box.querySelector("[data-wordfinch-translation]")),
    visible: (box as HTMLElement).checkVisibility() } : null;
});

export async function seek(p: Page, t: number, play = false) {
  await p.evaluate(async (t, play) => {
    const v = document.querySelector("video")!;
    v.muted = true;   // headless Firefox's audio clock can stall after another tab played sound
    v.currentTime = t;
    if (play) await v.play(); else v.pause();
  }, t, play);
}
