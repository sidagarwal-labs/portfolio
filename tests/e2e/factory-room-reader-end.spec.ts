import { expect, test, type Locator, type Page } from "@playwright/test";
import { isFactorySnapshot, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot } from "../../src/features/factory/factoryData";

const now = new Date("2026-12-13T06:00:00Z");
const roles = [
  { role: "coordinator", model: "claude-opus-5.5" },
  { role: "thinker", model: "claude-opus-5.5" },
  { role: "builder", model: "claude-sonnet-5.5" },
  { role: "test-author", model: "claude-sonnet-5.5" },
  { role: "reviewer", model: "claude-opus-5.5" },
  { role: "scout", model: "claude-haiku-5.5" }
];
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles };
const budget = { knownCredits: 318.22671, complete: true, state: "below-limit" as const, nextEligibleAt: null };
const idleRun: FactoryRun = {
  id: 49029943314,
  attempt: 1,
  createdAt: "2026-12-12T21:42:45Z",
  updatedAt: "2026-12-12T22:05:41Z",
  status: "completed",
  conclusion: "success",
  branch: "main",
  agentCredits: 267.48481,
  detectionCredits: 50.7419,
  knownCredits: 318.22671,
  credits: 318.22671,
  modelsComplete: true,
  models: [{ model: "claude-opus-5.5", phase: "agent", requests: 1, credits: 267.48481 }],
  jobs: []
};

// Long, distinct titles so the first room's details are tall on every viewport.
const longBacklog = Array.from({ length: 14 }, (_, index) => ({
  number: 301 + index,
  kind: "issues" as const,
  title: `Reader-facing task ${index + 1}: reconcile the extended acceptance criteria, edge-case notes and follow-up checklist for the long running factory room`
}));

const portfolio: FactoryProjectSnapshot = {
  id: "portfolio",
  name: "Portfolio",
  repository: "sidagarwal-labs/portfolio",
  upstream: null,
  mode: "reviewed-repair",
  policy,
  budget,
  backlog: longBacklog,
  runs: [idleRun]
};
const second: FactoryProjectSnapshot = {
  ...portfolio,
  id: "atlas-notes",
  name: "Atlas Notes",
  repository: "sidagarwal-labs/atlas-notes",
  backlog: [{ number: 41, title: "Short task", kind: "issues" }],
  runs: [{ ...idleRun, id: 49029943315 }]
};
const third: FactoryProjectSnapshot = {
  ...portfolio,
  id: "beacon-site",
  name: "Beacon Site",
  repository: "sidagarwal-labs/beacon-site",
  backlog: [],
  runs: [{ ...idleRun, id: 49029943316 }]
};
const snapshot: FactorySnapshot = {
  version: 1,
  repository: "sidagarwal-labs/portfolio",
  generatedAt: now.toISOString(),
  policy,
  budget,
  backlog: portfolio.backlog,
  runs: portfolio.runs,
  projects: [portfolio, second, third]
};
const snapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*";

type HitResult = { inView: boolean; hit: boolean; top: number; bottom: number; innerHeight: number; hitDescription: string };

async function hitTest(target: Locator): Promise<HitResult> {
  await target.scrollIntoViewIfNeeded();
  return target.evaluate((el): HitResult => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + Math.min(20, rect.width / 2);
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      inView: rect.top >= 0 && rect.bottom <= window.innerHeight,
      hit: !!hit && el.contains(hit),
      top: rect.top,
      bottom: rect.bottom,
      innerHeight: window.innerHeight,
      hitDescription: hit ? `${hit.tagName.toLowerCase()}.${hit.className}` : "nothing"
    };
  });
}

async function expectReachable(target: Locator, label: string) {
  const result = await hitTest(target);
  expect(result.inView, `${label} must be fully inside the viewport after scrolling (top ${result.top}, bottom ${result.bottom}, viewport ${result.innerHeight})`).toBe(true);
  expect(result.hit, `${label} must be hit-testable, but the point was covered by ${result.hitDescription}`).toBe(true);
}

async function activate(page: Page, target: Locator, touch: boolean) {
  if (touch) await target.tap();
  else await target.click();
}

async function setup(page: Page) {
  expect(isFactorySnapshot(snapshot), "fixture must be a valid factory snapshot").toBe(true);
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function openFirstRoom(page: Page, touch: boolean) {
  await page.goto("./factory");
  const room = page.locator(".factory-project").first();
  const summary = room.locator("summary.factory-project__summary");
  await expect(summary).toBeVisible();
  await summary.scrollIntoViewIfNeeded();
  await activate(page, summary, touch);
  await expect(room).toHaveAttribute("open", "");
  return room;
}

async function expectReaderReachesEnd(page: Page, touch: boolean) {
  const room = await openFirstRoom(page, touch);
  const usageSummary = room.locator("summary", { hasText: "Project usage and setup" });
  await expect(usageSummary).toHaveCount(1);

  await expectReachable(usageSummary, "The last control in the opened room (\"Project usage and setup\")");

  await activate(page, usageSummary, touch);
  const nested = room.locator("details.factory-project__more");
  await expect(nested).toHaveAttribute("open", "");

  const usageText = room.getByText("Project usage:");
  await expect(usageText).toBeVisible();
  await expectReachable(usageText, "The end of the opened room's details (\"Project usage:\")");
}

test.beforeEach(async ({ page }) => {
  await setup(page);
});

test.describe("phone, 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the end of a long opened room can be reached and used", async ({ page }) => {
    await expectReaderReachesEnd(page, true);
  });

  test("an opened room keeps the market ticker visible and does not overflow horizontally", async ({ page }) => {
    const room = await openFirstRoom(page, true);
    await expect(room.locator("summary", { hasText: "Project usage and setup" })).toHaveCount(1);
    await expect(page.getByRole("complementary", { name: "Market watch" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "page must not scroll horizontally while a room is open").toBeLessThanOrEqual(0);
  });
});

test.describe("small phone, 320x640", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test("the end of a long opened room can be reached and used", async ({ page }) => {
    await expectReaderReachesEnd(page, true);
  });
});

test.describe("desktop, 1024x900", () => {
  test.use({ viewport: { width: 1024, height: 900 } });

  test("the end of a long opened room can be reached and used", async ({ page }) => {
    await expectReaderReachesEnd(page, false);
  });
});
