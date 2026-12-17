import { expect, test, type Page } from "@playwright/test";

/* Boundary contract for phone "Back from a full-screen app": however the visitor leaves the app state (reload,
   full-page view switch, style change + Home, phone -> desktop resize), no stale history entry may remain, so from
   the resulting non-app screen exactly one Back leaves the site. Playwright pages start on about:blank and the
   first navigation is the goto, so "leaves the site" is about:blank. */

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

async function prepare(page: Page, url: string) {
  await page.context().route((target) => !["127.0.0.1", "localhost"].includes(target.hostname), (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
}

/* Tap an icon on the phone home grid; the app opens as a full-screen window. */
async function openFromGrid(page: Page, name: string, app: string) {
  await expect(page.locator(".os-home")).toBeVisible();
  await page.locator(".os-home__grid").getByRole("button", { name, exact: true }).tap();
  const win = page.locator(`.os-win[data-app="${app}"]`);
  await expect(win).toBeVisible();
  return win;
}

const openWindows = (page: Page) => page.locator(".os-win:not(.is-minimized)");

async function expectLeavesSite(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("reloading with an app open, then Back, leaves the site in one step", async ({ page }) => {
      await prepare(page, "./");
      await openFromGrid(page, "Robot Vacuum", "robotvacuum");

      await page.reload();
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(page.locator(".os--phone")).toBeVisible();
      await expect(openWindows(page)).toHaveCount(0);

      await expectLeavesSite(page);
    });

    test("switching to a full-page view from an open app leaves one Back to exit", async ({ page }) => {
      await prepare(page, "./");
      const settings = await openFromGrid(page, "Settings", "settings");

      await settings.getByRole("list", { name: "Full-page views" }).getByRole("button", { name: "Journal", exact: true }).tap();
      await expect(page).toHaveURL(/[?&]view=journal/);
      await expect(page.locator("html")).not.toHaveAttribute("data-view", /.+/);
      await expect(page.getByRole("button", { name: "View: Journal" })).toBeVisible();
      await expect(page.locator(".os-win")).toHaveCount(0);

      await expectLeavesSite(page);
    });

    test("changing style from ?style=retro, then Home, leaves one Back to exit", async ({ page }) => {
      await prepare(page, "./?style=retro");
      await expect(page.locator(".os--retro.os--phone")).toBeVisible();
      const settings = await openFromGrid(page, "Settings", "settings");

      await settings.getByRole("radio", { name: "Modern", exact: true }).check();
      await expect(page.locator(".os--modern.os--phone")).toBeVisible();
      await settings.getByRole("button", { name: "Home", exact: true }).tap();
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(openWindows(page)).toHaveCount(0);

      await expectLeavesSite(page);
    });
  });
}

test.describe("phone to desktop resize", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("resizing to desktop with an app open leaves one Back to exit", async ({ page }) => {
    await prepare(page, "./");
    await expect(page.locator(".os--phone")).toBeVisible();
    await page.locator(".os-home__grid").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
    await expect(page.locator('.os-win[data-app="robotvacuum"]')).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator(".os")).toBeVisible();
    await expect(page.locator(".os.os--phone")).toHaveCount(0);

    await expectLeavesSite(page);
  });
});
