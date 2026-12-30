import { expect, test } from "@playwright/test";
import { isResearchUpdate, researchUpdateUrl } from "../../src/features/factory/factoryData";

test("the dated research note refreshes independently and cannot light up the GPU", async ({ page }) => {
  const now = new Date("2026-12-15T22:00:00Z");
  const update = { date: "2026-12-14", experiment: "Compare two schedules.", learning: "A won on one task.", next: "Repeat on new seeds." };
  for (const invalid of [{ date: "2026-02-30" }, { next: " " }, { learning: "x".repeat(261) }, { phase: "training" }]) {
    expect(isResearchUpdate({ ...update, ...invalid })).toBe(false);
  }
  const snapshot = {
    version: 1, generatedAt: now.toISOString(), repository: "sidagarwal-labs/portfolio",
    policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30, roles: [] },
    budget: { knownCredits: 12, complete: true, state: "below-limit", nextEligibleAt: null },
    runs: [], backlog: [],
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true }
  };
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/factory-status/research.json*", (route) => route.fulfill({ status: 404 }));
  await page.route(`${researchUpdateUrl}*`, (route) => route.fulfill({ json: update }));
  await page.goto("./factory");
  const highlights = page.getByRole("region", { name: "Factory highlights" });
  await expect(highlights).toContainText(update.learning);
  const lab = page.locator('[data-mode="local-research"]');
  await expect(lab.locator("summary")).toHaveAttribute("data-activity", "idle");
  await lab.locator("summary").click();
  const reader = lab.getByRole("region", { name: "LLM research details" });
  for (const value of Object.values(update)) await expect(reader).toContainText(value);
  update.learning = "No difference on new seeds.";
  update.date = "2026-12-15";
  await page.clock.fastForward(60000);
  await expect(reader).toContainText(update.learning);
  const refresh = page.getByRole("button", { name: "Refresh data" });
  update.date = "2026-12-16";
  await page.route("**/factory-status/research.json*", (route) => route.fulfill({ json: { phase: "training", reportedAt: now.toISOString() } }));
  await refresh.click();
  await expect(reader).toContainText("Published findings unavailable");
  await expect(reader).not.toContainText(update.learning);
  await expect(lab.locator("summary")).toHaveAttribute("data-activity", "training");
  update.date = "2026-12-15";
  await refresh.click();
  await expect(reader).toContainText(update.learning);
  await page.route(`${researchUpdateUrl}*`, (route) => route.fulfill({ status: 503 }));
  await refresh.click();
  await expect(reader).toContainText("Published findings unavailable");
  await expect(reader.getByRole("link", { name: "Research log" })).toBeVisible();
});

test("only fresh local observations light up the research workstation, never a hosted agent", async ({ page }) => {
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
  let signal: unknown = null;
  await page.route("**/factory-status/research.json*", (route) => signal
    ? route.fulfill({ json: signal }) : route.fulfill({ status: 404 }));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 320, height: 840 });
  await page.goto("./factory");
  const room = page.locator('.factory-project[data-mode="local-research"]');
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  const summary = room.locator("summary");
  await expect(summary).toContainText("Activity not reported");
  await expect(room.locator(".factory-worker, .factory-worker__cup")).toHaveCount(0);
  await expect(room.locator(".factory-research__gpu")).toBeVisible();
  await expect(room.locator("summary")).not.toHaveAttribute("data-activity", "reported");
  await room.locator("summary").click();
  await expect(room.getByRole("link", { name: /work order/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/177");
  await expect(room.getByRole("link", { name: /research log/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/log.md");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs");
  await expect(room).not.toContainText(/Agent active|Automatic delivery/);
  const refresh = page.getByRole("button", { name: "Refresh data" });
  const report = async (phase: string, offset = 0) => {
    signal = { phase, reportedAt: new Date(now.getTime() + offset).toISOString() };
    await refresh.click();
  };
  await report("training");
  await expect(summary).toContainText("Training locally");
  await expect(room.locator(".factory-project__lead")).toContainText("Experimenting with a new model on a local GPU");
  await expect(summary).not.toHaveAttribute("data-activity", "reported");
  const lights = summary.locator(".factory-research__network");
  const fan = room.locator(".factory-closeup .factory-fan").first();
  const beacon = page.locator(".factory-beacon");
  await expect(lights).not.toHaveCSS("animation-name", "none");
  for (const animation of [fan, beacon]) await expect(animation).not.toHaveCSS("animation-name", "none");
  await page.getByRole("button", { name: "Pause animations" }).click();
  for (const animation of [lights, fan, beacon]) await expect(animation).toHaveCSS("animation-play-state", "paused");
  await page.getByRole("button", { name: "Resume animations" }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const animation of [lights, fan, beacon]) await expect(animation).toHaveCSS("animation-name", "none");
  await expect(summary).toContainText("Training locally");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await report("experimenting");
  await expect(summary).toContainText("Experimenting locally");
  await expect(summary).not.toContainText("Training locally");
  await report("stopped");
  await expect(summary).toContainText("Stopped");
  await report("unreported");
  await expect(summary).toContainText("Activity not reported");
  await expect(summary).not.toContainText("Stopped");
  await report("training", -9 * 60_000);
  await expect(summary).toContainText("Activity not reported");
  await report("training", 10 * 60_000);
  await expect(summary).toContainText("Unverified");
  await report("training");
  await expect(summary).toContainText("Training locally");
  await page.clock.fastForward(9 * 60_000);
  await expect(summary).toContainText("Activity not reported");
  await expect(room).not.toContainText(/Enrolled|Agent active/);
  snapshot.localResearch.enabled = false;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(room.locator("summary")).toContainText("On hold");
  snapshot.localResearch.repository = "someone/else";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported");
  await expect(room.locator("summary")).toContainText("Unverified");

  snapshot.localResearch.repository = "sidagarwal-labs/looped-compute-budget";
  snapshot.localResearch.enabled = true;
  signal = { phase: "training", reportedAt: new Date(now.getTime() + 9 * 60_000).toISOString() };
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./");
  await page.locator(".os-home").getByRole("button", { name: "Factory", exact: true }).click();
  const frame = page.frameLocator('.os-win[data-app="factory"] iframe');
  await expect(frame.locator('[data-mode="local-research"] summary')).toContainText("Training locally");
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
});
