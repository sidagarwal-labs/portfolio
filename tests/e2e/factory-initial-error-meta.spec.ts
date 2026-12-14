import { expect, test, type Page, type Route } from "@playwright/test";
import type { FactorySnapshot } from "../../src/features/factory/factoryData";

const now = new Date("2026-12-09T15:00:00Z");
const policy = {
  recurring: false, dailyLimit: 300, jobLimit: 150, detectionLimit: 30,
  roles: [{ role: "coordinator", model: "claude-opus-5.5" }, { role: "builder", model: "claude-sonnet-5.5" }]
};
const snapshot: FactorySnapshot = {
  version: 1,
  repository: "sidagarwal-labs/portfolio",
  generatedAt: now.toISOString(),
  policy,
  budget: { knownCredits: 20, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [],
  runs: []
};

const snapshotUrl = "**/factory-status/status.json*";
const hero = (page: Page) => page.locator("main#main > header.live-hero");
const refreshButton = (page: Page) => page.getByRole("button", { name: "Refresh data", exact: true });
const snapshotMeta = /^Snapshot: .+\. Times use your local timezone\.$/;

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const [label, respond] of [
  ["an HTTP 503 response", (route: Route) => route.fulfill({ status: 503, body: "Unavailable" })],
  ["a malformed snapshot", (route: Route) => route.fulfill({ json: { ...snapshot, budget: { knownCredits: null } } })]
] as const) {
  test(`hero meta does not claim loading after the initial snapshot fetch fails with ${label}`, async ({ page }) => {
    await page.route(snapshotUrl, respond);
    await page.goto("./factory");
    await expect(page.getByRole("alert")).toContainText("Could not refresh factory data");
    await expect(page.getByRole("alert")).toContainText("No usage or activity is assumed");
    // The request has finished (failed): the button is idle again and no snapshot is claimed.
    await expect(refreshButton(page)).toBeEnabled();
    await expect(hero(page)).toBeVisible();
    await expect(hero(page)).not.toContainText(/loading/i);
    await expect(hero(page)).not.toContainText("Snapshot:");
    await expect(page.locator(".live-hero__meta")).not.toContainText(/loading/i);
  });
}

test("hero meta says loading while the initial request is pending, then reports the snapshot", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let requested!: () => void;
  const requestSeen = new Promise<void>((resolve) => { requested = resolve; });
  await page.route(snapshotUrl, async (route) => {
    requested();
    await gate;
    await route.fulfill({ json: snapshot });
  });
  try {
    await page.goto("./factory", { waitUntil: "commit" });
    await requestSeen;
    await expect(page.getByRole("button", { name: "Refreshing...", exact: true })).toBeDisabled();
    await expect(page.locator(".live-hero__meta")).toContainText(/loading/i);
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator(".live-hero__meta")).toHaveText(snapshotMeta);
  await expect(page.locator(".live-hero__meta")).not.toContainText(/loading/i);
  await expect(refreshButton(page)).toBeEnabled();
});

test("hero meta reports the snapshot time once a snapshot loads", async ({ page }) => {
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await page.goto("./factory");
  await page.locator(".factory-details > summary").click();
  await expect(page.getByText("Below threshold", { exact: true })).toBeVisible();
  const meta = page.locator(".live-hero__meta");
  await expect(meta).toContainText("Snapshot:");
  await expect(meta).toHaveText(snapshotMeta);
  await expect(meta).not.toContainText(/loading/i);
  await expect(hero(page)).not.toContainText(/loading/i);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("hero meta keeps the last snapshot wording when a later refresh fails", async ({ page }) => {
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await page.goto("./factory");
  await expect(page.locator(".live-hero__meta")).toHaveText(snapshotMeta);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503, body: "Unavailable" }));
  await refreshButton(page).click();
  await expect(page.getByRole("alert")).toContainText("HTTP 503");
  await expect(page.getByRole("alert")).toContainText("Showing the last snapshot");
  await expect(page.locator(".live-hero__meta")).toHaveText(snapshotMeta);
  await expect(hero(page)).not.toContainText(/loading/i);
});

test("a successful manual refresh after an initial failure replaces the error with snapshot wording", async ({ page }) => {
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503, body: "Unavailable" }));
  await page.goto("./factory");
  await expect(page.getByRole("alert")).toContainText("HTTP 503");
  await expect(hero(page)).not.toContainText(/loading/i);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await refreshButton(page).click();
  await expect(page.locator(".live-hero__meta")).toHaveText(snapshotMeta);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(hero(page)).not.toContainText(/loading/i);
});
