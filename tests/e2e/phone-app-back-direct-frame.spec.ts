import { expect, test, type Page } from "@playwright/test";

/* Phone visitor: an app opened from the Lab OS home grid covers the home screen, and ONE browser Back while that
   app is still open must return to the home screen at the original URL. That must also hold after the app's own
   same-origin iframe has added same-document history entries (history.pushState inside the frame), without the
   visitor tapping Home, Close or another app first. Afterwards the visitor is not trapped: another app opens, and
   one more Back closes it again, still on the site.
   Covered on the normal Navigation API path (390x844) and with the Navigation API removed (320x640). */

const searchWin = '.os-win[data-app="search"]';
const robotWin = '.os-win[data-app="robotvacuum"]';
const openWindows = ".os-win:not(.is-minimized)";

const paths = [
  { name: "390x844 with the Navigation API", width: 390, height: 844, navigationApi: true },
  { name: "320x640 without the Navigation API", width: 320, height: 640, navigationApi: false }
];

for (const { name, width, height, navigationApi } of paths) {
  test.describe(`phone ${name}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

    test.beforeEach(async ({ page, baseURL }) => {
      const site = new URL(baseURL!).origin;
      /* Third parties are refused; only the local site answers. */
      await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
      if (!navigationApi) {
        /* Before any page script (and in every frame) runs, so the site sees a browser without it. */
        await page.addInitScript(() => {
          /* The API is an accessor on Window.prototype; also shadow it on the instance in case deletion is refused. */
          delete (Window.prototype as unknown as { navigation?: unknown }).navigation;
          delete (window as unknown as { navigation?: unknown }).navigation;
          if (typeof (window as unknown as { navigation?: unknown }).navigation !== "undefined") {
            Object.defineProperty(window, "navigation", { value: undefined, configurable: true });
          }
        });
      }
    });

    /* A fresh visit to "/": returns the home URL the visitor started on. */
    async function visitHome(page: Page) {
      await page.goto("./");
      const home = page.locator(".os-home");
      await expect(home).toBeVisible();
      await expect(home.locator(".os-home__grid")).toBeVisible();
      const hasNavigationApi = await page.evaluate(() => typeof (window as unknown as { navigation?: unknown }).navigation !== "undefined");
      expect(hasNavigationApi, navigationApi ? "precondition: the Navigation API is present" : "precondition: the Navigation API is removed").toBe(navigationApi);
      return page.url();
    }

    async function openFromGrid(page: Page, label: string) {
      await page.locator(".os-home__grid").getByRole("button", { name: label, exact: true }).tap();
    }

    /* One top-level Back, the way the browser's Back control does it. */
    const pressBack = (page: Page) => page.evaluate(() => history.back());

    const homeIsInteractive = (page: Page) => page.evaluate(() => (document.querySelector(".os-home") as HTMLElement | null)?.inert === false);

    /* Sid Search is open and its frame has loaded; returns the frame so the test can push history inside it. */
    async function openSearch(page: Page) {
      await openFromGrid(page, "Sid Search");
      const win = page.locator(searchWin);
      await expect(win).toBeVisible();
      const iframe = win.locator("iframe.os-frame");
      await expect(iframe).toBeVisible();
      await expect(win.frameLocator("iframe.os-frame").locator("#se-query")).toBeVisible();
      const frame = await (await iframe.elementHandle())!.contentFrame();
      expect(frame, "the Sid Search iframe has a frame").not.toBeNull();
      return frame!;
    }

    /* The app's own frame adds same-document entries, as an app that uses history.pushState would. */
    async function pushFrameEntries(page: Page, frame: Awaited<ReturnType<typeof openSearch>>, count: number) {
      const before = await page.evaluate(() => history.length);
      await frame.evaluate((n) => {
        for (let i = 0; i < n; i++) history.pushState({ probe: i }, "", location.href);
      }, count);
      expect(await page.evaluate(() => history.length), `precondition: ${count} frame entries were added to the tab's history`).toBe(before + count);
    }

    /* After the one Back: the app is gone and the visitor sits on the usable home screen at the same URL. */
    async function expectBackAtHome(page: Page, homeUrl: string, label: string) {
      await expect(page, `${label}: still on the site at the original URL`).toHaveURL(homeUrl);
      await expect(page.locator(openWindows), `${label}: no app window is left open`).toHaveCount(0);
      await expect(page.locator(".os-home"), `${label}: the home screen is visible`).toBeVisible();
      await expect.poll(() => homeIsInteractive(page), { message: `${label}: the home screen is not inert` }).toBe(true);
    }

    /* Not trapped: another app opens by touch, and one more Back closes it, still on the site. */
    async function expectNotTrapped(page: Page, homeUrl: string) {
      await openFromGrid(page, "Robot Vacuum");
      await expect(page.locator(robotWin)).toBeVisible();
      await expect(page.locator(".os-home")).toHaveJSProperty("inert", true);
      await pressBack(page);
      await expectBackAtHome(page, homeUrl, "second Back");
      await expect(page.locator(robotWin).filter({ visible: true })).toHaveCount(0);
    }

    test("control: with no frame entries one Back from the open app returns to the home screen", async ({ page }) => {
      const homeUrl = await visitHome(page);
      await openSearch(page);
      await expect(page.locator(".os-home")).toHaveJSProperty("inert", true);

      await pressBack(page);
      await expectBackAtHome(page, homeUrl, "control Back");
    });

    for (const entries of [1, 2]) {
      test(`${entries} same-document entr${entries === 1 ? "y" : "ies"} added inside the app: one Back returns to the home screen, then the visitor can open and leave another app`, async ({ page }) => {
        const homeUrl = await visitHome(page);
        const frame = await openSearch(page);
        await expect(page.locator(".os-home")).toHaveJSProperty("inert", true);
        await pushFrameEntries(page, frame, entries);

        await pressBack(page);
        await expectBackAtHome(page, homeUrl, `Back after ${entries} frame entries`);

        await expectNotTrapped(page, homeUrl);
      });
    }
  });
}
