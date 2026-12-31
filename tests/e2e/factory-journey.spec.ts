import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { factorySnapshotUrl } from "../../src/features/factory/factoryData";

const live = process.env.FACTORY_LIVE_SHA;
const hasShortcutContract = existsSync("tests/e2e/phone-home-guide-shortcut.spec.ts");

async function visit(page: Page, path = "./") {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error("Missing journey target.");
  const { origin } = new URL(baseURL);
  await page.route((url) => url.origin !== origin &&
    !(live && path === "./factory" && url.origin + url.pathname === factorySnapshotUrl), (route) => route.abort());
  if (live) {
    // Wait only for propagation. Never rerun a failed behavior check.
    const url = new URL(path, baseURL);
    url.searchParams.set("factory-revision", live);
    await expect.poll(async () => {
      await page.goto(url.href, { waitUntil: "domcontentloaded" });
      return page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="portfolio-revision"]')?.content);
    }, { timeout: 60000, intervals: [5000, 10000], message: "Pages must serve the exact deployed HTML" }).toBe(live);
  } else await page.goto(path);
}

// Sample the rendered wallpaper under the text itself, not a CSS token or
// an assumed flat background. The hover state remains active during capture.
async function contrast(button: Locator) {
  const color = await button.evaluate((el) => getComputedStyle(el).color);
  const image = await button.screenshot({ scale: "css", animations: "disabled",
    style: ".os-home__date-row button { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }" });
  return button.evaluate(async (el, { color, data }) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const text = ctx.getImageData(0, 0, 1, 1).data;
    ctx.drawImage(image, 0, 0);
    const rect = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const label = range.getBoundingClientRect();
    const x = Math.ceil(label.left - rect.left), y = Math.ceil(label.top - rect.top);
    const width = Math.floor(label.width), height = Math.floor(label.height);
    if (width < 2 || height < 2 || x < 0 || y < 0 || x + width > canvas.width || y + height > canvas.height) {
      throw new Error("Shortcut label is clipped or not measurable.");
    }
    const pixels = ctx.getImageData(x, y, width, height).data;
    const linear = (channel: number) => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    let alpha = text[3] / 255;
    for (let node: Element | null = el; node; node = node.parentElement) alpha *= Number(getComputedStyle(node).opacity);
    let worst = Infinity;
    for (let i = 0; i < pixels.length; i += 4) {
      let fg = 0, bg = 0;
      for (const [j, weight] of [.2126, .7152, .0722].entries()) {
        const under = pixels[i + j] / 255;
        bg += weight * linear(under);
        fg += weight * linear(under * (1 - alpha) + alpha * text[j] / 255);
      }
      worst = Math.min(worst, (Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05));
    }
    return worst;
  }, { color, data: image.toString("base64") });
}

const phones = [{ width: 320, height: 640 }, { width: 390, height: 844 }];
for (const viewport of phones) {
  test.describe(`${viewport.width}px phone journey`, () => {
    test.use({ viewport, hasTouch: true });
    for (const style of ["retro", "modern"]) for (const appearance of ["light", "dark"]) {
      if (live && (appearance !== "light" || style !== (viewport.width === 320 ? "retro" : "modern"))) continue;
      test(`${style} ${appearance} reaches a project with readable controls`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.addInitScript((value) => {
          localStorage.setItem("lab-os-style-v1", value.style);
          localStorage.setItem("lab-os-settings-v1", JSON.stringify({ appearance: value.appearance, motion: "reduce",
            wallpaper: new URL(location.href).searchParams.get("wall"), color: "#3a6ea5" }));
        }, { style, appearance });
        const home = page.locator(".os-home");
        const guide = home.getByRole("list", { name: "Project guide", exact: true });
        const shortcut = home.getByRole("button", { name: "Browse projects", exact: true });
        for (const wall of live ? ["tiles"] : ["tiles", "daylight", "solid"]) {
          await visit(page, `./?wall=${wall}`);
          await expect(guide).toBeVisible();
          await expect(page.locator(`.os.os--${style}`)).toHaveAttribute("data-wallpaper", wall);
          await expect(page.locator("html")).toHaveAttribute("data-theme", appearance);
          // The guide predates the shortcut. Once its frozen spec lands,
          // removing the shortcut must not opt out of this matrix.
          if (hasShortcutContract || await shortcut.count() || await home.locator(".os-home__date-row").count()) {
            await expect(shortcut).toHaveCount(1);
            await expect(shortcut).toBeInViewport({ ratio: 1 });
            await page.mouse.move(0, 0);
            expect(await contrast(shortcut), `${wall} at rest`).toBeGreaterThanOrEqual(4.5);
            await shortcut.hover();
            expect(await contrast(shortcut), `${wall} on hover`).toBeGreaterThanOrEqual(4.5);
            await page.mouse.move(0, 0);
            await shortcut.focus();
            expect(await contrast(shortcut), `${wall} on focus`).toBeGreaterThanOrEqual(4.5);
            if (viewport.width === 320) await shortcut.tap();
            else await shortcut.press("Enter");
            await expect(home.locator(".os-home__guide")).toBeFocused();
            await expect(guide).toBeInViewport();
          }
          const project = guide.getByRole("button", { name: /^arXiv Search/ });
          await expect(project).toBeVisible();
          if (viewport.width === 320) await project.tap();
          else await project.press("Enter");
          const win = page.locator('.os-win[data-app="arxiv"]');
          await expect(win.getByRole("link", { name: "Open live site" })).toHaveAttribute("href", "https://arxiv.agarwal-labs.com/");
          await expect(win.getByRole("link", { name: "Code on GitHub" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/arxiv-search");
        }
      });
    }
  });
}

test("writing-journey opens a note archive and exposes a real source", async ({ page }) => {
  await visit(page, "./?view=journal");
  const archive = page.locator("#writing details");
  await archive.locator("summary").click();
  await expect(archive.getByRole("link").first()).toBeVisible();
  await expect(archive.getByRole("link").first()).toHaveAttribute("href", /^https:\/\/github\.com\/sidagarwal-labs\/models\/blob\/main\/notes\//);
});

if (live) test("the deployed factory renders a room from the public snapshot", async ({ page }) => {
  await visit(page, "./factory");
  const map = page.getByRole("navigation", { name: "Factory floor map" });
  await expect(map.getByText("Portfolio", { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
});

if (!live) test("the rendered contrast check catches the reported translucent Retro hover over Tiles", async ({ page }) => {
  await page.setContent(`<style>
    body {background: repeating-linear-gradient(45deg, #26246a 0 12px, #38368c 12px 24px)}
    button {color: black; background: #c0c0c0; padding: 5px 10px}
    button:hover {background: rgba(255,255,255,.2)}
  </style><div class="os-home__date-row"><button>Browse projects</button></div>`);
  const button = page.getByRole("button");
  expect(await contrast(button)).toBeGreaterThanOrEqual(4.5);
  await button.hover();
  expect(await contrast(button)).toBeLessThan(4.5);
});
