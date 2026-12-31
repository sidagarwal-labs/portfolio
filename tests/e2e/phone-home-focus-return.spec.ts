import { expect, test, type Locator, type Page } from "@playwright/test";

/* Lab OS on a phone: a keyboard visitor opens an app from the home screen (a Project guide entry or an Apps icon) and
   comes back with the app bar's Home button, the app's Close button or browser Back. Keyboard focus must return to the
   control that opened the app, so the next Tab continues from there, and restoring it must not move the home scroll.
   Everything third-party is answered locally; activation is keyboard-only (focus + Enter), never a sleep. */

const phones = { large: { width: 390, height: 844 }, small: { width: 320, height: 640 } };

/* GitHub gets a stub page, everything else off the local preview server is refused. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    if (new URL(route.request().url()).hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    return route.abort();
  });
}

/* A fresh visit from "/"; Retro is chosen through its saved style, as other phone specs do. Reduced motion skips the intro. */
async function visitHome(page: Page, style?: "retro") {
  await stubOutside(page);
  if (style) await page.addInitScript((value) => localStorage.setItem("lab-os-style-v1", value), style);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  if (style) await expect(page.locator(".os.os--retro")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return home;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const guideEntry = (home: Locator, title: string) => home.getByRole("list", { name: "Project guide", exact: true }).getByRole("button", { name: new RegExp(`^${escapeRegExp(title)}\\b`) });
const appsIcon = (home: Locator, title: string) => home.getByRole("list", { name: "Apps", exact: true }).getByRole("button", { name: title, exact: true });

const openWindows = (page: Page) => page.locator(".os-win:not(.is-minimized)");
const homeScroll = (page: Page) => page.locator(".os-home").evaluate((el) => el.scrollTop);
const describeFocus = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return "none";
  return `${el.tagName}${el.className && typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).join(".")}` : ""}`;
});

/* Scroll the home to its end, then focus the control from the keyboard and activate it with Enter. */
async function openWithKeyboard(page: Page, control: Locator, appId: string) {
  expect(await control.count(), "the opening control exists once on the phone home").toBe(1);
  await page.locator(".os-home").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await control.focus();
  await expect(control, "the control takes keyboard focus before Enter").toBeFocused();
  const scrolled = await homeScroll(page);
  expect(scrolled, "fixture: the home is scrolled down before the app opens").toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  const win = page.locator(`.os-win[data-app="${appId}"]`);
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  await expect(page.locator(".os-home"), "the covered home is inert while the app shows").toHaveJSProperty("inert", true);
  return { win, scrolled };
}

async function expectHomeShown(page: Page, label: string) {
  await expect(openWindows(page), `${label}: no app window left on screen`).toHaveCount(0);
  await expect(page.locator(".os-home"), `${label}: the home is interactive again`).toHaveJSProperty("inert", false);
  await expect(page.locator(".os-home"), `${label}: phone home shown`).toBeVisible();
}

/* The defect: focus is left on <body>. Measured first, so the failure names where focus is, not a locator timeout. */
async function expectFocusReturnedTo(page: Page, control: Locator, label: string) {
  await expect.poll(() => describeFocus(page), { message: `${label}: focus must not be left on <body> after returning home` }).not.toBe("BODY");
  await expect(control, `${label}: focus returns to the control that opened the app (now on ${await describeFocus(page)})`).toBeFocused();
}

async function expectScrollKept(page: Page, before: number, label: string) {
  const after = await homeScroll(page);
  expect(Math.abs(after - before), `${label}: home scroll ${after}px vs ${before}px before opening`).toBeLessThanOrEqual(4);
}

const homeButton = (win: Locator) => win.locator(".os-win__bar").getByRole("button", { name: "Home", exact: true });
const closeButton = (win: Locator, title: string) => win.getByRole("button", { name: `Close ${title}`, exact: true });

test.describe("phone 390x844 focus return", () => {
  test.use({ viewport: phones.large, isMobile: true, hasTouch: true });

  test("Home button returns focus to the arXiv Search guide entry, and Tab continues to Robot Vacuum", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await homeButton(win).focus();
    await expect(homeButton(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Home button");
    await expectFocusReturnedTo(page, entry, "Home button");
    await expectScrollKept(page, scrolled, "Home button");
    await page.keyboard.press("Tab");
    await expect(guideEntry(home, "Robot Vacuum"), "Tab moves on to the next guide entry").toBeFocused();
  });

  test("browser Back returns focus to the arXiv Search guide entry", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await page.goBack();
    await expectHomeShown(page, "Back");
    await expectFocusReturnedTo(page, entry, "Back");
    await expectScrollKept(page, scrolled, "Back");
  });

  test("Home button returns focus to the Library icon in the Apps list", async ({ page }) => {
    const home = await visitHome(page);
    const icon = appsIcon(home, "Library");
    const { win, scrolled } = await openWithKeyboard(page, icon, "library");
    await homeButton(win).focus();
    await expect(homeButton(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Library, Home button");
    await expectFocusReturnedTo(page, icon, "Library, Home button");
    await expectScrollKept(page, scrolled, "Library, Home button");
  });

  test("Retro style: Home button returns focus to the arXiv Search guide entry, and Tab continues to Robot Vacuum", async ({ page }) => {
    const home = await visitHome(page, "retro");
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await homeButton(win).focus();
    await expect(homeButton(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Retro, Home button");
    await expectFocusReturnedTo(page, entry, "Retro, Home button");
    await expectScrollKept(page, scrolled, "Retro, Home button");
    await page.keyboard.press("Tab");
    await expect(guideEntry(home, "Robot Vacuum"), "Retro: Tab moves on to the next guide entry").toBeFocused();
  });

  /* Controls: these hold on the unfixed build and must keep holding. */
  test("control: opening arXiv Search by keyboard shows the app and makes the home unreachable while it covers it", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win } = await openWithKeyboard(page, entry, "arxiv");
    await expect(win.getByRole("tab", { name: "Overview" }), "arXiv shows its Overview tab").toBeVisible();
    await expect(homeButton(win)).toBeVisible();
    await entry.focus();
    await expect(entry, "a covered guide entry cannot take focus").not.toBeFocused();
    await expect(home).toHaveJSProperty("inert", true);
  });

  test("control: tapping Home still returns to the home screen with the project guide visible", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win } = await openWithKeyboard(page, entry, "arxiv");
    await homeButton(win).tap();
    await expectHomeShown(page, "tap Home");
    await entry.scrollIntoViewIfNeeded();
    await expect(home.getByRole("list", { name: "Project guide", exact: true })).toBeVisible();
    await expect(entry).toBeVisible();
    await expect(win, "the app window is minimized away").toHaveClass(/is-minimized/);
  });
});

test.describe("phone 320x640 focus return", () => {
  test.use({ viewport: phones.small, isMobile: true, hasTouch: true });

  test("Close button returns focus to the arXiv Search guide entry", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    const close = closeButton(win, "arXiv Search");
    await close.focus();
    await expect(close).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Close button");
    await expectFocusReturnedTo(page, entry, "Close button");
    await expectScrollKept(page, scrolled, "Close button");
  });

  test("browser Back returns focus to the arXiv Search guide entry without moving the scroll", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await page.goBack();
    await expectHomeShown(page, "Back");
    await expectFocusReturnedTo(page, entry, "Back");
    await expectScrollKept(page, scrolled, "Back");
  });

  test("Home button returns focus to the arXiv Search guide entry without moving the scroll", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await homeButton(win).focus();
    await expect(homeButton(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Home button");
    await expectFocusReturnedTo(page, entry, "Home button");
    await expectScrollKept(page, scrolled, "Home button");
  });

  test("Retro style: Close button returns focus to the arXiv Search guide entry", async ({ page }) => {
    const home = await visitHome(page, "retro");
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    const close = closeButton(win, "arXiv Search");
    await close.focus();
    await expect(close).toBeFocused();
    await page.keyboard.press("Enter");
    await expectHomeShown(page, "Retro, Close button");
    await expectFocusReturnedTo(page, entry, "Retro, Close button");
    await expectScrollKept(page, scrolled, "Retro, Close button");
  });

  test("control: the home screen keeps its scroll position after returning with a tap on Home", async ({ page }) => {
    const home = await visitHome(page);
    const entry = guideEntry(home, "arXiv Search");
    const { win, scrolled } = await openWithKeyboard(page, entry, "arxiv");
    await homeButton(win).tap();
    await expectHomeShown(page, "tap Home");
    await expectScrollKept(page, scrolled, "tap Home");
  });
});
