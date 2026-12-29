import { expect, test, type Page } from "@playwright/test";
import {
  isFactorySnapshot, type ContributionProgress, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot
} from "../../src/features/factory/factoryData";

const now = new Date("2026-12-28T12:00:00Z");
const staleAt = new Date(+now - 31 * 60000);
const roles = [
  { role: "coordinator", model: "claude-opus-5.5" },
  { role: "builder", model: "claude-sonnet-5.5" }
];
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles };
const doneRun: FactoryRun = {
  id: 49029943314, attempt: 1, createdAt: "2026-12-28T10:00:00Z", updatedAt: "2026-12-28T10:20:00Z",
  status: "completed", conclusion: "success", branch: "main",
  agentCredits: 267.48481, detectionCredits: 50.7419, knownCredits: 318.22671, credits: 318.22671, modelsComplete: true,
  models: [{ model: "claude-opus-5.5", phase: "agent", requests: 1, credits: 267.48481 }], jobs: []
};
const portfolio: FactoryProjectSnapshot = {
  id: "portfolio", name: "Portfolio", repository: "sidagarwal-labs/portfolio", upstream: null, mode: "reviewed-repair",
  policy, budget: { knownCredits: 318.22671, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [], runs: [doneRun]
};
const snapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*";
const upstreamName = "huggingface/sentence-transformers#4792";
const upstreamUrl = "https://github.com/huggingface/sentence-transformers/pull/4792";

// The fork and upstream heads differ, so the Sentence Transformers readiness reads "Fork out of sync".
const pin = "a".repeat(40);
const driftTeam = { enabled: true, limit: 1000, used: 100, base: { state: "out-of-sync" as const, pin, upstream: "b".repeat(40), fork: "c".repeat(40) } };
const mergedSentence: ContributionProgress = {
  id: "sentence-transformers", assignments: 1, credits: 12.5, team: driftTeam,
  activity: { open: 0, pulls: [], last: { number: 4792, merged: true }, leads: [] }
};
const scouting: ContributionProgress = { id: "spec-kit", assignments: 0, credits: null, activity: { open: 0, pulls: [], leads: [] } };

function make(options: { generatedAt?: Date; progress?: ContributionProgress[] } = {}): FactorySnapshot {
  return {
    version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: (options.generatedAt ?? now).toISOString(),
    policy, budget: portfolio.budget, backlog: portfolio.backlog, runs: portfolio.runs, projects: [portfolio],
    contributionWatches: [
      { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
      { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "review" }
    ],
    ...(options.progress ? { contributionProgress: options.progress } : {})
  };
}

const summaryOf = (page: Page, room: string) => page.locator("summary.factory-project__summary").filter({ hasText: room });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: make({ progress: [scouting, mergedSentence] }) }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
});

test("a merged upstream pull request is plain-text outcome beside the unchanged fork-drift readiness", async ({ page }) => {
  expect(isFactorySnapshot(make({ progress: [scouting, mergedSentence] }))).toBe(true);
  await page.goto("./factory");
  const summary = summaryOf(page, "Sentence Transformers");
  await expect(summary).toHaveCount(1);
  // Readiness (control): the existing badge and next action stay exactly as they are.
  await expect(summary.locator(".factory-workshop__state")).toHaveText("Fork out of sync");
  await expect(summary).toContainText("Owner: compare the fork and upstream main before reviewing a new base.");
  await expect(summary).toContainText("Fork team");
  // Outcome: separate plain text in the same card summary, not a link or another chip.
  await expect(summary.getByText("Merged upstream: #4792", { exact: true })).toBeVisible();
  await expect(summary.getByRole("link")).toHaveCount(0);
  await expect(summary.locator(".factory-workshop__state")).not.toContainText("Merged");
  await summary.click();
  const panel = page.getByRole("region", { name: "Sentence Transformers details", exact: true });
  await expect(panel.getByRole("link", { name: upstreamName, exact: true }).first()).toHaveAttribute("href", upstreamUrl);
});

test("a room whose pull request has not merged shows no outcome line", async ({ page }) => {
  await page.goto("./factory");
  const spec = summaryOf(page, "GitHub Spec Kit");
  await expect(spec).toHaveCount(1);
  await expect(spec).toContainText("Scouting");
  await expect(spec).not.toContainText("Merged upstream");
  await expect(spec).not.toContainText("#4792");
  await expect(summaryOf(page, "Portfolio")).not.toContainText("Merged upstream");
});

test("a verified last merged pull request becomes that room's outcome and a closed one does not", async ({ page }) => {
  const closed: ContributionProgress = { id: "spec-kit", assignments: 1, credits: 40, activity: { open: 0, pulls: [], last: { number: 5920, merged: false }, leads: [] } };
  let payload = make({ progress: [closed, mergedSentence] });
  expect(isFactorySnapshot(payload)).toBe(true);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.goto("./factory");
  const spec = summaryOf(page, "GitHub Spec Kit");
  await expect(spec.locator(".factory-workshop__state")).toHaveText("Closed");
  await expect(spec).not.toContainText("Merged upstream");
  await expect(summaryOf(page, "Sentence Transformers").getByText("Merged upstream: #4792", { exact: true })).toBeVisible();
  payload = make({ progress: [{ ...closed, activity: { open: 0, pulls: [], last: { number: 5920, merged: true }, leads: [] } }, mergedSentence] });
  expect(isFactorySnapshot(payload)).toBe(true);
  await page.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(spec.locator(".factory-workshop__state")).toHaveText("Merged");
  await expect(spec.getByText("Merged upstream: #5920", { exact: true })).toBeVisible();
  await expect(summaryOf(page, "Sentence Transformers").getByText("Merged upstream: #4792", { exact: true })).toBeVisible();
});

test("the curated merged outcome still shows, with a link in Details, when the snapshot is unverified and has no progress", async ({ page }) => {
  const payload = make({ generatedAt: staleAt });
  expect(isFactorySnapshot(payload)).toBe(true);
  expect(payload.contributionProgress).toBeUndefined();
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.goto("./factory");
  const summary = summaryOf(page, "Sentence Transformers");
  await expect(summary.locator(".factory-workshop__state")).toHaveText("Unverified");
  await expect(summary.getByText("Merged upstream: #4792", { exact: true })).toBeVisible();
  await expect(summaryOf(page, "GitHub Spec Kit")).not.toContainText("Merged upstream");
  await summary.click();
  const panel = page.getByRole("region", { name: "Sentence Transformers details", exact: true });
  await expect(panel.getByRole("link", { name: upstreamName, exact: true }).first()).toHaveAttribute("href", upstreamUrl);
});
