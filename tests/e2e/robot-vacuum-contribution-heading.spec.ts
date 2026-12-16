import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/* Robot Vacuum, Status tab: the contribution block labelled "What I built" (Sid's sentence "Then I built my own app
   for it...") must be a real heading that screen-reader users can reach by heading navigation.
   - It is an <h3> (the Status panel's sections use h3; the Build log panel title is h2), visible on the default
     Status tab without switching tabs.
   - It labels a region that contains the authored sentence.
   - The sentence is on screen on a first phone visit (390x844 and 320x640) from `/`, with no saved state.
   - The heading belongs to the Status tab only.
   The status snapshot is the shipped fixture, served locally; third-party requests are refused and the clock is fixed. */

const snapshot = JSON.parse(readFileSync(new URL("../../public/robot-vacuum/status.json", import.meta.url), "utf8"));
const statusRoute = "**/robot-vacuum/status.json";
const robotWin = '.os-win[data-app="robotvacuum"]';
const label = "What I built";
const sentence = "Then I built my own app for it";

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.route(statusRoute, (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-11-15T17:09:00Z"));
});

async function openDesktop(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os");
  await page.getByRole("button", { name: "Show desktop", exact: true }).click();
  await page.locator(".os-icons").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
  const win = page.locator(robotWin);
  await expect(win).toHaveClass(/is-active/);
  return win;
}

/* A first visit from `/` on a phone: no saved settings or layout, the app opened by tapping its home-screen icon. */
async function openPhone(page: Page) {
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  const icon = home.getByRole("button", { name: "Robot Vacuum", exact: true });
  await icon.scrollIntoViewIfNeeded();
  await icon.tap();
  const win = page.locator(robotWin);
  await expect(win).toHaveClass(/is-active/);
  return win;
}

const statusPanel = (win: Locator) => win.getByRole("tabpanel", { name: "Status", exact: true });
const statusTab = (win: Locator) => win.getByRole("tab", { name: "Status", exact: true });

/* The panel is the visible one with the loaded snapshot, so the block is checked in its settled state. */
async function expectStatusReady(win: Locator) {
  await expect(statusTab(win)).toHaveAttribute("aria-selected", "true");
  await expect(statusPanel(win)).toBeVisible();
  await expect(win.locator(".rv-stat__value").nth(1)).toHaveText("Docked");
}

test("desktop 1440px: 'What I built' is a visible level-3 heading on the Status tab", async ({ page }) => {
  const win = await openDesktop(page);
  await expectStatusReady(win);
  const panel = statusPanel(win);

  const headings = panel.getByRole("heading", { name: label, exact: true });
  await expect(headings, "exactly one heading named 'What I built' in the Status panel").toHaveCount(1);
  await expect(headings).toBeVisible();
  await expect(headings, "visible without scrolling").toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole("heading", { name: label, exact: true, level: 3 }), "it is an h3-level heading").toHaveCount(1);
  await expect(headings).toHaveJSProperty("tagName", "H3");

  /* It sits in the panel's existing outline: the sibling sections are h3 too. */
  await expect(panel.getByRole("heading", { name: "Battery history", level: 3 })).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: "Maintenance", level: 3 })).toHaveCount(1);
});

test("desktop 1440px: the heading labels a region that contains the authored sentence", async ({ page }) => {
  const win = await openDesktop(page);
  await expectStatusReady(win);
  const panel = statusPanel(win);

  const region = panel.getByRole("region", { name: label, exact: true });
  await expect(region, "one region named 'What I built' in the Status panel").toHaveCount(1);
  await expect(region.getByRole("heading", { name: label, exact: true, level: 3 }), "the region's own heading names it").toHaveCount(1);
  await expect(region).toContainText(sentence);
  await expect(region.getByText(sentence)).toBeVisible();
  await expect(region.getByText(sentence), "the sentence is on screen without scrolling").toBeInViewport();
});

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("from `/` the heading and its sentence are visible on the Status tab", async ({ page }) => {
      const win = await openPhone(page);
      await expectStatusReady(win);
      const panel = statusPanel(win);

      const heading = panel.getByRole("heading", { name: label, exact: true, level: 3 });
      await expect(heading, "one level-3 'What I built' heading").toHaveCount(1);
      await expect(heading).toBeVisible();

      const region = panel.getByRole("region", { name: label, exact: true });
      await expect(region).toHaveCount(1);
      const text = region.getByText(sentence);
      await expect(text).toBeVisible();
      await expect(text, "the heading is on screen without scrolling").toBeInViewport();
      await expect(heading).toBeInViewport();
      await expect(text, "the sentence is on screen without scrolling").toBeInViewport();

      const box = (await text.boundingBox())!;
      expect(box.x, "sentence starts inside the viewport").toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, "sentence ends inside the viewport").toBeLessThanOrEqual(width + 0.5);
      expect(box.height, "sentence is not collapsed").toBeGreaterThanOrEqual(12);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no horizontal overflow").toBeLessThanOrEqual(0);
    });
  });
}

test("desktop 1440px: the heading is scoped to the Status tab and not repeated in the Build log", async ({ page }) => {
  const win = await openDesktop(page);
  await expectStatusReady(win);
  await expect(statusPanel(win).getByRole("heading", { name: label, exact: true })).toHaveCount(1);

  await win.getByRole("tab", { name: "Build log", exact: true }).click();
  await expect(win.getByRole("tab", { name: "Build log", exact: true })).toHaveAttribute("aria-selected", "true");
  const log = win.getByRole("tabpanel", { name: "Build log", exact: true });
  await expect(log).toBeVisible();
  await expect(log.getByRole("heading", { level: 2 }), "the Build log keeps its own h2 title").toHaveText("Reviving a robot vacuum: a build log");
  await expect(log.getByRole("heading", { name: label, exact: true }), "no 'What I built' heading in the Build log").toHaveCount(0);
  await expect(win.getByRole("heading", { name: label, exact: true }), "none is exposed while Status is hidden").toHaveCount(0);

  await win.getByRole("tab", { name: "Status", exact: true }).click();
  await expect(statusTab(win)).toHaveAttribute("aria-selected", "true");
  await expect(statusPanel(win).getByRole("heading", { name: label, exact: true, level: 3 })).toHaveCount(1);
  await expect(statusPanel(win).getByRole("heading", { name: label, exact: true })).toBeVisible();
});
