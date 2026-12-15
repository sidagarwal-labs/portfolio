import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryTarget, deliverPortfolio } from "../factory-delivery.mjs";
import { verifySpecialists } from "../factory-delivery-evidence.mjs";
import { checkNewDraft, admitPortfolio, requestMissedSlot } from "../factory-cycle.mjs";
import { repairStatus, reviewFeedback } from "../factory-repair.mjs";

const name = "sidagarwal-labs/portfolio";
const bot = "github-actions[bot]";
const base = "a".repeat(40);
const head = "b".repeat(40);
const merged = "c".repeat(40);
const tree = "d".repeat(40);
const context = {
  actor: bot, ref: "refs/heads/main", sha: base, runId: 33, eventName: "workflow_dispatch",
  payload: { repository: { full_name: name }, inputs: { factory_pr: "21", factory_head: head, factory_run: "19" } }
};
const target = deliveryTarget(context);

function fixture() {
  const calls = [];
  const pr = {
    number: 21, node_id: "PR_21", user: { login: bot }, labels: [{ name: "software-factory" }],
    head: { ref: "factory/fix", repo: { full_name: name }, sha: head },
    base: { ref: "main", repo: { full_name: name }, sha: base },
    state: "open", draft: true, title: "[factory] Repair", commits: 1, created_at: "2026-12-14T12:12:00Z"
  };
  const source = {
    id: target.source, display_title: "Portfolio software factory",
    path: ".github/workflows/portfolio-factory.lock.yml", repository: { full_name: name }, head_repository: { full_name: name },
    head_sha: base, head_branch: "main", event: "workflow_dispatch", actor: { login: bot }, run_attempt: 1,
    created_at: "2026-12-14T12:00:00Z", updated_at: "2026-12-14T12:14:00Z", status: "completed", conclusion: "success"
  };
  const steps = [
    "Verify the factory draft from trusted main", "Check out the exact draft merge without write credentials",
    "Load the factory guard from the trusted base", "Test GitHub proxy", "Test data scripts",
    "Independently reproduce new factory regressions on unfixed source", "Build and test portfolio",
    "Verify actual factory regression execution", "Upload factory baseline evidence"
  ].map((step) => ({ name: step, conclusion: "success" }));
  const jobs = (names) => names.map((job) => ({ name: job, head_sha: base, run_attempt: 1, status: "completed", conclusion: "success", steps }));
  const origin = jobs(["queue", "agent", "detection", "safe_outputs", "conclusion"]);
  const ci = jobs(["test", "attest"]);
  const decision = {
    headRefOid: head, baseRefOid: base, reviewDecision: null, mergeStateStatus: "CLEAN", mergeable: "MERGEABLE",
    reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } }, reviewRequests: { totalCount: 0 }
  };
  const review = { commit_sha: head, status: "completed", has_any_findings: false, has_unresolved_findings: false };
  const app = { login: "chatgpt-codex-connector[bot]", type: "Bot" };
  const main = { commit: { sha: base }, protected: false };
  const checks = [{ name: "test", status: "completed", conclusion: "success" }];
  const statuses = [];
  const reviews = [];
  const github = {
    rest: {
      actions: {
        getWorkflowRun: ({ run_id }) => { assert.equal(run_id, target.source); return { data: source }; },
        listJobsForWorkflowRun: ({ run_id }) => {
          const jobs = run_id === target.validation ? ci : origin;
          return { data: { jobs, total_count: jobs.length } };
        },
        createWorkflowDispatch: (options) => calls.push(["deploy", options]),
        listWorkflowRuns: () => ({ data: { workflow_runs: [
          { id: 51, actor: { login: bot }, head_sha: base, status: "completed", conclusion: "success" },
          { id: 52, actor: { login: bot }, head_sha: merged, status: "completed", conclusion: "success" }
        ] } })
      },
      pulls: { get: () => ({ data: pr }), listReviews() {} },
      git: {
        getCommit: () => ({ data: { sha: head, parents: [{ sha: base }], tree: { sha: tree } } }),
        createCommit: (options) => {
          calls.push(["prepare", options]);
          return { data: { sha: merged, parents: options.parents.map((sha) => ({ sha })), tree: { sha: options.tree } } };
        }
      },
      issues: { listComments() {} },
      repos: {
        get: () => ({ data: { full_name: name, default_branch: "main", allow_merge_commit: true, node_id: "repo" } }),
        getBranch: () => ({ data: main }),
        getCombinedStatusForRef: () => ({ data: { statuses, total_count: statuses.length } })
      },
      checks: { listForRef: () => ({ data: { check_runs: checks, total_count: checks.length } }) }
    },
    paginate: (method) => method === github.rest.pulls.listReviews ? reviews : [{
      user: app, performed_via_github_app: { slug: "chatgpt-codex-connector" },
      body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: review })} -->`
    }],
    graphql: (query, params) => {
      if (query.includes("updateRefs(")) {
        const [candidate, primary] = params.input.refUpdates;
        if (candidate.beforeOid !== pr.head.sha || primary.beforeOid !== main.commit.sha) throw new Error("Stale ref");
        calls.push(["merge", params.input]);
        main.commit.sha = primary.afterOid;
        pr.merged = true;
        return { updateRefs: { clientMutationId: params.input.clientMutationId } };
      }
      if (query.startsWith("mutation")) {
        assert.equal(params.id, pr.node_id);
        calls.push(["ready"]);
        pr.draft = false;
        return;
      }
      return { repository: { pullRequest: decision } };
    }
  };
  return { github, calls, pr, source, steps, origin, ci, decision, review, app, main, checks, statuses, reviews };
}

test("only trusted main bot dispatches can reach automatic delivery", () => {
  for (const change of [{ actor: "sidagarwal-labs" }, { ref: "refs/heads/topic" }, { eventName: "pull_request" },
    { payload: { ...context.payload, inputs: { ...context.payload.inputs, factory_run: "" } } },
    { payload: { ...context.payload, repository: { full_name: "sidagarwal-labs/typescript-sdk" } } }]) {
    assert.throws(() => deliveryTarget({ ...context, ...change }), /trusted Portfolio/);
  }
});

test("a coordinator claim, a different digest or a revise verdict never counts as independent approval", async () => {
  const digest = "a".repeat(64);
  const session = (verdict) => {
    const events = [];
    for (const agentId of ["factory-test-author", "factory-builder", "factory-reviewer"]) {
      const data = { agentName: agentId, toolCallId: agentId };
      events.push({ type: "subagent.started", data, agentId });
      if (agentId === "factory-reviewer") events.push({ type: "assistant.message", agentId, data: { content: verdict } });
      events.push({ type: "subagent.completed", data, agentId });
    }
    events.push({ type: "assistant.message", data: { content: `FACTORY_REVIEW APPROVE ${digest}` } }, { type: "session.shutdown" });
    return events;
  };
  for (const verdict of ["", `FACTORY_REVIEW REVISE ${digest}`, `FACTORY_REVIEW BLOCKED ${digest}`,
    `FACTORY_REVIEW APPROVE ${"b".repeat(64)}`, `FACTORY_REVIEW APPROVE ${digest}\nexcept one issue`]) {
    await assert.rejects(verifySpecialists(session(verdict), digest));
  }
  const approved = session(`FACTORY_REVIEW APPROVE ${digest}`);
  await assert.rejects(verifySpecialists(approved.slice(2), digest));
  await assert.rejects(verifySpecialists([...approved, { type: "abort" }], digest));
  const revise = session(`FACTORY_REVIEW REVISE ${"b".repeat(64)}`).slice(4, 7).map((event) => ({ ...event, agentId: "earlier-review" }));
  await assert.rejects(verifySpecialists([...approved.slice(0, 4), ...revise, ...approved.slice(4)], digest), /Incomplete/);
  const fix = approved.slice(2, 4).map((event) => ({ ...event, agentId: "followup" }));
  await verifySpecialists([...approved.slice(0, 4), ...revise, ...fix, ...approved.slice(4)], digest);
});

test("verified controller promotes once, waits for review, makes a pinned regular merge and verifies the matching deployment", async () => {
  const { github, calls, review, checks } = fixture();
  review.status = "in_progress";
  checks.push({ name: "deliver", app: { slug: "github-actions" }, status: "completed", conclusion: "skipped" });
  const result = await deliverPortfolio(github, target, () => { review.status = "completed"; });
  assert.deepEqual(calls.map(([name]) => name), ["ready", "prepare", "merge", "deploy"]);
  assert.deepEqual(calls[1][1].parents, [base, head]);
  assert.equal(calls[1][1].tree, tree);
  assert.deepEqual(calls[2][1].refUpdates, [
    { name: "refs/heads/factory/fix", beforeOid: head, afterOid: head, force: false },
    { name: "refs/heads/main", beforeOid: base, afterOid: merged, force: false }
  ]);
  assert.deepEqual(calls[3][1].inputs, { factory_merge: merged });
  assert.deepEqual(result, { merge: merged, deployment: 52 });
});

test("untrusted or altered provenance and missing validation stop before even marking ready", async () => {
  for (const change of [
    ({ source }) => { source.conclusion = "failure"; }, ({ source }) => { source.run_attempt = 2; },
    ({ source }) => { source.path = ".github/workflows/mcp-sdk-factory.lock.yml"; },
    ({ source }) => { source.actor.login = "sidagarwal-labs"; }, ({ source }) => { source.head_sha = merged; },
    ({ source }) => { delete source.display_title; },
    ({ pr }) => { pr.user.login = "other"; }, ({ pr }) => { pr.head.repo.full_name = "other/portfolio"; },
    ({ pr }) => { pr.labels.push({ name: "factory-hold" }); }, ({ pr }) => { pr.commits++; },
    ({ pr }) => { pr.base.ref = "dev"; }, ({ pr }) => { pr.head.sha = merged; },
    ({ steps }) => { steps[5].conclusion = "skipped"; }, ({ origin }) => { origin[2].conclusion = "failure"; },
    ({ ci }) => { ci.pop(); }, ({ ci }) => { ci[0].conclusion = "failure"; }
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(deliverPortfolio(f.github, target, () => {}));
    assert.deepEqual(f.calls, []);
  }
});

function returnedProposal(draft = true) {
  const f = fixture();
  const { github, source, pr, ci, app, calls } = f;
  const now = Date.parse("2026-12-14T13:05:00Z");
  const revision = "e".repeat(40);
  const publication = (id) => `<!-- gh-aw-execution: ${JSON.stringify({
    repository: name, aw_workflow_id: "portfolio-factory", run_id: String(id), run_attempt: "1"
  })} -->`;
  const prior = {
    ...pr, number: 10, node_id: "PR_10", draft, body: publication(3), created_at: "2026-12-14T06:35:00Z",
    head: { ...pr.head, sha: revision, ref: "factory/previous" }, labels: [{ name: "software-factory" }], pull_request: {}
  };
  const initial = { ...source, id: 3, created_at: "2026-12-14T06:30:00Z", updated_at: "2026-12-14T06:40:00Z" };
  const check = {
    ...initial, id: 4, path: ".github/workflows/test-portfolio.yml", conclusion: "failure",
    display_title: `Validate factory draft 10 at ${revision}`, created_at: "2026-12-14T06:41:00Z"
  };
  const previous = structuredClone(ci);
  if (draft) {
    previous[0].conclusion = "failure";
    previous[0].steps = previous[0].steps.filter((s) => s.name !== "Verify actual factory regression execution");
    previous[0].steps[6] = { name: "Build and test portfolio", conclusion: "failure" };
    previous[1].steps = [{ name: "Verify candidate assertion failures", conclusion: "success" }];
  } else previous.push({ ...previous[1], name: "deliver", conclusion: "failure" });
  const rejection = { commit_sha: revision, status: "completed", has_any_findings: true, has_unresolved_findings: true };
  const comments = draft ? [] : [{ user: app, performed_via_github_app: { slug: "chatgpt-codex-connector" },
    body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: rejection })} -->` }];
  const inline = draft ? [] : [{ user: app, commit_id: revision, path: "src/app.ts", line: 7, body: "Counterexample" }];
  const reviews = [];
  const queue = [prior];
  const runs = [initial];
  const checks = [check];
  const dispatches = [];
  const ledger = {
    version: 1, repository: name, generatedAt: new Date(now).toISOString(), policy: { recurring: true, dailyLimit: 10000 },
    budget: { state: "below-limit", complete: true, knownCredits: 90 },
    projects: ["portfolio", "reticle", "mcp-typescript-sdk"].map((id) => ({ id, runs: [] }))
  };
  const { pulls, issues, git, actions, repos } = github.rest;
  const get = pulls.get, paginate = github.paginate, jobs = actions.listJobsForWorkflowRun;
  const list = actions.listWorkflowRuns, dispatch = actions.createWorkflowDispatch;
  const commit = git.getCommit, graphql = github.graphql;
  issues.listForRepo = () => {};
  pulls.listReviewComments = () => {};
  pulls.get = (args) => args.pull_number === prior.number ? { data: prior } : get(args);
  github.paginate = (method, params) => {
    if (method === issues.listForRepo) return queue;
    if (params.pull_number === prior.number || params.issue_number === prior.number) {
      if (method === issues.listComments) return comments;
      if (method === pulls.listReviewComments) return inline;
      if (method === pulls.listReviews) return reviews;
      throw new Error("Unexpected parent lookup");
    }
    return paginate(method, params);
  };
  git.getCommit = (args) => args.commit_sha === revision
    ? { data: { sha: revision, parents: [{ sha: base }] } } : commit(args);
  repos.getContent = () => ({ data: { content: Buffer.from(JSON.stringify(ledger)).toString("base64") } });
  actions.listJobsForWorkflowRun = (args) => args.run_id === 4
    ? { data: { total_count: previous.length, jobs: previous } } : jobs(args);
  actions.listWorkflowRuns = (args) => {
    if (args.workflow_id === "deploy.yml") return list(args);
    const since = Date.parse(args.created.slice(2));
    const matching = (args.workflow_id === "test-portfolio.yml" ? checks : runs).filter((r) => Date.parse(r.created_at) >= since);
    return { data: { workflow_runs: matching, total_count: matching.length } };
  };
  actions.createWorkflowDispatch = (args) => args.workflow_id === "deploy.yml" ? dispatch(args) : dispatches.push(args);
  issues.createComment = (args) => calls.push(["comment", args]);
  pulls.update = (args) => calls.push(["close", args]);
  github.graphql = (query, params) => {
    if (query.includes("updateRefs(")) {
      const [candidate, parent, main] = params.input.refUpdates;
      assert.deepEqual(parent, { name: "refs/heads/factory/previous", beforeOid: revision, afterOid: revision, force: false });
      prior.base = { ...prior.base, sha: merged };
      return graphql(query, { input: { ...params.input, refUpdates: [candidate, main] } });
    }
    return graphql(query, params);
  };
  const key = `${draft ? "ci" : "review"}-10-3-4-${revision}`;
  const start = () => {
    source.display_title = `Portfolio repair ${key}`;
    source.created_at = "2026-12-14T12:55:00Z";
    source.updated_at = "2026-12-14T13:14:00Z";
    pr.created_at = "2026-12-14T13:12:00Z";
    pr.body = `Supersedes #10\nhttps://github.com/${name}/actions/runs/19\n${publication(19)}`;
    runs.push(source);
  };
  return { ...f, now, key, prior, initial, check, previous, comments, inline, reviews, queue, runs, checks, dispatches, ledger, start };
}

test("a red draft or exact review finding goes back once, then a new head must pass its own evaluation before superseding", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-14T13:30:00Z"));
  for (const draft of [true, false]) {
    const f = returnedProposal(draft);
    const { github, now, dispatches, source, queue, pr, calls, key } = f;
    const status = { reason: draft ? "ci" : "review", evaluation: 4 };
    assert.deepEqual(await repairStatus(github, queue, now), { ...status, state: "queued" });
    await requestMissedSlot(github, now, true);
    assert.deepEqual(dispatches[0].inputs, { mode: "investigate", publish: "true", repair: key });
    f.start();
    const ctx = { ...context, runId: source.id };
    const options = { mode: "investigate", issue: "", publish: true, repair: key, autoMerge: true };
    const admission = await admitPortfolio(github, ctx, options, now);
    assert.equal(admission.allow, true);
    if (!draft) assert.equal((await reviewFeedback(github, admission.repair))[0].finding, "Counterexample");
    await assert.rejects(admitPortfolio(github, { ...ctx, actor: "owner" }, options, now), /controller/);
    await assert.rejects(admitPortfolio(github, ctx, { ...options, repair: `${key}0` }, now), /stale/);
    await assert.rejects(admitPortfolio(github, ctx, { ...options, autoMerge: false }, now), /controller/);
    await requestMissedSlot(github, now, true);
    assert.equal(dispatches.length, 1);
    queue.push({ ...pr, pull_request: {} });
    assert.deepEqual(await repairStatus(github, queue, now), { ...status, state: "proposed", attempt: source.id });
    await checkNewDraft(github, source, [pr]);
    assert.deepEqual(dispatches[1].inputs, context.payload.inputs);
    f.checks.push({ ...f.check, id: target.validation, created_at: source.updated_at, display_title: `Validate factory draft 21 at ${head}` });
    await checkNewDraft(github, source, [pr]);
    assert.equal(dispatches.length, 2);
    assert.deepEqual(await repairStatus(github, queue, now), { ...status, state: "stopped", attempt: source.id });
    f.checks[1].status = "in_progress";
    f.checks[1].conclusion = null;
    await deliverPortfolio(github, target, () => {});
    assert.deepEqual(calls.map(([action]) => action), ["ready", "prepare", "merge", "deploy", "comment", "close"]);
    assert.equal(calls.at(-1)[1].pull_number, 10);
  }
});

test("holds, infrastructure failures, manual origins, old reviews and spent returns do not start paid repairs", async () => {
  for (const change of [
    (f) => { f.prior.user = { login: "owner" }; }, (f) => { f.prior.labels.push({ name: "hold" }); },
    (f) => { f.prior.base = { ...f.prior.base, sha: merged }; }, (f) => { f.prior.head.sha = merged; },
    (f) => { f.prior.head.repo = { full_name: "other/portfolio" }; }, (f) => { f.queue.push({ number: 20, labels: [] }); },
    (f) => { f.initial.actor = { login: "owner" }; }, (f) => { f.initial.display_title = "Portfolio repair older"; },
    (f) => { f.check.run_attempt = 2; }, (f) => { f.check.actor = { login: "owner" }; }, (f) => { f.check.head_sha = head; },
    (f) => { f.previous[0].steps[5].conclusion = "failure"; }, (f) => { f.previous[1].conclusion = "skipped"; },
    (f) => { f.previous[1].steps[0].conclusion = "failure"; }, (f) => { f.previous[0].steps[6].conclusion = "cancelled"; },
    (f) => { f.reviews.push({ user: { type: "User" }, state: "CHANGES_REQUESTED" }); },
    (f) => { f.comments.push({ user: { type: "User" } }); }, (f) => { f.ledger.budget.complete = false; },
    (f) => { f.ledger.budget.knownCredits = 10000; }, (f) => { f.ledger.policy.recurring = false; },
    (f) => { f.ledger.projects[1].runs = [{ status: "queued" }]; },
    (f) => { f.start(); f.source.created_at = "2026-12-14T08:25:00Z"; f.source.conclusion = "failure"; }
  ]) {
    const f = returnedProposal();
    change(f);
    await requestMissedSlot(f.github, f.now, true);
    assert.deepEqual(f.dispatches, [], String(change));
  }
  const f = returnedProposal(false);
  await requestMissedSlot(f.github, f.now, false);
  f.comments[0].body = f.comments[0].body.replace(f.prior.head.sha, head);
  await requestMissedSlot(f.github, f.now, true);
  assert.deepEqual(f.dispatches, []);
});

test("a human hold added during replacement evaluation stops publication and leaves both PRs open", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-14T13:30:00Z"));
  const f = returnedProposal();
  f.start();
  f.review.status = "in_progress";
  await assert.rejects(deliverPortfolio(f.github, target, () => {
    f.review.status = "completed";
    f.prior.labels.push({ name: "hold" });
  }), /parent/);
  assert.deepEqual(f.calls.map(([action]) => action), ["ready", "prepare"]);
});

test("stale, missing or negative app review, pending checks and branch changes never merge", async () => {
  for (const change of [
    ({ app }) => { app.login = "someone-else"; }, ({ review }) => { review.commit_sha = base; },
    ({ review }) => { review.has_any_findings = true; }, ({ review }) => { review.has_unresolved_findings = true; },
    ({ decision }) => { decision.reviewThreads.nodes.push({ isResolved: false }); },
    ({ decision }) => { decision.reviewDecision = "REVIEW_REQUIRED"; }, ({ decision }) => { decision.headRefOid = merged; },
    ({ reviews }) => { reviews.push({ state: "CHANGES_REQUESTED" }); },
    ({ checks }) => { checks[0].conclusion = "failure"; }, ({ statuses }) => { statuses.push({ state: "pending" }); },
    ({ main }) => { main.commit.sha = merged; }, ({ main }) => { main.protected = true; }
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(deliverPortfolio(f.github, target, () => {}));
    assert.deepEqual(f.calls, [["ready"]]);
  }
});

test("a base or head movement during the merge transaction cannot publish the prepared commit", async () => {
  for (const ref of ["main", "head"]) {
    const f = fixture();
    const graphql = f.github.graphql;
    f.github.graphql = (query, params) => {
      if (query.includes("updateRefs(")) {
        if (ref === "main") f.main.commit.sha = "e".repeat(40);
        else f.pr.head.sha = "f".repeat(40);
      }
      return graphql(query, params);
    };
    await assert.rejects(deliverPortfolio(f.github, target, () => {}), /Stale ref/);
    assert.deepEqual(f.calls.map(([name]) => name), ["ready", "prepare"]);
    assert.notEqual(f.main.commit.sha, merged);
  }
});

test("never dispatch Pages for an unexpected merge, and never report a failed deployment as delivered", async () => {
  const f = fixture();
  f.github.rest.git.createCommit = () => ({ data: { sha: merged, tree: { sha: tree }, parents: [{ sha: base }] } });
  await assert.rejects(deliverPortfolio(f.github, target, () => {}), /Unexpected merge tree/);
  assert.deepEqual(f.calls, [["ready"]]);
  const failed = fixture();
  failed.github.rest.actions.listWorkflowRuns = () => ({ data: { workflow_runs: [
    { id: 34, head_sha: merged, actor: { login: bot }, status: "completed", conclusion: "failure" }
  ] } });
  await assert.rejects(deliverPortfolio(failed.github, target, () => {}), /deployment 34 failed/);
});
