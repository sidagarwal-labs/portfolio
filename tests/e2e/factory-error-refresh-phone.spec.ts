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
const snapshotMeta = /^Snapshot: .+\. Times use your local timezone\.$/;
const abortRequest = (route: Route) => route.abort();
const unavailable = (route: Route) => route.fulfill({ status: 503, body: "Unavailable" });
const recovered = (route: Route) => route.fulfill({ json: snapshot });

const alert = (page: Page) => page.getByRole("alert");
const refreshButton = (page: Page) => page.getByRole("button", { name: "Refresh data", exact: true });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  // Registered first, so the specific snapshot route added by each test takes precedence.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, abortRequest);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

// A title, hover hint or accessible name alone is not guidance a touch user can see:
// the text the alert names must be rendered inside the button.
async function expectVisibleRefreshLabel(page: Page, where: string) {
  const button = refreshButton(page);
  await expect(button, `${where}: the Refresh data button is on the page`).toBeVisible();
  await expect(button, `${where}: the button's rendered text reads "Refresh data", not just its aria-label/title`)
    .toHaveText(/Refresh data/, { useInnerText: true });
  await expect(button.getByText("Refresh data", { exact: true }),
    `${where}: the words "Refresh data" are visibly painted inside the button`).toBeVisible();
}

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}x${viewport.height}`;

  test.describe(`phone ${size}`, () => {
    test.use({ viewport, hasTouch: true });

    test(`the Refresh data control named by the initial-failure alert is visibly labelled at ${size}`, async ({ page }) => {
      await page.route(snapshotUrl, abortRequest);
      await page.goto("./factory");
      await expect(alert(page)).toContainText("Could not refresh factory data:");
      await expect(alert(page)).toContainText("Check Actions or try Refresh data.");
      await expectVisibleRefreshLabel(page, size);
    });

    test(`a network failure and the guidance read as separate sentences at ${size}`, async ({ page }) => {
      await page.route(snapshotUrl, abortRequest);
      await page.goto("./factory");
      const notice = alert(page);
      await expect(notice).toHaveText(/^Could not refresh factory data: /);
      await expect(notice, "the reason 'Failed to fetch' ends in a sentence terminator before the guidance")
        .toHaveText(/Failed to fetch[.!?]\s+No usage or activity is assumed/);
      await expect(notice).toHaveText(/No usage or activity is assumed\. Check Actions or try Refresh data\.$/);
    });

    test(`an HTTP 503 reason keeps single punctuation before the guidance at ${size} (control)`, async ({ page }) => {
      await page.route(snapshotUrl, unavailable);
      await page.goto("./factory");
      const notice = alert(page);
      await expect(notice).toContainText("Snapshot request returned HTTP 503");
      await expect(notice).toHaveText(/HTTP 503[.!?]\s+No usage or activity is assumed/);
      await expect(notice, "a reason that already ends in a period is not given a second one").not.toContainText("..");
      await expect(notice).not.toContainText(/[.!?]\s*[.!?]/);
    });

    test(`tapping Refresh data after the network recovers replaces the alert with the snapshot at ${size} (control)`, async ({ page }) => {
      await page.route(snapshotUrl, abortRequest);
      await page.goto("./factory");
      await expect(alert(page)).toContainText("Could not refresh factory data:");
      await expect(page.locator(".live-hero__meta")).not.toContainText("Snapshot:");
      await page.route(snapshotUrl, recovered);
      await refreshButton(page).tap();
      await expect(page.locator(".live-hero__meta")).toHaveText(snapshotMeta);
      await expect(alert(page)).toHaveCount(0);
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the Refresh data label is visible beside the initial-failure alert (control)", async ({ page }) => {
    await page.route(snapshotUrl, abortRequest);
    await page.goto("./factory");
    await expect(alert(page)).toContainText("Could not refresh factory data:");
    await expectVisibleRefreshLabel(page, "1440x900");
  });
});
