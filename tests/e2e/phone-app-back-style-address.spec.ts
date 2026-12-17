import { expect, test, type Locator, type Page } from "@playwright/test";

/* Lab OS on a phone: an app that covers the home screen is one step "inside" the site, so browser Back returns to the
   home screen; and a style the visitor picks must not be undone by a stale `?style=retro` left in the address. */

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

const settingsWin = '.os-win[data-app="settings"]';

/* Nothing leaves the machine: every request to a host other than the local server is refused. */
async function isolate(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function openSettingsFromRetroStart(page: Page, label: string) {
  await page.goto("./?style=retro");
  await expect(page.locator(".os--retro.os--phone"), `${label}: ?style=retro starts in the Retro phone layout`).toBeVisible();
  const home = page.locator(".os-home");
  await expect(home, `${label}: the home screen is shown first`).toBeVisible();
  await home.locator(".os-home__grid").getByRole("button", { name: "Settings", exact: true }).tap();
  const win = page.locator(settingsWin);
  await expect(win, `${label}: tapping Settings opens its window`).toBeVisible();
  return win;
}

async function chooseModern(page: Page, win: Locator, label: string) {
  await win.getByRole("radio", { name: "Modern", exact: true }).check();
  await expect(page.locator(".os--modern.os--phone"), `${label}: choosing Modern switches the phone layout to Modern`).toBeVisible();
}

for (const { width, height } of phones) {
  test.describe(`${width}x${height} phone`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test.beforeEach(async ({ page }) => {
      await isolate(page);
    });

    test(`${width}px: Back from an app returns home, keeps the chosen style in the address, and a second Back leaves`, async ({ page }) => {
      const label = `${width}px`;
      const win = await openSettingsFromRetroStart(page, label);
      await chooseModern(page, win, label);

      await page.evaluate(() => history.back());

      await expect
        .poll(() => page.url(), { message: `${label}: Back from an open app must stay on the site, not leave it` })
        .not.toBe("about:blank");
      await expect(page.locator(".os-home"), `${label}: Back from the app shows the home screen`).toBeVisible();
      await expect(
        page.locator(".os-win:not(.is-minimized)"),
        `${label}: after Back no app window still covers the home screen`
      ).toHaveCount(0);
      expect(new URL(page.url()).pathname, `${label}: after Back the visitor is still on the site root`).toBe("/");
      expect(page.url(), `${label}: the chosen Modern style must not leave style=retro in the address (${page.url()})`).not.toContain("style=retro");
      await expect(page.locator(".os--modern.os--phone"), `${label}: the home screen is still Modern after Back`).toBeVisible();

      await page.reload();
      await expect(page.locator(".os--modern"), `${label}: a reload keeps the chosen Modern style`).toBeVisible();
      await expect(page.locator(".os--retro"), `${label}: a reload must not fall back to Retro`).toHaveCount(0);

      await page.evaluate(() => history.back());
      await expect
        .poll(() => page.url(), { message: `${label}: from the home screen one Back leaves the site` })
        .toBe("about:blank");
    });

    test(`${width}px: the Home button after choosing Modern leaves no style=retro in the address and a reload stays Modern`, async ({ page }) => {
      const label = `${width}px`;
      const win = await openSettingsFromRetroStart(page, label);
      await chooseModern(page, win, label);

      await win.getByRole("button", { name: "Home", exact: true }).tap();
      await expect(page.locator(".os-home"), `${label}: the Home button shows the home screen`).toBeVisible();
      await expect(
        page.locator(".os-win:not(.is-minimized)"),
        `${label}: after the Home button no app window covers the home screen`
      ).toHaveCount(0);
      await expect
        .poll(() => page.url(), { message: `${label}: once home, the address must no longer carry style=retro` })
        .not.toContain("style=retro");

      await page.reload();
      await expect(page.locator(".os--modern"), `${label}: a reload after the Home button keeps Modern`).toBeVisible();
      await expect(page.locator(".os--retro"), `${label}: a reload after the Home button must not show Retro`).toHaveCount(0);
    });
  });
}
