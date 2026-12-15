import assert from "node:assert/strict";
import { test } from "node:test";
import { projectCatalog } from "../factory-projects.mjs";
import { planReticle, reconcileReticle, reticleSnapshot, verifyReticleDispatch } from "../factory-reticle.mjs";
import { verifyVitest } from "../factory-reticle-check.mjs";

const catalog = await projectCatalog();
const project = catalog.projects.find(({ id }) => id === "reticle");
const { ticket, candidate, baseline: revision, workflow } = project;
const controller = { full_name: "sidagarwal-labs/portfolio" };
const bot = { login: "github-actions[bot]", type: "Bot" };
const owner = { login: "sidagarwal-labs", type: "User" };
const checks = "reticle-checks.yml";
const now = Date.parse("2026-12-15T12:00:00Z");
const stamp = new Date(now - 60_000).toISOString();
const maintainer = { login: "maintainer", type: "User" };
const assignment = { id: 37594538667, event: "assigned", actor: maintainer, assignee: owner, created_at: stamp };
const claim = { user: owner, event: "commented", created_at: stamp, updated_at: stamp, body: "I'd like to work on this." };
const title = `Reticle repair for ${candidate} at ${revision}`;
const context = { eventName: "workflow_dispatch", actor: bot.login, ref: "refs/heads/main", runId: 33, payload: { repository: controller } };

function fixture() {
  const item = {
    user: owner, number: ticket, state: "open",
    labels: ["software-factory", "factory-project:reticle", "factory-pilot-approved"].map((name) => ({ name }))
  };
  const fork = { full_name: project.repository, parent: { full_name: project.upstream }, fork: true, archived: false, private: false, default_branch: "main" };
  const issue = { number: candidate, state: "open", labels: [{ name: "help wanted" }], assignees: [], comments: 0, updated_at: stamp, body: "" };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion", "verify"].map((name) => ({
    name, status: "completed", head_sha: "c".repeat(40), run_attempt: 1, conclusion: "success",
    steps: ["Verify the pinned fork", "Retain reviewed fork patch", "Verify the staged correction"].map((step) => ({ name: step, conclusion: "success" }))
  }));
  const ledger = {
    repository: controller.full_name, version: 1, generatedAt: stamp, policy: { recurring: true, dailyLimit: 10000 },
    budget: { complete: true, state: "below-limit", knownCredits: 220 },
    projects: catalog.projects.map(({ id }) => ({ id, runs: [] }))
  };
  const events = [], comments = [], requests = [], runs = [], recent = [];
  const duplicates = { incomplete_results: false, total_count: 0 };
  const issues = {
    listForRepo: () => ({ data: recent }), listComments() {},
    get: () => ({ data: issue }), listEventsForTimeline: () => ({ data: events, headers: {} })
  };
  const actions = {
    listWorkflowRuns() {}, listJobsForWorkflowRun: () => ({ data: { jobs, total_count: jobs.length } }),
    createWorkflowDispatch: (args) => requests.push(args)
  };
  const github = {
    rest: {
      issues, actions, search: { issuesAndPullRequests: () => ({ data: duplicates }) },
      repos: { get: () => ({ data: fork }), getBranch: () => ({ data: { commit: { sha: revision } } }),
        getContent: () => ({ data: { content: Buffer.from(JSON.stringify(ledger)).toString("base64") } }) }
    },
    paginate: (method, args) => {
      if (method === issues.listForRepo) return [item, { number: 146, labels: ["factory-project:mcp-typescript-sdk"] }];
      if (method === issues.listComments) return comments;
      assert.equal(method, actions.listWorkflowRuns);
      return runs.filter((run) => run.path === `.github/workflows/${args.workflow_id}`);
    }
  };
  const record = (id, title, file = checks) => {
    const run = {
      id, display_title: title, status: "completed", conclusion: "success", actor: bot, event: "workflow_dispatch",
      repository: controller, head_repository: controller, head_branch: "main", head_sha: jobs[0].head_sha,
      path: `.github/workflows/${file}`, run_attempt: 1, updated_at: stamp, created_at: stamp
    };
    runs.push(run);
    return run;
  };
  const baseline = () => record(22, `Reticle baseline at ${revision}`);
  const assign = () => { events.push(assignment); issue.assignees.push(owner); };
  return { github, requests, record, baseline, assign, item, issue, fork, jobs, ledger, duplicates, events, comments, recent };
}

test("enrollment checks the fork, then a maintainer assignment alone starts one repair and independent validation", async () => {
  const f = fixture();
  const { github, requests } = f;
  await reconcileReticle(github, context, now);
  assert.deepEqual(requests[0], { owner: owner.login, repo: "portfolio", ref: "main", workflow_id: checks, inputs: { revision, source: "" } });
  const check = f.baseline();
  await verifyReticleDispatch(github, { ...context, runId: 22, payload: { ...context.payload, inputs: { revision } } }, checks, now);
  check.status = "in_progress";
  assert.equal((await planReticle(github)).status.check.id, 22);
  check.status = "completed";
  assert.equal((await planReticle(github)).status.state, "unassigned");
  f.events.push({ ...claim, updated_at: new Date(now).toISOString() });
  f.issue.comments++;
  await reconcileReticle(github, context, now);
  assert.equal(requests.length, 1);
  f.events.push({ ...claim, user: maintainer, body: "Assigned to you. Say in the PR that you saw the test fail." });
  f.issue.comments++;
  f.assign();
  f.issue.labels = [];
  await reconcileReticle(github, context, now);
  assert.deepEqual(requests[1].inputs, { revision, candidate: String(candidate), assignment: String(assignment.id) });
  assert.equal(requests[1].workflow_id, workflow);
  const agent = f.record(33, title, workflow);
  const dispatch = { ...context, payload: { ...context.payload, inputs: requests[1].inputs } };
  await verifyReticleDispatch(github, dispatch, workflow, now);
  await assert.rejects(verifyReticleDispatch(github, { ...dispatch, actor: owner.login }, workflow, now), /trusted/);
  await assert.rejects(verifyReticleDispatch(github, { ...dispatch, runId: 34 }, workflow, now), /already used/);
  for (const change of [{ candidate: "999" }, { assignment: "1" }, { revision: "a".repeat(40) }]) {
    await assert.rejects(verifyReticleDispatch(github, {
      ...dispatch, payload: { ...dispatch.payload, inputs: { ...dispatch.payload.inputs, ...change } }
    }, workflow, now), /assignment|eligibility/);
  }
  agent.status = "in_progress";
  f.issue.updated_at = new Date(now).toISOString();
  await reconcileReticle(github, context, now);
  assert.equal(requests.length, 2);
  agent.status = "completed";
  await reconcileReticle(github, context, now);
  assert.deepEqual(requests[2].inputs, { revision, source: "33" });
  const proof = f.record(44, `Reticle validation 33 at ${revision}`);
  proof.conclusion = "failure";
  assert.equal((await planReticle(github)).status.state, "validation-failed");
  proof.conclusion = "success";
  assert.equal((await planReticle(github)).status.state, "review");
  await reconcileReticle(github, context, now);
  assert.equal(requests.length, 3);
});

test("a claim, a reply or a legacy owner command never substitutes for the actual assignment", async () => {
  const f = fixture();
  f.baseline();
  f.comments.push({ ...claim, id: 101, body: `/factory build-reticle ${candidate}` });
  f.events.push(claim, { ...claim, user: maintainer, body: "Assigned to you." });
  f.issue.comments = 2;
  await reconcileReticle(f.github, context, now);
  assert.equal((await planReticle(f.github)).status.state, "unassigned");
  f.assign();
  await reconcileReticle(f.github, { ...context, eventName: "issue_comment", actor: owner.login,
    payload: { action: "created", issue: f.item, comment: f.comments[0] } }, now);
  assert.deepEqual(f.requests, []);
});

test("a withdrawn, self, ambiguous or unverified assignment stops at both dispatch and the paid queue", async () => {
  for (const change of [
    (f) => { f.issue.assignees = []; },
    (f) => { f.issue.assignees = [maintainer]; },
    (f) => { f.events.length = 0; },
    (f) => { f.events.push({ ...assignment, event: "unassigned" }); },
    (f) => { f.events.push({ ...assignment, actor: owner }); },
    (f) => { f.events[0] = { ...assignment, assignee: maintainer }; },
    (f) => { f.events[0] = { ...assignment, actor: bot }; },
    (f) => { f.events[0] = { ...assignment, actor: null }; },
    (f) => { f.events[0] = { ...assignment, id: undefined }; },
    (f) => { f.events[0] = { ...assignment, performed_via_github_app: { id: 1 } }; },
    (f) => { f.github.rest.issues.listEventsForTimeline = () => ({ data: f.events, headers: { link: 'next; rel="next"' } }); }
  ]) {
    const f = fixture();
    f.baseline();
    f.assign();
    const { request } = await planReticle(f.github, { now });
    change(f);
    await reconcileReticle(f.github, context, now);
    assert.deepEqual(f.requests, [], String(change));
    await assert.rejects(verifyReticleDispatch(f.github, {
      ...context, payload: { ...context.payload, inputs: request.inputs }
    }, workflow, now), /eligibility|assignment/);
  }
});

test("an assignment survives a budget hold without expiring, but later reassignments do not fund repeat runs", async () => {
  const f = fixture();
  f.baseline();
  f.assign();
  f.ledger.budget.complete = false;
  await reconcileReticle(f.github, context, now);
  assert.equal(f.requests.length, 0);
  const later = now + 4 * 3_600_000;
  f.ledger.generatedAt = new Date(later).toISOString();
  f.ledger.budget.complete = true;
  await reconcileReticle(f.github, context, later);
  assert.equal(f.requests.length, 1);
  f.record(33, title, workflow).conclusion = "failure";
  f.events.push({ ...assignment, event: "unassigned" }, { ...assignment, id: assignment.id + 2 });
  await reconcileReticle(f.github, context, later);
  assert.equal(f.requests.length, 1);
});

test("a held project, duplicate work, tool failure or incomplete ledger cannot buy an agent run", async () => {
  for (const change of [
    (f) => { f.item.labels.pop(); }, (f) => { f.item.user = bot; }, (f) => { f.fork.parent.full_name = "other/reticle"; },
    (f) => { f.github.rest.repos.getBranch = () => ({ data: { commit: { sha: "d".repeat(40) } } }); },
    (f) => { f.issue.assignees.push({ login: "other" }); }, (f) => { f.issue.state = "closed"; },
    (f) => { f.issue.body = "I will work on this."; },
    (f) => { f.issue.comments++; }, (f) => { f.issue.labels.push({ name: "blocked" }); },
    (f) => { f.events.push({ event: "cross-referenced", source: { issue: { pull_request: {} } } }); },
    (f) => { f.events.push({ ...claim, user: { login: "other" } }); f.issue.comments++; },
    (f) => { f.events.push({ ...claim, user: maintainer, body: "I will work on this." }); f.issue.comments++; },
    (f) => { f.duplicates.incomplete_results = true; }, (f) => { f.duplicates.total_count = 1; },
    (f) => { f.ledger.budget.complete = false; }, (f) => { f.ledger.projects[0].runs.push({ status: "in_progress" }); },
    (f) => { f.ledger.budget.knownCredits = 10000; }, (f) => { f.jobs.at(-1).steps = []; },
    (f) => { f.record(33, title, workflow).conclusion = "failure"; }
  ]) {
    const f = fixture();
    f.baseline();
    f.assign();
    change(f);
    await reconcileReticle(f.github, context, now);
    assert.deepEqual(f.requests, [], String(change));
  }
});

test("a new untriaged issue can surface as a lead but its text cannot reach telemetry or authorize a run", async () => {
  const f = fixture();
  f.baseline();
  const recent = { ...f.issue, number: 3001, title: "Incorrect result DO_NOT_COPY", labels: [], body: "DO_NOT_COPY" };
  f.recent.push(recent, { ...recent, number: 3002, body: "I'd like to work on this." },
    { ...recent, number: 3003, pull_request: {} }, { ...recent, number: 3004, body: "I will work on this." });
  const status = await reticleSnapshot(f.github);
  assert.deepEqual(status.discovery.leads, [{ number: 3001, invited: false }]);
  assert.equal(status.state, "unassigned");
  assert.doesNotMatch(JSON.stringify(status), /DO_NOT_COPY/);
  assert.equal(f.requests.length, 0);
});

test("the Reticle gate distinguishes genuine red and green from a broken runner, a different test, or a skip", () => {
  const file = "engine/src/question/values.test.ts";
  const report = (status, message) => ({
    success: status === "passed", numTotalTests: 1, numFailedTests: status === "failed" ? 1 : 0,
    testResults: [{ name: `/fork/${file}`, assertionResults: [{ status, failureMessages: message ? [message] : [] }] }]
  });
  assert.equal(verifyVitest(report("failed", "AssertionError: expected right"), file, true, 1).failed, 1);
  assert.equal(verifyVitest(report("passed"), file, false, 0).passed, 1);
  assert.throws(() => verifyVitest(report("failed", "Import failed"), file, true, 1));
  assert.throws(() => verifyVitest(report("passed"), file, true, 0));
  assert.throws(() => verifyVitest(report("passed"), "other.test.ts", false, 0));
  assert.throws(() => verifyVitest(report("skipped"), file, false, 0));
});
