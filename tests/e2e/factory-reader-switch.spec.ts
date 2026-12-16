import { expect, test } from "@playwright/test";
import type { FactorySnapshot } from "../../src/features/factory/factoryData";

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  const policy = { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30, roles: [] };
  const budget = { knownCredits: 0, complete: true, state: "below-limit" as const, nextEligibleAt: null };
  const snapshot: FactorySnapshot = {
    version: 1, generatedAt: new Date().toISOString(), repository: "sidagarwal-labs/portfolio",
    policy, budget, runs: [], backlog: [],
    projects: ["Portfolio", "Atlas", "Beacon"].map((name) => ({
      id: name.toLowerCase(), name, mode: "reviewed-repair", repository: `sidagarwal-labs/${name.toLowerCase()}`,
      upstream: null, policy, budget, runs: [], backlog: []
    })),
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: false }
  };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: snapshot }));
  await page.goto("./factory");
  await expect(page.locator(".factory-project")).toHaveCount(4);
});

test("a phone reader can switch rooms without moving the grid and dismiss to the visible selected room", async ({ page }) => {
  const rooms = page.locator(".factory-project");
  await rooms.first().locator("summary").first().tap();
  const previous = page.getByRole("button", { name: "Previous room" });
  await expect(previous).toBeVisible();
  const scroll = await page.evaluate(() => scrollY);
  await previous.tap();
  const research = page.getByRole("region", { name: "LLM research details" });
  await expect(research).toBeVisible();
  await expect(research.getByRole("button", { name: "Previous room" })).toBeFocused();
  await expect(page.locator(".factory-project[open]")).toHaveCount(1);
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await research.getByRole("button", { name: "Next room" }).tap();
  await expect(page.getByRole("region", { name: "Portfolio details" })).toBeVisible();
  await previous.tap();
  await page.keyboard.press("Escape");
  const selected = rooms.last().locator("summary").first();
  await expect(selected).toBeFocused();
  const heading = selected.locator(".factory-project__heading");
  await expect(heading).toBeInViewport({ ratio: 1 });
  const top = await heading.evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(await page.locator(".live-top").evaluate((el) => el.getBoundingClientRect().bottom));
  await expect(page.locator(".factory-project[open]")).toHaveCount(0);
});

test("the reader follows the actual ticker height, even when its focused scroll area grows", async ({ page }) => {
  await page.locator(".factory-project__summary").first().tap();
  const reader = page.getByRole("region", { name: "Portfolio details" });
  await expect(reader).toBeVisible();
  const ticker = page.getByRole("complementary", { name: "Market watch" });
  await ticker.locator(".market-bar__viewport").focus();
  await ticker.evaluate((element) => { element.style.paddingBottom = "18px"; });
  await expect.poll(async () => {
    const panel = await reader.boundingBox();
    const bar = await ticker.boundingBox();
    return panel && bar ? Math.abs(panel.y + panel.height - bar.y) : Infinity;
  }).toBeLessThanOrEqual(1);
});
