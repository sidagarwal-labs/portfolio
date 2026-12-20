import assert from "node:assert/strict";
import { test } from "node:test";
import { eligibleIssue, reconcilePilot, scoutRecord, scoutSdk, verifyPilotApproval } from "../factory-pilot.mjs";

const now = Date.parse("2026-12-14T12:00:00Z");
const owner = { login: "sidagarwal-labs", type: "User" };
const tags = (...values) => values.map((name) => ({ name }));
const lead = (number) => ({
  number, state: "open", title: "Missing input value DO_NOT_PUBLISH", comments: 0, assignees: [],
  labels: tags("ready for work", "v2", "bug"), updated_at: "2026-12-14T11:00:00Z"
});
const beat = { eventName: "workflow_dispatch", actor: "github-actions[bot]", payload: {} };

function fixture() {
  const ticket = { number: 146, state: "open", user: owner, labels: tags("software-factory", "factory-project:mcp-typescript-sdk", "factory-pilot-approved") };
  const pool = [lead(29), lead(28)];
  const comments = [];
  const requests = [];
  const issues = {
    listComments() {}, listForRepo() {},
    get: ({ repo, issue_number }) => ({ data: repo === "portfolio" ? ticket : pool.find((item) => item.number === issue_number) }),
    listEventsForTimeline: () => ({ data: [], headers: {} }),
    createComment: (input) => {
      assert.equal(input.repo, "portfolio");
      assert.equal(input.issue_number, 146);
      comments.push({ id: 99, body: input.body, user: { login: "github-actions[bot]" } });
    },
    updateComment: (input) => {
      assert.equal(input.repo, "portfolio");
      assert.equal(input.comment_id, 99);
      comments.find((item) => item.id === input.comment_id).body = input.body;
    }
  };
  const github = {
    paginate: (method) => method === issues.listComments ? comments : pool,
    rest: {
      issues,
      search: { issuesAndPullRequests: () => ({ data: { total_count: 0, incomplete_results: false } }) },
      actions: {
        createWorkflowDispatch: (input) => requests.push(input),
        listWorkflowRuns: () => ({ data: { total_count: 0, workflow_runs: [] } })
      },
      repos: { getContent: () => ({ data: { content: Buffer.from(JSON.stringify({
        version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: new Date(now).toISOString(),
        policy: { recurring: true, dailyLimit: 10000 }, budget: { complete: true, state: "below-limit", knownCredits: 30 },
        projects: ["portfolio", "reticle", "mcp-typescript-sdk"].map((id) =>
          ({ id, runs: [], policy: { recurring: true, dailyLimit: 10000, jobLimit: 150, detectionLimit: 30 } }))
      })).toString("base64") } }) }
    }
  };
  function reply(body, user = owner) {
    const timestamp = new Date(now + 5000).toISOString();
    const comment = { user, body, id: 100 + comments.length, created_at: timestamp, updated_at: timestamp };
    comments.push(comment);
    return { eventName: "issue_comment", actor: user.login, payload: { issue: ticket, comment, action: "created" } };
  }
  return { github, pool, comments, requests, ticket, reply };
}

test("SDK selection rejects proposed, assigned, excluded and unresolved work", () => {
  for (const extra of ["needs design", "needs confirmation", "fix proposed", "needs repro", "auth", "on hold"]) {
    assert.equal(eligibleIssue({ ...lead(25), labels: tags("bug", "help wanted", extra) }), false);
  }
  for (const input of [lead(2165), lead(2661), { ...lead(25), assignees: [owner] }, { ...lead(25), state: "closed" },
    { ...lead(25), labels: tags("ready for work", "bug", "v1") }, { ...lead(25), title: "OAuth change" }]) {
    assert.equal(eligibleIssue(input), false);
  }
});

test("bounded scout rotates past linked PRs and checks claims and independent duplicates before suggesting a lead", async () => {
  const { github, pool } = fixture();
  pool.splice(0, 2, ...Array.from({ length: 13 }, (_, i) => lead(30 - i)));
  pool[10].comments = 1;
  github.rest.issues.listEventsForTimeline = ({ issue_number: n }) => ({
    data: n > 20 ? [{ source: { issue: { pull_request: {} } } }] : n === 20 ? [{ event: "commented", body: "I am working on this" }] : [],
    headers: {}
  });
  github.rest.search.issuesAndPullRequests = ({ q }) => ({ data: { total_count: q.includes("#19") ? 1 : 0, incomplete_results: false } });
  const previous = await scoutSdk(github, { now, skipped: new Set() });
  assert.equal(previous.state, "watching");
  assert.equal(previous.checked, 10);
  assert.equal((await scoutSdk(github, { now, previous, skipped: new Set() })).candidate, 18);
});

test("one sticky controller comment, no inference on discovery, owner skip survives later sweeps", async () => {
  const { github, comments, requests, reply, pool } = fixture();
  assert.equal(await reconcilePilot(github, beat, now), "candidate");
  assert.match(comments[0].body, /\/factory approve-sdk 29/);
  assert.doesNotMatch(comments[0].body, /DO_NOT_PUBLISH|(?<!`)https:\/\/github\.com\/modelcontextprotocol/);
  await reconcilePilot(github, reply("/factory skip-sdk 29"), now + 6000);
  assert.equal(scoutRecord(comments).status.candidate, 28);
  pool.pop();
  await reconcilePilot(github, beat, now + 15 * 60_000);
  assert.equal(scoutRecord(comments).status.candidate, 28);
  await reconcilePilot(github, beat, now + 7 * 3_600_000);
  assert.equal(scoutRecord(comments).status.state, "watching");
  assert.match(comments[0].body, /No action needed/);
  assert.equal(comments.length, 2);
  assert.deepEqual(requests, []);
});

test("only a fresh matching owner approval dispatches once and the pilot rechecks the unedited comment", async () => {
  const { github, comments, requests, reply } = fixture();
  await reconcilePilot(github, beat, now);
  const event = reply("/factory approve-sdk 29");
  await reconcilePilot(github, event, now + 6000);
  await reconcilePilot(github, event, now + 7000);
  const inputs = { issue: "146", candidate: "29", approval: String(event.payload.comment.id) };
  assert.deepEqual(requests, [{ owner: owner.login, repo: "portfolio", workflow_id: "mcp-sdk-factory.lock.yml", ref: "main", inputs }]);
  await verifyPilotApproval(github, { ...inputs, now: now + 8000 });
  await assert.rejects(verifyPilotApproval(github, { ...inputs, candidate: "28", now: now + 8000 }), /approval/);
  event.payload.comment.updated_at = new Date(now + 8000).toISOString();
  await assert.rejects(verifyPilotApproval(github, { ...inputs, now: now + 9000 }), /approval/);
  github.rest.actions.listWorkflowRuns = () => ({ data: { total_count: 1, workflow_runs: [{ id: 51, status: "completed", conclusion: "success" }] } });
  await reconcilePilot(github, beat, now + 900_000);
  assert.equal(scoutRecord(comments).status.state, "report");
  assert.match(comments[0].body, /actions\/runs\/51/);
  assert.equal(requests.length, 1);
});

test("foreign, stale, edited, mismatched and withdrawn decisions never start a pilot", async () => {
  const { github, reply, requests, pool } = fixture();
  await reconcilePilot(github, beat, now);
  const other = reply("/factory approve-sdk 29", { login: "someone-else", type: "User" });
  const edited = reply("/factory approve-sdk 29");
  edited.payload.comment.updated_at = new Date(now + 6000).toISOString();
  for (const event of [other, edited, reply("/factory approve-sdk 28"), reply("/factory approve-sdk 29\nextra")]) {
    await assert.rejects(reconcilePilot(github, event, now + 7000));
  }
  const event = reply("/factory approve-sdk 29");
  await assert.rejects(reconcilePilot(github, event, now + 3_600_000), /expired/);
  pool[0].assignees.push(owner);
  await assert.rejects(reconcilePilot(github, event, now + 7000), /changed/);
  assert.deepEqual(requests, []);
});

test("an incomplete search is not an empty queue; a failed dispatch is never automatically retried", async () => {
  const { github, comments, reply } = fixture();
  github.rest.search.issuesAndPullRequests = () => ({ data: { incomplete_results: true, total_count: 0 } });
  await assert.rejects(reconcilePilot(github, beat, now), /Incomplete/);
  assert.equal(scoutRecord(comments).status.state, "unavailable");
  github.rest.search.issuesAndPullRequests = () => ({ data: { total_count: 0, incomplete_results: false } });
  await reconcilePilot(github, { ...beat, actor: owner.login }, now + 1000);
  let calls = 0;
  github.rest.actions.createWorkflowDispatch = () => { calls++; throw new Error("No response"); };
  await assert.rejects(reconcilePilot(github, reply("/factory approve-sdk 29"), now + 6000), /No response/);
  await reconcilePilot(github, beat, now + 24 * 3_600_000);
  assert.equal(scoutRecord(comments).status.state, "blocked");
  assert.equal(calls, 1);
});
