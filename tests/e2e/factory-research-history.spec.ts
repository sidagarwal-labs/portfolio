import { expect, test, type Locator, type Page } from "@playwright/test";

const now = new Date("2026-12-15T22:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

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

async function expectHistory(page: Page, room: Locator, phase: RegExp, reportedAt: string) {
  const summary = room.locator("summary");
  await expect(summary).toContainText("Activity not reported");
  await expect(summary).toHaveAttribute("data-activity", "idle");
  await expect(summary).toContainText("Last report");
  await expect(summary).toContainText(phase);
  await expect(summary).toContainText("Current state unknown");
  await expect(summary.locator(`time[datetime="${reportedAt}"]`)).toHaveCount(1);
  await expect(summary.locator(".factory-research__network")).toHaveCSS("animation-name", "none");
}

async function expectNoHistory(room: Locator, label: string) {
  const summary = room.locator("summary");
  await expect(summary).toContainText(label);
  await expect(summary).not.toContainText("Last report");
  await expect(summary.locator("time")).toHaveCount(0);
}

test("an expired local research report stays visible as dated history on the closed room", async ({ page }) => {
  const reportedAt = minutesAgo(10);
  await setup(page, { phase: "stopped", reportedAt });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const room = roomOf(page);
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expect(room).not.toHaveAttribute("open", "");

  for (const [width, height] of [[320, 640], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expectHistory(page, room, /stopped/i, reportedAt);
  }

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }

  await room.locator("summary").click();
  const details = room.getByRole("region", { name: "LLM research details" });
  await expect(details.locator(`time[datetime="${reportedAt}"]`)).toHaveCount(1);
  await expect(details).toContainText(/Current state unknown|expired/i);

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./");
  await page.locator(".os-home").getByRole("button", { name: "Factory", exact: true }).click();
  const frame = page.frameLocator('.os-win[data-app="factory"] iframe');
  const embedded = frame.locator('[data-mode="local-research"] summary');
  await expect(embedded).toContainText("Last report");
  await expect(embedded).toContainText("Current state unknown");
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
});

test("a report that expires while the page is open becomes history and is not renewed by refresh", async ({ page }) => {
  const reportedAt = now.toISOString();
  const state = await setup(page, { phase: "stopped", reportedAt });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./factory");
  const room = roomOf(page);
  const summary = room.locator("summary");
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  await expect(summary).toContainText("Stopped");
  await expect(summary).not.toContainText("Last report");

  await page.clock.fastForward(9 * 60_000);
  await expectHistory(page, room, /stopped/i, reportedAt);

  await page.getByRole("button", { name: "Refresh data" }).click();
  await expectHistory(page, room, /stopped/i, reportedAt);

  state.signal = { phase: "training", reportedAt: new Date(now.getTime() + 9 * 60_000).toISOString() };
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(summary).toContainText("Training locally");
  await expect(summary).not.toContainText("Last report");
  await expect(summary).not.toContainText("Current state unknown");
});

test("missing, withdrawn, malformed, future-dated and held evidence never shows history", async ({ page }) => {
  const state = await setup(page, null);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./factory");
  const room = roomOf(page);
  await expect(room).toContainText("LLM research", { timeout: 3000 });
  const refresh = page.getByRole("button", { name: "Refresh data" });

  await expectNoHistory(room, "Activity not reported");

  for (const [signal, label] of [
    [{ phase: "unreported", reportedAt: minutesAgo(10) }, "Activity not reported"],
    [{ phase: "stopped" }, "Unverified"],
    [{ phase: "stopped", reportedAt: minutesAgo(10), extra: true }, "Unverified"],
    [{ phase: "stopped", reportedAt: new Date(now.getTime() + 10 * 60_000).toISOString() }, "Unverified"],
    [{ phase: "training", reportedAt: now.toISOString() }, "Training locally"],
    [{ phase: "experimenting", reportedAt: now.toISOString() }, "Experimenting locally"]
  ] as const) {
    state.signal = signal;
    await refresh.click();
    await expectNoHistory(room, label);
  }
  await expect(room.locator("summary")).not.toContainText("Stopped");

  state.signal = null;
  await refresh.click();
  await expectNoHistory(room, "Activity not reported");

  state.signal = { phase: "stopped", reportedAt: minutesAgo(10) };
  state.snapshot.localResearch.enabled = false;
  await refresh.click();
  await expectNoHistory(room, "On hold");
});
