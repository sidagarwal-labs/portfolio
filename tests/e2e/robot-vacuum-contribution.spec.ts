import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { robotVacuumLog } from "../../src/content/robotVacuum";

/* First-time phone visitor: opening the Robot Vacuum app must show what Sid personally built (the authored
   "Then I built my own app for it ..." sentence) on the default Status tab, in the viewport, with no tab
   switch and no scrolling. Today that sentence only lives in the hidden Build log tab.
   Also checked on the 1440px desktop window, and the Build log / Roadmap tabs must keep working. */

const contribution = robotVacuumLog.content.find((block): block is string => typeof block === "string" && block.startsWith("Then I built my own app for it"));
const title = "Reviving a robot vacuum: a build log";
const snapshot = JSON.parse(readFileSync(new URL("../../public/robot-vacuum/status.json", import.meta.url), "utf8"));
const statusRoute = "**/robot-vacuum/status.json";
const robotWin = '.os-win[data-app="robotvacuum"]';
const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

test.use({ timezoneId: "America/New_York" });

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.route(statusRoute, (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("the authored contribution sentence exists in the content", () => {
  expect(contribution, "robotVacuumLog has the 'Then I built my own app for it' paragraph").toBeTruthy();
  expect(contribution).toContain("TypeScript miIO client");
});

/* The sentence as visible text inside the app: a hidden tabpanel, a title attribute or aria-only text never matches. */
function visibleSentence(win: Locator) {
  return win.getByText(contribution!).filter({ visible: true }).first();
}

/* Measures where the sentence really is, without scrolling: inside the viewport, inside the app window, and not
   clipped or covered (the element at its centre is the sentence itself). */
async function expectSentenceOnScreen(page: Page, win: Locator, label: string) {
  const sentence = visibleSentence(win);
  await expect(sentence, `${label}: the sentence is visible text in the Robot Vacuum app`).toBeVisible({ timeout: 5000 });
  const box = await sentence.boundingBox();
  expect(box, `${label}: the sentence has a box`).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.y, `${label}: top is inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${label}: bottom is inside the viewport`).toBeLessThanOrEqual(viewport.height);
  expect(box!.x, `${label}: left is inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label}: right is inside the viewport`).toBeLessThanOrEqual(viewport.width);

  const frame = (await win.boundingBox())!;
  expect(box!.y, `${label}: top is inside the app window`).toBeGreaterThanOrEqual(frame.y - 0.5);
  expect(box!.y + box!.height, `${label}: bottom is inside the app window`).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
  expect(box!.x, `${label}: left is inside the app window`).toBeGreaterThanOrEqual(frame.x - 0.5);
  expect(box!.x + box!.width, `${label}: right is inside the app window`).toBeLessThanOrEqual(frame.x + frame.width + 0.5);

  const onTop = await sentence.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !!hit && node.contains(hit);
  });
  expect(onTop, `${label}: nothing clips or covers the sentence`).toBe(true);
}

/* The status snapshot has rendered, so the layout is settled before measuring. */
async function expectStatusReady(win: Locator) {
  await expect(win.getByRole("tab", { name: "Status", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(win.locator(".rv-stat")).toHaveCount(4);
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("opening Robot Vacuum from the home screen shows what Sid built on the Status tab, in view without scrolling", async ({ page }) => {
      await page.goto("./");
      const home = page.locator(".os-home");
      await expect(home).toBeVisible();
      await home.getByRole("button", { name: "Robot Vacuum", exact: true }).tap();

      const win = page.locator(robotWin);
      await expect(win).toBeVisible();
      await expectStatusReady(win);
      await expectSentenceOnScreen(page, win, `phone ${width}x${height}`);
      /* Still on Status: the visitor never switched tabs to see it. */
      await expect(win.getByRole("tab", { name: "Status", exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(win.getByRole("tabpanel", { name: "Build log" })).toBeHidden();
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openRobotVacuum(page: Page) {
    await page.goto("./?view=os");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    await page.locator(".os-icons").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
    const win = page.locator(robotWin);
    await expect(win).toHaveClass(/is-active/);
    return win;
  }

  test("the Robot Vacuum window shows what Sid built on the default Status tab", async ({ page }) => {
    const win = await openRobotVacuum(page);
    await expectStatusReady(win);
    await expectSentenceOnScreen(page, win, "desktop 1440x900");
    await expect(win.getByRole("tabpanel", { name: "Build log" })).toBeHidden();
  });

  test("the Build log and Roadmap tabs still switch", async ({ page }) => {
    const win = await openRobotVacuum(page);
    await expectStatusReady(win);
    const tabs = win.getByRole("tablist", { name: "Robot Vacuum" });

    await tabs.getByRole("tab", { name: "Build log", exact: true }).click();
    await expect(tabs.getByRole("tab", { name: "Build log", exact: true })).toHaveAttribute("aria-selected", "true");
    const log = win.getByRole("tabpanel", { name: "Build log" });
    await expect(log).toBeVisible();
    await expect(log.getByRole("heading", { level: 2, name: title })).toBeVisible();
    await expect(log.getByRole("heading", { level: 2 })).toHaveText(title);
    await expect(win.getByRole("tabpanel", { name: "Status" })).toBeHidden();

    await tabs.getByRole("tab", { name: "Roadmap", exact: true }).click();
    await expect(tabs.getByRole("tab", { name: "Roadmap", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(win.getByRole("tabpanel", { name: "Roadmap" })).toBeVisible();
    await expect(log).toBeHidden();

    await tabs.getByRole("tab", { name: "Status", exact: true }).click();
    await expect(win.getByRole("tabpanel", { name: "Status" })).toBeVisible();
  });
});
