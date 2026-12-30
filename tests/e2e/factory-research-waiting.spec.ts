import { expect, test, type Locator, type Page } from "@playwright/test";

const now = new Date("2026-12-15T22:00:00Z");
const minutes = (offset: number) => new Date(now.getTime() + offset * 60_000).toISOString();
// Wording that would turn a healthy local wait into a promise, a forecast or an active-work claim.
const forbidden = /Training locally|Experimenting|\bETA\b|next slot|resumes at|remaining/i;

async function setup(page: Page, initialSignal: unknown) {
  const state = {
    signal: initialSignal as unknown,
    snapshot: {
      version: 1, generatedAt: now.toISOString(), repository: "sidagarwal-labs/portfolio",
      policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30, roles: [] },
      budget: { knownCredits: 12, complete: true, state: "below-limit", nextEligibleAt: null },
      runs: [], backlog: [],
      localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true }
    }
  };
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: state.snapshot }));
  await page.route("**/factory-status/research.json*", (route) => state.signal
    ? route.fulfill({ json: state.signal }) : route.fulfill({ status: 404 }));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  return state;
}

const roomOf = (page: Page) => page.locator('.factory-project[data-mode="local-research"]');

async function expectWaiting(room: Locator) {
  const summary = room.locator("summary");
  await expect(summary).toContainText("Waiting locally");
  await expect(summary).toHaveAttribute("data-activity", "waiting");
  await expect(summary).not.toContainText("Last report");
  await expect(summary.locator(".factory-research__network")).toHaveCSS("animation-name", "none");
}

async function expectNoOverflow(page: Page, widths: number[]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
}

test("a fresh waiting report is a calm, non-active local wait and completed is distinct from stopped", async ({ page }) => {
  const state = await setup(page, { phase: "waiting", reportedAt: now.toISOString() });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./factory");
  const room = roomOf(page);
  const summary = room.locator("summary");
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expect(room).not.toHaveAttribute("open", "");
  await expectWaiting(room);

  // The closed room explains the wait in words, beyond the state label, without forecasts or active-work claims.
  const closedText = await summary.innerText();
  expect(closedText.replace(/Waiting locally/gi, "")).toMatch(/wait/i);
  expect(closedText).not.toMatch(forbidden);
  await expect(room.locator(".factory-worker, .factory-worker__cup")).toHaveCount(0);
  await expect(room).not.toContainText(/Agent active/);
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs");

  await summary.click();
  const details = room.getByRole("region", { name: "LLM research details" });
  await expect(details).toContainText(/wait/i);
  expect(await details.innerText()).not.toMatch(/\bETA\b|next slot|resumes at|remaining/i);
  await expect(details.getByRole("link", { name: /work order/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/177");
  await expect(details.getByRole("link", { name: /research log/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/log.md");
  await expect(details.getByRole("link", { name: /results/i })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/looped-compute-budget/tree/main/results");

  const refresh = page.getByRole("button", { name: "Refresh data" });
  state.signal = { phase: "completed", reportedAt: now.toISOString() };
  await refresh.click();
  await expect(summary).toContainText("Completed locally");
  await expect(summary).toHaveAttribute("data-activity", "completed");
  await expect(summary).not.toContainText("Stopped");
  await expect(summary).not.toContainText("Waiting locally");
  await expect(summary.locator(".factory-research__network")).toHaveCSS("animation-name", "none");
  await expect(room.locator(".factory-worker, .factory-worker__cup")).toHaveCount(0);

  state.signal = { phase: "stopped", reportedAt: now.toISOString() };
  await refresh.click();
  await expect(summary).toContainText("Stopped");
  await expect(summary).not.toContainText("Completed locally");

  // Waiting is exactly { phase, reportedAt }; anything else cannot be verified.
  for (const signal of [
    { phase: "waiting", reportedAt: now.toISOString(), reason: "x" },
    { phase: "waiting", reportedAt: minutes(10) },
    { phase: "waiting" }
  ]) {
    state.signal = { phase: "waiting", reportedAt: now.toISOString() };
    await refresh.click();
    await expectWaiting(room);
    state.signal = signal;
    await refresh.click();
    await expect(summary).toContainText("Unverified");
    await expect(summary).not.toContainText("Waiting locally");
    await expect(summary).not.toHaveAttribute("data-activity", "waiting");
  }
});

test("a waiting report is only as fresh as the newest observation and then becomes dated history", async ({ page }) => {
  const state = await setup(page, { phase: "waiting", reportedAt: now.toISOString() });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./factory");
  const room = roomOf(page);
  const summary = room.locator("summary");
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expectWaiting(room);

  // Newer observations keep a wait alive well past eight minutes since the first report.
  await page.clock.fastForward(5 * 60_000);
  state.signal = { phase: "waiting", reportedAt: minutes(5) };
  await refresh.click();
  await expectWaiting(room);
  await page.clock.fastForward(5 * 60_000);
  await expectWaiting(room);
  await refresh.click();
  await expectWaiting(room);

  // Re-serving the same cached report is not new evidence and cannot renew it.
  await page.clock.fastForward(4 * 60_000);
  const expired = async () => {
    await expect(summary).toContainText("Activity not reported");
    await expect(summary).toHaveAttribute("data-activity", "idle");
    await expect(summary).toContainText("Last report");
    await expect(summary).toContainText(/waiting/i);
    await expect(summary).toContainText("Current state unknown");
    await expect(summary).not.toContainText("Waiting locally");
    await expect(summary.locator(`time[datetime="${minutes(5)}"]`)).toHaveCount(1);
    await expect(summary.locator(".factory-research__network")).toHaveCSS("animation-name", "none");
  };
  await expired();
  await refresh.click();
  await expired();
});

test("a waiting report yields to every later state, held research and a stale snapshot", async ({ page }) => {
  const state = await setup(page, { phase: "waiting", reportedAt: now.toISOString() });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./factory");
  const room = roomOf(page);
  const summary = room.locator("summary");
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expectWaiting(room);

  const backToWaiting = async () => {
    state.signal = { phase: "waiting", reportedAt: now.toISOString() };
    await refresh.click();
    await expectWaiting(room);
  };
  const leaveTo = async (signal: unknown, label: string) => {
    state.signal = signal;
    await refresh.click();
    await expect(summary).toContainText(label);
    await expect(summary).not.toContainText("Waiting locally");
    await expect(summary).not.toHaveAttribute("data-activity", "waiting");
  };

  await leaveTo({ phase: "training", reportedAt: now.toISOString() }, "Training locally");
  await expect(room.locator("summary .factory-research__network")).not.toHaveCSS("animation-name", "none");
  await backToWaiting();
  await leaveTo({ phase: "completed", reportedAt: now.toISOString() }, "Completed locally");
  await backToWaiting();
  await leaveTo({ phase: "stopped", reportedAt: now.toISOString() }, "Stopped");
  await backToWaiting();
  await leaveTo({ phase: "unreported", reportedAt: now.toISOString() }, "Activity not reported");
  await backToWaiting();

  state.snapshot.localResearch.enabled = false;
  await refresh.click();
  await expect(summary).toContainText("On hold");
  await expect(summary).not.toContainText("Waiting locally");
  state.snapshot.localResearch.enabled = true;
  await refresh.click();
  await expectWaiting(room);

  state.snapshot.generatedAt = minutes(-31);
  await refresh.click();
  await expect(summary).toContainText("Unverified");
  await expect(summary).not.toContainText("Waiting locally");
  await expect(summary).not.toHaveAttribute("data-activity", "waiting");
});

test("the waiting state fits every viewport, reduced motion and the embedded Lab OS window", async ({ page }) => {
  await setup(page, { phase: "waiting", reportedAt: now.toISOString() });
  await page.setViewportSize({ width: 320, height: 840 });
  await page.goto("./factory");
  const room = roomOf(page);
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expectWaiting(room);
  await expect(room.locator(".factory-worker, .factory-worker__cup")).toHaveCount(0);

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expectWaiting(room);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await room.locator("summary").click();
  await expectNoOverflow(page, [320, 390, 1440]);
  await expect(room.locator("summary")).toContainText("Waiting locally");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(room.locator("summary")).toContainText("Waiting locally");
  await expect(room.locator("summary .factory-research__network")).toHaveCSS("animation-name", "none");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./");
  await page.locator(".os-home").getByRole("button", { name: "Factory", exact: true }).click();
  const frame = page.frameLocator('.os-win[data-app="factory"] iframe');
  await expect(frame.locator('[data-mode="local-research"] summary')).toContainText("Waiting locally", { timeout: 3000 });
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
});
