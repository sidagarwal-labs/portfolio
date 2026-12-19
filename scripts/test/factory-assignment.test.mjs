import assert from "node:assert/strict";
import { test } from "node:test";
import { admitAssignment, approved, verifiedControlFeedback } from "../factory-assignment.mjs";
import { requireCleanAssessment } from "../factory-assignment-check.mjs";
import { verifyReassessment } from "../factory-delivery-evidence.mjs";
import { rejection, seedReturn, verifyTestRevision } from "../factory-retrieval-return.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const owner = "sidagarwal-labs";
const repo = { full_name: `${owner}/portfolio` };
const context = { actor: owner, sha: "a".repeat(40), ref: "refs/heads/main", eventName: "workflow_dispatch", runId: 8 };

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
  return { run, order, proposal, events, matches, heads, check };
}

test("owner staging is pinned, single-use and separate from pilot watches and automatic delivery", async () => {
  const { check, order, run, heads } = assignment("233");
  assert.deepEqual(await check(), { ...approved[233], number: 233 });
  for (const change of [{ publish: true }, { peer: "1" }, { order: "1" }, { mode: "investigate" }, { assignment: context.sha }]) {
    await assert.rejects(check(change));
  }
  for (const change of [{ run_attempt: 2 }, { actor: { login: "github-actions[bot]" } }, { head_sha: "b".repeat(40) }]) {
    await assert.rejects(check({}, [{ ...run, ...change }]), /fresh/);
  }
  await assert.rejects(check({}, [{ ...run, id: 7 }, run]), /fresh/);
  heads[owner] = context.sha;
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

test("the exact HF rejection can receive one independent correction without replaying the original order", async (t) => {
  const { check, run } = assignment("233");
  const next = { ...run, display_title: `Factory assignment 233 at ${rejection}` };
  const change = { assignment: rejection };
  assert.deepEqual(await check(change, [{ ...run, id: 7 }, next]), { ...approved[233], number: 233, correction: rejection });
  await assert.rejects(check(change, [{ ...next, id: 7 }, next]), /fresh/);
  await assert.rejects(check({ assignment: "a".repeat(64) }, [next]), /pin/);
  await assert.rejects(assignment("232").check(change), /pin/);
  assert.throws(() => verifyTestRevision("def test_weighting_direction(example):\nother content"), /Only the rejected/);
  const root = mkdtempSync(join(tmpdir(), "retrieval-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "input.json");
  writeFileSync(file, JSON.stringify({ builder: "untrusted", "test-author": "untrusted" }));
  assert.throws(() => seedReturn(root, file), /Wrong prior writer input/);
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
