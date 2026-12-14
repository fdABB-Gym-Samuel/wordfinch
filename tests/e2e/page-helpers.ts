import { PNG } from "pngjs";
import type { Page } from "puppeteer-core";

/** Texts of all ranges in a named CSS highlight. */
export function rangesIn(page: Page, name: string): Promise<string[]> {
  return page.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? Array.from(h as Iterable<AbstractRange>, (r) => (r as Range).toString()) : [];
  }, name);
}

/** Whether any range of a highlight lies inside the element matching selector. */
export function highlightInside(page: Page, name: string, selector: string): Promise<boolean> {
  return page.evaluate((n, sel) => {
    const el = document.querySelector(sel)!;
    const h = CSS.highlights.get(n);
    return !!h && Array.from(h as Iterable<AbstractRange>).some((r) => el.contains(r.startContainer));
  }, name, selector);
}

/** Client rect of the first occurrence of `word` in the element matching selector. */
export function wordRect(page: Page, selector: string, word: string): Promise<{ x: number; y: number; width: number; height: number }> {
  return page.evaluate((sel, w) => {
    const el = document.querySelector(sel)!;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n as Text).data.indexOf(w);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + w.length);
      const b = r.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    }
    throw new Error(`"${w}" not found in ${sel}`);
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
    const el = document.querySelector("glean-ui")?.shadowRoot?.querySelector<HTMLElement>("[data-popup]");
    return el && el.getClientRects().length > 0 ? el.innerText : null;
  });
}

/** Computed style property of an element inside the popup. */
export function popupStyle(page: Page, selector: string, prop: string): Promise<string | null> {
  return page.evaluate((sel, p) => {
    const el = document.querySelector("glean-ui")?.shadowRoot?.querySelector(sel);
    return el ? getComputedStyle(el).getPropertyValue(p) : null;
  }, selector, prop);
}

/** Centre of a word on screen. */
export async function wordCenter(page: Page, selector: string, word: string): Promise<{ x: number; y: number }> {
  const r = await wordRect(page, selector, word);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}
