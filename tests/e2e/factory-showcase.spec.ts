import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  isFactorySnapshot, type CaseReport, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot,
  type MaintenanceReport, type PortfolioFlow
} from "../../src/features/factory/factoryData";

// Merged dates must be shown in UTC. A negative-offset browser zone turns #253 (03:24Z) and #218 (00:04Z) into the previous day.
test.use({ timezoneId: "America/Los_Angeles" });

const now = new Date("2026-12-28T12:00:00Z");
const staleAt = new Date(+now - 31 * 60000);
const roles = [
  { role: "coordinator", model: "claude-opus-5.5" },
  { role: "thinker", model: "claude-opus-5.5" },
  { role: "builder", model: "claude-sonnet-5.5" },
  { role: "test-author", model: "claude-sonnet-5.5" },
  { role: "reviewer", model: "claude-opus-5.5" },
  { role: "scout", model: "claude-haiku-5.5" }
];
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles };
const doneRun: FactoryRun = {
  id: 49029943314, attempt: 1, createdAt: "2026-12-28T10:00:00Z", updatedAt: "2026-12-28T10:20:00Z",
  status: "completed", conclusion: "success", branch: "main",
  agentCredits: 267.48481, detectionCredits: 50.7419, knownCredits: 318.22671, credits: 318.22671, modelsComplete: true,
  models: [{ model: "claude-opus-5.5", phase: "agent", requests: 1, credits: 267.48481 }], jobs: []
};
const openRun = (id: number, status: "in_progress" | "queued"): FactoryRun => ({
  ...doneRun, id, status, conclusion: null, credits: null, agentCredits: null, detectionCredits: null,
  knownCredits: 0, modelsComplete: false, models: [], jobs: []
});
const portfolio: FactoryProjectSnapshot = {
  id: "portfolio", name: "Portfolio", repository: "sidagarwal-labs/portfolio", upstream: null, mode: "reviewed-repair",
  policy, budget: { knownCredits: 318.22671, complete: true, state: "below-limit", nextEligibleAt: null },
  backlog: [{ number: 155, title: "Factory hero loading state", kind: "issues" }], runs: [doneRun]
};
const pilot: FactoryProjectSnapshot = {
  ...portfolio, id: "mcp-typescript-sdk", name: "MCP TypeScript SDK", repository: "sidagarwal-labs/typescript-sdk",
  upstream: "modelcontextprotocol/typescript-sdk", mode: "staged-review",
  backlog: [{ number: 146, title: "Readiness review", kind: "issues" }], runs: [{ ...doneRun, id: 48672681820, conclusion: "failure" }]
};
const snapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*";
const flowOf = (changes: PortfolioFlow["changes"] = [], extra: Partial<PortfolioFlow> = {}): PortfolioFlow =>
  ({ tickets: [], checkpoints: [], changes, duplicateCI: 0, ...extra });

// Four rooms: Portfolio, MCP TypeScript SDK, GitHub Spec Kit, Sentence Transformers.
function make(options: {
  runs?: FactoryRun[]; generatedAt?: Date; flow?: PortfolioFlow; roleList?: typeof roles; maintenance?: MaintenanceReport;
} = {}): FactorySnapshot {
  const runs = options.runs ?? [doneRun];
  const rolePolicy = { ...policy, roles: options.roleList ?? roles };
  const lead: FactoryProjectSnapshot = { ...portfolio, runs, policy: rolePolicy, ...(options.flow ? { flow: options.flow } : {}) };
  return {
    version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: (options.generatedAt ?? now).toISOString(),
    policy: rolePolicy, budget: lead.budget, backlog: lead.backlog, runs, projects: [lead, pilot],
    contributionWatches: [
      { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
      { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "review" }
    ],
    ...(options.maintenance ? { maintenance: options.maintenance } : {})
  };
}

const at = now.toISOString();
const seconds = { inference: 90, ci: 200, deployment: 0, decision: 0, blocked: 3600, review: 45, capacity: 0, preparation: 12, unknown: 110 };
const controller: CaseReport = {
  mode: "observe", at,
  cases: [{ id: "run-50", root: 248, item: 249, run: 55, attempts: 3, scope: "portfolio",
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
const maintenance: MaintenanceReport = {
  enabled: true,
  rooms: [{ id: "portfolio", state: "setup", since: at, runId: 31, probe: 32 }, { id: "mcp-typescript-sdk", state: "paused", since: at }],
  lessons: [{ id: "portfolio", state: "usage", next: "setup", since: new Date(+now - 15 * 60000).toISOString(), until: at }],
  attempts: [{ runId: 33, kind: "handoff", source: 21, state: "sign-off", check: 34 }],
  noChange: { count: 4, minutes: 50, credits: null }, unreviewed: [21], slowest: { runId: 21, minutes: 39 }
};
const operatorSnapshot = () => make({ flow: flowOf([], { controller }), maintenance });

// Curated shipped list from the requirements (verified merged pull requests), newest first.
const shipped = [
  { n: 261, at: "2026-12-28T09:17:13Z", kind: "supervised", title: "Tour the workshop with a one-tap map, room missions and animated state cues" },
  { n: 253, at: "2026-12-28T03:24:26Z", kind: "factory", title: "Phone home: \"Browse projects\" shortcut keeps Retro hover opaque and contrast-safe (replaces #249)" },
  { n: 245, at: "2026-12-21T05:12:05Z", kind: "factory", title: "Phone home project guide with readable Light/Modern contrast (revises #240)" },
  { n: 238, at: "2026-12-20T06:03:41Z", kind: "factory", title: "Show Sid's bundled avatar when the GitHub photo fails to load" },
  { n: 237, at: "2026-12-19T22:59:12Z", kind: "supervised", title: "Keep desktop icon double-clicks out of window text and controls" },
  { n: 228, at: "2026-12-19T04:22:58Z", kind: "factory", title: "Keep Sid Search's search box inside its header bar on 320px phones" },
  { n: 222, at: "2026-12-18T11:11:50Z", kind: "factory", title: "Report blocked storage on the welcome note before the first edit" },
  { n: 218, at: "2026-12-18T00:04:27Z", kind: "supervised", title: "Preserve phone Back across app and embedded history changes" },
  { n: 211, at: "2026-12-17T05:17:51Z", kind: "factory", title: "Show the LLM research worker's last report after it expires" },
  { n: 206, at: "2026-12-16T18:57:03Z", kind: "supervised", title: "Keep the room grid steady when switching Details" },
  { n: 205, at: "2026-12-16T17:26:48Z", kind: "supervised", title: "Finish the arXiv role statement and keep keyboard retry focus visible" },
  { n: 200, at: "2026-12-16T17:11:37Z", kind: "factory", title: "Move keyboard focus to Sid Search results after pressing Enter" },
  { n: 204, at: "2026-12-16T17:11:34Z", kind: "supervised", title: "Finish Sid Search keyboard submission and phone suggestions" },
  { n: 192, at: "2026-12-16T16:41:41Z", kind: "factory", title: "Show the first row of apps on short phone home screens" },
  { n: 203, at: "2026-12-16T16:41:39Z", kind: "supervised", title: "Validate and finish the short-phone launcher improvement" },
  { n: 197, at: "2026-12-16T12:17:39Z", kind: "factory", title: "Show what Sid built on the Robot Vacuum Status tab, with a navigable heading" },
  { n: 189, at: "2026-12-16T05:21:51Z", kind: "supervised", title: "Show contribution details and GitHub destinations in phone folders" },
  { n: 182, at: "2026-12-16T02:41:19Z", kind: "supervised", title: "Keep in-page keyboard focus in Journal and Lab OS — revalidate on the corrected checker" },
  { n: 169, at: "2026-12-15T18:28:57Z", kind: "factory", title: "Keep keyboard focus on the view switcher after choosing a view" },
  { n: 158, at: "2026-12-12T22:17:20Z", kind: "factory", title: "/factory: stop claiming \"Loading\" after the initial snapshot fetch fails" }
] as const;
const pullUrl = (number: number) => `https://github.com/sidagarwal-labs/portfolio/pull/${number}`;
const utcDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const upstreamUrl = "https://github.com/huggingface/sentence-transformers/pull/4792";
const upstreamName = "huggingface/sentence-transformers#4792";
const story = "The Sentence Transformers room staged this fix and a regression check. Sid submitted it and a maintainer merged it.";
const guideUrl = "https://github.com/sidagarwal-labs/portfolio/blob/main/docs/software-factory.md";
const footerLinkUrl = "https://github.com/sidagarwal-labs/portfolio/pulls?q=is%3Apr+is%3Amerged+label%3Asoftware-factory";

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const heroOf = (page: Page) => region(page, "Factory status");
const shippedOf = (page: Page) => region(page, "Shipped work");
const figure = (hero: Locator, name: string) =>
  hero.locator("dt").filter({ hasText: new RegExp(`^${name}$`) }).locator("xpath=following-sibling::dd[1]");
const siteChangeLinks = (scope: Locator) => scope.locator("a").filter({ hasText: /^#\d+ / });
const pullLink = (page: Page, number: number) => page.locator(`a[href="${pullUrl(number)}"]`).first();
// The outermost ancestor holding exactly one Portfolio pull link is that change's row, whatever the markup.
const rowOf = (page: Page, number: number) => pullLink(page, number).locator(
  "xpath=ancestor::*[count(.//a[contains(@href,'/sidagarwal-labs/portfolio/pull/')]) = 1][last()]");
const serve = (page: Page, payload: () => unknown) =>
  page.route(snapshotUrl, (route) => route.fulfill({ json: payload() }));
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function inOrder(page: Page, ...items: Locator[]) {
  const handles = await Promise.all(items.map((item) => item.elementHandle()));
  return page.evaluate((nodes: Node[]) => nodes.every((node, index) =>
    index === 0 || (nodes[index - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0), handles);
}

// Self-contained so Playwright can serialize it. Returns null when the surface is not a plain colour.
const contrastRatio = (element: Element): number | null => {
  const read = (css: string): number[] | null => {
    const rgb = css.match(/^rgba?\(([^)]+)\)$/);
    if (rgb) {
      const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return parts.some(Number.isNaN) ? null : [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    }
    const srgb = css.match(/^color\(srgb ([^)]+)\)$/);
    if (srgb) {
      const parts = srgb[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return parts.some(Number.isNaN) ? null : [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts.length > 3 ? parts[3] : 1];
    }
    return null;
  };
  const layers: number[][] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== "none") return null;
    const layer = read(style.backgroundColor);
    if (!layer) return null;
    if (layer[3] > 0) layers.push(layer);
    if (layer[3] >= 1) break;
  }
  const bottom = layers[layers.length - 1];
  if (!bottom || bottom[3] < 1) return null;
  let surface = bottom.slice(0, 3);
  for (let index = layers.length - 2; index >= 0; index--) {
    surface = surface.map((value, channel) => layers[index][channel] * layers[index][3] + value * (1 - layers[index][3]));
  }
  const text = read(getComputedStyle(element).color);
  if (!text) return null;
  const ink = text.slice(0, 3).map((value, channel) => value * text[3] + surface[channel] * (1 - text[3]));
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map((value) => { const s = value / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high, low] = [luminance(ink), luminance(surface)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: make() }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("control: every fixture here is a valid snapshot and the existing regions render from it", async ({ page }) => {
  for (const payload of [make(), make({ runs: [openRun(1001, "in_progress"), openRun(1002, "in_progress"), openRun(1003, "queued")] }),
    make({ generatedAt: staleAt }), operatorSnapshot(),
    make({ flow: flowOf([{ number: 270, stage: "deployed", deployment: 5001, deployedAt: "2026-12-26T18:00:00Z", credits: null }]) })]) {
    expect(isFactorySnapshot(payload)).toBe(true);
  }
  await page.goto("./factory");
  await expect(page.getByRole("heading", { name: "Software factory", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Active work" })).toContainText("No active runs in this snapshot.");
  await expect(page.locator(".factory-project")).toHaveCount(4);
  await expect(page.locator("details[open]")).toHaveCount(0);
});

test("a verified snapshot with no hosted runs reads Quiet right now without alerts or live regions in the hero", async ({ page }) => {
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveClass(/\bfactory-hero\b/);
  await expect(hero).toHaveAttribute("data-state", "quiet");
  await expect(hero.getByText("Quiet right now", { exact: true })).toBeVisible();
  await expect(hero).toContainText("No hosted runs are active. Local research and open pull requests are shown in the rooms.");
  await expect(hero).toContainText("This reflects the latest snapshot, not a live heartbeat.");
  await expect(hero.getByRole("alert")).toHaveCount(0);
  await expect(hero.locator("[aria-live]")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("running work reads {n} running plus waiting only when something waits", async ({ page }) => {
  let payload = make({ runs: [openRun(1001, "in_progress"), openRun(1002, "in_progress"), openRun(1003, "queued")] });
  await serve(page, () => payload);
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "running");
  await expect(hero.getByText("2 running, 1 waiting", { exact: true })).toBeVisible();
  await expect(hero).not.toContainText("Quiet right now");
  payload = make({ runs: [openRun(1001, "in_progress")] });
  await hero.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(hero.getByText("1 running", { exact: true })).toBeVisible();
  await expect(hero).toHaveAttribute("data-state", "running");
  await expect(hero).not.toContainText(/\d+ waiting/);
});

test("queued-only work reads {n} waiting without a misleading '0 running'", async ({ page }) => {
  await serve(page, () => make({ runs: [openRun(1001, "queued"), openRun(1002, "queued")] }));
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "running");
  await expect(hero.getByText("2 waiting", { exact: true })).toBeVisible();
  await expect(hero).not.toContainText(/\b0 running/);
  await expect(hero).not.toContainText("Quiet right now");
});

test("a stale snapshot is Status unverified, never quiet or running, with its notice directly under the hero", async ({ page }) => {
  const payload = make({ generatedAt: staleAt, runs: [openRun(1001, "in_progress")] });
  expect(isFactorySnapshot(payload)).toBe(true);
  await serve(page, () => payload);
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "unverified");
  await expect(hero.getByText("Status unverified", { exact: true })).toBeVisible();
  await expect(hero).toContainText("Check GitHub Actions for what is running.");
  await expect(hero).not.toContainText("Quiet right now");
  await expect(hero).not.toContainText(/\d+ running/);
  const notice = page.locator(".factory-notice[role='status']");
  await expect(notice).toContainText("snapshot is stale");
  expect(await inOrder(page, hero, notice, region(page, "Active work"))).toBe(true);
});

test("an initial fetch failure is Status unverified, omits the Rooms figure and still shows merged history", async ({ page }) => {
  await page.route(snapshotUrl, (route) => route.fulfill({ status: 503, body: "Unavailable" }));
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "unverified");
  await expect(hero.getByText("Status unverified", { exact: true })).toBeVisible();
  await expect(hero).toContainText("Check GitHub Actions for what is running.");
  await expect(hero).not.toContainText("Checking status");
  await expect(hero.locator("dt").filter({ hasText: /^Rooms$/ })).toHaveCount(0);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("HTTP 503");
  expect(await inOrder(page, hero, alert)).toBe(true);
  const list = shippedOf(page);
  await expect(page.getByRole("heading", { name: "Shipped work", exact: true })).toBeVisible();
  await expect(list.getByRole("link", { name: `#261 ${shipped[0].title}`, exact: true })).toBeVisible();
  await expect(list.getByRole("link", { name: "All merged factory pull requests", exact: true })).toHaveAttribute("href", footerLinkUrl);
});

test("before the snapshot resolves the hero says Checking status without a Rooms figure, then settles", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(snapshotUrl, async (route) => { await gate; await route.fulfill({ json: make() }); });
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "checking");
  await expect(hero.getByText("Checking status", { exact: true })).toBeVisible();
  await expect(hero.locator("dt").filter({ hasText: /^Rooms$/ })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  release();
  await expect(hero).toHaveAttribute("data-state", "quiet");
  await expect(figure(hero, "Rooms")).toHaveText(/^4\b/);
});

test("hero figures equal the rendered Shipped and Rooms counts and carry their source footnote", async ({ page }) => {
  await page.goto("./factory");
  const hero = heroOf(page);
  const list = shippedOf(page);
  await expect(hero).toHaveAttribute("data-state", "quiet");
  await expect(figure(hero, "Rooms")).toHaveText(/^4\b/);
  const sites = await siteChangeLinks(list).count();
  const upstream = await list.locator('a[href^="https://github.com/huggingface/sentence-transformers/pull/"]').count();
  const rooms = await page.locator(".factory-project").count();
  expect([sites, upstream, rooms]).toEqual([20, 1, 4]);
  await expect(figure(hero, "Merged into this site")).toHaveText(new RegExp(`^${sites}\\b`));
  await expect(figure(hero, "Merged upstream")).toHaveText(new RegExp(`^${upstream}\\b`));
  await expect(figure(hero, "Rooms")).toHaveText(new RegExp(`^${rooms}\\b`));
  await expect(hero).toContainText("Counts from the shipped list below. Curated entries were verified against GitHub on Dec 28, 2026.");
});

for (const [action, target] of [["See what shipped", "Shipped work"], ["Tour the rooms", "Rooms"]] as const) {
  test(`the hero action "${action}" scrolls to and focuses the "${target}" heading`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("./factory");
    const hero = heroOf(page);
    const control = hero.getByRole("button", { name: action, exact: true }).or(hero.getByRole("link", { name: action, exact: true }));
    const heading = page.getByRole("heading", { name: target, exact: true, level: 2 });
    await expect(heading).toBeVisible();
    await expect(heading).not.toBeFocused();
    if (target === "Rooms") await expect(heading).not.toBeInViewport();
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    await control.click();
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
  });
}

test("Shipped row links are at least 44px tall and the phone hero shows its figures in one row", async ({ page }) => {
  await page.goto("./factory");
  await expect(heroOf(page)).toHaveAttribute("data-state", "quiet");
  const links = siteChangeLinks(shippedOf(page));
  const visible = await links.evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length > 0).map((node) => node.getBoundingClientRect().height));
  expect(visible.length).toBeGreaterThan(0);
  for (const height of visible) expect(height).toBeGreaterThanOrEqual(44);

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const tops = await heroOf(page).locator(".factory-hero__figures > div").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
    expect(tops, `${width}px hero figures`).toHaveLength(3);
    expect(new Set(tops).size, `${width}px hero figures share one row`).toBe(1);
  }
});

test("Refresh data lives in the hero, announces Refreshing... and refetches the snapshot", async ({ page }) => {
  let current = make();
  let gate: Promise<void> | null = null;
  await page.route(snapshotUrl, async (route) => { if (gate) await gate; await route.fulfill({ json: current }); });
  await page.goto("./factory");
  const hero = heroOf(page);
  await expect(hero).toHaveAttribute("data-state", "quiet");
  await expect(hero.getByRole("button", { name: "Refresh data", exact: true })).toBeVisible();
  current = make({ runs: [openRun(1001, "in_progress")] });
  let release!: () => void;
  gate = new Promise<void>((resolve) => { release = resolve; });
  await hero.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(hero.getByRole("button", { name: "Refreshing...", exact: true })).toBeDisabled();
  release();
  await expect(hero).toHaveAttribute("data-state", "running");
  await expect(hero.getByRole("button", { name: "Refresh data", exact: true })).toBeEnabled();
});

test("the Rooms heading replaces Your projects; Pause animations stays in its toolbar and Refresh data leaves it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("./factory");
  const rooms = region(page, "Rooms");
  await expect(rooms.getByRole("heading", { name: "Rooms", exact: true, level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your projects" })).toHaveCount(0);
  await expect(rooms.getByRole("button", { name: "Pause animations", exact: true })).toBeVisible();
  await expect(rooms.getByRole("button", { name: /Refresh data|Refreshing/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh data", exact: true })).toHaveCount(1);
  await expect(heroOf(page).getByRole("button", { name: "Refresh data", exact: true })).toBeVisible();
});

test("regions follow the visitor's reading order from hero to operator console", async ({ page }) => {
  await serve(page, operatorSnapshot);
  await page.goto("./factory");
  const ordered = [page.locator("header.live-hero"), heroOf(page), region(page, "Active work"), shippedOf(page),
    region(page, "Rooms"), region(page, "How the factory works"), region(page, "Operator console")];
  for (const item of ordered) await expect(item).toBeVisible();
  expect(await inOrder(page, ...ordered)).toBe(true);
});

test("headings form one h1 and the h2 sections in order without skipped levels, under the new lede", async ({ page }) => {
  await page.goto("./factory");
  await expect(page.locator(".live-hero__lede")).toHaveText(
    "Sid's factory of AI agents. They explore, test, build and review real changes to this site and to open-source projects, under guardrails Sid sets.");
  await expect(page.locator("h2#factory-shipped")).toHaveText("Shipped work");
  const outline = await page.evaluate(() => [...document.querySelectorAll("main h1, main h2, main h3, main h4")]
    .filter((heading) => {
      const closed = heading.closest("details:not([open])");
      return !closed || (closed.querySelector(":scope > summary")?.contains(heading) ?? false);
    })
    .map((heading) => ({ level: Number(heading.tagName.slice(1)), text: (heading.textContent ?? "").replace(/\s+/g, " ").trim() })));
  expect(outline.filter((heading) => heading.level === 1).map((heading) => heading.text)).toEqual(["Software factory"]);
  expect(outline.filter((heading) => heading.level === 2).map((heading) => heading.text))
    .toEqual(["Active work", "Shipped work", "Rooms", "How the factory works", "Operator console"]);
  outline.forEach((heading, index) => {
    if (index === 0) expect(heading.level).toBe(1);
    else expect(heading.level, `${heading.text} must not skip a level`).toBeLessThanOrEqual(outline[index - 1].level + 1);
  });
});

test("Shipped work leads with the featured upstream merge and its one-sentence story", async ({ page }) => {
  await page.goto("./factory");
  const list = shippedOf(page);
  await expect(list).toContainText("Every entry is a merged pull request. The factory opened some; others were finished with Sid.");
  const link = list.getByRole("link", { name: upstreamName, exact: true });
  await expect(link).toHaveAttribute("href", upstreamUrl);
  // The nearest ancestor shared by the link and its story is the featured card.
  const card = link.locator(`xpath=ancestor::*[contains(normalize-space(.), "${story}")][1]`);
  await expect(card).toContainText("Merged upstream");
  await expect(card).toContainText("[fix] Use AllNLI entailment pairs in the SPLADE training example");
  await expect(card).toContainText("Dec 28, 2026");
  await expect(card).toContainText(story);
});

test("the six newest changes are visible with kind badges and the other fourteen wait in a closed disclosure", async ({ page }) => {
  await page.goto("./factory");
  const list = shippedOf(page);
  const earlier = list.locator("details").filter({ has: page.getByText("Earlier merged changes (14)", { exact: true }) });
  await expect(earlier.locator("summary")).toHaveText("Earlier merged changes (14)");
  await expect(earlier).not.toHaveAttribute("open", "");
  for (const change of shipped) {
    await expect(pullLink(page, change.n)).toHaveText(`#${change.n} ${change.title}`);
    await expect(pullLink(page, change.n)).toHaveAttribute("href", pullUrl(change.n));
  }
  await expect(earlier.locator('a[href^="https://github.com/sidagarwal-labs/portfolio/pull/"]')).toHaveCount(14);
  for (const change of shipped.slice(0, 6)) await expect(pullLink(page, change.n)).toBeVisible();
  for (const change of shipped.slice(6)) await expect(pullLink(page, change.n)).toBeHidden();
  // #261 is supervised and #253 is a factory-opened change: the two badges must not be swapped.
  await expect(rowOf(page, 261)).toContainText("Finished with Sid");
  await expect(rowOf(page, 261)).not.toContainText("Opened by the factory");
  await expect(rowOf(page, 253)).toContainText("Opened by the factory");
  await expect(rowOf(page, 253)).not.toContainText("Finished with Sid");
  await expect(list.getByText("Opened by the factory", { exact: true })).toHaveCount(11);
  await expect(list.getByText("Finished with Sid", { exact: true })).toHaveCount(9);
  await expect(page.locator("details[open]")).toHaveCount(0);
  await earlier.locator("summary").click();
  await expect(earlier).toHaveAttribute("open", "");
  await expect(pullLink(page, 158)).toBeVisible();
  await expect(pullLink(page, 203)).toBeVisible();
});

test("changes are listed newest first, including near-simultaneous merges, with UTC dates and the right badge", async ({ page }) => {
  await page.goto("./factory");
  const list = shippedOf(page);
  await expect(heroOf(page)).toHaveAttribute("data-state", "quiet");
  const hrefs = await list.locator('a[href^="https://github.com/sidagarwal-labs/portfolio/pull/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  // #200 merged 5 s after #204 and #192 2 s after #203, so mergedAt (not the number) decides the order.
  expect(hrefs).toEqual(shipped.map((change) => pullUrl(change.n)));
  for (const change of shipped) {
    const row = rowOf(page, change.n);
    await expect(row, `#${change.n} date`).toContainText(utcDate(change.at));
    await expect(row, `#${change.n} badge`).toContainText(change.kind === "factory" ? "Opened by the factory" : "Finished with Sid");
    await expect(row, `#${change.n} other badge`).not.toContainText(change.kind === "factory" ? "Finished with Sid" : "Opened by the factory");
  }
});

test("the curated list and its footer stay when the snapshot is unverified, but live extras never appear", async ({ page }) => {
  const payload = make({ generatedAt: staleAt, flow: flowOf([{ number: 270, stage: "deployed", deployment: 5001, deployedAt: "2026-12-26T18:00:00Z", credits: null }]) });
  expect(isFactorySnapshot(payload)).toBe(true);
  await serve(page, () => payload);
  await page.goto("./factory");
  const list = shippedOf(page);
  await expect(heroOf(page)).toHaveAttribute("data-state", "unverified");
  await expect(list).toContainText("Curated list, verified against GitHub on Dec 28, 2026.");
  await expect(list.getByRole("link", { name: "All merged factory pull requests", exact: true })).toHaveAttribute("href", footerLinkUrl);
  for (const change of shipped.slice(0, 6)) await expect(pullLink(page, change.n)).toBeVisible();
  await expect(figure(heroOf(page), "Merged into this site")).toHaveText(/^20\b/);
  await expect(list.locator(`a[href="${pullUrl(270)}"]`)).toHaveCount(0);
  await expect(list).not.toContainText("Deployed");
});

test("a verified deployed change that is not yet curated adds a Deployed row, counted once and deduplicated", async ({ page }) => {
  const changes: PortfolioFlow["changes"] = [
    { number: 270, stage: "deployed", deployment: 5001, deployedAt: "2026-12-26T18:00:00Z", credits: null },
    { number: 261, stage: "deployed", deployment: 5002, deployedAt: "2026-12-28T10:00:00Z", credits: null },
    { number: 271, stage: "deploy-failed" }
  ];
  const payload = make({ flow: flowOf(changes) });
  expect(isFactorySnapshot(payload)).toBe(true);
  await serve(page, () => payload);
  await page.goto("./factory");
  const list = shippedOf(page);
  const extra = list.locator(`a[href="${pullUrl(270)}"]`);
  await expect(extra).toHaveCount(1);
  await expect(extra).toHaveText("Pull request #270");
  const row = extra.locator("xpath=ancestor::*[count(.//a[contains(@href,'/sidagarwal-labs/portfolio/pull/')]) = 1][last()]");
  await expect(row).toContainText("Deployed");
  await expect(row).toContainText("Dec 26, 2026");
  await expect(list.locator(`a[href="${pullUrl(261)}"]`)).toHaveCount(1);
  await expect(list).not.toContainText("Pull request #261");
  await expect(list.locator(`a[href="${pullUrl(271)}"]`)).toHaveCount(0);
  const rendered = await list.locator('a[href^="https://github.com/sidagarwal-labs/portfolio/pull/"]').count();
  expect(rendered).toBe(21);
  await expect(figure(heroOf(page), "Merged into this site")).toHaveText(/^21\b/);
});

test("How the factory works lists the five steps in order, the configured roles, the staged rule and the guide", async ({ page }) => {
  const critic = [...roles, { role: "design-critic", model: "claude-opus-5.5" }];
  let payload = make({ roleList: critic });
  await serve(page, () => payload);
  await page.goto("./factory");
  const how = region(page, "How the factory works");
  await expect(how.getByRole("heading", { name: "How the factory works", exact: true, level: 2 })).toBeVisible();
  await expect(how.locator("ol")).toHaveCount(1);
  await expect(how.locator("ol > li")).toHaveText([/^Explore/, /^Write tests first/, /^Build/, /^Independent review/, /^Checks and delivery/]);
  await expect(how).toContainText("When the coordinator assigns one, a separate agent writes the checks the fix must pass.");
  await expect(how).toContainText("The coordinator decides which roles each change needs, so not every change uses every step.");
  await expect(how).not.toContainText("before any code exists");
  for (const role of ["coordinator", "thinker", "builder", "test author", "reviewer", "scout", "design critic"]) {
    await expect(how, role).toContainText(role);
  }
  await expect(how.locator("p, li").filter({ hasText: /staged/i }).filter({ hasText: /never/i }).filter({ hasText: /upstream/i }).first()).toBeVisible();
  await expect(how.getByRole("link", { name: "Operating guide", exact: true })).toHaveAttribute("href", guideUrl);
  payload = make({ roleList: roles });
  await heroOf(page).getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(how).not.toContainText("design critic");
  await expect(how).toContainText("test author");
});

test("the Operator console keeps outcomes, maintenance and the closed run history together and then withdraws the case panel", async ({ page }) => {
  let payload = operatorSnapshot();
  await serve(page, () => payload);
  await page.goto("./factory");
  const operator = region(page, "Operator console");
  await expect(operator.getByRole("heading", { name: "Operator console", exact: true, level: 2 })).toBeVisible();
  await expect(operator).toContainText("Evidence for whoever maintains the factory.");
  const outcomes = operator.getByRole("region", { name: "Portfolio outcomes", exact: true });
  const upkeep = operator.locator(".factory-maintenance");
  const history = operator.locator(".factory-details");
  await expect(outcomes).toBeVisible();
  await expect(upkeep).toBeVisible();
  await expect(history).toBeVisible();
  await expect(operator.locator(".factory-details > summary")).toContainText("Run history, usage & guardrails");
  await expect(history).not.toHaveAttribute("open", "");
  await expect(page.locator("details[open]")).toHaveCount(0);
  expect(await inOrder(page, outcomes, upkeep, history)).toBe(true);
  payload = make({ flow: flowOf([], { observationUnavailableSince: new Date(+now - 3600000).toISOString() }), maintenance });
  await heroOf(page).getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(operator.locator(".factory-notice")).toContainText("Case evidence unavailable since");
  await expect(operator.getByRole("region", { name: "Portfolio outcomes", exact: true })).toHaveCount(0);
  await expect(upkeep).toBeVisible();
});

test("the populated page fits 320, 390 and 1440 wide with every disclosure closed", async ({ page }) => {
  await serve(page, operatorSnapshot);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("./factory");
    await expect(heroOf(page)).toHaveAttribute("data-state", "quiet");
    await expect(page.locator("details[open]")).toHaveCount(0);
    expect(await overflow(page), `${width}px page overflow`).toBeLessThanOrEqual(0);
    for (const name of ["Factory status", "Shipped work", "Rooms", "How the factory works", "Operator console"]) {
      const box = await region(page, name).boundingBox();
      expect(box, `${name} at ${width}px`).not.toBeNull();
      expect(box!.x, `${name} left edge at ${width}px`).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width, `${name} right edge at ${width}px`).toBeLessThanOrEqual(width + 1);
    }
    if (width === 390) {
      const top = await page.getByRole("heading", { name: "Shipped work", exact: true }).evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
      expect(top, "Shipped work must start within the first 1800px on a phone").toBeLessThanOrEqual(1800);
    }
  }
});

for (const appearance of ["dark", "light"]) {
  test(`${appearance} appearance with reduced motion keeps the hero and Shipped work visible, legible and inside the viewport`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("lab-os-settings-v1", JSON.stringify({ appearance: value })), appearance);
    await page.goto("./factory");
    const list = shippedOf(page);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("html")).toHaveAttribute("data-theme", appearance);
      await expect(heroOf(page).getByText("Quiet right now", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Shipped work", exact: true })).toBeVisible();
      await expect(pullLink(page, 261)).toBeVisible();
      expect(await overflow(page), `${appearance} ${width}px overflow`).toBeLessThanOrEqual(0);
    }
    const surfaces: [string, Locator][] = [
      ["hero status", heroOf(page).getByText("Quiet right now", { exact: true })],
      ["shipped intro", list.getByText("Every entry is a merged pull request. The factory opened some; others were finished with Sid.")],
      ["row link", pullLink(page, 261)],
      ["kind badge", list.getByText("Finished with Sid", { exact: true }).first()]
    ];
    for (const [label, surface] of surfaces) {
      // Null means the surface is a gradient or non-sRGB colour that cannot be measured here.
      const ratio = await surface.evaluate(contrastRatio);
      if (ratio !== null) expect(ratio, `${appearance} ${label} contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("the embedded Factory window shows the hero and one Shipped list without a second ticker or refresh", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.getByRole("list", { name: "Desktop" }).getByRole("button", { name: "Factory", exact: true }).click();
  const win = page.locator('.os-win[data-app="factory"]');
  const frame = win.frameLocator('iframe[title="Software factory"]');
  const hero = frame.getByRole("region", { name: "Factory status", exact: true });
  await expect(hero).toHaveAttribute("data-state", "quiet");
  await expect(hero.getByText("Quiet right now", { exact: true })).toBeVisible();
  await expect(frame.locator(".factory-hero")).toHaveCount(1);
  await expect(frame.getByRole("heading", { name: "Shipped work", exact: true })).toBeVisible();
  await expect(frame.locator('a[href^="https://github.com/sidagarwal-labs/portfolio/pull/"]')).toHaveCount(20);
  await expect(frame.getByRole("link", { name: upstreamName, exact: true }).first()).toHaveAttribute("href", upstreamUrl);
  await expect(frame.getByRole("button", { name: "Refresh data", exact: true })).toHaveCount(1);
  await expect(frame.locator(".market-bar, .view-switcher")).toHaveCount(0);
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
});

test("hero actions inside the embedded Factory window scroll only the frame and focus the target heading", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.getByRole("list", { name: "Desktop" }).getByRole("button", { name: "Factory", exact: true }).click();
  const win = page.locator('.os-win[data-app="factory"]');
  const frame = win.frameLocator('iframe[title="Software factory"]');
  const hero = frame.getByRole("region", { name: "Factory status", exact: true });
  await expect(hero).toHaveAttribute("data-state", "quiet");
  const parentScrolled = () => page.evaluate(() => [...document.querySelectorAll("*")].filter((node) => node.scrollTop > 0).length + window.scrollY);
  expect(await parentScrolled()).toBe(0);
  const rooms = frame.getByRole("heading", { name: "Rooms", exact: true, level: 2 });
  await expect(rooms).not.toBeInViewport();
  await hero.getByRole("button", { name: "Tour the rooms", exact: true }).click();
  await expect(rooms).toBeFocused();
  await expect(rooms).toBeInViewport();
  await hero.getByRole("button", { name: "See what shipped", exact: true }).click();
  await expect(frame.getByRole("heading", { name: "Shipped work", exact: true })).toBeFocused();
  expect(await parentScrolled()).toBe(0);
});

test("the Factory phone shortcut at 320px opens the hero and Shipped work without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./?style=retro");
  await page.locator(".os-home").getByRole("button", { name: "Factory", exact: true }).click();
  const win = page.locator('.os-win[data-app="factory"]');
  const frame = win.frameLocator("iframe");
  await expect(frame.getByRole("region", { name: "Factory status", exact: true })).toHaveAttribute("data-state", "quiet");
  await expect(frame.getByRole("heading", { name: "Shipped work", exact: true })).toBeVisible();
  await expect(frame.getByRole("region", { name: "Rooms", exact: true })).toContainText("Portfolio");
  expect((await win.boundingBox())?.width).toBe(320);
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(0);
});
