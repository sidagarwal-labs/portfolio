import assert from "node:assert/strict";
import { test } from "node:test";
import { caseMetrics, nextDecision, observeCase, phaseTimes } from "../factory-cases.mjs";
import { observePortfolio } from "../factory-case-observer.mjs";
import { stability } from "../factory-releases.mjs";
import { repository, buildSnapshot } from "../factory-dashboard.mjs";
import { notices, notifyOperations } from "../factory-watchdog.mjs";
import { dispatchTrial, trialContract, verifyTrialRun } from "../factory-trial.mjs";
import { approvedTicket, availableTickets, verifyTicket } from "../factory-orders.mjs";
import { decideFactoryAdmission, portfolioRoute } from "../factory-quality-gate.mjs";
import { nextReassessment } from "../factory-reassessment.mjs";
import { findRepair, requiredSteps, validationTitle } from "../factory-repair.mjs";
import { admitPortfolio, requestMissedSlot, runTrial } from "../factory-cycle.mjs";

const day = 86400000;
const now = Date.parse("2026-12-27T22:40:27Z");
const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
const base = "a".repeat(40);
const repo = { full_name: repository };
const bot = { login: "github-actions[bot]", type: "Bot" };
const owner = { login: "sidagarwal-labs", type: "User" };
const policy = { autoMerge: true, recurring: true, jobLimit: 1000, detectionLimit: 100, dailyLimit: 10000, roles: [] };
const origin = { head_repository: repo, repository: repo, head_branch: "main", head_sha: base, actor: bot,
  path: ".github/workflows/portfolio-factory.lock.yml", run_attempt: 1, event: "workflow_dispatch",
  status: "completed", conclusion: "success" };

test("admission and CLI spans require matching job identities, not a queued workflow or a previous attempt", () => {
  const run = { ...origin, actor: bot.login, id: 12, created_at: ago(420), updated_at: ago(5), display_title: "Portfolio software factory" };
  const job = { run_id: 12, head_sha: base, run_attempt: 1, conclusion: "success", status: "completed" };
  const jobs = [{ ...job, name: "queue", steps: [{ name: "Enforce shared paid admission", conclusion: "success", completed_at: ago(400) }] },
    { ...job, name: "agent", steps: [{ name: "Execute GitHub Copilot CLI", conclusion: "success", started_at: ago(365), completed_at: ago(30) }] }];
  const timing = () => buildSnapshot({ metadata: { total_count: 1, workflow_runs: [run] }, jobsByRun: new Map([[12, jobs]]),
    report: { runs: [] }, policy, items: [], now }).runs[0].timing;
  assert.deepEqual(timing(), { admittedAt: ago(400), startedAt: ago(365), endedAt: ago(30) });
  jobs[1].run_attempt = 2;
  assert.deepEqual(timing(), { admittedAt: ago(400) });
  jobs[0].steps[0].conclusion = "skipped";
  assert.equal(timing(), undefined);
});

function proposal(number, run, sha) {
  return { number, user: bot, state: "open", pull_request: {}, commits: 1,
    comments: 0, review_comments: 0, locked: false, labels: [{ name: "software-factory" }], created_at: run.updated_at,
    head: { ref: `factory/proposal-${number}`, repo, sha }, base: { ref: "main", repo, sha: base },
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, run_id: String(run.id), run_attempt: "1", aw_workflow_id: "portfolio-factory" })} -->` };
}

function replay() {
  const start = 578000;
  const root = { ...origin, id: 50738921290, display_title: "Portfolio software factory",
    created_at: ago(start), updated_at: ago(start - 1000) };
  const first = { ...origin, id: 50749108430, display_title: `Portfolio repair review-248-${root.id}-50742822077-${"b".repeat(40)}`,
    created_at: ago(start - 3000), updated_at: ago(start - 4200) };
  const stop = { ...origin, id: 50760235852, display_title: `Portfolio repair review-248-${first.id}-50753401253-${"c".repeat(40)}`,
    created_at: ago(start - 6000), updated_at: ago(start - 6060), conclusion: "failure" };
  const before = proposal(248, root, "b".repeat(40)), after = proposal(249, first, "c".repeat(40));
  const checks = [before, after].map((pr, index) => ({ ...origin, id: index ? 50753401253 : 50742822077,
    display_title: `Validate factory draft ${pr.number} at ${pr.head.sha}`,
    created_at: pr.created_at, updated_at: ago(start - (index ? 4900 : 1700)) }));
  const native = checks.map((run, index) => ({ ...run, event: "pull_request", head_branch: [before, after][index].head.ref,
    head_sha: [before, after][index].head.sha }));
  const rows = [root, first, stop].map((run) => ({ id: run.id, status: run.status, jobs: [], timing:
    run === stop ? undefined : { admittedAt: run.created_at, startedAt: run.created_at, endedAt: run.updated_at } }));
  rows[2].jobs = [{ name: "queue", conclusion: "failure" }, { name: "agent", conclusion: "skipped" },
    { name: "detection", conclusion: "skipped" }];
  const input = { portfolio: { policy, runs: rows, repair: { reason: "review", state: "queued", evaluation: checks[1].id } },
    items: [after, before], tickets: [{ number: 249, stage: "review", runId: checks[1].id }, { number: 248, stage: "review", runId: checks[0].id }],
    checks, native, changes: [], deployments: [], repairs: new Set(), nextSlot: now,
    pulls: new Map([[249, after], [248, before]]), runs: [stop, root, first],
    budget: { complete: true, state: "below-limit", knownCredits: 226.71 } };
  const github = {
    rest: { actions: {
      listWorkflowRunArtifacts: () => ({ data: { total_count: 0, artifacts: [] } }),
      listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: 1, jobs: [
        { name: "test", run_id, run_attempt: 1, head_sha: base, started_at: ago(960), completed_at: ago(160), steps: [
          { name: "Independently reproduce new factory regressions on unfixed source", conclusion: "success", started_at: ago(950), completed_at: ago(900) },
          { name: "Build and test portfolio", conclusion: "success", started_at: ago(870), completed_at: ago(170) }
        ] }
      ] } })
    }, issues: { listForRepo: () => ({ data: [] }), listComments() {} }, pulls: { listReviews() {} } },
    paginate: (method, ref) => method === github.rest.pulls.listReviews
      ? [{ id: ref.pull_number + 100, user: bot, submitted_at: ago(ref.pull_number === 248 ? 576100 : 573000) }] : []
  };
  return { github, input, before, after, stop, root, first, checks };
}

test("the #248 -> #249 replay groups out-of-order attempts, attributes the unpaid stall and expires the whole family", async () => {
  const { input, github, root } = replay();
  const first = await observePortfolio(github, input, null, now);
  assert.equal(first.cases.length, 1);
  const [row] = first.cases;
  assert.deepEqual([row.root, row.item, row.attempts, row.action], [248, 249, 3, "repair"]);
  assert.equal(row.clock.blocked, 571940);
  assert.equal(row.clock.ci, 1400, "the two overlapping validations are timed only once");
  assert.equal(row.deadline, new Date(Date.parse(root.created_at) + 7 * day).toISOString());
  assert.equal(row.alert, true);
  assert.equal(first.metrics.mature, 1);
  assert.equal(first.metrics.unattended, 0);
  assert.equal(first.ci.samples[0].suite, 700);
  assert.equal(first.ci.samples[0].baseline, 50);
  assert.deepEqual(await observePortfolio(github, input, first, now), first, "a replay must not grant another effect");
  const later = await observePortfolio(github, input, first, Date.parse(row.deadline));
  assert.equal(later.cases[0].reason, "expired");
  assert.equal(later.metrics.expired, 1);
  assert.equal(later.comparisons[0].different, 1);
  assert.doesNotMatch(JSON.stringify(first), /gh-aw-execution|factory\/proposal|review-248/);
});

test("an unpaid order deferral does not drop the later paid admission or start its clock early", async () => {
  const { input, github, root, first } = replay();
  root.display_title = first.display_title = `Portfolio order 201-writing-${"c".repeat(64)}`;
  root.conclusion = "failure";
  input.runs = [first, root];
  input.portfolio.runs[0].timing = undefined;
  input.portfolio.repair = null;
  input.items = input.tickets = input.checks = [];
  input.pulls.clear();
  github.rest.issues.get = () => { throw Object.assign(new Error("Order no longer visible"), { status: 404 }); };
  const report = await observePortfolio(github, input, null, now);
  assert.equal(report.cases.length, 1);
  assert.equal(report.cases[0].attempts, 2);
  assert.equal(report.cases[0].admittedAt, first.created_at);
  assert.equal(report.metrics.mature, 1);
  assert.equal(report.metrics.unknown, 1);
  assert.equal(report.metrics.seconds.inference, 1200);
});

function deliveredReplay() {
  const { input, github, before, after, first, stop } = replay();
  input.runs = input.runs.filter((r) => r !== stop);
  input.items = input.tickets = [];
  input.portfolio.repair = null;
  before.state = after.state = "closed";
  Object.assign(after, { merged: true, merged_at: ago(572950), merged_by: bot, merge_commit_sha: "e".repeat(40) });
  input.changes = [{ number: after.number, source: first.id, stage: "deployed", deployment: 50733396986, deployedAt: ago(572900) }];
  input.repairs.add(after.number);
  input.deployments = [{ ...origin, id: 50733396986, path: ".github/workflows/deploy.yml", head_sha: after.merge_commit_sha,
    created_at: ago(572950), updated_at: ago(572890) }];
  input.checks.push({ ...origin, id: 61, display_title: `Resume factory delivery ${after.number} at ${after.head.sha}`,
    created_at: ago(572980), updated_at: ago(572960) });
  return { github, input, first, after, observe: () => observePortfolio(github, input, null, now) };
}

function liveJobs(run, completed_at) {
  const proof = { run_id: run.id, run_attempt: run.run_attempt, head_sha: run.head_sha, status: "completed", conclusion: "success" };
  return [
    { ...proof, name: "deploy", completed_at, steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }] },
    { ...proof, name: "verify-live", steps: [{ name: "Verify the deployed revision and visitor journey", conclusion: "success" }] }
  ];
}

test("recovered #245 pattern: only verified Pages counts; delegated approvals are not proof of hands-off work", async () => {
  const { input, after, first, observe } = deliveredReplay();
  const green = await observe();
  assert.equal(green.metrics.unattendedPercent, 100);
  assert.equal(green.metrics.recovered, 1);
  assert.equal(green.cases[0].clock.deployment, 50);
  input.native[1].triggering_actor = owner;
  const unknown = await observe();
  assert.equal(unknown.metrics.unknown, 1);
  assert.equal(unknown.metrics.unattended, 0);
  assert.equal(unknown.metrics.interventionsPerDelivery, null);
  input.native[1].triggering_actor = bot;
  after.merged_by = owner;
  const assisted = await observe();
  assert.equal(assisted.metrics.interventionsPerDelivery, 1);
  assert.deepEqual(assisted.cases[0].receipts, [{ kind: "merge", actor: "human", number: 249, id: 249 }]);
  assert.equal(assisted.metrics.unattended, 0);
  input.changes[0] = { number: after.number, source: first.id, stage: "deploy-failed", deploymentRun: 50733396986 };
  input.deployments[0].conclusion = "failure";
  const red = await observe();
  assert.equal(red.cases[0].reason, "incident");
  assert.equal(red.metrics.recovered, 0);
  assert.equal(red.releases.failures, 1);
});

test("a missing rejected PR, substituted evaluation or missing review count cannot prove hands-off delivery", async () => {
  const { input, after, observe } = deliveredReplay();
  const before = input.pulls.get(248);
  input.pulls.delete(248);
  assert.equal((await observe()).metrics.unknown, 1);
  input.pulls.set(248, before);
  input.checks[0].id++;
  assert.equal((await observe()).metrics.unknown, 1);
  input.checks[0].id--;
  delete after.review_comments;
  const incomplete = await observe();
  assert.equal(incomplete.metrics.unattended, 0);
  assert.equal(incomplete.metrics.unknown, 1);
});

test("post-release PR discussion neither counts as intervention nor supplies missing review evidence", async () => {
  const { github, after, observe } = deliveredReplay();
  const { pulls, issues } = github.rest;
  pulls.listReviewComments = () => {};
  const comments = [{ id: 1, user: owner, created_at: ago(40) }, { id: 2, user: owner, created_at: ago(590000) }];
  const reviews = [{ id: 3, user: bot, submitted_at: ago(573000) }, { id: 4, user: owner, submitted_at: ago(70) }];
  const lines = [{ id: 5, user: owner, created_at: ago(65), pull_request_review_id: 4 }];
  after.comments = comments.length;
  after.review_comments = lines.length;
  const prior = github.paginate;
  github.paginate = (method, ref) => (ref.pull_number ?? ref.issue_number) !== after.number ? prior(method, ref)
    : method === issues.listComments ? comments : method === pulls.listReviews ? reviews : lines;
  const green = await observe();
  assert.equal(green.metrics.unattended, 1);
  assert.equal(green.metrics.interventions, 0);
  comments[0].created_at = ago(573000);
  const intervention = await observe();
  assert.equal(intervention.metrics.interventions, 1);
  assert.equal(intervention.metrics.unattended, 0);
  delete comments[0].created_at;
  assert.equal((await observe()).metrics.unknown, 1);
  comments[0].created_at = ago(40);
  reviews.shift();
  assert.equal((await observe()).metrics.unknown, 1, "an after-the-fact review does not prove coverage");
});

test("a green release cannot hide an earlier failure or an open incident on the same revision", async () => {
  const { github, input, observe } = deliveredReplay();
  const [green] = input.deployments;
  const failed = { ...green, id: 50733396985, conclusion: "failure", updated_at: ago(572940) };
  const unrelated = { ...failed, id: 50733396982, head_sha: "d".repeat(40) };
  input.deployments.push(failed, unrelated, { ...failed, id: 50733396983, head_branch: "feature" },
    { ...failed, id: 50733396984, path: ".github/workflows/test-portfolio.yml" });
  github.rest.issues.listForRepo = () => ({ data: [{ user: owner, author_association: "OWNER", state: "open",
    body: `Factory incident: rollback ${failed.id}` }] });
  const report = await observe();
  assert.equal(report.releases.failures, 2, "also count failed deployments without a factory PR");
  assert.equal(report.releases.incidents, 2);
  assert.equal(report.releases.rollbacks, 1);
  assert.equal(report.cases[0].reason, "incident");
  assert.deepEqual(report.cases[0].incidentRuns, [failed.id]);
  assert.equal(report.metrics.unattended, 0);
  input.deployments = [unrelated, green];
  assert.equal((await observe()).cases[0].reason, "deployed", "only a matching deployment belongs to this case");
});

test("a successful manual rerun does not erase a failed first deployment attempt", async () => {
  const { github, input, observe } = deliveredReplay();
  const [release] = input.deployments;
  const failed = { ...release, conclusion: "failure", updated_at: ago(572940) };
  release.run_attempt = 2;
  github.rest.actions.getWorkflowRunAttempt = ({ run_id, attempt_number }) => {
    assert.equal(run_id, failed.id);
    assert.equal(attempt_number, 1);
    return { data: failed };
  };
  const report = await observe();
  assert.equal(report.releases.failures, 1);
  assert.equal(report.cases[0].action, "inspect");
  failed.head_sha = base;
  await assert.rejects(observe(), /Unverified deployment attempt/);
});

test("a Copilot review without the optional review flag cannot prove a service requested it", async () => {
  const { github, observe } = deliveredReplay();
  github.paginate = (method) => method === github.rest.pulls.listReviews ?
    [{ id: 55, submitted_at: ago(573000), user: { type: "Bot", login: "copilot-pull-request-reviewer[bot]" } }] : [];
  const report = await observe();
  assert.equal(report.metrics.unknown, 1);
  assert.equal(report.metrics.unattended, 0);
  assert.equal(report.cases[0].receipts[0].actor, "unknown");
});

test("a renewed root order is one assisted case, even when the replacement and release were automatic", async () => {
  const { github, input, first, observe } = deliveredReplay();
  const root = input.runs.find((run) => run.id !== first.id);
  const issue = { number: 201, title: "Open the archive", body: "Factory scope: writing", updated_at: ago(578100),
    user: owner, author_association: "OWNER", state: "open", locked: false, comments: 0, assignees: [],
    labels: [{ name: "software-factory" }, { name: "factory-ready" }] };
  const initial = { event: "labeled", id: 81, created_at: issue.updated_at, actor: owner, label: { name: "factory-ready" } };
  const events = [initial];
  const { issues } = github.rest;
  const paginate = github.paginate;
  issues.listEvents = () => {};
  github.paginate = (method, args) => method === issues.listEvents ? events : paginate(method, args);
  const orderTitle = async () => `Portfolio order ${(await approvedTicket(github, issue, now)).key}`;
  root.display_title = first.display_title = await orderTitle();
  root.conclusion = "failure";
  input.runs = [first];
  input.pulls.delete(248);
  input.repairs.clear();
  issues.get = () => ({ data: { ...issue, state: "closed" } });
  issues.listEventsForTimeline = ({ issue_number }) => {
    assert.equal(issue_number, issue.number);
    return { headers: {}, data: [...events, { event: "closed", id: 85, actor: bot, created_at: ago(572950) },
      { event: "reopened", id: 86, actor: owner, created_at: ago(40) }] };
  };
  assert.equal((await observe()).metrics.unattended, 1, "initial authorization and post-delivery activity do not count");
  input.runs.push(root);
  const renewal = { ...initial, id: 83, created_at: ago(576000) };
  events.push({ ...initial, id: 82, event: "unlabeled", created_at: ago(576010) }, renewal, renewal);
  first.display_title = await orderTitle();
  const assisted = await observe();
  assert.equal(assisted.cases.length, 1);
  assert.equal(assisted.cases[0].attribution, "human");
  assert.deepEqual(assisted.cases[0].receipts, [82, 83].map((id) => ({ kind: "order", number: 201, actor: "human", id })));
  assert.equal(assisted.metrics.interventions, 2);
  assert.equal(assisted.metrics.unattended, 0);
  events.splice(1);
  const missing = await observe();
  assert.equal(missing.metrics.unknown, 1, "a second dispatch digest needs its own matching label receipt");
  assert.equal(missing.metrics.unattended, 0);
  first.display_title = root.display_title;
  input.runs = [first];
  events.push({ event: "commented", id: 87, created_at: ago(574000), user: owner });
  issue.comments = 1;
  const comment = await observe();
  assert.deepEqual(comment.cases[0].receipts, [{ kind: "order-comment", number: 201, actor: "human", id: 87 }]);
  assert.equal(comment.metrics.unattended, 0);
  events.pop();
  assert.equal((await observe()).metrics.unknown, 1, "a missing comment is not evidence of no intervention");
  issues.listEventsForTimeline = () => { throw Object.assign(new Error("Unavailable"), { status: 503 }); };
  const outage = await observe();
  assert.equal(outage.metrics.unknown, 1);
  assert.equal(outage.metrics.unattended, 0);
});

test("owner incident receipts reopen deployed cases until verified recovery without restoring hands-off credit", async () => {
  const { github, input, observe } = deliveredReplay();
  const issue = { user: owner, author_association: "OWNER", state: "open", body: "Factory incident: correction 50733396986" };
  github.rest.issues.listForRepo = () => ({ data: [issue] });
  const open = await observe();
  assert.equal(open.cases[0].reason, "incident");
  assert.equal(open.cases[0].alert, true);
  assert.equal(open.metrics.incidents, 1);
  assert.equal(open.metrics.unattended, 0);
  assert.equal(open.releases.corrections, 1);
  issue.body += " recovered by 50733396987";
  const fix = { ...input.deployments[0], id: 50733396987, event: "push", actor: owner, head_sha: "f".repeat(40),
    created_at: ago(572850), updated_at: ago(572790) };
  input.deployments.push(fix);
  const list = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === fix.id
    ? { data: { total_count: 2, jobs: liveJobs(fix, ago(572800)) } } : list(args);
  assert.equal((await observe()).cases[0].action, "inspect", "an open report still needs an owner");
  issue.state = "closed";
  const closed = await observe();
  assert.equal(closed.cases[0].action, "done");
  assert.equal(closed.cases[0].reason, "restored");
  assert.equal(closed.releases.recoverySeconds, 90);
  assert.equal(closed.metrics.unattended, 0);
});

test("rolling history keeps expired open predecessors linked without turning a leftover #245 reassessment into a new case", async () => {
  const { input, github, root, first, stop } = replay();
  input.runs = [{ ...origin, id: 50722104687, created_at: ago(30),
    display_title: `Portfolio reassess 245-50696591018-${base}` }];
  input.portfolio.runs = [];
  input.portfolio.repair = null;
  github.rest.actions.getWorkflowRun = ({ run_id }) => ({ data: [root, first, stop].find((run) => run.id === run_id) });
  const report = await observePortfolio(github, input, null, now + day);
  assert.equal(report.cases.length, 1);
  assert.deepEqual([report.cases[0].root, report.cases[0].item, report.cases[0].reason], [248, 249, "expired"]);
  assert.equal(report.metrics.admitted, 0);
  assert.equal(input.runs.length, 1);
});

test("a readiness recommendation never overrides holds, incomplete evidence, quota outages or spent revisions", () => {
  const candidate = { order: true, verified: true, funded: true };
  for (const [fields, reason] of [
    [{ held: true }, "hold"], [{ verified: false }, "unverified"], [{ ambiguous: true }, "unverified"],
    [{ spent: true }, "spent"], [{ reviewFailed: true }, "review-unavailable"], [{ failed: true }, "failed"],
    [{ funded: false }, "budget"], [{ conflict: true }, "conflict"], [{ slotAt: now + 1 }, "slot"],
    [{ deadline: ago(0) }, "expired"], [{ approval: true }, "approval"], [{ busy: true }, "capacity"]
  ]) assert.equal(nextDecision({ ...candidate, ...fields }, now).reason, reason);
  assert.equal(nextDecision({ ...candidate, revalidate: true }, now).action, "revalidate");
  const clock = phaseTimes(0, 10000, [["ci", 0, 8000], ["inference", 2000, 4000], ["ci", 1000, 5000]]);
  assert.equal(clock.ci, 6);
  assert.equal(clock.unknown, 2);
  const facts = { ...candidate, busy: true, id: "item-1", spans: [], manual: 0 };
  const first = observeCase(facts, null, now);
  const next = observeCase(facts, first, now + 900000);
  assert.equal(next.capacitySeconds, 900);
  assert.equal(observeCase(facts, next, now + day).capacitySeconds, 900);
  assert.equal(caseMetrics([], now).unattendedPercent, null);
});

test("release incident recovery needs an explicit owner receipt, a closed incident and a verified later live check", async () => {
  const issue = { user: owner, author_association: "OWNER", state: "closed", body: "Factory incident: rollback 44 recovered by 45" };
  const from = { ...origin, id: 44, path: ".github/workflows/deploy.yml", created_at: ago(150), updated_at: ago(90) };
  const to = { ...from, id: 45, head_sha: "f".repeat(40), created_at: ago(60), updated_at: ago(20) };
  const jobs = liveJobs(to, ago(30));
  const github = { rest: { issues: { listForRepo: () => ({ data: [issue] }) },
    actions: { listJobsForWorkflowRun: () => ({ data: { jobs, total_count: jobs.length } }) } } };
  const report = () => stability(github, [from, to], now);
  assert.equal((await report()).recoverySeconds, 60);
  for (const change of [{ conclusion: "failure" }, { head_sha: from.head_sha }, { run_id: 44 }, { run_attempt: 2 }]) {
    jobs[1] = { ...liveJobs(to, ago(30))[1], ...change };
    assert.equal((await report()).recovered, 0);
  }
  jobs.pop();
  assert.equal((await report()).recovered, 0);
  assert.equal((await report()).incomplete, true);
  issue.user = bot;
  assert.equal((await report()).incidents, 0);
});

test("held and supervised reporters remain inventory, never product cases or watchdog notices", async () => {
  const { github, input } = replay();
  const issue = { body: "Factory scope: research-reporter", state: "open", user: owner, author_association: "OWNER",
    labels: ["software-factory", "factory-ready"], locked: false, comments: 0, assignees: [] };
  const reporters = [{ locked: true }, { labels: ["software-factory"] }, { assignees: [owner] },
    { labels: [...issue.labels, "factory-hold"] }, { user: { login: "other" }, author_association: "NONE" }]
    .map((change, index) => ({ ...issue, number: 201 + index, ...change }));
  const product = { ...issue, number: 210, body: "Factory scope: factory", locked: true };
  input.items = [...reporters, product];
  input.tickets = input.items.map((item) => ({ number: item.number, stage: portfolioRoute(item).state }));
  input.portfolio = { policy, runs: [] };
  input.runs = input.checks = input.native = [];
  input.pulls.clear();
  const controller = await observePortfolio(github, input, null, now);
  assert.deepEqual(controller.cases.map((row) => row.root), [210]);
  const alerts = notices({ repository, version: 1, generatedAt: ago(0), projects: [{ id: "portfolio", flow: { controller } }] }, now);
  assert.deepEqual(alerts.map((alert) => alert.key), [`item-210-hold-${now}`]);
  assert.deepEqual(await availableTickets(github, reporters, [], now), []);
  assert.deepEqual(decideFactoryAdmission({ mode: "investigate", publish: true, items: reporters }).blockers,
    reporters.map((item) => item.number));
});

test("the watchdog posts once per episode to the owner operations issue only, including when telemetry stops", async () => {
  const comments = [];
  const issue = { number: 300, title: "Factory 3.0: operations", author_association: "OWNER", user: owner,
    state: "open", locked: false, labels: [{ name: "factory-alerts" }] };
  const row = { id: "run-27", item: 249, alert: true, reason: "expired", actor: "owner", since: ago(90) };
  const data = { repository, version: 1, generatedAt: ago(0), projects: [{ id: "portfolio",
    flow: { controller: { at: ago(0), mode: "observe", cases: [row] } } }] };
  const github = { paginate: () => comments, rest: {
    issues: { get: () => ({ data: issue }), listComments() {},
      createComment: (post) => { assert.equal(post.issue_number, 300); comments.push({ ...post, user: bot }); } },
    repos: { getContent: () => ({ data: { content: Buffer.from(JSON.stringify(data)).toString("base64") } }) }
  } };
  assert.equal(await notifyOperations(github, 300, now), 1);
  assert.equal(await notifyOperations(github, 300, now), 0);
  assert.equal(await notifyOperations(github, 300, now + 1800001), 1);
  assert.equal(await notifyOperations(github, 300, now + day), 0);
  row.reason = "not a safe reason";
  assert.throws(() => notices(data, now), /Invalid exception/);
  issue.labels.push({ name: "software-factory" });
  await assert.rejects(notifyOperations(github, 300, now), /operations issue/);
  assert.equal(comments.length, 2);
});

async function trialFixture() {
  const commits = [{ author: owner, commit: { verification: { verified: true }, committer: { date: ago(0) } } }];
  const issue = { number: 201, title: "Writing navigation", state: "open", author_association: "OWNER", user: owner,
    labels: [{ name: "software-factory" }, { name: "factory-ready" }], comments: 0, assignees: [], locked: false,
    updated_at: ago(100), body: "Factory scope: case-writing\nFactory outcome: Make the archive reachable\nFactory check: writing-journey\nFactory depends: none" };
  const reviewed = { version: 1, base, reviewedDifferences: true, observations: Array.from({ length: 8 }, (_, i) => i + 1) };
  const events = [{ event: "labeled", label: { name: "factory-ready" }, id: 7, actor: owner, created_at: issue.updated_at }];
  let effect;
  const journal = [];
  const sends = [];
  const file = (sha, value) => ({ data: { type: "file", sha, size: 600, encoding: "base64", content: Buffer.from(JSON.stringify(value)).toString("base64") } });
  const github = { paginate: () => events, rest: {
    issues: { listEvents() {} },
    repos: {
      getBranch: () => ({ data: { protected: true, commit: { sha: base } } }),
      listCommits: ({ path }) => ({ data: path.endsWith("approval.json") ? commits : journal }),
      getContent: ({ path, ref }) => {
        if (path.endsWith("approval.json")) return file("d".repeat(40), reviewed);
        if (!effect) throw Object.assign(new Error("absent"), { status: 404 });
        return ref === "factory-journal" ? effect : journal.find((c) => c.sha === ref).file;
      },
      createOrUpdateFileContents: ({ sha, content, branch }) => {
        assert.equal(branch, "factory-journal");
        assert.equal(sha, effect?.data.sha);
        effect = file((sha ? "f" : "e").repeat(40), JSON.parse(Buffer.from(content, "base64")));
        journal.unshift({ sha: (sha ? "7" : "6").repeat(40), author: bot, commit: { verification: { verified: true } }, file: effect });
        return { data: { content: effect.data } };
      }
    },
    actions: {
      getWorkflowRun: ({ run_id }) => ({ data: { ...origin, id: run_id, created_at: ago(120),
        path: run_id === 999 ? ".github/workflows/factory-cycle.yml" : ".github/workflows/factory-dashboard.yml" } }),
      listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: 1, jobs: [{ name: "snapshot", run_id,
        run_attempt: 1, head_sha: base, conclusion: "success", completed_at: ago((8 - run_id) * 86400 + 1),
        steps: [{ name: "Record read-only controller comparison", conclusion: "success" }] }] } })
    }
  }, request: (route, request) => { sends.push({ route, request }); return { status: 200, data: { workflow_run_id: 1234 } }; } };
  const ticket = await approvedTicket(github, issue, now);
  reviewed.order = ticket.key;
  const context = { ref: "refs/heads/main", actor: bot.login, eventName: "workflow_dispatch", sha: base, runId: 999, payload: { repository: repo } };
  const run = { ...origin, id: 1234, created_at: ago(-1), display_title: `Portfolio order ${ticket.key}` };
  const facts = { order: true, funded: true, verified: true };
  return { github, issue, ticket, sends, commits, reviewed, run, facts, journal,
    send: (runs = []) => dispatchTrial(github, context, ticket, runs, async () => facts, now) };
}

test("an operator-approved isolated case never enters the legacy lane; a recorded run is the only admissible receipt", async () => {
  const { github, ticket, issue, send, sends, run, journal } = await trialFixture();
  assert.deepEqual(await availableTickets(github, [issue], [], now), []);
  assert.equal((await availableTickets(github, [issue], [], now, { trialNumber: 201 }))[0].key, ticket.key);
  assert.equal(trialContract({ ...issue, body: issue.body.replace("writing-journey", "arbitrary command") }), null);
  assert.equal(await send(), run.id);
  assert.equal(await send([run]), run.id);
  assert.equal(sends.length, 1);
  await verifyTrialRun(github, ticket, run);
  await assert.rejects(verifyTrialRun(github, ticket, { ...run, id: 1235 }), /matching dispatch/);
  await assert.rejects(verifyTrialRun(github, ticket, { ...run, head_sha: "f".repeat(40) }), /approval/);
  journal[1].author = owner;
  await assert.rejects(verifyTrialRun(github, ticket, run), /journal writer/);
  journal[1].author = bot;
  journal[1].file.data.content = Buffer.from(JSON.stringify({ state: "claimed", order: "other" })).toString("base64");
  await assert.rejects(verifyTrialRun(github, ticket, run), /original claim/);
});

test("lost dispatch response only reconciles a unique matching run, never sends twice", async () => {
  const { github, ticket, run, send, sends } = await trialFixture();
  github.request = () => { sends.push("lost"); throw new Error("response lost"); };
  await assert.rejects(send(), /response lost/);
  await assert.rejects(send(), /Ambiguous/);
  await assert.rejects(send([{ ...run, head_sha: "f".repeat(40) }]), /Ambiguous/);
  await assert.rejects(send([run, { ...run, id: 1235 }]), /Ambiguous/);
  assert.equal(await send([run]), run.id);
  await verifyTrialRun(github, ticket, run);
  assert.equal(sends.length, 1);
});

test("a rejected trial cannot be selected or admitted as an ordinary paid CI repair", async () => {
  const { github, ticket, issue, run, send, sends } = await trialFixture();
  await send();
  run.updated_at = ago(-600);
  const head = "b".repeat(40);
  const draft = { ...proposal(202, run, head), draft: true, title: "[factory] Writing navigation" };
  draft.body += `\nCloses #${issue.number}`;
  const items = [issue, draft];
  const check = { ...origin, id: 1235, path: ".github/workflows/test-portfolio.yml", conclusion: "failure",
    created_at: ago(-700), display_title: validationTitle(draft.number, head) };
  const jobs = ["test", "attest"].map((name) => ({ name, status: "completed", head_sha: base, run_attempt: 1,
    conclusion: name === "test" ? "failure" : "success", steps: name === "test" ? requiredSteps.map((step) => ({
      name: step, conclusion: step === "Build and test portfolio" ? "failure" : "success"
    })) : [{ name: "Verify candidate assertion failures", conclusion: "success" }] }));
  const { actions, issues } = github.rest;
  const events = github.paginate;
  const listJobs = actions.listJobsForWorkflowRun;
  issues.listForRepo = () => {};
  issues.listComments = () => {};
  github.rest.pulls = { get: () => ({ data: draft }), listFiles() {}, listReviews() {}, listReviewComments() {} };
  github.rest.git = { getCommit: () => ({ data: { sha: head, parents: [{ sha: base }] } }) };
  github.paginate = (method) => method === issues.listForRepo ? items : method === issues.listEvents ? events()
    : method === github.rest.pulls.listFiles ? [{ filename: "src/features/writing/Archive.tsx" }] : [];
  actions.createWorkflowDispatch = () => assert.fail("the legacy dispatcher must not buy a trial repair");
  actions.listJobsForWorkflowRun = (args) => args.run_id === check.id ? { data: { jobs, total_count: jobs.length } } : listJobs(args);
  const runs = [run];
  actions.listWorkflowRuns = ({ workflow_id, created }) => {
    const rows = (workflow_id === "test-portfolio.yml" ? [check] : runs).filter((r) => Date.parse(r.created_at) >= Date.parse(created.slice(2)));
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  const next = now + 3600000;
  assert.equal((await verifyTicket(github, run, items, next)).key, ticket.key, "the original signed order is valid");
  assert.equal(await findRepair(github, items, { now: next, base }), null);
  assert.match(await requestMissedSlot(github, next, true, true, undefined, true), /Discovery paused/);
  const repair = `ci-${draft.number}-${run.id}-${check.id}-${head}`;
  const attempt = { ...origin, id: 1236, display_title: `Portfolio repair ${repair}`, status: "in_progress", created_at: ago(-3600) };
  runs.push(attempt);
  await assert.rejects(admitPortfolio(github, { ref: "refs/heads/main", actor: bot.login, eventName: "workflow_dispatch",
    sha: base, runId: attempt.id }, { mode: "investigate", publish: true, autoMerge: true, repair }, next), /Unverified.*repair/);
  assert.equal(sends.length, 1);
});

test("a published trial with a postflight failure cannot spend a second allowance on reassessment", async (t) => {
  t.mock.method(Date, "now", () => now + 3600000);
  const { github, issue, run, send } = await trialFixture();
  await send();
  Object.assign(run, { updated_at: ago(-600), conclusion: "failure" });
  const draft = { ...proposal(202, run, "b".repeat(40)), draft: true, review_comments: 0, title: "[factory] Writing" };
  draft.body = draft.body.replace('"run_attempt":"1"', '"run_attempt":"1","publishing_job":{"key":"safe_outputs","check_run_id":"77"}') +
    `\nCloses #${issue.number}`;
  const { actions, issues } = github.rest;
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map((name) => ({
    name, head_sha: base, status: "completed", conclusion: "success", run_attempt: 1
  }));
  Object.assign(jobs[1], { conclusion: "failure", steps: [
    { name: "Execute GitHub Copilot CLI", conclusion: "success" }, { name: "Redact secrets in logs", conclusion: "success" },
    { name: "Separate approved and unreviewed work before teardown", conclusion: "failure" }
  ] });
  Object.assign(jobs[3], { id: 77, started_at: run.created_at, completed_at: run.updated_at });
  const listJobs = actions.listJobsForWorkflowRun;
  actions.listJobsForWorkflowRun = (args) => args.run_id === run.id ? { data: { jobs, total_count: jobs.length } } : listJobs(args);
  actions.listWorkflowRuns = () => ({ data: { total_count: 0, workflow_runs: [] } });
  github.rest.pulls = { get: () => ({ data: draft }), listReviews() {}, listFiles() {} };
  const events = github.paginate;
  github.paginate = (method) => method === issues.listEvents ? events() : method === github.rest.pulls.listFiles
    ? [{ filename: "src/features/writing/Archive.tsx" }] : [];
  const select = () => nextReassessment(github, [issue, draft], [run]);
  assert.equal(await select(), null);
  issue.body = "Factory scope: writing";
  run.display_title = `Portfolio order ${(await approvedTicket(github, issue, now)).key}`;
  assert.equal((await select()).run.id, run.id, "a normal order can still use the independently verified read-only path");
});

test("heartbeat selection hands off one case instead of paying the legacy controller, then rechecks the receipt at admission", async (t) => {
  t.mock.method(Date, "now", () => now);
  const old = process.env.GITHUB_RUN_ATTEMPT;
  process.env.GITHUB_RUN_ATTEMPT = "1";
  t.after(() => {
    if (old === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
    else process.env.GITHUB_RUN_ATTEMPT = old;
  });
  const { github, issue, ticket, run, sends } = await trialFixture();
  const { actions, repos, issues } = github.rest;
  issues.listForRepo = () => {};
  const events = github.paginate;
  github.paginate = (method) => method === issues.listForRepo ? [issue] : events();
  const runs = [];
  actions.listWorkflowRuns = () => ({ data: { total_count: runs.length, workflow_runs: runs } });
  actions.createWorkflowDispatch = () => assert.fail("legacy path must not dispatch this case");
  const get = repos.getContent;
  const budget = { repository, version: 1, generatedAt: ago(0), policy,
    budget: { complete: true, state: "below-limit", knownCredits: 100 },
    projects: ["portfolio", "reticle", "mcp-typescript-sdk"].map((id) => ({ id, runs: [] })) };
  repos.getContent = (args) => args.path === "status.json"
    ? { data: { content: Buffer.from(JSON.stringify(budget)).toString("base64") } } : get(args);
  const branch = repos.getBranch;
  repos.getBranch = (args) => args.branch === "main" ? { data: { protected: false, commit: { sha: base } } } : branch(args);
  const chosen = [];
  const select = (number) => requestMissedSlot(github, now, true, true, undefined, true,
    { number, select: (ticket) => chosen.push(ticket.key) });
  await select(999);
  assert.deepEqual(chosen, []);
  await select(201);
  assert.deepEqual(chosen, [ticket.key]);
  const context = { ref: "refs/heads/main", actor: bot.login, eventName: "workflow_dispatch", sha: base, runId: 999, payload: { repository: repo } };
  await runTrial(github, context, 201, chosen[0]);
  assert.equal(sends.length, 1);
  const active = { ...run, status: "in_progress", conclusion: null };
  runs.push(active);
  const inputs = { ...sends[0].request.inputs, publish: true, autoMerge: true, parallel: true };
  const admit = () => admitPortfolio(github, { ...context, runId: active.id }, inputs, now + 2000);
  assert.equal((await admit()).pair, false);
  await runTrial(github, context, 201, "");
  assert.equal(sends.length, 1);
  issue.locked = true;
  assert.equal((await admit()).allow, false, "a new human hold withdraws even a recorded assignment");
});

test("no approval, incomplete observation week, stale acceptance or incomplete budget cannot start a trial", async () => {
  for (const change of [
    (f) => { f.commits[0].commit.verification.verified = false; },
    (f) => { f.commits[0].commit.committer.date = ago(3600); },
    (f) => { f.github.rest.repos.getBranch = () => ({ data: { protected: false } }); },
    (f) => { f.github.rest.repos.listCommits = () => ({ data: f.commits }); },
    (f) => { f.reviewed.observations.pop(); }, (f) => { f.reviewed.observations.reverse(); },
    (f) => { f.reviewed.order = "changed"; }, (f) => { f.facts.funded = false; },
    (f) => { f.facts.held = true; }, (f) => { f.facts.verified = false; }
  ]) {
    const f = await trialFixture();
    change(f);
    await assert.rejects(f.send());
    assert.equal(f.sends.length, 0);
  }
});
