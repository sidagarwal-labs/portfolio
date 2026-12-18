import { expect, test, type Locator, type Page } from "@playwright/test";

/* On a phone, browser Back from a full-screen app returns to the home screen in one step, even when Sid Search's
   frame added its own history entries, and one Back from a full-page view leaves the site. Frames share the tab's
   history, so a hidden or minimized frame must never swallow Back. Most cases run without the Navigation API. */

const foreground = ".os-win:not(.is-minimized)";
const robotSelector = '.os-win[data-app="robotvacuum"]';

/* Third-party requests are refused; the site itself is served locally. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
}

/* Starts from about:blank so that leaving the site is observable, then opens the phone home screen. */
async function openHome(page: Page, navigationApi: boolean) {
  await stubOutside(page);
  if (!navigationApi) await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined, configurable: true }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("about:blank");
  await page.goto("./");
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await expect(page.locator(foreground), "no window is open on the first screen").toHaveCount(0);
  if (!navigationApi) expect(await page.evaluate(() => (window as unknown as { navigation?: unknown }).navigation), "Navigation API is absent").toBeUndefined();
  return page.url();
}

const appButton = (page: Page, name: string) => page.locator(".os-home__grid").getByRole("button", { name, exact: true });

async function openApp(page: Page, name: string, id: string) {
  await appButton(page, name).tap();
  const win = page.locator(`.os-win[data-app="${id}"]`);
  await expect(win, `${name} window is open`).toBeVisible();
  await expect(page.locator(foreground), `only ${name} is in front`).toHaveCount(1);
  return win;
}

/* Adds `count` history entries from inside the Sid Search frame, the way an embedded page's own navigation would. */
async function pushFrameEntries(win: Locator, count: number, firstProbe = 0) {
  await expect(win.locator("iframe.os-frame")).toBeVisible();
  const frame = await (await win.locator("iframe.os-frame").elementHandle())!.contentFrame();
  await expect(frame!.locator("#se-query")).toBeVisible();
  for (let i = 0; i < count; i++) await frame!.evaluate((probe) => history.pushState({ probe }, "", location.href), firstProbe + i);
}

async function tapHome(page: Page, win: Locator) {
  await win.locator(".os-win__home").tap();
  await expect(page.locator(foreground), "Home minimizes every window").toHaveCount(0);
  await expect(page.locator(".os-home")).toBeVisible();
}

const back = (page: Page) => page.evaluate(() => history.back());

async function expectHomeAfterBack(page: Page, homeUrl: string) {
  await expect.poll(() => page.url(), { message: "one Back keeps the same site URL (it must not leave the site or stop in a frame entry)" }).toBe(homeUrl);
  await expect(page.locator(foreground), "one Back leaves no foreground window").toHaveCount(0);
  await expect(page.locator(".os-home"), "home is visible after one Back").toBeVisible();
  await expect(appButton(page, "Robot Vacuum"), "home is usable after one Back").toBeEnabled();
}

/* Samples the window every animation frame for `ms`: it must stay open and in front the whole time. */
function observeForeground(page: Page, selector: string, ms: number) {
  return page.evaluate(({ selector, ms }) => new Promise<string[]>((resolve) => {
    const problems = new Set<string>();
    const end = performance.now() + ms;
    const sample = () => {
      const el = document.querySelector(selector);
      if (!el) problems.add("window was removed");
      else if (el.classList.contains("is-minimized")) problems.add("window was minimized");
      if (performance.now() < end) requestAnimationFrame(sample);
      else resolve([...problems]);
    };
    sample();
  }), { selector, ms });
}

/* Home and the next app are tapped in the same task, so Home's in-flight work overlaps the next app opening. */
async function fastSwitch(page: Page, win: Locator) {
  const robot = await appButton(page, "Robot Vacuum").elementHandle();
  const homeButton = await win.locator(".os-win__home").elementHandle();
  await homeButton!.evaluate((home, target) => {
    (home as HTMLElement).click();
    queueMicrotask(() => (target as HTMLElement).click());
  }, robot);
}

async function chooseJournal(page: Page) {
  const settings = await openApp(page, "Settings", "settings");
  const views = settings.getByRole("list", { name: "Full-page views", exact: true });
  await views.scrollIntoViewIfNeeded();
  await views.getByRole("button", { name: "Journal", exact: true }).tap();
  await expect(page, "Journal is reached promptly").toHaveURL(/[?&]view=journal(&|$)/);
  await expect(page.locator(".os"), "Lab OS is replaced by Journal").toHaveCount(0);
  await expect(page.getByRole("button", { name: "View: Journal" }), "Journal is shown").toBeVisible();
}

const expectLeavesSite = (page: Page) => expect.poll(() => page.url(), { message: "one Back leaves the site" }).toBe("about:blank");

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`phone ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, isMobile: true, hasTouch: true });

    for (const entries of [2, 3]) {
      test(`without the Navigation API, a fast app switch after ${entries} frame entries still goes home in one Back`, async ({ page }) => {
        const homeUrl = await openHome(page, false);
        const search = await openApp(page, "Sid Search", "search");
        await pushFrameEntries(search, entries);
        await fastSwitch(page, search);
        await expect(page.locator(robotSelector), "Robot Vacuum opens after the fast switch").toBeVisible();
        expect(await observeForeground(page, robotSelector, 1000), "Robot Vacuum stays open while Home's events settle").toEqual([]);
        await expect(page.locator(foreground), "Robot Vacuum is the only window in front").toHaveCount(1);
        await back(page);
        await expectHomeAfterBack(page, homeUrl);
      });
    }

    test("without the Navigation API, reopening Sid Search then choosing Journal leaves the site in one Back", async ({ page }) => {
      const homeUrl = await openHome(page, false);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntries(search, 1);
      await tapHome(page, search);
      await openApp(page, "Robot Vacuum", "robotvacuum");
      await back(page);
      await expectHomeAfterBack(page, homeUrl);

      const again = await openApp(page, "Sid Search", "search");
      await pushFrameEntries(again, 1, 1);
      await tapHome(page, again);
      await chooseJournal(page);
      await back(page);
      await expectLeavesSite(page);
    });

    test("without the Navigation API, Journal chosen after frame history leaves the site in one Back", async ({ page }) => {
      await openHome(page, false);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntries(search, 2);
      await tapHome(page, search);
      await chooseJournal(page);
      await back(page);
      await expectLeavesSite(page);
    });

    test("with the Navigation API, one frame entry and a fast switch still go home in one Back", async ({ page }) => {
      const homeUrl = await openHome(page, true);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntries(search, 1);
      await fastSwitch(page, search);
      await expect(page.locator(robotSelector), "Robot Vacuum opens after the fast switch").toBeVisible();
      expect(await observeForeground(page, robotSelector, 1000), "Robot Vacuum stays open while Home's events settle").toEqual([]);
      await back(page);
      await expectHomeAfterBack(page, homeUrl);
    });

    test("opening Robot Vacuum directly then one Back returns home at the same URL", async ({ page }) => {
      const homeUrl = await openHome(page, false);
      await openApp(page, "Robot Vacuum", "robotvacuum");
      await back(page);
      await expectHomeAfterBack(page, homeUrl);
    });
  });
}
