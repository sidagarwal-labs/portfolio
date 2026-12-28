import { expect, test, type Locator, type Page } from "@playwright/test";
import { isFactorySnapshot, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot } from "../../src/features/factory/factoryData";

// Issue #255: each Factory room explains its job and state before it is opened, the reader leads with the
// work, and the scene art carries a machine-readable cue (data-cue / data-kind) that is paired with text.
// Art is decorative and never the only signal: every room keeps a visible, non-empty state label.

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const now = new Date("2026-12-28T06:00:00Z");
const stamp = (minutes = 0) => new Date(now.getTime() + minutes * 60_000).toISOString();
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles: [{ role: "builder", model: "claude-sonnet-5.5" }] };
const budget = { knownCredits: 100, complete: true, state: "below-limit" as const, nextEligibleAt: null };
const cues = ["work", "queued", "ci", "decision", "idle", "paused", "unknown"];

const run = (id: number, status: string, jobs: FactoryRun["jobs"]): FactoryRun => ({
  id, attempt: 1, createdAt: stamp(-20), updatedAt: stamp(-2), status, conclusion: status === "completed" ? "success" : null,
  branch: "main", agentCredits: null, detectionCredits: null, knownCredits: 0, credits: null, models: [], modelsComplete: false, jobs
});
const agent = (status: string) => ({ name: "agent", status, conclusion: null, currentSteps: status === "in_progress" ? ["Run Copilot"] : [] });
const project = (id: string, name: string, extra: Partial<FactoryProjectSnapshot> = {}): FactoryProjectSnapshot => ({
  id, name, repository: `sidagarwal-labs/${id}`, upstream: null, mode: "reviewed-repair", policy, budget, backlog: [], runs: [], ...extra
});
const snapshotOf = (projects: FactoryProjectSnapshot[], extra: Partial<FactorySnapshot> = {}): FactorySnapshot => ({
  version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: stamp(), policy, budget, backlog: [], runs: [], projects, ...extra
});

// Six known rooms, in page order: three projects, the local research room, then two contribution watches.
const sha = (letter: string) => letter.repeat(40);
const sixRooms = () => snapshotOf([
  project("portfolio", "Portfolio", { flow: { tickets: [], checkpoints: [{ source: 41, stage: "sign-off" }], changes: [], duplicateCI: 0 } }),
  project("reticle", "Reticle", {
    repository: "sidagarwal-labs/reticle", upstream: "reticlehq/reticle", mode: "staged-repair",
    workOrder: { ticket: 170, candidate: 2271, checkedAt: stamp(), state: "review", baselineRun: 11, runId: 12, validationRun: 13, digest: "a".repeat(64) }
  }),
  project("mcp-typescript-sdk", "MCP TypeScript SDK", {
    repository: "sidagarwal-labs/typescript-sdk", upstream: "modelcontextprotocol/typescript-sdk", mode: "staged-review",
    backlog: [{ number: 146, title: "Readiness review", kind: "issues" }],
    scout: { issue: 146, commentId: 5, state: "candidate", checkedAt: stamp(), checked: 3, candidate: 4321 }
  })
], {
  localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: false },
  contributionWatches: [
    { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
    { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "review" }
  ],
  contributionProgress: [{
    id: "spec-kit", assignments: 1, credits: null, activity: { open: 0, pulls: [], leads: [] },
    team: { enabled: true, limit: 2340, used: 312, base: { state: "out-of-sync", pin: sha("a"), upstream: sha("b"), fork: sha("a") } }
  }]
});
const names = ["Portfolio", "Reticle", "MCP TypeScript SDK", "LLM research", "GitHub Spec Kit", "Sentence Transformers"];
const missions = [
  "Keep agarwal-labs.com easy to explore", "Check live form values", "Find a safe first SDK fix",
  "Measure accuracy per GPU-hour", "Keep archived tasks traceable", "Compare hybrid retrieval weights"
];
const kinds = ["phone-bench", "inspection-jig", "plug-board", "gpu-rack", "blueprint-archive", "search-library"];

type Server = { snapshot: FactorySnapshot; failing: boolean; signal: unknown };
async function serve(page: Page, snapshot: FactorySnapshot, reducedMotion: "reduce" | "no-preference" = "reduce"): Promise<Server> {
  const server: Server = { snapshot, failing: false, signal: null };
  expect(isFactorySnapshot(snapshot), "the fixture is a valid snapshot").toBe(true);
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route("**/factory-status/status.json*", (route) => server.failing
    ? route.fulfill({ status: 500, body: "unavailable" }) : route.fulfill({ json: server.snapshot }));
  await page.route("**/factory-status/research.json*", (route) => server.signal
    ? route.fulfill({ json: server.signal }) : route.fulfill({ status: 404 }));
  await page.emulateMedia({ reducedMotion });
  return server;
}
async function open(page: Page, count: number) {
  await page.goto("./factory");
  await expect(page.locator(".factory-project")).toHaveCount(count);
  return page.locator(".factory-project");
}
const summaryOf = (room: Locator) => room.locator("summary.factory-project__summary");
const label = (room: Locator) => summaryOf(room).locator(".factory-workshop__state").first();
const sceneOf = (room: Locator) => room.locator("svg.factory-workshop__scene").first();
const refresh = (page: Page) => page.getByRole("button", { name: "Refresh data" });
async function cue(room: Locator, message: string) {
  expect(await sceneOf(room).count(), `${message}: the room has a scene`).toBe(1);
  return sceneOf(room).getAttribute("data-cue");
}
const animationNames = (scene: Locator, selector: string) =>
  scene.locator(selector).evaluateAll((items) => items.map((item) => getComputedStyle(item).animationName));
const running = (scene: Locator) => scene.evaluate((svg) => (svg as unknown as SVGElement).getAnimations({ subtree: true }).length);

test("control: every room shows its name and a non-empty visible state label", async ({ page }) => {
  await serve(page, sixRooms());
  const rooms = await open(page, names.length);
  for (const [index, name] of names.entries()) {
    await expect(summaryOf(rooms.nth(index))).toContainText(name);
    await expect(label(rooms.nth(index)), `${name}: state label`).toBeVisible();
    await expect(label(rooms.nth(index)), `${name}: state label has text`).toHaveText(/\S/);
  }
  await expect(page.locator(".factory-project[open]")).toHaveCount(0);
});

test("closed rooms state a plain-language mission, fully visible, and fall back by mode for other projects", async ({ page }) => {
  await serve(page, sixRooms());
  const rooms = await open(page, names.length);
  for (const [index, mission] of missions.entries()) {
    const summary = summaryOf(rooms.nth(index));
    const text = summary.getByText(mission, { exact: true });
    expect(await text.count(), `${names[index]}: closed card shows the mission "${mission}"`).toBeGreaterThanOrEqual(1);
    await expect(text.first()).toBeVisible();
    const fit = await text.first().evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { overflow: element.scrollWidth - element.clientWidth, left: box.left, right: box.right, width: innerWidth };
    });
    expect(fit.overflow, `${names[index]}: mission is not clipped (px)`).toBeLessThanOrEqual(1);
    expect(fit.left, `${names[index]}: mission starts inside the viewport`).toBeGreaterThanOrEqual(-1);
    expect(fit.right, `${names[index]}: mission ends inside the viewport`).toBeLessThanOrEqual(fit.width + 1);
    await expect(label(rooms.nth(index)), `${names[index]}: state label stays beside the mission`).toBeVisible();
  }

  // The exact wording for modes outside the six known rooms is not fixed by the issue: require a visible,
  // distinct, plain-language mission in the mission element rather than a particular sentence.
  const other = await page.context().newPage();
  await serve(other, snapshotOf([project("atlas", "Atlas"), project("beacon", "Beacon", { mode: "staged-review", upstream: "example/beacon" })]));
  await other.setViewportSize({ width: 390, height: 844 });
  const fallback = await open(other, 2);
  const seen: string[] = [];
  for (const [index, name] of ["Atlas", "Beacon"].entries()) {
    const mission = summaryOf(fallback.nth(index)).locator(".factory-project__mission");
    expect(await mission.count(), `${name}: closed card has one mission line`).toBe(1);
    await expect(mission, `${name}: mission is visible`).toBeVisible();
    const text = ((await mission.textContent()) ?? "").trim();
    expect(text.length, `${name}: mission is a readable sentence (chars)`).toBeGreaterThanOrEqual(12);
    expect(text, `${name}: mission is not just the room name`).not.toBe(name);
    seen.push(text);
  }
  expect(seen[0], "a fix-and-redesign project and a read-only pilot are described differently").not.toBe(seen[1]);
});

test("an opened reader leads with a paragraph naming the state and the next step, before any heading", async ({ page }) => {
  await serve(page, sixRooms());
  const rooms = await open(page, names.length);

  // Control: the existing reader still has its "Factory floor" section.
  await summaryOf(rooms.nth(0)).tap();
  const portfolio = page.getByRole("region", { name: "Portfolio details" });
  await expect(portfolio.getByRole("heading", { name: "Factory floor" })).toBeVisible();
  // textContent, not innerText: the state label is rendered with text-transform: uppercase.
  const portfolioState = ((await label(rooms.nth(0)).textContent()) ?? "").trim();
  const portfolioLead = portfolio.locator(".factory-project__lead");
  expect(await portfolioLead.count(), "the Portfolio reader has one lead paragraph").toBe(1);
  const portfolioText = ((await portfolioLead.textContent()) ?? "").trim();
  expect(portfolioState, "the closed card shows the sign-off state").toBe("Sign-off");
  expect(portfolioText.toLowerCase(), "lead names the room's state").toContain(portfolioState.toLowerCase());
  // Next step wording is not fixed by the issue for Portfolio: the lead must name the owner's next action.
  expect(portfolioText, "lead states the next step (review/publish by a maintainer)").toMatch(/maintainer|review|sign-off/i);
  expect(portfolioText.length, "lead adds a reason or next step beyond the label (chars)").toBeGreaterThan(portfolioState.length + 10);
  await page.keyboard.press("Escape");
  await expect(page.locator(".factory-project[open]")).toHaveCount(0);

  await summaryOf(rooms.nth(4)).tap();
  const spec = page.getByRole("region", { name: "GitHub Spec Kit details" });
  await expect(spec).toBeVisible();
  const state = ((await label(rooms.nth(4)).textContent()) ?? "").trim();
  expect(state, "the closed card shows the out-of-sync state").toBe("Fork out of sync");
  const lead = spec.locator(".factory-project__lead");
  expect(await lead.count(), "the Spec Kit reader has one lead paragraph").toBe(1);
  const text = (await lead.textContent()) ?? "";
  expect(text).toContain("Fork out of sync");
  expect(text).toContain("compare the fork and upstream main");
  const order = await spec.evaluate((region) => {
    const first = region.querySelector(".factory-project__lead");
    const reader = region.querySelector(".factory-project__reader");
    if (!first || !reader) return null;
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const later = [...region.querySelectorAll("h2, h3, h4, h5, h6, a, ul, .factory-decision")].filter((node) => !first.contains(node));
    return { paragraph: first.tagName === "P", afterControls: follows(reader, first), beforeEverything: later.every((node) => follows(first, node)), later: later.length };
  });
  expect(order?.paragraph, "the lead is a paragraph").toBe(true);
  expect(order?.afterControls, "the lead comes right after the reader controls").toBe(true);
  expect(order?.later, "there is later content to compare against").toBeGreaterThan(0);
  expect(order?.beforeEverything, "the lead precedes every heading, list and link").toBe(true);
});

test("scene cues map fresh agent work, queued runs, checks, idle and pause to text-backed states", async ({ page }) => {
  const portfolio = project("portfolio", "Portfolio", {
    policy: { ...policy, autoMerge: true }, backlog: [{ number: 7, title: "Reviewed change", kind: "pull" }],
    delivery: { number: 7, state: "checks", runId: 9001, check: { id: 9001, status: "in_progress", createdAt: stamp(-3) } }
  });
  const snapshot = snapshotOf([
    portfolio,
    project("atlas", "Atlas", { runs: [run(9002, "in_progress", [agent("in_progress")])] }),
    project("beacon", "Beacon", { runs: [run(9003, "queued", [agent("queued")])] }),
    project("cobalt", "Cobalt"),
    project("delta", "Delta", { policy: { ...policy, recurring: false, paused: true } })
  ]);
  await serve(page, snapshot);
  const rooms = await open(page, 5);
  const expected = [["ci", "Portfolio"], ["work", "Atlas"], ["queued", "Beacon"], ["idle", "Cobalt"], ["paused", "Delta"]];
  for (const [index, [state, name]] of expected.entries()) {
    expect(await cue(rooms.nth(index), name), `${name}: data-cue`).toBe(state);
    await expect(label(rooms.nth(index)), `${name}: text accompanies the ${state} cue`).toHaveText(/\S/);
  }
  for (const index of [1, 2, 3, 4]) {
    expect(await sceneOf(rooms.nth(index)).getAttribute("data-kind"), `${expected[index][1]}: unknown projects use the generic prop`).toBe("workshop");
  }
});

test("a waiting order or repair has a ticket without an active worker, and an owner hold takes precedence", async ({ page }) => {
  const portfolio = project("portfolio", "Portfolio", {
    policy: { ...policy, autoMerge: true }, backlog: [{ number: 7, title: "Improve navigation", kind: "issues" }]
  });
  await serve(page, snapshotOf([portfolio]), "no-preference");
  const room = (await open(page, 1)).first();
  const scene = sceneOf(room);
  const expectTicket = async (state: string) => {
    await expect(label(room)).toHaveText(state);
    await expect(scene).toHaveAttribute("data-cue", "queued");
    await expect(scene.locator(".factory-scene__ticket")).toHaveCount(1);
    await expect(scene.locator(".factory-scene__parcel, .factory-scene__steam")).toHaveCount(0);
    await expect(scene.locator(".factory-workshop__belt")).toHaveCSS("animation-name", "none");
    await expect(scene.locator(".factory-worker__typing").first()).toHaveCSS("animation-name", "none");
  };
  await expectTicket("Queued");
  portfolio.backlog = [];
  portfolio.repair = { reason: "revise", evaluation: 170, state: "queued" };
  await refresh(page).click();
  await expectTicket("Repair queued");
  portfolio.delivery = { number: 7, state: "held" };
  portfolio.backlog = [{ number: 7, title: "Navigation proposal", kind: "pull" }];
  await refresh(page).click();
  await expect(scene).toHaveAttribute("data-cue", "decision");
});

test("rooms awaiting an owner decision are cued as decisions and each known room has its own prop", async ({ page }) => {
  await serve(page, sixRooms());
  const rooms = await open(page, names.length);
  for (const index of [0, 1, 2]) {
    expect(await cue(rooms.nth(index), names[index]), `${names[index]}: waiting for the owner`).toBe("decision");
    await expect(label(rooms.nth(index))).toHaveText(/\S/);
  }
  const seen: (string | null)[] = [];
  for (const [index, kind] of kinds.entries()) {
    const scene = sceneOf(rooms.nth(index));
    expect(await cue(rooms.nth(index), names[index]), `${names[index]}: has one of the defined cues`).not.toBeNull();
    expect(cues, `${names[index]}: cue is a defined value`).toContain(await scene.getAttribute("data-cue"));
    const actual = await scene.getAttribute("data-kind");
    seen.push(actual);
    expect(actual, `${names[index]}: prop`).toBe(kind);
  }
  expect(new Set(seen).size, "six known rooms have six distinct props").toBe(6);
});

test("motion tells the truth: parcels and typing run only while an agent job runs, never for stale or failed data", async ({ page }) => {
  const activeRun = run(9100, "in_progress", [agent("in_progress")]);
  const server = await serve(page, snapshotOf([project("portfolio", "Portfolio", { runs: [activeRun] })]), "no-preference");
  const room = (await open(page, 1)).first();
  const scene = sceneOf(room);

  expect(await cue(room, "Portfolio"), "fresh snapshot with a running agent job").toBe("work");
  expect(await scene.getAttribute("data-kind")).toBe("phone-bench");
  expect(await scene.locator(".factory-scene__parcel").count(), "moving parcels exist while work runs").toBeGreaterThan(0);
  expect(await animationNames(scene, ".factory-scene__parcel"), "parcels animate while work runs").not.toContain("none");
  expect((await animationNames(scene, ".factory-worker__typing")).some((name) => name !== "none"), "at least one worker types").toBe(true);
  expect(await running(scene), "running animations in the work state").toBeGreaterThan(0);

  Object.assign(activeRun, { status: "queued", jobs: [agent("queued")] });
  await refresh(page).click();
  await expect(scene, "the same run, now queued").toHaveAttribute("data-cue", "queued");
  expect((await animationNames(scene, ".factory-scene__parcel")).every((name) => name === "none"), "parcels stop when no agent runs").toBe(true);
  expect((await animationNames(scene, ".factory-worker__typing")).every((name) => name === "none"), "typing stops when no agent runs").toBe(true);
  await expect(label(room)).toHaveText(/\S/);

  Object.assign(activeRun, { status: "in_progress", jobs: [agent("in_progress")] });
  server.snapshot.generatedAt = stamp(-31);
  await refresh(page).click();
  await expect(scene, "a stale snapshot is not evidence of work").toHaveAttribute("data-cue", "unknown");
  await expect.poll(() => running(scene), { message: "running animations with a stale snapshot" }).toBe(0);
  await expect(label(room)).toHaveText(/\S/);

  server.snapshot.generatedAt = stamp();
  await refresh(page).click();
  await expect(scene, "fresh data restores the work cue").toHaveAttribute("data-cue", "work");
  server.failing = true;
  await refresh(page).click();
  await expect(page.getByRole("alert")).toContainText("Could not refresh");
  await expect(scene, "a failed refresh cannot keep claiming work").toHaveAttribute("data-cue", "unknown");
  await expect.poll(() => running(scene), { message: "running animations after a failed refresh" }).toBe(0);
});

test("with reduced motion the work state has no animation but keeps its cue and visible label", async ({ page }) => {
  await serve(page, snapshotOf([project("portfolio", "Portfolio", { runs: [run(9200, "in_progress", [agent("in_progress")])] })]), "reduce");
  const room = (await open(page, 1)).first();
  const scene = sceneOf(room);
  expect(await cue(room, "Portfolio"), "reduced motion does not hide the work state").toBe("work");
  await expect(label(room)).toBeVisible();
  await expect(label(room)).toHaveText(/\S/);
  expect(await running(scene), "running animations with reduced motion").toBe(0);
  expect((await animationNames(scene, ".factory-scene__parcel, .factory-worker__typing")).every((name) => name === "none")).toBe(true);
});

test("the research room has no worker and is cued as work only for a fresh training or experimenting report", async ({ page }) => {
  const server = await serve(page, snapshotOf([project("portfolio", "Portfolio")], {
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true }
  }), "no-preference");
  const rooms = await open(page, 2);
  const research = rooms.nth(1);
  const scene = sceneOf(research);
  await expect(summaryOf(research)).toContainText("LLM research");
  await expect(research.locator(".factory-worker")).toHaveCount(0);
  const unreported = await cue(research, "LLM research without a report");
  expect(cues, "research has a defined cue before any report").toContain(unreported);
  expect(unreported, "no report is not work").not.toBe("work");
  expect(await scene.getAttribute("data-kind")).toBe("gpu-rack");

  server.signal = { phase: "training", reportedAt: stamp() };
  await refresh(page).click();
  await expect(scene, "a fresh training report").toHaveAttribute("data-cue", "work");
  await expect(label(research)).toHaveText(/\S/);
  await expect(research.locator(".factory-worker")).toHaveCount(0);

  server.signal = { phase: "waiting", reportedAt: stamp() };
  await refresh(page).click();
  await expect(summaryOf(research)).toContainText("Waiting locally");
  expect(await scene.getAttribute("data-cue"), "a waiting campaign is not work").not.toBe("work");
  await expect(research.locator(".factory-worker")).toHaveCount(0);
});
