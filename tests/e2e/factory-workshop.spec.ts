import { expect, test, type Page } from "@playwright/test";
import { ticketScopes } from "../../scripts/factory-quality-gate.mjs";
import { isFactorySnapshot, type CaseReport, type FactoryProjectSnapshot, type FactorySnapshot } from "../../src/features/factory/factoryData";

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
const activeRun = {
  ...idleRun,
  status: "in_progress",
  conclusion: null,
  credits: null,
  agentCredits: null,
  detectionCredits: null,
  knownCredits: 0,
  modelsComplete: false,
  models: [],
  jobs: [{ name: "agent", status: "in_progress", conclusion: null, currentSteps: ["Run Copilot"] }]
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
const pilot: FactoryProjectSnapshot = {
  ...portfolio,
  id: "mcp-typescript-sdk",
  name: "MCP TypeScript SDK",
  repository: "sidagarwal-labs/typescript-sdk",
  upstream: "modelcontextprotocol/typescript-sdk",
  mode: "staged-review",
  backlog: [{ number: 146, title: "Readiness review", kind: "issues" }],
  runs: [{ ...idleRun, id: 48672681820, conclusion: "failure" }]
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

function watchedSnapshot() {
  return {
    ...snapshot,
    projects: [portfolio, { ...pilot, id: "reticle", name: "Reticle", repository: "sidagarwal-labs/reticle",
      upstream: "reticlehq/reticle", mode: "staged-repair", runs: [], backlog: [] }, pilot],
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: false },
    maintenance: {
      enabled: true, lessons: [], attempts: [], unreviewed: [], noChange: { count: 0, minutes: 0, credits: 0 },
      rooms: ["portfolio", "reticle", "mcp-typescript-sdk", "looped-compute-budget"].map((id) =>
        ({ id, state: "watching", since: now.toISOString() }))
    },
    contributionWatches: [
      { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "discussion" },
      { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "overlap" }
    ]
  };
}

test("the Benchmark Reliability Lab follows LiveBench without reporting a worker or a verified score", async ({ page }) => {
  const benchmarkWatch = { id: "livebench", repository: "LiveBench/LiveBench", issue: 638, state: "review" };
  const watched = { ...watchedSnapshot(), benchmarkWatch };
  for (const change of [{ issue: 639 }, { repository: "other/LiveBench" }, { state: "working" }, { ticket: 232 }]) {
    expect(isFactorySnapshot({ ...watched, benchmarkWatch: { ...benchmarkWatch, ...change } })).toBe(false);
  }
  await page.route(snapshotUrl, (route) => route.fulfill({ json: watched }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const lab = page.locator('.factory-project[data-mode="benchmark-watch"]');
  const summary = lab.locator("summary");
  await expect(page.locator(".factory-project__summary")).toHaveCount(7);
  await expect(summary).toContainText("Benchmark Reliability Lab");
  await expect(summary).toContainText("Review");
  await expect(summary).toHaveAttribute("data-activity", "idle");
  await expect(lab.locator(".factory-worker")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs");
  await summary.click();
  const panel = lab.getByRole("region", { name: "Benchmark Reliability Lab details" });
  await expect(panel).toContainText("Read-only");
  await expect(panel).toContainText("Room 07");
  await expect(panel.getByRole("link", { name: "LiveBench/LiveBench#638" })).toHaveAttribute("href", "https://github.com/LiveBench/LiveBench/issues/638");
  await expect(panel).toContainText("JSON and CSV");
  await expect(panel).toContainText("python -O");
  await expect(panel).not.toContainText(/Fork team|Agent active|Portfolio #638/);
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.getByRole("button", { name: "Next room" }).click();
  await expect(page.getByRole("region", { name: "Portfolio details" })).toBeVisible();
  await page.keyboard.press("Escape");
  const maintenance = page.locator(".factory-maintenance");
  await maintenance.locator("summary").click();
  await expect(maintenance).toContainText("1 to check");
  await expect(maintenance.locator(".factory-maintenance__rooms > li").last()).toContainText("Benchmark Reliability Lab");
  const refresh = page.getByRole("button", { name: "Refresh data" });
  benchmarkWatch.state = "closed";
  await refresh.click();
  await expect(summary).toContainText("Closed");
  await expect(maintenance).toContainText("Monitoring");
  watched.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await refresh.click();
  await expect(summary).toContainText("Unverified");
  await expect(summary).not.toContainText("Closed");
});

test("Room 07 shows a real owner assignment separately from review, CPU checks and upstream release", async ({ page }) => {
  const run: FactoryProjectSnapshot["runs"][number] = { ...activeRun, assignment: 258, event: "workflow_dispatch", status: "queued" };
  const benchmark: NonNullable<FactorySnapshot["benchmarkWatch"]> = {
    id: "livebench", repository: "LiveBench/LiveBench", issue: 638, state: "review"
  };
  const payload = { ...watchedSnapshot(), benchmarkWatch: benchmark };
  payload.projects[0] = { ...portfolio, runs: [run] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const lab = page.locator('.factory-project[data-mode="benchmark-watch"]');
  const summary = lab.locator("summary");
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await expect(summary).toHaveAttribute("data-activity", "workflow");
  await expect(lab.locator(".factory-worker")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("Benchmark Reliability Lab");
  run.status = "in_progress";
  await refresh.click();
  await expect(summary).toHaveAttribute("data-activity", "reported");
  await expect(lab.locator(".factory-worker").first()).toBeVisible();
  await expect(page.locator('.factory-project__summary[data-activity="reported"]')).toHaveCount(1);
  Object.assign(run, idleRun);
  await refresh.click();
  await expect(summary).toContainText("Staged");
  await summary.click();
  const reader = lab.getByRole("region", { name: "Benchmark Reliability Lab details" });
  await expect(reader).toContainText("Awaiting independent check evidence");
  benchmark.check = { source: run.id, run: run.id + 1, state: "checking" };
  await refresh.click();
  await expect(summary).toHaveAttribute("data-activity", "workflow");
  await expect(lab.locator(".factory-worker")).toHaveCount(0);
  benchmark.check.state = "sign-off";
  await refresh.click();
  await expect(summary).toContainText("Owner review");
  await expect(reader).toContainText("Nothing submitted upstream");
  await expect(lab.getByRole("link", { name: "Order #258" })).toHaveAttribute("href", /issues\/258$/);
  await expect(lab.getByRole("link", { name: "Independent checks" })).toHaveAttribute("href", new RegExp(`runs/${run.id + 1}$`));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  payload.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await refresh.click();
  await expect(summary).toContainText("Unverified");
  await expect(lab).not.toContainText("Public checks passed");
  benchmark.check.source--;
  expect(isFactorySnapshot(payload)).toBe(false);
});

test("contribution rooms show separate next steps without turning upstream leads into active work", async ({ page }) => {
  const watched = watchedSnapshot();
  await page.route(snapshotUrl, (route) => route.fulfill({ json: watched }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const rooms = page.locator(".factory-project__summary");
  await expect(rooms).toHaveCount(6);
  await expect(rooms.nth(1)).toContainText("LLM research");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs");
  const spec = rooms.nth(4);
  const hf = rooms.nth(5);
  await expect(spec).toContainText("GitHub Spec Kit");
  await expect(spec).toContainText("Discuss scope");
  await expect(hf).toContainText("Sentence Transformers");
  await expect(hf).toContainText("Check overlap");
  await spec.click();
  const proposal = page.getByRole("region", { name: "GitHub Spec Kit details" });
  await expect(proposal.getByRole("link", { name: "github/spec-kit#5909" })).toHaveAttribute("href", "https://github.com/github/spec-kit/issues/5909");
  await expect(proposal.getByRole("link", { name: "Portfolio #232" })).toBeVisible();
  await proposal.getByRole("button", { name: "Next room" }).click();
  const idea = page.getByRole("region", { name: "Sentence Transformers details" });
  await expect(idea.getByRole("link", { name: "huggingface/sentence-transformers#4623" })).toHaveAttribute("href", "https://github.com/huggingface/sentence-transformers/pull/4623");
  await expect(idea.getByRole("link", { name: "Portfolio #233" })).toBeVisible();
  await expect(idea).toContainText("NDCG@10");
  expect(await idea.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(hf).toBeFocused();

  const maintenance = page.locator(".factory-maintenance");
  await maintenance.locator("summary").click();
  await expect(maintenance.locator(".factory-maintenance__rooms > li")).toHaveCount(6);
  watched.contributionWatches[1].state = "unverified";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(maintenance).toContainText("1 to check");
  await expect(hf).toContainText("Unverified");
  await expect(spec).toContainText("Discuss scope");
  watched.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(spec).toContainText("Unverified");
  await expect(hf).not.toContainText("Check overlap");
  watched.contributionWatches[0].repository = "another/target";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported or incomplete");
});

test("highlights separate public merges and deployments from readiness and unverified work", async ({ page }) => {
  const progress = {
    id: "spec-kit", assignments: 1, credits: 1, activity: { open: 0, pulls: [], leads: [], last: { number: 5919, merged: true } },
    team: { enabled: true, limit: 2340, used: 1, base: { state: "out-of-sync", pin: "a".repeat(40), fork: "a".repeat(40), upstream: "b".repeat(40) } }
  };
  const flow = { tickets: [], checkpoints: [], duplicateCI: 0, changes: [
    { number: 330, stage: "deployed", deployment: 12, credits: 30, smoke: "passed" },
    { number: 329, stage: "deployed", deployment: 11, credits: 20, smoke: "failed" },
    { number: 328, stage: "unconfirmed" }
  ] };
  const watched = watchedSnapshot();
  const data = { ...watched, projects: [{ ...portfolio, flow }, ...watched.projects.slice(1)], contributionProgress: [progress] };
  expect(isFactorySnapshot(data)).toBe(true);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: data }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./factory");
  const highlights = page.getByRole("region", { name: "Factory highlights" });
  const spec = page.locator("#factory-room-5 > summary");
  await expect(spec).toContainText("Merged #5919");
  await expect(highlights.getByRole("link", { name: /Sentence Transformers #4792/ })).toHaveAttribute("href", "https://github.com/huggingface/sentence-transformers/pull/4792");
  await expect(highlights.getByRole("link", { name: /#5919.*Merged/ })).toHaveAttribute("href", "https://github.com/github/spec-kit/pull/5919");
  await expect(highlights).toContainText("Deployed · #330");
  await expect(highlights).not.toContainText(/#328|#329/);
  await spec.click();
  const panel = page.getByRole("region", { name: "GitHub Spec Kit details" });
  await expect(panel.locator(".factory-project__lead")).toContainText("Fork out of sync");
  await expect(panel.getByRole("link", { name: "Public discussion" })).toHaveAttribute("href", "https://github.com/github/spec-kit/pull/5919");
  await expect(panel.locator(".factory-closeup")).toBeInViewport();
  expect((await panel.boundingBox())!.x).toBeGreaterThan((await spec.boundingBox())!.x);
  await page.keyboard.press("Escape");
  progress.activity.last = { number: 5921, merged: false };
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(highlights).not.toContainText(/#5919|#5921/);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 500 }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(highlights).not.toContainText("#330");
  await expect(highlights).toContainText("#4792");
});

test("the story groups recovered changes and keeps history separate from the rolling deployment feed", async ({ page }) => {
  const flow = { tickets: [], checkpoints: [], duplicateCI: 0, changes: [
    { number: 253, stage: "deployed", deployment: 11, credits: null, deployedAt: "2026-12-11T02:00:00Z" },
    { number: 322, stage: "deployed", deployment: 12, credits: null, deployedAt: "2026-12-12T02:00:00Z" },
    { number: 350, stage: "deployed", deployment: 13, credits: null, smoke: "failed" }
  ] };
  const data = { ...snapshot, projects: [{ ...portfolio, flow }] };
  expect(isFactorySnapshot(data)).toBe(true);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: data }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const story = page.getByRole("region", { name: "What the factory shipped" });
  const highlights = page.getByRole("region", { name: "Factory highlights" });
  await expect(highlights).toContainText("Deployed · #322");
  await highlights.getByRole("link", { name: /Portfolio story/ }).click();
  await expect(story.getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(story.getByRole("link", { name: /#322/ })).toBeVisible();
  await expect(story).not.toContainText("#350");
  await story.locator("summary").first().click();
  const recovered = story.getByRole("listitem").filter({ hasText: "#203" });
  await expect(recovered.getByRole("link", { name: /Original/ })).toHaveAttribute("href", /\/pull\/192$/);
  await expect(story.locator('a[href$="/pull/253"]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(story).not.toContainText("#322");
  await expect(recovered).toBeVisible();
  await page.goto("about:blank");
  await page.goto("./factory#factory-story");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(story.getByRole("heading", { level: 2 })).toBeInViewport();
});

test("shared fork stations reflect the Portfolio configuration, not an assignment or a skipped queue check", async ({ page }) => {
  const team = { enabled: true, limit: 2340, used: 0 };
  const progress = { id: "sentence-transformers", assignments: 0, credits: 0, team,
    activity: { open: 0, pulls: [], leads: [] } };
  const skipped = { ...idleRun, event: "schedule", jobs: [{ name: "agent", status: "completed", conclusion: "skipped", currentSteps: [] }] };
  const data = { ...watchedSnapshot(), projects: [{ ...portfolio, runs: [skipped],
    flow: { tickets: [{ number: 155, stage: "inspect", runId: 42 }], last: { runId: 42, stage: "incomplete" },
      changes: [], checkpoints: [], duplicateCI: 0 },
    policy: { ...policy, roles: [{ role: "builder", model: "shared-builder" }, { role: "scout", model: "scout-only" }] } }],
    contributionProgress: [progress], maintenance: undefined };
  expect(isFactorySnapshot(data)).toBe(true);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: data }));
  await page.goto("./factory");
  await page.locator("#factory-room-1 > summary").click();
  const reader = page.getByRole("region", { name: "Portfolio details" });
  await expect(reader).toContainText("Agent skipped");
  await expect(reader.getByRole("link", { name: "Last attempt" })).toHaveAttribute("href", /runs\/42$/);
  await expect(reader).toContainText("Incomplete");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("#155");
  await page.keyboard.press("Escape");
  const room = page.locator("#factory-room-6");
  await room.locator(":scope > summary").click();
  await expect(room.locator(":scope > summary")).toHaveAttribute("data-activity", "idle");
  await room.getByText(/Configured stations · Shared/).click();
  const stations = room.getByRole("list", { name: "Configured agent stations" });
  await expect(stations).toContainText("shared-builder");
  await expect(stations).not.toContainText("scout-only");
  data.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(room).not.toContainText("Configured stations");
  await expect(page.getByRole("region", { name: "Active work" })).not.toContainText("#155");
  data.generatedAt = now.toISOString();
  team.enabled = false;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(room).not.toContainText("Configured stations");
  await expect(room).toContainText("Fork team: off");
});

test("upstream rooms keep scouting through approval, review and merge without inventing workers or double billing", async ({ page }) => {
  const submission = { number: 5920, head: "a".repeat(40), draft: false, review: "waiting", checks: "approval", approvals: 4 };
  const progress = { id: "spec-kit", assignments: 1, credits: 295.66, activity: {
    open: 1, pulls: [submission], leads: [{ number: 44, invited: true, comments: 1 }] } };
  const observed = { ...snapshot, policy: { ...policy, jobLimit: 1000, detectionLimit: 100,
    runtime: { calls: 250, agentMinutes: 45, jobMinutes: 60, reservation: 1170 } },
    contributionWatches: [{ id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
      { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "overlap" }],
    contributionProgress: [progress, { id: "sentence-transformers", assignments: 2, credits: 623.29, activity: null }] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: observed }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const projects = page.locator(".factory-project__summary");
  const spec = projects.nth(1);
  await expect(spec).toContainText("CI approval");
  await expect(spec).toHaveAttribute("data-activity", "idle");
  await expect(projects.nth(2)).toContainText("Unverified");
  await spec.click();
  const details = page.getByRole("region", { name: "GitHub Spec Kit details" });
  await expect(details.getByRole("link", { name: "github/spec-kit#5920" })).toHaveAttribute("href", "https://github.com/github/spec-kit/pull/5920");
  await expect(details).toContainText("4 workflows need maintainer approval");
  await details.getByText("Fork usage and limits").click();
  await expect(details).toContainText("295.66 estimated credits");
  await expect(details).toContainText("1,170 reserved");
  await expect(details.getByRole("link", { name: "github/spec-kit#44" })).toHaveAttribute("href", "https://github.com/github/spec-kit/issues/44");
  await page.locator(".factory-details > summary").click();
  await expect(page.locator(".factory-budget")).toContainText("318.23 known", { useInnerText: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const refresh = page.getByRole("button", { name: "Refresh data" });
  submission.review = "feedback";
  await refresh.click();
  await expect(spec).toContainText("Feedback");
  await expect(details).toContainText("Inspect review feedback");
  Object.assign(progress.activity, { open: 0, pulls: [], last: { number: 5920, merged: true } });
  await refresh.click();
  await expect(spec).toContainText("Merged");
  await expect(details).toContainText("github/spec-kit#44");
  await expect(details).not.toContainText("CI approval needed");
  observed.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await refresh.click();
  await expect(spec).toContainText("Unverified");
  await expect(details).not.toContainText("github/spec-kit#5920");
  await expect(details).not.toContainText("github/spec-kit#44");
});

test("a funded fork shows its own limits, live agent and independent sign-off without advertising upstream delivery", async ({ page }) => {
  const fork = { ...activeRun, event: "workflow_dispatch", assignment: 232, fork: { number: 123, kind: "issue", staged: false } };
  const team = { enabled: true, limit: 2340, used: null };
  const observed = { ...snapshot, projects: [{ ...portfolio, runs: [fork],
    policy: { ...policy, coordinated: true, continuations: true, secondary: true, runtime: {
      calls: 250, agentMinutes: 45, jobMinutes: 60, reservation: 1170
    } } }], contributionWatches: [{ id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" }],
    contributionProgress: [{ id: "spec-kit", assignments: 1, credits: null, team, activity: { open: 0, pulls: [], leads: [] } }] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: observed }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const rooms = page.locator(".factory-project__summary");
  await expect(rooms.nth(0)).not.toHaveAttribute("data-activity", "reported");
  await expect(rooms.nth(1)).toHaveAttribute("data-activity", "reported");
  await rooms.nth(1).click();
  const details = page.getByRole("region", { name: "GitHub Spec Kit details" });
  await expect(details).toContainText("Unknown usage / 2,340");
  await expect(details).toContainText("No automatic submission");
  Object.assign(fork, { status: "completed", conclusion: "success", jobs: [] });
  Object.assign(team, { used: 312, check: { source: fork.id, run: 505, state: "sign-off" } });
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(rooms.nth(1)).toHaveAttribute("data-activity", "idle");
  await expect(details).toContainText("312 / 2,340");
  await expect(details.getByRole("link", { name: "Independent fork checks" })).toHaveAttribute("href", /runs\/505$/);
  await expect(details).toContainText("Read the patch before any submission");
  Object.assign(team, { check: undefined, base: { state: "out-of-sync", pin: "a".repeat(40),
    upstream: "b".repeat(40), fork: "a".repeat(40) } });
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(details).toContainText("Fork out of sync");
  await expect(details.getByRole("link", { name: "Compare for review" })).toHaveAttribute("href", /github\/spec-kit\/compare\/a{40}\.\.\.b{40}$/);
  Object.assign(team, { base: { state: "review-base", pin: "a".repeat(40), upstream: "b".repeat(40), fork: "b".repeat(40) } });
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(details).toContainText("A new automatic grant requires review");
  await page.locator(".factory-details > summary").click();
  await expect(page.locator(".factory-budget")).toContainText("Shared scheduler: on");
  await expect(page.locator(".factory-budget")).toContainText("Backup review: Copilot");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

function caseSnapshot(scope: string) {
  const at = now.toISOString();
  const seconds = { inference: 90, ci: 200, deployment: 0, decision: 0, blocked: 3600, review: 45,
    capacity: 0, preparation: 12, unknown: 110 };
  const controller: CaseReport = {
    mode: "observe", at,
    cases: [{ id: "run-50", root: 248, item: 249, run: 55, attempts: 3, scope,
      asOf: at, since: at, deadline: at, reason: "expired", action: "inspect", actor: "owner",
      eligibleAt: null, alert: true, urgent: true, admittedAt: new Date(+now - 86400000).toISOString(),
      deployedAt: null, manual: 0, attribution: "unknown", rejected: true, recovered: false,
      receipts: [{ kind: "order", number: 248, id: 39734750208, actor: "unknown" }],
      comparison: "difference", capacitySeconds: 0, clock: seconds, incident: false }],
    metrics: { admitted: 1, mature: 1, unknown: 1, unattended: 0, unattendedPercent: 0, interventions: 0,
      interventionsPerDelivery: null, measuredDeliveries: 0, recovered: 0, rejected: 1, recoveryPercent: 0,
      held: 0, expired: 1, incidents: 0, capacitySeconds: 0, seconds },
    ci: { completed: 1, samples: [{ run: 84, baseline: 42, suite: 610, total: 720 }] },
    releases: { failures: 0, incidents: 0, recovered: 0, recoverySeconds: 0, rollbacks: 0, corrections: 0, incomplete: true },
    comparisons: [{ at, matched: 0, different: 1, unknown: 0 }]
  };
  const payload = { ...snapshot, projects: [{ ...portfolio, flow: { controller, tickets: [], checkpoints: [], changes: [], duplicateCI: 0 } }] };
  return { payload, controller };
}

test("every supported order scope preserves the factory floor on a cold visit", async ({ page }) => {
  for (const scope of ["portfolio", ...ticketScopes]) {
    expect(isFactorySnapshot(caseSnapshot(scope).payload), `case scope: ${scope}`).toBe(true);
  }
  expect(isFactorySnapshot(caseSnapshot("unsupported").payload)).toBe(false);
  const { payload } = caseSnapshot("live");
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.goto("./factory");
  await expect(page.getByRole("navigation", { name: "Factory floor map" }).getByText("Portfolio", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Portfolio outcomes" })).toContainText("live · 3 attempts");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the case panel counts a replacement once and withdraws the exception list on invalid evidence", async ({ page }) => {
  const { payload, controller } = caseSnapshot("portfolio");
  expect(isFactorySnapshot(payload)).toBe(true);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const panel = page.getByRole("region", { name: "Portfolio outcomes" });
  await expect(panel.getByText("Verified unattended in 24 h")).not.toBeVisible();
  await expect(panel).toContainText("Observation only");
  await expect(panel).toContainText("of 1 observed cases");
  await expect(panel).toContainText("Evidence expired");
  await expect(panel.getByRole("link", { name: "#249" })).toHaveAttribute("href", /\/issues\/249$/);
  await expect(panel.getByRole("link", { name: "order (unknown)" })).toHaveAttribute("href", /\/issues\/248#event-39734750208$/);
  await expect(panel.getByRole("button")).toHaveCount(0);
  await panel.locator("summary").click();
  await expect(panel.getByText("Verified unattended in 24 h")).toBeVisible();
  await expect(panel).toContainText("1 differed");
  await expect(panel).toContainText("Incident coverage incomplete");
  await expect(panel.getByRole("table")).toContainText("42s");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const row = controller.cases[0];
  row.handoff = { source: 50 };
  Object.assign(row, { reason: "eligible", action: "build", actor: "controller", urgent: false, alert: false });
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel).toContainText("Eligible for draft verification");
  await expect(panel.getByRole("link", { name: "Interrupted order" })).toHaveAttribute("href", /runs\/50$/);
  row.handoff.run = 55;
  row.reason = "running";
  row.action = "wait";
  row.actor = "worker";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel.getByRole("link", { name: "Automatic handoff" })).toHaveAttribute("href", /runs\/55$/);
  row.handoff.run = 50;
  expect(isFactorySnapshot(payload)).toBe(false);
  delete row.handoff;
  Object.assign(controller.cases[0], { incident: true, incidentRuns: [50733396986], action: "done", actor: "none",
    reason: "restored", urgent: false, alert: false });
  controller.metrics.incidents = 1;
  controller.metrics.expired = 0;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel).toContainText("Recovery confirmed on a later, live-verified deployment");
  await expect(panel.getByRole("link", { name: "Affected deployment 50733396986" })).toHaveAttribute("href", /runs\/50733396986$/);
  controller.metrics.unattended = 1;
  expect(isFactorySnapshot(payload)).toBe(false);
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test("maintenance explains an idle room, preserves the review boundary and withdraws stale claims", async ({ page }) => {
  const maintenance = {
    enabled: true,
    rooms: [{ id: portfolio.id, state: "setup", since: now.toISOString(), runId: 31, probe: 32 },
      { id: pilot.id, state: "paused", since: now.toISOString() }],
    lessons: [{ id: portfolio.id, state: "usage", next: "setup", since: new Date(+now - 15 * 60000).toISOString(), until: now.toISOString() }],
    attempts: [{ runId: 33, kind: "handoff", source: 21, state: "sign-off", check: 34 }],
    noChange: { count: 4, minutes: 50, credits: null }, unreviewed: [21], slowest: { runId: 21, minutes: 39 }
  };
  const checked = { ...snapshot, projects: [portfolio, { ...pilot, policy: { ...policy, recurring: false, paused: true } }], maintenance };
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route(snapshotUrl, (route) => route.fulfill({ json: checked }));
  await page.goto("./factory");
  const panel = page.locator(".factory-maintenance");
  await panel.locator("summary").click();
  await expect(panel).toContainText("1 to check");
  await expect(panel).toContainText("Install failed");
  await expect(panel).toContainText("Intentional pause");
  await expect(panel).toContainText("4 no-change runs · 50 min · cost unknown");
  await expect(panel).toContainText("15 min observed");
  await expect(panel.getByRole("link", { name: "Diagnostic checks" })).toHaveAttribute("href", /\/runs\/32$/);
  await expect(panel.getByRole("link", { name: /supervisor review required/ })).toHaveAttribute("href", /\/runs\/33$/);
  await expect(panel.getByRole("link", { name: "Test results" })).toHaveAttribute("href", /\/runs\/34$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: {
    ...checked, maintenance: { ...maintenance, attempts: [{ ...maintenance.attempts[0], check: undefined }] }
  } }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel).toContainText("Unverified");
  await expect(panel.getByRole("link")).toHaveCount(0);
});

test("factory memory separates repeated briefs from checks, surfaces review outages and hides invalid observations", async ({ page }) => {
  const entry = { id: 43, base: "a".repeat(40), intent: "improve", focus: "storage and reload", noChange: false,
    probes: ["note/load/blocked gap"], next: "note/save/offline", prior: 42 };
  const memory = { advisory: false, eligible: 4, recorded: 2, tagged: 2, sameBrief: 1, sameProbe: 0, noChange: 0,
    stops: [{ runId: 79, cause: "proof", remedy: "Complete the assessment before starting a fresh reviewer." }],
    repeatCredits: 0, recent: [entry, { ...entry, id: 42, prior: undefined, noChange: true, probes: ["note/open/desktop ok"], next: undefined }] };
  const project = { ...portfolio, policy: { ...policy, jobLimit: 1000, detectionLimit: 100, autoMerge: true, parallel: true,
    runtime: { calls: 250, agentMinutes: 45, jobMinutes: 60, reservation: 1170 } },
    delivery: { number: 240, state: "review-failed", receipt: { id: 1234, at: now.toISOString() } },
    backlog: [{ number: 240, kind: "pull", title: "Project descriptions" }], memory,
    flow: { tickets: [{ number: 240, stage: "review", runId: 81, postCiMinutes: 19 }], checkpoints: [], duplicateCI: 0,
      changes: [{ number: 238, stage: "deployed", deployment: 80, credits: 438.3, postCiMinutes: 313 }],
      performance: { credits: 2500, delivered: 2, recovered: 1, validations: 3, passed: 2 },
      metrics: { waitingAfterCi: 1, overdueAfterCi: 0, unmeasuredTickets: 0, oldestPostCiMinutes: 19,
        deliverySamples: 2, medianDeliveryMinutes: 327, creditsPerDelivery: 1250, firstPassPercent: 66.67 } } };
  const payload = { ...snapshot, projects: [project], maintenance: { enabled: true, rooms: [{ id: "portfolio",
    state: "held", since: now.toISOString() }], lessons: [], attempts: [], unreviewed: [39],
    handoffs: [{ source: 39, base: entry.base, digest: "c".repeat(64), expiresAt: new Date(+now + 3600000).toISOString() }],
    noChange: { count: 1, minutes: 5, credits: 110 } } };
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  const room = await openPortfolio(page);
  await expect(room).toContainText("313 min from both checks passing to live");
  await expect(room).toContainText("19 min since both checks passed");
  await expect(room).not.toContainText("Waiting for review of the current revision");
  const panel = page.locator(".factory-maintenance");
  await panel.locator("summary").click();
  await expect(panel).toContainText("1 to check");
  await expect(panel.getByRole("link", { name: "Inspect PR #240" })).toHaveAttribute("href", /\/pull\/240#issuecomment-1234$/);
  await expect(panel).toContainText("0.80 deliveries per 1,000");
  await expect(panel).toContainText("2 of 3 first draft validations passed");
  await expect(panel).toContainText("0 of 1 measured post-CI waits exceed 120 min; goal: zero.");
  await expect(panel).toContainText("Median time to live: 327 min (2 automatic deliveries measured)");
  await expect(panel).toContainText("First draft pass rate: 66.67%; initial goal: 90%");
  await expect(panel).toContainText("1250 estimated credits per delivery");
  await expect(panel).toContainText("Saved before review · not approved");
  await expect(panel.getByRole("link", { name: "Original base aaaaaaa" })).toHaveAttribute("href", /\/commit\/a{40}$/);
  await expect(panel).toContainText("c".repeat(64));
  await expect(panel).toContainText("Observation only");
  await expect(panel.getByRole("link", { name: "Review evidence · 79" })).toHaveAttribute("href", /\/runs\/79$/);
  await expect(panel).toContainText("Complete the assessment before starting a fresh reviewer.");
  const search = panel.getByRole("searchbox");
  await search.fill("blocked");
  await expect(panel.getByRole("link", { name: "Run 42" })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Prior brief" })).toHaveAttribute("href", /\/runs\/42$/);
  await expect(panel).toContainText("Suggested, not tested: note / save / offline");
  await page.locator(".factory-details > summary").click();
  await expect(page.locator(".factory-budget")).toContainText("250 pooled model calls");
  await expect(page.locator(".factory-budget")).toContainText("Two disjoint teams need 2,340 credits");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  memory.recent[0].probes = ["not an observation"];
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel).toContainText("Unverified");
  await expect(search).toHaveCount(0);
  await expect(panel.getByRole("link")).toHaveCount(0);
});

test("3.0 tracks distinct deployments, earlier weeks and expiring source lookups without granting a retry", async ({ page }) => {
  const at = (days: number) => new Date(+now - days * 86400000).toISOString();
  const current = { at: at(0), delivered: 0, recovered: 0, passed: 0, validations: 0, waitingAfterCi: 0,
    overdueAfterCi: 0, unmeasuredTickets: 2, medianDeliveryMinutes: null, creditsPerDelivery: null };
  const payload: FactorySnapshot = { ...snapshot, maintenance: {
    enabled: true, rooms: [{ id: "portfolio", state: "held", since: at(1) }], lessons: [], unreviewed: [],
    attempts: [], noChange: { count: 0, minutes: 0, credits: 0 }
  }, projects: [{ ...portfolio, flow: {
    tickets: [{ number: 249, stage: "review", historyUntil: at(-1) }, { number: 248, stage: "review", historyUntil: null }],
    checkpoints: [], duplicateCI: 0, changes: [],
    performance: { delivered: 0, recovered: 0, credits: null, validations: 0, passed: 0 },
    metrics: { waitingAfterCi: 0, overdueAfterCi: 0, unmeasuredTickets: 2, oldestPostCiMinutes: null,
      deliverySamples: 0, medianDeliveryMinutes: null, creditsPerDelivery: null, firstPassPercent: null },
    progress: { since: at(14), deliveries: [{ number: 245, deployment: 80, deployedAt: at(10), recovered: true }],
      daily: [current, { ...current, at: at(2) }, { ...current, at: at(9), delivered: 1, recovered: 1,
        passed: 2, validations: 3, creditsPerDelivery: 501.25, medianDeliveryMinutes: 89 }] }
  } }] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const panel = page.locator(".factory-maintenance");
  await panel.locator("summary").click();
  await expect(panel).toContainText("Source not verified in the seven-day lookup");
  await expect(panel).toContainText(`Source leaves the seven-day lookup at ${new Date(at(-1)).toUTCString()}`);
  await expect(panel).toContainText("No measured post-CI waits");
  const rollout = panel.getByRole("region", { name: "Factory 3.0 progress" });
  await expect(rollout.getByRole("progressbar")).toHaveAttribute("value", "1");
  await expect(rollout.getByRole("link", { name: "#245 deployment" })).toHaveAttribute("href", /\/actions\/runs\/80$/);
  await expect(rollout).toContainText("Estimated credits per delivery: unknown");
  await rollout.getByLabel("Compare with").selectOption(at(9));
  await expect(rollout).toContainText("2 of 3 first checks passed");
  await expect(rollout).toContainText("Estimated credits per delivery: 501.25");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  payload.generatedAt = at(1);
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(panel).toContainText("Unverified");
  await expect(rollout).toHaveCount(0);
});

test("a staged assignment counts once and lights only its own room while the agent actually runs", async ({ page }) => {
  const run = { ...activeRun, assignment: 233, event: "workflow_dispatch" };
  const payload = { ...snapshot, projects: [{ ...portfolio, runs: [run] }], contributionWatches: [
    { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "paused" }
  ] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: payload }));
  await page.goto("./factory");
  const rooms = page.locator(".factory-project__summary");
  await expect(rooms.first()).toHaveAttribute("data-activity", "idle");
  await expect(rooms.last()).toHaveAttribute("data-activity", "reported");
  await expect(page.locator(".factory-work")).toHaveCount(1);
  await expect(page.locator(".factory-work")).toContainText("Sentence Transformers · Staged example");
  run.status = "queued";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(rooms.last()).toHaveAttribute("data-activity", "workflow");
  payload.generatedAt = new Date(+now - 31 * 60000).toISOString();
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(rooms.last()).toHaveAttribute("data-activity", "unverified");
});

test("rooms distinguish current work on the floor from scheduling and past outcomes inside", async ({ page }) => {
  const empty = { ...portfolio, backlog: [], runs: [{ ...idleRun, conclusion: "skipped" }] };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [empty, pilot] } }));
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("./factory");
  const rooms = page.locator(".factory-project__summary");
  const regular = rooms.filter({ hasText: "Portfolio" });
  const manual = rooms.filter({ hasText: pilot.name });
  await expect(regular.getByText("Idle", { exact: true })).toBeVisible();
  await expect(manual.getByText("Pilot open", { exact: true })).toBeVisible();
  await expect(manual).not.toContainText(/queued|review/i);
  for (const room of [regular, manual]) await expect(room.locator(".factory-workshop__scene")).toBeVisible();
  await expect(page.locator(".factory-project[open]")).toHaveCount(0);
  await manual.click();
  const pilotReader = page.getByRole("region", { name: `${pilot.name} details` });
  await expect(pilotReader).toContainText("Manual only");
  await expect(pilotReader).toContainText("1 open item");
  await expect(pilotReader).toContainText("Last run: failure");
  await expect(pilotReader).not.toContainText("Hourly");
  await expect(page.getByRole("link", { name: "#146 Readiness review" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Factory floor" })).toContainText("No verified scout decision");
  await expect(page.getByRole("region", { name: "Factory floor" })).not.toContainText("/factory approve-sdk");
  await regular.click();
  const regularReader = page.getByRole("region", { name: "Portfolio details" });
  await expect(regularReader).toContainText("Hourly");
  await expect(regularReader).toContainText("Last run: skipped");
  await expect(page.getByText(/each hour.*explorer.*redesigns/i)).toBeVisible();
  await expect(page.getByText("Automatic delivery off.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("only an enabled Portfolio reports automatic delivery and a failed refresh withdraws it", async ({ page }) => {
  const enabled = { ...policy, autoMerge: true };
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: { ...snapshot, projects: [{ ...portfolio, policy: enabled }, { ...pilot, policy: enabled }] }
  }));
  const project = await openPortfolio(page);
  await expect(project).toContainText("Automatic delivery on.");
  await expect(project).toContainText("merge and deploy after independent review");
  await expect(page.locator(".factory-details__hint")).toContainText("Portfolio auto-merge on");
  const sdk = page.locator(".factory-project").filter({ hasText: pilot.name });
  await sdk.locator(".factory-project__summary").click();
  await expect(sdk).not.toContainText("Automatic delivery");
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toContainText("HTTP 503");
  await expect(project).not.toContainText("Automatic delivery on");
  await expect(page.locator(".factory-details__hint")).not.toContainText("auto-merge on");
});

test("a promoted PR shows the missing gate and automatically transitions to current-base CI without claiming agent work", async ({ page }) => {
  const show = async (delivery: NonNullable<FactoryProjectSnapshot["delivery"]>) => {
    const project = { ...portfolio, policy: { ...policy, autoMerge: true },
      backlog: [{ number: 169, kind: "pull", title: "View switcher" }], delivery };
    await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [project] } }));
  };
  const pending = { number: 169, runId: 520 };
  await show({ ...pending, state: "approval" });
  await page.setViewportSize({ width: 320, height: 844 });
  const project = await openPortfolio(page);
  const summary = project.locator(".factory-project__summary");
  await expect(summary).toContainText("CI approval");
  await expect(summary).not.toContainText("Last run: success");
  await expect(project).toContainText("Approve workflows to run");
  await expect(project.getByRole("link", { name: "Open check run" })).toHaveAttribute("href", /\/actions\/runs\/520$/);
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await show({ ...pending, state: "review-needed" });
  await refresh.click();
  await expect(project).toContainText("@codex review");
  await expect(project).not.toContainText("Approve workflows to run");
  await show({ number: 169, state: "review-failed" });
  await refresh.click();
  await expect(summary).toContainText("Review unavailable");
  await expect(project).toContainText("No verdict");
  await expect(project).not.toContainText("Changes needed");
  await expect(project.getByRole("link", { name: "Open check run" })).toHaveCount(0);
  await expect(project.getByRole("link", { name: "#169", exact: true }).first()).toHaveAttribute("href", /\/pull\/169$/);
  await show({ number: 169, state: "validating", runId: 521, check: { id: 521, status: "in_progress", createdAt: now.toISOString() } });
  await refresh.click();
  await expect(summary).toContainText("Rechecking");
  await expect(summary).toHaveAttribute("data-activity", "workflow");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("Testing current merge");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await refresh.click();
  await expect(summary).toContainText("Unverified");
  await expect(project.getByRole("link", { name: "Open check run" })).toHaveCount(0);
});

test("a real return explains the rejected evaluation, the bounded retry and when it stops", async ({ page }) => {
  const show = async (repair: NonNullable<FactoryProjectSnapshot["repair"]>) => {
    const project = { ...portfolio, policy: { ...policy, autoMerge: true }, backlog: [], repair };
    await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [project] } }));
  };
  const failure = { reason: "revise", evaluation: 170 } as const;
  await show({ ...failure, state: "queued" });
  await page.setViewportSize({ width: 320, height: 844 });
  const project = await openPortfolio(page);
  const summary = project.locator(".factory-project__summary");
  await expect(summary).toContainText("Repair queued");
  await expect(project.locator(".factory-project__plates")).toContainText("1 retry left");
  await expect(project.locator(".factory-project__plates")).not.toContainText("Queue empty");
  await expect(project).toContainText("next eligible slot");
  await expect(project.getByRole("link", { name: "Failed evaluation" })).toHaveAttribute("href", /\/actions\/runs\/170$/);
  await expect(project.getByRole("link", { name: "Correction run" })).toHaveCount(0);
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await show({ reason: "finding", state: "queued", evaluation: 173 });
  await refresh.click();
  await expect(project.getByRole("link", { name: "Discovery run" })).toHaveAttribute("href", /\/actions\/runs\/173$/);
  await expect(project).not.toContainText("Failed evaluation");
  await show({ ...failure, state: "requested", attempt: 203 });
  await refresh.click();
  await expect(project.locator(".factory-project__plates")).toContainText("Retry 1 of 1");
  await expect(summary).toHaveAttribute("data-activity", "idle");
  await expect(project.getByRole("link", { name: "Correction run" })).toHaveAttribute("href", /\/actions\/runs\/203$/);
  await show({ ...failure, state: "stopped", attempt: 203 });
  await refresh.click();
  await expect(summary).toContainText("Repair stopped");
  await expect(project).toContainText("A maintainer needs to inspect");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await refresh.click();
  await expect(summary).toContainText("Unverified");
  await expect(project.getByRole("link", { name: "Correction run" })).toHaveCount(0);
});

test("the scout asks the owner only about a fresh lead and sends them to the exact local ticket", async ({ page }) => {
  const scout = { issue: 146, commentId: 123, checkedAt: now.toISOString(), checked: 7 };
  const show = async (status: NonNullable<FactoryProjectSnapshot["scout"]>) => {
    await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [{ ...pilot, scout: status }] } }));
  };
  await show({ ...scout, state: "watching", candidate: null });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("./factory");
  const summary = page.locator(".factory-project__summary");
  await expect(summary).toContainText("Watching");
  await summary.click();
  await expect(page.locator(".factory-project__lead")).toContainText("No action needed");
  const room = page.getByRole("region", { name: "Factory floor" });
  await expect(room).not.toContainText("/factory approve-sdk");
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await show({ ...scout, state: "candidate", candidate: 1234 });
  await refresh.click();
  await expect(summary).toContainText("Owner decision");
  await expect(room.getByRole("link", { name: "Portfolio #146" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/146#issuecomment-123");
  await expect(room.getByRole("link", { name: "modelcontextprotocol/typescript-sdk#1234" })).toHaveAttribute("href", "https://github.com/modelcontextprotocol/typescript-sdk/issues/1234");
  await expect(room).toContainText("Repository owner");
  await expect(room).toContainText("/factory approve-sdk 1234");
  await expect(room).toContainText("/factory skip-sdk 1234");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await show({ ...scout, checkedAt: "2026-12-12T23:59:00Z", state: "candidate", candidate: 1234 });
  await refresh.click();
  await expect(page.locator(".factory-project__lead")).toContainText("Scan out of date");
  await expect(room).not.toContainText("/factory approve-sdk");
  await show({ ...scout, state: "report", candidate: 1234, runId: 777 });
  await refresh.click();
  await expect(room.getByRole("link", { name: "Check Actions" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/actions/runs/777");
  await expect(room).not.toContainText("/factory approve-sdk");
});

test("Reticle waits for assignment without prompting for a command or showing an agent before it runs", async ({ page }) => {
  const sdk = { ...pilot, policy: { ...policy, recurring: false, paused: true } };
  const reticle: FactoryProjectSnapshot = {
    ...portfolio, id: "reticle", name: "Reticle", mode: "staged-repair", repository: "sidagarwal-labs/reticle",
    upstream: "reticlehq/reticle", baseline: "a".repeat(40), runs: [],
    backlog: [{ number: 170, kind: "issues", title: "Reticle work order" }]
  };
  const base = { ticket: 170, candidate: 2271, checkedAt: now.toISOString(), baselineRun: 440,
    discovery: { checked: 5, complete: true, leads: [{ number: 3001, invited: false }] } };
  const show = async (order: NonNullable<FactoryProjectSnapshot["workOrder"]>) => {
    await page.route(snapshotUrl, (route) => route.fulfill({
      json: { ...snapshot, projects: [portfolio, { ...reticle, workOrder: order }, sdk] }
    }));
  };
  await show({ ...base, state: "checking", check: { id: 440, createdAt: now.toISOString(), status: "in_progress" } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("./factory");
  const work = page.getByRole("region", { name: "Active work" });
  const room = page.locator('.factory-project[data-mode="staged-repair"]');
  const paused = page.locator('.factory-project[data-mode="staged-review"]');
  const refresh = page.getByRole("button", { name: "Refresh data" });
  await expect(work).toContainText("Reticle · Fork baseline");
  await expect(work).toContainText("no AI credits");
  await expect(work.getByRole("link", { name: "Run 440" })).toHaveAttribute("href", /\/actions\/runs\/440$/);
  await expect(room.locator(".factory-project__summary")).toContainText("Checking fork");
  await expect(room.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  await expect(paused.locator(".factory-workshop__state")).toHaveText("Paused");
  await expect(paused.locator(".factory-worker").first()).toHaveCSS("animation-name", "none");
  await paused.locator(".factory-project__summary").click();
  await expect(paused).not.toContainText(/Auto scout|approve-sdk|Watching|Manual only/);
  await expect(paused.getByRole("link", { name: /Run 48672681820/ })).toBeVisible();
  await room.locator(".factory-project__summary").click();
  await expect(room.getByRole("link", { name: "reticlehq/reticle#3001" })).toHaveAttribute("href", "https://github.com/reticlehq/reticle/issues/3001");
  await expect(room).not.toContainText("Automatic delivery");
  await show({ ...base, state: "approval" });
  await refresh.click();
  await expect(room).toContainText("Waiting for an updated assignment check");
  await expect(room).not.toContainText("/factory build-reticle");
  await show({ ...base, state: "unassigned" });
  await refresh.click();
  await expect(room).toContainText("Waiting for a Reticle maintainer");
  await expect(room).toContainText("No further comment needed");
  await expect(work).toContainText("No active runs");
  await show({ ...base, state: "assigned" });
  await refresh.click();
  await expect(room.locator(".factory-workshop__state")).toHaveText("Assigned");
  await expect(room).toContainText("starts automatically");
  await expect(room).not.toContainText(/Owner decision|Claim first|\/factory build-reticle/);
  await expect(room.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  await expect(work).toContainText("No active runs");
  await expect(room.getByRole("link", { name: "Portfolio #170" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/170");
  const checked = { ...base, runId: 450, validationRun: 451, commentCount: 2 };
  await show({ ...checked, state: "review", digest: "b".repeat(64) });
  await refresh.click();
  await expect(room).toContainText("personally certify the DCO");
  await expect(room).toContainText("discussion: 2");
  await expect(room.getByRole("link", { name: /How to sign off/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await show({ ...checked, state: "publishing", publicationRun: 452, check: { id: 452, status: "in_progress", createdAt: now.toISOString() } });
  await refresh.click();
  await expect(work).toContainText("Reticle · Fork push");
  await expect(room.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  await show({ ...checked, state: "published", publicationRun: 452 });
  await refresh.click();
  await expect(room.getByRole("link", { name: "Open verified fork branch" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/reticle/tree/factory/reticle-2271-451");
  await expect(room).toContainText("upstream submission stay manual");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await refresh.click();
  await expect(room).toContainText("Unverified");
  await expect(room).not.toContainText("Assignment verified");
});

test("learning shows reviewed evidence as a suggestion, never a live assignment", async ({ page }) => {
  const goal = "Can a first-time visitor find a relevant project, understand my contribution and reach the demo or source easily on a phone?";
  const learning = { goal, focus: "mobile layout", intent: "improve", outcomes: [{ number: 158, outcome: "merged" }] };
  await page.setViewportSize({ width: 320, height: 844 });
  await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [{ ...portfolio, learning }, pilot] } }));
  const project = await openPortfolio(page);
  await expect(project).toContainText(goal);
  await expect(project).toContainText("Suggested focus: mobile layout");
  await expect(project).toContainText("Explore a new capability or redesign");
  await expect(project.getByRole("link", { name: "#158" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/158");
  await expect(page.getByRole("region", { name: "Active work" })).not.toContainText("mobile layout");
  await expect(page.locator(".factory-project").filter({ hasText: pilot.name })).not.toContainText(goal);
  const repair = { reason: "finding", evaluation: 22, state: "queued" };
  await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [{ ...portfolio, learning, repair, policy: { ...policy, autoMerge: true } }] } }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(project).toContainText("Repair queued");
  await expect(project).not.toContainText("Suggested focus");
  await expect(project).toContainText(goal);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("a validated checkpoint needs sign-off, and verified replacement delivery is not a decline or live inference", async ({ page }) => {
  const project: FactoryProjectSnapshot = { ...portfolio,
    learning: { focus: "navigation", outcomes: [
      { number: 189, outcome: "merged" }, { number: 186, outcome: "resolved" },
      { number: 183, outcome: "resolved" }, { number: 182, outcome: "merged" },
      { number: 179, outcome: "resolved", replacement: 182 }
    ] },
    flow: {
      checkpoints: [{ source: 505, stage: "sign-off", runId: 506 }], duplicateCI: 1,
      tickets: [{ number: 155, stage: "supervised" }],
      changes: [{ number: 182, stage: "deployed", deployment: 507, ticket: 175, claimMinutes: 17, deliveryMinutes: 42, credits: 722.55 }]
    }
  };
  await page.setViewportSize({ width: 320, height: 844 });
  await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [project] } }));
  const room = await openPortfolio(page);
  await expect(room.locator(".factory-project__summary")).toContainText("Sign-off");
  await expect(room).toContainText("A maintainer must review and publish");
  await expect(room).toContainText("17 min to first claim");
  await expect(room).toContainText("42 min from ticket to live");
  await expect(room).toContainText("722.55 credits");
  await expect(room).toContainText("Supervised");
  await expect(room).toContainText("#179 · superseded by #182");
  await expect(room.getByRole("link", { name: "Deployed" })).toHaveAttribute("href", /runs\/507$/);
  await expect(room).not.toContainText(/declined|Agent active/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.route(snapshotUrl, (route) => route.fulfill({ json: { ...snapshot, projects: [{
    ...project, flow: { ...project.flow, changes: [{ number: 182, stage: "deployed" }] }
  }] } }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported");
  await expect(room).not.toContainText("Sign-off");
});

test("idle workers take breaks without typing, with a pause button and reduced-motion support", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("./factory");
  const room = page.locator(".factory-workshop__scene");
  const workers = room.locator(".factory-worker");
  const animationStates = () => room.evaluate((el) => [...new Set(el.getAnimations({ subtree: true }).map((a) => a.playState))]);
  await expect(workers).toHaveCount(2);
  for (const worker of await workers.all()) {
    await expect(worker.locator(".factory-worker__eyes")).not.toHaveCSS("animation-name", "none");
  }
  await expect(room.locator(".factory-worker__cup").first()).not.toHaveCSS("animation-name", "none");
  await expect(room.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  await expect(room.locator(".factory-workshop__belt")).toHaveCSS("animation-name", "none");
  await page.getByRole("button", { name: "Pause animations" }).press("Enter");
  await expect.poll(animationStates).toEqual(["paused"]);
  await page.getByRole("button", { name: "Resume animations" }).press("Enter");
  await expect.poll(animationStates).toEqual(["running"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(animationStates).toEqual([]);
  await expect(page.getByRole("button", { name: "Pause animations" })).toHaveCount(0);
});

test("the project opens to a truthful factory floor and its queued work", async ({ page }) => {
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

test("only a fresh, reported agent job makes the workers type and the conveyor move", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const waiting = { ...activeRun, id: activeRun.id + 1, status: "queued", jobs: [] };
  const runs = [waiting, activeRun];
  const budget: FactorySnapshot["budget"] = { knownCredits: 0, complete: false, state: "unknown", nextEligibleAt: null };
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: { ...snapshot, budget, runs, projects: [{ ...portfolio, budget, runs }] }
  }));
  await page.goto("./factory");
  const project = page.locator(".factory-project");
  const summary = project.locator(".factory-project__summary");
  const belt = summary.locator(".factory-workshop__belt");
  await expect(summary).toContainText("Agent active");
  await expect(belt).toHaveCSS("animation-duration", "1.2s");
  const work = page.getByRole("region", { name: "Active work" });
  await expect(work).toContainText("1 running");
  await expect(work).toContainText("1 waiting");
  await expect(work.getByRole("link", { name: `Run ${activeRun.id}` })).toBeVisible();
  const hands = summary.locator(".factory-worker__typing");
  await expect(hands).toHaveCount(2);
  for (const hand of await hands.all()) await expect(hand).not.toHaveCSS("animation-name", "none");
  await expect(summary.locator(".factory-worker__cup").first()).toHaveCSS("animation-name", "none");
  await summary.click();
  await expect(project.locator(".factory-step")).toContainText("Run Copilot");
  const floor = project.getByRole("region", { name: "Factory floor" });

  await expect(floor).toHaveAttribute("data-activity", "reported");
  await expect(floor).toContainText("Agent job reported by Actions");
  await expect(floor).toContainText("Run Copilot");
  await expect(floor.getByRole("link", { name: /Run \d+/ })).toHaveAttribute("href", `https://github.com/sidagarwal-labs/portfolio/actions/runs/${activeRun.id}`);
  await expect(floor).toContainText("Specialist-by-specialist status is unavailable");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(belt).toHaveCSS("animation-name", "none");
  await expect(hands.first()).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(summary).toContainText("Unverified");
  await expect(summary).not.toContainText(/Agent active|Run Copilot|active workflow/i);
  await expect(project.locator(".factory-step")).toHaveCount(0);
  await expect(belt).toHaveCSS("animation-name", "none");
  await expect(work).toContainText("Unverified");
  await expect(work).not.toContainText(/Run Copilot|No active runs/);
  await expect.poll(() => summary.locator("svg.factory-workshop__scene").evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(project).toHaveAttribute("open", "");
});

test("a workflow with a queued agent shows its status without animating", async ({ page }) => {
  const waiting = { ...activeRun, status: "queued", jobs: [{ ...activeRun.jobs[0], status: "queued", currentSteps: [] }] };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: { ...snapshot, runs: [waiting], projects: [{ ...portfolio, runs: [waiting] }] }
  }));
  const project = await openPortfolio(page);
  await expect(project.locator(".factory-project__summary")).toContainText("Workflow: queued");
  await expect(project.getByRole("region", { name: "Factory floor" })).toHaveAttribute("data-activity", "workflow");
  await expect(project.locator("summary .factory-workshop__belt")).toHaveCSS("animation-name", "none");
  await expect(project.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  // Run metadata and its jobs are fetched separately and can straddle a transition.
  const mixed = { ...waiting, jobs: activeRun.jobs };
  await page.route(snapshotUrl, (route) => route.fulfill({
    json: { ...snapshot, runs: [mixed], projects: [{ ...portfolio, runs: [mixed] }] }
  }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No job details reported yet");
  await expect(project.locator(".factory-project__summary")).not.toContainText("Run Copilot");
  await expect(project.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
});

test("stale activity never animates and the workshop fits narrow screens", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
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
  await expect(project.locator(".factory-project__summary")).not.toContainText(/Run Copilot|active workflow/i);
  await expect(project.locator("summary .factory-workshop__belt")).toHaveCSS("animation-name", "none");
  await expect(page.getByRole("region", { name: "Active work" })).not.toContainText(/Run Copilot|No active runs/);
  await expect(project.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px overflow`).toBeLessThanOrEqual(0);
    await expect(floor).toBeVisible();
  }
});
