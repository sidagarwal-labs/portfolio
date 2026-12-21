import { expect, test, type Locator, type Page } from "@playwright/test";

/* Phone home "Start with a project" guide, Modern + Light: description and title text must reach 4.5:1 against what is
   really behind it. Oracle: text colour (alpha, ancestor opacity) over each ancestor background layer (outer to inner,
   up to .os-home) over the wallpaper colour; the worst case over the known wallpaper stops must be >= 4.5. */

type RGBA = [number, number, number, number];
type Layer = { color: RGBA; opacity: number };
type Probe = { text: string; fg: RGBA; opacity: number; layers: Layer[]; images: string[] };

const wallpapers = [
  { id: "teal", stops: ["#008080"], extra: {} },
  { id: "solid", stops: ["#3a6ea5"], extra: { color: "#3a6ea5" } },
  { id: "default", stops: ["#34477c", "#1d5f68", "#10141d"], extra: {} },
  { id: "daylight", stops: ["#ffffff", "#dfe8f5", "#aec3e0"], extra: {} } /* light-tone control */
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const mix = (top: number[], alpha: number, under: number[]) => top.slice(0, 3).map((v, i) => v * alpha + under[i] * (1 - alpha));

function contrast(probe: Probe, wall: number[]) {
  let bg = wall;
  for (const { color, opacity } of probe.layers) bg = mix(color, color[3] * opacity, bg);
  const fg = mix(probe.fg, probe.fg[3] * probe.opacity, bg);
  const [a, b] = [lum(fg), lum(bg)];
  return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fg, bg };
}

/* Resolves each element's text colour and every ancestor background (to .os-home) via a canvas, which understands any
   CSS colour syntax. Alpha is recovered by drawing over white and black, so low alpha keeps its precision. */
function probe(list: Locator, selector: string) {
  return list.locator(selector).evaluateAll((els): Probe[] => {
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
    return els.map((el) => {
      const chain: HTMLElement[] = [];
      for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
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
      return { text: (el.textContent ?? "").trim(), fg: resolve(getComputedStyle(el).color), opacity: cumulative, layers, images };
    });
  });
}

const fmt = (c: number[]) => `rgb(${c.slice(0, 3).map(Math.round).join(", ")})`;

async function open(page: Page, wallpaper: string, extra: object) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.addInitScript((value) => localStorage.setItem("lab-os-settings-v1", value), JSON.stringify({ appearance: "light", wallpaper, clock: "24", motion: "reduce", ...extra }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".os.os--modern")).toHaveAttribute("data-wallpaper", wallpaper);
  return page.locator(".os-home").getByRole("list", { name: "Project guide", exact: true });
}

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`${width}x${height} Modern Light project guide contrast`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const { id, stops, extra } of wallpapers) {
      test(`description and title reach 4.5:1 on the ${id} wallpaper`, async ({ page }) => {
        const guide = await open(page, id, extra);
        expect(await guide.count(), "phone home has the Project guide").toBe(1);
        const descriptions = await probe(guide, ".os-home__guide-desc");
        const titles = await probe(guide, ".os-home__guide-title");
        expect(descriptions.length, "guide items have descriptions").toBeGreaterThan(0);
        expect(titles.length, "guide items have titles").toBe(descriptions.length);
        expect(descriptions.some((d) => d.text.includes("nDCG@10 from 0.51 to 0.84")), "arXiv description is in the guide").toBe(true);

        if (id === "teal" || id === "solid") { /* fixture control: the wallpaper really is the solid colour assumed below */
          const color = await page.locator(".os").evaluate((el) => getComputedStyle(el).backgroundColor);
          expect(color, `${id} wallpaper colour`).toBe(`rgb(${rgb(stops[0]).join(", ")})`);
        }

        for (const [kind, probes] of [["description", descriptions], ["title", titles]] as const) {
          for (const p of probes) {
            for (const stop of stops) {
              const { ratio, fg, bg } = contrast(p, rgb(stop));
              expect.soft(ratio, `${kind} "${p.text.slice(0, 40)}" text ${fmt(fg)} on ${fmt(bg)} over wallpaper ${stop} (layers ${JSON.stringify(p.layers.map((l) => l.color.map((v) => +v.toFixed(2))))}, images ${JSON.stringify(p.images)}) must be >= 4.5:1`).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      });
    }
  });
}
