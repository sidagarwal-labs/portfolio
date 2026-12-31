import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { admitPortfolio, automaticSlot, checkNewDraft, readLearningBrief, reconcilePortfolio, reconcileSource, requestMissedSlot, slotStart } from "../factory-cycle.mjs";
import { repository } from "../factory-dashboard.mjs";
import { findRepair, history } from "../factory-repair.mjs";
import { approvedTicket, availableTickets, checkLease, verifyTicket } from "../factory-orders.mjs";
import { classifyResult, duplicateCI, improvementMetrics, portfolioFlow, rolloutProgress } from "../factory-flow.mjs";
import { dispatchCheckpoint } from "../factory-checkpoint.mjs";

const now = Date.parse("2026-12-14T13:00:00Z");
const bot = { login: "github-actions[bot]" };
const owner = { login: "sidagarwal-labs" };
const snapshot = {
  version: 1, repository, generatedAt: new Date(now).toISOString(), policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30 },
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

test("a supervisor can stage one correction of a pinned owned draft but cannot grant publication", async () => {
  const base = "a".repeat(40);
  const head = "b".repeat(40);
  const pr = { number: 216, title: "[factory] Phone", user: owner, author_association: "OWNER", locked: false,
    state: "open", draft: true, commits: 1, pull_request: {}, labels: [{ name: "software-factory" }],
    head: { ref: "agents/example", sha: head, repo: { full_name: repository } },
    base: { ref: "main", sha: base, repo: { full_name: repository } }, body: "## Supervisor verdict: REVISE\nCheck a legacy phone." };
  const repair = `${pr.number}-${head}-${createHash("sha256").update(pr.body).digest("hex")}`;
  const context = { actor: owner.login, eventName: "workflow_dispatch", runId: 91, ref: "refs/heads/main", sha: base };
  const opts = { repair, publish: false, mode: "supervised" };
  const run = { actor: owner, event: "workflow_dispatch", head_sha: base, display_title: `Portfolio supervised ${repair}`,
    id: 91, status: "in_progress", run_attempt: 1 };
  const runs = [run];
  const { github } = client({ items: [pr] });
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: runs.length, workflow_runs: runs } });
  github.rest.git = { getCommit: () => ({ data: { sha: head, parents: [{ sha: base }] } }) };
  const check = (options, ctx) => admitPortfolio(github, { ...context, ...ctx }, { ...opts, ...options }, now);
  const result = await check();
  assert.equal(result.repair.revision, head);
  assert.equal(result.repair.feedback, pr.body);
  assert.equal(result.repair.reason, "supervised");
  assert.equal(result.allow, true);
  for (const options of [{ publish: true }, { peer: "42" }, { order: "test" }, { issue: "1" }, { repair: "not-pinned" }]) {
    await assert.rejects(check(options));
  }
  for (const ctx of [{ actor: bot.login }, { actor: "another" }, { eventName: "schedule" }, { ref: "refs/heads/topic" }]) {
    await assert.rejects(check({}, ctx), /owner-pinned/);
  }
  for (const change of [{ draft: false }, { commits: 2 }, { locked: true }, { user: bot }, { body: `${pr.body}\nEdited` },
    { head: { ...pr.head, sha: base } }, { head: { ...pr.head, repo: { full_name: "other/portfolio" } } },
    { labels: [...pr.labels, { name: "factory-hold" }] }]) {
    const old = { ...pr };
    Object.assign(pr, change);
    await assert.rejects(check(), /draft/);
    Object.assign(pr, old);
  }
  runs.push({ ...run, id: 90, status: "completed", display_title: `Portfolio supervised 216-${head}-${"c".repeat(64)}` });
  await assert.rejects(check(), /exhausted/);
});

test("returning an integrated owner draft requires its latest staged proposal and an unresolved exact-head review", async () => {
  const base = "a".repeat(40), input = "b".repeat(40), head = "c".repeat(40), digest = "d".repeat(64);
  const repo = { full_name: repository };
  const pr = { number: 218, title: "[factory] Phone", user: owner, author_association: "OWNER", locked: false,
    state: "open", draft: true, commits: 3, pull_request: {}, labels: [{ name: "software-factory" }],
    head: { ref: "agents/example", sha: head, repo }, base: { ref: "main", sha: base, repo },
    body: "## Supervisor verdict: REVISE\nBack only navigates the frame." };
  const key = (sha) => `${pr.number}-${sha}-${createHash("sha256").update(pr.body).digest("hex")}`;
  const run = { id: 92, actor: owner, event: "workflow_dispatch", head_sha: base, head_branch: "main", run_attempt: 1,
    status: "in_progress", display_title: `Portfolio supervised ${key(head)}`, repository: repo, head_repository: repo,
    path: ".github/workflows/portfolio-factory.lock.yml" };
  const prior = { ...run, id: 91, status: "completed", conclusion: "success", display_title: `Portfolio supervised ${key(input)}` };
  const { github } = client({ runs: [run, prior] });
  const app = { login: "chatgpt-codex-connector[bot]", type: "Bot" };
  const review = { commit_sha: head, status: "completed", has_any_findings: true, has_unresolved_findings: true };
  const lines = [{ user: app, commit_id: head, body: "Try Back in the frame." }];
  const { issues, pulls, actions, repos } = github.rest;
  issues.listComments = () => [{ user: app, performed_via_github_app: { slug: "chatgpt-codex-connector" },
    body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: review })} -->` }];
  issues.listForRepo = () => [pr];
  pulls.get = () => ({ data: pr });
  pulls.listReviewComments = () => lines;
  pulls.listReviews = () => [];
  github.paginate = (method) => method();
  github.rest.git = { getCommit: () => ({ data: { sha: head, parents: [{ sha: "e".repeat(40) }] } }) };
  repos.compareCommits = ({ base }) => ({ data: { status: "ahead", merge_base_commit: { sha: base } } });
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, head_sha: base, status: "completed", conclusion: "success", run_attempt: 1,
    steps: [{ name: "Preserve proposal for supervised review", conclusion: "success" }]
  }));
  const artifact = { name: `factory-supervised-${digest}`, expired: false };
  actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  actions.listWorkflowRunArtifacts = ({ run_id }) => {
    assert.equal(run_id, prior.id);
    return { data: { total_count: 1, artifacts: [artifact] } };
  };
  const check = () => admitPortfolio(github, { actor: owner.login, eventName: "workflow_dispatch", runId: run.id,
    ref: "refs/heads/main", sha: base }, { mode: "supervised", repair: key(head), publish: false }, now);
  const { repair } = await check();
  assert.equal(repair.originalBase, base);
  assert.equal(repair.stagedDigest, digest);
  for (const [item, property, value] of [
    [review, "commit_sha", input], [review, "has_unresolved_findings", false], [lines[0], "commit_id", input],
    [prior, "conclusion", "failure"], [prior, "run_attempt", 2], [artifact, "expired", true],
    [jobs[1].steps[0], "conclusion", "skipped"]
  ]) {
    const old = item[property];
    item[property] = value;
    await assert.rejects(check(), /draft|proposal/);
    item[property] = old;
  }
  lines.push({ user: owner, body: "Hold for review." });
  await assert.rejects(check(), /draft/);
  lines.pop();
  repos.compareCommits = () => ({ data: { status: "diverged", merge_base_commit: { sha: base } } });
  await assert.rejects(check(), /history/);
});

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

test("the owner label event authorizes one atomic attempt; only a disjoint, reserved peer may join", async () => {
  const { github, calls } = client();
  const created = new Date(now - 10 * 60_000).toISOString();
  const item = { number: 201, user: owner, state: "open", author_association: "OWNER", comments: 0, assignees: [],
    locked: false, title: "New reader", body: "Factory scope: writing", updated_at: created,
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const second = { ...item, number: 202, body: "Factory scope: robotics" };
  const duplicate = { ...item, number: 203 };
  const items = [duplicate, second, item];
  const event = { event: "labeled", label: { name: "factory-ready" }, actor: { ...owner, type: "User" }, id: 77, created_at: created };
  github.rest.issues.listEvents = () => {};
  github.paginate = (method) => method === github.rest.issues.listEvents ? [event] : items;
  const base = "a".repeat(40);
  const ticket = await approvedTicket(github, item, now);
  const makeRun = (id, key, suffix = "") => ({
    id, path: ".github/workflows/portfolio-factory.lock.yml", display_title: `Portfolio order ${key}${suffix}`,
    created_at: created, updated_at: created, repository: { full_name: repository }, head_repository: { full_name: repository },
    run_attempt: 1, status: "in_progress", head_sha: base, head_branch: "main", event: "workflow_dispatch", actor: bot
  });

  const primary = makeRun(501, ticket.key);
  const runs = [primary];
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: runs.length, workflow_runs: runs } });
  const jobs = [
    { name: "queue", run_attempt: 1, head_sha: base, status: "completed", conclusion: "success",
      steps: [{ name: "Confirm paired reservation", conclusion: "success" }] },
    { name: "agent", head_sha: base, status: "in_progress" }
  ];
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  const options = { mode: "investigate", publish: true, autoMerge: true, parallel: true, issue: "201", order: ticket.key };
  const context = { sha: base, ref: "refs/heads/main", runId: 501, eventName: "workflow_dispatch", actor: bot.login };
  assert.equal((await admitPortfolio(github, context, options, now)).pair, true);
  assert.deepEqual((await availableTickets(github, items, runs, now)).map((entry) => entry.number), [202]);
  assert.throws(() => checkLease(primary, ticket, now + 90 * 60_000), /lease/);
  assert.throws(() => checkLease({ ...primary, run_attempt: 2 }, ticket, now), /lease/);
  assert.equal((await verifyTicket(github, primary, items, now)).key, ticket.key);
  await assert.rejects(verifyTicket(github, primary, [second, { ...item, body: `${item.body}\nEdited` }], now), /approval/);
  await assert.rejects(verifyTicket(github, primary, [{ ...item, locked: true }], now), /approval/);
  const ledger = structuredClone(snapshot);
  Object.assign(ledger.policy, { jobLimit: 1000, detectionLimit: 30 });
  ledger.budget = { state: "unknown", knownCredits: 7801, complete: false, reservedRun: 501 };
  ledger.projects[0].runs.push({ id: 501, status: "in_progress", attempt: 1 });
  github.rest.repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify(ledger)).toString("base64") } });
  await requestMissedSlot(github, now, true, true);
  assert.equal(calls.length, 0, "the second lane cannot rely on a partially funded reservation");
  ledger.budget.knownCredits = 7800;
  await requestMissedSlot(github, now, true, true);
  assert.equal(calls.length, 1);
  const peer = calls[0].inputs;
  assert.equal(peer.issue, "202");
  assert.equal(peer.peer, "501");
  runs.push(makeRun(502, peer.order, " peer 501"));
  const joined = () => admitPortfolio(github, { ...context, runId: 502 }, { ...options, ...peer, publish: true }, now);
  assert.equal((await joined()).partner.runId, 501);
  const ordinary = item.body;
  item.body = "Factory scope: case-writing\nFactory outcome: Open archive\nFactory check: writing-journey\nFactory depends: none";
  primary.display_title = `Portfolio order ${(await approvedTicket(github, item, now)).key}`;
  await assert.rejects(joined(), /reserved partner/, "even a paired marker cannot make a trial a primary for a peer");
  item.body = ordinary;
  primary.display_title = `Portfolio order ${ticket.key}`;
  jobs[0].steps[0].conclusion = "skipped";
  await assert.rejects(joined(), /reserved partner/);
  assert.deepEqual(await availableTickets(github, items, runs, now), []);
  event.actor = { login: "other", type: "User" };
  assert.equal(await approvedTicket(github, item, now), null);
});

test("an order attempt whose agent never ran is offered once more after an hour, and only then admitted", async () => {
  const { github } = client();
  const minute = 60_000;
  const created = new Date(now - 10 * minute).toISOString();
  const item = { number: 201, user: owner, state: "open", author_association: "OWNER", comments: 0, assignees: [],
    locked: false, title: "New reader", body: "Factory scope: writing", updated_at: created,
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const event = { event: "labeled", label: { name: "factory-ready" }, actor: { ...owner, type: "User" }, id: 77, created_at: created };
  github.rest.issues.listEvents = () => {};
  github.paginate = (method) => method === github.rest.issues.listEvents ? [event] : [item];
  const base = "a".repeat(40);
  const ticket = await approvedTicket(github, item, now);
  const lost = { id: 501, path: ".github/workflows/portfolio-factory.lock.yml", display_title: `Portfolio order ${ticket.key}`,
    created_at: created, updated_at: new Date(now + 10 * minute).toISOString(), repository: { full_name: repository },
    head_repository: { full_name: repository }, run_attempt: 1, status: "completed", conclusion: "failure",
    head_sha: base, head_branch: "main", event: "workflow_dispatch", actor: bot };
  const runs = [lost];
  github.rest.actions.listWorkflowRuns = ({ created: since }) => {
    const rows = runs.filter((run) => !since || Date.parse(run.created_at) >= Date.parse(since.slice(2)));
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  const jobs = [
    { name: "queue", conclusion: "success", steps: [{ name: "Enforce shared paid admission", conclusion: "success" }] },
    { name: "agent", conclusion: "failure", steps: [{ name: "Execute GitHub Copilot CLI", conclusion: "skipped" },
      { name: "Install locked dependencies", conclusion: "failure" }] },
    { name: "detection", conclusion: "skipped", steps: [] }
  ].map((job) => ({ ...job, head_sha: base, run_attempt: 1, status: "completed" }));
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 0, artifacts: [] } });
  const at = now + 90 * minute;
  const offer = (time = at) => availableTickets(github, [item], runs, time);
  assert.deepEqual(await offer(now + 60 * minute), [], "wait out the quiet hour");
  assert.deepEqual((await offer()).map((entry) => [entry.key, entry.retry]), [[ticket.key, 1]]);
  const retry = { ...lost, id: 502, created_at: new Date(at - minute).toISOString(), status: "in_progress", conclusion: null };
  runs.push(retry);
  const context = { sha: base, ref: "refs/heads/main", runId: retry.id, eventName: "workflow_dispatch", actor: bot.login };
  const options = { mode: "investigate", publish: true, autoMerge: true, issue: "201", order: ticket.key };
  assert.equal((await admitPortfolio(github, context, options, at)).lease.key, ticket.key);
  assert.deepEqual(await offer(), [], "the retry holds the lease");
  Object.assign(retry, { status: "completed", conclusion: "failure", updated_at: new Date(at).toISOString() });
  assert.deepEqual(await offer(at + 2 * 60 * minute), [], "one retry per approval");
  runs.pop();
  for (const [record, property, value] of [[jobs[1].steps[0], "conclusion", "success"], [jobs[1].steps[0], "conclusion", "failure"],
    [jobs[2], "conclusion", "failure"],
    [lost, "conclusion", "cancelled"], [item, "updated_at", new Date(now).toISOString()]]) {
    const old = record[property];
    record[property] = value;
    assert.deepEqual(await offer(), [], `${property}: ${value}`);
    record[property] = old;
  }
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 1, artifacts: [{ name: "factory-rejected-candidate" }] } });
  assert.deepEqual(await offer(), [], "a retained candidate is a result");
});

async function interruptedOrder(t, scope = "factory") {
  const previous = process.env.FACTORY_ORDER_HANDOFFS;
  process.env.FACTORY_ORDER_HANDOFFS = "true";
  t.after(() => {
    if (previous === undefined) delete process.env.FACTORY_ORDER_HANDOFFS;
    else process.env.FACTORY_ORDER_HANDOFFS = previous;
  });
  const at = (minutes) => new Date(now - minutes * 60000).toISOString();
  const base = "a".repeat(40);
  const issue = { number: 255, state: "open", title: "Tour the rooms", body: `Factory scope: ${scope}`,
    user: owner, author_association: "OWNER", comments: 0, assignees: [], locked: false, created_at: at(90),
    updated_at: at(89), labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const approval = { event: "labeled", label: { name: "factory-ready" }, id: 771, actor: { ...owner, type: "User" }, created_at: issue.updated_at };
  const items = [issue];
  const { github, calls } = client({ items });
  const { actions, issues, pulls } = github.rest;
  issues.listEvents = () => {};
  pulls.listFiles = () => {};
  github.paginate = (fn) => fn === issues.listEvents ? [approval] : fn === issues.listForRepo ? items
    : fn === pulls.listFiles ? [{ filename: "src/features/factory/FactoryRoom.tsx" }] : [];
  const ticket = await approvedTicket(github, issue, now);
  const source = { id: 52227821936, display_title: `Portfolio order ${ticket.key}`, head_sha: base, head_branch: "main",
    actor: bot, triggering_actor: bot, repository: { full_name: repository }, head_repository: { full_name: repository },
    path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch", run_attempt: 1,
    created_at: at(81), updated_at: at(31), status: "completed", conclusion: "failure" };
  const runs = [source];
  const list = (rows) => ({ data: { total_count: rows.length, workflow_runs: rows } });
  actions.listWorkflowRuns = ({ workflow_id, created }) => list(workflow_id === "portfolio-factory.lock.yml"
    ? runs.filter((r) => Date.parse(r.created_at) >= Date.parse(created.slice(2))).reverse() : []);
  actions.getWorkflowRun = ({ run_id }) => ({ data: runs.find((r) => r.id === run_id) });
  const step = (name, conclusion = "success") => ({ name, conclusion, status: "completed" });
  const job = (name, steps, conclusion = "success") => ({ name, head_sha: base, run_id: source.id,
    run_attempt: 1, status: "completed", conclusion, steps });
  const jobs = [
    job("queue", [step("Check the factory backlog"), step("Enforce shared paid admission"),
      step("Confirm funded room portfolio"), step("Confirm paired reservation", "skipped")]),
    job("agent", [{ ...step("Execute GitHub Copilot CLI"), started_at: at(76), completed_at: at(33) },
      step("Separate approved and unreviewed work before teardown"), step("Redact secrets in logs"),
      ...["Record explicit no-op", "Preserve approved candidate", "Preserve unreviewed candidate", "Preserve rejected candidate"]
        .map((name) => step(name, "skipped"))]),
    job("detection", [step("Conclude threat detection")]), job("safe_outputs", [step("Process Safe Outputs")]),
    job("conclusion", [step("Record incomplete"), step("Handle agent failure", "failure")], "failure")
  ];
  const transfer = step("Transfer only the verified candidate to the isolated agent job");
  actions.listJobsForWorkflowRun = ({ run_id }) => {
    const rows = run_id === source.id ? jobs : [job("queue", [...jobs[0].steps, transfer]), job("agent", [step("Restore isolated order drafts")])]
      .map((entry) => ({ ...entry, run_id }));
    return { data: { total_count: rows.length, jobs: rows } };
  };
  const artifacts = ["agent", "usage", "safe-outputs-items"].map((name, i) => ({ name, id: 300 + i, expired: false,
    expires_at: at(-800), workflow_run: { id: source.id, head_sha: base, head_branch: "main" }, digest: `sha256:${"e".repeat(64)}` }));
  actions.listWorkflowRunArtifacts = () => ({ data: { total_count: artifacts.length, artifacts } });
  const schedule = () => requestMissedSlot(github, now, true, true, undefined, true);
  return { github, calls, ticket, issue, approval, source, runs, jobs, artifacts, items, schedule, at, base, transfer };
}

test("a #255-shaped interruption can hand off once on the same grant, never an ordinary retry or peer", async (t) => {
  const { github, calls, ticket, issue, source, runs, items, schedule, base, at, transfer } = await interruptedOrder(t);
  await schedule();
  assert.equal(calls.length, 1);
  const order = `${ticket.key} resume ${source.id}`;
  assert.deepEqual(calls[0].inputs, { mode: "investigate", publish: "true", issue: "255", order });
  const child = { ...source, id: source.id + 1, display_title: `Portfolio order ${order}`,
    status: "in_progress", conclusion: null, created_at: at(0), updated_at: at(0) };
  runs.push(child);
  const admit = (change, runId = child.id) => admitPortfolio(github, { actor: bot.login, ref: "refs/heads/main",
    sha: base, runId, eventName: "workflow_dispatch" }, { ...calls[0].inputs, publish: true, parallel: true, autoMerge: true, ...change }, now);
  const result = await admit();
  assert.equal(result.handoff.source, source.id);
  assert.equal(result.handoff.order, ticket.key);
  assert.equal(result.pair, false);
  await assert.rejects(admit({ order: ticket.key }), /lease/);
  await assert.rejects(admit({ peer: "3" }), /lease|peer/);
  issue.locked = true;
  assert.equal((await admit()).allow, false);
  issue.locked = false;
  runs.push({ ...child, id: child.id + 1 });
  assert.equal((await admit({}, child.id + 1)).allow, false, "the slot also excludes a racing dispatch");
  runs.pop();
  Object.assign(child, { status: "completed", conclusion: "success" });
  assert.equal((await verifyTicket(github, child, items, now)).key, ticket.key);
  transfer.conclusion = "skipped";
  await assert.rejects(verifyTicket(github, child, items, now), /handoff/);
  transfer.conclusion = "success";
  issue.body += "\nEdited";
  await assert.rejects(verifyTicket(github, child, items, now), /approval/);
  issue.body = "Factory scope: factory";
  source.run_attempt++;
  await assert.rejects(verifyTicket(github, child, items, now), /handoff/);
  source.run_attempt--;
  child.conclusion = "failure";
  const later = now + 3600000;
  github.rest.repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify({ ...snapshot, generatedAt: at(-60) })).toString("base64") } });
  await requestMissedSlot(github, later, true, false);
  assert.equal(calls.length, 1, "a failed continuation cannot fund another");
  runs.push({ ...child, id: child.id + 1, status: "in_progress", conclusion: null, created_at: at(-60) });
  await assert.rejects(admitPortfolio(github, { actor: bot.login, ref: "refs/heads/main", sha: base,
    runId: child.id + 1, eventName: "workflow_dispatch" }, { ...calls[0].inputs, publish: true, autoMerge: true }, later), /lease/);
});

test("the order handoff screen stops on missing proof, stale approval, conflicting scope or unpaid capacity", async (t) => {
  const f = await interruptedOrder(t);
  const { issue, approval, source, jobs, artifacts, calls, items, github, schedule } = f;
  for (const [object, field, value] of [
    [process.env, "FACTORY_ORDER_HANDOFFS", "false"], [issue, "comments", 1], [issue, "updated_at", f.at(2)],
    [approval, "actor", bot], [source, "run_attempt", 2], [source, "conclusion", "cancelled"],
    [source, "triggering_actor", owner], [source, "display_title", `${source.display_title} peer 42`],
    [jobs[0].steps[1], "conclusion", "failure"], [jobs[1].steps[0], "started_at", f.at(35)],
    [jobs[1].steps[4], "conclusion", "success"], [jobs[2], "conclusion", "failure"],
    [jobs[3], "run_id", 666], [jobs[4].steps[0], "conclusion", "skipped"],
    [artifacts[0], "expired", true], [artifacts[1].workflow_run, "head_sha", "f".repeat(40)]
  ]) {
    const original = object[field];
    object[field] = value;
    await schedule();
    assert.equal(calls.length, 0, `unexpected dispatch after changing ${field}`);
    object[field] = original;
  }
  items.push({ number: 300, user: owner, state: "open", pull_request: {}, labels: issue.labels });
  await schedule();
  items.pop();
  github.rest.repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify({ ...snapshot,
    budget: { ...snapshot.budget, complete: false } })).toString("base64") } });
  await schedule();
  assert.equal(calls.length, 0);
});

test("handoffs never turn the staged reporter or a one-attempt trial into a new paid order", async (t) => {
  const reporter = await interruptedOrder(t, "research-reporter");
  await reporter.schedule();
  assert.equal(reporter.calls.length, 0);
  const trial = await interruptedOrder(t, "case-writing\nFactory outcome: Read\nFactory check: writing-journey\nFactory depends: none");
  await requestMissedSlot(trial.github, now, true, true, undefined, true,
    { number: trial.issue.number, select: () => assert.fail("consumed trial selected") });
  assert.equal(trial.calls.length, 0);
});

test("one order clock and first claim survive a handoff, which is not a second delivery", async (t) => {
  const { github, runs, items, approval, source, ticket, at, artifacts } = await interruptedOrder(t);
  github.rest.issues.listEventsForTimeline = () => ({ headers: {}, data: [approval] });
  const portfolio = { policy: { ...snapshot.policy, autoMerge: true }, runs: [{ id: source.id, attempt: 1, status: "completed",
    branch: "main", conclusion: "failure", jobs: [], credits: 892.84, createdAt: source.created_at,
    timing: { admittedAt: at(78), startedAt: at(76), endedAt: at(33) } }] };
  const read = () => portfolioFlow(github, portfolio, items, [], now, null, { budget: snapshot.budget, getNextSlot: () => now });
  const pending = await read();
  assert.equal(pending.tickets[0].stage, "ready");
  assert.equal(pending.controller.cases[0].action, "build");
  assert.deepEqual(pending.controller.cases[0].handoff, { source: source.id });
  assert.equal(pending.controller.cases[0].clock.blocked, 31 * 60);
  assert.equal(pending.controller.cases[0].deadline, at(-800), "evidence expires before the grant");
  for (const artifact of artifacts) artifact.expires_at = at(-7 * 24 * 60);
  assert.equal((await read()).controller.cases[0].deadline, at(89 - 6 * 24 * 60), "the original grant is not extended");
  const id = source.id + 1;
  runs.push({ ...source, id, status: "in_progress", conclusion: null, created_at: at(5), updated_at: at(3),
    display_title: `Portfolio order ${ticket.key} resume ${source.id}` });
  portfolio.runs.unshift({ id, attempt: 1, status: "in_progress", branch: "main", jobs: [], createdAt: at(5),
    timing: { admittedAt: at(4), startedAt: at(3) } });
  const resumed = await read();
  assert.equal(resumed.tickets[0].claimMinutes, 9);
  assert.equal(resumed.controller.cases.length, 1);
  const [row] = resumed.controller.cases;
  assert.deepEqual(row.handoff, { source: source.id, run: id });
  assert.equal(row.admittedAt, at(78));
  assert.equal(row.clock.blocked, 26 * 60);
  assert.equal(row.reason, "running");
  assert.equal(resumed.performance.delivered, 0);
  const resumedRun = runs[1];
  Object.assign(resumedRun, { status: "completed", conclusion: "success", updated_at: at(2) });
  Object.assign(portfolio.runs[0], { status: "completed", conclusion: "success", credits: 150 });
  const pr = { number: 260, user: bot, merged: true, base: { ref: "main" }, merge_commit_sha: "f".repeat(40),
    merged_at: at(1), created_at: at(2), head: { ref: "factory/rooms", sha: "e".repeat(40) },
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: String(id), run_attempt: "1" })} -->` };
  const deploy = { ...resumedRun, id: id + 3, path: ".github/workflows/deploy.yml", head_sha: pr.merge_commit_sha, updated_at: at(0) };
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.issues.get = ({ issue_number }) => ({ data: issue_number === 255 ? items[0] : { pull_request: {} } });
  const list = github.rest.actions.listWorkflowRuns;
  github.rest.actions.listWorkflowRuns = (args) => args.workflow_id === "deploy.yml"
    ? { data: { total_count: 1, workflow_runs: [deploy] } } : list(args);
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: 1, jobs: [{ name: "deploy",
    run_id: deploy.id, run_attempt: 1, status: "completed", head_sha: deploy.head_sha, conclusion: "success",
    completed_at: at(0), steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }] }] } });
  const delivered = await portfolioFlow(github, portfolio, [], [{ number: pr.number, outcome: "merged" }], now);
  assert.equal(delivered.performance.delivered, 1);
  assert.equal(delivered.changes[0].claimMinutes, 9);
  assert.equal(delivered.changes[0].credits, 1042.84);
  assert.equal(delivered.metrics.creditsPerDelivery, 1042.84);

  const repair = { ...resumedRun, id: id + 2, created_at: at(2), updated_at: at(1),
    display_title: `Portfolio repair review-${pr.number}-${id}-${id + 1}-${pr.head.sha}` };
  runs.push(repair);
  portfolio.runs.unshift({ id: repair.id, attempt: 1, status: "completed", branch: "main", jobs: [],
    conclusion: "success", credits: 120, createdAt: at(2) });
  const replacement = { ...pr, number: 261, body: pr.body.replace(String(id), String(repair.id)) };
  github.rest.pulls.get = () => ({ data: replacement });
  const corrected = await portfolioFlow(github, portfolio, [], [{ number: replacement.number, outcome: "merged" }], now);
  assert.equal(corrected.changes[0].ticket, 255);
  assert.equal(corrected.changes[0].claimMinutes, 9);
  assert.equal(corrected.changes[0].deliveryMinutes, 90);
  assert.equal(corrected.changes[0].credits, 1162.84);
  assert.equal(corrected.performance.delivered, 1);
});

test("a missed slot and a native cron both wait for unfinished Portfolio work, even after a failed source", async () => {
  const item = { number: 198, state: "open", title: "[factory] Retry focus", user: bot,
    labels: [{ name: "software-factory" }], body: "" };
  for (const work of [item, { ...item, pull_request: {} }, { ...item, labels: [...item.labels, { name: "bug" }] }]) {
    const { github, calls } = client({ items: [work] });
    assert.match(await requestMissedSlot(github, now, true), /198/);
    assert.deepEqual(calls, []);
    const cron = client({ items: [work], runs: [{ id: 100 }] }).github;
    const result = await admitPortfolio(cron, { runId: 100, actor: owner.login, eventName: "schedule" },
      { mode: "investigate", autoMerge: true }, now);
    assert.equal(result.allow, false);
    assert.deepEqual(result.blockers, [198]);
  }
  const { github, calls } = client({ items: [{ ...item, labels: [...item.labels, { name: "parked" }] }] });
  await requestMissedSlot(github, now, true);
  assert.deepEqual(calls.map((entry) => entry.inputs), [{ mode: "investigate", publish: "true" }]);
  for (const hold of ["hold", "factory-hold"]) {
    const held = client({ items: [{ ...item, labels: [...item.labels, { name: "parked" }, { name: hold }] }] });
    assert.match(await requestMissedSlot(held.github, now, true), /198/, "an owner hold outranks parking");
    assert.deepEqual(held.calls, []);
  }
});

function stalledRoom(items, files = ["src/features/factory/Room.tsx"]) {
  const runs = [];
  const writes = [];
  const events = [];
  const { github, calls } = client({ items });
  const { issues, pulls, actions } = github.rest;
  const drafts = new Set();
  const live = new Map();
  Object.assign(issues, { listEvents() {}, addLabels: ({ issue_number, labels }) => writes.push(["label", issue_number, ...labels]),
    createComment: ({ issue_number }) => writes.push(["comment", issue_number]),
    get: ({ issue_number }) => ({ data: live.get(issue_number) ?? items.find((item) => item.number === issue_number) }) });
  pulls.listFiles = () => {};
  pulls.get = ({ pull_number }) => ({ data: { number: pull_number, draft: drafts.has(pull_number),
    created_at: new Date(now - 48 * 3_600_000).toISOString(), head: { sha: String(pull_number % 10).repeat(40) } } });
  github.paginate = (method) => method === issues.listEvents ? events : method === pulls.listFiles ? files.map((filename) => ({ filename })) : items;
  actions.listWorkflowRuns = ({ workflow_id, created, head_sha }) => {
    const rows = runs.filter((run) => run.path.endsWith(workflow_id) && (!created || Date.parse(run.created_at) >= Date.parse(created.slice(2))) &&
      (!head_sha || run.head_sha === head_sha));
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  actions.getWorkflowRun = ({ run_id }) => {
    const data = runs.find((run) => run.id === run_id);
    if (!data) throw Object.assign(new Error("Not Found"), { status: 404 });
    return { data };
  };
  const tick = (exempt) => requestMissedSlot(github, now, true, false, undefined, false, undefined, exempt);
  return { github, calls, runs, writes, events, drafts, live, tick };
}

test("stalled Portfolio work is parked after a quiet grace period, never live work, owner holds or a busy room", async () => {
  const hour = 3_600_000;
  const at = (hours) => new Date(now - hours * hour).toISOString();
  const work = { state: "open", user: bot, labels: [{ name: "software-factory" }], body: "", updated_at: at(13) };
  const pr = { ...work, number: 198, title: "[factory] Retry focus", pull_request: {} };
  const finding = { ...work, number: 199, title: "[factory] Contrast finding" };
  const held = { ...work, number: 200, title: "Wait for me", user: owner, author_association: "OWNER",
    labels: [...work.labels, { name: "factory-hold" }] };
  const { calls, runs, writes, drafts, live, tick } = stalledRoom([pr, finding, held]);
  const repo = { full_name: repository };
  const check = { id: 70, run_attempt: 1, event: "workflow_dispatch", actor: bot, head_branch: "main", head_sha: "a".repeat(40),
    path: ".github/workflows/test-portfolio.yml", repository: repo, head_repository: repo, status: "completed", created_at: at(2) };
  const dispatch = { ...check, id: 71, path: ".github/workflows/portfolio-factory.lock.yml", conclusion: "success",
    display_title: "Portfolio reassess 198-1" };
  for (const busy of [check, dispatch, { ...dispatch, event: "schedule", status: "in_progress", conclusion: null }]) {
    runs.splice(0, runs.length, busy);
    assert.match(await tick(), /Discovery paused/);
  }
  runs.splice(0, runs.length, { ...dispatch, event: "schedule", display_title: "Portfolio software factory" });
  assert.match(await tick([198]), /Parked stalled Portfolio work #199;/);
  assert.deepEqual(writes, [["label", 199, "parked"]], "a finding gets no comment, an exempt PR is left alone");
  writes.length = 0;
  pr.updated_at = finding.updated_at = at(11);
  assert.match(await tick(), /Discovery paused/);
  pr.updated_at = at(13);
  const native = { ...check, id: 73, event: "pull_request", head_branch: "factory/retry-focus", head_sha: "8".repeat(40),
    status: "in_progress", conclusion: null, created_at: at(20) };
  runs.push(native);
  assert.match(await tick(), /Discovery paused/, "a running (or re-run) PR check is progress, whatever its creation time");
  assert.deepEqual(writes, []);
  Object.assign(native, { status: "completed", conclusion: "failure" });
  const queued = { ...check, id: 74, display_title: `Validate factory draft 198 at ${"8".repeat(40)}`, status: "queued",
    created_at: at(20) };
  runs.push(queued);
  assert.match(await tick(), /Discovery paused/, "a trusted draft check queued before the grace period is progress too");
  assert.deepEqual(writes, []);
  Object.assign(queued, { status: "completed", conclusion: "failure" });
  for (const current of [{ ...pr, labels: [...pr.labels, { name: "hold" }] }, { ...pr, updated_at: at(1) }, { ...pr, state: "closed" }]) {
    live.set(198, current);
    assert.match(await tick(), /Discovery paused/, "a hold, new activity or closure since the queue snapshot wins");
    assert.deepEqual(writes, []);
  }
  live.clear();
  assert.match(await tick(), /Parked stalled Portfolio work #198;/);
  assert.deepEqual(writes, [["label", 198, "parked"], ["comment", 198]]);
  writes.length = 0;
  drafts.add(198);
  assert.match(await tick(), /Parked stalled Portfolio work #198;/);
  assert.deepEqual(writes, [["label", 198, "parked"]], "a draft is parked silently, so it stays eligible for reassessment");
  assert.deepEqual(calls, [], "parking never starts paid work in the same tick");
});

test("an order or finding an open Factory pull request still needs is not parked until that pull request is", async () => {
  const hour = 3_600_000;
  const at = (hours) => new Date(now - hours * hour).toISOString();
  const marker = (id) => `<!-- gh-aw-execution: ${JSON.stringify({
    repository, aw_workflow_id: "portfolio-factory", run_attempt: "1", run_id: String(id) })} -->`;
  const work = { state: "open", user: bot, labels: [{ name: "software-factory" }], updated_at: at(13) };
  const finding = { ...work, number: 199, title: "[factory] Contrast finding", body: marker(37) };
  const older = { ...work, number: 198, title: "[factory] Contrast", pull_request: {}, body: marker(38) };
  const repair = { ...work, number: 201, title: "[factory] Contrast again", pull_request: {}, body: marker(80), updated_at: at(2) };
  const { runs, writes, tick } = stalledRoom([finding, older, repair]);
  const repo = { full_name: repository };
  runs.push({ id: 80, display_title: `Portfolio repair revise-199-38-38-${"c".repeat(64)}`, path: ".github/workflows/portfolio-factory.lock.yml",
    event: "workflow_dispatch", actor: bot, head_branch: "main", head_sha: "a".repeat(40), repository: repo, head_repository: repo,
    run_attempt: 1, status: "completed", conclusion: "success", created_at: at(30), updated_at: at(29) });
  assert.match(await tick(), /Discovery paused/);
  assert.deepEqual(writes, [], "the open repair still needs its finding and the pull request it replaces");
  repair.labels = [...repair.labels, { name: "parked" }];
  assert.match(await tick(), /Parked stalled Portfolio work #199, #198;/);
});

test("an owner order is parked only after its approval expired or was spent, never while a conflict delays it", async () => {
  const hour = 3_600_000;
  const at = (hours) => new Date(now - hours * hour).toISOString();
  const order = { number: 210, state: "open", title: "Archive filters", user: owner, author_association: "OWNER", locked: false,
    assignees: [], comments: 0, body: "Factory scope: writing", updated_at: at(13),
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const pr = { number: 211, state: "open", title: "[factory] Archive", user: bot, pull_request: {}, body: "", updated_at: at(2),
    labels: [{ name: "software-factory" }] };
  const { runs, writes, events, tick, github } = stalledRoom([order, pr], ["src/features/writing/Archive.tsx"]);
  events.push({ id: 9, event: "labeled", label: { name: "factory-ready" }, actor: { ...owner, type: "User" }, created_at: order.updated_at });
  assert.match(await tick(), /Discovery paused: .*210, 211/);
  assert.deepEqual(writes, []);
  const { key } = await approvedTicket(github, order, now, { claiming: true });
  const repo = { full_name: repository };
  const claim = { id: 72, display_title: `Portfolio order ${key}`, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
    actor: bot, head_branch: "main", head_sha: "a".repeat(40), repository: repo, head_repository: repo, run_attempt: 1,
    status: "completed", conclusion: "failure", created_at: at(30), updated_at: at(29) };
  runs.push(claim);
  const job = (name, conclusion, steps = []) => ({ name, conclusion, steps, head_sha: claim.head_sha, run_attempt: 1, status: "completed" });
  github.rest.actions.listJobsForWorkflowRun = () => {
    const jobs = [job("queue", "success"), job("agent", "failure", [{ name: "Execute GitHub Copilot CLI", conclusion: "skipped" },
      { name: "Install locked dependencies", conclusion: "failure" }]),
      job("detection", "skipped")];
    return { data: { total_count: jobs.length, jobs } };
  };
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 0, artifacts: [] } });
  assert.match(await tick(), /Discovery paused/, "a verified empty claim keeps its same-key retry while the conflict delays it");
  assert.deepEqual(writes, []);
  claim.conclusion = "success";
  assert.match(await tick(), /Parked stalled Portfolio work #210;/);
  assert.deepEqual(writes, [["label", 210, "parked"]]);
  runs.length = writes.length = 0;
  order.updated_at = events[0].created_at = at(7 * 24);
  assert.match(await tick(), /Parked stalled Portfolio work #210;/);
});

test("a single team needs its whole reservation, not just a below-limit snapshot", async () => {
  const ledger = structuredClone(snapshot);
  const { github, calls } = client({ status: ledger });
  ledger.budget.knownCredits = 9284.39829;
  await requestMissedSlot(github, now, true);
  ledger.budget.knownCredits = 8900.01;
  await requestMissedSlot(github, now, true);
  assert.equal(calls.length, 0);
  ledger.budget.knownCredits = 8900;
  await requestMissedSlot(github, now, true);
  assert.equal(calls.length, 1);
});

test("a refused reservation does not spend a return; a new rejected revision gets its own key, never a replay", async () => {
  const base = "b".repeat(40);
  const before = "a".repeat(40);
  const digest = "c".repeat(64);
  const next = "d".repeat(64);
  const run = {
    id: 37, head_branch: "main", head_sha: before, run_attempt: 1, repository: { full_name: repository },
    head_repository: { full_name: repository }, event: "workflow_dispatch", actor: bot, status: "completed",
    path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio software factory", conclusion: "success",
    created_at: "2026-12-14T09:00:00Z", updated_at: "2026-12-14T09:40:00Z"
  };
  const issue = { number: 208, state: "open", title: "[factory] Phone Back", user: bot, labels: [{ name: "software-factory" }],
    created_at: "2026-12-14T09:39:00Z", comments: 0, locked: false,
    body: `Factory return: revise ${digest}\n<!-- gh-aw-execution: ${JSON.stringify({
      repository, aw_workflow_id: "portfolio-factory", run_attempt: "1", run_id: "37"
    })} -->` };
  const key = `revise-208-37-37-${digest}`;
  const wait = { ...run, id: 38, display_title: `Portfolio repair ${key}`, conclusion: "failure" };
  const runs = [run, wait];
  const { github, calls } = client();
  const { actions, issues, repos } = github.rest;
  repos.getBranch = () => ({ data: { commit: { sha: base } } });
  repos.compareCommits = () => ({ data: { status: "ahead", merge_base_commit: { sha: before } } });
  issues.listComments = () => {};
  const items = [issue];
  github.paginate = (method) => method === issues.listComments ? [] : items;
  actions.listWorkflowRuns = ({ created }) => {
    const found = Date.parse(created.slice(2)) === slotStart(now) ? [] : runs;
    return { data: { total_count: found.length, workflow_runs: found } };
  };
  const jobs = (sha) => ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, head_sha: sha, run_attempt: 1, status: "completed", conclusion: "success", steps: []
  }));
  const original = jobs(before);
  original[1].steps.push({ name: "Preserve rejected candidate", conclusion: "success" });
  const skipped = jobs(before);
  skipped[0].conclusion = "failure";
  skipped[0].steps.push({ name: "Check the factory backlog", conclusion: "success" },
    { name: "Enforce shared paid admission", conclusion: "failure" });
  for (const job of skipped.slice(1)) job.conclusion = "skipped";
  const revised = jobs(base);
  revised[1].steps.push({ name: "Preserve rejected candidate", conclusion: "success" });
  revised.at(-1).conclusion = "failure";
  actions.listJobsForWorkflowRun = ({ run_id }) => {
    const result = run_id === 37 ? original : run_id === 38 ? skipped : revised;
    return { data: { total_count: result.length, jobs: result } };
  };
  const retained = { name: `factory-return-revise-${next}`, expired: false };
  actions.listWorkflowRunArtifacts = ({ run_id }) => ({ data: { total_count: 1, artifacts: [
    run_id === 37 ? { name: `factory-return-revise-${digest}`, expired: false } : retained
  ] } });
  const select = () => findRepair(github, items, { base, now });
  await requestMissedSlot(github, now, true);
  assert.equal(calls[0]?.inputs.repair, key, "a pre-inference budget wait must not strand the original return");
  skipped[1].conclusion = "failure";
  assert.equal((await select()).attempt, 38, "ambiguous execution cannot buy an unchanged retry");
  skipped[1].conclusion = "skipped";
  const retry = { ...wait, id: 39, head_sha: base, status: "in_progress", conclusion: null };
  runs.push(retry);
  assert.equal((await select()).attempt, 39);
  Object.assign(retry, { status: "completed", conclusion: "failure" });
  const correction = await select();
  assert.equal(correction.key, `revise-208-39-39-${next}`);
  assert.equal(correction.priorRevision, digest);
  assert.equal(correction.attempt, undefined);
  assert.equal(correction.round, 2);
  retained.name = `factory-return-revise-${digest}`;
  assert.equal((await select()).attempt, 39, "identical evidence stops the loop");
  retained.name = `factory-return-revise-${next}`;
  revised[1].steps[0].conclusion = "skipped";
  assert.equal((await select()).attempt, 39, "an unverified artifact cannot fund work");
  issue.labels.push({ name: "hold" });
  assert.equal(await select(), null);
});

test("a staged research order can share the reserved lane of a disjoint, authenticated repair only", async (t) => {
  t.mock.method(Date, "now", () => now);
  const { github, calls } = client();
  const { repos, actions, issues } = github.rest;
  const base = "a".repeat(40);
  const digest = "c".repeat(64);
  const created = new Date(now - 60000).toISOString();
  const item = { number: 209, user: owner, state: "open", author_association: "OWNER", comments: 0, assignees: [],
    locked: false, title: "Report waiting", body: "Factory scope: research-reporter", updated_at: created,
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const event = { event: "labeled", label: { name: "factory-ready" }, actor: { ...owner, type: "User" }, id: 77, created_at: created };
  const items = [item];
  issues.listEvents = () => {};
  github.paginate = (method) => method === issues.listEvents ? [event] : items;
  const ticket = await approvedTicket(github, item, now);
  const initial = {
    id: 51, path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio software factory",
    created_at: created, updated_at: created, repository: { full_name: repository }, head_repository: { full_name: repository },
    run_attempt: 1, status: "completed", conclusion: "failure", head_sha: base, head_branch: "main", event: "workflow_dispatch", actor: bot
  };
  const repair = `revise-0-51-51-${digest}`;
  const primary = { ...initial, id: 52, display_title: `Portfolio repair ${repair}`, status: "in_progress", conclusion: null };
  repos.getBranch = () => ({ data: { commit: { sha: base } } });
  const runs = [initial];
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, head_sha: base, run_attempt: 1, status: "completed", conclusion: name === "conclusion" ? "failure" : "success", steps: []
  }));
  jobs[1].steps.push({ name: "Preserve rejected candidate", conclusion: "success" });
  const active = [{ ...jobs[0], steps: [{ name: "Confirm paired reservation", conclusion: "success" },
    { name: `Pair with ${ticket.key}`, conclusion: "success" }] }, { ...jobs[1], status: "in_progress", conclusion: null }];
  actions.listJobsForWorkflowRun = ({ run_id }) => {
    const selected = run_id === 51 ? jobs : active;
    return { data: { jobs: selected, total_count: selected.length } };
  };
  actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 1, artifacts: [{ name: `factory-return-revise-${digest}`, expired: false }] } });
  actions.listWorkflowRuns = ({ created }) => {
    const result = Date.parse(created.slice(2)) === slotStart(now) ? runs.slice(1) : runs;
    return { data: { total_count: result.length, workflow_runs: result } };
  };
  const ctx = { sha: base, ref: "refs/heads/main", runId: 52, eventName: "workflow_dispatch", actor: bot.login };
  const opts = { mode: "investigate", publish: true, autoMerge: true, parallel: true };
  const ledger = structuredClone(snapshot);
  repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify(ledger)).toString("base64") } });
  const start = async () => {
    assert.equal(calls.length, 1);
    assert.equal(calls[0].inputs.repair, repair);
    runs.push(primary);
    const first = await admitPortfolio(github, ctx, { ...opts, repair }, now);
    assert.equal(first.companion, ticket.key);
    assert.deepEqual(first.bounds.exclude, ["factory"]);
    ledger.budget = { state: "unknown", knownCredits: 7000, complete: false, reservedRun: 52 };
    ledger.projects[0].runs.push({ id: 52, status: "in_progress", attempt: 1 });
  };
  await requestMissedSlot(github, now, true, true, start);
  const expected = { mode: "reporter", publish: "false", order: ticket.key, issue: "209", peer: "52" };
  assert.deepEqual(calls.slice(1).map((entry) => entry.inputs), [expected]);
  const peer = { ...primary, id: 53, display_title: `Portfolio order ${ticket.key} peer 52` };
  runs.push(peer);
  const join = (change) => admitPortfolio(github, { ...ctx, runId: 53 }, { ...opts, ...expected, publish: false, ...change }, now);
  assert.equal((await join()).partner.runId, 52);
  await assert.rejects(join({ publish: true }), /controller/);
  await assert.rejects(join({ mode: "investigate", publish: true }), /reporter/);
  active[0].steps.pop();
  await assert.rejects(join(), /partner/);
  const overlapping = { ...primary, id: 54, display_title: `Portfolio order 210-factory-${"e".repeat(64)}` };
  assert.deepEqual(await availableTickets(github, items, [overlapping], now), [], "the room and reporter cannot write concurrently");
  overlapping.status = "completed";
  assert.deepEqual(await availableTickets(github, items, [overlapping], now), [ticket], "a finished, closed order releases its files");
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
  issues.listEventsForTimeline = () => {};
  const record = { lastEditedAt: null };
  const timeline = [];
  github.graphql = () => ({ repository: { issue: record } });
  github.paginate = (method) => method === issues.listComments ? [] : method === issues.listEventsForTimeline ? timeline : [item];
  const attempts = [];
  actions.listWorkflowRuns = ({ created }) => {
    const found = Date.parse(created.slice(2)) === slotStart(now) ? attempts : [run, ...attempts];
    return { data: { total_count: found.length, workflow_runs: found } };
  };
  actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 0, artifacts: [] } });
  actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  const find = (change) => findRepair(github, [{ ...item, ...change }], { now });
  for (const change of [{ locked: true }, { comments: 1 },
    { body: item.body.replace("88", "89") }, { body: `Factory return: tests ${"c".repeat(64)}\n${item.body}` }]) {
    assert.equal(await find(change), null);
  }
  // Parking and unparking move updated_at without touching the finding; anything else needs supervision.
  const touched = { updated_at: run.updated_at };
  timeline.push({ event: "labeled", label: { name: "parked" } }, { event: "unlabeled", label: { name: "parked" } });
  assert.equal((await find(touched))?.reason, "finding");
  for (const [entry, edited] of [[{ event: "renamed" }, null], [{ event: "labeled", label: { name: "hold" } }, null],
    [{ event: "assigned" }, null], [null, "2026-12-14T12:00:00Z"]]) {
    if (entry) timeline.push(entry);
    record.lastEditedAt = edited;
    assert.equal(await find(touched), null, JSON.stringify(entry ?? edited));
    if (entry) timeline.pop();
    record.lastEditedAt = null;
  }
  timeline.length = 0;
  const freshSlot = slotStart(now) + 5 * 60_000;
  repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify({ ...snapshot, generatedAt: new Date(freshSlot).toISOString() })).toString("base64") } });
  await requestMissedSlot(github, freshSlot, true);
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

test("one same-base deliberate checkpoint can continue; expired, crashed and already spent attempts stay held", async (t) => {
  const old = process.env.FACTORY_CONTINUATIONS;
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_CONTINUATIONS;
    else process.env.FACTORY_CONTINUATIONS = old;
  });
  const base = "a".repeat(40), digest = "e".repeat(64);
  const run = { id: 37, head_branch: "main", head_sha: base, run_attempt: 1, repository: { full_name: repository },
    head_repository: { full_name: repository }, event: "workflow_dispatch", actor: bot, status: "completed",
    path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio software factory", conclusion: "failure" };
  const { github } = client();
  const rows = [run];
  const offer = { name: `factory-continuation-${digest}`, expired: false };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, head_sha: base, run_attempt: 1, status: "completed", conclusion: name === "conclusion" ? "failure" : "success",
    steps: (name === "agent" ? ["Confirm deliberate continuation", "Preserve unreviewed candidate", "Execute GitHub Copilot CLI"] :
      name === "conclusion" ? ["Record incomplete"] : []).map((name) => ({ name, conclusion: "success" }))
  }));
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: rows.length, workflow_runs: rows } });
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  const newer = { ...run, id: 38 };
  const other = { name: `factory-return-revise-${"c".repeat(64)}`, expired: false };
  github.rest.actions.listWorkflowRunArtifacts = ({ run_id }) => run_id === newer.id
    ? { data: { total_count: 0, artifacts: [] } }
    : { data: { total_count: 2, artifacts: [offer, { name: "agent", expired: false }] } };
  const read = () => findRepair(github, [], { base, now });
  delete process.env.FACTORY_CONTINUATIONS;
  assert.equal(await read(), null);
  process.env.FACTORY_CONTINUATIONS = "true";
  const key = `continue-0-37-37-${digest}`;
  assert.equal((await read()).key, key);
  assert.equal(await findRepair(github, [], { base: "b".repeat(40), now }), null);
  offer.expired = true;
  assert.equal(await read(), null);
  offer.expired = false;
  jobs[1].steps[0].conclusion = "skipped";
  assert.equal(await read(), null);
  jobs[1].steps[0].conclusion = "success";
  for (const [index, change] of [[1, { conclusion: "failure" }], [4, { conclusion: "skipped" }],
    [1, { steps: undefined }], [4, { steps: undefined }]]) {
    const original = jobs[index];
    jobs[index] = { ...original, ...change };
    assert.equal(await read(), null, `an uploaded offer without verified ${original.name} evidence stays held`);
    jobs[index] = original;
  }
  rows.push(newer);
  assert.equal((await read())?.key, key, "a more recent failed investigation cannot hide a deliberate handoff");
  const original = offer.name;
  offer.name = other.name;
  jobs[1].steps.push({ name: "Preserve rejected candidate", conclusion: "success" });
  assert.equal(await read(), null, "this lookup cannot revive old reviewer returns");
  offer.name = original;
  rows.push({ ...run, id: 39, status: "in_progress", conclusion: null, display_title: `Portfolio repair ${key}` });
  assert.equal((await read()).attempt, 39);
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

test("supersession requires authoritative linkage and an actual matching merged change", async () => {
  const { github } = client({ items: [{ number: 179, user: bot, pull_request: { merged_at: null }, state: "closed", labels: [],
    title: "Keyboard", created_at: "2026-12-11T12:00:00Z", comments: 1 }] });
  const files = [{ filename: "src/a.ts", status: "modified", sha: "a".repeat(40) }];
  const comments = [{ user: owner, author_association: "OWNER", body: "Superseded by #182, now deployed.",
    created_at: "2026-12-12T12:02:00Z", updated_at: "2026-12-12T12:02:00Z" }];
  const next = { number: 182, merged: true, merged_at: "2026-12-12T12:00:00Z", user: owner, base: { ref: "main", repo: { full_name: repository } } };
  github.rest.pulls.get = () => ({ data: next });
  github.rest.pulls.listFiles = () => {};
  github.rest.issues.listComments = () => {};
  const replacement = structuredClone(files);
  github.paginate = (method, args) => method === github.rest.issues.listComments ? comments : args.pull_number === 179 ? files : replacement;
  const result = async () => (await readLearningBrief(github, now)).outcomes[0];
  assert.equal((await result()).replacement, 182);
  next.merged = false;
  assert.equal((await result()).outcome, "declined");
  next.merged = true;
  replacement[0].sha = "b".repeat(40);
  assert.equal((await result()).outcome, "declined");
  replacement[0].sha = files[0].sha;
  comments[0].user = { login: "outside" };
  assert.equal((await result()).outcome, "declined");
});

test("a corrected owner replacement needs the merge-pinned link and every frozen regression", async () => {
  const previous = { number: 230, state: "closed", user: bot, labels: [], title: "Desktop", pull_request: { merged_at: null },
    created_at: "2026-12-19T12:00:00Z", comments: 1 };
  const { github } = client({ items: [previous] });
  const sha = "b".repeat(40);
  const next = { number: 237, body: "Supersedes #230\r\n", merged: true, merge_commit_sha: sha, merged_at: "2026-12-19T16:00:00Z",
    user: owner, author_association: "OWNER", head: { repo: { full_name: repository } }, base: { ref: "main", repo: { full_name: repository } } };
  const comment = { user: owner, author_association: "OWNER", body: `Superseded by #237, merged as ${sha}.`,
    created_at: "2026-12-19T16:05:00Z", updated_at: "2026-12-19T16:05:00Z" };
  const source = { filename: "src/app.tsx", status: "modified", sha: "e".repeat(40) };
  const spec = { filename: "tests/e2e/first.spec.ts", status: "added", sha: "a".repeat(40) };
  const replacement = [{ ...source, sha }, { ...spec }, { ...spec, filename: "tests/e2e/extra.spec.ts" }];
  github.rest.pulls.get = () => ({ data: next });
  github.rest.issues.listComments = () => {};
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method, args) => method === github.rest.issues.listComments ? [comment]
    : args.pull_number === 230 ? [source, spec] : replacement;
  const read = async () => (await readLearningBrief(github, now)).outcomes[0];
  assert.equal((await read()).replacement, 237);
  next.body = "";
  assert.equal((await read()).outcome, "declined");
  next.body = "Supersedes #230";
  replacement[1].sha = sha;
  assert.equal((await read()).outcome, "declined");
});

test("interrupted approvals request one read-only CI run; no-op and infrastructure holds remain distinct", async () => {
  const { github, calls } = client();
  const digest = "a".repeat(64);
  const source = {
    id: 51, path: ".github/workflows/portfolio-factory.lock.yml", repository: { full_name: repository }, head_repository: { full_name: repository },
    run_attempt: 1, head_branch: "main", head_sha: "c".repeat(40), actor: bot, event: "workflow_dispatch", status: "completed",
    conclusion: "failure", created_at: "2026-12-13T00:00:00Z"
  };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, status: "completed", conclusion: name === "conclusion" ? "failure" : "success", run_attempt: 1, head_sha: source.head_sha,
    steps: [{ name: "Preserve approved candidate", conclusion: "success" }]
  }));
  const checks = [];
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { jobs, total_count: jobs.length } });
  const artifact = { name: `factory-pending-${digest}`, expired: false };
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { artifacts: [artifact], total_count: 1 } });
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: checks.length, workflow_runs: checks } });
  const validation = { ...source, id: 61, path: ".github/workflows/test-portfolio.yml",
    display_title: `Validate checkpoint 51 at ${digest}`, status: "completed", conclusion: "success" };
  checks.push({ ...validation, id: 60, actor: owner });
  await reconcileSource(github, { ...source, conclusion: "success" }, true, []);
  assert.deepEqual(calls[0].inputs, { factory_candidate: "51", factory_digest: digest });
  checks.length = 0;
  checks.push({ ...validation, status: "in_progress", conclusion: null });
  await dispatchCheckpoint(github, source);
  assert.equal(calls.length, 1);
  checks[0] = validation;
  await reconcileSource(github, { ...source, conclusion: "success" }, true, []);
  assert.equal(calls.length, 1);
  const success = { ...source, conclusion: "success", display_title: "Portfolio software factory" };
  const evaluation = { ...validation, conclusion: "failure" };
  const evidence = [
    { ...jobs[0], name: "test", conclusion: "failure", steps: [
      { name: "Independently reproduce new factory regressions on unfixed source", conclusion: "success" },
      { name: "Build and test portfolio", conclusion: "failure" }
    ] },
    { ...jobs[0], name: "attest", steps: [{ name: "Verify candidate assertion failures", conclusion: "success" }] }
  ];
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => ({ data: { total_count: 1,
    workflow_runs: [workflow_id === "test-portfolio.yml" ? evaluation : success] } });
  github.rest.actions.listJobsForWorkflowRun = ({ run_id }) => {
    const result = run_id === evaluation.id ? evidence : jobs;
    return { data: { total_count: result.length, jobs: result } };
  };
  const repair = () => findRepair(github, [], { now, base: source.head_sha });
  assert.equal((await repair()).key, `checkpoint-0-51-61-${digest}`);
  artifact.name = `factory-unreviewed-${digest}`;
  await dispatchCheckpoint(github, source);
  assert.equal(calls.length, 1, "unreviewed work cannot start validation");
  assert.equal(await repair(), null, "unreviewed work cannot grant another builder attempt");
  artifact.name = `factory-pending-${digest}`;
  evidence[1].steps[0].conclusion = "failure";
  assert.equal(await repair(), null, "an infrastructure failure cannot buy a repeat builder");
  jobs[2].conclusion = "failure";
  await assert.rejects(dispatchCheckpoint(github, source), /detection/);
  assert.match(await reconcileSource(github, source, true, []), /held.*detection/i);
  assert.equal(classifyResult({ ...source, jobs, saved: true }, checks), "sign-off");
  assert.equal(classifyResult({ ...source, jobs, saved: true }, []), "stranded");
  assert.equal(classifyResult({ ...source, jobs, conclusion: "success", noChange: true }, []), "no-op");
  const native = { ...source, event: "pull_request", head_branch: "factory/phone" };
  assert.equal(duplicateCI([native, { ...native, id: 52, conclusion: "success" }, source, { ...native, head_sha: "d".repeat(40) }]), 1);
});

test("supervised proposals distinguish current native CI from sign-off, failures and intentional holds", async () => {
  const { github } = client();
  const repo = { full_name: repository };
  const pr = { number: 189, state: "open", user: owner, pull_request: {}, labels: [{ name: "software-factory" }],
    base: { ref: "main", repo }, head: { ref: "supervised", repo, sha: "a".repeat(40) } };
  const current = { id: 61, path: ".github/workflows/test-portfolio.yml", head_repository: repo, repository: repo,
    head_sha: pr.head.sha, head_branch: pr.head.ref, event: "pull_request", pull_requests: [{ number: pr.number }],
    status: "in_progress", conclusion: null };
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method) => method === github.rest.pulls.listFiles ? [{ filename: "src/features/views/os/AppBody.tsx" }]
    : [{ ...current, id: 60, conclusion: "failure", status: "completed" }, current,
        { ...current, id: 62, head_sha: "b".repeat(40), conclusion: "failure", status: "completed" }];
  const ticket = async () => (await portfolioFlow(github, { runs: [] }, [pr], [], now)).tickets[0];
  assert.deepEqual(await ticket(), { number: 189, stage: "awaiting-ci", runId: 61 });
  current.status = "completed";
  current.conclusion = "failure";
  assert.equal((await ticket()).stage, "investigate");
  current.conclusion = "success";
  assert.equal((await ticket()).stage, "sign-off");
  pr.labels.push({ name: "factory-hold" });
  assert.equal((await ticket()).stage, "held");
});

test("one verified unpaid repair preparation failure can defer, but another attempt or ambiguous execution cannot", async () => {
  const base = "a".repeat(40);
  const run = { id: 38, actor: bot, event: "workflow_dispatch", run_attempt: 1, head_branch: "main", head_sha: base,
    path: ".github/workflows/portfolio-factory.lock.yml", repository: { full_name: repository },
    head_repository: { full_name: repository }, status: "completed", conclusion: "failure",
    display_title: `Portfolio repair review-248-37-36-${"b".repeat(40)}` };
  const runs = [run];
  const { github } = client({ runs });
  const jobs = ["queue", "agent", "detection"].map((name) => ({
    name, head_sha: base, run_attempt: 1, status: "completed", conclusion: name === "queue" ? "failure" : "skipped",
    steps: name === "queue" ? [
      { name: "Check the factory backlog", conclusion: "failure" },
      { name: "Enforce shared paid admission", conclusion: "skipped" }
    ] : []
  }));
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: jobs.length, jobs } });
  const report = () => history(github, "portfolio-factory.lock.yml", new Date(now - 86400000).toISOString());
  assert.deepEqual(await report(), []);
  runs.unshift({ ...run, id: 39 });
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: runs.length, workflow_runs: runs } });
  assert.deepEqual((await report()).map((entry) => entry.id), [39]);
  runs.shift();
  jobs[1].conclusion = "failure";
  assert.deepEqual((await report()).map((entry) => entry.id), [38]);
  jobs[1].conclusion = "skipped";
  jobs[0].steps.push({ name: "Other failure", conclusion: "failure" });
  assert.deepEqual((await report()).map((entry) => entry.id), [38]);
  jobs[0].steps.pop();
  run.display_title = "Portfolio software factory";
  assert.deepEqual((await report()).map((entry) => entry.id), [38]);
});

test("failed discovery evidence is not displayed as awaiting a test run that cannot start", async () => {
  const { github } = client();
  const run = { id: 99, head_sha: "d".repeat(40), path: ".github/workflows/portfolio-factory.lock.yml",
    event: "schedule", head_branch: "main", repository: { full_name: repository }, head_repository: { full_name: repository },
    status: "completed", run_attempt: 1, conclusion: "failure" };
  const issue = { number: 199, state: "open", user: bot, labels: [{ name: "software-factory" }],
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: "99", run_attempt: "1" })} -->` };
  const pr = { ...issue, number: 200, pull_request: {}, draft: true, head: { sha: "b".repeat(40) } };
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method) => method === github.rest.pulls.listFiles ? [{ filename: "src/features/views/search/SearchPage.tsx" }] : [];
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => workflow_id === "portfolio-factory.lock.yml"
    ? { data: { total_count: 1, workflow_runs: [run] } } : { data: { total_count: 0, workflow_runs: [] } };
  const flow = await portfolioFlow(github, { runs: [] }, [pr, issue], [], now);
  assert.deepEqual(flow.tickets, [200, 199].map((number) => ({ number, stage: "investigate", runId: 99 })));
});

test("delivery yield counts unsuccessful work, first validations and only the interval after both matching checks", async () => {
  const { github } = client();
  const repo = { full_name: repository };
  const at = (minutes) => new Date(now + minutes * 60000).toISOString();
  const source = { id: 70, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
    run_attempt: 1, head_sha: "b".repeat(40), head_branch: "main", head_repository: repo, repository: repo,
    display_title: "Portfolio software factory", created_at: at(-370), updated_at: at(-348), status: "completed", conclusion: "success" };
  const pr = { number: 238, user: bot, merged: true, head: { ref: "factory/photo", sha: "c".repeat(40) },
    base: { ref: "main" }, created_at: at(-350), merged_at: at(-1), merge_commit_sha: "d".repeat(40),
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: "70", run_attempt: "1" })} -->` };
  const check = { ...source, id: 72, path: ".github/workflows/test-portfolio.yml", updated_at: at(-327),
    display_title: `Validate factory draft 238 at ${pr.head.sha}` };
  const native = { ...check, id: 73, head_sha: pr.head.sha, head_branch: pr.head.ref, event: "pull_request",
    pull_requests: [], updated_at: at(-313) };
  const deployment = { ...source, id: 74, path: ".github/workflows/deploy.yml", head_sha: pr.merge_commit_sha, updated_at: at(0) };
  const tests = [check];
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const rows = workflow_id === "deploy.yml" ? [deployment] : workflow_id === "test-portfolio.yml" ? tests :
      [source, { ...source, id: 71, conclusion: "failure" }, { ...source, id: 75, display_title: "Portfolio maintenance slow-71" }];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: 1, jobs: [{ name: "deploy",
    run_id: deployment.id, run_attempt: 1, status: "completed",
    head_sha: deployment.head_sha, conclusion: "success", completed_at: at(0), steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }] }] } });
  github.paginate = () => [native, { ...native, id: 76, head_sha: "e".repeat(40), updated_at: at(-1) }];
  const runs = [70, 71, 75].map((id) => ({ id, attempt: 1, status: "completed", branch: "main",
    jobs: [], createdAt: source.created_at, credits: id === 70 ? 438.30 : 100 }));
  const report = () => portfolioFlow(github, { runs }, [], [], now);
  const flow = await report();
  assert.deepEqual(flow.performance, { delivered: 1, credits: 538.30, recovered: 0, validations: 1, passed: 1 });
  assert.equal(flow.metrics.creditsPerDelivery, 538.30);
  assert.equal(flow.metrics.medianDeliveryMinutes, 370);
  assert.equal(flow.changes[0].postCiMinutes, 313);
  const observed = await portfolioFlow(github, { runs }, [], [], now + 60_000, flow.progress);
  assert.deepEqual(observed.progress.deliveries, [{ number: 238, deployment: 74, deployedAt: at(0), recovered: false }]);
  github.rest.issues.listForRepo = () => { throw Object.assign(new Error("Incident history unavailable"), { status: 503 }); };
  const unavailable = await portfolioFlow(github, { runs }, [], [], now, flow.progress, {
    budget: snapshot.budget, getNextSlot: () => now, previous: null, unavailableSince: at(-30)
  });
  assert.equal(unavailable.controller, undefined, "missing case APIs cannot create a healthy comparison");
  assert.equal(unavailable.observationUnavailableSince, at(-30));
  assert.deepEqual(unavailable.performance, flow.performance);
  native.conclusion = "failure";
  runs[1].credits = null;
  const missing = await report();
  assert.equal(missing.changes[0].postCiMinutes, undefined);
  assert.equal(missing.performance.credits, null);
  tests.push({ ...check, id: 65, conclusion: "failure" });
  assert.equal((await report()).performance.passed, 0, "a later green does not turn an earlier failure into a first pass");
});

test("unavailable slot evidence withdraws comparisons but preserves the scorecard and does not restart the outage", async () => {
  const { github } = client();
  const portfolio = { runs: [] };
  const list = github.rest.actions.listWorkflowRuns;
  github.rest.actions.listWorkflowRuns = (args) => Date.parse(args.created.slice(2)) === slotStart(now)
    ? { data: { total_count: 1, workflow_runs: [] } } : list(args);
  const observe = (at, unavailableSince) => portfolioFlow(github, portfolio, [], [], at, null,
    { budget: snapshot.budget, getNextSlot: async () => await automaticSlot(github, null, at, true) ? at : slotStart(at) + 3600000,
      unavailableSince });
  const outage = await observe(now);
  assert.equal(outage.controller, undefined);
  assert.equal(outage.observationUnavailableSince, new Date(now).toISOString());
  assert.equal(outage.performance.credits, 0);
  assert.equal(outage.progress.daily.length, 1);
  const later = await observe(now + 60000, outage.observationUnavailableSince);
  assert.equal(later.observationUnavailableSince, outage.observationUnavailableSince);
  github.rest.actions.listWorkflowRuns = list;
  const restored = await observe(now + 120000, outage.observationUnavailableSince);
  assert.equal(restored.observationUnavailableSince, undefined);
  assert.equal(restored.controller.comparisons.length, 1);
});

test("closing a staged reporter does not turn it into an unfinished product order or product spend", async () => {
  const { github } = client();
  const at = new Date(now - 7200000).toISOString();
  const approval = { event: "labeled", label: { name: "factory-ready" }, actor: { ...owner, type: "User" },
    id: 39734750208, created_at: at };
  const issue = { number: 209, state: "open", user: owner, author_association: "OWNER", title: "Report progress",
    body: "Factory scope: research-reporter", updated_at: at, locked: false, assignees: [], comments: 0,
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const other = { ...issue, number: 210, body: "Factory scope: factory" };
  github.rest.issues.listEvents = () => {};
  github.paginate = (method) => method === github.rest.issues.listEvents ? [approval] : [];
  const runs = [];
  for (const item of [issue, other]) {
    const order = await approvedTicket(github, item, now);
    runs.push({ id: item.number + 100, head_sha: "a".repeat(40), run_attempt: 1, status: "completed", actor: bot,
      head_branch: "main", head_repository: { full_name: repository }, repository: { full_name: repository },
      event: "workflow_dispatch", path: ".github/workflows/portfolio-factory.lock.yml", created_at: at,
      conclusion: "success", updated_at: at, display_title: `Portfolio order ${order.key}` });
    item.state = "closed";
    item.labels = [];
  }
  github.rest.issues.get = ({ issue_number }) => ({ data: issue_number === 209 ? issue : other });
  github.rest.issues.listEventsForTimeline = () => ({ data: [approval], headers: {} });
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const rows = workflow_id === "portfolio-factory.lock.yml" ? runs : [];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  const portfolio = { policy: snapshot.policy, runs: runs.map(({ id }) => ({
    id, status: "completed", attempt: 1, timing: { admittedAt: at }, jobs: [], credits: id === 309 ? 400 : 60
  })) };
  const read = () => portfolioFlow(github, portfolio, [], [], now, null, { budget: snapshot.budget, getNextSlot: () => now });
  const report = await read();
  assert.deepEqual(report.controller.cases.map((row) => row.root), [210]);
  assert.equal(report.controller.metrics.admitted, 1);
  assert.equal(report.performance.credits, 60);
  assert.equal(portfolio.runs.length, 2, "both receipts remain in shared accounting");
  issue.body = "Factory scope: factory";
  const changed = await read();
  assert.equal(changed.controller, undefined, "edited issue text is not historical authorization");
  assert.equal(changed.performance.credits, null);
});

test("an owner-delivered correction with a live check can resolve an incident without crediting automatic delivery", async () => {
  const { github } = client();
  const at = (seconds) => new Date(now - seconds * 1000).toISOString();
  const releases = [44, 45].map((id, i) => ({ id, head_sha: (i ? "b" : "a").repeat(40), path: ".github/workflows/deploy.yml",
    head_repository: { full_name: repository }, repository: { full_name: repository }, head_branch: "main", event: "push",
    actor: owner, created_at: at(i ? 60 : 120), status: "completed", run_attempt: 1, conclusion: "success", updated_at: at(i ? 10 : 90) }));
  github.rest.pulls.get = ({ pull_number }) => ({ data: { number: pull_number, user: owner, merged: true,
    base: { ref: "main" }, created_at: at(600), merged_at: at(120), merge_commit_sha: releases[pull_number - 201].head_sha } });
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const rows = workflow_id === "deploy.yml" ? releases : [];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  github.rest.actions.listJobsForWorkflowRun = ({ run_id }) => {
    const { head_sha } = releases.find((r) => r.id === run_id);
    const proof = { run_id, run_attempt: 1, head_sha, status: "completed", conclusion: "success" };
    return { data: { total_count: 2, jobs: [
      { ...proof, name: "deploy", completed_at: at(run_id === 45 ? 30 : 100),
        steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }] },
      { ...proof, name: "verify-live",
        steps: [{ name: "Verify the deployed revision and visitor journey", conclusion: "success" }] }
    ] } };
  };
  github.rest.issues.listForRepo = () => ({ data: [{ user: owner, author_association: "OWNER", state: "closed",
    body: "Factory incident: rollback 44 recovered by 45" }] });
  const outcomes = [201, 202].map((number) => ({ number, outcome: "merged" }));
  const observe = () => portfolioFlow(github, { runs: [] }, [], outcomes, now, null, { budget: snapshot.budget, getNextSlot: () => now });
  const flow = await observe();
  assert.equal(flow.controller.releases.recoverySeconds, 60);
  assert.equal(flow.controller.releases.recovered, 1);
  assert.equal(flow.performance.delivered, 0);
  assert.equal(flow.changes[1].deployedAt, at(30));
  outcomes.pop();
  const outside = await observe();
  assert.equal(outside.changes.length, 1);
  assert.equal(outside.controller.releases.recoverySeconds, 60, "an owner fix need not be in the factory learning brief");
  assert.equal(outside.performance.delivered, 0);
  releases[1].head_repository = { full_name: "different/repo" };
  assert.equal((await observe()).controller.releases.recovered, 0);
});

test("improvement metrics expose overdue waits and unknown coverage without inventing delivery or cost samples", () => {
  const performance = { delivered: 2, credits: 1000, validations: 3, passed: 2 };
  const tickets = [{ postCiMinutes: 120 }, { postCiMinutes: 121 }, { stage: "held" }];
  const changes = [
    { stage: "deployed", source: 1, deliveryMinutes: 20 },
    { stage: "deployed", source: 2, deliveryMinutes: 60 },
    { stage: "deploy-failed", source: 3, deliveryMinutes: 999 },
    { stage: "deployed", deliveryMinutes: 999 }
  ];
  assert.deepEqual(improvementMetrics(tickets, changes, performance), {
    waitingAfterCi: 2, overdueAfterCi: 1, unmeasuredTickets: 1, oldestPostCiMinutes: 121,
    deliverySamples: 2, medianDeliveryMinutes: 40, creditsPerDelivery: 500, firstPassPercent: 66.67
  });
  const empty = improvementMetrics([], [], { delivered: 0, credits: 0, validations: 0, passed: 0 });
  assert.equal(empty.creditsPerDelivery, null);
  assert.equal(empty.medianDeliveryMinutes, null);
  assert.equal(empty.firstPassPercent, null);
  assert.equal(empty.oldestPostCiMinutes, null);
  assert.equal(improvementMetrics([], changes, { ...performance, credits: null }).creditsPerDelivery, null);
});

test("the rollout measures new distinct deliveries, replacing same-day snapshots without adding overlapping weeks", () => {
  const day = 86_400_000;
  const receipt = (id, time) => ({ number: 100 + id, deployment: 200 + id, recovered: id === 1, deployedAt: new Date(time).toISOString() });
  const update = (previous, time, observed, credits = 10) => {
    const counts = { delivered: observed.length, recovered: observed.filter((row) => row.recovered).length,
      passed: 1, validations: 2, credits };
    return rolloutProgress(previous, time, observed, counts, improvementMetrics([], [], counts));
  };
  const baseline = update(undefined, now, [receipt(0, now - day)]);
  assert.equal(baseline.daily[0].delivered, 1);
  assert.deepEqual(baseline.deliveries, [], "pre-existing deployments do not start the new sample");
  const first = receipt(1, now + 1);
  const later = update(baseline, now + 60_000, [first, receipt(0, now - day)]);
  assert.equal(later.daily.length, 1);
  assert.equal(later.daily[0].delivered, 2);
  later.daily[0].raw = "never copy this";
  later.deliveries[0].text = "never copy this";
  const next = update(later, now + 2 * day, [first, { ...first, deployment: 900 }], null);
  assert.deepEqual(next.deliveries, [first]);
  assert.equal(next.daily.length, 2, "no invented observation on the missing day");
  assert.equal(next.daily[0].creditsPerDelivery, null);
  assert.equal(next.daily[1].creditsPerDelivery, 5);
  assert.doesNotMatch(JSON.stringify(next), /never copy this/);
  const many = Array.from({ length: 14 }, (_, i) => receipt(i + 2, now + 3 * day + i)).reverse();
  const full = update(next, now + 4 * day, many);
  assert.deepEqual(full.deliveries.map((d) => d.number), Array.from({ length: 10 }, (_, i) => i + 101));
  const month = update(full, now + 30 * day, []);
  assert.deepEqual(month.deliveries, full.deliveries, "the review sample survives the daily display window");
  assert.deepEqual(month.daily.map((row) => row.at), [now + 30 * day, now + 4 * day].map((t) => new Date(t).toISOString()));
});

test("a bot proposal warns in its final day of source history, then reports missing evidence rather than extending the window", async () => {
  const { github } = client();
  const project = { full_name: repository };
  const source = { id: 91, display_title: "Portfolio software factory", status: "completed", conclusion: "success",
    path: ".github/workflows/portfolio-factory.lock.yml", repository: project, head_repository: project,
    head_sha: "b".repeat(40), head_branch: "main", run_attempt: 1, event: "schedule",
    created_at: new Date(now).toISOString(), updated_at: new Date(now + 60000).toISOString() };
  const pr = { number: 95, state: "open", user: bot, labels: [{ name: "software-factory" }],
    pull_request: {}, created_at: new Date(now + 1000).toISOString(), head: { ref: "factory/fix", sha: "a".repeat(40) },
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: "91", run_attempt: "1" })} -->` };
  github.rest.pulls.get = () => ({ data: pr });
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method) => method === github.rest.pulls.listFiles ? [{ filename: "src/app.ts" }] : [];
  github.rest.actions.listWorkflowRuns = ({ workflow_id, created }) => {
    const rows = workflow_id === "portfolio-factory.lock.yml" && Date.parse(created.slice(2)) <= now ? [source] : [];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  const ticket = async (elapsed) => (await portfolioFlow(github, { runs: [] }, [pr], [], now + elapsed)).tickets[0];
  const day = 86_400_000;
  assert.equal((await ticket(6 * day - 1)).historyUntil, undefined);
  assert.equal((await ticket(6 * day)).historyUntil, new Date(now + 7 * day).toISOString());
  assert.equal((await ticket(7 * day + 1)).historyUntil, null);
});

test("delivery credits include an ancestor's verified reassessment, never a different head or an unverified charge", async () => {
  const { github } = client();
  const repo = { full_name: repository };
  const at = (id) => new Date(now + (id - 100) * 60000).toISOString();
  const head = "a".repeat(40);
  const origin = { id: 41, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
    run_attempt: 1, head_sha: "b".repeat(40), head_branch: "main", head_repository: repo, repository: repo,
    display_title: "Portfolio software factory", created_at: at(41), updated_at: at(45), status: "completed", conclusion: "failure" };
  const supplement = { ...origin, id: 51, created_at: at(51), updated_at: at(55), conclusion: "success",
    display_title: `Portfolio reassess 240-41-${head}` };
  const rejected = { ...supplement, id: 61, path: ".github/workflows/test-portfolio.yml", created_at: at(61),
    display_title: `Validate factory draft 240 at ${head}`, conclusion: "failure" };
  const fix = { ...supplement, id: 71, created_at: at(71), updated_at: at(79), display_title: `Portfolio repair ci-240-41-61-${head}` };
  const pr = { number: 245, user: bot, merged: true, head: { ref: "factory/fix", sha: "c".repeat(40) },
    base: { ref: "main" }, created_at: at(78), merged_at: at(90), merge_commit_sha: "d".repeat(40),
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: "71", run_attempt: "1" })} -->` };
  const deploy = { ...fix, id: 94, path: ".github/workflows/deploy.yml", head_sha: pr.merge_commit_sha, updated_at: at(95) };
  github.rest.pulls.get = ({ pull_number }) => ({ data: pull_number === 245 ? pr : { merged: false } });
  github.rest.issues.get = () => ({ data: { pull_request: {} } });
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const rows = workflow_id === "deploy.yml" ? [deploy] : workflow_id === "test-portfolio.yml" ? [rejected] : [fix, supplement, origin];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  github.rest.actions.listJobsForWorkflowRun = () => ({ data: { total_count: 1, jobs: [{ name: "deploy",
    run_id: deploy.id, run_attempt: 1, status: "completed",
    head_sha: deploy.head_sha, conclusion: "success", completed_at: at(95), steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }] }] } });
  const runs = [fix, supplement, origin].map(({ id }) => ({ id, status: "completed", attempt: 1, credits: id === 51 ? 30 : 100 }));
  const report = () => portfolioFlow(github, { runs }, [], [{ number: 245, outcome: "merged" }], now);
  const flow = await report();
  assert.equal(flow.changes[0].credits, 230);
  assert.equal(flow.performance.credits, 230);
  supplement.display_title = `Portfolio reassess 240-41-${pr.head.sha}`;
  assert.equal((await report()).changes[0].credits, null);
  supplement.display_title = `Portfolio reassess 240-41-${head}`;
  runs[1].credits = null;
  assert.equal((await report()).changes[0].credits, null);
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
  github.rest.pulls.get = ({ pull_number }) => ({ data: [draft].find((pr) => pr.number === pull_number) });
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
  checks.push({ id: 130, display_title: `Validate factory draft 78 at ${draft.head.sha}`, run_attempt: 1,
    event: "workflow_dispatch", actor: bot, head_branch: "main", head_sha: "a".repeat(40),
    repository: { full_name: repository }, head_repository: { full_name: repository }, path: ".github/workflows/test-portfolio.yml" });
  await checkNewDraft(github, run);
  await reconcilePortfolio(github, now);
  assert.deepEqual(calls.map(({ workflow_id, ref, inputs }) => [workflow_id, ref, inputs]),
    [["test-portfolio.yml", "main", { factory_pr: "78", factory_head: draft.head.sha, factory_run: "37" }]]);
  checks.length = 0;
  await checkNewDraft(github, { ...run, event: "workflow_dispatch", actor: owner });
  assert.deepEqual(calls[1].inputs, { factory_pr: "78", factory_head: draft.head.sha });
});
