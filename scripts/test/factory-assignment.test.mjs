import assert from "node:assert/strict";
import { test } from "node:test";
import { admitAssignment, approved } from "../factory-assignment.mjs";
import { requireCleanAssessment } from "../factory-assignment-check.mjs";
import { verifyReassessment } from "../factory-delivery-evidence.mjs";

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
