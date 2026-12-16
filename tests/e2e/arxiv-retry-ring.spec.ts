import { expect, test, type Page } from "@playwright/test";

/* Issue #198: when arXiv Search's "Try it live" panel never reports ready, a keyboard user reaches "Try again" and
   activates it. The panel swaps back to its opaque loading cover, which removes the button that had focus. Keyboard focus
   must stay inside the panel, and a focus indicator must actually be painted over the loading cover. The painted
   indicator is measured from screenshot pixels (focused vs. blurred), not from computed CSS. */

const arxivWin = '.os-win[data-app="arxiv"]';
const start = new Date("2026-12-16T12:00:00Z");
const localHosts = ["127.0.0.1", "localhost"];

/* The live site is answered locally and never posts "arxiv-search:ready"; every other third-party request is refused. */
const neverReadySite = `<!doctype html><html><head><title>arXiv Search</title></head><body><h1>Mock arXiv Search</h1></body></html>`;

async function stubNetwork(page: Page) {
  const requests: string[] = [];
  await page.context().route((url) => !localHosts.includes(url.hostname), async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "arxiv.agarwal-labs.com") {
      requests.push(route.request().url());
      await route.fulfill({ contentType: "text/html", body: neverReadySite });
      return;
    }
    await route.abort();
  });
  return requests;
}

type Rect = { x: number; y: number; width: number; height: number };

/* Where keyboard focus is, and whether it is somewhere a person can see it. */
function focusState(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const panel = document.querySelector(".ax-panel--live");
    const box = active ? active.getBoundingClientRect() : null;
    const style = active ? getComputedStyle(active) : null;
    return {
      inPanel: Boolean(active && panel && panel.contains(active)),
      isFrame: active?.tagName === "IFRAME",
      hiddenSubtree: Boolean(active?.closest("[hidden], [aria-hidden='true']")),
      visible: Boolean(box && box.width >= 8 && box.height >= 8 && style && style.visibility === "visible" && style.display !== "none"),
      described: active ? `${active.tagName.toLowerCase()}.${active.className}` : "none"
    };
  });
}

/* Painted evidence of a focus indicator. Screenshots the page focused, blurs, screenshots again, decodes both PNGs in the
   browser, and walks the focused element's border box. A perimeter point counts as ringed when a pixel within 8px of it
   differs between the two screenshots by at least 3:1 contrast (WCAG 1.4.11), i.e. the indicator is visible against what
   it was painted over. Hover, layout and the loading cover itself are identical in both shots. */
async function paintedFocusRing(page: Page, rect: Rect) {
  const shot = async () => (await page.screenshot({ animations: "disabled", caret: "hide", scale: "css" })).toString("base64");
  const focused = await shot();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const plain = await shot();

  return page.evaluate(async ({ focused, plain, rect }) => {
    const load = async (base64: string) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    };
    const [a, b] = [await load(focused), await load(plain)];
    const linear = (value: number) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (data: Uint8ClampedArray, index: number) => 0.2126 * linear(data[index]) + 0.7152 * linear(data[index + 1]) + 0.0722 * linear(data[index + 2]);
    const contrasting = (x: number, y: number) => {
      const index = (y * a.width + x) * 4;
      const first = luminance(a.data, index);
      const second = luminance(b.data, index);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05) >= 3;
    };
    const reach = 8;
    const near = (px: number, py: number) => {
      for (let y = py - reach; y <= py + reach; y += 1) {
        for (let x = px - reach; x <= px + reach; x += 1) {
          if (x >= 0 && y >= 0 && x < a.width && y < a.height && contrasting(x, y)) return true;
        }
      }
      return false;
    };
    const left = Math.round(rect.x);
    const top = Math.round(rect.y);
    const right = Math.round(rect.x + rect.width);
    const bottom = Math.round(rect.y + rect.height);
    const side = (points: [number, number][]) => {
      const inside = points.filter(([x, y]) => x >= 0 && y >= 0 && x < a.width && y < a.height);
      return { total: inside.length, covered: inside.filter(([x, y]) => near(x, y)).length };
    };
    const span = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, offset) => from + offset);
    const sides = {
      top: side(span(left, right).map((x) => [x, top])),
      bottom: side(span(left, right).map((x) => [x, bottom])),
      left: side(span(top, bottom).map((y) => [left, y])),
      right: side(span(top, bottom).map((y) => [right, y]))
    };
    const ratio = (part: { total: number; covered: number }) => (part.total ? part.covered / part.total : null);
    const all = Object.values(sides);
    const total = all.reduce((sum, part) => sum + part.total, 0);
    const covered = all.reduce((sum, part) => sum + part.covered, 0);
    return {
      top: ratio(sides.top), right: ratio(sides.right), bottom: ratio(sides.bottom), left: ratio(sides.left),
      overall: total ? covered / total : 0,
      imageWidth: a.width, imageHeight: a.height
    };
  }, { focused, plain, rect });
}

for (const key of ["Enter", " "]) {
  test(`activating Try again with ${key === " " ? "Space" : key} keeps focus in the panel with a painted focus ring over the loading cover`, async ({ page }) => {
    const requests = await stubNetwork(page);
    await page.clock.install({ time: start });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("./?view=os&style=modern");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    await page.locator(".os-icons").getByRole("button", { name: "arXiv Search", exact: true }).click();
    const win = page.locator(arxivWin);
    await expect(win).toHaveClass(/is-active/);

    await win.getByRole("button", { name: "Try it here" }).click();
    const live = win.locator(".ax-live");
    await expect(live).toHaveAttribute("data-phase", "loading");
    await expect(win.getByRole("tab", { name: "Try it live" })).toBeFocused();

    /* The fake clock gives the site its six seconds without waiting; keep nudging until the effect's timer has fired. */
    const fallback = win.locator(".ax-fallback");
    await expect(async () => {
      await page.clock.fastForward(1_000);
      await expect(fallback).toBeVisible({ timeout: 250 });
    }).toPass({ timeout: 15_000 });
    await expect(live).toHaveAttribute("data-phase", "blocked");
    /* Hold time still from here so the next loading attempt cannot time out into the fallback while it is measured. */
    await page.clock.pauseAt(new Date(start.getTime() + 10 * 60_000));

    /* Reach Try again with the keyboard only. */
    const onTryAgain = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim() === "Try again");
    for (let presses = 0; presses < 12 && !(await onTryAgain()); presses += 1) await page.keyboard.press("Tab");
    expect(await onTryAgain(), "Try again is reachable by pressing Tab from the Try it live tab").toBe(true);
    await expect(fallback.getByRole("button", { name: "Try again" })).toBeFocused();

    const before = requests.length;
    await page.keyboard.press(key);
    await expect(live).toHaveAttribute("data-phase", "loading");
    await expect.poll(() => requests.length, { message: "Try again reloads the live site" }).toBeGreaterThan(before);

    const cover = win.locator(".ax-live__cover");
    await expect(cover, "the loading cover is shown").toBeVisible();
    const coverPaint = await cover.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(coverPaint, "the loading cover is opaque").toMatch(/^rgb\(/);

    /* 1. Focus did not fall to the page or into the hidden frame. */
    await expect.poll(() => focusState(page), { message: "keyboard focus stays on a visible control inside the Try it live panel" })
      .toMatchObject({ inPanel: true, isFrame: false, hiddenSubtree: false, visible: true });

    /* 2. Something is actually painted around the focused control. */
    const rect = await page.evaluate((): Rect => {
      const box = (document.activeElement as HTMLElement).getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
    expect(rect.width, "the focused control has a size").toBeGreaterThan(0);
    const ring = await paintedFocusRing(page, rect);
    expect(ring.imageWidth, "screenshot is in CSS pixels").toBe(1440);
    const measured = [ring.top, ring.right, ring.bottom, ring.left].filter((value): value is number => value !== null);
    expect(measured.length, `the focused control's edges are on screen: ${JSON.stringify(ring)}`).toBeGreaterThanOrEqual(3);
    expect(ring.overall, `a contrasting indicator is painted around the focused control: ${JSON.stringify(ring)}`).toBeGreaterThanOrEqual(0.9);
    expect(Math.min(...measured), `the indicator reaches every side, not just one edge: ${JSON.stringify(ring)}`).toBeGreaterThanOrEqual(0.75);
  });
}
