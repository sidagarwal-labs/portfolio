import { expect, test, type Locator, type Page } from "@playwright/test";

/* Lab OS phone home: a keyboard visitor who leaves the home screen for a full-screen app or folder window, then comes
   back (the app bar's "Home", the window's "Close <title>", or browser Back), must land on the home-screen control they
   left from. The home must not scroll away from where it was, focus must not be dropped on <body>, and it must never be
   handed to an unrelated home control that did not open this return.

   Every activation is keyboard-only: locator.focus() then Enter. Third-party hosts are answered locally. */

const guideTitle = (title: string) => new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
const retroKey = "lab-os-style-v1";

async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    if (new URL(route.request().url()).hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    return route.abort();
  });
}

/* window.open is recorded and answered with no popup, so an external-link guide entry can be pressed without leaving. */
async function stubWindowOpen(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = calls;
    window.open = (url?: string | URL) => {
      calls.push(String(url));
      return null;
    };
  });
}

async function visitPhoneHome(page: Page, options: { retro?: boolean; stubOpen?: boolean } = {}) {
  await stubOutside(page);
  if (options.stubOpen) await stubWindowOpen(page);
  if (options.retro) await page.addInitScript((key) => localStorage.setItem(key, "retro"), retroKey);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return home;
}

const describeFocus = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return "BODY";
    const name = el.getAttribute("aria-label") || (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${el.tagName}:${name}`;
  });

const homeScroll = (home: Locator) => home.evaluate((el) => el.scrollTop);
const statusButton = (home: Locator, name: string) => home.getByRole("group", { name: "Market, space and AI status", exact: true }).getByRole("button", { name, exact: true });
const guideEntry = (home: Locator, title: string) => home.getByRole("list", { name: "Project guide", exact: true }).getByRole("button", { name: guideTitle(title) });
const appsButton = (home: Locator, name: string) => home.getByRole("list", { name: "Apps", exact: true }).getByRole("button", { name, exact: true });
const shown = (page: Page, app: string) => page.locator(`.os-win[data-app="${app}"]:not(.is-minimized)`);

/* Keyboard-focus a home control, remember how far the home is scrolled, press Enter. Returns that scroll position. */
async function leaveFrom(page: Page, home: Locator, opener: Locator, label: string) {
  await opener.focus();
  await expect(opener, `${label}: the opener takes keyboard focus`).toBeFocused();
  const before = await homeScroll(home);
  await page.keyboard.press("Enter");
  return before;
}

async function expectCovered(page: Page, home: Locator, app: string) {
  await expect(shown(page, app), `the ${app} window is on screen`).toBeVisible();
  await expect(home, "the home is inert while covered").toHaveJSProperty("inert", true);
}

async function expectHomeUncovered(page: Page, home: Locator) {
  await expect(page.locator(".os-win:not(.is-minimized)"), "no window left on screen").toHaveCount(0);
  await expect(home, "the home is usable again").toHaveJSProperty("inert", false);
}

/* Focus is back on the control the visitor left from: not <body>, exactly that control, and the home did not scroll. */
async function expectFocusReturned(page: Page, home: Locator, opener: Locator, before: number, label: string) {
  await expect.poll(() => describeFocus(page), { message: `${label}: keyboard focus is not dropped on <body>` }).not.toBe("BODY");
  await expect(opener, `${label}: focus returns to the control that opened the window`).toBeFocused();
  const after = await homeScroll(home);
  expect(Math.abs(after - before), `${label}: home scrollTop ${after} stays within 4px of ${before}`).toBeLessThanOrEqual(4);
}

test.describe("phone 390x844 status-strip openers", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  const signals = [
    { name: "Open Markets", app: "markets" },
    { name: "Open Launch Tracker", app: "launches" },
    { name: "Open AI Leaderboards", app: "leaderboards" }
  ];

  for (const { name, app } of signals) {
    test(`Home button after "${name}" returns focus to "${name}"`, async ({ page }) => {
      const home = await visitPhoneHome(page);
      const opener = statusButton(home, name);
      expect(await opener.count(), `one "${name}" button on the phone home`).toBe(1);
      const before = await leaveFrom(page, home, opener, name);
      await expectCovered(page, home, app);

      const homeButton = page.locator(`.os-win[data-app="${app}"] .os-win__bar`).getByRole("button", { name: "Home", exact: true });
      await homeButton.focus();
      await expect(homeButton, "the app bar Home button takes keyboard focus").toBeFocused();
      await page.keyboard.press("Enter");

      await expectHomeUncovered(page, home);
      await expectFocusReturned(page, home, opener, before, `Home after ${name}`);
    });
  }

  test("a stale external-link guide entry does not win over the later Open Markets opener", async ({ page }) => {
    const home = await visitPhoneHome(page, { stubOpen: true });
    const nvdocs = guideEntry(home, "NVDocs RAG");
    expect(await nvdocs.count(), "one NVDocs RAG guide entry").toBe(1);

    /* Control for the fixture: Enter on the NVDocs entry runs window.open once and covers nothing. */
    await nvdocs.focus();
    await expect(nvdocs, "the NVDocs RAG entry takes keyboard focus").toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length), { message: "Enter on NVDocs RAG called window.open once" }).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened[0]), "it opens the repository").toContain("github.com");
    await expect(page.locator(".os-win:not(.is-minimized)"), "an external link covers nothing").toHaveCount(0);
    await expect(home, "the home stays usable after an external link").toHaveJSProperty("inert", false);

    const opener = statusButton(home, "Open Markets");
    const before = await leaveFrom(page, home, opener, "Open Markets after NVDocs RAG");
    await expectCovered(page, home, "markets");

    const homeButton = page.locator('.os-win[data-app="markets"] .os-win__bar').getByRole("button", { name: "Home", exact: true });
    await homeButton.focus();
    await expect(homeButton).toBeFocused();
    await page.keyboard.press("Enter");

    await expectHomeUncovered(page, home);
    await expect.poll(() => describeFocus(page), { message: "keyboard focus is not dropped on <body>" }).not.toBe("BODY");
    await expect(opener, "focus returns to Open Markets, the control that opened this window").toBeFocused();
    await expect(nvdocs, "focus is not handed to the earlier NVDocs RAG entry").not.toBeFocused();
    const after = await homeScroll(home);
    expect(Math.abs(after - before), `home scrollTop ${after} stays within 4px of ${before}`).toBeLessThanOrEqual(4);
  });

  test("control: opening Open Markets from the home shows the markets window and makes the home inert", async ({ page }) => {
    const home = await visitPhoneHome(page);
    await expect(home, "the home is usable before anything opens").toHaveJSProperty("inert", false);
    await leaveFrom(page, home, statusButton(home, "Open Markets"), "Open Markets");
    await expectCovered(page, home, "markets");
    await expect(page.locator('.os-win[data-app="markets"] .os-win__bar').getByRole("button", { name: "Home", exact: true }), "the covering window offers Home").toBeVisible();
  });

  test("Close of the Projects folder window returns focus to the Projects Apps button", async ({ page }) => {
    const home = await visitPhoneHome(page);
    const opener = appsButton(home, "Projects");
    expect(await opener.count(), "one Projects button in the Apps list").toBe(1);
    const before = await leaveFrom(page, home, opener, "Projects");
    const folder = shown(page, "projects");
    await expect(folder, "the Projects folder window is on screen").toBeVisible();
    await expect(home, "the home is inert while the folder covers it").toHaveJSProperty("inert", true);

    const close = folder.locator(".os-win__bar").getByRole("button", { name: /^Close/ });
    await close.focus();
    await expect(close, "the folder's Close button takes keyboard focus").toBeFocused();
    await page.keyboard.press("Enter");

    await expect(folder, "the folder window is closed").toHaveCount(0);
    await expectHomeUncovered(page, home);
    await expectFocusReturned(page, home, opener, before, "Close Projects");
  });
});

test.describe("phone 320x640 folder path", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("Home from Reader opened inside the Projects folder returns focus to the Projects Apps button", async ({ page }) => {
    const home = await visitPhoneHome(page);
    const opener = appsButton(home, "Projects");
    const before = await leaveFrom(page, home, opener, "Projects");
    const folder = shown(page, "projects");
    await expect(folder, "the Projects folder window is on screen").toBeVisible();

    const reader = folder.getByRole("button", { name: "Reader", exact: true });
    expect(await reader.count(), "the folder lists Reader").toBe(1);
    await reader.focus();
    await expect(reader, "Reader takes keyboard focus inside the folder").toBeFocused();
    await page.keyboard.press("Enter");
    await expectCovered(page, home, "reader");

    const homeButton = page.locator('.os-win[data-app="reader"] .os-win__bar').getByRole("button", { name: "Home", exact: true });
    await homeButton.focus();
    await expect(homeButton, "the Reader Home button takes keyboard focus").toBeFocused();
    await page.keyboard.press("Enter");

    await expectHomeUncovered(page, home);
    await expectFocusReturned(page, home, opener, before, "Home from Reader inside Projects");
  });
});

test.describe("phone 390x844 Retro browser Back", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("Back from arXiv Search opened from its guide entry returns focus to that entry", async ({ page }) => {
    const home = await visitPhoneHome(page, { retro: true });
    await expect(page.locator(".os.os--retro"), "Retro style is on").toBeVisible();
    const entry = guideEntry(home, "arXiv Search");
    expect(await entry.count(), "one arXiv Search guide entry").toBe(1);
    const before = await leaveFrom(page, home, entry, "arXiv Search guide entry");
    await expectCovered(page, home, "arxiv");

    await page.goBack();

    await expectHomeUncovered(page, home);
    await expectFocusReturned(page, home, entry, before, "Back from arXiv Search");
  });
});

test.describe("desktop 1440x900 control", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("control: Library opens from its desktop icon and closes with Close Library by keyboard, with no phone home", async ({ page }) => {
    await stubOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./?view=os");
    const icon = page.locator(".os-icons").getByRole("button", { name: "Library", exact: true });
    await expect(icon, "the Library desktop icon").toBeVisible();
    await expect(page.locator(".os-home"), "the desktop has no phone home").toHaveCount(0);

    await icon.focus();
    await expect(icon).toBeFocused();
    await page.keyboard.press("Enter");
    const library = page.locator('.os-win[data-app="library"]:not(.is-minimized)');
    await expect(library, "the Library window opens").toBeVisible();

    const close = library.getByRole("button", { name: "Close Library", exact: true });
    await close.focus();
    await expect(close, "Close Library takes keyboard focus").toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.locator('.os-win[data-app="library"]'), "the Library window is gone").toHaveCount(0);
    await expect(page.locator(".os-home"), "closing a desktop window never creates a phone home").toHaveCount(0);
  });
});
