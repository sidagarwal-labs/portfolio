import { expect, test, type Page } from "@playwright/test";
import { isFactorySnapshot, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot } from "../../src/features/factory/factoryData";

const now = new Date("2026-12-09T15:00:00Z");
const roles = [
  { role: "coordinator", model: "claude-opus-5.5" },
  { role: "builder", model: "claude-sonnet-5.5" }
];
const policy = { recurring: false, dailyLimit: 300, jobLimit: 150, detectionLimit: 30, roles };
const portfolioRun = {
  id: 48215913994, attempt: 1, createdAt: "2026-12-09T02:47:47Z", updatedAt: "2026-12-09T02:57:04Z", status: "completed", conclusion: "failure",
  branch: "non-main", agentCredits: 117.539923, detectionCredits: 43.63056, credits: 161.170483, knownCredits: 161.170483, modelsComplete: true, jobs: [],
  models: [{ model: "claude-haiku-5.5", phase: "agent", requests: 2, credits: 1.25 }]
};
const sdkRun = {
  id: 48672681820, attempt: 1, createdAt: "2026-12-09T14:40:00Z", updatedAt: "2026-12-09T14:55:00Z", status: "completed", conclusion: "failure",
  branch: "main", agentCredits: 245.30234, detectionCredits: 0, credits: 245.30234, knownCredits: 245.30234, modelsComplete: false, jobs: [],
  models: [{ model: "claude-opus-5.5", phase: "agent", requests: 1, credits: 245.30234 }]
};
const portfolioProject: FactoryProjectSnapshot = {
  id: "portfolio", name: "Portfolio", repository: "sidagarwal-labs/portfolio", upstream: null, mode: "reviewed-repair",
  policy, budget: { knownCredits: 161.170483, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [{ number: 138, title: "Keyboard focus finding", kind: "issues" }], runs: [portfolioRun]
};
const sdkProject: FactoryProjectSnapshot = {
  id: "mcp-typescript-sdk", name: "MCP TypeScript SDK", repository: "sidagarwal-labs/typescript-sdk",
  upstream: "modelcontextprotocol/typescript-sdk", mode: "staged-review", baseline: "afbf9de8303246c7af7a60fa5baa5c85fe6e20db",
  policy: { ...policy, roles: [{ role: "oss-coordinator", model: "claude-opus-5.5" }, { role: "oss-validator", model: "claude-sonnet-5.5" }] },
  budget: { knownCredits: 245.30234, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [{ number: 146, title: "MCP SDK readiness review", kind: "issues" }], runs: [sdkRun]
};
const snapshot: FactorySnapshot = {
  version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: now.toISOString(), policy,
  budget: { knownCredits: 406.472823, complete: true, state: "over-limit", nextEligibleAt: "2026-12-09T22:43:30Z" },
  backlog: portfolioProject.backlog, runs: [portfolioRun], projects: [portfolioProject, sdkProject]
};

async function expectActiveLinkVisible(page: Page) {
  await expect.poll(() => page.getByRole("navigation", { name: "Live pages" }).evaluate((nav) => {
    const active = nav.querySelector('[aria-current="page"]')?.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    return active !== undefined && active.left >= bounds.left - 1 && active.right <= bounds.right + 1;
  }), { message: "Active navigation must fit inside its scroll container" }).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route("https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*", (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("the Factory desktop icon, Start search and live-page links share one dashboard window", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  const icon = page.getByRole("list", { name: "Desktop" }).getByRole("button", { name: "Factory", exact: true });
  await expect(icon).toBeInViewport({ ratio: 1 });
  const win = page.locator('.os-win[data-app="factory"]');
  await expect(win).toHaveCount(0);
  await icon.click();
  const frame = win.frameLocator('iframe[title="Software factory"]');
  await expect(win).toHaveClass(/is-active/);
  await expect(win.locator(".os-address__text")).toHaveText("agarwal-labs.com/factory");
  await expect(win.getByRole("link", { name: "Open Software factory as a full page in a new tab" })).toHaveAttribute("href", `${baseURL}factory`);
  await expect(frame.getByRole("heading", { name: "Software factory", exact: true })).toBeVisible();
  await expect(frame.getByRole("region", { name: "Active work" })).toBeVisible();
  await expect(frame.locator(".market-bar, .view-switcher")).toHaveCount(0);
  await frame.locator(".factory-details > summary").click();
  await win.getByRole("button", { name: "Minimize Software factory" }).click();
  await page.locator(".os-start").click();
  const menu = page.getByRole("dialog", { name: "Start menu" });
  await menu.getByRole("searchbox", { name: "Search apps" }).fill("software factory");
  await menu.getByRole("button", { name: "Factory", exact: true }).press("Enter");
  await expect(win).toHaveClass(/is-active/);
  await expect(frame.locator(".factory-details")).toHaveAttribute("open", "");

  await frame.getByRole("link", { name: "Launches", exact: true }).click();
  const launches = page.locator('.os-win[data-app="launches"]');
  await expect(launches).toHaveClass(/is-active/);
  await launches.frameLocator("iframe").getByRole("link", { name: "Factory", exact: true }).click();
  await expect(win).toHaveClass(/is-active/);
  await expect(win).toHaveCount(1);
  await expect(launches.locator(".os-address__text")).toHaveText("agarwal-labs.com/launches");
  await expect(page).toHaveURL("./");
});

test("the Factory phone shortcut opens full screen and returns to Home", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./?style=retro");
  const icon = page.locator(".os-home").getByRole("button", { name: "Factory", exact: true });
  await expect(icon).toBeVisible();
  await icon.click();
  const win = page.locator('.os-win[data-app="factory"]');
  const frame = win.frameLocator("iframe");
  await expect(frame.getByRole("region", { name: "Explore the rooms" })).toContainText("Portfolio");
  expect((await win.boundingBox())?.width).toBe(320);
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
  await win.getByRole("button", { name: "Home", exact: true }).click();
  await expect(win).toHaveClass(/is-minimized/);
  await expect(icon).toBeVisible();
});

test("shows project-level work and aggregate metrics without write controls", async ({ page }) => {
  await page.goto("./factory");
  await expect(page.getByRole("heading", { name: "Software factory", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Explore the rooms", exact: true })).toBeVisible();
  await expect(page.locator(".factory-details")).not.toHaveAttribute("open", "");
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs in this snapshot");
  await page.locator(".factory-details > summary").click();
  await expect(page.getByText("Admission paused", { exact: true })).toBeVisible();
  await expect(page.getByText("406.47", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Observed models" })).toContainText("claude-haiku-5.5");
  await expect(page.getByRole("region", { name: "Observed models" })).toContainText("claude-opus-5.5");
  await expect(page.getByRole("region", { name: "Observed models" })).toContainText("Some run/phase model records are unavailable");
  await expect(page.getByRole("region", { name: "Configured roles" })).toContainText("claude-opus-5.5");
  await expect(page.getByRole("link", { name: "#138 Keyboard focus finding" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/portfolio/issues/138");
  await expect(page.locator(".factory-runs")).toContainText("failure");
  const projects = page.getByRole("region", { name: "Explore the rooms" });
  const sdk = projects.locator(".factory-project").filter({ hasText: "MCP TypeScript SDK" });
  await sdk.locator("summary.factory-project__summary").click();
  await expect(sdk.locator(".factory-project__lead")).toContainText("failure");
  await expect(sdk).toContainText("#146 MCP SDK readiness review");
  await expect(sdk).toContainText("Run 48672681820");
  await expect(sdk).toContainText(/oss validator/i);
  await expect(page.getByRole("button", { name: /dispatch|merge|enable|start run/i })).toHaveCount(0);
});

test("active jobs and steps are visible before opening any details, without treating the backlog as an assignment", async ({ page }) => {
  const activeRun: FactoryRun = {
    ...portfolioRun,
    event: "schedule",
    branch: "main",
    status: "in_progress",
    conclusion: null,
    credits: null,
    agentCredits: null,
    detectionCredits: null,
    knownCredits: 0,
    models: [],
    modelsComplete: false,
    jobs: [
      { id: 100, name: "queue", status: "completed", conclusion: "success", currentSteps: [] },
      { id: 101, name: "agent", status: "in_progress", conclusion: null, currentSteps: ["Run Copilot"] }
    ]
  };
  const active: FactorySnapshot = {
    ...snapshot,
    budget: { knownCredits: 0, complete: false, state: "unknown", nextEligibleAt: null },
    runs: [activeRun],
    projects: [{ ...portfolioProject, runs: [activeRun] }, sdkProject]
  };
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: active }));
  await page.goto("./factory");
  const work = page.getByRole("region", { name: "Active work" });
  await expect(work).toBeVisible();
  await expect(work).toContainText("Portfolio");
  await expect(work).toContainText("Hourly exploration");
  await expect(work).toContainText("Run Copilot");
  await expect(work).not.toContainText(/Keyboard focus finding|MCP SDK readiness review/);
  await expect(work.getByRole("link", { name: /agent/i })).toHaveAttribute("href", `https://github.com/sidagarwal-labs/portfolio/actions/runs/${activeRun.id}/job/101`);
  await expect(work.getByRole("link", { name: /queue/i })).toHaveCount(0);
  await expect(page.locator("details[open]")).toHaveCount(0);
  await page.locator(".factory-details > summary").click();
  await expect(page.getByText("Usage incomplete", { exact: true })).toBeVisible();
  await expect(page.getByText("0.00 + unknown", { exact: true })).toBeVisible();
  await expect(page.locator(".factory-runs")).toContainText("Unreported");
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: snapshot }));
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(work).toContainText("No active runs in this snapshot");
  await expect(work).not.toContainText("Run Copilot");
});

test("refresh failure retains but visibly disqualifies the last snapshot; malformed data is not accepted", async ({ page }) => {
  await page.goto("./factory");
  await page.locator(".factory-details > summary").click();
  await expect(page.getByText("Admission paused", { exact: true })).toBeVisible();
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ json: { ...snapshot, budget: { knownCredits: null } } }));
  await page.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported or incomplete format");
  await expect(page.getByRole("alert")).toContainText("Showing the last snapshot");
  await expect(page.getByText("Recheck usage", { exact: true })).toBeVisible();
  await expect(page.getByText("406.47", { exact: true })).toBeVisible();
});

test("stale snapshots never advertise current admission and initial errors do not invent zero usage", async ({ page }) => {
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({
    json: { ...snapshot, generatedAt: "2026-12-09T14:00:00Z", budget: { ...snapshot.budget, state: "below-limit", knownCredits: 20 } }
  }));
  await page.goto("./factory");
  await expect(page.locator(".factory-notice[role='status']")).toContainText("snapshot is stale");
  await page.locator(".factory-details > summary").click();
  await expect(page.getByText("Recheck usage", { exact: true })).toBeVisible();
  await page.route("**/factory-status/status.json*", (route) => route.fulfill({ status: 503, body: "Unavailable" }));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("HTTP 503");
  await expect(page.getByRole("alert")).toContainText("No usage or activity is assumed");
  await expect(page.locator(".factory-stats")).toHaveCount(0);
});

for (const appearance of ["light", "dark", "system"]) {
  test(`dashboard fits desktop and narrow phones in ${appearance} appearance`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript((value) => localStorage.setItem("lab-os-settings-v1", JSON.stringify({ appearance: value })), appearance);
    await page.goto("./factory");
    await page.locator(".factory-details > summary").click();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("html")).toHaveAttribute("data-theme", appearance === "light" ? "light" : "dark");
      await expect(page.getByRole("heading", { name: "Configured roles" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${appearance} ${width}px overflow`).toBeLessThanOrEqual(0);
      await expectActiveLinkVisible(page);
    }
  });
}

test("active navigation stays visible after container and link layout changes without a window resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("./factory");
  await page.locator(".factory-details > summary").click();
  await expect(page.getByRole("heading", { name: "Configured roles" })).toBeVisible();
  await expectActiveLinkVisible(page);
  const nav = page.getByRole("navigation", { name: "Live pages" });
  await nav.evaluate((element) => { element.style.maxWidth = `${element.clientWidth - 24}px`; });
  await expectActiveLinkVisible(page);
  await nav.getByRole("link", { name: "AI leaderboards", exact: true }).evaluate((element) => { element.style.letterSpacing = "2px"; });
  await expectActiveLinkVisible(page);
});

test("telemetry validation rejects nested malformed values rather than crashing rendering", () => {
  expect(isFactorySnapshot(snapshot)).toBe(true);
  const metrics = { waitingAfterCi: 1, overdueAfterCi: 1, unmeasuredTickets: 0, oldestPostCiMinutes: 121,
    deliverySamples: 0, medianDeliveryMinutes: null, creditsPerDelivery: null, firstPassPercent: null };
  const withMetrics = (changes = {}) => ({ ...snapshot, projects: [{ ...portfolioProject,
    flow: { tickets: [{ number: 138, stage: "review", postCiMinutes: 121 }], changes: [], checkpoints: [],
      duplicateCI: 0, metrics: { ...metrics, ...changes } } }] });
  expect(isFactorySnapshot(withMetrics())).toBe(true);
  expect(isFactorySnapshot(withMetrics({ firstPassPercent: 101 }))).toBe(false);
  expect(isFactorySnapshot(withMetrics({ overdueAfterCi: 2 }))).toBe(false);
  expect(isFactorySnapshot(withMetrics({ creditsPerDelivery: -1 }))).toBe(false);
  const receipt = { number: 123, deployment: 456, deployedAt: now.toISOString(), recovered: false };
  const row = { at: now.toISOString(), delivered: 1, recovered: 0, passed: 1, validations: 1,
    waitingAfterCi: 1, overdueAfterCi: 1, unmeasuredTickets: 0, medianDeliveryMinutes: 40, creditsPerDelivery: 250 };
  const observed = withMetrics({ deliverySamples: 1, medianDeliveryMinutes: 40, firstPassPercent: 100, creditsPerDelivery: 250 });
  const progress = { since: now.toISOString(), deliveries: [receipt], daily: [row] };
  Object.assign(observed.projects[0].flow, { progress, performance: { delivered: 1, recovered: 0, passed: 1, validations: 1, credits: 250 } });
  expect(isFactorySnapshot(observed)).toBe(true);
  progress.deliveries.push({ ...receipt, deployment: 457 });
  expect(isFactorySnapshot(observed)).toBe(false);
  progress.deliveries.pop();
  progress.daily.push(row);
  expect(isFactorySnapshot(observed)).toBe(false);
  const repair = { reason: "ci", evaluation: 22, state: "queued" };
  const enabled = { ...portfolioProject, policy: { ...policy, recurring: true, autoMerge: true } };
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...enabled, repair }] })).toBe(true);
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...enabled, repair: { ...repair, evaluation: "../other" } }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...enabled, repair: { ...repair, state: "requested" } }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...sdkProject, policy: enabled.policy, repair }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, runs: [{ ...portfolioRun, event: "pull_request" }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, runs: [{ ...portfolioRun, jobs: [
    { id: "../other", name: "agent", status: "in_progress", conclusion: null, currentSteps: [] }
  ] }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, runs: [{ ...snapshot.runs[0], jobs: [{}] }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, runs: [{ ...snapshot.runs[0], models: [{ credits: -1 }] }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...sdkProject, runs: [{ ...sdkRun, models: [{ credits: -1 }] }] }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, projects: [{ ...sdkProject }, { ...sdkProject }] })).toBe(false);
  expect(isFactorySnapshot({ ...snapshot, repository: "another/repo" })).toBe(false);
});
