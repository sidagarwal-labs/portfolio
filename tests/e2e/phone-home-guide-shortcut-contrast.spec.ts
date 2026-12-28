import { expect, test, type Locator, type Page } from "@playwright/test";

/* Phone home first-screen shortcut to the "Start with a project" guide (a visible button named /projects/i, outside the
   Apps and Project guide lists, inside .os-home). Its 12.5px normal-weight label must reach WCAG AA 4.5:1 against what
   is really behind it, at rest AND while hovered. In Modern + Light that holds on every dark-tone wallpaper, wherever
   the button sits on it, so the worst case over the wallpaper's colour stops must pass. Controls keep the light-tone
   wallpaper, Modern + Dark and Retro passing.

   Oracle (same as phone-home-project-guide-light-contrast.spec.ts): the label's text colour (alpha, ancestor opacity)
   is composed over every ancestor background layer, outer to inner up to .os-home, over a wallpaper stop colour; the
   WCAG ratio of that text over that background must be >= 4.5 for every stop, at rest and hovered. */

type RGBA = [number, number, number, number];
type Layer = { color: RGBA; opacity: number };
type Probe = { text: string; tag: string; fg: RGBA; opacity: number; layers: Layer[]; images: string[] };
type Appearance = "light" | "dark";
type Style = "modern" | "retro";
type Case = { id: string; stops: string[]; extra?: object; appearance?: Appearance; style?: Style; lightTone?: boolean; solid?: boolean };

/* Modern + Light dark-tone wallpapers. Aurora's gradient overlays are translucent, so its worst-case mixed overlay
   colours are listed as stops next to the #070b16 base. */
const darkWallpapers: Case[] = [
  { id: "teal", stops: ["#008080"], solid: true },
  { id: "solid", stops: ["#3a6ea5"], extra: { color: "#3a6ea5" }, solid: true },
  { id: "default", stops: ["#34477c", "#1d5f68", "#10141d"] },
  { id: "aurora", stops: ["#070b16", "#2ecc96", "#7c5cf0", "#146e8c"] },
  { id: "dusk", stops: ["#121838", "#2d2563", "#6a2f6c", "#a6405a"] },
  { id: "graphite", stops: ["#2b303b", "#14171e"] },
  { id: "tiles", stops: ["#26246a", "#38368c"] }
];

const defaultStops = ["#34477c", "#1d5f68", "#10141d"];
const controls: Array<{ title: string; spec: Case }> = [
  { title: "Modern Light on the light-tone daylight wallpaper keeps 4.5:1 at rest and hovered", spec: { id: "daylight", stops: ["#ffffff", "#dfe8f5", "#aec3e0"], lightTone: true } },
  { title: "Modern Dark on the default wallpaper keeps 4.5:1 at rest and hovered", spec: { id: "default", stops: defaultStops, appearance: "dark" } },
  { title: "Retro Light on the default wallpaper keeps 4.5:1 at rest and hovered", spec: { id: "default", stops: ["#008080"], style: "retro", solid: true } }
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const mix = (top: number[], alpha: number, under: number[]) => top.slice(0, 3).map((v, i) => v * alpha + under[i] * (1 - alpha));
const fmt = (c: number[]) => `rgb(${c.slice(0, 3).map(Math.round).join(", ")})`;

function contrast(probe: Probe, wall: number[]) {
  let bg = wall;
  for (const { color, opacity } of probe.layers) bg = mix(color, color[3] * opacity, bg);
  const fg = mix(probe.fg, probe.fg[3] * probe.opacity, bg);
  const [a, b] = [lum(fg), lum(bg)];
  return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fg, bg };
}

/* Resolves the label element's text colour and every ancestor background (up to .os-home) via a canvas, which
   understands any CSS colour syntax. Alpha is recovered by drawing over white and black, so low alpha keeps precision.
   The label element is the button itself, or the descendant that directly holds its text. */
function probe(shortcut: Locator): Promise<Probe> {
  return shortcut.evaluate((button): Probe => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const resolve = (css: string): RGBA => {
      const draw = (base: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data;
      };
      const [w, k] = [draw("#fff"), draw("#000")];
      const alpha = Math.min(1, Math.max(0, 1 - (w[0] - k[0] + w[1] - k[1] + w[2] - k[2]) / 765));
      return alpha < 0.002 ? [0, 0, 0, 0] : [k[0] / alpha, k[1] / alpha, k[2] / alpha, alpha];
    };
    const ownText = (pattern: RegExp) => (n: Element) => [...n.childNodes].some((c) => c.nodeType === 3 && pattern.test(c.textContent ?? ""));
    const all = [button, ...button.querySelectorAll("*")];
    const el = (all.find(ownText(/projects/i)) ?? all.find(ownText(/\S/)) ?? button) as HTMLElement;
    const chain: HTMLElement[] = [];
    for (let n: HTMLElement | null = el; n; n = n.parentElement) {
      chain.unshift(n);
      if (n.classList.contains("os-home")) break;
    }
    let cumulative = 1;
    const layers: Layer[] = [];
    const images: string[] = [];
    for (const n of chain) {
      const style = getComputedStyle(n);
      cumulative *= Number(style.opacity);
      layers.push({ color: resolve(style.backgroundColor), opacity: cumulative });
      if (style.backgroundImage !== "none") images.push(style.backgroundImage);
    }
    return { text: (button.textContent ?? "").trim(), tag: el.tagName.toLowerCase(), fg: resolve(getComputedStyle(el).color), opacity: cumulative, layers, images };
  });
}

async function open(page: Page, { id, extra = {}, appearance = "light", style = "modern" }: Case) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.addInitScript(({ value, retro }) => {
    localStorage.setItem("lab-os-settings-v1", value);
    if (retro) localStorage.setItem("lab-os-style-v1", "retro");
  }, { value: JSON.stringify({ appearance, wallpaper: id, clock: "24", motion: "reduce", ...extra }), retro: style === "retro" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("html")).toHaveAttribute("data-theme", appearance);
  await expect(page.locator(`.os.os--${style}`)).toHaveAttribute("data-wallpaper", id);
}

/* Buttons named /projects/i inside .os-home that are not items of the Apps or Project guide lists. The count is a
   plain number so a missing shortcut fails by value, never by a locator timeout. */
async function findShortcut(page: Page) {
  const candidates = page.locator(".os-home").getByRole("button", { name: /projects/i });
  const outside = await candidates.evaluateAll((els) => els.flatMap((el, i) => (el.closest('ul[aria-label="Apps"], ul[aria-label="Project guide"]') ? [] : [i])));
  return { count: outside.length, shortcut: candidates.nth(outside[0] ?? 0) };
}

/* The shortcut must be visible and wholly inside the unscrolled first screen. */
async function expectOnFirstScreen(page: Page, shortcut: Locator, label: string) {
  await expect(shortcut, `${label}: shortcut is visible`).toBeVisible();
  const box = await shortcut.boundingBox();
  const view = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, windowScroll: window.scrollY, homeScroll: document.querySelector(".os-home")!.scrollTop }));
  expect(box, `${label}: shortcut has a box`).not.toBeNull();
  expect(view.homeScroll, `${label}: home is not scrolled`).toBe(0);
  expect(view.windowScroll, `${label}: window is not scrolled`).toBe(0);
  expect(box!.width, `${label}: shortcut has width`).toBeGreaterThan(0);
  expect(box!.height, `${label}: shortcut has height`).toBeGreaterThan(0);
  expect(box!.x, `${label}: shortcut starts inside the width`).toBeGreaterThanOrEqual(0);
  expect(box!.y, `${label}: shortcut starts inside the height`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label}: shortcut fits the ${view.w}px width`).toBeLessThanOrEqual(view.w);
  expect(box!.y + box!.height, `${label}: shortcut (top ${Math.round(box!.y)}, bottom ${Math.round(box!.y + box!.height)}) is fully within the ${view.h}px first screen`).toBeLessThanOrEqual(view.h);
}

function expectContrast(p: Probe, stops: string[], label: string, state: "rest" | "hover") {
  for (const stop of stops) {
    const { ratio, fg, bg } = contrast(p, rgb(stop));
    expect.soft(ratio, `${label} ${state}: "${p.text}" <${p.tag}> text ${fmt(fg)} on ${fmt(bg)} over wallpaper ${stop} (layers ${JSON.stringify(p.layers.map((l) => l.color.map((v) => +v.toFixed(2))))}, images ${JSON.stringify(p.images)}) must be >= 4.5:1`).toBeGreaterThanOrEqual(4.5);
  }
}

async function runCase(page: Page, spec: Case, label: string) {
  await open(page, spec);
  const { count, shortcut } = await findShortcut(page);
  expect(count, `${label}: phone home has exactly one first-screen projects shortcut outside the Apps and Project guide lists`).toBe(1);
  await expectOnFirstScreen(page, shortcut, label);

  /* Fixture controls: the wallpaper really is what the stops assume, and its tone class is as expected. */
  const os = page.locator(".os");
  if (spec.solid) {
    const color = await os.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(color, `${label}: wallpaper colour`).toBe(`rgb(${rgb(spec.stops[0]).join(", ")})`);
  }
  if (spec.lightTone) await expect(os, `${label}: light-tone wallpaper`).toHaveClass(/os--wall-light/);
  else await expect(os, `${label}: dark-tone wallpaper`).not.toHaveClass(/os--wall-light/);

  const rest = await probe(shortcut);
  expect(rest.text, `${label}: shortcut label`).toMatch(/projects/i);
  expectContrast(rest, spec.stops, label, "rest");

  /* Hover with the real mouse, wait until :hover applies and a frame has painted (motion is reduced), then re-probe. */
  await shortcut.hover();
  await expect.poll(() => shortcut.evaluate((el) => el.matches(":hover")), { message: `${label}: shortcut is hovered` }).toBe(true);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const hovered = await probe(shortcut);
  expect(hovered.text, `${label}: hovered shortcut label`).toBe(rest.text);
  expectContrast(hovered, spec.stops, label, "hover");
}

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`${width}x${height} phone home projects shortcut contrast`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const spec of darkWallpapers) {
      test(`Modern Light: label reaches 4.5:1 at rest and hovered on the ${spec.id} wallpaper`, async ({ page }) => {
        await runCase(page, spec, `${width}x${height} Modern Light ${spec.id}`);
      });
    }

    for (const { title, spec } of controls) {
      test(`${title}`, async ({ page }) => {
        await runCase(page, spec, `${width}x${height} ${title}`);
      });
    }
  });
}
