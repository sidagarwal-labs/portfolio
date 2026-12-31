import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { deliveryTarget, deliverPortfolio, promotePortfolio, verifyOrigin } from "../factory-delivery.mjs";
import { verifyReassessment, verifySpecialists, verifyVisitorJourney } from "../factory-delivery-evidence.mjs";
import { checkNewDraft, admitPortfolio, reconcilePortfolio, reconcileSource, reconcileValidation, requestMissedSlot } from "../factory-cycle.mjs";
import { deliveryPlan, deliveryStep, driftReport, externalGate, followupMarker, handoffActs, publishFollowup, requestHandoff,
  validationDrift, validationGates } from "../factory-handoff.mjs";
import { agentSetupSteps, findRepair, publishedBy, repairStatus, replacementParent, reviewFeedback, transientCheck } from "../factory-repair.mjs";
import { portfolioFlow } from "../factory-flow.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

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
const preview = "9".repeat(40);
const recovery = deliveryTarget({ ...context, runId: 34, payload: { ...context.payload,
  inputs: { ...context.payload.inputs, factory_resume: "33", factory_merge: preview } } });

async function release(github, pause) {
  await promotePortfolio(github, target);
  return deliverPortfolio(github, { ...recovery, proof: { preview, tree } }, pause);
}

// How GitHub's updateRefs answers a stale beforeOid: an untyped GraphQL error.
const generic = "Something went wrong while executing your query. Please include `0000:0000` when reporting this issue.";
const staleRefs = () => Object.assign(new Error(`Request failed due to following response errors:\n - ${generic}`),
  { name: "GraphqlResponseError", errors: [{ message: generic }] });

function fixture() {
  const calls = [];
  const pr = {
    number: 21, node_id: "PR_21", user: { login: bot }, labels: [{ name: "software-factory" }],
    head: { ref: "factory/fix", repo: { full_name: name }, sha: head },
    base: { ref: "main", repo: { full_name: name }, sha: base },
    state: "open", draft: true, title: "[factory] Repair", commits: 1, created_at: "2026-12-14T12:12:00Z",
    body: `<!-- gh-aw-execution: ${JSON.stringify({
      repository: name, aw_workflow_id: "portfolio-factory", run_id: String(target.source), run_attempt: "1"
    })} -->`, mergeable: true, mergeable_state: "clean", merge_commit_sha: preview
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
  const ci = jobs(["test", "attest", "handoff"]);
  const fresh = jobs(["test", "attest"]);
  const validation = {
    ...source, id: target.validation, display_title: `Validate factory draft 21 at ${head}`,
    path: ".github/workflows/test-portfolio.yml", created_at: "2026-12-14T12:15:00Z"
  };
  const native = {
    ...validation, id: 88, event: "pull_request", head_sha: head, head_branch: pr.head.ref, run_attempt: 2,
    repository: { full_name: name, id: 1 },
    pull_requests: [{ number: 21, head: { sha: head, ref: pr.head.ref, repo: { id: 1 } }, base: { ref: "main", sha: base, repo: { id: 1 } } }]
  };
  const history = [validation];
  const decision = {
    headRefOid: head, baseRefOid: base, reviewDecision: null, mergeStateStatus: "CLEAN", mergeable: "MERGEABLE",
    potentialMergeCommit: { oid: preview, tree: { oid: tree }, parents: { nodes: [{ oid: base }, { oid: head }] } },
    closingIssuesReferences: { nodes: [], pageInfo: { hasNextPage: false } },
    reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } }, reviewRequests: { totalCount: 0 }
  };
  const review = { commit_sha: head, status: "completed", has_any_findings: false, has_unresolved_findings: false };
  const app = { login: "chatgpt-codex-connector[bot]", type: "Bot" };
  const main = { commit: { sha: base }, protected: false };
  const checks = [{ name: "test", status: "completed", conclusion: "success", app: { slug: "github-actions" } }];
  const statuses = [];
  const reviews = [];
  const comments = [];
  const activity = [];
  const owner = { login: "sidagarwal-labs", type: "User" };
  const list = (workflow_runs) => ({ data: { total_count: workflow_runs.length, workflow_runs } });
  const github = {
    rest: {
      users: { getAuthenticated: () => ({ data: owner }) },
      actions: {
        getWorkflowRun: ({ run_id }) => ({ data: run_id === target.source ? source : validation }),
        listJobsForWorkflowRun: ({ run_id }) => {
          const jobs = run_id === target.validation ? ci : run_id === recovery.validation ? fresh : run_id === native.id ? [] : origin;
          return { data: { jobs, total_count: jobs.length } };
        },
        createWorkflowDispatch: (options) => calls.push([options.workflow_id === "deploy.yml" ? "deploy" : "dispatch", options]),
        listWorkflowRuns: (args) => {
          if (args.event === "pull_request") return list([native]);
          if (args.workflow_id === "test-portfolio.yml") return list(history);
          if (args.workflow_id === "portfolio-factory.lock.yml") return list([]);
          return list([
            { id: 51, actor: { login: bot }, head_sha: base, status: "completed", conclusion: "success" },
            { id: 52, actor: { login: bot }, head_sha: merged, status: "completed", conclusion: "success" }
          ]);
        }
      },
      pulls: { get: () => ({ data: pr }), listReviews() {} },
      git: {
        getCommit: ({ commit_sha }) => commit_sha === preview
          ? { data: { sha: preview, parents: [{ sha: main.commit.sha }, { sha: head }], tree: { sha: tree } } }
          : { data: { sha: head, parents: [{ sha: base }], tree: { sha: tree } } },
        createCommit: (options) => {
          calls.push(["prepare", options]);
          return { data: { sha: merged, parents: options.parents.map((sha) => ({ sha })), tree: { sha: options.tree } } };
        }
      },
      issues: { listForRepo() {}, listComments() {}, createComment: ({ body }) => {
        calls.push(["comment", body]);
        comments.push({ user: { login: bot, type: "Bot" }, body });
      } },
      repos: {
        get: () => ({ data: { full_name: name, default_branch: "main", allow_merge_commit: true, node_id: "repo" } }),
        getBranch: () => ({ data: main }),
        compareCommits: ({ base }) => ({ data: { status: "ahead", merge_base_commit: { sha: base } } }),
        getCombinedStatusForRef: () => ({ data: { statuses, total_count: statuses.length } })
      },
      checks: { listForRef: () => ({ data: { check_runs: checks, total_count: checks.length } }) }
    },
    request: (path, args) => {
      if (path === "GET /repos/{owner}/{repo}/activity") return { data: activity };
      calls.push(["approve", path, args.run_id]);
    },
    paginate: (method) => {
      if (method === github.rest.issues.listForRepo) return [{ ...pr, pull_request: {} }];
      if (method === github.rest.pulls.listReviews) return reviews;
      if (!review.status) return comments;
      return [...comments, {
        user: app, performed_via_github_app: { slug: "chatgpt-codex-connector" },
        body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: review })} -->`
      }];
    },
    graphql: (query, params) => {
      if (query.includes("updateRefs(")) {
        const [candidate, primary] = params.input.refUpdates;
        if (candidate.beforeOid !== pr.head.sha || primary.beforeOid !== main.commit.sha) throw staleRefs();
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
  return { github, calls, pr, source, steps, origin, ci, fresh, validation, native, history, comments, decision, review, app, main, checks, statuses, reviews, activity };
}

test("only trusted main bot dispatches can reach automatic delivery", () => {
  for (const change of [{ actor: "sidagarwal-labs" }, { ref: "refs/heads/topic" }, { eventName: "pull_request" },
    { payload: { ...context.payload, inputs: { ...context.payload.inputs, factory_run: "" } } },
    { payload: { ...context.payload, repository: { full_name: "sidagarwal-labs/typescript-sdk" } } }]) {
    assert.throws(() => deliveryTarget({ ...context, ...change }), /trusted Portfolio/);
  }
});

test("discovery needs one completed explorer's own assessment of all three phone journey steps", async () => {
  const assessment = [
    "Find: After scrolling, Projects leads to Financial models.",
    "Contribution: Unclear on touch; the description is only in metadata.",
    "Destination: Two taps open the models repository; remote availability unverified."
  ];
  function explorer(id, lines) {
    const data = { agentName: "factory-explorer", toolCallId: id };
    return [
      { type: "subagent.started", agentId: id, data },
      { type: "assistant.message", agentId: id, data: { content: lines.join("\n") } },
      { type: "subagent.completed", agentId: id, data }
    ];
  }
  const claim = { type: "assistant.message", data: { content: assessment.join("\n") } };
  const complete = explorer("primary", assessment);
  const check = (entries) => verifyVisitorJourney([claim, ...entries, { type: "session.shutdown" }]);
  await check(complete);
  assert.deepEqual(await check([
    ...explorer("partial", [assessment[0], "Probe: note/load/blocked gap"]),
    ...explorer("complete", [...assessment, "Probe: projects/open/phone ok", "Do not copy this explanation."])
  ]), ["Probe: projects/open/phone ok"]);
  const bold = assessment.map((line) => line.replace(/^(\w+:)/, "**$1**"));
  await check(explorer("formatted", bold));
  await assert.rejects(check(explorer("blank", [bold[0], "**Contribution:**  ", bold[2]])), /visitor journey/);
  await assert.rejects(check(complete.slice(0, 2)), /visitor journey/);
  await assert.rejects(check([
    ...explorer("first", [assessment[0], "Contribution:   ", assessment[2]]),
    ...explorer("other", [assessment[1]])
  ]), /visitor journey/);
  await assert.rejects(check([complete[0], complete[1], { ...complete[1], data: { content: "Looks good" } }, complete[2]]), /visitor journey/);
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
  await assert.rejects(verifySpecialists(approved, digest, "factory-", true), /Incomplete/);
  const exploration = [
    { type: "subagent.started", agentId: "ideas", data: { agentName: "factory-explorer", toolCallId: "explore" } },
    { type: "subagent.completed", agentId: "ideas", data: { agentName: "factory-explorer", toolCallId: "explore" } }
  ];
  await verifySpecialists([...exploration, ...approved], digest, "factory-", true);
  await assert.rejects(verifySpecialists([...approved.slice(0, -1), ...exploration, approved.at(-1)], digest, "factory-", true), /Incomplete/);
  await assert.rejects(verifySpecialists(approved.slice(2), digest));
  await assert.rejects(verifySpecialists([...approved, { type: "abort" }], digest));
  const revise = session(`FACTORY_REVIEW REVISE ${"b".repeat(64)}`).slice(4, 7).map((event) => ({ ...event, agentId: "earlier-review" }));
  await assert.rejects(verifySpecialists([...approved.slice(0, 4), ...revise, ...approved.slice(4)], digest), /Incomplete/);
  const fix = approved.slice(2, 4).map((event) => ({ ...event, agentId: "followup" }));
  await verifySpecialists([...approved.slice(0, 4), ...revise, ...fix, ...approved.slice(4)], digest);
});

test("a large patch needs a reviewer started after the impact assessment, including on a read-only reassessment", async () => {
  const digest = "e".repeat(64);
  const role = (agentId, name) => {
    const data = { agentName: `factory-${name}`, toolCallId: agentId };
    return [{ type: "subagent.started", agentId, data }, { type: "subagent.completed", agentId, data }];
  };
  const reviewer = (agentId) => {
    const [start, end] = role(agentId, "reviewer");
    return [start, { type: "assistant.message", agentId, data: { content: `FACTORY_REVIEW APPROVE ${digest}` } }, end];
  };
  const writers = [...role("source", "builder"), ...role("tests", "test-author")];
  const explorer = role("impact", "explorer");
  const first = reviewer("first");
  const fresh = reviewer("fresh");
  const end = { type: "session.shutdown" };
  const large = (events) => verifySpecialists([...writers, ...events, end], digest, "factory-", true);
  const check = (events) => verifyReassessment([...events, end], digest, true);
  const overlap = [explorer[0], first[0], explorer[1], ...first.slice(1)];
  await assert.rejects(large(overlap), /explorer/);
  await assert.rejects(large([...first, ...explorer]), /explorer/);
  await large([...first, ...explorer, ...fresh]);
  await check([...explorer, ...fresh]);
  for (const invalid of [overlap, first, [...first, ...explorer], [...writers, ...explorer, ...fresh]]) {
    await assert.rejects(check(invalid));
  }
});

test("verified controller promotes once, makes a pinned regular merge and verifies the matching deployment", async () => {
  const { github, calls, checks } = fixture();
  checks.push({ name: "deliver", app: { slug: "github-actions" }, status: "completed", conclusion: "skipped" });
  const result = await release(github, () => {});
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
    ({ ci }) => { ci.splice(1, 1); }, ({ ci }) => { ci[0].conclusion = "failure"; }
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(promotePortfolio(f.github, target));
    assert.deepEqual(f.calls, []);
  }
});

test("a trusted draft completion wakes only its verified handoff; duplicate, foreign and stale events never buy a worker", async () => {
  const f = fixture();
  f.pr.draft = false;
  const wake = (overrides) => reconcileValidation(f.github, { ...f.validation, ...overrides });
  for (const change of [{ actor: { login: "someone" } }, { run_attempt: 2 }, { id: 41 },
    { conclusion: "failure" }, { display_title: `Validate factory draft 21 at ${base}` }]) await wake(change);
  assert.deepEqual(f.calls, []);
  assert.equal((await wake()).status.state, "ready");
  assert.equal(f.calls[0][1].workflow_id, "test-portfolio.yml");
  f.history.push({ ...f.validation, id: 34, status: "in_progress", conclusion: null, display_title: `Resume factory delivery 21 at ${head}` });
  await wake();
  assert.equal(f.calls.length, 1);
});

test("an approval-required PR gets one notice and one explicit review request, then a late verdict resumes outside discovery slots", async () => {
  const f = fixture();
  const { github, calls, native, review, history, validation, ci } = f;
  validation.conclusion = "failure";
  ci[2] = { ...ci[2], name: "deliver", conclusion: "failure" };
  f.pr.draft = false;
  native.conclusion = "action_required";
  native.run_attempt = 1;
  review.status = null;
  const tick = () => reconcilePortfolio(github, Date.parse("2026-12-17T12:22:00Z"), true);
  const pending = await tick();
  assert.deepEqual(pending.status, { number: 21, state: "approval", runId: 88 });
  await requestHandoff(github, pending.handoff, false);
  assert.equal((await tick()).handoff, undefined, "a notice and request already posted leave nothing to hand off");
  assert.deepEqual(calls.map(([action]) => action), ["comment", "comment"]);
  assert.match(calls[0][1], /Approve workflows to run.*actions\/runs\/88/);
  assert.equal(calls[1][1], "@codex review");
  native.conclusion = "success";
  native.run_attempt = 2;
  const waiting = await tick();
  assert.equal(waiting.status.state, "review-needed");
  assert.equal(waiting.handoff, undefined, "an unanswered bot request is not live work: no handoff step runs and it can be parked");
  const { handoff: unanswered } = await deliveryPlan(github, [{ ...f.pr, pull_request: {} }]);
  assert.equal(handoffActs(unanswered, false), false);
  assert.equal(handoffActs(unanswered, true), true, "the delegated owner can still ask once");
  review.status = "running";
  assert.equal((await tick()).status.state, "review");
  review.status = "completed";
  assert.equal((await tick()).status.state, "ready");
  assert.deepEqual(calls[2][1].inputs, { ...context.payload.inputs, factory_resume: "33", factory_merge: preview });
  assert.equal(calls[2][1].ref, "main");
  history.push({ ...validation, id: 34, status: "in_progress", conclusion: null, display_title: `Resume factory delivery 21 at ${head}` });
  assert.equal((await tick()).status.state, "validating");
  history[1].status = "completed";
  history[1].conclusion = "failure";
  await tick();
  assert.equal((await deliveryPlan(github, [{ ...f.pr, pull_request: {} }])).status.state, "held");
  assert.equal(calls.length, 3);
});

test("a failed review is not a code finding or approval, even when the app sets both finding flags", async () => {
  const { pr, review, github, calls } = fixture();
  pr.draft = false;
  const plan = () => deliveryPlan(github, [{ ...pr, pull_request: {} }]);
  Object.assign(review, { status: "failed", has_any_findings: true, has_unresolved_findings: true });
  assert.deepEqual(await plan(), { status: { number: pr.number, state: "review-failed" }, live: [] });
  const paginate = github.paginate;
  github.paginate = (method) => paginate(method).map((entry) => entry.performed_via_github_app
    ? { ...entry, id: 471, updated_at: "2026-12-20T07:14:37Z" } : entry);
  review.receipt = { id: 123, at: "not a timestamp" };
  assert.deepEqual((await plan()).status.receipt, { id: 471, at: "2026-12-20T07:14:37.000Z" });
  github.paginate = paginate;
  review.status = "running";
  assert.equal((await plan()).status.state, "review");
  review.status = "completed";
  assert.equal((await plan()).status.state, "findings");
  Object.assign(review, { status: "failed", has_any_findings: false, has_unresolved_findings: false });
  assert.deepEqual(await plan(), { status: { number: pr.number, state: "review-failed" }, live: [] });
  assert.deepEqual(calls, []);
  review.status = "completed";
  assert.equal((await plan()).status.state, "ready");
});

test("a handoff that can act is chosen over an earlier one that cannot, and only acting PRs are live", async () => {
  const f = fixture();
  const { github, native, review, history, validation } = f;
  f.pr.draft = false;
  native.conclusion = "success";
  review.status = null;
  const pr = (number) => ({ ...f.pr, number });
  github.rest.pulls.get = ({ pull_number }) => ({ data: pr(pull_number) });
  history.push({ ...validation, id: 35, display_title: `Validate factory draft 20 at ${head}` });
  const jobs = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => jobs(args.run_id === 35 ? { ...args, run_id: target.validation } : args);
  const runs = github.rest.actions.listWorkflowRuns;
  github.rest.actions.listWorkflowRuns = (args) => args.event === "pull_request"
    ? { data: { total_count: 2, workflow_runs: [native, { ...native, id: 89, pull_requests: [{ ...native.pull_requests[0], number: 20 }] }] } }
    : runs(args);
  const asked = { id: 7, user: { login: "sidagarwal-labs", type: "User" }, body: "@codex review",
    created_at: "2026-12-14T13:00:00Z", updated_at: "2026-12-14T13:00:00Z" };
  const pages = github.paginate;
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method, args) => method === github.rest.pulls.listFiles ? [{ filename: `src/pr${args.pull_number}.ts` }]
    : method === github.rest.issues.listComments && args?.issue_number === 20 ? [...pages(method, args), asked] : pages(method, args);
  const items = [20, 21].map((number) => ({ ...pr(number), pull_request: {} }));
  const plan = await deliveryPlan(github, items, true);
  assert.equal(plan.status.number, 21, "#20 already has the owner's request and waits for Codex");
  assert.equal(plan.handoff.ownerRequest, true);
  assert.deepEqual(plan.live, [21]);
});

test("a Ready PR whose handoff job failed only in runner cleanup after promotion still reaches review and delivery", async () => {
  const { pr, validation, ci, github } = fixture();
  pr.draft = false;
  validation.conclusion = "failure";
  const promote = "Promote the verified draft for heartbeat review";
  const handoff = (...steps) => { ci[2] = { ...ci[2], conclusion: "failure", steps: [{ name: "Set up job", conclusion: "success" }, ...steps] }; };
  const plan = async () => (await deliveryPlan(github, [{ ...pr, pull_request: {} }])).status.state;
  handoff({ name: promote, conclusion: "success" },
    { name: "Post Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262", conclusion: "failure" },
    { name: "Complete job", conclusion: "success" });
  assert.equal(await plan(), "ready");
  handoff({ name: promote, conclusion: "failure" });
  assert.equal(await plan(), "held", "a failed promotion is not a handoff");
  handoff({ name: promote, conclusion: "success" }, { name: "Verify the promoted draft", conclusion: "failure" });
  assert.equal(await plan(), "held", "only post-job cleanup can fail after promotion");
});

function alternate(t) {
  const old = process.env.FACTORY_SECONDARY_REVIEW;
  process.env.FACTORY_SECONDARY_REVIEW = "copilot";
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_SECONDARY_REVIEW;
    else process.env.FACTORY_SECONDARY_REVIEW = old;
  });
  const f = fixture();
  f.pr.draft = false;
  Object.assign(f.review, { status: "failed", has_any_findings: true, has_unresolved_findings: true });
  const paginate = f.github.paginate;
  f.github.paginate = (method) => paginate(method).map((item) => item.performed_via_github_app
    ? { ...item, id: 123, updated_at: "2026-12-14T13:00:00Z" } : item);
  const secondary = "BOT_kgDOCnlnWA";
  const request = { __typename: "ReviewRequestedEvent", actor: { login: "sidagarwal-labs", __typename: "User" },
    createdAt: "2026-12-14T13:02:00Z", requestedReviewer: { id: secondary } };
  const review = { id: 45, node_id: "PRR_45", is_copilot_code_review: true, state: "COMMENTED", commit_id: head,
    submitted_at: "2026-12-14T13:05:00Z", user: { type: "Bot", login: "copilot-pull-request-reviewer[bot]", node_id: secondary },
    pull_request_url: `https://api.github.com/repos/${name}/pulls/21`,
    body: "<!-- ccr-overview-v2 -->\n\n### \u{1f7e2} Approval recommended\n\nChecks look good.\n\n**No open issues** \u{1f389}\n" };
  const record = { id: review.node_id, lastEditedAt: null, author: { id: secondary }, commit: { oid: head },
    state: review.state, submittedAt: review.submitted_at };
  f.reviews.push(review);
  Object.assign(f.decision, { state: "OPEN", isDraft: false, locked: false,
    timelineItems: { nodes: [request], pageInfo: { hasPreviousPage: false } }, reviews: { totalCount: 1, nodes: [record] } });
  f.decision.reviewThreads.totalCount = 0;
  return { ...f, request, alternate: review, record, gate: () => externalGate(f.github, target),
    plan: () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]) };
}

test("a secondary request needs an actual failed app receipt, green native CI and a delegated owner; request once", async (t) => {
  const f = alternate(t);
  f.reviews.length = 0;
  f.decision.reviews = { totalCount: 0, nodes: [] };
  f.decision.timelineItems.nodes = [];
  const { handoff, status } = await f.plan();
  assert.equal(status.state, "review-failed");
  assert.equal(handoff.secondary, 123);
  const graphql = f.github.graphql;
  f.github.graphql = (query, params) => {
    if (!query.includes("requestReviews(")) return graphql(query, params);
    f.calls.push(params.input);
    f.decision.timelineItems.nodes.push(f.request);
  };
  await requestHandoff(f.github, handoff, false);
  assert.deepEqual(f.calls, []);
  await requestHandoff(f.github, handoff, true);
  assert.deepEqual(f.calls, [{ pullRequestId: f.pr.node_id, botIds: ["BOT_kgDOCnlnWA"], union: true }]);
  assert.equal((await f.plan()).handoff, undefined);
  await assert.rejects(requestHandoff(f.github, handoff, true), /eligibility changed/);
  f.decision.timelineItems.nodes = [];
  f.native.conclusion = "failure";
  assert.equal((await f.plan()).handoff, undefined);
  f.native.conclusion = "success";
  assert.equal((await f.plan()).handoff.secondary, 123);
  f.pr.locked = true;
  assert.deepEqual(await f.plan(), { status: { number: 21, state: "held" }, live: [] }, "a locked PR cannot be handed off or kept live");
});

test("an inconclusive Copilot verdict earns one evidence-backed follow-up round, never an approval", async (t) => {
  const f = alternate(t);
  const cleanupOnly = [{ name: "Promote the verified draft for heartbeat review", conclusion: "success" },
    { name: "Post Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262", conclusion: "failure" }];
  f.validation.conclusion = "failure";
  f.ci[2] = { ...f.ci[2], conclusion: "failure", steps: cleanupOnly };
  const pages = f.github.paginate;
  f.github.paginate = (method) => pages(method).map((c) => c.id === 123 ? { ...c, created_at: "2026-12-14T13:00:00Z" } : c);
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f535} Needs a closer look\n\n" +
    "Runtime proof for @someone is <b>Chromium</b>-only; see #12.\n\n**No open issues**\n";
  const { handoff, status } = await f.plan();
  assert.equal(status.state, "review-failed");
  assert.equal(handoff.secondary, 123);
  assert.equal(handoff.round, 2);
  assert.equal(handoffActs(handoff, false), false, "without the delegated owner nothing is handed off, published or exempt from parking");
  assert.equal(handoffActs(handoff, true), true);
  assert.deepEqual(handoff.followup, { review: 45, heading: "\u{1f535} Needs a closer look",
    concern: "Runtime proof for @someone is Chromium -only; see #12." });
  const graphql = f.github.graphql;
  f.github.graphql = (query, params) => {
    if (!query.includes("requestReviews(")) return graphql(query, params);
    f.calls.push(params.input);
    f.decision.timelineItems.nodes.push({ ...f.request, createdAt: "2026-12-14T14:00:00Z" });
  };
  await assert.rejects(requestHandoff(f.github, handoff, true), /follow-up context/);
  f.github.rest.pulls.update = ({ body }) => {
    f.calls.push(["update"]);
    f.pr.body = body;
  };
  assert.match(await publishFollowup(f.github, handoff), /Published review follow-up 2 on #21/);
  assert.match(await publishFollowup(f.github, handoff), /already published/);
  assert.deepEqual(f.calls, [["update"]]);
  for (const evidence of [followupMarker(head, 2), "## Independent review follow-up (round 2)",
    `[run 33](https://github.com/${name}/actions/runs/33)`, `[run 88](https://github.com/${name}/actions/runs/88)`,
    "@\u200bsomeone", "#\u200b12", "Chromium only"]) {
    assert.ok(f.pr.body.includes(evidence), evidence);
  }
  assert.equal(publishedBy(f.pr), target.source, "the publication record survives the follow-up");
  await requestHandoff(f.github, handoff, true);
  assert.deepEqual(f.calls.at(-1), { pullRequestId: f.pr.node_id, botIds: ["BOT_kgDOCnlnWA"], union: true });
  assert.equal((await f.plan()).handoff, undefined, "an unanswered request waits");
  const second = { ...f.alternate, id: 46, node_id: "PRR_46", submitted_at: "2026-12-14T14:05:00Z" };
  f.reviews.push(second);
  f.decision.reviews = { totalCount: 2, nodes: [f.record, { ...f.record, id: second.node_id, submittedAt: second.submitted_at }] };
  const exhausted = await externalGate(f.github, target, Date.parse("2026-12-14T19:05:00Z"));
  assert.equal(exhausted.state, "review-failed");
  assert.deepEqual(exhausted.handoff, { ...target, codexRetry: 1 }, "a second inconclusive round is never re-requested; Codex is retried");
  second.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f7e2} Approval recommended\n\nThe diff is covered.\n\n**No open issues** \u{1f389}\n";
  f.decision.timelineItems.nodes.at(-1).createdAt = "2026-12-14T13:04:00Z";
  assert.notEqual((await f.gate()).state, "clear", "a second round must be requested after the first answer");
  f.decision.timelineItems.nodes.at(-1).createdAt = "2026-12-14T14:00:00Z";
  assert.equal((await f.gate()).state, "clear");
});

test("a follow-up is written only onto the description its evidence was checked against", async (t) => {
  const f = alternate(t);
  const pages = f.github.paginate;
  f.github.paginate = (method) => pages(method).map((c) => c.id === 123 ? { ...c, created_at: "2026-12-14T13:00:00Z" } : c);
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f535} Needs a closer look\n\nUnsure.\n";
  const { handoff } = await f.plan();
  assert.equal(handoff.round, 2);
  f.github.rest.pulls.get = () => ({ data: structuredClone(f.pr) });
  f.github.rest.pulls.update = ({ body }) => {
    f.calls.push(["update"]);
    f.pr.body = body;
  };
  const runs = f.github.rest.actions.listWorkflowRuns;
  let edit = "\n\nOwner note: keep this.";
  f.github.rest.actions.listWorkflowRuns = (args) => {
    if (args.event === "pull_request" && edit) {
      f.pr.body += edit;
      edit = "";
    }
    return runs(args);
  };
  await assert.rejects(publishFollowup(f.github, handoff), /PR changed during review follow-up/);
  assert.deepEqual(f.calls, []);
  // A review requested while the evidence was gathered is already reading the old description.
  for (const field of ["requested_reviewers", "requested_teams"]) {
    f.github.rest.actions.listWorkflowRuns = (args) => {
      if (args.event === "pull_request") f.pr[field] = [{ id: 1 }];
      return runs(args);
    };
    await assert.rejects(publishFollowup(f.github, handoff), /PR changed during review follow-up/, field);
    assert.deepEqual(f.calls, [], field);
    delete f.pr[field];
  }
  f.github.rest.actions.listWorkflowRuns = runs;
  assert.match(await publishFollowup(f.github, handoff), /Published review follow-up 2 on #21/);
  assert.ok(f.pr.body.includes("Owner note: keep this.") && f.pr.body.includes(followupMarker(head, 2)));
  assert.equal(publishedBy(f.pr), target.source);
});

test("a summary-only Copilot rejection earns a follow-up, but a later approval of the same commit never clears it", async (t) => {
  const f = alternate(t);
  const pages = f.github.paginate;
  const receipts = [];
  f.github.paginate = (method) => {
    const items = pages(method).map((c) => c.id === 123 ? { ...c, created_at: "2026-12-14T13:00:00Z" } : c);
    return method === f.github.rest.issues.listComments ? [...items, ...receipts] : items;
  };
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f7e1} Changes recommended\n\nContrast is too low.\n";
  const { handoff } = await f.plan();
  assert.equal(handoff.round, 2);
  assert.equal(handoff.followup.heading, "\u{1f7e1} Changes recommended");
  const second = { ...f.alternate, id: 46, node_id: "PRR_46", submitted_at: "2026-12-14T14:05:00Z",
    body: "<!-- ccr-overview-v2 -->\n\n### \u{1f7e2} Approval recommended\n\nThe diff is covered.\n\n**No open issues** \u{1f389}\n" };
  f.reviews.push(second);
  f.decision.timelineItems.nodes.push({ ...f.request, createdAt: "2026-12-14T14:00:00Z" });
  f.decision.reviews = { totalCount: 2, nodes: [f.record, { ...f.record, id: second.node_id, submittedAt: second.submitted_at }] };
  const gate = await externalGate(f.github, target, Date.parse("2026-12-15T14:05:00Z"));
  assert.equal(gate.state, "review-failed");
  assert.equal(gate.handoff, undefined, "a rejection is a verdict, not a service failure: Codex is not retried over it");
  const late = (time) => externalGate(f.github, target, Date.parse(time));
  second.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f535} Needs a closer look\n\nStill unsure.\n";
  const spent = await late("2026-12-16T14:05:00Z");
  assert.equal(spent.state, "review-failed");
  assert.equal(spent.handoff, undefined, "an inconclusive second round cannot turn a first-round rejection into a Codex retry");
  [f.alternate.body, second.body] = [second.body, f.alternate.body];
  assert.equal((await late("2026-12-16T14:05:00Z")).handoff, undefined, "nor can a second-round rejection be retried away");
  receipts.push({ id: 124, created_at: "2026-12-16T15:00:00Z", updated_at: "2026-12-16T15:00:00Z", user: f.app,
    performed_via_github_app: { slug: "chatgpt-codex-connector" },
    body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: { ...f.review, status: "completed",
      has_any_findings: false, has_unresolved_findings: false } })} -->` });
  assert.equal((await f.gate()).state, "held", "a clean primary review cannot clear the rejected commit");
  second.body = f.alternate.body;
  assert.equal((await f.gate()).state, "clear", "inconclusive rounds alone do not stand against a clean primary review");
  receipts.length = 0;
  second.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f7e2} Approval recommended\n\nThe diff is covered.\n\n**No open issues** \u{1f389}\n";
  f.alternate.body = f.alternate.body.replace("\u{1f535} Needs a closer look", "\u{1f7e1} Changes recommended");
  f.alternate.body = f.alternate.body.replace("\u{1f7e1} Changes recommended", "\u{1f535} Needs a closer look");
  assert.equal((await f.gate()).state, "clear", "an inconclusive round can be superseded");
});

test("a failed Codex review is retried as the owner after a cooldown, at most twice, never over a human review", async (t) => {
  const f = alternate(t);
  delete process.env.FACTORY_SECONDARY_REVIEW;
  const hour = 3_600_000;
  const start = Date.parse("2026-12-14T13:00:00Z");
  const at = (time) => new Date(time).toISOString();
  const receipts = [];
  const receipt = (id, time, review) => ({ id, created_at: at(time), updated_at: at(time),
    user: f.app, performed_via_github_app: { slug: "chatgpt-codex-connector" },
    body: `<!-- codex-review-state:v1 ${JSON.stringify({ code_review: { ...f.review, ...review } })} -->` });
  const ask = (id, time) => ({ id, user: { login: "sidagarwal-labs", type: "User" }, body: "@codex review",
    created_at: at(time), updated_at: at(time) });
  const pages = f.github.paginate;
  f.github.paginate = (method) => method === f.github.rest.issues.listComments
    ? [...pages(method).map((c) => c.id === 123 ? { ...c, created_at: at(start) } : c), ...receipts] : pages(method);
  const gate = (time) => externalGate(f.github, target, time);
  const retry = async (time) => (await gate(time)).handoff?.codexRetry;
  assert.equal(await retry(start + 6 * hour - 1), undefined);
  const { handoff } = await gate(start + 6 * hour);
  assert.equal(handoff.codexRetry, 1);
  await requestHandoff(f.github, handoff, false);
  assert.deepEqual(f.calls, [], "only the delegated owner can retry");
  await requestHandoff(f.github, handoff, true);
  assert.deepEqual(f.calls, [["comment", "@codex review"]]);
  f.comments.splice(-1, 1, ask(501, start + 7 * hour));
  assert.equal(await retry(start + 13 * hour - 1), undefined, "the cooldown restarts at the request");
  assert.equal(await retry(start + 13 * hour), 2);
  receipts.push(receipt(124, start + 14 * hour, { status: "failed" }));
  assert.equal(await retry(start + 20 * hour - 1), undefined, "a newer failure restarts the cooldown");
  assert.equal(await retry(start + 20 * hour), 2);
  f.reviews.push({ id: 47, state: "COMMENTED", user: { type: "User", login: "friend" } });
  assert.equal(await retry(start + 20 * hour), undefined, "a human review is never bypassed");
  f.reviews.pop();
  f.comments.push(ask(502, start + 21 * hour));
  assert.equal(await retry(start + 30 * 24 * hour), undefined, "two retries are the cap");
  receipts.push(receipt(125, start + 22 * hour, { status: "completed", has_any_findings: false, has_unresolved_findings: false }));
  assert.equal((await gate(start + 23 * hour)).state, "clear", "a successful retry replaces the failures");
  receipts.push(receipt(126, start + 24 * hour, { status: "failed" }));
  assert.equal((await gate(start + 30 * hour)).state, "held", "a failure never supersedes a completed review");
});

test("a Codex retry never replaces an authenticated Copilot rejection, even when secondary review is off or its evidence invalid", async (t) => {
  const f = alternate(t);
  const pages = f.github.paginate;
  f.github.paginate = (method) => pages(method).map((c) => c.id === 123 ? { ...c, created_at: "2026-12-14T13:00:00Z" } : c);
  const retry = async () => (await externalGate(f.github, target, Date.parse("2026-12-15T14:05:00Z"))).handoff?.codexRetry;
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f7e1} Changes recommended\n\nContrast is too low.\n";
  f.decision.reviewThreads.nodes.push({ isResolved: true, isOutdated: false, comments: { totalCount: 1, nodes: [] } });
  f.decision.reviewThreads.totalCount = 1;
  assert.equal(await retry(), undefined, "invalid evidence does not void the rejection");
  f.decision.reviewThreads.nodes.length = 0;
  f.decision.reviewThreads.totalCount = 0;
  delete process.env.FACTORY_SECONDARY_REVIEW;
  assert.equal(await retry(), undefined, "turning secondary review off does not void the rejection");
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f535} Needs a closer look\n\nUnsure.\n";
  assert.equal(await retry(), 1, "an inconclusive round is not a rejection");
  // GitHub keeps a resolved inline comment; resolving the thread does not withdraw the finding.
  const lines = [{ id: 7, pull_request_review_id: 46, commit_id: head }];
  const before = f.github.paginate;
  f.github.rest.pulls.listReviewComments = () => {};
  f.github.paginate = (method) => method === f.github.rest.pulls.listReviewComments ? lines : before(method);
  assert.equal(await retry(), 1, "another review's line is not this one");
  lines.push({ id: 8, pull_request_review_id: f.alternate.id, commit_id: head });
  assert.equal(await retry(), undefined, "a resolved Copilot inline finding still stands");
  Object.assign(f.review, { status: "completed", has_any_findings: false, has_unresolved_findings: false });
  assert.equal((await externalGate(f.github, target)).state, "held", "a clean Codex retry does not clear it");
  lines.pop();
  assert.notEqual((await externalGate(f.github, target)).state, "held");
});

test("only authenticated exact-head affirmative secondary evidence clears a failed primary; never override a hold or finding", async (t) => {
  const f = alternate(t);
  assert.equal((await f.plan()).status.state, "ready");
  assert.equal((await f.gate()).secondary, true);
  for (const [object, field, bad] of [
    [f.alternate, "body", "No open issues"], [f.alternate, "body", f.alternate.body.replace("Approval recommended", "Needs a closer look")],
    [f.alternate, "body", `${f.alternate.body}1 file not reviewed`], [f.alternate, "is_copilot_code_review", false],
    [f.alternate, "commit_id", base], [f.alternate.user, "node_id", "another"], [f.alternate, "pull_request_url", "other"],
    [f.record, "lastEditedAt", f.record.submittedAt], [f.record.commit, "oid", base], [f.request.actor, "login", "someone"],
    [f.request, "createdAt", "2026-12-14T13:05:01Z"], [f.decision.reviewThreads, "totalCount", 1],
    [f.decision.timelineItems.pageInfo, "hasPreviousPage", true], [f.native, "conclusion", "failure"]
  ]) {
    const original = object[field];
    object[field] = bad;
    assert.notEqual((await f.gate()).state, "clear", field);
    object[field] = original;
  }
  // GraphQL can lag GitHub's REST inline comments; a line on the approving review still stands.
  const pages = f.github.paginate;
  const lines = [{ id: 9, pull_request_review_id: f.alternate.id, commit_id: head }];
  f.github.rest.pulls.listReviewComments = () => {};
  f.github.paginate = (method) => method === f.github.rest.pulls.listReviewComments ? lines : pages(method);
  assert.equal((await f.gate()).state, "review-failed", "a REST inline finding blocks the affirmative summary");
  lines.length = 0;
  assert.equal((await f.gate()).state, "clear");
  f.github.paginate = pages;
  f.request.createdAt = "2026-12-14T12:59:00Z";
  assert.equal((await f.gate()).state, "clear", "an owner-requested approval of the exact head may predate the failed primary");
  f.review.status = "completed";
  assert.equal((await f.gate()).state, "findings");
  f.review.status = "failed";
  f.comments.push({ user: { type: "User" }, body: "Hold" });
  assert.equal((await f.gate()).state, "held");
  f.comments.pop();
  delete process.env.FACTORY_SECONDARY_REVIEW;
  assert.equal((await f.gate()).state, "review-failed");
  await assert.rejects(deliverPortfolio(f.github, { ...recovery, proof: { preview, tree } }, async () => {}), /review-failed/);
  assert.deepEqual(f.calls, []);
});

test("an exact secondary counterexample returns only the rejected head, including after a proven base advance", async (t) => {
  const f = alternate(t);
  f.alternate.body = "<!-- ccr-overview-v2 -->\n\n### \u{1f7e1} Changes recommended\n\nContrast is too low.";
  const line = { id: "PRRC_601", lastEditedAt: null, author: f.record.author, commit: { oid: head },
    pullRequestReview: { id: f.record.id },
    path: "src/app.ts", line: 4, body: "Light theme contrast" };
  f.decision.reviewThreads = { totalCount: 1, nodes: [{ isResolved: false, isOutdated: false, comments: { totalCount: 1, nodes: [line] } }] };
  assert.equal((await f.plan()).status.state, "findings");
  const pages = f.github.paginate;
  const inline = { id: 4998526713, node_id: line.id, user: f.alternate.user, pull_request_review_id: 45, commit_id: head,
    path: "src/app.ts", line: 4, body: "Light theme contrast", created_at: "2026-12-14T13:04:59Z", updated_at: "2026-12-14T13:04:59Z" };
  f.github.rest.pulls.listReviewComments = () => {};
  f.github.paginate = (method) => method === f.github.rest.pulls.listReviewComments ? [inline] : pages(method);
  const list = f.github.rest.actions.listWorkflowRuns;
  const factoryRuns = [f.source];
  f.github.rest.actions.listWorkflowRuns = (args) => args.workflow_id === "portfolio-factory.lock.yml"
    ? { data: { total_count: factoryRuns.length, workflow_runs: factoryRuns } } : list(args);
  const select = () => findRepair(f.github, [{ ...f.pr, pull_request: {} }], { base: merged });
  const repair = await select();
  assert.equal(repair.key, `review-21-19-33-${head}`);
  const handoffJob = f.ci[2];
  const promote = "Promote the verified draft for heartbeat review";
  f.validation.conclusion = "failure";
  f.ci[2] = { ...handoffJob, conclusion: "failure", steps: [{ name: promote, conclusion: "success" },
    { name: "Post Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262", conclusion: "failure" }] };
  assert.equal((await select())?.key, repair.key, "a promotion that failed only in cleanup is still the reviewed handoff");
  f.ci[2] = { ...handoffJob, conclusion: "failure", steps: [{ name: promote, conclusion: "failure" }] };
  assert.equal(await select(), null, "a failed promotion is not");
  f.validation.conclusion = "success";
  f.ci[2] = handoffJob;
  assert.deepEqual(await reviewFeedback(f.github, repair), [{ path: inline.path, line: 4, finding: inline.body }]);
  inline.updated_at = f.alternate.submitted_at;
  assert.deepEqual(await reviewFeedback(f.github, repair), [{ path: inline.path, line: 4, finding: inline.body }]);
  inline.node_id = "PRRC_other";
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  inline.node_id = line.id;
  line.pullRequestReview.id = "PRR_other";
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  line.pullRequestReview.id = f.record.id;
  const attempts = { ...f.source, id: 34, head_sha: merged, conclusion: "failure",
    display_title: `Portfolio repair ${repair.key}` };
  factoryRuns.push(attempts);
  const originalJobs = f.github.rest.actions.listJobsForWorkflowRun;
  f.github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id >= attempts.id ? {
    data: { total_count: 3, jobs: ["queue", "agent", "detection"].map((name) => ({
      name, head_sha: merged, run_attempt: 1, status: "completed", conclusion: name === "queue" ? "failure" : "skipped",
      steps: name === "queue" ? [{ name: "Check the factory backlog", conclusion: "failure" },
        { name: "Enforce shared paid admission", conclusion: "skipped" }] : []
    })) }
  } : originalJobs(args);
  assert.equal((await select()).attempt, undefined, "fresh verified feedback recovers the unpaid preparation failure");
  factoryRuns.push({ ...attempts, id: 35 });
  assert.equal((await select()).attempt, 35, "a second preparation failure remains consumed");
  factoryRuns.splice(1);
  f.github.rest.actions.listJobsForWorkflowRun = originalJobs;
  inline.body = "Changed feedback";
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  inline.body = line.body;
  line.lastEditedAt = "changed";
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  assert.equal(await select(), null);
  line.lastEditedAt = null;
  line.commit.oid = base;
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  line.commit.oid = head;
  f.decision.reviewThreads.nodes[0].isResolved = true;
  await assert.rejects(reviewFeedback(f.github, repair), /changed/);
  f.decision.reviewThreads.nodes[0].isResolved = false;
  f.github.rest.repos.compareCommits = () => ({ data: { status: "diverged" } });
  assert.equal(await select(), null);
});

test("delegated handoff approves only the pinned, unstarted bot test, and never approves the PR itself", async () => {
  const f = fixture();
  f.pr.draft = false;
  f.native.conclusion = "action_required";
  f.native.run_attempt = 1;
  const plan = await deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  const handoff = () => requestHandoff(f.github, plan.handoff, true);
  f.native.path = ".github/workflows/other.yml";
  await assert.rejects(handoff, /unstarted/);
  f.native.path = ".github/workflows/test-portfolio.yml";
  f.native.pull_requests[0].number = 23;
  await assert.rejects(handoff, /unstarted/);
  f.native.pull_requests[0].number = 21;
  f.native.run_attempt = 2;
  await assert.rejects(handoff, /unstarted/);
  f.native.run_attempt = 1;
  await handoff();
  assert.deepEqual(f.calls, [["approve", "POST /repos/{owner}/{repo}/actions/runs/{run_id}/approve", 88]]);
  f.pr.head.sha = base;
  await assert.rejects(handoff, /changed/);
});

test("a failed primary review still hands off PR checks awaiting approval, without asking Codex again", async (t) => {
  const f = alternate(t);
  f.reviews.length = 0;
  f.decision.reviews = { totalCount: 0, nodes: [] };
  f.decision.timelineItems.nodes = [];
  Object.assign(f.native, { conclusion: "action_required", run_attempt: 1 });
  const { status, handoff, live } = await f.plan();
  assert.equal(status.state, "review-failed");
  assert.deepEqual([handoff.approval, handoff.notice, handoff.reviewRequest, handoff.ownerRequest], [88, true, false, false]);
  assert.deepEqual(live, [21], "a PR whose checks can still start is not stalled");
  await requestHandoff(f.github, handoff, true);
  assert.deepEqual(f.calls, [["approve", "POST /repos/{owner}/{repo}/actions/runs/{run_id}/approve", 88]]);
});

test("a failed first PR check gets one delegated failed-job re-run; a second failure stays held", async () => {
  const f = fixture();
  f.pr.draft = false;
  Object.assign(f.native, { conclusion: "failure", run_attempt: 1 });
  const plan = () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  const held = await plan();
  assert.deepEqual([held.status.state, held.handoff.rerun], ["held", 88]);
  assert.equal(handoffActs(held.handoff, false), false);
  await requestHandoff(f.github, held.handoff, false);
  assert.deepEqual(f.calls, []);
  f.native.head_branch = "other";
  await assert.rejects(requestHandoff(f.github, held.handoff, true), /eligibility changed|first-attempt/);
  f.native.head_branch = f.pr.head.ref;
  await requestHandoff(f.github, held.handoff, true);
  assert.deepEqual(f.calls, [["approve", "POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs", 88]]);
  Object.assign(f.review, { status: "failed", has_any_findings: true, has_unresolved_findings: true });
  const stuck = await plan();
  assert.deepEqual([stuck.status.state, stuck.handoff.rerun], ["review-failed", 88], "a failed review still re-runs CI");
  f.native.run_attempt = 2;
  await assert.rejects(requestHandoff(f.github, held.handoff, true), /eligibility changed/);
  assert.equal((await plan()).handoff, undefined);
  f.review.status = "completed";
  assert.deepEqual((await plan()).status, { number: 21, state: "findings", runId: 33 });
  Object.assign(f.review, { has_any_findings: false, has_unresolved_findings: false });
  assert.deepEqual((await plan()).status, { number: 21, state: "held", runId: 88 });
  f.native.conclusion = "cancelled";
  f.native.run_attempt = 1;
  assert.equal((await plan()).handoff, undefined, "a cancelled check may be a person stopping it");
  assert.equal(f.calls.length, 1);
});

test("same-head opened and ready checks can both pass, but neither can hide a missing approval, failure or pending check", async () => {
  const f = fixture();
  f.pr.draft = false;
  const ready = { ...f.native, id: 89, actor: { login: "sidagarwal-labs" }, run_attempt: 1 };
  const other = { ...ready, id: 90, conclusion: "action_required", pull_requests: [{ number: 99 }] };
  const list = f.github.rest.actions.listWorkflowRuns;
  f.github.rest.actions.listWorkflowRuns = (args) => args.event === "pull_request"
    ? { data: { total_count: 3, workflow_runs: [other, ready, f.native] } } : list(args);
  const plan = () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  assert.equal((await plan()).status.state, "ready");
  f.native.conclusion = "action_required";
  f.native.run_attempt = 1;
  assert.equal((await plan()).handoff.approval, f.native.id);
  ready.conclusion = "failure";
  assert.equal((await plan()).status.state, "held");
  f.native.conclusion = "success";
  ready.status = "in_progress";
  ready.conclusion = null;
  assert.equal((await plan()).status.state, "checks");
  ready.status = "completed";
  ready.conclusion = "action_required";
  assert.equal((await plan()).handoff, undefined);
  ready.conclusion = "success";
  ready.pull_requests = [];
  assert.equal((await plan()).status.state, "held");
  assert.deepEqual(f.calls, []);
});

test("a newer main is preserved by shipping only the freshly validated two-parent merge tree", async () => {
  const f = fixture();
  const newer = "7".repeat(40);
  const combined = "6".repeat(40);
  f.pr.draft = false;
  f.main.commit.sha = newer;
  f.decision.potentialMergeCommit = { oid: preview, tree: { oid: combined }, parents: { nodes: [{ oid: newer }, { oid: head }] } };
  f.fresh.forEach((job) => { job.head_sha = newer; });
  const plan = await deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  assert.equal(plan.request.inputs.factory_merge, preview);
  const resumed = deliveryTarget({ ...context, sha: newer, runId: 34, payload: { ...context.payload, inputs: plan.request.inputs } });
  await deliverPortfolio(f.github, { ...resumed, proof: { preview, tree: combined } }, () => {});
  assert.deepEqual(f.calls.map(([action]) => action), ["prepare", "merge", "deploy"]);
  assert.equal(f.calls[0][1].tree, combined);
  assert.deepEqual(f.calls[0][1].parents, [newer, head]);
  assert.deepEqual(f.calls[1][1].refUpdates.map((ref) => ref.beforeOid), [head, newer]);
});

test("a clean but outdated GitHub preview triggers integration on current main, never publication of the cached tree", async () => {
  const f = fixture();
  const current = "7".repeat(40);
  const combined = "6".repeat(40);
  const staleBase = "5".repeat(40);
  const baseTree = "4".repeat(40);
  const entries = [{ path: "src/one.ts", mode: "100644", type: "blob", sha: "3".repeat(40) }];
  f.pr.draft = false;
  f.main.commit = { sha: current, commit: { tree: { sha: baseTree } } };
  f.fresh.forEach((job) => { job.head_sha = current; });
  f.decision.potentialMergeCommit.parents.nodes[0].oid = staleBase;
  const get = f.github.rest.git.getCommit;
  f.github.rest.git.getCommit = (args) => args.commit_sha === preview
    ? { data: { sha: preview, parents: [{ sha: staleBase }, { sha: head }], tree: { sha: tree } } } : get(args);
  const plan = () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  f.github.rest.repos.compareCommits = () => ({ data: { status: "diverged" } });
  assert.equal((await plan()).request, undefined);
  f.github.rest.repos.compareCommits = ({ base: from, head }) => {
    assert.ok(from === staleBase || from === base);
    assert.equal(head, current);
    return { data: { status: "ahead", merge_base_commit: { sha: from } } };
  };
  const ready = await plan();
  assert.equal(ready.status.state, "ready");
  const request = deliveryTarget({ ...context, sha: current, runId: 34, payload: { ...context.payload, inputs: ready.request.inputs } });
  const proof = { preview, staleBase, tree: combined, entries };
  const deliver = () => deliverPortfolio(f.github, { ...request, proof }, () => {});
  await assert.rejects(deliverPortfolio(f.github, request), /revalidated/);
  f.decision.potentialMergeCommit.parents.nodes[0].oid = base;
  await assert.rejects(deliver(), /Revision/);
  f.decision.potentialMergeCommit.parents.nodes[0].oid = staleBase;
  f.github.rest.git.createTree = () => ({ data: { sha: tree } });
  await assert.rejects(deliver(), /tree/i);
  assert.deepEqual(f.calls, []);
  f.github.rest.git.createTree = (args) => {
    assert.equal(args.base_tree, baseTree);
    assert.deepEqual(args.tree, entries);
    return { data: { sha: combined } };
  };
  await deliver();
  assert.deepEqual(f.calls.map(([action]) => action), ["prepare", "merge", "deploy"]);
  assert.deepEqual(f.calls[0][1].parents, [current, head]);
  assert.equal(f.calls[0][1].tree, combined);
});

test("a preview refreshed during independent verification must have the exact tested tree", async () => {
  const f = fixture();
  f.pr.draft = false;
  f.decision.potentialMergeCommit.oid = "2".repeat(40);
  const proof = { preview, staleBase: "3".repeat(40), tree };
  const deliver = () => deliverPortfolio(f.github, { ...recovery, proof }, () => {});
  f.decision.potentialMergeCommit.tree.oid = "4".repeat(40);
  await assert.rejects(deliver(), /Revision/);
  assert.deepEqual(f.calls, []);
  f.decision.potentialMergeCommit.tree.oid = tree;
  await deliver();
  assert.equal(f.calls[0][1].tree, tree);
});

test("a race with main during checkout allows one new integration, never retrying a failed test or issuing a third run", async () => {
  const f = fixture();
  f.pr.draft = false;
  f.main.commit.sha = "4".repeat(40);
  const first = { ...f.validation, id: 34, conclusion: "failure", display_title: `Resume factory delivery 21 at ${head}` };
  f.history.push(first);
  const plan = () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  f.fresh[0].conclusion = "failure";
  f.fresh[0].completed_at = "2026-12-14T12:30:00Z";
  f.fresh[0].steps = [{ name: "Build and test portfolio", conclusion: "failure" }];
  f.activity.push({ ref: "refs/heads/main", before: base, after: f.main.commit.sha, timestamp: "2026-12-14T12:29:00Z" });
  assert.equal((await plan()).status.state, "held");
  f.fresh[0].steps = [
    { name: "Check out the exact draft merge without write credentials", conclusion: "failure" },
    { name: validationDrift, conclusion: "success" },
    { name: "Install dependencies", conclusion: "skipped" }
  ];
  assert.equal((await plan()).request.inputs.factory_merge, preview);
  f.fresh[0].steps[1].conclusion = "skipped";
  assert.equal((await plan()).status.state, "held", "an unrelated checkout or guard failure while main advanced");
  f.fresh[0].steps[0].name = "Verify the factory draft from trusted main";
  assert.equal((await plan()).status.state, "held", "nor does an unreported guard failure");
  f.fresh[0].steps[1].conclusion = "success";
  assert.equal((await plan()).request.inputs.factory_merge, preview, "the guard saw main replace the base");
  f.fresh[0].steps[0].name = "Check out the exact draft merge without write credentials";
  f.activity[0].timestamp = "2026-12-14T12:31:00Z";
  assert.equal((await plan()).status.state, "held", "main moving only after the failure did not cause it");
  f.activity[0].timestamp = "2026-12-14T12:29:00Z";
  f.history.push({ ...first, id: 35, head_sha: "3".repeat(40) });
  assert.equal((await plan()).status.state, "held");
});

test("a failed delivery gate stays held after an unrelated main advance; only proven drift earns one re-integration", async () => {
  const f = fixture();
  f.pr.draft = false;
  f.main.commit.sha = "4".repeat(40);
  f.history.push({ ...f.validation, id: 34, conclusion: "failure", display_title: `Resume factory delivery 21 at ${head}` });
  const reported = { name: driftReport, conclusion: "success" };
  f.fresh.push({ ...f.fresh[1], name: "deliver", conclusion: "failure", completed_at: "2026-12-14T12:30:00Z",
    steps: [{ name: deliveryStep, conclusion: "failure" }, reported] });
  const plan = () => deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
  assert.equal((await plan()).status.state, "held", "no recorded drift");
  f.activity.push({ ref: "refs/heads/main", before: base, after: f.main.commit.sha, timestamp: "2026-12-14T12:45:00Z" });
  assert.equal((await plan()).status.state, "held", "main advanced only after the gate failed");
  f.activity.push({ ref: "refs/heads/release", before: base, after: f.main.commit.sha, timestamp: "2026-12-14T12:20:00Z" });
  assert.equal((await plan()).status.state, "held", "another branch is not main");
  f.activity.push({ ref: "refs/heads/main", before: "5".repeat(40), after: base, timestamp: "2026-12-14T12:20:00Z" });
  assert.equal((await plan()).status.state, "held", "an advance onto the base is not one away from it");
  f.activity.push({ ref: "refs/heads/main", before: base, after: "6".repeat(40), timestamp: "2026-12-14T12:25:00Z" });
  assert.equal((await plan()).request.inputs.factory_merge, preview);
  reported.conclusion = "skipped";
  assert.equal((await plan()).status.state, "held", "main moving during another delivery failure is not drift");
  reported.conclusion = "success";
  f.fresh.at(-1).steps.unshift({ name: "Verify the reviewed merge", conclusion: "failure" });
  assert.equal((await plan()).status.state, "held", "the drift report must explain the only failed step");
  f.fresh.at(-1).steps.shift();
  f.fresh.at(-1).completed_at = undefined;
  assert.equal((await plan()).status.state, "held", "a failure without a completion time proves nothing");
});

test("the delivery workflow reports drift under the step names the controller reads", () => {
  const yml = readFileSync(path.join(root, ".github/workflows/test-portfolio.yml"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(yml.includes(`- name: ${deliveryStep}\n        id: deliver\n`));
  assert.ok(yml.includes(`- name: ${driftReport}\n        if: failure() && steps.deliver.outputs.moved == 'true'\n`));
  assert.match(yml, /if \(error\.baseMoved === true\) core\.setOutput\('moved', 'true'\);/);
  const [guard, checkout] = validationGates;
  assert.ok(yml.includes(`- name: ${guard}\n        id: guard\n`));
  assert.ok(yml.includes(`- name: ${checkout}\n        id: integration\n`));
  assert.ok(yml.includes(`- name: ${validationDrift}\n        if: failure() && (steps.guard.outputs.moved == 'true' || steps.integration.outputs.moved == 'true')\n`));
  // The report must precede every step that could fail for any other reason.
  const job = yml.slice(yml.indexOf(`- name: ${guard}\n`), yml.indexOf(`- name: Install dependencies\n`));
  assert.ok(job.indexOf(`- name: ${validationDrift}\n`) > job.indexOf(`- name: ${checkout}\n`));
  assert.ok(!/\n {6}- name: (?!Verify the factory|Check out the exact|Report that main)/.test(job.slice(0, job.indexOf(`- name: ${validationDrift}\n`))));
  // Each gate reports only the same draft on another base, just before it fails.
  assert.match(job, /if \(factoryDraft\(pr\) && pr\.head\.sha === process\.env\.HEAD_SHA\) core\.setOutput\('moved', 'true'\);\n\s+throw new Error\('Factory draft identity or revision changed\.'\);/);
  assert.match(job, /if \[ "\$\(git rev-parse "\$merge\^2"\)" = "\$HEAD_SHA" \] && \[ "\$parent" != "\$FACTORY_BASE_SHA" \]; then\n\s+echo "moved=true" >> "\$GITHUB_OUTPUT"\n\s+fi\n\s+test "\$parent" = "\$FACTORY_BASE_SHA"\n/);
});

test("a check lost to the runner or a service gets one same-key dispatch; a red suite, a cancellation or a second loss stands", async () => {
  const { github, calls, validation, history, ci, pr, source } = fixture();
  const green = structuredClone(ci);
  const stop = (job, conclusion, steps) => {
    const at = green.findIndex((entry) => entry.name === job);
    ci.splice(0, ci.length, ...green.map((entry, i) => i < at ? entry
      : i === at ? { ...entry, conclusion, steps } : { ...entry, conclusion: "skipped", steps: [] }));
  };
  const broke = (name) => [{ name: "Set up job", conclusion: "success" }, { name, conclusion: "failure" }];
  const cut = (name) => [{ name: "Set up job", conclusion: "success" }, { name, conclusion: "cancelled" }];
  validation.conclusion = "failure";
  for (const [job, conclusion, steps, transient] of [
    ["test", "failure", broke("Install dependencies"), true],
    ["test", "failure", broke("Post Run actions/setup-node@v4"), true],
    ["test", "timed_out", cut("Build and test portfolio"), true],
    ["test", "timed_out", [...broke("Build and test portfolio"), { name: "Upload failure artifacts", conclusion: "cancelled" }], false],
    ["test", "failure", [{ name: "Build and test portfolio", conclusion: "cancelled" }], true],
    ["attest", "failure", broke("Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262"), true],
    ["handoff", "failure", broke("Promote the verified draft for heartbeat review"), false],
    ["handoff", "failure", broke("Post Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262"), true],
    ["handoff", "failure", [{ name: "Promote the verified draft for heartbeat review", conclusion: "success" },
      { name: "Post Run actions/checkout@11d5960a326750d5838078e36cf38b85af677262", conclusion: "failure" }], false],
    ["test", "failure", broke("Build and test portfolio"), false],
    ["test", "failure", broke("Verify the factory draft from trusted main"), false],
    ["test", "failure", broke("Test data scripts"), false],
    ["test", "failure", [], false],
    ["attest", "timed_out", broke("Verify candidate assertion failures"), false],
    ["attest", "failure", broke("Verify candidate assertion failures"), false]
  ]) {
    stop(job, conclusion, steps);
    assert.equal(transientCheck(validation, ci), transient, `${job} ${conclusion} ${steps.at(-1)?.name}`);
  }
  stop("test", "failure", broke("Install dependencies"));
  for (const change of [{ conclusion: "cancelled" }, { conclusion: "success" }, { run_attempt: 2 }, { actor: { login: "person" } }]) {
    assert.equal(transientCheck({ ...validation, ...change }, ci), false, JSON.stringify(change));
  }
  assert.equal(transientCheck(validation, [{ ...ci[0], status: "in_progress" }, ...ci.slice(1)]), false);
  assert.equal(transientCheck(validation, [{ ...ci[0], head_sha: head }, ...ci.slice(1)]), false);

  pr.body = `https://github.com/${name}/actions/runs/${target.source}\n${pr.body}`;
  for (const hold of ["hold", "factory-hold", "parked"]) {
    const labels = pr.labels;
    pr.labels = [...(labels ?? []), { name: hold }];
    assert.match(await checkNewDraft(github, source, [pr]), /Draft held/, `a ${hold} draft keeps its retry until resumed`);
    pr.labels = labels;
  }
  assert.equal(calls.length, 0);
  assert.match(await checkNewDraft(github, source, [pr]), /after a service failure/);
  assert.deepEqual(calls.map(([action, options]) => [action, options.inputs]), [["dispatch", context.payload.inputs]]);
  history.push({ ...validation, id: 40, status: "in_progress", conclusion: null });
  assert.match(await checkNewDraft(github, source, [pr]), /already checked/);
  Object.assign(history[1], { status: "completed", conclusion: "failure" });
  assert.match(await checkNewDraft(github, source, [pr]), /already checked/, "a second loss stands");
  history.pop();
  stop("test", "failure", broke("Build and test portfolio"));
  assert.match(await checkNewDraft(github, source, [pr]), /already checked/, "a red suite is a result");
  assert.equal(calls.length, 1);

  const jobs = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === 40
    ? { data: { jobs: green, total_count: green.length } } : jobs(args);
  history.push({ ...validation, id: 40, conclusion: "success" });
  pr.draft = false;
  const plan = () => deliveryPlan(github, [{ ...pr, pull_request: {} }]);
  assert.equal((await plan()).status.state, "held", "a retry cannot replace a red result");
  stop("test", "failure", broke("Install dependencies"));
  assert.equal((await plan()).request.inputs.factory_resume, "40", "the decisive retry is the delivery evidence");
});

test("a draft held past the 24-hour completion sweep keeps its unused service retry once resumed", async (t) => {
  const f = fixture();
  f.validation.conclusion = "failure";
  f.ci.splice(0, f.ci.length, { ...f.ci[0], conclusion: "failure",
    steps: [{ name: "Set up job", conclusion: "success" }, { name: "Install dependencies", conclusion: "failure" }] },
  ...f.ci.slice(1).map((job) => ({ ...job, conclusion: "skipped", steps: [] })));
  f.pr.body = `https://github.com/${name}/actions/runs/${target.source}\n${f.pr.body}`;
  f.github.rest.pulls.list = () => {};
  const pages = f.github.paginate;
  f.github.paginate = (method, args) => method === f.github.rest.pulls.list ? [f.pr] : pages(method, args);
  const checks = () => f.calls.filter(([, options]) => options?.workflow_id === "test-portfolio.yml");
  // Two days after the source run, so the completion sweep no longer lists it.
  const tick = () => reconcilePortfolio(f.github, Date.parse("2026-12-17T12:22:00Z"));
  f.pr.labels.push({ name: "parked" });
  await tick();
  assert.deepEqual(checks(), [], "a held draft keeps its retry");
  f.pr.labels.pop();
  // A hold that lands while the earlier attempt is read still keeps the retry.
  const jobs = f.github.rest.actions.listJobsForWorkflowRun;
  let lookups = 0;
  f.github.rest.actions.listJobsForWorkflowRun = (args) => {
    if (args.run_id === f.validation.id && !lookups++) f.pr.labels.push({ name: "parked" });
    return jobs(args);
  };
  await tick();
  assert.deepEqual(checks(), [], "a hold during the job lookup keeps the retry");
  assert.equal(lookups, 1);
  f.pr.labels.pop();
  // So does a push or leaving draft in that window: that revision gets its own check.
  const get = f.github.rest.pulls.get;
  for (const change of [{ head: { ...f.pr.head, sha: "f".repeat(40) } }, { draft: false }]) {
    let live;
    f.github.rest.actions.listJobsForWorkflowRun = (args) => {
      if (args.run_id === f.validation.id) live ??= { ...f.pr, ...change };
      return jobs(args);
    };
    f.github.rest.pulls.get = (args) => ({ data: live ?? get(args).data });
    await tick();
    assert.ok(live, "the earlier attempt was read");
    assert.deepEqual(checks(), [], `${Object.keys(change)} changed during the job lookup`);
  }
  f.github.rest.pulls.get = get;
  f.github.rest.actions.listJobsForWorkflowRun = jobs;
  await tick();
  assert.deepEqual(checks().map(([, options]) => options.inputs), [context.payload.inputs]);
  f.history.push({ ...f.validation, id: 40, status: "in_progress", conclusion: null });
  await tick();
  assert.equal(checks().length, 1, "the retry is spent once");
  // The queued retry sits behind a full page of other checks.
  const filler = Array.from({ length: 100 }, (_, i) => ({ ...f.validation, id: 1000 + i, display_title: `Validate factory draft 99 at ${head}` }));
  const list = f.github.rest.actions.listWorkflowRuns;
  let drift = 0;
  f.github.rest.actions.listWorkflowRuns = (args) => {
    if (args.workflow_id !== "test-portfolio.yml" || args.event === "pull_request") return list(args);
    const rows = [...filler, ...f.history];
    const page = args.page ?? 1;
    return { data: { total_count: rows.length + (page > 1 ? drift : 0), workflow_runs: rows.slice((page - 1) * 100, page * 100) } };
  };
  await tick();
  assert.equal(checks().length, 1, "the queued check on page two still counts");
  const warn = t.mock.method(console, "warn", () => {});
  drift = 1;
  await tick();
  assert.equal(checks().length, 1, "an unreadable history holds the draft");
  assert.ok(warn.mock.calls.some(({ arguments: [message] }) => /^Held draft #21: Incomplete /.test(message)));
  // Inside the 24-hour sweep the same unreadable history holds only this draft; the tick goes on.
  const sweep = f.github.rest.actions.listWorkflowRuns;
  f.github.rest.actions.listWorkflowRuns = (args) => args.workflow_id === "portfolio-factory.lock.yml" && !args.page
    ? { data: { total_count: 1, workflow_runs: [f.source] } } : sweep(args);
  warn.mock.resetCalls();
  await assert.doesNotReject(reconcilePortfolio(f.github, Date.parse("2026-12-14T13:00:00Z")), "the sweep finishes its tick");
  assert.equal(checks().length, 1);
  assert.ok(warn.mock.calls.some(({ arguments: [message] }) => /^Held draft #21: Incomplete /.test(message)));
});

test("a draft whose reassessment the sweep saw gets one check, not a second from its older source", async (t) => {
  const { github, worker, runs, dispatches, pr, source } = reviewGapFixture();
  Object.assign(worker, { status: "completed", conclusion: "success" });
  runs.push(worker);
  github.rest.pulls.list = () => {};
  const pages = github.paginate;
  github.paginate = (method, params) => method === github.rest.pulls.list ? [pr] : pages(method, params);
  // The source has just left the sweep; its reassessment has not.
  const tick = Date.parse(source.created_at) + 24 * 3_600_000 + 60_000;
  assert.ok(Date.parse(worker.created_at) >= tick - 24 * 3_600_000);
  t.mock.method(Date, "now", () => tick);
  await reconcilePortfolio(github, tick, true).catch(() => {});
  const checks = dispatches.filter((d) => d.workflow_id === "test-portfolio.yml");
  assert.deepEqual(checks.map((d) => d.inputs), [context.payload.inputs]);
});

test("delivery never retries red CI, unverified publication, human holds, or an ineligible origin", async () => {
  for (const change of [
    (f) => { f.ci[0].conclusion = "failure"; }, (f) => { f.ci[1].conclusion = "skipped"; },
    (f) => { f.ci.pop(); }, (f) => { f.validation.run_attempt++; },
    (f) => { f.pr.labels.push({ name: "hold" }); }, (f) => { f.pr.head.sha = base; },
    (f) => { f.pr.user.login = "person"; }, (f) => { f.source.actor = { login: "person" }; },
    (f) => { f.comments.push({ user: { type: "User" }, body: "Hold for review" }); },
    (f) => { f.review.has_any_findings = true; }, (f) => { f.native.conclusion = "failure"; },
    (f) => { f.native.pull_requests[0].head.sha = merged; }, (f) => { f.main.protected = true; }
  ]) {
    const f = fixture();
    f.pr.draft = false;
    change(f);
    const plan = await deliveryPlan(f.github, [{ ...f.pr, pull_request: {} }]);
    assert.equal(plan?.request, undefined, String(change));
    assert.equal(plan?.handoff, undefined, String(change));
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
  const previous = structuredClone(ci.slice(0, 2));
  if (draft) {
    previous[0].conclusion = "failure";
    previous[0].steps = previous[0].steps.filter((s) => s.name !== "Verify actual factory regression execution");
    previous[0].steps[6] = { name: "Build and test portfolio", conclusion: "failure" };
    previous[1].steps = [{ name: "Verify candidate assertion failures", conclusion: "success" }];
  } else {
    check.conclusion = "success";
    previous.push({ ...previous[1], name: "handoff" });
  }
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
    version: 1, repository: name, generatedAt: new Date(now).toISOString(), policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 30 },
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
    if (args.workflow_id === "deploy.yml" || args.event === "pull_request") return list(args);
    const since = Date.parse(args.created.slice(2));
    const matching = (args.workflow_id === "test-portfolio.yml" ? checks : runs).filter((r) => Date.parse(r.created_at) >= since);
    return { data: { workflow_runs: matching, total_count: matching.length } };
  };
  actions.createWorkflowDispatch = (args) => args.workflow_id === "deploy.yml" ? dispatch(args) : dispatches.push(args);
  issues.createComment = (args) => calls.push(["comment", args]);
  pulls.update = (args) => calls.push(["close", args]);
  github.graphql = (query, params) => {
    if (query.includes("updateRefs(") && prior.pull_request) {
      const [candidate, parent, main] = params.input.refUpdates;
      assert.deepEqual(parent, { name: "refs/heads/factory/previous", beforeOid: revision, afterOid: revision, force: false });
      if (draft) prior.base = { ...prior.base, sha: merged };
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

test("each red draft or exact review finding gets one dispatch and a fresh head evaluation before superseding", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-14T13:30:00Z"));
  for (const draft of [true, false]) {
    const f = returnedProposal(draft);
    const { github, now, dispatches, source, queue, pr, calls, key } = f;
    const status = { reason: draft ? "ci" : "review", evaluation: 4, round: 1 };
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
    f.checks.push({ ...f.check, id: target.validation, conclusion: "failure", created_at: source.updated_at, display_title: `Validate factory draft 21 at ${head}` });
    await checkNewDraft(github, source, [pr]);
    assert.equal(dispatches.length, 2);
    assert.deepEqual(await repairStatus(github, queue, now), { ...status, state: "stopped", attempt: source.id });
    f.checks[1].status = "in_progress";
    f.checks[1].conclusion = null;
    await release(github, () => {});
    assert.deepEqual(calls.map(([action]) => action), ["ready", "prepare", "merge", "deploy", "comment", "close"]);
    assert.equal(calls.at(-1)[1].pull_number, 10);
  }
});

function reviewGapFixture() {
  const f = returnedProposal();
  f.start();
  const { source, pr, github, origin, ledger } = f;
  const now = Date.parse("2026-12-14T14:00:00Z");
  ledger.generatedAt = new Date(now).toISOString();
  source.conclusion = "failure";
  const publisher = JSON.stringify({ key: "safe_outputs", check_run_id: "77" });
  pr.body = pr.body.replace('"run_attempt":"1"', `"run_attempt":"1","publishing_job":${publisher}`);
  Object.assign(pr, { comments: 0, review_comments: 0, locked: false, pull_request: {} });
  f.queue.push(pr);
  const reviewJobs = structuredClone(origin);
  const pass = (name) => ({ name, conclusion: "success" });
  reviewJobs[0].steps = [pass("Check the factory backlog"), pass("Enforce shared paid admission")];
  reviewJobs[1].steps = [pass("Execute GitHub Copilot CLI"), pass("Verify ordered read-only review")];
  Object.assign(origin[1], { conclusion: "failure", steps: [pass("Execute GitHub Copilot CLI"), pass("Redact secrets in logs"),
    { name: "Separate approved and unreviewed work before teardown", conclusion: "failure" }] });
  Object.assign(origin[3], { id: 77, started_at: source.created_at, completed_at: source.updated_at });
  const worker = { ...source, id: 22, created_at: ledger.generatedAt, status: "in_progress", conclusion: null,
    display_title: `Portfolio reassess 21-19-${head}` };
  const jobs = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === worker.id
    ? { data: { jobs: reviewJobs, total_count: reviewJobs.length } } : jobs(args);
  const schedule = (upkeep = true) => requestMissedSlot(github, now, true, false, undefined, upkeep);
  return { ...f, worker, now, schedule, reviewJobs };
}

test("a verified reassessment warns on day six of the original source, not the later review", async () => {
  const { github, pr, worker, source, validation, reviewJobs } = reviewGapFixture();
  Object.assign(worker, { status: "completed", conclusion: "success" });
  github.rest.actions.listWorkflowRuns = ({ workflow_id }) => {
    const rows = workflow_id === "portfolio-factory.lock.yml" ? [worker, source]
      : workflow_id === "test-portfolio.yml" ? [validation] : [];
    return { data: { total_count: rows.length, workflow_runs: rows } };
  };
  github.rest.pulls.listFiles = () => {};
  github.paginate = (method) => method === github.rest.pulls.listFiles ? [{ filename: "src/app.ts" }] : [];
  const start = Date.parse(source.created_at), day = 86400000;
  const lookup = async () => (await portfolioFlow(github, { runs: [] }, [pr], [], start + 6 * day)).tickets[0];
  assert.equal((await lookup()).historyUntil, new Date(start + 7 * day).toISOString());
  reviewJobs[1].steps[1].conclusion = "failure";
  assert.equal((await lookup()).historyUntil, undefined);
});

test("one read-only recovery reconnects a postflight-failed replacement to normal CI, handoff and pinned delivery", async (t) => {
  const { schedule, dispatches, worker, github, runs, now, pr, queue, calls, checks, reviewJobs } = reviewGapFixture();
  t.mock.method(Date, "now", () => now);
  assert.equal((await repairStatus(github, queue, now)).state, "stopped", "an unverified draft is not progressing through CI");
  await schedule(false);
  assert.equal(dispatches.length, 0);
  await schedule();
  const inputs = { mode: "reassess", issue: "21", assignment: `19-${head}`, publish: "false" };
  assert.deepEqual(dispatches.map((d) => d.inputs), [inputs]);
  runs.push(worker);
  const admit = (change) => admitPortfolio(github, { ...context, runId: worker.id },
    { ...inputs, publish: false, autoMerge: true, upkeep: true, ...change }, now);
  const { reassessment } = await admit();
  assert.equal(reassessment.parent.number, 10);
  assert.equal(reassessment.nativeCI, 88);
  for (const change of [{ publish: true }, { autoMerge: false }, { upkeep: false }, { assignment: `19-${base}` }, { peer: "3" }]) {
    await assert.rejects(admit(change));
  }
  worker.actor = { login: "other" };
  await assert.rejects(admit(), /Unverified/);
  worker.actor = { login: bot };
  await assert.rejects(verifyOrigin(github, target), /successful automatic/);
  Object.assign(worker, { status: "completed", conclusion: "success" });
  await reconcileSource(github, worker, true, [pr]);
  assert.deepEqual(dispatches[1].inputs, context.payload.inputs);
  checks.push({ ...worker, id: 33, path: ".github/workflows/test-portfolio.yml", display_title: `Validate factory draft 21 at ${head}` });
  assert.equal((await repairStatus(github, queue, now)).state, "proposed");
  await reconcileSource(github, worker, true, [pr]);
  assert.equal(dispatches.length, 2);
  assert.equal((await verifyOrigin(github, target)).reassessment.id, worker.id);
  for (const record of [worker, reviewJobs[1].steps[1], reviewJobs[2]]) {
    record.conclusion = "failure";
    await assert.rejects(verifyOrigin(github, target), /successful automatic/);
    record.conclusion = "success";
  }
  runs.push({ ...worker, id: 23 });
  await assert.rejects(verifyOrigin(github, target), /successful automatic/);
  runs.pop();
  await promotePortfolio(github, target);
  assert.equal((await deliveryPlan(github, queue)).request.inputs.factory_run, "19");
  await deliverPortfolio(github, { ...recovery, proof: { preview, tree } }, () => {});
  assert.deepEqual(calls.map(([action]) => action), ["ready", "prepare", "merge", "deploy", "comment", "close"]);
});

test("reassessment cannot purchase a retry for a changed, held, unverified or previously attempted proposal", async () => {
  for (const change of [
    (f) => { f.pr.comments++; }, (f) => { f.pr.draft = false; }, (f) => { f.pr.labels.push({ name: "factory-hold" }); },
    (f) => { f.pr.locked = true; }, (f) => { f.origin[3].id++; }, (f) => { f.origin[2].conclusion = "failure"; },
    (f) => { f.native.conclusion = "failure"; },
    (f) => { f.origin[1].steps[0].conclusion = "failure"; }, (f) => { f.origin[1].steps.pop(); },
    (f) => { f.source.run_attempt++; }, (f) => { f.source.path = ".github/workflows/other.yml"; },
    (f) => { f.ledger.budget.complete = false; }, (f) => { f.ledger.budget.knownCredits = 9999; },
    (f) => { f.runs.push({ ...f.worker, status: "completed", conclusion: "failure", created_at: f.source.updated_at }); }
  ]) {
    const f = reviewGapFixture();
    change(f);
    await f.schedule();
    assert.deepEqual(f.dispatches, [], String(change));
  }
});

test("a reassessment whose session never ran is retried once after an hour, and only that retry can complete the proof", async (t) => {
  const { github, worker, runs, dispatches, ledger, reviewJobs, checks, pr } = reviewGapFixture();
  const at = (time) => Date.parse(`2026-12-14T${time}:00Z`);
  t.mock.method(Date, "now", () => at("15:12"));
  const lost = structuredClone(reviewJobs);
  lost[1] = { ...lost[1], conclusion: "failure", steps: [{ name: "Execute GitHub Copilot CLI", conclusion: "skipped" },
    { name: "Install locked dependencies", conclusion: "failure" }] };
  for (const job of lost.slice(2, 4)) Object.assign(job, { conclusion: "skipped", steps: [] });
  Object.assign(worker, { status: "completed", conclusion: "failure", updated_at: "2026-12-14T14:10:00Z" });
  runs.push(worker);
  const retry = { ...worker, id: 23, created_at: "2026-12-14T15:11:00Z", status: "in_progress", conclusion: null };
  const jobs = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === worker.id ? { data: { jobs: lost, total_count: lost.length } }
    : args.run_id === retry.id ? { data: { jobs: reviewJobs, total_count: reviewJobs.length } } : jobs(args);
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { total_count: 0, artifacts: [] } });
  const schedule = (time) => {
    ledger.generatedAt = new Date(at(time)).toISOString();
    return requestMissedSlot(github, at(time), true, false, undefined, true);
  };
  await schedule("14:40");
  assert.deepEqual(dispatches, [], "wait out the quiet hour");
  const assigned = worker.display_title;
  worker.display_title = `Portfolio reassess 21-19-${base}`;
  await schedule("15:10");
  assert.deepEqual(dispatches, [], "an attempt on another head cannot fund this one");
  worker.display_title = assigned;
  await schedule("15:10");
  const inputs = { mode: "reassess", issue: "21", assignment: `19-${head}`, publish: "false" };
  assert.deepEqual(dispatches.map((d) => d.inputs), [inputs]);
  runs.push(retry);
  const { reassessment } = await admitPortfolio(github, { ...context, runId: retry.id },
    { ...inputs, publish: false, autoMerge: true, upkeep: true }, at("15:12"));
  assert.equal(reassessment.parent.number, 10);
  Object.assign(retry, { status: "completed", conclusion: "success" });
  await reconcileSource(github, retry, true, [pr]);
  assert.deepEqual(dispatches[1].inputs, context.payload.inputs);
  checks.push({ ...retry, id: 33, path: ".github/workflows/test-portfolio.yml", display_title: `Validate factory draft 21 at ${head}` });
  assert.equal((await verifyOrigin(github, target)).reassessment.id, retry.id);
  lost[1].steps[0].conclusion = "success";
  await assert.rejects(verifyOrigin(github, target), /successful automatic/, "a completed session cannot be re-rolled");
  lost[1].steps[0].conclusion = "failure";
  await assert.rejects(verifyOrigin(github, target), /successful automatic/, "a failed session may have recorded a result");
});

function emptyRepair() {
  const f = returnedProposal();
  f.start();
  const { github, source, origin, queue } = f;
  source.conclusion = "failure";
  const lost = structuredClone(origin);
  lost[1] = { ...lost[1], conclusion: "failure", steps: [{ name: "Execute GitHub Copilot CLI", conclusion: "skipped" },
    { name: "Install locked dependencies", conclusion: "failure" }] };
  for (const job of lost.slice(2, 4)) Object.assign(job, { conclusion: "skipped", steps: [] });
  const jobs = github.rest.actions.listJobsForWorkflowRun;
  github.rest.actions.listJobsForWorkflowRun = (args) => [source.id, 20].includes(args.run_id)
    ? { data: { jobs: lost, total_count: lost.length } } : jobs(args);
  const artifacts = [];
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { total_count: artifacts.length, artifacts } });
  const published = [];
  const paginate = github.paginate;
  github.paginate = (method, params) => method === github.rest.issues.listForRepo && params?.state === "all"
    ? [...queue, ...published] : paginate(method, params);
  const at = (time) => Date.parse(`2026-12-14T${time}:00Z`);
  return { ...f, lost, artifacts, published, at, status: (time) => repairStatus(github, queue, at(time)) };
}

test("an admitted repair whose agent never ran gets one same-key attempt after an hour; any session result stands", async (t) => {
  const f = emptyRepair();
  const { github, at, status, ledger, dispatches, runs, source, key } = f;
  t.mock.method(Date, "now", () => at("14:30"));
  assert.equal((await status("14:00")).state, "stopped", "wait out the quiet hour");
  assert.deepEqual(await status("14:20"), { reason: "ci", evaluation: 4, round: 1, state: "queued" });
  ledger.generatedAt = new Date(at("14:30")).toISOString();
  await requestMissedSlot(github, at("14:30"), true);
  assert.deepEqual(dispatches.map((d) => d.inputs), [{ mode: "investigate", publish: "true", repair: key }]);
  const retry = { ...source, id: 20, created_at: "2026-12-14T14:31:00Z", updated_at: "2026-12-14T14:31:00Z",
    status: "in_progress", conclusion: null };
  runs.push(retry);
  const options = { mode: "investigate", issue: "", publish: true, repair: key, autoMerge: true };
  const admission = await admitPortfolio(github, { ...context, runId: retry.id }, options, at("14:32"));
  assert.deepEqual([admission.allow, admission.repair.key, admission.repair.retry, admission.repair.attempt], [true, key, 1, undefined]);
  assert.deepEqual(await status("14:40"), { reason: "ci", evaluation: 4, round: 1, state: "requested", attempt: 20 });
  Object.assign(retry, { status: "completed", conclusion: "failure", updated_at: "2026-12-14T14:50:00Z" });
  assert.equal((await status("18:00")).state, "stopped", "one paid retry per key");
  runs.pop();

  for (const change of [
    (r) => { r.lost[1].steps[0].conclusion = "success"; }, (r) => { r.lost[1].steps[0].conclusion = "failure"; },
    (r) => { r.lost[2].conclusion = "failure"; },
    (r) => { r.lost[0].conclusion = "failure"; }, (r) => { r.lost.splice(1, 1); },
    (r) => { r.lost[1].steps = []; }, (r) => { r.lost[1].steps = [{ name: "Set up job", conclusion: "success" }]; },
    (r) => { r.lost[1].steps.push({ ...r.lost[1].steps[0] }); },
    // The baseline, staging and integrity gates before the session are results, not lost runs.
    (r) => { r.lost[1].steps[1].name = "Compare view baseline outside the agent sandbox"; },
    (r) => { r.lost[1].steps[1].name = "Stage the assigned finding or rejected proposal outside the application"; },
    (r) => { r.lost[1].steps.push({ name: "Check the unchanged automation before maintenance", conclusion: "failure" }); },
    (r) => { r.lost[1].steps[1] = { name: "Compare view baseline outside the agent sandbox", conclusion: "cancelled" }; },
    (r) => { r.lost[1].steps.pop(); },
    (r) => { r.artifacts.push({ name: "factory-rejected-candidate" }); },
    (r) => { r.published.push({ number: 30, body: r.pr.body }); },
    (r) => { r.source.conclusion = "cancelled"; }, (r) => { r.source.conclusion = "success"; }
  ]) {
    const r = emptyRepair();
    change(r);
    assert.equal((await r.status("14:20")).state, "stopped", String(change));
  }
  const r = emptyRepair();
  r.lost[1].conclusion = "timed_out";
  assert.equal((await r.status("14:20")).state, "queued", "a job timeout before the session ends is still empty");
  r.lost[1].steps[1] = { name: "Download container images", conclusion: "cancelled" };
  assert.equal((await r.status("14:20")).state, "queued", "so is a timeout while pulling the sandbox");
  const lock = readFileSync(path.join(root, ".github/workflows/portfolio-factory.lock.yml"), "utf8").replace(/\r\n/g, "\n");
  for (const name of [...agentSetupSteps].filter((entry) => entry !== "Set up job")) {
    assert.ok(lock.includes(`name: ${name}\n`), `compiled agent step: ${name}`);
  }
});

test("an investigation closes only the exact verified finding after independent review and green integration", async (t) => {
  const f = returnedProposal();
  const { github, prior, initial, source, pr, queue, calls, origin, now } = f;
  t.mock.method(Date, "now", () => now);
  delete prior.pull_request;
  const publisher = { key: "safe_outputs", check_run_id: "98" };
  prior.body = prior.body.replace('"run_attempt":"1"', `"run_attempt":"1","publishing_job":${JSON.stringify(publisher)}`);
  Object.assign(prior, { user: { login: bot, type: "Bot" }, updated_at: prior.created_at, comments: 0, locked: false });
  const original = github.rest.actions.listJobsForWorkflowRun;
  const jobs = structuredClone(origin);
  Object.assign(jobs[3], { id: 98, started_at: initial.created_at, completed_at: initial.updated_at });
  github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === initial.id
    ? { data: { jobs, total_count: jobs.length } } : original(args);
  github.rest.actions.listWorkflowRunArtifacts = () => ({ data: { artifacts: [], total_count: 0 } });
  await requestMissedSlot(github, now, true);
  const key = f.dispatches[0].inputs.repair;
  f.start();
  source.display_title = `Portfolio repair ${key}`;
  queue.push({ ...pr, pull_request: {} });
  prior.updated_at = source.updated_at;
  await assert.rejects(promotePortfolio(github, target), /must be closed/);
  pr.body += "\nCloses #10";
  const body = prior.body;
  prior.body = `Updated request\n${body}`;
  await assert.rejects(promotePortfolio(github, target), /parent/);
  prior.body = body;
  assert.deepEqual(calls, []);
  await release(github, () => {});
  assert.deepEqual(calls.map(([name]) => name), ["ready", "prepare", "merge", "deploy"]);
  assert.match(calls[1][1].message, /^Closes #10$/m);
});

test("a newly rejected replacement can advance only along its verified chain of pinned predecessors", async (t) => {
  const f = returnedProposal();
  f.start();
  f.queue.push({ ...f.pr, pull_request: {} });
  const later = { ...f.check, id: 89, created_at: "2026-12-14T13:15:00Z",
    display_title: `Validate factory draft 21 at ${head}` };
  f.checks.push(later);
  const actions = f.github.rest.actions;
  const original = actions.listJobsForWorkflowRun;
  actions.listJobsForWorkflowRun = (args) => args.run_id === later.id
    ? { data: { total_count: f.previous.length, jobs: f.previous } } : original(args);
  const after = Date.parse("2026-12-14T14:15:00Z");
  t.mock.method(Date, "now", () => after);
  const select = () => findRepair(f.github, f.queue, { now: after, base });
  const next = await select();
  assert.equal(next.key, `ci-10-19-89-${head}`);
  assert.equal(next.round, 2);
  assert.deepEqual(await repairStatus(f.github, f.queue, after), { reason: "ci", state: "queued", evaluation: 89, round: 2 });
  assert.equal(next.attempt, undefined);
  assert.equal(next.number, 21);
  assert.deepEqual(next.branches.map((entry) => entry.revision), [f.prior.head.sha, head]);
  const worker = { ...f.source, id: 90, display_title: `Portfolio repair ${next.key}` };
  f.runs.push(worker);
  const recover = () => replacementParent(f.github, worker, { source: 90, base, number: 31 }, f.queue);
  assert.equal((await recover()).attempt, 90);
  f.prior.labels.push({ name: "hold" });
  assert.equal(await recover(), false, "an earlier human hold invalidates even the newest replacement");
  f.prior.labels.pop();
  f.previous[1].steps[0].conclusion = "skipped";
  assert.equal(await select(), null, "no chain without the exact assertion attestation");
});

test("a failing assertion on the refreshed merge sends the ready PR back to the builder with the new evidence", async () => {
  const f = returnedProposal(false);
  const newer = "4".repeat(40);
  f.main.commit.sha = newer;
  f.comments.length = 0;
  f.inline.length = 0;
  f.checks.push({ ...f.check, id: 55, head_sha: newer, conclusion: "failure",
    display_title: `Resume factory delivery 10 at ${f.prior.head.sha}` });
  const previousJobs = f.github.rest.actions.listJobsForWorkflowRun;
  const refreshed = structuredClone(f.previous.slice(0, 2));
  for (const job of refreshed) job.head_sha = newer;
  refreshed[0].conclusion = "failure";
  refreshed[0].steps = refreshed[0].steps.filter((s) => s.name !== "Verify actual factory regression execution");
  refreshed[0].steps[6].conclusion = "failure";
  refreshed[1].steps = [{ name: "Verify candidate assertion failures", conclusion: "success" }];
  f.github.rest.actions.listJobsForWorkflowRun = (args) => args.run_id === 55
    ? { data: { total_count: 2, jobs: refreshed } } : previousJobs(args);
  await requestMissedSlot(f.github, f.now, true);
  assert.deepEqual(f.dispatches.map((d) => d.inputs.repair), [`ci-10-3-55-${f.prior.head.sha}`]);
  refreshed[1].steps[0].conclusion = "failure";
  await requestMissedSlot(f.github, f.now, true);
  assert.equal(f.dispatches.filter((entry) => entry.inputs.repair).length, 1);
  assert.equal(f.dispatches.length, 1, "an unverified failure holds discovery rather than triggering another investigation");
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
    assert.deepEqual(f.dispatches.filter((entry) => entry.inputs.repair), [], String(change));
    if (!f.ledger.budget.complete || f.ledger.budget.knownCredits >= 10000 || !f.ledger.policy.recurring ||
        f.ledger.projects[1].runs.length) assert.deepEqual(f.dispatches, [], "a budget hold applies to all work");
  }
  const f = returnedProposal(false);
  await requestMissedSlot(f.github, f.now, false);
  f.comments[0].body = f.comments[0].body.replace(f.prior.head.sha, head);
  await requestMissedSlot(f.github, f.now, true);
  assert.deepEqual(f.dispatches.filter((entry) => entry.inputs.repair), []);
});

test("a supervised ticket cannot hide a verified repair or stop a different ready draft at handoff", async (t) => {
  const item = { number: 186, state: "open", user: { login: "sidagarwal-labs" }, labels: [{ name: "software-factory" }] };
  const f = returnedProposal();
  t.mock.method(Date, "now", () => f.now);
  f.queue.push(item);
  await requestMissedSlot(f.github, f.now, true);
  assert.equal(f.dispatches[0].inputs.repair, f.key);
  const ready = fixture();
  ready.pr.draft = false;
  const plan = await deliveryPlan(ready.github, [item, { ...ready.pr, pull_request: {} }]);
  assert.equal(plan.request.inputs.factory_head, ready.pr.head.sha);
});

test("a human hold added during replacement evaluation stops publication and leaves both PRs open", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-14T13:30:00Z"));
  const f = returnedProposal();
  f.start();
  const prepare = f.github.rest.git.createCommit;
  f.github.rest.git.createCommit = (args) => {
    f.prior.labels.push({ name: "hold" });
    return prepare(args);
  };
  await assert.rejects(release(f.github, () => {}), /parent/);
  assert.deepEqual(f.calls.map(([action]) => action), ["ready", "prepare"]);
});

test("stale, missing or negative app review, pending checks and branch changes never merge", async () => {
  for (const change of [
    ({ app }) => { app.login = "someone-else"; }, ({ review }) => { review.commit_sha = base; },
    ({ review }) => { review.has_any_findings = true; }, ({ review }) => { review.has_unresolved_findings = true; },
    ({ decision }) => { decision.reviewThreads.nodes.push({ isResolved: false }); },
    ({ decision }) => { decision.reviewDecision = "REVIEW_REQUIRED"; }, ({ decision }) => { decision.headRefOid = merged; },
    ({ decision }) => { decision.potentialMergeCommit.oid = merged; }, ({ decision }) => { decision.potentialMergeCommit.parents.nodes.reverse(); },
    ({ fresh }) => { fresh[1].conclusion = "failure"; }, ({ native }) => { native.conclusion = "action_required"; },
    ({ checks }) => { checks.length = 0; },
    ({ reviews }) => { reviews.push({ state: "CHANGES_REQUESTED" }); },
    ({ checks }) => { checks[0].conclusion = "failure"; }, ({ statuses }) => { statuses.push({ state: "pending" }); },
    ({ main }) => { main.commit.sha = merged; }, ({ main }) => { main.protected = true; }
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(release(f.github, () => {}));
    assert.deepEqual(f.calls, [["ready"]]);
  }
});

test("a bot draft cannot close an unrelated standing order through its PR body", async () => {
  const f = fixture();
  f.decision.closingIssuesReferences.nodes.push({ number: 177, repository: { nameWithOwner: name } });
  f.pr.draft = false;
  await assert.rejects(deliverPortfolio(f.github, { ...recovery, proof: { preview, tree } }, () => {}), /unrelated issue/);
  assert.deepEqual(f.calls, []);
});

test("a base or head movement during the merge transaction cannot publish the prepared commit", async () => {
  const moved = "e".repeat(40);
  for (const ref of ["main", "head", "both"]) {
    const f = fixture();
    const graphql = f.github.graphql;
    f.github.graphql = (query, params) => {
      if (query.includes("updateRefs(")) {
        if (ref !== "head") {
          f.main.commit.sha = moved;
          f.activity.push({ ref: "refs/heads/main", before: base, after: moved, timestamp: new Date().toISOString() });
        }
        if (ref !== "main") f.pr.head.sha = "f".repeat(40);
      }
      return graphql(query, params);
    };
    const error = await release(f.github, () => {}).catch((caught) => caught);
    // Only main moving alone is drift the next cycle may revalidate.
    if (ref === "main") assert.ok(error.baseMoved === true && /Main moved after validation/.test(error.message), ref);
    else assert.ok(error.baseMoved !== true && /Something went wrong/.test(error.message), ref);
    assert.deepEqual(f.calls.map(([name]) => name), ["ready", "prepare"]);
    assert.notEqual(f.main.commit.sha, merged);
  }
  // GitHub's generic failure can follow our own update. main's log must show
  // another push replacing the base before GitHub answered.
  const pushed = (f, at = new Date()) => {
    f.main.commit.sha = moved;
    f.activity.push({ ref: "refs/heads/main", before: base, after: moved, timestamp: at.toISOString() });
  };
  const typed = (message, entry) => Object.assign(new Error(message), { name: "GraphqlResponseError", errors: [{ message, ...entry }] });
  for (const [label, failure, log, thrown, expected] of [
    ["a generic failure after our own update", (f) => {
      f.activity.push({ ref: "refs/heads/main", before: base, after: merged, timestamp: new Date().toISOString() },
        { ref: "refs/heads/main", before: merged, after: moved, timestamp: new Date().toISOString() });
      f.main.commit.sha = moved;
    }, true, staleRefs, /Something went wrong/],
    ["a push after a generic failure", (f) => pushed(f, new Date(Date.now() + 60_000)), false, staleRefs, /Something went wrong/],
    ["no recorded push", (f) => { f.main.commit.sha = moved; }, false, staleRefs, /Something went wrong/],
    // Another writer advancing main cannot explain an explicit refusal or a lost response.
    ["a permission refusal while main moved", pushed, false,
      () => typed("Resource not accessible by integration", { type: "FORBIDDEN", path: ["updateRefs"] }), /Resource not accessible/],
    ["a ruleset rejection while main moved", pushed, false,
      () => typed("Repository rule violations found for refs/heads/main."), /rule violations/],
    ["a lost response while main moved", pushed, false, () => new Error("socket hang up"), /socket hang up/],
    ["a typed error with the generic wording while main moved", pushed, false,
      () => typed(generic, { type: "UNPROCESSABLE" }), /Something went wrong/]
  ]) {
    const f = fixture();
    const graphql = f.github.graphql;
    f.github.graphql = (query, params) => {
      if (!query.includes("updateRefs(")) return graphql(query, params);
      if (log) graphql(query, params);
      failure(f);
      throw thrown();
    };
    const error = await release(f.github, () => {}).catch((caught) => caught);
    assert.ok(error.baseMoved !== true && expected.test(error.message), label);
  }
  const protectedMain = fixture();
  protectedMain.main.protected = true;
  const blocked = await release(protectedMain.github, () => {}).catch((caught) => caught);
  assert.ok(/protected/.test(blocked.message) && blocked.baseMoved !== true);
  const early = fixture();
  const ready = early.github.graphql;
  early.github.graphql = (query, params) => {
    if (query.startsWith("mutation") && !query.includes("updateRefs(")) early.main.commit.sha = moved;
    return ready(query, params);
  };
  const raced = await release(early.github, () => {}).catch((caught) => caught);
  assert.equal(raced.baseMoved, true);
  assert.deepEqual(early.calls.map(([name]) => name), ["ready"]);
});

test("never dispatch Pages for an unexpected merge, and never report a failed deployment as delivered", async () => {
  const f = fixture();
  f.github.rest.git.createCommit = () => ({ data: { sha: merged, tree: { sha: tree }, parents: [{ sha: base }] } });
  await assert.rejects(release(f.github, () => {}), /Unexpected merge tree/);
  assert.deepEqual(f.calls, [["ready"]]);
  const failed = fixture();
  const list = failed.github.rest.actions.listWorkflowRuns;
  failed.github.rest.actions.listWorkflowRuns = (args) => args.event === "pull_request" ? list(args) : ({ data: { workflow_runs: [
    { id: 34, head_sha: merged, actor: { login: bot }, status: "completed", conclusion: "failure" }
  ] } });
  await assert.rejects(release(failed.github, () => {}), /deployment 34 failed/);
});
