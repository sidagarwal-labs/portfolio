import assert from "node:assert/strict";
import { test } from "node:test";
import { admitAssignment, approved, spladePin, verifiedControlFeedback } from "../factory-assignment.mjs";
import { requireCleanAssessment } from "../factory-assignment-check.mjs";
import { reconcileSource } from "../factory-cycle.mjs";
import { describeForkTeams, verifyForkSource } from "../factory-forks.mjs";
import { verifyReassessment } from "../factory-delivery-evidence.mjs";
import { rejectedInputs, rejection, retrievalInputs, seedReturn, verifyTestRevision } from "../factory-retrieval-return.mjs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const owner = "sidagarwal-labs";
const repo = { full_name: `${owner}/portfolio` };
const context = { actor: owner, sha: "a".repeat(40), ref: "refs/heads/main", eventName: "workflow_dispatch", runId: 50526133459 };

function assignment(issue) {
  const { id, pin } = approved[issue];
  const input = { issue, mode: "assignment", publish: false, assignment: pin };
  const run = {
    id: context.runId, actor: { login: owner }, event: context.eventName, run_attempt: 1, head_branch: "main",
    head_sha: context.sha, status: "in_progress", repository: repo, head_repository: repo,
    display_title: `Factory assignment ${issue} at ${pin}`, path: ".github/workflows/portfolio-factory.lock.yml"
  };
  const order = {
    number: Number(issue), state: "open", locked: false, user: { login: owner }, author_association: "OWNER",
    labels: ["software-factory", `factory-project:${id}`, "factory-pilot-approved"].map((name) => ({ name }))
  };
  const proposal = { number: 5909, html_url: "https://github.com/github/spec-kit/issues/5909", state: "open", locked: false,
    user: { login: "Kiborgik" }, labels: [], assignees: [], comments: 0, body: "Discussion, not a command" };
  const events = [];
  const matches = { incomplete_results: false, total_count: 0 };
  const heads = { [owner]: pin, github: pin, huggingface: pin };
  const github = { rest: {
    repos: {
      get: async (p) => ({ data: { full_name: `${p.owner}/${p.repo}`, default_branch: "main", private: false,
        disabled: false, archived: false, fork: p.owner === owner,
        parent: p.owner === owner ? { full_name: `huggingface/${id}` } : undefined } }),
      getBranch: async (p) => ({ data: { commit: { sha: heads[p.owner] } } })
    },
    issues: {
      get: async (p) => ({ data: p.issue_number === 5909 ? proposal : order }),
      listEventsForTimeline: async () => ({ data: events, headers: {} })
    },
    search: { issuesAndPullRequests: async () => ({ data: matches }) }
  } };
  const check = (change = {}, runs = [run]) => admitAssignment(github, context, { ...input, ...change }, runs);
  return { github, run, order, proposal, events, matches, heads, check };
}

function benchmark() {
  const f = assignment("258");
  const { run, order, github, matches, heads, events } = f;
  const created_at = "2026-12-28T08:00:00Z";
  Object.assign(run, { created_at, triggering_actor: run.actor });
  Object.assign(order, { node_id: "I_lab", created_at, updated_at: created_at, comments: 0, assignees: [] });
  const approval = { event: "labeled", node_id: "LE_grant", label: { name: "factory-pilot-approved" }, actor: { login: owner, type: "User" }, created_at };
  const receipt = { id: order.node_id, lastEditedAt: null, timelineItems: { nodes: [{ id: approval.node_id }] } };
  const upstream = { number: 638, html_url: "https://github.com/LiveBench/LiveBench/issues/638", state: "open",
    updated_at: "2026-12-25T19:11:50Z", comments: 0, labels: [], assignees: [], locked: false };
  const parser = { html_url: "https://github.com/LiveBench/LiveBench/pull/624", state: "open",
    head: { sha: "ad475efe18abc6f537441659ca9d80828e8c4b95" } };
  heads.LiveBench = approved[258].pin;
  Object.assign(matches, { total_count: 1, items: [parser] });
  events.push({ event: "cross-referenced", source: { issue: parser } });
  github.paginate = () => [approval];
  github.graphql = () => ({ repository: { issue: receipt } });
  github.rest.issues.get = ({ issue_number }) => ({ data: issue_number === 638 ? upstream : order });
  github.rest.pulls = { get: () => ({ data: parser }) };
  return { ...f, upstream, parser, approval, receipt };
}

test("the exact latest owner label survives GitHub's later issue update time, never a newer event or edit", async () => {
  const { check, run, order, approval, receipt } = benchmark();
  approval.created_at = "2026-12-28T08:02:31Z";
  order.updated_at = "2026-12-28T08:02:32Z";
  run.created_at = "2026-12-28T08:05:00Z";
  assert.deepEqual(await check(), { ...approved[258], number: 258 });
  for (const change of [{ id: "other" }, { lastEditedAt: approval.created_at },
    { timelineItems: { nodes: [{ id: "other" }] } }, { timelineItems: { nodes: [] } }]) {
    const original = { ...receipt };
    Object.assign(receipt, change);
    await assert.rejects(check(), /approval/);
    Object.assign(receipt, original);
  }
  approval.node_id = undefined;
  receipt.timelineItems.nodes = [{}];
  await assert.rejects(check(), /approval/);
});

test("Room 07 needs its own unedited owner grant, unchanged scorer and no new competing work", async () => {
  const { check, run, order, upstream, parser, approval, matches, heads, events } = benchmark();
  assert.deepEqual(await check(), { ...approved[258], number: 258 });
  for (const change of [{ issue: "638" }, { publish: true }, { mode: "fork" }, { peer: "1" }, { assignment: context.sha }]) {
    await assert.rejects(check(change));
  }
  await assert.rejects(check({}, [{ ...run, id: 7 }, run]), /fresh/);
  for (const [obj, key, value] of [
    [approval.actor, "login", "other"], [order, "updated_at", "2026-12-28T08:01:00Z"],
    [run, "created_at", "2027-01-04T08:00:00Z"], [upstream, "comments", 1], [upstream, "state", "closed"],
    [heads, "LiveBench", context.sha], [matches, "incomplete_results", true], [matches, "total_count", 2],
    [parser.head, "sha", context.sha]
  ]) {
    const original = obj[key];
    obj[key] = value;
    await assert.rejects(check(), /LiveBench|Benchmark|revision/);
    obj[key] = original;
  }
  events.push({ event: "connected" });
  await assert.rejects(check(), /competing/);
  order.labels.pop();
  await assert.rejects(check(), /approval/);
});

test("only an owner-staged benchmark gets one automatic CPU comparison; both runners must prove the exact check", async (t) => {
  const { run, github, order } = benchmark();
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, FACTORY_ENABLED: "true" };
  Object.assign(run, { status: "completed", conclusion: "success" });
  const bot = "github-actions[bot]";
  const digest = "c".repeat(64);
  const step = (name) => ({ name, conclusion: "success" });
  const job = (name) => ({ name, status: "completed", conclusion: "success", head_sha: context.sha, run_attempt: 1, steps: [] });
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion"].map(job);
  jobs[1].steps = ["Verify the owner assignment", "Retain reviewed benchmark proposal"].map(step);
  const checks = ["baseline", "candidate"].map((phase) => ({ ...job(`verify (${phase})`),
    steps: [step("Compare public table grades with and without Python optimization")] }));
  const validations = [], calls = [];
  github.rest.actions = {
    getWorkflowRun: () => ({ data: run }),
    listJobsForWorkflowRun: ({ run_id }) => {
      const rows = run_id === run.id ? jobs : checks;
      return { data: { jobs: rows, total_count: rows.length } };
    },
    listWorkflowRunArtifacts: () => ({ data: { total_count: 1, artifacts: [{ name: `factory-fork-258-${digest}`, expired: false }] } }),
    listWorkflowRuns: () => ({ data: { total_count: validations.length, workflow_runs: validations } }),
    createWorkflowDispatch: (request) => calls.push(request)
  };
  github.rest.repos.getBranch = ({ owner: org }) => ({ data: { commit: { sha: org === owner ? context.sha : approved[258].pin } } });
  const trigger = () => reconcileSource(github, run, true, []);
  jobs[1].steps[1].conclusion = "skipped";
  await trigger();
  assert.equal(calls.length, 0);
  jobs[1].steps[1].conclusion = "success";
  await trigger();
  assert.deepEqual(calls[0].inputs, { source: String(run.id), digest });
  assert.equal(calls[0].workflow_id, "factory-fork-checks.yml");
  const verify = { ...context, runId: run.id + 1, actor: bot, payload: { repository: repo, inputs: calls[0].inputs } };
  validations.push({ ...run, id: verify.runId, actor: { login: bot }, path: ".github/workflows/factory-fork-checks.yml",
    display_title: `Check fork ${run.id} at ${digest}` });
  await trigger();
  assert.equal(calls.length, 1);
  assert.deepEqual((await verifyForkSource(github, verify)).task, { ticket: 258, ...approved[258] });
  const snapshot = { benchmarkWatch: { state: "review" }, contributionProgress: [] };
  const observe = () => describeForkTeams(github, snapshot, { runs: [
    { id: run.id, assignment: 258, status: "completed", conclusion: "success", attempt: 1, createdAt: run.created_at }
  ] });
  await observe();
  assert.equal(snapshot.benchmarkWatch.check.state, "sign-off");
  checks[0].steps[0].conclusion = "skipped";
  await observe();
  assert.equal(snapshot.benchmarkWatch.check.state, "inspect");
  order.labels.pop();
  await assert.rejects(verifyForkSource(github, verify), /approval/);
  run.actor = { login: bot };
  await assert.rejects(verifyForkSource(github, verify), /source/);
});

test("owner staging is pinned, single-use and separate from pilot watches and automatic delivery", async () => {
  const { check, order, run, heads } = assignment("232");
  assert.deepEqual(await check(), { ...approved[232], number: 232, body: "Discussion, not a command" });
  for (const change of [{ publish: true }, { peer: "1" }, { order: "1" }, { mode: "investigate" }, { assignment: context.sha }]) {
    await assert.rejects(check(change));
  }
  for (const change of [{ run_attempt: 2 }, { actor: { login: "github-actions[bot]" } }, { head_sha: "b".repeat(40) }]) {
    await assert.rejects(check({}, [{ ...run, ...change }]), /fresh/);
  }
  await assert.rejects(check({}, [{ ...run, id: 7 }, run]), /fresh/);
  heads.github = context.sha;
  await assert.rejects(check(), /revision/);
  order.labels.pop();
  await assert.rejects(check(), /approval/);
});

test("a new discussion, an existing PR or incomplete duplicate results stop the Spec Kit assignment", async () => {
  const { check, proposal, matches, events } = assignment("232");
  assert.deepEqual(await check(), { ...approved[232], number: 232, body: proposal.body });
  events.push({ event: "connected" });
  await assert.rejects(check(), /linked work/);
  events.pop();
  proposal.comments = 1;
  await assert.rejects(check(), /discussion/);
  matches.incomplete_results = true;
  await assert.rejects(check(), /competing work/);
});

test("SPLADE is a separate owner-only order on matching mains, not a replay of the RRF grant", async (t) => {
  const { run, heads, check, order, matches } = assignment("233");
  const next = { ...run, display_title: `Factory assignment 233 at ${spladePin}` };
  const stage = (runs = [next], change = {}) => check({ assignment: spladePin, ...change }, runs);
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, FACTORY_COORDINATED: "true", FACTORY_SENTENCE_TRANSFORMERS: "false" };
  await assert.rejects(stage(), /not enabled/);
  process.env.FACTORY_SENTENCE_TRANSFORMERS = "true";
  heads.huggingface = spladePin;
  await assert.rejects(stage(), /revision/);
  heads[owner] = spladePin;
  assert.deepEqual(await stage(), { id: "sentence-transformers", number: 233, pin: spladePin, recipe: "splade" });
  await assert.rejects(stage([{ ...next, id: 1 }, next]), /fresh/);
  await assert.rejects(stage([next], { publish: true }), /fresh/);
  await assert.rejects(assignment("232").check({ assignment: spladePin }), /pin/);
  matches.total_count = 1;
  await assert.rejects(stage(), /competing work/);
  order.labels.pop();
  await assert.rejects(stage(), /approval/);
});

test("the exact HF rejection can receive one independent correction without replaying the original order", async (t) => {
  const { check, run, heads } = assignment("233");
  await assert.rejects(check(), /retired/);
  const next = { ...run, display_title: `Factory assignment 233 at ${rejection}` };
  const failed = { ...run, id: 50526133458, status: "completed", conclusion: "failure" };
  const change = { assignment: rejection };
  assert.deepEqual(await check(change, [failed, next]), { ...approved[233], number: 233, correction: rejection });
  await assert.rejects(check(change, [next]), /original/);
  await assert.rejects(check(change, [{ ...failed, conclusion: "success" }, next]), /original/);
  await assert.rejects(check(change, [failed, { ...next, id: 7 }, next]), /fresh/);
  await assert.rejects(check({ assignment: "a".repeat(64) }, [next]), /pin/);
  await assert.rejects(assignment("232").check(change), /pin/);
  heads[owner] = context.sha;
  await assert.rejects(check(change, [failed, next]), /revision/);
  assert.throws(() => verifyTestRevision("def test_weighting_direction(example):\nother content"), /Only the rejected/);
  const root = mkdtempSync(join(tmpdir(), "retrieval-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "input.json");
  writeFileSync(file, JSON.stringify({ builder: "untrusted", "test-author": "untrusted" }));
  assert.throws(() => seedReturn(root, file), /Wrong prior writer input/);
});

test("a recorded rejection cannot authenticate failed, missing, ambiguous or cross-writer operations", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "retrieval-session-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const session = join(root, "sandbox", "agent", "logs", "copilot-session-state", "run");
  mkdirSync(session, { recursive: true });
  const event = (type, agentId, data) => ({ type, agentId, data });
  const role = (type, id) => event(`subagent.${type}`, id, { agentName: `factory-${id}`, toolCallId: id });
  const path = "/worktrees/demo/examples/sparse_encoder/applications/retrieve_rerank/weighted_rrf.py";
  const create = event("tool.execution_start", "builder", { toolName: "create", toolCallId: "one",
    arguments: { path, file_text: "repeat repeat" } });
  const testFile = event("tool.execution_start", "test-author", { toolName: "create", toolCallId: "test",
    arguments: { path: "/worktrees/tests/tests/sparse_encoder/test_weighted_rrf_example.py", file_text: "synthetic" } });
  const edit = event("tool.execution_start", "builder", { toolName: "edit", toolCallId: "two",
    arguments: { path, old_str: "repeat", new_str: "changed" } });
  const done = (toolCallId, success = true) => event("tool.execution_complete", "builder", { toolCallId, success });
  const replay = (...operations) => {
    const events = [role("started", "builder"), role("started", "test-author"), ...operations,
      role("completed", "builder"), role("completed", "test-author"), role("started", "reviewer"),
      event("assistant.message", "reviewer", { content: `FACTORY_REVIEW REVISE ${rejection}` }),
      role("completed", "reviewer"), event("tool.execution_start", null, { toolName: "safeoutputs-report_incomplete", toolCallId: "end" }),
      event("tool.execution_complete", null, { toolCallId: "end", success: true }), { type: "session.shutdown" }];
    writeFileSync(join(session, "events.jsonl"), events.map((entry) => JSON.stringify(entry)).join("\n"));
    return rejectedInputs(root);
  };
  await assert.rejects(replay({ ...create, agentId: "test-author" }), /Unexpected retrieval writer/);
  await assert.rejects(replay(create, done("one", false)), /Unconfirmed/);
  await assert.rejects(replay(create, { ...done("one"), agentId: "test-author" }), /Unconfirmed/);
  await assert.rejects(replay(create, done("one"), edit, done("two")), /Ambiguous/);
  const both = [create, done("one"), testFile, { ...done("test"), agentId: "test-author" }];
  await assert.rejects(replay(...both, edit, done("unmatched")), /Incomplete/);
  await assert.rejects(replay(...both), /no longer matches its writer/);
});

test("retrieval rejects expired or mismatched artifact metadata before download", async () => {
  const artifact = { id: 17325154802, name: "agent", expired: false, workflow_run: { id: 50526133458 },
    digest: "sha256:9f7d8cab4ddc85e937642a352c2a90db6aabe387de4c0b810cd20d6f00ffbf7e" };
  for (const change of [{ id: 1 }, { expired: true }, { name: "usage" }, { workflow_run: { id: 1 } }, { digest: "sha256:other" }]) {
    const getArtifact = async () => ({ data: { ...artifact, ...change } });
    await assert.rejects(retrievalInputs({ rest: { actions: { getArtifact } } }, { repo }), /pinned unexpired/);
  }
});

test("the supervised control return requires the live exact-head finding and unedited owner verdict", () => {
  const url = `https://github.com/${repo.full_name}/pull/230`;
  const note = { url: `${url}#issuecomment-7873901148`, author: { login: owner }, authorAssociation: "OWNER",
    lastEditedAt: null, body: "## Supervisor verdict: REVISE\nOverlapping control" };
  const line = { url: `${url}#discussion_r4989710441`, author: { login: "copilot-pull-request-reviewer" },
    lastEditedAt: null, commit: { oid: approved[230].pin } };
  const thread = { isResolved: false, isOutdated: false, comments: { totalCount: 1, nodes: [line] } };
  const pr = { headRefOid: approved[230].pin, isDraft: true, reviewRequests: { totalCount: 0 },
    comments: { nodes: [note] }, reviewThreads: { totalCount: 1, nodes: [thread] } };
  assert.equal(verifiedControlFeedback(pr), note.body);
  for (const [object, field, value] of [
    [pr, "isDraft", false], [pr, "headRefOid", context.sha], [pr.reviewRequests, "totalCount", 1],
    [note, "lastEditedAt", "now"], [note.author, "login", "other"], [note, "url", `${url}#other`],
    [line.commit, "oid", context.sha], [line.author, "login", "other"], [thread, "isResolved", true],
    [thread, "isOutdated", true], [thread.comments, "totalCount", 2], [pr.reviewThreads, "totalCount", 0]
  ]) {
    const original = object[field];
    object[field] = value;
    assert.throws(() => verifiedControlFeedback(pr), /review or supervisor/);
    object[field] = original;
  }
});

test("a successful Actions job or prior approval alone never clears a failed detector", async () => {
  const run = { id: 42, head_sha: context.sha };
  const info = { run_id: 42, run_attempt: "1", repository: repo.full_name, sha: context.sha, ref: context.ref,
    actor: owner, staged: true, dry_run: false,
    workflow_id: `${repo.full_name}/.github/workflows/portfolio-factory.lock.yml@refs/heads/main` };
  const clean = { job_result: "success", conclusion: "success", reason: "", prompt_injection: false, secret_leak: false, malicious_patch: false };
  requireCleanAssessment(info, clean, run);
  for (const other of [{ job_result: "success", conclusion: "warning", reason: "agent_failure" },
    { ...clean, malicious_patch: true }, { ...clean, reason: "parse_error" }, { ...clean, secret_leak: undefined }]) {
    assert.throws(() => requireCleanAssessment(info, other, run), /clean detector/);
  }
  assert.throws(() => requireCleanAssessment({ ...info, staged: false }, clean, run), /clean detector/);
  const digest = "a".repeat(64);
  const reviewer = { agentName: "factory-reviewer", toolCallId: "1" };
  const events = [
    { type: "subagent.started", agentId: "r", data: reviewer },
    { type: "assistant.message", agentId: "r", data: { content: `FACTORY_REVIEW APPROVE ${digest}` } },
    { type: "subagent.completed", agentId: "r", data: reviewer },
    { type: "session.shutdown" }
  ];
  await verifyReassessment(events, digest);
  await assert.rejects(verifyReassessment(events, "b".repeat(64)), /not approved/);
  await assert.rejects(verifyReassessment(events.slice(0, -1), digest), /Interrupted/);
});
