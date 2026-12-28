import { expect, test, type Locator, type Page } from "@playwright/test";

/* Phone home guide shortcut, Retro style: the first-screen button named /projects/i (outside the Apps and Project guide
   lists) must keep its label at 4.5:1 against what is really behind it, both at rest and while a real mouse hovers it.
   Retro buttons are opaque beveled grey with black text, so the wallpaper must never bleed through on hover.

   Oracle: the label's text colour (alpha, ancestor opacity) over every background layer from the label up to .os-home
   (outer to inner), over each known wallpaper colour stop; the worst case over the stops must be >= 4.5. The probe is
   taken in the state under test (rest, then hovered after the style settles).

   The context is a phone-width viewport with a mouse (no touch emulation), so (hover: hover) holds and :hover is real. */

type RGBA = [number, number, number, number];
type Layer = { color: RGBA; opacity: number; image: string };
type Probe = { text: string; fg: RGBA; opacity: number; layers: Layer[]; own: Layer };

type Appearance = "light" | "dark";
type Wallpaper = { id: string; stops: string[]; solid?: string };

const settingsKey = "lab-os-settings-v1";
const styleKey = "lab-os-style-v1";

const wallpapers: Record<string, Wallpaper> = {
  default: { id: "default", stops: ["#008080"], solid: "rgb(0, 128, 128)" } /* Retro resolves Default to solid teal */,
  tiles: { id: "tiles", stops: ["#26246a", "#38368c"], solid: "rgb(56, 54, 140)" } /* checkerboard: either colour sits behind */,
  clouds: { id: "clouds", stops: ["#5e9ee6", "#9cc8f2", "#ffffff"] } /* light tone: sky stops plus white cloud highlights */,
  teal: { id: "teal", stops: ["#008080"], solid: "rgb(0, 128, 128)" }
};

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

/* Resolves the label's text colour and every background from the label up to .os-home via a canvas, which understands
   any CSS colour syntax. Alpha is recovered by drawing over white and black, so low alpha keeps its precision. `own`
   is the button's own background, for the explicit opacity assertion. */
function probe(button: Locator): Promise<Probe> {
  return button.evaluate((el): Probe => {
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
    /* The element that directly holds the first visible label text (the button itself when it has no wrapper). */
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let holder: HTMLElement = el as HTMLElement;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if ((n.textContent ?? "").trim()) {
        holder = n.parentElement ?? holder;
        break;
      }
    }
    const chain: HTMLElement[] = [];
    for (let n: HTMLElement | null = holder; n; n = n.parentElement) {
      chain.unshift(n);
      if (n.classList.contains("os-home")) break;
    }
    let cumulative = 1;
    const layers: Layer[] = [];
    for (const n of chain) {
      const style = getComputedStyle(n);
      cumulative *= Number(style.opacity);
      layers.push({ color: resolve(style.backgroundColor), opacity: cumulative, image: style.backgroundImage });
    }
    const own = getComputedStyle(el);
    return {
      text: (el.textContent ?? "").trim(),
      fg: resolve(getComputedStyle(holder).color),
      opacity: cumulative,
      layers,
      own: { color: resolve(own.backgroundColor), opacity: Number(own.opacity), image: own.backgroundImage }
    };
  });
}

const frame = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/* Probes until two consecutive reads agree, so a transition or late style change has finished (motion is reduced). */
async function settled(page: Page, button: Locator): Promise<Probe> {
  let previous = "";
  let current = "";
  for (let i = 0; i < 20; i++) {
    current = JSON.stringify(await probe(button));
    if (current === previous) break;
    previous = current;
    await frame(page);
  }
  return JSON.parse(current) as Probe;
}

/* A first phone visit from "/" with the appearance, style and wallpaper seeded like the other appearance specs. */
async function open(page: Page, appearance: Appearance, wallpaper: string) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.addInitScript(({ settingsKey, styleKey, appearance, wallpaper }) => {
    localStorage.setItem(settingsKey, JSON.stringify({ appearance, wallpaper, clock: "24", motion: "reduce" }));
    localStorage.setItem(styleKey, "retro");
  }, { settingsKey, styleKey, appearance, wallpaper });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".os.os--retro")).toHaveAttribute("data-wallpaper", wallpaper);
  await expect(page.locator("html")).toHaveAttribute("data-theme", appearance);
  /* The first-screen shortcut: a /projects/i button in the home that is not an app icon or a guide item. */
  const outsideLists = page.locator('*:not(ul[aria-label="Apps"] *):not(ul[aria-label="Project guide"] *)');
  return { home, shortcut: home.getByRole("button", { name: /projects/i }).and(outsideLists) };
}

const viewports = [{ width: 390, height: 844 }, { width: 320, height: 640 }];

for (const { width, height } of viewports) {
  test.describe(`${width}x${height} Retro guide shortcut`, () => {
    test.use({ viewport: { width, height } });

    test("exactly one /projects/i shortcut sits on the first screen, outside the Apps and Project guide lists", async ({ page }) => {
      const { home, shortcut } = await open(page, "light", "default");
      expect(await shortcut.count(), "phone home has exactly one /projects/i button outside the Apps and Project guide lists").toBe(1);
      /* Control: the lists the shortcut must not be confused with really exist. */
      expect(await home.getByRole("list", { name: "Project guide", exact: true }).count(), "phone home has the Project guide").toBe(1);
      expect(await home.getByRole("list", { name: "Apps", exact: true }).count(), "phone home has the Apps list").toBe(1);
      expect(await shortcut.evaluate((el) => el.closest(".os-home") !== null), "shortcut is inside .os-home").toBe(true);
      /* First screen: measured where it is, with nothing scrolled. */
      const box = await shortcut.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, homeScroll: document.querySelector(".os-home")!.scrollTop, innerHeight: window.innerHeight, innerWidth: window.innerWidth };
      });
      expect(box.homeScroll, "home is not scrolled").toBe(0);
      expect(box.top, "shortcut starts on screen").toBeGreaterThanOrEqual(0);
      expect(box.bottom, `shortcut (top ${Math.round(box.top)}, bottom ${Math.round(box.bottom)}) ends within the ${box.innerHeight}px first screen`).toBeLessThanOrEqual(box.innerHeight);
      expect(box.left, "shortcut starts inside the width").toBeGreaterThanOrEqual(0);
      expect(box.right, "shortcut fits the width").toBeLessThanOrEqual(box.innerWidth);
    });

    const cases: { appearance: Appearance; wall: string }[] = [
      { appearance: "light", wall: "default" },
      { appearance: "light", wall: "tiles" },
      { appearance: "light", wall: "clouds" },
      { appearance: "light", wall: "teal" },
      { appearance: "dark", wall: "tiles" } /* control: Retro Dark passes on a correct implementation */
    ];

    for (const { appearance, wall } of cases) {
      const { stops, solid } = wallpapers[wall];
      test(`Retro ${appearance} on ${wall}: label reaches 4.5:1 at rest and while hovered, and the hovered button stays opaque`, async ({ page }) => {
        const { shortcut } = await open(page, appearance, wall);
        expect(await shortcut.count(), "phone home has exactly one /projects/i shortcut").toBe(1);

        if (solid) { /* fixture control: the wallpaper really is the colour assumed in the oracle */
          expect(await page.locator(".os").evaluate((el) => getComputedStyle(el).backgroundColor), `${wall} wallpaper colour`).toBe(solid);
        }
        await expect(page.locator(".os.os--retro")).toHaveAttribute("data-wallpaper", wall);
        expect(await page.evaluate(() => matchMedia("(hover: hover)").matches), "context has a hover-capable pointer, so :hover is real").toBe(true);

        /* At rest: the pointer is parked away from the button. */
        await page.mouse.move(0, 0);
        await shortcut.scrollIntoViewIfNeeded();
        expect(await shortcut.evaluate((el) => el.matches(":hover")), "pointer is not over the shortcut at rest").toBe(false);
        const rest = await settled(page, shortcut);

        /* Hovered: a real mouse hover, then wait for the hovered style to settle. */
        await shortcut.hover();
        expect(await shortcut.evaluate((el) => el.matches(":hover")), "mouse is over the shortcut, so the hover style applies").toBe(true);
        const hover = await settled(page, shortcut);

        expect(rest.text, "shortcut label").toMatch(/projects/i);
        expect.soft(hover.own.color[3], `hovered shortcut background ${fmt(hover.own.color)} alpha ${hover.own.color[3].toFixed(3)} must be opaque (alpha 1) in Retro, not translucent over the ${wall} wallpaper`).toBe(1);
        expect.soft(hover.own.opacity, "hovered shortcut is not faded (opacity 1)").toBe(1);

        for (const [state, p] of [["at rest", rest], ["hovered", hover]] as const) {
          for (const stop of stops) {
            const { ratio, fg, bg } = contrast(p, rgb(stop));
            expect.soft(ratio, `Retro ${appearance} ${wall} ${state}: label "${p.text}" ${fmt(fg)} on ${fmt(bg)} over wallpaper stop ${stop} is ${ratio.toFixed(2)}:1, must be >= 4.5:1 (layers ${JSON.stringify(p.layers.map((l) => l.color.map((v) => +v.toFixed(2))))})`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });
    }
  });
}

/* Control for the oracle itself, no browser: the reported translucent hover over Tiles fails, the opaque Retro grey passes. */
test("oracle control: a translucent hover over the Tiles stops is below 4.5:1, opaque Retro grey is not", () => {
  const layer = (color: RGBA): Probe => ({ text: "Browse projects", fg: [0, 0, 0, 1], opacity: 1, layers: [{ color, opacity: 1, image: "none" }], own: { color, opacity: 1, image: "none" } });
  const translucent = layer([255, 255, 255, 0.2]);
  const opaque = layer([192, 192, 192, 1]);
  for (const stop of wallpapers.tiles.stops) {
    expect(contrast(translucent, rgb(stop)).ratio, `translucent white 20% over ${stop}`).toBeLessThan(4.5);
    expect(contrast(opaque, rgb(stop)).ratio, `opaque #c0c0c0 over ${stop}`).toBeGreaterThanOrEqual(4.5);
  }
});
