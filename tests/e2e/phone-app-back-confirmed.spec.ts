import { expect, test, type Locator, type Page } from "@playwright/test";

/* Lab OS on a phone: the browser's Back button must close an open app and, from the home screen, leave the site
   after a bounded number of Backs. The browser history is shared with iframes (Sid Search embeds the site), so some
   tests add a history entry from inside the frame, as a framed page could. A Playwright page starts on about:blank,
   so "left the site" means the page URL is about:blank. Desktop must never add history entries. */

type Probe = { __navs?: number };

/* Third-party requests are refused; only the local server answers. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
}

/* Every document (top page and frames) counts its popstate events, so a Back that a frame absorbs is observable. */
async function countTraversals(page: Page) {
  await page.addInitScript(() => {
    const probe = window as unknown as Probe;
    probe.__navs = 0;
    window.addEventListener("popstate", () => { probe.__navs = (probe.__navs ?? 0) + 1; });
  });
}

/* A first phone visit from "/"; resolves to the home URL a visitor starts from. */
async function startPhone(page: Page) {
  await stubOutside(page);
  await countTraversals(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator(".os-home")).toBeVisible();
  await expect(page.locator(".os-home__grid")).toBeVisible();
  return page.url();
}

const appWindow = (page: Page, id: string) => page.locator(`.os-win[data-app="${id}"]`);
const shownWindows = (page: Page) => page.locator(".os-win:not(.is-minimized)");
const homeButton = (win: Locator) => win.getByRole("button", { name: "Home", exact: true });

async function openApp(page: Page, name: string, id: string) {
  await page.locator(".os-home__grid").getByRole("button", { name, exact: true }).tap();
  const win = appWindow(page, id);
  await expect(win, `${name} opens full screen`).toBeVisible();
  await expect(win, `${name} is not minimized`).not.toHaveClass(/is-minimized/);
  return win;
}

/* Adds a history entry from inside Sid Search's frame. */
async function pushFrameEntry(page: Page) {
  const win = appWindow(page, "search");
  await expect(win.frameLocator("iframe.os-frame").locator("#root > *").first()).toBeAttached();
  const handle = await win.locator("iframe.os-frame").elementHandle();
  const frame = await handle!.contentFrame();
  expect(frame, "Sid Search's frame is available").not.toBeNull();
  await frame!.evaluate(() => history.pushState({ probe: 1 }, "", location.href));
}

/* A snapshot that changes when the page navigates, any document sees a traversal, or an app opens or closes. */
async function signature(page: Page) {
  if (page.url() === "about:blank") return "left";
  try {
    const counts = await Promise.all(page.frames().map((frame) => frame.evaluate(() => (window as unknown as Probe).__navs ?? 0)));
    const open = await shownWindows(page).count();
    return `${page.url()}|${counts.join(",")}|${open}`;
  } catch {
    return "busy";
  }
}

/* Presses the browser's Back through the page: a frame may absorb a step, so it waits for any visible effect, and then
   for the page to be quiet, instead of assuming that the top page navigates. */
async function back(page: Page) {
  const before = await signature(page);
  await page.evaluate(() => { history.back(); });
  const effectDeadline = Date.now() + 1500;
  while (Date.now() < effectDeadline && (await signature(page)) === before) await page.waitForTimeout(25);
  let last = await signature(page);
  let quiet = 0;
  const quietDeadline = Date.now() + 1500;
  while (quiet < 4 && Date.now() < quietDeadline) {
    await page.waitForTimeout(25);
    const now = await signature(page);
    if (now === last) quiet++;
    else { quiet = 0; last = now; }
  }
}

/* The visitor is on the phone home screen of the site, with no app shown. */
async function expectHomeScreen(page: Page, home: string, label: string) {
  await expect(page, `${label}: the visitor stays on the site, at the home URL`).toHaveURL(home);
  await expect(shownWindows(page), `${label}: no app window is shown`).toHaveCount(0);
  await expect(page.locator(".os-home"), `${label}: the home screen is visible`).toBeVisible();
}

/* From the home screen, Back leaves the site within maxBacks, never showing an app and never leaving the home URL
   before the final step. */
async function leaveFromHome(page: Page, home: string, maxBacks: number, label: string) {
  let backs = 0;
  while (page.url() !== "about:blank" && backs < maxBacks) {
    await back(page);
    backs++;
    if (page.url() === "about:blank") break;
    await expectHomeScreen(page, home, `${label}, after Back ${backs}`);
  }
  await expect.poll(() => page.url(), { message: `${label}: the visitor left the site within ${maxBacks} Back(s) (used ${backs})` }).toBe("about:blank");
}

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("opening different apps and pressing Back three times leaves no entries behind", async ({ page }) => {
      const home = await startPhone(page);
      for (const [name, id] of [["Robot Vacuum", "robotvacuum"], ["arXiv Search", "arxiv"], ["Settings", "settings"]]) {
        await openApp(page, name, id);
        await back(page);
        await expectHomeScreen(page, home, `Back from ${name}`);
      }
      await back(page);
      await expect(page, "after three open/Back cycles, one more Back leaves the site").toHaveURL("about:blank");
    });

    test("opening an app, Home and another app at once still takes one Back to Home and one more to leave", async ({ page }) => {
      const home = await startPhone(page);
      const first = await openApp(page, "Robot Vacuum", "robotvacuum");
      await homeButton(first).tap();
      await page.locator(".os-home__grid").getByRole("button", { name: "arXiv Search", exact: true }).tap();
      await expect(appWindow(page, "arxiv"), "arXiv Search opens right after Home").not.toHaveClass(/is-minimized/);

      await back(page);
      await expectHomeScreen(page, home, "Back from arXiv Search after a quick Home");
      await back(page);
      await expect(page, "one more Back leaves the site").toHaveURL("about:blank");
    });

    test("an app opened after a reload still takes one Back to Home and one more to leave", async ({ page }) => {
      const home = await startPhone(page);
      const first = await openApp(page, "Robot Vacuum", "robotvacuum");
      await homeButton(first).tap();
      await page.reload();
      await expect(page.locator(".os-home")).toBeVisible();
      await openApp(page, "arXiv Search", "arxiv");

      await back(page);
      await expectHomeScreen(page, home, "Back from an app opened after a reload");
      await back(page);
      await expect(page, "one more Back leaves the site").toHaveURL("about:blank");
    });

    test("after a frame adds its own entry and Home is pressed, Back from Home leaves within two steps without showing an app", async ({ page }) => {
      const home = await startPhone(page);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntry(page);
      await homeButton(search).tap();
      await expect(search, "Sid Search is minimized by Home").toHaveClass(/is-minimized/);
      await expectHomeScreen(page, home, "Home after a frame entry");

      await leaveFromHome(page, home, 2, "Back from Home after a frame entry");
    });

    test("after a frame entry, Home and Robot Vacuum, Back shows Home and the visitor then leaves within two steps", async ({ page }) => {
      const home = await startPhone(page);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntry(page);
      await homeButton(search).tap();
      await openApp(page, "Robot Vacuum", "robotvacuum");

      await back(page);
      await expectHomeScreen(page, home, "Back from Robot Vacuum after a frame entry");
      await leaveFromHome(page, home, 2, "Back from Home after a frame entry and Robot Vacuum");
    });

    test("closing Sid Search after a frame entry leaves Back behaving normally for the next app", async ({ page }) => {
      const home = await startPhone(page);
      const search = await openApp(page, "Sid Search", "search");
      await pushFrameEntry(page);
      await search.getByRole("button", { name: "Close Sid Search", exact: true }).tap();
      await expect(search, "Sid Search is closed").toHaveCount(0);
      await expectHomeScreen(page, home, "After closing Sid Search");

      await openApp(page, "Robot Vacuum", "robotvacuum");
      await back(page);
      await expectHomeScreen(page, home, "Back from Robot Vacuum after closing Sid Search");
      await leaveFromHome(page, home, 2, "Back from Home after closing Sid Search");
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function startDesktop(page: Page) {
    await stubOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./?view=os");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    await expect(page.locator(".os-icons")).toBeVisible();
    return page.evaluate(() => history.length);
  }

  test("opening and closing a window adds no history entry", async ({ page }) => {
    const start = await startDesktop(page);
    await page.locator(".os-icons").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
    const win = appWindow(page, "robotvacuum");
    await expect(win).toBeVisible();
    expect(await page.evaluate(() => history.length), "opening a desktop window must not add a history entry").toBeLessThanOrEqual(start);

    await win.getByRole("button", { name: "Close Robot Vacuum", exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(await page.evaluate(() => history.length), "closing a desktop window must not add a history entry").toBeLessThanOrEqual(start);
  });

  test("switching to a full-page view from Settings does not grow the history", async ({ page }) => {
    const start = await startDesktop(page);
    await page.getByRole("button", { name: "Open Settings" }).click();
    const settings = appWindow(page, "settings");
    await expect(settings).toBeVisible();
    expect(await page.evaluate(() => history.length), "opening Settings must not add a history entry").toBeLessThanOrEqual(start);

    await settings.getByRole("list", { name: "Full-page views", exact: true }).getByRole("button", { name: "Journal", exact: true }).click();
    await expect(page).toHaveURL(/\?view=journal$/);
    await expect(page.getByRole("button", { name: "View: Journal" })).toBeVisible();
    expect(await page.evaluate(() => history.length), "switching the full-page view may replace, never add, a history entry").toBeLessThanOrEqual(start);
  });
});
