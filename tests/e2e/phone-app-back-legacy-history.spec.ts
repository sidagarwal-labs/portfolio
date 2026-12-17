import { expect, test, type Page } from "@playwright/test";

/* Phone Lab OS: browser Back from an app returns home, in a browser without the Navigation API,
   including after a same-origin frame in an earlier app pushed its own (shared) history entry. */

async function openHome(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined, configurable: true }));
  await page.goto("./");
  await expect(page.locator(".os-home")).toBeVisible();
  expect(await page.evaluate(() => typeof (window as unknown as { navigation?: unknown }).navigation), "emulating a browser without the Navigation API").toBe("undefined");
  return page.url();
}

const grid = (page: Page) => page.locator(".os-home__grid");
const appButton = (page: Page, name: string) => grid(page).getByRole("button", { name, exact: true });
const openWindows = (page: Page) => page.locator(".os-win:not(.is-minimized)");

async function expectHome(page: Page, homeUrl: string) {
  await expect(openWindows(page)).toHaveCount(0);
  await expect(page.locator(".os-home")).toBeVisible();
  await expect(appButton(page, "Robot Vacuum")).toBeVisible();
  expect(page.url(), "Back keeps the visitor on the site at the same URL").toBe(homeUrl);
}

/* Open Search, let its frame push a history entry, return home, then open Robot Vacuum. */
async function openRobotAfterFrameEntry(page: Page) {
  await appButton(page, "Sid Search").tap();
  const win = page.locator('.os-win[data-app="search"]');
  await expect(win).toBeVisible();
  await expect(win.frameLocator("iframe.os-frame").locator("#root > *").first()).toBeAttached();
  const frame = await (await win.locator("iframe.os-frame").elementHandle())!.contentFrame();
  expect(frame, "Search frame is available").not.toBeNull();
  await frame!.evaluate(() => history.pushState({ probe: 1 }, "", location.href));
  await win.getByRole("button", { name: "Home", exact: true }).tap();
  await expect(openWindows(page)).toHaveCount(0);
  await expect(page.locator(".os-home")).toBeVisible();
  await appButton(page, "Robot Vacuum").tap();
  await expect(page.locator('.os-win[data-app="robotvacuum"]')).toBeVisible();
}

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`phone ${width}x${height} legacy history`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("Back returns home from an app opened after a frame pushed history, without the Navigation API", async ({ page }) => {
      const homeUrl = await openHome(page);
      await openRobotAfterFrameEntry(page);
      await page.evaluate(() => history.back());
      await expectHome(page, homeUrl);
    });
  });
}

test.describe("phone 390x844 legacy history controls", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("Back from a directly opened app returns home, and a reopened app is not closed by a late pop", async ({ page }) => {
    const homeUrl = await openHome(page);
    const robot = page.locator('.os-win[data-app="robotvacuum"]');
    await appButton(page, "Robot Vacuum").tap();
    await expect(robot).toBeVisible();
    await page.evaluate(() => history.back());
    await expectHome(page, homeUrl);

    await appButton(page, "Robot Vacuum").tap();
    await expect(robot).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(robot).toBeVisible();
    await expect(robot).not.toHaveClass(/is-minimized/);
    await expect(openWindows(page)).toHaveCount(1);
  });
});
