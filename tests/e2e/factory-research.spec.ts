import { expect, test } from "@playwright/test";

test("the local research order does not imply a running GPU or a hosted agent", async ({ page }) => {
  const now = new Date("2026-12-15T22:00:00Z");
  const snapshot = {
    version: 1, generatedAt: now.toISOString(), repository: "sidagarwal-labs/portfolio",
    policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30, roles: [] },
    budget: { knownCredits: 12, complete: true, state: "below-limit", nextEligibleAt: null },
    runs: [], backlog: [],
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true }
  };
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  const url = "**/factory-status/status.json*";
  await page.route(url, (route) => route.fulfill({ json: snapshot }));
  await page.setViewportSize({ width: 320, height: 840 });
  await page.goto("./factory");
  const room = page.locator('.factory-project[data-mode="local-research"]');
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expect(room.locator("summary")).toContainText("Enrolled");
  await expect(room.locator("summary")).not.toHaveAttribute("data-activity", "reported");
  await room.locator("summary").click();
  await expect(room.getByRole("link", { name: /work order/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/177");
  await expect(room.getByRole("link", { name: /research log/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/log.md");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs");
  await expect(room).not.toContainText(/Agent active|Automatic delivery/);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  snapshot.localResearch.enabled = false;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(room.locator("summary")).toContainText("On hold");
  snapshot.localResearch.repository = "someone/else";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported");
  await expect(room.locator("summary")).toContainText("Unverified");
});
