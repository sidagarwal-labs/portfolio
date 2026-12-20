import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { projectCatalog } from "../factory-projects.mjs";
import { planReticle, publishReticleFork, reconcileReticle, reticleSnapshot, verifyReticleDispatch } from "../factory-reticle.mjs";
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
const claim = { id: 201, user: owner, event: "commented", created_at: stamp, updated_at: stamp, body: "I'd like to work on this." };
const title = `Reticle repair for ${candidate} at ${revision}`;
const digest = "e".repeat(64);
const tree = "d".repeat(40);
const artifact = `reticle-candidate-${digest}-${tree}`;
const context = { eventName: "workflow_dispatch", actor: bot.login, ref: "refs/heads/main", runId: 33, payload: { repository: controller } };

function fixture() {
  const item = {
    user: owner, number: ticket, state: "open",
    labels: ["software-factory", "factory-project:reticle", "factory-pilot-approved"].map((name) => ({ name }))
  };
  const fork = { full_name: project.repository, parent: { full_name: project.upstream }, fork: true, archived: false, private: false, default_branch: "main" };
  const issue = { number: candidate, title: "Live values", state: "open", labels: [{ name: "help wanted" }], assignees: [], comments: 0, updated_at: stamp, body: "" };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion", "publish", "verify"].map((name) => ({
    name, status: "completed", head_sha: "c".repeat(40), run_attempt: 1, conclusion: "success",
    steps: ["Verify the pinned fork", "Retain reviewed fork patch", "Verify the staged correction", "Create the signed-off fork branch"].map((step) => ({ name: step, conclusion: "success" }))
  }));
  const ledger = {
    repository: controller.full_name, version: 1, generatedAt: stamp, policy: { recurring: true, dailyLimit: 10000 },
    budget: { complete: true, state: "below-limit", knownCredits: 220 },
    projects: catalog.projects.map(({ id }) => ({ id, runs: [], policy: { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30 } }))
  };
  const events = [], comments = [], requests = [], runs = [], recent = [];
  const duplicates = { incomplete_results: false, total_count: 0 };
  const issues = {
    listForRepo: () => ({ data: recent }), listComments() {},
    get: () => ({ data: issue }), listEventsForTimeline: () => ({ data: events, headers: {} })
  };
  const actions = {
    listWorkflowRuns() {}, listJobsForWorkflowRun: () => ({ data: { jobs, total_count: jobs.length } }),
    listWorkflowRunArtifacts: () => ({ data: { total_count: 1, artifacts: [{ name: artifact, expired: false }] } }),
    createWorkflowDispatch: (args) => requests.push(args)
  };
  const github = {
    rest: {
      issues, actions, search: { issuesAndPullRequests: () => ({ data: duplicates }) },
      repos: { get: () => ({ data: fork }), getBranch: () => ({ data: { commit: { sha: revision, commit: { tree: { sha: "f".repeat(40) } } } } }),
        getContent: ({ path }) => path === "status.json" ? { data: { content: Buffer.from(JSON.stringify(ledger)).toString("base64") } }
          : { data: { type: "file", sha: "a".repeat(40) } } }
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
  f.events.push({ ...claim, id: 202, user: maintainer, body: "Assigned to you. Say in the PR that you saw the test fail." });
  f.issue.comments++;
  f.assign();
  f.issue.labels = [];
  await reconcileReticle(github, context, now);
  const { feedback } = requests[1].inputs;
  assert.deepEqual(requests[1].inputs, { revision, candidate: String(candidate), assignment: String(assignment.id), feedback });
  assert.equal(requests[1].workflow_id, workflow);
  const agent = f.record(33, `${title} / ${feedback}`, workflow);
  const dispatch = { ...context, payload: { ...context.payload, inputs: requests[1].inputs } };
  const { brief } = await verifyReticleDispatch(github, dispatch, workflow, now);
  assert.equal(createHash("sha256").update(JSON.stringify(brief)).digest("hex"), feedback);
  assert.deepEqual(brief.comments.map((c) => c.role), ["contributor", "assigner"]);
  assert.match(brief.comments[1].body, /saw the test fail/);
  assert.doesNotMatch(JSON.stringify(await reticleSnapshot(github)), /saw the test fail/);
  await assert.rejects(verifyReticleDispatch(github, { ...dispatch, actor: owner.login }, workflow, now), /trusted/);
  await assert.rejects(verifyReticleDispatch(github, { ...dispatch, runId: 34 }, workflow, now), /already used/);
  for (const change of [{ candidate: "999" }, { assignment: "1" }, { revision: "a".repeat(40) }, { feedback: digest }]) {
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
  assert.deepEqual(requests[2].inputs, { revision, source: "33", artifact });
  const proof = f.record(44, `Reticle validation 33 at ${revision}`);
  proof.conclusion = "failure";
  assert.equal((await planReticle(github)).status.state, "validation-failed");
  proof.conclusion = "success";
  assert.equal((await planReticle(github)).status.state, "review");
  await reconcileReticle(github, context, now);
  assert.equal(requests.length, 3);
});

test("changed ticket guidance, contributor rules or incomplete evidence stop work without authorizing another spend", async () => {
  const f = fixture();
  f.baseline();
  f.assign();
  const { request } = await planReticle(f.github, { now });
  f.record(33, `${title} / ${request.inputs.feedback}`, workflow);
  f.issue.comments++;
  f.events.push({ ...claim, user: maintainer, body: "Also test an empty input." });
  await assert.rejects(verifyReticleDispatch(f.github, { ...context, payload: { ...context.payload, inputs: request.inputs } }, workflow, now));
  assert.equal((await planReticle(f.github, { now })).status.state, "feedback-changed");
  await reconcileReticle(f.github, context, now, true);
  assert.deepEqual(f.requests, []);
  f.issue.body = "x".repeat(25 * 1024);
  assert.equal((await planReticle(f.github)).status.state, "incomplete");
  f.issue.body = "";
  f.github.rest.repos.getContent = ({ owner }) => ({ data: { type: "file", sha: owner } });
  assert.equal((await planReticle(f.github)).status.state, "rules-changed");
});

async function reviewed() {
  const f = fixture();
  f.baseline();
  f.assign();
  const { request } = await planReticle(f.github, { now });
  f.record(33, `${title} / ${request.inputs.feedback}`, workflow);
  f.record(44, `Reticle validation 33 at ${revision}`);
  const time = new Date(now - 20_000).toISOString();
  const signoff = {
    id: 55, user: { ...owner, id: 81 }, author_association: "OWNER", created_at: time, updated_at: time,
    body: `/factory publish-reticle 44 ${digest}\nSigned-off-by: Test Owner <81+sidagarwal-labs@users.noreply.github.com>`
  };
  return { ...f, signoff };
}

test("only an unedited personal sign-off after validation authorizes one exact fork publication", async () => {
  const { github, requests, comments, signoff, record } = await reviewed();
  for (const change of [
    { user: maintainer }, { updated_at: stamp }, { created_at: stamp, updated_at: stamp }, { performed_via_github_app: { id: 7 } },
    { body: signoff.body.split("\n")[0] }, { body: signoff.body.replace("44", "45") },
    { body: signoff.body.replace(digest, "a".repeat(64)) }, { body: signoff.body.replace("81+", "99+") }
  ]) {
    comments.push({ ...signoff, ...change });
    assert.equal((await planReticle(github, { now })).request, undefined);
    comments.pop();
  }
  comments.push(signoff);
  await reconcileReticle(github, context, now);
  await reconcileReticle(github, { ...context, actor: owner.login }, now, true);
  assert.deepEqual(requests, []);
  await reconcileReticle(github, context, now, true);
  assert.deepEqual(requests[0].inputs, { revision, source: "33", validation: "44", approval: "55", artifact });
  const push = record(66, `Reticle fork push 44 at ${revision}`);
  const verify = () => verifyReticleDispatch(github, {
    ...context, runId: 66, payload: { ...context.payload, inputs: requests[0].inputs }
  }, checks, now);
  const { publication } = await verify();
  assert.equal(publication.signoff.trailer, signoff.body.split("\n")[1]);
  comments.length = 0;
  await assert.rejects(verify(), /eligibility/);
  push.conclusion = "failure";
  assert.equal((await planReticle(github, { now })).status.state, "publish-failed");
  push.conclusion = "success";
  assert.equal((await planReticle(github, { now })).status.state, "published");
  await reconcileReticle(github, context, now, true);
  assert.equal(requests.length, 1);
});

test("fork writes use exactly the reviewed tree, owner trailer, one pinned parent and a new non-main ref", async () => {
  const { github, comments, signoff } = await reviewed();
  comments.push(signoff);
  const { publication } = await planReticle(github, { now });
  const files = [{ path: "core/src/value.ts", sha: "b".repeat(40), content: "Y29kZQ==" }];
  const calls = [];
  let currentTree = "0".repeat(40);
  github.rest.users = { getAuthenticated: () => ({ data: signoff.user }) };
  github.rest.git = {
    listMatchingRefs: () => ({ data: [] }),
    createBlob: (args) => { calls.push(args); return { data: { sha: files[0].sha } }; },
    createTree: (args) => { calls.push(args); return { data: { sha: currentTree } }; },
    createCommit: (args) => {
      calls.push(args);
      return { data: { sha: "c".repeat(40), parents: [{ sha: revision }], tree: { sha: tree }, message: args.message } };
    },
    createRef: (args) => { calls.push(args); return { data: { ref: args.ref, object: { sha: args.sha } } }; }
  };
  const publish = () => publishReticleFork(github, publication, files);
  await assert.rejects(publish(), /tree/);
  assert.equal(calls.length, 2);
  calls.length = 0;
  currentTree = tree;
  await publish();
  assert.ok(calls.every(({ owner: account, repo }) => account === owner.login && repo === "reticle"));
  assert.deepEqual(calls[2].parents, [revision]);
  assert.ok(calls[2].message.includes(publication.signoff.trailer));
  assert.equal(calls[3].ref, "refs/heads/factory/reticle-2271-44");
  github.rest.git.listMatchingRefs = () => ({ data: [{ ref: calls[3].ref }] });
  await assert.rejects(publish(), /existing/);
  github.rest.users.getAuthenticated = () => ({ data: maintainer });
  await assert.rejects(publish(), /publisher/);
  assert.equal(calls.length, 4);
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
  f.ledger.budget.knownCredits = 9400.01;
  await reconcileReticle(f.github, context, later);
  assert.equal(f.requests.length, 0, "a below-limit ledger is not enough to fund the team");
  f.ledger.budget.knownCredits = 9400;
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
