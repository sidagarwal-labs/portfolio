import assert from "node:assert/strict";
import { test } from "node:test";
import { admitPortfolio, automaticSlot, checkNewDraft, readLearningBrief, reconcilePortfolio, requestMissedSlot, slotStart } from "../factory-cycle.mjs";
import { repository } from "../factory-dashboard.mjs";
import { findRepair, history } from "../factory-repair.mjs";

const now = Date.parse("2026-12-14T13:00:00Z");
const bot = { login: "github-actions[bot]" };
const owner = { login: "sidagarwal-labs" };
const snapshot = {
  version: 1, repository, generatedAt: new Date(now).toISOString(), policy: { recurring: true, dailyLimit: 10000 },
  budget: { state: "below-limit", complete: true, knownCredits: 45 },
  projects: ["portfolio", "reticle", "mcp-typescript-sdk"].map((id) => ({ id, runs: [] }))
};

function client({ runs = [], total = runs.length, status = snapshot, items = [] } = {}) {
  const calls = [];
  const github = {
    paginate: () => items,
    rest: {
      repos: { getContent: () => ({ data: { content: Buffer.from(JSON.stringify(status)).toString("base64") } }) },
      issues: { listForRepo: () => ({ data: items }) }, pulls: {},
      actions: {
        listWorkflowRuns: () => ({ data: { total_count: total, workflow_runs: runs } }),
        createWorkflowDispatch: (call) => calls.push(call)
      }
    }
  };
  return { github, calls };
}

test("only the first attempt in a UTC slot is admitted, including late cron and heartbeat races", async () => {
  const start = Date.parse("2026-12-14T12:21:00Z");
  assert.equal(slotStart(start), start);
  assert.equal(slotStart(start - 1), start - 3_600_000);
  assert.equal(slotStart(start + 3_600_000), start + 3_600_000);
  assert.equal(await automaticSlot(client().github, null, start + 29 * 60_000), false);
  const { github } = client({ runs: [{ id: 20 }, { id: 19 }] });
  assert.equal(await automaticSlot(github, 19, now), true);
  assert.equal(await automaticSlot(github, 20, now), false);
  await assert.rejects(automaticSlot(github, 21, now), /not visible/);
  await assert.rejects(automaticSlot(client({ total: 1 }).github, null, now), /Incomplete/);
});

test("seven days of hourly history cannot hide an older attempt or accept incomplete pagination", async () => {
  const runs = Array.from({ length: 168 }, (_, i) => ({ id: 168 - i }));
  const { github } = client();
  github.rest.actions.listWorkflowRuns = ({ page }) => ({ data: {
    total_count: runs.length, workflow_runs: runs.slice((page - 1) * 100, page * 100)
  } });
  const read = () => history(github, "portfolio-factory.lock.yml", "2026-12-07T12:21:00Z");
  assert.deepEqual(await read(), runs);
  runs[165].id = runs[0].id;
  await assert.rejects(read(), /Incomplete/);
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: 168, workflow_runs: runs.slice(0, 50) } });
  await assert.rejects(read(), /Incomplete/);
});

test("a genuine automatic finding with no patch gets one fresh investigation, not a replay of unseen work", async () => {
  const created = "2026-12-14T11:50:00Z";
  const run = {
    id: 37, head_branch: "main", head_sha: "a".repeat(40), run_attempt: 1, repository: { full_name: repository },
    head_repository: { full_name: repository }, event: "workflow_dispatch", actor: bot, status: "completed",
    path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio software factory", conclusion: "success",
    created_at: "2026-12-14T11:31:00Z", updated_at: "2026-12-14T11:51:00Z"
  };
  const item = {
    number: 175, state: "open", title: "[factory] Section focus", user: { ...bot, type: "Bot" }, locked: false,
    labels: [{ name: "software-factory" }], created_at: created, updated_at: created, comments: 0,
    body: `No patch yet.\n<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory",
      run_attempt: "1", run_id: "37", publishing_job: { key: "safe_outputs", check_run_id: "88" } })} -->`
  };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    id: name === "safe_outputs" ? 88 : 23, name, head_sha: run.head_sha, run_attempt: 1, status: "completed",
    conclusion: "success", started_at: "2026-12-14T11:49:00Z", completed_at: run.updated_at, steps: []
  }));
  const { github, calls } = client();
  const { actions, issues, repos } = github.rest;
  const base = "b".repeat(40);
  repos.getBranch = () => ({ data: { commit: { sha: base } } });
  issues.listComments = () => {};
  github.paginate = (method) => method === issues.listComments ? [] : [item];
  const attempts = [];
  actions.listWorkflowRuns = ({ created }) => {
    const found = Date.parse(created.slice(2)) === slotStart(now) ? attempts : [run, ...attempts];
    return { data: { total_count: found.length, workflow_runs: found } };
  };
  actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 0, artifacts: [] } });
  actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  const find = (change) => findRepair(github, [{ ...item, ...change }], { now });
  for (const change of [{ updated_at: run.updated_at }, { locked: true }, { comments: 1 },
    { body: item.body.replace("88", "89") }, { body: `Factory return: tests ${"c".repeat(64)}\n${item.body}` }]) {
    assert.equal(await find(change), null);
  }
  await requestMissedSlot(github, now, true);
  assert.equal(calls.length, 1);
  const { repair } = calls[0].inputs;
  assert.match(repair, /^finding-175-37-37-[0-9a-f]{64}$/);
  attempts.push({ ...run, id: 38, display_title: `Portfolio repair ${repair}`, head_sha: base });
  const admission = await admitPortfolio(github, {
    actor: bot.login, eventName: "workflow_dispatch", ref: "refs/heads/main", sha: base, runId: 38
  }, { autoMerge: true, mode: "investigate", publish: true, issue: "", repair }, now);
  assert.equal(admission.repair.reason, "finding");
  assert.equal(admission.repair.base, base);
  assert.equal((await find()).attempt, 38);
  await requestMissedSlot(github, now + 3_600_000, true);
  assert.equal(calls.length, 1);
});

test("an interrupted exact reviewer return reserves the next slot and can reclaim only a demonstrably unpaid cron", async () => {
  const base = "a".repeat(40);
  const digest = "f".repeat(64);
  const run = {
    id: 37, head_branch: "main", head_sha: base, run_attempt: 1, repository: { full_name: repository },
    head_repository: { full_name: repository }, event: "workflow_dispatch", actor: bot, status: "completed",
    path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio software factory", conclusion: "failure"
  };
  const cron = { ...run, id: 38, event: "schedule", conclusion: "success" };
  const slot = [cron];
  const { github, calls } = client();
  const { actions, repos } = github.rest;
  const jobs = (names) => names.map((name) => ({
    name, head_sha: base, run_attempt: 1, status: "completed", conclusion: "success", steps: []
  }));
  const source = jobs(["queue", "agent", "detection", "safe_outputs", "conclusion"]);
  source[1].steps.push({ name: "Preserve rejected candidate", conclusion: "success" });
  source.at(-1).conclusion = "failure";
  const skipped = jobs(["queue", "agent", "detection"]);
  skipped[0].steps.push({ name: "Enforce shared paid admission", conclusion: "skipped" });
  skipped[1].conclusion = skipped[2].conclusion = "skipped";
  const artifact = { name: `factory-return-revise-${digest}`, expired: false };
  repos.getBranch = () => ({ data: { commit: { sha: base } } });
  actions.listWorkflowRuns = ({ created }) => {
    const history = Date.parse(created.slice(2)) === slotStart(now) ? slot : [run, ...slot];
    return { data: { total_count: history.length, workflow_runs: history } };
  };
  actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 1, artifacts: [artifact] } });
  actions.listJobsForWorkflowRun = ({ run_id }) => {
    const jobs = run_id === cron.id ? skipped : source;
    return { data: { total_count: jobs.length, jobs } };
  };
  const context = { actor: bot.login, eventName: "schedule", runId: cron.id, ref: "refs/heads/main", sha: base };
  const options = { autoMerge: true, mode: "investigate", publish: true, issue: "" };
  assert.equal((await admitPortfolio(github, context, options, now)).allow, false);
  assert.equal(await automaticSlot(github, null, now), false);
  skipped[2].conclusion = "success";
  await requestMissedSlot(github, now, true);
  skipped[2].conclusion = "skipped";
  artifact.expired = true;
  await requestMissedSlot(github, now, true);
  artifact.expired = false;
  source[2].conclusion = "failure";
  await requestMissedSlot(github, now, true);
  source[2].conclusion = "success";
  assert.equal(calls.length, 0);
  await requestMissedSlot(github, now, true);
  const repair = calls[0].inputs.repair;
  assert.equal(repair, `revise-0-37-37-${digest}`);
  slot.push({ ...run, id: 39, status: "in_progress", conclusion: null, display_title: `Portfolio repair ${repair}` });
  const paid = await admitPortfolio(github, { ...context, runId: 39, eventName: "workflow_dispatch" }, { ...options, repair }, now);
  assert.equal(paid.allow, true);
  assert.equal(paid.repair.revision, digest);
  await requestMissedSlot(github, now, true);
  assert.equal(calls.length, 1);
});

test("missed-slot recovery refuses stale, active, partial and over-limit evidence or an open Portfolio item", async () => {
  for (const override of [
    { runs: [{ id: 55 }] }, { items: [{ number: 5, labels: [] }] },
    { status: { ...snapshot, generatedAt: new Date(now - 31 * 60_000).toISOString() } },
    { status: { ...snapshot, policy: { ...snapshot.policy, recurring: false } } },
    { status: { ...snapshot, budget: { ...snapshot.budget, knownCredits: 10000 } } },
    { status: { ...snapshot, budget: { ...snapshot.budget, complete: false } } },
    { status: { ...snapshot, projects: snapshot.projects.filter(({ id }) => id !== "reticle") } },
    { status: { ...snapshot, projects: snapshot.projects.map((p) => p.id === "reticle" ? { ...p, runs: [{ status: "queued" }] } : p) } }
  ]) {
    const { github, calls } = client(override);
    await requestMissedSlot(github, now);
    assert.deepEqual(calls, []);
  }
  const { github, calls } = client({ items: [{ number: 146, labels: ["factory-project:mcp-typescript-sdk"] }] });
  await requestMissedSlot(github, now);
  assert.deepEqual(calls.map(({ workflow_id, ref, inputs }) => [workflow_id, ref, inputs]),
    [["portfolio-factory.lock.yml", "main", { mode: "investigate", publish: "true" }]]);
});

test("a sparse issue summary cannot turn an accepted PR into a rejection", async () => {
  const { github } = client({ items: [
    { number: 158, state: "closed", title: "Loading state", labels: [], user: bot, pull_request: { url: "untrusted" } }
  ] });
  github.rest.pulls.get = (params) => {
    assert.deepEqual(params, { owner: owner.login, repo: "portfolio", pull_number: 158 });
    return { data: { state: "closed", merged_at: "2026-12-12T22:17:20Z" } };
  };
  assert.equal((await readLearningBrief(github, now)).outcomes[0].outcome, "merged");
  github.rest.pulls.get = () => ({ data: { state: "closed" } });
  await assert.rejects(readLearningBrief(github, now), /Unknown factory PR outcome/);
});

test("reviewed outcomes shift the next focus without importing arbitrary text or excluding an area forever", async () => {
  const item = { number: 41, state: "closed", labels: [], user: owner, title: "Keyboard focus: DO_NOT_COPY" };
  const results = [
    { ...item, state_reason: "not_planned" },
    { ...item, number: 42, title: "Mobile display", user: bot, pull_request: { merged_at: "2026-11-07T12:00:00Z" } },
    { ...item, number: 43, user: { login: "other" } },
    { ...item, number: 44, labels: ["factory-project:mcp-typescript-sdk"] }
  ];
  const slots = Array.from({ length: 12 }, (_, i) => now + i * 3_600_000);
  const briefs = await Promise.all(slots.map((time) => readLearningBrief(client({ items: results }).github, time)));
  const empty = await Promise.all(slots.map((time) => readLearningBrief(client().github, time)));
  assert.deepEqual(briefs[0].outcomes.map(({ number, outcome }) => [number, outcome]), [[41, "declined"], [42, "merged"]]);
  assert.ok(briefs.some((brief, index) => brief.focus !== empty[index].focus));
  assert.equal(new Set(briefs.map((brief) => brief.focus)).size, 6);
  assert.deepEqual(new Set(briefs.map((brief) => brief.intent)), new Set(["improve", "repair"]));
  const goals = new Set([...briefs, ...empty].map((brief) => brief.goal));
  assert.equal(goals.size, 1, "past decisions and slot rotation must not replace the primary goal");
  assert.match(briefs[0].goal, /first-time visitor.*project.*contribution.*demo or source.*phone/i);
  assert.equal(JSON.stringify(briefs).includes("DO_NOT_COPY"), false);
});

test("draft CI is dispatched only for an owned, fresh, matching bot proposal at its exact revision", async () => {
  const run = { id: 37, event: "schedule", head_branch: "main", conclusion: "success", created_at: "2026-12-14T04:00:00Z", updated_at: "2026-12-14T04:30:00Z" };
  const draft = {
    number: 78, user: bot, state: "open", draft: true, base: { ref: "main" },
    head: { repo: { full_name: repository }, ref: "factory/fix", sha: "1".repeat(40) },
    title: "[factory] Fix", body: `Factory run: https://github.com/${repository}/actions/runs/37`,
    labels: [{ name: "software-factory" }], created_at: "2026-12-14T04:25:00Z"
  };
  const { github, calls } = client({ items: [
    { ...draft, number: 11, user: owner }, { ...draft, number: 12, head: { ...draft.head, repo: { full_name: "other/project" } } },
    { ...draft, number: 13, created_at: "2026-12-13T04:00:00Z" }, { ...draft, number: 14, body: `${draft.body}0` }, draft
  ] });
  await checkNewDraft(github, { ...run, conclusion: "failure" });
  assert.equal(calls.length, 0);
  const history = [{ ...run, id: 38, created_at: "2026-12-14T05:00:00Z", updated_at: "2026-12-14T05:30:00Z" }, run];
  const checks = [];
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const runs = workflow_id === "test-portfolio.yml" ? checks : history;
    return { data: { total_count: runs.length, workflow_runs: runs } };
  };
  // The older run produced the draft, the newer one did not.
  await reconcilePortfolio(github, now);
  assert.equal(calls.length, 1);
  checks.push({ display_title: `Validate factory draft 78 at ${draft.head.sha}` });
  await checkNewDraft(github, run);
  await reconcilePortfolio(github, now);
  assert.deepEqual(calls.map(({ workflow_id, ref, inputs }) => [workflow_id, ref, inputs]),
    [["test-portfolio.yml", "main", { factory_pr: "78", factory_head: draft.head.sha, factory_run: "37" }]]);
  checks.length = 0;
  await checkNewDraft(github, { ...run, event: "workflow_dispatch", actor: owner });
  assert.deepEqual(calls[1].inputs, { factory_pr: "78", factory_head: draft.head.sha });
});
