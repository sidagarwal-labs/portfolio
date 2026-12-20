import { expect, test, type Page } from "@playwright/test";

/* The phone home "Start with a project" guide is a card on the wallpaper beside "About Sid". It must follow the
   Lab OS appearance (Light / Dark) exactly as the About Sid card does, in Modern and Retro, with readable text. */

const settingsKey = "lab-os-settings-v1";
const styleKey = "lab-os-style-v1";

type Appearance = "light" | "dark";
type Style = "modern" | "retro";

/* Every third-party request is refused locally; only loopback is served. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
}

/* A first phone visit from "/" with the appearance and style seeded the way the other appearance tests do. */
async function visit(page: Page, appearance: Appearance, style: Style) {
  await stubOutside(page);
  await page.addInitScript(({ settingsKey, styleKey, appearance, style }) => {
    localStorage.setItem(settingsKey, JSON.stringify({ appearance, wallpaper: "clouds", clock: "24", motion: "reduce" }));
    if (style === "retro") localStorage.setItem(styleKey, "retro");
  }, { settingsKey, styleKey, appearance, style });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (style === "retro") await expect(page.locator(".os.os--retro")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", appearance);
}

/* The structured red-before check: fails by value, not by a locator timeout, when the guide is absent. */
async function expectGuidePresent(page: Page) {
  const count = await page.locator(".os-home").getByRole("list", { name: "Project guide", exact: true }).count();
  expect(count, "phone home has the Project guide").toBe(1);
}

/* Computed colors of the guide card and the About Sid card, resolved to RGBA numbers (alpha 0..1). */
async function measure(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const home = document.querySelector<HTMLElement>(".os-home")!;
    const guide = home.querySelector<HTMLElement>("section.os-home__guide")!;
    const about = home.querySelector<HTMLElement>('section.os-widget[aria-label="About Sid"]')!;
    const aboutSecondary = about.querySelector<HTMLElement>(".os-widget__who span")!;
    const items = [...guide.querySelectorAll<HTMLElement>('ul[aria-label="Project guide"] button')];
    const item = items.find((button) => /arXiv Search/.test(button.textContent ?? "")) ?? items[0];
    const spans = [...item.querySelectorAll<HTMLElement>("span")];
    const title = spans.find((span) => span.textContent?.trim() === "arXiv Search") ?? spans[0];
    const description = spans.find((span) => (span.textContent ?? "").includes("nDCG@10 from 0.51 to 0.84")) ?? spans[1];
    const luminance = (rgb: number[]) => rgb.slice(0, 3).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const guideBackground = rgba(getComputedStyle(guide).backgroundColor);
    const descriptionColor = rgba(getComputedStyle(description).color);
    const a = luminance(descriptionColor);
    const b = luminance(guideBackground);
    return {
      guideBackground: getComputedStyle(guide).backgroundColor,
      aboutBackground: getComputedStyle(about).backgroundColor,
      guideBackgroundAlpha: guideBackground[3],
      guideTitle: getComputedStyle(title).color,
      aboutColor: getComputedStyle(about).color,
      guideDescription: getComputedStyle(description).color,
      aboutSecondary: getComputedStyle(aboutSecondary).color,
      descriptionAlpha: descriptionColor[3],
      contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      titleText: title.textContent?.trim(),
      descriptionText: description.textContent?.trim()
    };
  });
}

const viewports = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

for (const { width, height } of viewports) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const style of ["modern", "retro"] as const) {
      test(`Dark ${style}: the project guide card follows the About Sid card and stays readable`, async ({ page }) => {
        await visit(page, "dark", style);
        await expectGuidePresent(page);

        const home = page.locator(".os-home");
        await expect(home.getByRole("heading", { level: 2, name: "Start with a project", exact: true })).toBeVisible();
        const guide = home.getByRole("list", { name: "Project guide", exact: true });
        await expect(guide.getByRole("button").filter({ hasText: "arXiv Search" }).first()).toBeVisible();
        await expect(guide.getByText("nDCG@10 from 0.51 to 0.84", { exact: false }).first()).toBeVisible();

        const m = await measure(page);
        expect(m.titleText, "guide item title span").toBe("arXiv Search");
        expect(m.descriptionText, "guide item description span").toContain("nDCG@10 from 0.51 to 0.84");

        expect(m.guideBackground, "guide card background equals the About Sid card background").toBe(m.aboutBackground);
        expect(m.guideBackgroundAlpha, "guide card background is opaque in Dark").toBe(1);
        expect(m.guideTitle, "guide title color equals the About Sid card color").toBe(m.aboutColor);
        expect(m.guideDescription, "guide description color equals the About Sid secondary line color").toBe(m.aboutSecondary);
        expect(m.descriptionAlpha, "guide description color is opaque").toBe(1);
        expect(m.contrast, `guide description contrast ${m.guideDescription} on ${m.guideBackground}`).toBeGreaterThanOrEqual(4.5);
      });
    }

    test("Light Retro: the project guide card matches the About Sid card's #c0c0c0 treatment", async ({ page }) => {
      await visit(page, "light", "retro");
      await expectGuidePresent(page);

      const home = page.locator(".os-home");
      await expect(home.getByRole("heading", { level: 2, name: "Start with a project", exact: true })).toBeVisible();

      const m = await measure(page);
      expect(m.aboutBackground, "About Sid card keeps the Retro silver").toBe("rgb(192, 192, 192)");
      expect(m.guideBackground, "guide card background equals the About Sid card background").toBe(m.aboutBackground);
      expect(m.guideTitle, "guide title color equals the About Sid card color").toBe(m.aboutColor);
      expect(m.contrast, `guide description contrast ${m.guideDescription} on ${m.guideBackground}`).toBeGreaterThanOrEqual(4.5);
    });
  });
}
