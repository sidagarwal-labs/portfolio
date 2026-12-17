import { expect, test, type Locator, type Page } from "@playwright/test";

/* Lab OS on a phone: the browser Back button (phone back gesture) must step from an open app to the phone home
   screen instead of leaving the portfolio, and leaving the app with its own Home or close button must not leave a
   stale entry behind. Playwright pages start at about:blank, so "leaving the site" is observable as that URL. */

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

const apps = [
  { id: "robotvacuum", title: "Robot Vacuum" },
  { id: "arxiv", title: "arXiv Search" },
  { id: "search", title: "Sid Search" }
];
const [robot, arxiv, search] = apps;

/* Every third-party request is answered locally; only the local preview server is reachable. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
}

async function visitHome(page: Page) {
  await stubOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home")).toBeVisible();
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
  return page.url();
}

async function openApp(page: Page, app: { id: string; title: string }) {
  await page.locator(".os-home__grid").getByRole("button", { name: app.title, exact: true }).tap();
  const win = page.locator(`.os-win[data-app="${app.id}"]`);
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  /* The Sid Search frame navigates itself (with replace semantics); wait until it has settled. */
  if (app.id === "search") await expect(page.frameLocator(`.os-win[data-app="search"] iframe`).locator("#se-query")).toBeVisible();
  return win;
}

async function expectHomeScreen(page: Page, siteUrl: string, label: string) {
  await expect(page, `${label}: still on the portfolio`).toHaveURL(siteUrl);
  await expect(page.locator(".os-home"), `${label}: phone home screen shown`).toBeVisible();
  await expect(page.locator(".os-win:not(.is-minimized)"), `${label}: no app window left on screen`).toHaveCount(0);
}

async function expectLeftSite(page: Page, label: string) {
  await expect(page, `${label}: Back leaves the site`).toHaveURL("about:blank");
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const app of apps) {
      test(`Back from ${app.title} returns to the phone home screen`, async ({ page }) => {
        const siteUrl = await visitHome(page);
        await openApp(page, app);
        await page.goBack();
        await expectHomeScreen(page, siteUrl, `${app.title} then Back`);
      });
    }

    test("Home button then Back leaves the site, with no stale entry from the app", async ({ page }) => {
      const siteUrl = await visitHome(page);
      const win = await openApp(page, arxiv);
      await win.getByRole("button", { name: "Home" }).tap();
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      await expect(page).toHaveURL(siteUrl);
      await page.goBack();
      await expectLeftSite(page, "after Home");
    });

    test("close button then Back leaves the site, with no stale entry from the app", async ({ page }) => {
      const siteUrl = await visitHome(page);
      const win = await openApp(page, robot);
      await win.getByRole("button", { name: "Close Robot Vacuum", exact: true }).tap();
      await expectHomeScreen(page, siteUrl, "after close");
      await page.goBack();
      await expectLeftSite(page, "after close");
    });

    test("app A, Home, app B: Back shows the home screen, one more Back leaves the site", async ({ page }) => {
      const siteUrl = await visitHome(page);
      const first = await openApp(page, arxiv);
      await first.getByRole("button", { name: "Home" }).tap();
      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      await openApp(page, robot);
      await page.goBack();
      await expectHomeScreen(page, siteUrl, "app B then Back");
      await page.goBack();
      await expectLeftSite(page, "second Back");
    });

    test("reloading with an app open shows the home screen at the site root", async ({ page }) => {
      await visitHome(page);
      await openApp(page, robot);
      await page.reload();
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe("/");
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("opening a window from a desktop icon does not add a history entry", async ({ page }) => {
    await stubOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./?view=os");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    const before = await page.evaluate(() => history.length);
    const url = page.url();
    await page.locator(".os-icons").getByRole("button", { name: robot.title, exact: true }).click();
    const win: Locator = page.locator(`.os-win[data-app="${robot.id}"]`);
    await expect(win).toHaveClass(/is-active/);
    expect(await page.evaluate(() => history.length)).toBe(before);
    expect(page.url()).toBe(url);
  });
});
