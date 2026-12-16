import { expect, test } from "@playwright/test";
import type { FactorySnapshot } from "../../src/features/factory/factoryData";

// #206: a phone reader who taps Previous and presses Escape straight away (a few milliseconds later on a
// fast host) must still get the room dismissed with its summary focused. The switch and the Escape are
// issued inside one page JS turn so the outcome never depends on how quickly the page happens to settle.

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

test("Escape pressed in the same turn as Previous dismisses the newly selected room and focuses its summary", async ({ page }) => {
  const rooms = page.locator(".factory-project");
  await rooms.first().locator("summary").first().tap();
  await expect(rooms.first()).toHaveAttribute("open", "");

  // Previous from the first room wraps to the last one. Looked up by its accessible name inside the open
  // room, without waiting, so a grid that has no Previous control reports it as an assertion failure.
  const switched = await page.evaluate(() => {
    const open = document.querySelector(".factory-project[open]");
    const previous = open?.querySelector<HTMLButtonElement>('button[aria-label="Previous room"]');
    if (!previous) return false;
    previous.click();
    const active = document.activeElement ?? document.body;
    active.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    return true;
  });
  expect(switched, "an open room offers a Previous room control").toBe(true);

  await expect(page.locator(".factory-project[open]"), "Escape dismisses the room selected by Previous").toHaveCount(0);
  await expect(rooms.last().locator("summary").first(), "the selected room's summary is focused").toBeFocused();
});
