import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

const avatarName = "Sid Agarwal's GitHub avatar";
const remoteAvatar = "https://avatars.githubusercontent.com/**";
const avatarImage = readFileSync(new URL("../../public/apple-touch-icon.png", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("https://finnhub.io/api/v1/quote?*", (route) => route.fulfill({ json: { c: 230.36, dp: 0.84, t: 1788552000 } }));
  await page.route("https://api.github.com/**", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/upcoming/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/previous/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://s3.tradingview.com/**", (route) => route.abort());
  await page.route("https://docs.google.com/spreadsheets/**", (route) => route.abort());
  await page.route("https://datasets-server.huggingface.co/**", (route) => route.abort());
});

async function blockRemoteAvatar(page: Page) {
  await page.route(remoteAvatar, (route) => route.abort());
}

/* Polls the rendered state so a broken image fails with a readable diff instead of a locator timeout. */
async function expectRealBundledPicture(image: Locator) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node) => {
    const img = node as HTMLImageElement;
    return {
      complete: img.complete,
      hasPixels: img.naturalWidth > 0,
      sameOrigin: img.currentSrc.startsWith(`${location.origin}/`),
      currentSrc: img.currentSrc.startsWith(`${location.origin}/`) ? "same-origin" : img.currentSrc
    };
  }), { timeout: 10_000 }).toEqual({ complete: true, hasPixels: true, sameOrigin: true, currentSrc: "same-origin" });
}

const profileViews = [
  { view: "forward", selector: "img.fp-avatar" },
  { view: "training", selector: "img.tr-avatar" },
  { view: "terminal", selector: "img.tm-avatar" },
  { view: "journal", selector: "img.portrait" }
] as const;

for (const { view, selector } of profileViews) {
  test(`?view=${view} avatar falls back to a bundled picture when the remote photo is blocked`, async ({ page }) => {
    await blockRemoteAvatar(page);
    await page.goto(`./?view=${view}`);
    const avatar = page.locator(selector).first();
    await expectRealBundledPicture(avatar);
    await expect(avatar).toHaveAccessibleName(avatarName);
  });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test(`Sid Search at ${size.width}px shows one real avatar in the profile card without overflow when the remote photo is blocked`, async ({ page }) => {
    await blockRemoteAvatar(page);
    await page.setViewportSize(size);
    await page.goto("./?view=search");
    const avatars = page.locator("#intro").getByRole("img", { name: avatarName });
    await expect(avatars).toHaveCount(1);
    await expect(avatars).toBeVisible();
    await expectRealBundledPicture(avatars);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("live page header brand stays decorative and shows a bundled picture when the remote photo is blocked", async ({ page }) => {
  await blockRemoteAvatar(page);
  await page.goto("./markets");
  const brand = page.locator(".live-brand img").first();
  await expectRealBundledPicture(brand);
  await expect(brand).toHaveAttribute("alt", "");
});

test("control: Sid Search keeps preferring the remote GitHub photo when it loads", async ({ page }) => {
  await page.route(remoteAvatar, (route) => route.fulfill({ status: 200, contentType: "image/png", body: avatarImage }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./?view=search");
  const avatar = page.locator("#intro").getByRole("img", { name: avatarName });
  await expect(avatar).toBeVisible();
  await expect.poll(() => avatar.evaluate((node) => {
    const img = node as HTMLImageElement;
    return { remote: img.currentSrc.startsWith("https://avatars.githubusercontent.com/"), hasPixels: img.complete && img.naturalWidth > 0 };
  }), { timeout: 10_000 }).toEqual({ remote: true, hasPixels: true });
});
