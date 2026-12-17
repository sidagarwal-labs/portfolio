import { expect, test, type Locator, type Page } from "@playwright/test";

/* Phone visitor, normal Chromium (Navigation API present): Sid Search is opened, its same-origin frame adds a
   same-document history entry, one Back returns to the home screen, Sid Search is reopened from the home grid, its
   frame adds an entry again, and ONE more Back must again return to a usable home screen (not leave Sid Search in
   front over an inert launcher). Afterwards another app opens and one Back closes it, still on the site. */

const searchWin = '.os-win[data-app="search"]';
const robotWin = '.os-win[data-app="robotvacuum"]';
const foreground = ".os-win:not(.is-minimized)";

type Entry = { name: string; push: (frame: import("@playwright/test").Frame) => Promise<void> };

/* The ways a frame adds a same-document entry; each is a real entry in the tab's joint history. */
const entries: Entry[] = [
  { name: "pushState with a new state", push: (frame) => frame.evaluate(() => history.pushState({ probe: 2 }, "", location.href)) },
  { name: "pushState to a hash", push: (frame) => frame.evaluate(() => history.pushState({}, "", location.href.split("#")[0] + "#p2")) },
  { name: "a changed location.hash", push: (frame) => frame.evaluate(() => { location.hash = "#probe"; }) }
];

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

    test.beforeEach(async ({ page, baseURL }) => {
      const site = new URL(baseURL!).origin;
      /* Third parties are refused; only the local site answers. */
      await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
    });

    /* Starts from about:blank so leaving the site is observable. */
    async function visitHome(page: Page) {
      await page.goto("about:blank");
      await page.goto("./");
      await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
      await expect(page.locator(foreground), "no window is open on the first screen").toHaveCount(0);
      expect(await page.evaluate(() => typeof (window as unknown as { navigation?: unknown }).navigation), "precondition: the Navigation API is present").toBe("object");
      return page.url();
    }

    const appButton = (page: Page, name: string) => page.locator(".os-home__grid").getByRole("button", { name, exact: true });
    const homeInert = (page: Page) => page.evaluate(() => (document.querySelector(".os-home") as HTMLElement | null)?.inert);
    const historyLength = (page: Page) => page.evaluate(() => history.length);
    const pressBack = (page: Page) => page.evaluate(() => history.back());

    /* Taps Sid Search's home icon and waits until its frame shows the search box; returns the live frame. */
    async function openSearch(page: Page) {
      await appButton(page, "Sid Search").tap();
      const win: Locator = page.locator(searchWin);
      await expect(win, "Sid Search is open").toBeVisible();
      await expect(page.locator(foreground), "only Sid Search is in front").toHaveCount(1);
      await expect.poll(() => homeInert(page), { message: "the home screen is inert while Sid Search covers it" }).toBe(true);
      await expect(page.frameLocator(`${searchWin} iframe.os-frame`).locator("#se-query"), "Sid Search's frame shows its search box").toBeVisible();
      const handle = await win.locator("iframe.os-frame").elementHandle();
      const frame = await handle!.contentFrame();
      expect(frame, "the Sid Search iframe has a frame").not.toBeNull();
      return frame!;
    }

    /* Adds one same-document entry from inside the frame and checks that the TOP-LEVEL history grew. */
    async function pushOne(page: Page, frame: Awaited<ReturnType<typeof openSearch>>, entry: Entry, label: string) {
      const before = await historyLength(page);
      await entry.push(frame);
      await expect.poll(() => historyLength(page), { message: `precondition (${label}): the frame's entry is in the tab's history` }).toBeGreaterThan(before);
    }

    async function expectUsableHome(page: Page, homeUrl: string, label: string) {
      await expect(page, `${label}: still on the site at the original URL`).toHaveURL(homeUrl);
      await expect(page.locator(searchWin).filter({ visible: true }), `${label}: Sid Search is not in front`).toHaveCount(0);
      await expect(page.locator(foreground), `${label}: no app window is in front`).toHaveCount(0);
      await expect(page.locator(".os-home"), `${label}: the home screen is visible`).toBeVisible();
      await expect.poll(() => homeInert(page), { message: `${label}: the launcher is not inert`, timeout: 5000 }).toBe(false);
      await expect(appButton(page, "Robot Vacuum"), `${label}: the launcher is usable`).toBeEnabled();
    }

    /* Another app opens by touch and one Back closes it, still on the site, without an extra entry beyond its own. */
    async function expectAnotherAppOpensAndCloses(page: Page, homeUrl: string, label: string) {
      const lengthBefore = await historyLength(page);
      await appButton(page, "Robot Vacuum").tap();
      await expect(page.locator(robotWin), `${label}: Robot Vacuum opens`).toBeVisible();
      await expect.poll(() => homeInert(page), { message: `${label}: the home screen is inert behind Robot Vacuum` }).toBe(true);
      await pressBack(page);
      await expectUsableHome(page, homeUrl, `${label}: after closing Robot Vacuum`);
      expect(new URL(page.url()).origin, `${label}: still on the site's origin`).toBe(new URL(homeUrl).origin);
      expect(await historyLength(page), `${label}: opening one app added at most one history entry`).toBeLessThanOrEqual(lengthBefore + 1);
    }

    test("control: one frame entry, then Back, then reopening Sid Search and Back with no new frame entry, each return to a usable home", async ({ page }) => {
      const homeUrl = await visitHome(page);
      const first = await openSearch(page);
      await pushOne(page, first, entries[0], "first visit");
      await pressBack(page);
      await expectUsableHome(page, homeUrl, "first Back");

      await openSearch(page);
      await pressBack(page);
      await expectUsableHome(page, homeUrl, "Back from the reopened Sid Search without frame entries");
    });

    for (const entry of entries) {
      test(`Back after reopening Sid Search and adding one frame entry (${entry.name}) returns to a usable home screen`, async ({ page }) => {
        const homeUrl = await visitHome(page);

        const first = await openSearch(page);
        await pushOne(page, first, { name: "first probe", push: (frame) => frame.evaluate(() => history.pushState({ probe: 1 }, "", location.href)) }, "first visit");
        await pressBack(page);
        await expectUsableHome(page, homeUrl, "Back from the first visit");

        /* The same Sid Search is now minimized; its home icon opens it again. */
        const again = await openSearch(page);
        await pushOne(page, again, entry, "reopened visit");
        await pressBack(page);
        await expectUsableHome(page, homeUrl, `Back from the reopened visit after ${entry.name}`);

        await expectAnotherAppOpensAndCloses(page, homeUrl, "after the reopened Sid Search");

        /* No stale entries: the next Back leaves the site. */
        await pressBack(page);
        await expect.poll(() => page.url(), { message: "one more Back leaves the site" }).toBe("about:blank");
      });
    }

    test("opening and leaving Sid Search three times, with a frame entry on every visit, needs one Back per visit", async ({ page }) => {
      const homeUrl = await visitHome(page);
      for (const visit of [1, 2, 3]) {
        const frame = await openSearch(page);
        await pushOne(page, frame, { name: `probe ${visit}`, push: (target) => target.evaluate((probe) => history.pushState({ probe }, "", location.href), visit) }, `visit ${visit}`);
        await pressBack(page);
        await expectUsableHome(page, homeUrl, `Back from visit ${visit}`);
      }
    });
  });
}
