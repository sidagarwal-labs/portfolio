import { expect, test, type Page } from "@playwright/test";
import type { FactoryProjectSnapshot, FactorySnapshot } from "../../src/features/factory/factoryData";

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
const idleRun = {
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
const portfolio: FactoryProjectSnapshot = {
  id: "portfolio",
  name: "Portfolio",
  repository: "sidagarwal-labs/portfolio",
  upstream: null,
  mode: "reviewed-repair",
  policy,
  budget: { knownCredits: 318.22671, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [{ number: 155, title: "Factory hero loading state", kind: "issues" }],
  runs: [idleRun]
};
const snapshot: FactorySnapshot = {
  version: 1,
  repository: "sidagarwal-labs/portfolio",
  generatedAt: now.toISOString(),
  policy,
  budget: { knownCredits: 318.22671, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: portfolio.backlog,
  runs: portfolio.runs,
  projects: [portfolio]
};
const snapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*";

async function openPortfolio(page: Page) {
  await page.goto("./factory");
  const project = page.locator(".factory-project").filter({ hasText: "Portfolio" });
  await project.locator("summary.factory-project__summary").click();
  return project;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("the project opens to a truthful, still factory floor and its queued work", async ({ page }) => {
  const project = await openPortfolio(page);
  const floor = project.getByRole("region", { name: "Factory floor" });

  await expect(floor).toBeVisible();
  await expect(floor).toHaveAttribute("data-activity", "idle");
  await expect(floor).toContainText("No active workflow reported by Actions");
  await expect(floor).toContainText("Configured stations");
  await expect(floor).toContainText("Test Author");
  await expect(floor).toContainText("claude-sonnet-5.5");
  await expect(floor).not.toContainText(/currently working|live agent reported/i);
  await expect(floor).not.toContainText("%");
  await expect(project.getByRole("link", { name: "#155 Factory hero loading state" })).toBeVisible();
  await expect(floor.locator("progress")).toHaveCount(0);
});

test("project cards open and close by keyboard while retaining focus", async ({ page }) => {
  await page.goto("./factory");
  const project = page.locator(".factory-project").filter({ hasText: "Portfolio" });
  const summary = project.locator("summary.factory-project__summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(project).toHaveAttribute("open", "");
  await expect(summary).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(project).not.toHaveAttribute("open", "");
  await expect(summary).toBeFocused();
});

test("only a fresh, reported agent job animates the factory floor", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const activeRun = {
    ...idleRun,
    status: "in_progress",
    conclusion: null,
    credits: null,
    agentCredits: null,
    detectionCredits: null,
    modelsComplete: false,
    models: [],
    jobs: [{ name: "agent", status: "in_progress", conclusion: null, currentSteps: ["Run Copilot"] }]
  };
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: {
      ...snapshot,
      budget: { knownCredits: 0, complete: false, state: "unknown", nextEligibleAt: null },
      runs: [activeRun],
      projects: [{ ...portfolio, budget: { knownCredits: 0, complete: false, state: "unknown", nextEligibleAt: null }, runs: [activeRun] }]
    }
  }));
  const project = await openPortfolio(page);
  const floor = project.getByRole("region", { name: "Factory floor" });

  await expect(floor).toHaveAttribute("data-activity", "reported");
  await expect(floor).toContainText("Agent job reported by Actions");
  await expect(floor).toContainText("Run Copilot");
  await expect(floor).toContainText("Specialist-by-specialist status is unavailable");
  await expect(floor.locator(".factory-workshop__belt")).toHaveCSS("animation-duration", "1.2s");
});

test("stale activity never animates and the workshop fits narrow screens", async ({ page }) => {
  const activeRun = {
    ...idleRun,
    status: "in_progress",
    conclusion: null,
    credits: null,
    agentCredits: null,
    detectionCredits: null,
    modelsComplete: false,
    models: [],
    jobs: [{ name: "agent", status: "in_progress", conclusion: null, currentSteps: ["Run Copilot"] }]
  };
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: {
      ...snapshot,
      generatedAt: "2026-12-13T05:00:00Z",
      runs: [activeRun],
      projects: [{ ...portfolio, runs: [activeRun] }]
    }
  }));
  const project = await openPortfolio(page);
  const floor = project.getByRole("region", { name: "Factory floor" });

  await expect(page.locator(".factory-notice[role='status']")).toContainText("snapshot is stale");
  await expect(floor).toHaveAttribute("data-activity", "unverified");
  await expect(floor).toContainText("Activity is unverified");
  await expect(floor.locator(".factory-workshop__belt")).toHaveCSS("animation-name", "none");

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px overflow`).toBeLessThanOrEqual(0);
    await expect(floor).toBeVisible();
  }
});
