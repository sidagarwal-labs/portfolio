import assert from "node:assert/strict";
import { test } from "node:test";
import { admitPortfolio, requestMissedSlot } from "../factory-cycle.mjs";
import { repository } from "../factory-dashboard.mjs";
import { checkMaintenance, maintenancePlan, maintenanceReport, retryTransientRead, roomReport } from "../factory-maintenance.mjs";

const now = Date.parse("2026-12-18T18:05:00Z");
const time = (minutes) => new Date(now - minutes * 60_000).toISOString();
const base = "a".repeat(40);
const bot = { login: "github-actions[bot]" };
const repo = { full_name: repository };
const policy = { recurring: true, autoMerge: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30 };
const budget = { state: "below-limit", knownCredits: 7000, complete: true };
const project = (id, extra) => ({ id, policy, runs: [], backlog: [], ...extra });
const snapshot = {
  version: 1, repository, generatedAt: time(1), policy, budget,
  projects: [project("portfolio"), project("reticle", { workOrder: { state: "unassigned" } }),
    project("mcp-typescript-sdk", { policy: { ...policy, recurring: false, paused: true } })],
  localResearch: { id: "looped-compute-budget", enabled: true }
};

test("a transient metadata outage is retried once; writes, client failures and repeated failures surface", async () => {
  const request = (method, status, repeat) => {
    let calls = 0;
    return retryTransientRead(async () => {
      if (++calls === 1 || repeat) throw Object.assign(new Error(`Failure ${calls}`), { status });
      return "observed";
    }, { method }, async () => {});
  };
  assert.equal(await request("GET", 502), "observed");
  await assert.rejects(request("POST", 502), /Failure 1/);
  await assert.rejects(request("GET", 403), /Failure 1/);
  await assert.rejects(request("GET", 503, true), /Failure 2/);
});

test("the heartbeat distinguishes an actual stoppage from expected waits and probes only a new episode", () => {
  const state = structuredClone(snapshot);
  const [portfolio] = state.projects;
  portfolio.runs.push({ id: 55, createdAt: time(45), updatedAt: time(40), status: "completed", conclusion: "failure",
    branch: "main", attempt: 1, credits: null, jobs: [{ name: "agent", conclusion: "failure" }] });
  state.budget.complete = false;
  const signal = { phase: "completed", reportedAt: time(2) };
  const first = roomReport(state, null, signal, true, now, 11);
  assert.deepEqual(first.rooms.map((r) => r.state), ["usage", "assignment", "paused", "local"]);
  assert.deepEqual(first.rooms.filter((r) => r.probe).map((r) => r.probe), [11]);
  const next = roomReport(state, first, signal, true, now + 60_000, 12);
  assert.deepEqual(next, first);
  state.budget.complete = true;
  Object.assign(portfolio.runs[0], { setupOnly: true, credits: 56.39504 });
  const restored = roomReport(state, next, signal, true, now + 6 * 60_000, 13);
  assert.equal(restored.rooms[0].state, "setup");
  assert.equal(restored.rooms[3].state, "signal", "exactly eight minutes is stale");
  assert.equal(restored.lessons[0].state, "usage");
  assert.equal(restored.lessons[0].next, "setup");
  assert.equal(restored.lessons[0].probe, 11);
  assert.deepEqual(state.localResearch, snapshot.localResearch);
  portfolio.runs.unshift({ id: 56, status: "queued" });
  const active = roomReport(state, restored, { phase: "training", reportedAt: time(-30) }, false, now + 600_000, 14);
  assert.equal(active.rooms[0].state, "active");
  assert.equal(active.rooms[3].state, "signal");
  assert.ok(active.rooms.every((room) => !room.probe));
  assert.equal(active.lessons[0].next, "active");
  assert.equal(active.lessons[0].runId, 55);
});

test("review gaps outlive newer no-ops; compute time and cost only from observed work", () => {
  const state = structuredClone(snapshot);
  const run = { status: "completed", branch: "main", jobs: [{ name: "agent", conclusion: "success" }] };
  state.projects[0].runs = [
    { ...run, id: 2, createdAt: time(30), updatedAt: time(10), conclusion: "success", noChange: true, credits: null },
    { ...run, id: 1, createdAt: time(130), updatedAt: time(90), conclusion: "failure", unreviewed: true },
    { ...run, id: 3, createdAt: time(20000), updatedAt: time(19000), conclusion: "failure", unreviewed: true }
  ];
  const report = roomReport(state, null, null, true, now, 15);
  assert.deepEqual(report.unreviewed, [1]);
  assert.deepEqual(report.slowest, { runId: 1, minutes: 40 });
  assert.deepEqual(report.noChange, { count: 1, minutes: 20, credits: null });
});

test("unreviewed handoffs link only unique, unexpired metadata on the actual source and never download a patch", async () => {
  const { github, add, artifacts, status, calls } = fixture();
  delete status.localResearch;
  const source = add(31, 20, "handoff");
  github.rest.actions.getWorkflowRun = () => ({ data: { ...source, repository: { ...repo, id: 81 } } });
  const digest = "e".repeat(64);
  const job = { id: source.id, head_sha: base, head_branch: "main", repository_id: 81, head_repository_id: 81 };
  const artifact = { name: `factory-unreviewed-${digest}`, workflow_run: job, expired: false, expires_at: time(-20) };
  artifacts.push(artifact);
  status.projects[0].runs.push({ id: source.id, unreviewed: true, createdAt: time(60), updatedAt: time(20),
    status: "completed", conclusion: "failure", branch: "main", jobs: [] });
  const read = async () => (await maintenanceReport(github, status, undefined, true, 101, now)).handoffs;
  assert.deepEqual(await read(), [{ source: 31, base, digest, expiresAt: time(-20) }]);
  artifacts.push(artifact);
  assert.deepEqual(await read(), []);
  artifacts.pop();
  for (const change of [{ expired: true }, { expires_at: time(0) }, { workflow_run: { ...job, head_sha: "b".repeat(40) } },
    { workflow_run: { ...job, head_repository_id: 82 } }, { name: "factory-pending-" + digest }]) {
    artifacts[0] = { ...artifact, ...change };
    assert.deepEqual(await read(), []);
  }
  assert.deepEqual(calls, []);
});

test("a queued cron that skips the builder does not buy a second probe of the same failed install", () => {
  const state = structuredClone(snapshot);
  const runs = state.projects[0].runs;
  runs.push({ id: 51, branch: "main", status: "completed", conclusion: "failure", updatedAt: time(40),
    setupOnly: true, jobs: [{ name: "agent", conclusion: "failure" }] });
  const first = roomReport(state, null, null, true, now, 101);
  runs.unshift({ id: 52, status: "in_progress", branch: "main", jobs: [] });
  const during = roomReport(state, first, null, true, now + 60_000, 102);
  assert.equal(during.rooms[0].state, "active");
  Object.assign(runs[0], { status: "completed", updatedAt: time(-1), jobs: [{ name: "agent", conclusion: "skipped" }] });
  const after = roomReport(state, during, null, true, now + 120_000, 103);
  assert.deepEqual(after.rooms[0], first.rooms[0]);
  assert.deepEqual(after.lessons, []);
  runs.unshift({ ...runs[1], id: 53 });
  const different = roomReport(state, after, null, true, now + 180_000, 104);
  assert.equal(different.rooms[0].probe, 104);
  assert.equal(different.lessons[0].probe, 101);
});

function fixture() {
  const calls = [], items = [], runs = [], checks = [];
  const jobs = new Map();
  const status = structuredClone(snapshot);
  const artifacts = [];
  const client = { rest: {
    issues: { listForRepo() {} }, pulls: {},
    repos: { getBranch: () => ({ data: { commit: { sha: base } } }),
      getContent: () => ({ data: { content: Buffer.from(JSON.stringify(status)).toString("base64") } }) },
    actions: {
      listWorkflowRuns: ({ workflow_id, created }) => {
        const input = workflow_id === "portfolio-factory.lock.yml" ? runs : workflow_id === "factory-maintenance-checks.yml" ? checks : [];
        const selected = input.filter((r) => r.created_at >= created.slice(2));
        return { data: { total_count: selected.length, workflow_runs: selected } };
      },
      listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: jobs.get(run_id).length, jobs: jobs.get(run_id) } }),
      listWorkflowRunArtifacts: () => ({ data: { total_count: artifacts.length, artifacts } }),
      createWorkflowDispatch: (call) => calls.push(call)
    }
  }, paginate: () => items };
  const add = (id, age, kind) => {
    const failed = kind === "handoff" || kind === "setup";
    const result = { id, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
      run_attempt: 1, head_sha: base, head_branch: "main", head_repository: repo, repository: repo,
      display_title: "Portfolio software factory", created_at: time(age + 45), updated_at: time(age),
      status: "completed", conclusion: failed ? "failure" : "success" };
    const steps = [{ name: "Execute GitHub Copilot CLI", conclusion: kind === "setup" ? "skipped" : "success",
      started_at: time(age + (kind === "handoff" || kind === "slow" ? 38 : 12)), completed_at: time(age + 2) }];
    if (kind === "handoff") steps.push({ name: "Preserve unreviewed candidate", conclusion: "success" });
    if (kind === "empty") steps.push({ name: "Record explicit no-op", conclusion: "success" });
    if (kind === "setup") steps.push({ name: "Install locked dependencies", conclusion: "failure" });
    jobs.set(id, ["agent", "queue", "safe_outputs", "detection", "conclusion"].map((name) => ({
      name, run_attempt: 1, head_sha: base, status: "completed",
      conclusion: name === "conclusion" ? result.conclusion : kind === "setup" && name === "agent" ? "failure" : "success",
      steps: name === "agent" ? steps : name === "conclusion" && failed ? [{ name: "Record incomplete", conclusion: "success" }] : []
    })));
    runs.unshift(result);
    return result;
  };
  return { github: client, calls, items, jobs, checks, artifacts, status, add };
}

test("a costly interrupted review can replace one discovery, never an order, hold, or budget gate", async () => {
  const { github, add, calls, items, status } = fixture();
  add(401, 120, "handoff");
  const tick = () => requestMissedSlot(github, now, true, false, undefined, true);
  status.budget.complete = false;
  await tick();
  assert.equal(calls.length, 0);
  status.budget.complete = true;
  items.push({ number: 20, state: "open", user: { login: "owner" }, labels: ["software-factory", "factory-hold"] });
  await tick();
  assert.equal(calls.length, 0);
  items.pop();
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].inputs, { mode: "maintenance", publish: "false", maintenance: "handoff-401" });
  const attempt = add(402, 0, "active");
  Object.assign(attempt, { display_title: "Portfolio maintenance handoff-401", created_at: time(1), status: "in_progress" });
  const context = { actor: bot.login, eventName: "workflow_dispatch", ref: "refs/heads/main", runId: 402, sha: base };
  const admit = (change, ctx) => admitPortfolio(github, { ...context, ...ctx },
    { ...calls[0].inputs, publish: false, upkeep: true, autoMerge: true, ...change }, now);
  assert.deepEqual((await admit()).maintenance, { kind: "handoff", evidence: [{ id: 401, minutes: 36 }] });
  for (const change of [{ publish: true }, { autoMerge: false }, { upkeep: false }, { maintenance: "handoff-402" },
    { mode: "investigate" }, { repair: "other" }, { peer: "99" }]) await assert.rejects(admit(change));
  await assert.rejects(admit({}, { actor: "sidagarwal-labs" }));
  items.push({ number: 20, state: "open", labels: ["software-factory"] });
  assert.equal((await admit()).allow, false);
  items.pop();
  attempt.status = "completed";
  assert.equal((await maintenancePlan(github, now)).key, undefined, "no recursive maintenance");
});

test("near-threshold durations cannot round up into a paid investigation", async () => {
  const { add, github, jobs } = fixture();
  add(1, 60, "handoff");
  jobs.get(1)[0].steps[0].started_at = time(91.9);
  assert.equal((await maintenancePlan(github, now)).key, undefined);
  jobs.get(1)[0].steps[0].started_at = time(92);
  assert.equal((await maintenancePlan(github, now)).key, "handoff-1");
});

test("unproductive discovery backs off, but never for an isolated no-op or a human preview", async () => {
  const { github, add } = fixture();
  add(1, 175, "empty");
  assert.equal((await maintenancePlan(github, now)).key, undefined);
  add(2, 100, "empty");
  const third = add(3, 45, "empty");
  third.actor = { login: "sidagarwal-labs" };
  assert.equal((await maintenancePlan(github, now)).key, undefined);
  third.actor = bot;
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "no-change-3");
  assert.equal(plan.cooldown, time(-75));
  const cron = add(4, 0, "active");
  Object.assign(cron, { event: "schedule", created_at: time(1), status: "in_progress" });
  const ctx = { actor: "owner", eventName: "schedule", runId: 4, sha: base };
  assert.equal((await admitPortfolio(github, ctx, { mode: "investigate", upkeep: true, autoMerge: true }, now)).allow, false);
  cron.event = "workflow_dispatch";
  cron.status = "completed";
  cron.display_title = "Portfolio maintenance no-change-3";
  assert.equal((await maintenancePlan(github, now + 75 * 60_000)).cooldown, null);
  assert.equal((await maintenancePlan(github, now + 75 * 60_000)).key, undefined);
});

test("no-change discovery of one revision waits 2, 6, then 24 hours, beyond the daily window, until something changes", async () => {
  const { github, add, jobs, status } = fixture();
  const reads = [];
  const list = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => { reads.push(args.run_id); return list(args); };
  const older = add(1, 400, "empty");
  older.head_sha = "b".repeat(40);
  jobs.get(1).forEach((job) => { job.head_sha = older.head_sha; });
  add(2, 300, "empty");
  add(3, 200, "empty");
  const cron = add(4, 150, "empty");
  Object.assign(cron, { event: "schedule", created_at: time(151) });
  jobs.get(4)[0].conclusion = "skipped";
  add(5, 100, "empty");
  assert.equal((await maintenancePlan(github, now)).cooldown, time(100 - 2 * 60), "another revision does not extend the streak");
  add(6, 30, "empty");
  assert.equal((await maintenancePlan(github, now)).cooldown, time(30 - 6 * 60));
  add(7, 10, "empty");
  assert.equal((await maintenancePlan(github, now)).cooldown, time(10 - 24 * 60));

  const later = now + 23 * 3_600_000;
  reads.length = 0;
  assert.equal((await maintenancePlan(github, later)).cooldown, time(10 - 24 * 60), "the top tier outlives the daily window");
  assert.ok(!reads.includes(4), "a denied cron costs no job read");
  assert.ok(!reads.includes(1), "the walk stops at the top tier");
  delete status.localResearch;
  status.projects[0].runs = [{ id: 7, createdAt: time(55), updatedAt: time(10), status: "completed", conclusion: "success",
    branch: "main", noChange: true, jobs: [{ name: "agent", conclusion: "success" }] }];
  const room = async (at) => (await maintenanceReport(github, status, undefined, true, 101, at)).rooms[0].state;
  assert.equal(await room(later), "watching", "a deliberate cooldown is not a long gap");
  assert.equal(await room(now + 26 * 3_600_000), "overdue");

  github.rest.repos.getBranch = () => ({ data: { commit: { sha: "c".repeat(40) } } });
  assert.equal((await maintenancePlan(github, now)).cooldown, null, "a new main revision restarts discovery");
  github.rest.repos.getBranch = () => ({ data: { commit: { sha: base } } });
  const order = add(8, 5, "work");
  order.display_title = `Portfolio order 201-writing-${"c".repeat(64)}`;
  assert.equal((await maintenancePlan(github, now)).cooldown, null, "a newer owner order restarts the count");
  order.display_title = "Portfolio software factory";
  assert.equal((await maintenancePlan(github, now)).cooldown, null, "so does a discovery with a result");
  for (const id of [9, 10, 11]) add(id, 13 - id, "empty");
  assert.equal((await maintenancePlan(github, now)).cooldown, time(2 - 2 * 60));
  const unmerged = add(12, 1.5, "work");
  unmerged.display_title = `Portfolio order 202-writing-${"d".repeat(64)}`;
  add(13, 1, "empty");
  assert.equal((await maintenancePlan(github, now)).cooldown, null, "an order between empty discoveries restarts the count");
});

test("discovery handoffs are opt-in, same-base and bounded; they cannot change admission", async () => {
  const { github, add, jobs, calls } = fixture();
  for (let id = 1; id <= 7; id++) {
    const run = add(id, 700 - id * 80, id === 7 ? "work" : "empty");
    if (id === 5) run.actor = { login: "sidagarwal-labs" };
    if (id === 6) {
      run.head_sha = "b".repeat(40);
      jobs.get(id).forEach((job) => { job.head_sha = run.head_sha; });
    }
    const agent = jobs.get(id)[0];
    agent.run_id = id;
    agent.steps.push({ name: "Require the explorer's first-time phone visitor assessment", conclusion: "success" },
      { name: "Discovery record: improve storage and reload | note/load/blocked ok | note/save/blocked next", conclusion: "success" });
  }
  const current = add(8, 0, "work");
  Object.assign(current, { event: "schedule", created_at: time(1), status: "in_progress" });
  const ctx = { actor: "owner", eventName: "schedule", runId: 8, sha: base };
  const options = { mode: "investigate", upkeep: true, autoMerge: true };
  const shadow = await admitPortfolio(github, ctx, options, now);
  assert.equal(shadow.allow, true);
  assert.equal(shadow.lessons.handoffs, undefined);
  const advisory = await admitPortfolio(github, ctx, { ...options, advisory: true }, now);
  assert.deepEqual(advisory.lessons.handoffs?.map((entry) => entry.id), [4, 3, 2]);
  assert.equal(advisory.lessons.handoffs[0].next, "note/save/blocked");
  delete advisory.lessons.handoffs;
  assert.deepEqual(advisory, shadow);
  assert.deepEqual(calls, []);
});

test("a failed queue read defers one exact maintenance case only when both inference jobs provably skipped", async () => {
  const { github, add, jobs } = fixture();
  add(100, 180, "handoff");
  const queueFailure = (id) => {
    const attempt = add(id, 50, "setup");
    attempt.display_title = "Portfolio maintenance handoff-100";
    for (const job of jobs.get(id)) {
      job.conclusion = job.name === "queue" ? "failure" : "skipped";
      job.steps = job.name === "queue" ? [
        { name: "Check the factory backlog", conclusion: "failure" },
        { name: "Enforce shared paid admission", conclusion: "skipped" }
      ] : [];
    }
    return attempt;
  };
  const first = queueFailure(101);
  const plan = async () => (await maintenancePlan(github, now)).key;
  assert.equal(await plan(), "handoff-100");
  for (const [item, field, value] of [
    [first, "run_attempt", 2], [first, "display_title", "Portfolio maintenance handoff-99"],
    [jobs.get(101)[0], "conclusion", "failure"], [jobs.get(101)[3], "conclusion", "success"],
    [jobs.get(101)[1].steps[1], "conclusion", "failure"]
  ]) {
    const original = item[field];
    item[field] = value;
    assert.equal(await plan(), undefined);
    item[field] = original;
  }
  queueFailure(102);
  assert.equal(await plan(), undefined, "a persistent preflight failure cannot cause a dispatch loop");
});

test("one retained, approved automation proposal requests only read-only evaluation and then stops for review", async () => {
  const { github, add, calls, checks, jobs, artifacts, status } = fixture();
  const origin = add(900, 4, "maintenance");
  origin.display_title = "Portfolio maintenance slow-812";
  const digest = "b".repeat(64);
  await checkMaintenance(github, origin);
  assert.equal(calls.length, 0, "no artifact without verified preservation");
  jobs.get(900)[0].steps.push({ name: "Preserve maintenance proposal", conclusion: "success" });
  artifacts.push({ name: `factory-maintenance-${digest}`, expired: false });
  await checkMaintenance(github, origin);
  assert.deepEqual(calls[0].inputs, { source: "900", digest });
  assert.equal(calls[0].workflow_id, "factory-maintenance-checks.yml");
  checks.push({ id: 901, display_title: `Check maintenance 900 at ${digest}`, actor: bot,
    created_at: time(2), head_sha: base, event: "workflow_dispatch", status: "completed", conclusion: "success" });
  jobs.set(901, [{ name: "evaluate", status: "completed", conclusion: "success", head_sha: base, run_attempt: 1,
    steps: [{ name: "Run all script tests", conclusion: "success" }] }]);
  await checkMaintenance(github, origin);
  assert.equal(calls.length, 1);
  status.projects[0].runs = [{ id: 900, maintenance: "slow-812", createdAt: time(47), updatedAt: time(4),
    staged: true, status: "completed", conclusion: "success", branch: "main", jobs: jobs.get(900) }];
  const report = await maintenanceReport(github, status, undefined, true, 101, now);
  assert.deepEqual(report.attempts, [{ kind: "slow", source: 812, state: "sign-off", runId: 900, check: 901 }]);
  artifacts[0].expired = true;
  await assert.rejects(checkMaintenance(github, origin), /artifact/);
});
