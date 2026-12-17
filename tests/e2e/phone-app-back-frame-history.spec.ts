import { expect, test, type Locator, type Page } from "@playwright/test";

/* Phone Lab OS: browser history is shared with iframes. When a frame inside an open app adds its own history entry
   and the visitor leaves the app with Home, Settings > Full-page views and Back must still behave. */

async function prepare(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home")).toBeVisible();
}

async function openFromGrid(page: Page, name: string, app: string) {
  await expect(page.locator(".os-home")).toBeVisible();
  await page.locator(".os-home__grid").getByRole("button", { name, exact: true }).tap();
  const win = page.locator(`.os-win[data-app="${app}"]`);
  await expect(win).toBeVisible();
  return win;
}

/* Sid Search embeds a same-origin frame. Once it has loaded, the frame pushes its own history entry, the way a framed
   page does when it changes its location. */
async function pushFrameEntry(win: Locator) {
  const frameElement = win.locator("iframe.os-frame");
  await expect(frameElement).toBeVisible();
  await expect(win.frameLocator("iframe.os-frame").locator("#root > *").first()).toBeAttached();
  const frame = await (await frameElement.elementHandle())!.contentFrame();
  expect(frame, "the Sid Search window has a loaded frame").not.toBeNull();
  await frame!.evaluate(() => history.pushState({ probe: 1 }, "", location.href));
}

/* Opens Sid Search, lets its frame add a history entry, then returns to the home screen with the Home button. */
async function leaveSearchAfterFrameEntry(page: Page) {
  const win = await openFromGrid(page, "Sid Search", "search");
  await pushFrameEntry(win);
  await win.getByRole("button", { name: "Home", exact: true }).tap();
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
  await expect(page.locator(".os-home")).toBeVisible();
}

/* The visitor's Back: a joint session history traversal. It can land on a frame's same-document entry, where the top
   page never navigates, so this does not wait for a navigation event; callers assert what the visitor sees. */
async function pressBack(page: Page) {
  await page.evaluate(() => history.back());
}

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}: history entries added by a frame`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("Settings still switches to the Journal view", async ({ page }) => {
      await prepare(page);
      await leaveSearchAfterFrameEntry(page);

      const settings = await openFromGrid(page, "Settings", "settings");
      const views = settings.getByRole("list", { name: "Full-page views", exact: true });
      await views.scrollIntoViewIfNeeded();
      await views.getByRole("button", { name: "Journal", exact: true }).tap();

      await expect(page).toHaveURL(/[?&]view=journal(&|$)/);
      await expect(page.getByRole("button", { name: /^View: Journal$/ })).toBeVisible();
      await expect(page.locator(".os-win")).toHaveCount(0);
    });

    test("Back from the next app returns to the home screen and stays on the site", async ({ page }) => {
      await prepare(page);
      const homeUrl = page.url();
      await leaveSearchAfterFrameEntry(page);

      await openFromGrid(page, "Robot Vacuum", "robotvacuum");
      await pressBack(page);

      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(page).toHaveURL(homeUrl);
      await expect(page.locator(".os-home__grid").getByRole("button", { name: "Robot Vacuum", exact: true })).toBeVisible();
    });

    test("the visitor is not trapped afterwards: apps still open and Home still works", async ({ page }) => {
      await prepare(page);
      const homeUrl = page.url();
      await leaveSearchAfterFrameEntry(page);

      await openFromGrid(page, "Robot Vacuum", "robotvacuum");
      await pressBack(page);
      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      await expect(page).toHaveURL(homeUrl);

      const again = await openFromGrid(page, "Robot Vacuum", "robotvacuum");
      await again.getByRole("button", { name: "Home", exact: true }).tap();
      await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
      await expect(page.locator(".os-home")).toBeVisible();
      await expect(page).toHaveURL(homeUrl);
    });
  });
}
