import { expect, test, type Locator, type Page } from "@playwright/test";

/* Issue #194, first phone visit (390x844, touch): the arXiv Search app's Overview hero must visibly show the existing first
   authored sentence of the arXiv Search entry in selectedProjects (no new claims), and every piece of rendered text in the
   hero, labels and nested descendants included, must reach WCAG 4.5:1 against what is actually behind it. Checked in Modern
   light, Modern dark and Retro dark. Contrast is resolved from rendered colors (alpha, opacity, stacked ancestor
   backgrounds, gradient stops), not from theme attributes or class names. */

const arxivWin = '.os-win[data-app="arxiv"]';
const sentence = "Built and deployed an AI research assistant for 23,304 arXiv papers, with cited summaries and paper-specific chat.";
const minimumContrast = 4.5;
const labels = ["Open live site", "Try it here", "Code on GitHub"];

const variants = [
  { name: "Modern light", os: "modern", theme: "light", saved: {} },
  { name: "Modern dark", os: "modern", theme: "dark", saved: { "lab-os-settings-v1": JSON.stringify({ appearance: "dark" }) } },
  { name: "Retro dark", os: "retro", theme: "dark", saved: { "lab-os-style-v1": "retro", "lab-os-settings-v1": JSON.stringify({ appearance: "dark" }) } }
];

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/* Every third-party request is refused; nothing here needs the network. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
}

async function settled(locator: Locator) {
  let last = "";
  await expect.poll(async () => {
    const box = JSON.stringify(await locator.boundingBox());
    const same = box === last;
    last = box;
    return same;
  }, { message: "the arXiv window stopped moving" }).toBe(true);
}

/* A first visit from `/`, with only the appearance a variant needs saved: scroll the arXiv Search icon into view and tap it. */
async function openArxivOnPhone(page: Page, variant: (typeof variants)[number]) {
  await stubOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  }, variant.saved);
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", variant.theme);
  await expect(page.locator(`.os.os--${variant.os}`)).toBeVisible();
  const icon = home.locator(".os-home__grid").getByRole("button", { name: "arXiv Search", exact: true });
  await icon.scrollIntoViewIfNeeded();
  await icon.tap();
  const win = page.locator(arxivWin);
  await expect(win).toHaveClass(/is-active/);
  await expect(win.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  const hero = win.locator(".ax-hero");
  await expect(hero).toBeVisible();
  await settled(win);
  return hero;
}

/* Reads what the hero really renders: where the sentence is drawn, and the contrast of each rendered text node. */
function measureHero(hero: Locator, sentence: string) {
  return hero.evaluate((root, wanted) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const parse = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (front: number[], back: number[]) => {
      const alpha = front[3] + back[3] * (1 - front[3]);
      return [0, 1, 2].map((i) => (front[i] * front[3] + back[i] * back[3] * (1 - front[3])) / (alpha || 1)).concat(alpha);
    };
    const linear = (value: number) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (c: number[]) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
    const ratio = (x: number[], y: number[]) => {
      const a = luminance(x);
      const b = luminance(y);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };

    /* Text nodes that are really drawn: not display:none, not hidden, not a 1px screen-reader-only clip. */
    const pieces: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      const text = next as Text;
      const element = text.parentElement;
      if (!element || !text.data.trim()) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility !== "visible") continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      if (!Array.from(range.getClientRects()).some((rect) => rect.width >= 2 && rect.height >= 2)) continue;
      pieces.push(text);
    }

    /* The sentence, found in the drawn text with whitespace collapsed. */
    let flat = "";
    const map: { node: Text; offset: number }[] = [];
    for (const node of pieces) {
      for (let index = 0; index < node.data.length; index += 1) {
        if (/\s/.test(node.data[index])) {
          if (flat && !flat.endsWith(" ")) {
            flat += " ";
            map.push({ node, offset: index });
          }
        } else {
          flat += node.data[index];
          map.push({ node, offset: index });
        }
      }
    }
    const at = flat.indexOf(wanted);
    let located: null | {
      top: number; bottom: number; left: number; right: number; fontSize: number; opacity: number; clipped: boolean; covered: boolean;
    } = null;
    if (at >= 0) {
      const start = map[at];
      const end = map[at + wanted.length - 1];
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset + 1);
      const rects = Array.from(range.getClientRects()).filter((rect) => rect.width >= 1 && rect.height >= 1);
      if (rects.length) {
        const top = Math.min(...rects.map((rect) => rect.top));
        const bottom = Math.max(...rects.map((rect) => rect.bottom));
        const left = Math.min(...rects.map((rect) => rect.left));
        const right = Math.max(...rects.map((rect) => rect.right));
        const first = start.node.parentElement!;
        let opacity = 1;
        let clipped = false;
        for (let element: Element | null = first; element; element = element.parentElement) {
          const style = getComputedStyle(element);
          opacity *= Number(style.opacity);
          if (element !== document.documentElement && element !== document.body && (style.overflowX !== "visible" || style.overflowY !== "visible")) {
            const box = element.getBoundingClientRect();
            if (left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1) clipped = true;
          }
        }
        const hit = document.elementFromPoint(rects[0].left + rects[0].width / 2, rects[0].top + rects[0].height / 2);
        located = {
          top, bottom, left, right, opacity, clipped,
          fontSize: Number.parseFloat(getComputedStyle(first).fontSize),
          covered: !hit || !first.contains(hit)
        };
      }
    }

    const rows = pieces.map((node) => {
      const element = node.parentElement!;
      let layers: number[][] = [[0, 0, 0, 0]];
      let unresolved = false;
      for (let ancestor: Element | null = element; ancestor && layers.some((layer) => layer[3] < 0.999); ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        if (style.backgroundImage !== "none") {
          const stops = style.backgroundImage.match(/rgba?\([^)]*\)/g);
          if (stops) layers = stops.flatMap((stop) => layers.map((layer) => over(layer, parse(stop))));
          else unresolved = true;
        }
        const color = parse(style.backgroundColor);
        layers = layers.map((layer) => over(layer, color)).slice(0, 24);
      }
      layers = layers.map((layer) => over(layer, [255, 255, 255, 1]));
      let opacity = 1;
      for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) opacity *= Number(getComputedStyle(ancestor).opacity);
      const style = getComputedStyle(element);
      const foreground = parse(style.color);
      foreground[3] *= opacity;
      return {
        text: node.data.replace(/\s+/g, " ").trim(),
        contrast: Math.min(...layers.map((layer) => ratio(over(foreground, layer), layer))),
        color: style.color,
        behind: layers.map((layer) => `rgb(${layer.slice(0, 3).map(Math.round).join(", ")})`).join(" | "),
        fontSize: style.fontSize,
        unresolved
      };
    });

    return {
      heroText: (root as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
      found: at >= 0,
      located,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      rows
    };
  }, sentence);
}

for (const variant of variants) {
  test.describe(`${variant.name} on a phone`, () => {
    test("the Overview hero visibly shows the first authored sentence of the arXiv Search project description", async ({ page }) => {
      const hero = await openArxivOnPhone(page, variant);
      const measured = await measureHero(hero, sentence);

      expect(measured.heroText, "the hero's visible text includes the project's first sentence").toContain(sentence);
      expect(measured.found, "the sentence is drawn as ordinary text, not hidden or screen-reader-only").toBe(true);
      const where = measured.located!;
      expect(where, "the sentence has a rendered box").not.toBeNull();
      expect(where.fontSize, "the sentence is set at a readable size").toBeGreaterThanOrEqual(12);
      expect(where.opacity, "the sentence is not faded out").toBeGreaterThanOrEqual(0.9);
      expect(where.clipped, "no clipping ancestor cuts the sentence off").toBe(false);
      expect(where.covered, "nothing is drawn over the sentence").toBe(false);
      expect(where.left, "the sentence starts inside the phone screen").toBeGreaterThanOrEqual(0);
      expect(where.right, "the sentence ends inside the phone screen").toBeLessThanOrEqual(measured.viewport.width + 0.5);
      expect(where.top, "the sentence is visible without scrolling").toBeGreaterThanOrEqual(0);
      expect(where.bottom, "the sentence is visible without scrolling").toBeLessThanOrEqual(measured.viewport.height);
    });

    test("all rendered hero text, including the sentence, buttons and their labels, has at least 4.5:1 contrast", async ({ page }) => {
      const hero = await openArxivOnPhone(page, variant);
      const { rows, found } = await measureHero(hero, sentence);

      const drawn = rows.map((row) => row.text).join(" ").replace(/\s+/g, " ");
      expect(drawn, "the first authored sentence is part of the text measured").toContain(sentence);
      expect(found).toBe(true);
      for (const label of labels) expect(drawn, `the "${label}" label is measured`).toContain(label);

      expect(rows.filter((row) => row.unresolved), "every background could be resolved to colors").toEqual([]);
      const failing = rows.filter((row) => row.contrast < minimumContrast).map((row) => ({ ...row, contrast: Number(row.contrast.toFixed(2)) }));
      expect(failing, `every text node reaches ${minimumContrast}:1 in ${variant.name}`).toEqual([]);
    });
  });
}
