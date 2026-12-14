import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryTarget, deliverPortfolio } from "../factory-delivery.mjs";
import { verifySpecialists } from "../factory-delivery-evidence.mjs";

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
