import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSnapshot, readPolicy, repository } from "../factory-dashboard.mjs";
import { contributionProgress } from "../factory-contributions.mjs";
import { admissionMetadata, contributionWatches, projectItems, selectPilot, sharedSnapshot, teamAllocation, validateProjects } from "../factory-projects.mjs";
import { portfolioFlow } from "../factory-flow.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const catalog = JSON.parse(readFileSync(path.join(root, ".github/factory-projects.json"), "utf8"));
const now = Date.parse("2026-12-09T18:00:00Z");
const policy = { recurring: false, dailyLimit: 10000, jobLimit: 150, detectionLimit: 30, roles: [{ role: "coordinator", model: "claude-opus-5.5" }] };

function projectSnapshot(id, runId, credits = 0) {
  const metadata = {
    total_count: 1,
    workflow_runs: [{
      id: runId,
      run_attempt: 1,
      created_at: "2026-12-09T17:00:00Z",
      updated_at: "2026-12-09T17:05:00Z",
      status: "completed",
      conclusion: "success",
      head_branch: "main"
    }]
  };
  return buildSnapshot({
    metadata,
    report: { runs: [{ run_id: runId, run_attempt: "1", repository, aic: credits, aic_coverage: "available" }] },
    modelsByRun: new Map([[runId, { complete: true, models: [] }]]),
    items: [],
    policy,
    now
  });
}

test("validates the explicit project catalog and rejects duplicate or unowned destinations", () => {
  assert.equal(validateProjects(catalog), catalog);
  assert.throws(() => validateProjects({ ...catalog, projects: [...catalog.projects, catalog.projects[1]] }), /unique/);
  assert.throws(() => validateProjects({
    ...catalog,
    projects: catalog.projects.map((project) => project.id === "mcp-typescript-sdk"
      ? { ...project, repository: "someone-else/repo" }
      : project)
  }), /unique, explicit owned repositories/);
  assert.throws(() => validateProjects({
    ...catalog,
    projects: catalog.projects.map((project) => project.id === "mcp-typescript-sdk"
      ? { ...project, baseline: "main" }
      : project)
  }), /pinned baseline/);
});

test("reads the OSS workflow's actual shared budget controls and configured role models", async () => {
  const previous = process.env.FACTORY_ENABLED;
  process.env.FACTORY_ENABLED = "false";
  try {
    const project = catalog.projects.find((entry) => entry.id === "mcp-typescript-sdk");
    const policy = await readPolicy(
      path.join(root, ".github/workflows/mcp-sdk-factory.md"),
      project.roles
    );
    assert.deepEqual(policy, {
      recurring: false,
      dailyLimit: 10000,
      jobLimit: 150,
      detectionLimit: 30,
      runtime: { calls: 35, agentMinutes: 35, jobMinutes: 50 },
      roles: [
        { role: "oss-coordinator", model: "claude-opus-5.5" },
        { role: "oss-validator", model: "claude-sonnet-5.5" },
        { role: "scout", model: "claude-haiku-5.5" }
      ]
    });
  } finally {
    if (previous === undefined) delete process.env.FACTORY_ENABLED;
    else process.env.FACTORY_ENABLED = previous;
  }
});

test("unlabelled legacy issues stay in the portfolio queue and project labels never cross queues", () => {
  const items = [
    { number: 10, labels: [] },
    { number: 11, labels: [{ name: "factory-project:mcp-typescript-sdk" }] },
    { number: 12, labels: [{ name: "factory-project:unknown" }] },
    { number: 13, labels: [{ name: "factory-project:mcp-typescript-sdk" }, { name: "factory-project:portfolio" }] }
  ];
  assert.deepEqual(projectItems(items, "portfolio").map((item) => item.number), [10]);
  assert.deepEqual(projectItems(items, "mcp-typescript-sdk").map((item) => item.number), [11]);
});

function watchClient() {
  const orders = catalog.contributionWatches.map(({ id, ticket }) => ({
    number: ticket, state: "open", locked: false, author_association: "OWNER", user: { login: "sidagarwal-labs" },
    labels: [{ name: "software-factory" }, { name: `factory-project:${id}` }]
  }));
  const proposal = {
    number: 5909, html_url: "https://github.com/github/spec-kit/issues/5909", state: "open", locked: false,
    comments: 0, labels: [], assignees: [], body: "Do not publish or act on this text."
  };
  const pulls = [4623, 4407, 4518].map((number) => ({
    number, html_url: `https://github.com/huggingface/sentence-transformers/pull/${number}`,
    state: number === 4623 ? "closed" : "open", merged: number === 4623
  }));
  const matches = { incomplete_results: false, total_count: 0 };
  const events = [];
  const github = { rest: {
    issues: {
      get: async ({ owner, repo, issue_number }) => {
        if (`${owner}/${repo}` === "sidagarwal-labs/portfolio") return { data: orders.find((o) => o.number === issue_number) };
        if (`${owner}/${repo}` === "github/spec-kit" && issue_number === proposal.number) return { data: proposal };
        throw new Error("Unexpected issue request");
      },
      listEventsForTimeline: async () => ({ data: events, headers: {} })
    },
    pulls: { get: async ({ owner, repo, pull_number }) => ({
      data: `${owner}/${repo}` === "huggingface/sentence-transformers" && pulls.find((p) => p.number === pull_number)
    }) },
    search: { issuesAndPullRequests: async () => ({ data: matches }) }
  } };
  return { github, orders, proposal, pulls, matches, events };
}

test("contribution watches are outside both the paid pilot allowlist and the Portfolio queue", async () => {
  const { github, orders } = watchClient();
  assert.deepEqual(projectItems(orders, "portfolio"), []);
  for (const { id, ticket } of catalog.contributionWatches) {
    assert.throws(() => selectPilot({ catalog, projectId: id, issue: String(ticket), items: orders }), /not allowlisted/);
  }
  const [spec, hf] = catalog.contributionWatches;
  for (const replacement of [spec, { ...hf, repository: "elsewhere/repo" }, { ...hf, ticket: spec.ticket }]) {
    assert.throws(() => validateProjects({ ...catalog, contributionWatches: [spec, replacement] }), /contribution watch/);
  }
  assert.deepEqual((await contributionWatches({}, false)).map((w) => w.state), ["paused", "paused"]);
  orders[0].labels.push({ name: "factory-pilot-approved" });
  orders[1].state = "closed";
  assert.deepEqual((await contributionWatches(github, true)).map((w) => w.state), ["paused", "paused"]);
});

test("Spec Kit requires discussion, and merged weighted fusion is a reference, not a new assignment", async () => {
  const { github, proposal, pulls, matches, events } = watchClient();
  const read = () => contributionWatches(github, true);
  assert.deepEqual(await read(), catalog.contributionWatches.map((watch, i) => ({
    ...watch, state: i === 0 ? "discussion" : "overlap"
  })));
  proposal.comments++;
  pulls[1].state = "closed";
  assert.deepEqual((await read()).map((w) => w.state), ["review", "overlap"]);
  proposal.comments = 0;
  pulls[2].state = "closed";
  assert.deepEqual((await read()).map((w) => w.state), ["discussion", "compare"]);
  events.push({ event: "connected" });
  assert.equal((await read())[0].state, "review");
  events.pop();
  matches.total_count = 1;
  assert.deepEqual((await read()).map((w) => w.state), ["review", "review"]);
  proposal.state = "closed";
  assert.equal((await read())[0].state, "closed");
});

test("incomplete or redirected evidence affects only its watch and never implies permission", async () => {
  const { github, matches, pulls } = watchClient();
  github.rest.pulls.get = async () => { throw Object.assign(new Error("unavailable"), { status: 503 }); };
  assert.deepEqual((await contributionWatches(github, true)).map((w) => w.state), ["discussion", "unverified"]);
  github.rest.pulls.get = async () => ({ data: pulls[0] });
  matches.incomplete_results = true;
  assert.deepEqual((await contributionWatches(github, true)).map((w) => w.state), ["unverified", "unverified"]);
});

function followUp() {
  const watches = catalog.contributionWatches.map((watch) => ({ ...watch, state: "review" }));
  const head = "b".repeat(40);
  const rollup = { state: "SUCCESS" };
  const complete = { hasNextPage: false };
  const pull = { number: 5920, state: "OPEN", isDraft: false, author: { login: "sidagarwal-labs" },
    repository: { nameWithOwner: watches[0].repository }, headRepository: { nameWithOwner: "sidagarwal-labs/spec-kit" },
    headRefOid: head, headRefName: "proposal", baseRefName: "main", commits: { nodes: [{ commit: { oid: head, statusCheckRollup: rollup } }] },
    comments: { nodes: [], pageInfo: { hasPreviousPage: false } }, latestReviews: { nodes: [], pageInfo: complete },
    reviewThreads: { nodes: [], pageInfo: complete } };
  const issue = { number: 42, title: "Do not publish the raw title", locked: false, assignees: { totalCount: 0 },
    comments: { totalCount: 2 }, labels: { nodes: [], pageInfo: complete }, timelineItems: { nodes: [], totalCount: 0 } };
  const issues = [issue, { ...issue, number: 44, locked: true }, { ...issue, number: 45, assignees: { totalCount: 1 } },
    { ...issue, number: 46, timelineItems: { totalCount: 1, nodes: [] } },
    { ...issue, number: 47, timelineItems: { totalCount: 1, nodes: [{ __typename: "CrossReferencedEvent", source: { __typename: "PullRequest" } }] } },
    { ...issue, number: 48, labels: { pageInfo: complete, nodes: [{ name: "stale" }] } },
    { ...issue, number: 49, title: "[Extension]: update catalog" }, { ...issue, number: 5909 },
    { ...issue, number: 50, labels: { pageInfo: complete, nodes: [{ name: "help wanted" }] } }];
  const data = { open: { issueCount: 1, nodes: [pull] }, closed: { issueCount: 0, nodes: [] },
    repository: { nameWithOwner: watches[0].repository, issues: { nodes: issues } } };
  const run = { workflow_id: 41, run_number: 8, event: "pull_request", head_sha: head, head_branch: "proposal", head_repository: { full_name: "sidagarwal-labs/spec-kit" },
    repository: { full_name: watches[0].repository }, pull_requests: [], status: "completed", conclusion: "action_required" };
  const checks = { total_count: 1, workflow_runs: [run] };
  const reads = [];
  const github = {
    graphql: async (_, variables) => {
      reads.push(variables.repo);
      if (variables.repo !== "spec-kit") throw Object.assign(new Error("Offline"), { status: 503 });
      return data;
    },
    rest: { actions: { listWorkflowRunsForRepo: async () => ({ data: checks }) } }
  };
  const read = (rows = []) => contributionProgress(github, watches, rows, now);
  return { read, reads, watches, pull, data, checks, run };
}

test("a green license check does not hide an approval wait; unrelated issues and assignment spend stay separate", async () => {
  const { read, reads, watches, checks, run } = followUp();
  checks.workflow_runs.push({ ...run, head_sha: "f".repeat(40), conclusion: "failure" },
    { ...run, pull_requests: [{ number: 9000 }] });
  checks.total_count = 3;
  const job = { assignment: 232, credits: 295.66, attempt: 1, status: "completed", createdAt: new Date(now - 10000).toISOString() };
  const rows = [job, { ...job, assignment: 233, credits: null }, { ...job, createdAt: new Date(now - 8 * 86400000).toISOString() }];
  const [spec, hf] = await read(rows);
  assert.equal(spec.assignments, 1);
  assert.equal(spec.credits, 295.66);
  assert.equal(spec.activity.pulls[0].checks, "approval");
  assert.equal(spec.activity.pulls[0].approvals, 1);
  assert.deepEqual(spec.activity.leads, [{ number: 50, invited: true, comments: 2 }, { number: 42, invited: false, comments: 2 }]);
  assert.equal(JSON.stringify(spec).includes("Do not publish"), false);
  assert.deepEqual(hf, { id: "sentence-transformers", assignments: 1, credits: null, activity: null });
  watches[0].state = "paused";
  watches[1].state = "unverified";
  assert.deepEqual(await read(rows), []);
  assert.deepEqual(reads, ["spec-kit", "sentence-transformers"]);
});

test("a newer approval supersedes an older discussion but not unresolved threads or later feedback", async () => {
  const { read, watches, pull } = followUp();
  watches.pop();
  const state = async () => (await read())[0].activity.pulls[0].review;
  const author = { __typename: "User", login: "maintainer" };
  pull.comments.nodes.push({ author, updatedAt: "2026-12-09T13:00:00Z" });
  pull.latestReviews.nodes.push({ author, state: "APPROVED", submittedAt: "2026-12-09T13:15:00Z" });
  pull.reviewDecision = "APPROVED";
  assert.equal(await state(), "approved");
  pull.comments.nodes[0].updatedAt = "2026-12-09T13:30:00Z";
  assert.equal(await state(), "discussion");
  pull.reviewThreads.nodes.push({ isResolved: false });
  assert.equal(await state(), "feedback");
});

test("only the latest invocation per workflow affects a reopened PR at the same head", async () => {
  const { read, watches, checks, run } = followUp();
  watches.pop();
  const state = async () => (await read())[0].activity.pulls[0];
  checks.workflow_runs.unshift({ ...run, run_number: 9, conclusion: "success" });
  checks.workflow_runs.push({ ...run, run_number: 7, conclusion: "failure" });
  checks.total_count = 3;
  assert.equal((await state()).checks, "passed");
  checks.workflow_runs.push({ ...run, workflow_id: 42, run_number: 2 });
  checks.total_count++;
  assert.equal((await state()).approvals, 1);
  checks.workflow_runs.push({ ...run, workflow_id: 42, run_number: 3, status: "queued", conclusion: null });
  checks.total_count++;
  assert.equal((await state()).checks, "running");
  delete checks.workflow_runs[0].workflow_id;
  assert.equal((await state()).checks, "unverified");
});

test("watch transitions from human feedback to revised checks and merge without losing the next issue leads", async () => {
  const { read, watches, pull, run, data } = followUp();
  watches.pop();
  const current = async () => (await read())[0].activity;
  const message = { author: { __typename: "User", login: "maintainer" }, updatedAt: "2026-12-09T14:00:00Z" };
  pull.comments.nodes.push(message);
  assert.equal((await current()).pulls[0].review, "discussion");
  pull.comments.nodes.push({ author: { __typename: "Bot", login: "checks" }, updatedAt: "2026-12-09T14:12:00Z" });
  pull.reviewThreads.nodes.push({ isResolved: false });
  assert.equal((await current()).pulls[0].review, "feedback");
  pull.reviewThreads.nodes[0].isResolved = true;
  pull.comments.nodes.push({ author: { __typename: "User", login: "sidagarwal-labs" }, updatedAt: "2026-12-09T14:15:00Z" });
  pull.headRefOid = pull.commits.nodes[0].commit.oid = "c".repeat(40);
  assert.equal((await current()).pulls[0].checks, "unverified", "the old head's check does not apply to a maintainer edit");
  run.head_sha = pull.headRefOid;
  run.conclusion = "failure";
  assert.equal((await current()).pulls[0].checks, "inspect");
  run.conclusion = "success";
  assert.equal((await current()).pulls[0].checks, "passed");
  pull.state = "MERGED";
  data.closed = data.open;
  data.open = { issueCount: 0, nodes: [] };
  const merged = await current();
  assert.equal(merged.open, 0);
  assert.deepEqual(merged.last, { number: pull.number, merged: true });
  assert.equal(merged.leads.length, 2);
  pull.state = "CLOSED";
  assert.equal((await current()).last.merged, false);
});

test("incomplete or wrong-origin metadata cannot show an upstream submission as successfully checked", async () => {
  const { read, watches, checks, pull } = followUp();
  watches.pop();
  checks.total_count = 3;
  pull.comments.pageInfo.hasPreviousPage = true;
  const [entry] = await read();
  assert.equal(entry.activity.pulls[0].review, "unverified");
  assert.equal(entry.activity.pulls[0].checks, "unverified");
  pull.headRepository.nameWithOwner = "elsewhere/spec-kit";
  assert.equal((await read())[0].activity, null);
  pull.headRepository.nameWithOwner = "sidagarwal-labs/spec-kit";
  pull.author.login = "other";
  assert.equal((await read())[0].activity, null);
});

test("OSS pilot needs a project-scoped open issue with explicit human approval", () => {
  const item = {
    number: 23, state: "open", pull_request: false,
    labels: [{ name: "software-factory" }, { name: "factory-project:mcp-typescript-sdk" }, { name: "factory-pilot-approved" }]
  };
  const active = { ...catalog, projects: catalog.projects.map((p) => ({ ...p, paused: false })) };
  assert.throws(() => selectPilot({ catalog, projectId: "mcp-typescript-sdk", issue: "23", items: [item] }), /paused/);
  assert.equal(selectPilot({ catalog: active, projectId: "mcp-typescript-sdk", issue: "23", items: [item] }).repository, "sidagarwal-labs/typescript-sdk");
  assert.throws(() => selectPilot({ catalog: active, projectId: "mcp-typescript-sdk", issue: "23", items: [{ ...item, labels: item.labels.slice(0, 2) }] }), /explicitly approved/);
  assert.throws(() => selectPilot({ catalog: active, projectId: "mcp-typescript-sdk", issue: "23", items: [{ ...item, state: "closed" }] }), /explicitly approved/);
  assert.throws(() => selectPilot({ catalog, projectId: "portfolio", issue: "23", items: [item] }), /not allowlisted/);
});

test("the primary can still work when only one reservation fits; a peer never gets that discount", () => {
  const status = { policy, projects: [{ id: "portfolio", policy: { ...policy, jobLimit: 1000 } }], budget: { knownCredits: 7800 } };
  assert.deepEqual(teamAllocation(status, "portfolio", true), { paired: true, reserved: 2200 });
  assert.throws(() => teamAllocation(status, "portfolio", true, 1101), /Insufficient/);
  status.budget.knownCredits++;
  assert.deepEqual(teamAllocation(status, "portfolio", true), { paired: false, reserved: 1100 });
  assert.throws(() => teamAllocation(status, "portfolio", false, 0), /Insufficient/);
  status.budget.knownCredits = 9284;
  assert.throws(() => teamAllocation(status, "portfolio"), /Insufficient/);
});

test("each staged fork reserves its own complete allowance and cannot request the Portfolio peer", () => {
  const status = { policy, projects: [{ id: "reticle", policy: { ...policy, jobLimit: 500 } },
    { id: "mcp-typescript-sdk", policy }], budget: { knownCredits: 9400 } };
  assert.deepEqual(teamAllocation(status, "reticle"), { paired: false, reserved: 600 });
  status.budget.knownCredits += 0.01;
  assert.throws(() => teamAllocation(status, "reticle"), /Insufficient/);
  assert.deepEqual(teamAllocation(status, "mcp-typescript-sdk"), { paired: false, reserved: 250 });
  assert.throws(() => teamAllocation(status, "reticle", true), /Invalid/);
  assert.throws(() => teamAllocation(status, "mcp-typescript-sdk", false, 0), /Invalid/);
  status.projects[1].policy = { ...policy, paused: true };
  assert.throws(() => teamAllocation(status, "mcp-typescript-sdk"), /Invalid/);
});

test("only the funded, still-running first ticket can be covered by a paired reservation", () => {
  const base = "b".repeat(40);
  const peer = { id: 501, run_attempt: 1, status: "in_progress", head_sha: base, head_branch: "main",
    actor: "github-actions[bot]", event: "workflow_dispatch", display_title: "Portfolio order approved" };
  const runs = [peer, { ...peer, id: 502 }, { ...peer, id: 503 }];
  const partner = { runId: peer.id, base, key: "approved", expiresAt: now + 60000 };
  const jobs = [{ name: "queue", head_sha: base, conclusion: "success",
    steps: [{ name: "Confirm paired reservation", conclusion: "success" }] }, { name: "agent", head_sha: base, status: "in_progress" }];
  const read = () => admissionMetadata({ total_count: runs.length, workflow_runs: runs }, {
    now, currentRunId: 502, currentJob: "queue", partner, report: { runs: [] }, modelsByRun: new Map(),
    jobsByRun: new Map([[501, jobs], [502, [{ name: "queue", status: "in_progress" }]]])
  });
  assert.deepEqual(read().workflow_runs.map((run) => run.id), [503]);
  partner.expiresAt = now;
  assert.throws(read, /partner/);
  partner.expiresAt += 60000;
  jobs[0].steps[0].conclusion = "skipped";
  assert.throws(read, /partner/);
  jobs[0].steps[0].conclusion = "success";
  peer.display_title = `Portfolio repair ${partner.key}`;
  partner.companion = "209-factory-approved";
  runs[1].display_title = `Portfolio order ${partner.companion} peer ${peer.id}`;
  assert.throws(read, /partner/);
  jobs[0].steps.push({ name: `Pair with ${partner.companion}`, conclusion: "success" });
  assert.deepEqual(read().workflow_runs.map((run) => run.id), [503]);
  runs[1].display_title = "Portfolio order different peer 501";
  assert.throws(read, /partner/);
  runs[1].display_title = `Portfolio order ${partner.companion} peer ${peer.id}`;
  peer.run_attempt++;
  assert.throws(read, /partner/);
});

test("shared admission excludes only positively identified not-started runs that have not begun inference", () => {
  const queued = { id: 8, run_attempt: 1, status: "in_progress" };
  const active = { id: 9, run_attempt: 1, status: "in_progress" };
  const currentJobs = [
    { name: "queue", status: "in_progress" },
    { name: "agent", status: "queued" },
    { name: "detection", status: "queued" }
  ];
  const metadata = { total_count: 2, workflow_runs: [queued, active] };
  const filtered = admissionMetadata(metadata, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map([[queued.id, currentJobs], [active.id, [{ name: "agent", status: "in_progress" }]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  });
  assert.deepEqual(filtered.workflow_runs, [active]);
  assert.equal(filtered.total_count, 1);
  const queueOnly = admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map([[queued.id, [{ name: "queue", status: "in_progress" }]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  });
  assert.deepEqual(queueOnly.workflow_runs, []);
  assert.equal(queueOnly.total_count, 0);
  const otherProject = admissionMetadata({ total_count: 2, workflow_runs: [
    { id: 10, run_attempt: 1, status: "queued" },
    active
  ] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    requireCurrent: false,
    jobsByRun: new Map([[10, [
      { name: "agent", status: "queued" },
      { name: "detection", status: "queued" }
    ]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  });
  assert.deepEqual(otherProject.workflow_runs, [active]);
  assert.equal(otherProject.total_count, 1);
  assert.throws(() => admissionMetadata({ total_count: 0, workflow_runs: [] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map(),
    report: { runs: [] },
    modelsByRun: new Map()
  }), /absent from authoritative metadata/);
  for (const status of ["pending", "requested", "waiting"]) {
    const filteredPending = admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
      currentRunId: queued.id,
      currentJob: "queue",
      jobsByRun: new Map([[queued.id, [
        { name: "queue", status: "in_progress" },
        { name: "agent", status },
        { name: "detection", status: "queued" }
      ]]]),
      report: { runs: [] },
      modelsByRun: new Map()
    });
    assert.deepEqual(filteredPending.workflow_runs, [], `${status} inference jobs have not started`);
    assert.equal(filteredPending.total_count, 0);
  }
  assert.throws(() => admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map([[queued.id, [
      { name: "queue", status: "in_progress" },
      { name: "agent", status: "in_progress" },
      { name: "detection", status: "queued" }
    ]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  }), /before inference starts/);
  assert.throws(() => admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map([[queued.id, [{ name: "queue", status: "in_progress" }, { name: "agent", status: "queued" }]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  }), /before inference starts/);
  assert.throws(() => admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
    currentRunId: queued.id,
    currentJob: "agent",
    jobsByRun: new Map([[queued.id, [{ name: "queue", status: "in_progress" }]]]),
    report: { runs: [] },
    modelsByRun: new Map()
  }), /before inference starts/);
  for (const usage of [
    { run_id: 8, aic: null, aic_coverage: "unknown" },
    { run_id: 8, aic: 1, aic_coverage: "available" }
  ]) {
    assert.throws(() => admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
      currentRunId: queued.id,
      currentJob: "queue",
      jobsByRun: new Map([[queued.id, currentJobs]]),
      report: { runs: [usage] },
      modelsByRun: new Map()
    }), /contradicts/);
  }
  assert.throws(() => admissionMetadata({ total_count: 1, workflow_runs: [queued] }, {
    currentRunId: queued.id,
    currentJob: "queue",
    jobsByRun: new Map([[queued.id, currentJobs]]),
    report: { runs: [] },
    modelsByRun: new Map([[queued.id, { models: [{ credits: null }] }]])
  }), /contradicts/);
});

test("shared ledger sums all allowlisted projects and fails closed on missing coverage or duplicate run IDs", () => {
  const portfolio = projectSnapshot("portfolio", 100, 2);
  const oss = projectSnapshot("mcp-typescript-sdk", 101, 3);
  const reticle = projectSnapshot("reticle", 102, 7);
  const result = sharedSnapshot({ catalog, snapshots: [portfolio, reticle, oss], now });
  assert.equal(result.budget.knownCredits, 12);
  assert.equal(result.budget.state, "below-limit");
  assert.equal(result.budget.complete, true);
  const sdk = result.projects.find((p) => p.id === "mcp-typescript-sdk");
  assert.equal(sdk.policy.paused, true);
  assert.equal(sdk.policy.recurring, false);
  assert.equal(sdk.runs[0].credits, 3);
  assert.throws(() => sharedSnapshot({ catalog, snapshots: [portfolio, oss] }), /Every allowlisted/);
  assert.throws(() => sharedSnapshot({ catalog, snapshots: [portfolio, reticle, projectSnapshot("mcp-typescript-sdk", 100)] }), /Duplicate/);
  assert.equal(sharedSnapshot({ catalog, snapshots: [portfolio, reticle, { ...oss, budget: { ...oss.budget, complete: false } }] }).budget.complete, false);
});

test("the display cap cannot drop a saved candidate or linked delivery charges from a busy week", async () => {
  const portfolio = projectSnapshot("portfolio", 100, 2);
  const earlier = "2026-12-04T10:00:00Z";
  portfolio.runs = Array.from({ length: 168 }, (_, index) => ({
    ...portfolio.runs[0], id: 1500 - index, createdAt: index >= 100 ? earlier : portfolio.runs[0].createdAt
  }));
  const saved = portfolio.runs[160];
  saved.saved = true;
  saved.conclusion = "failure";
  const source = portfolio.runs[165];
  const snapshot = sharedSnapshot({ catalog, snapshots: [portfolio, projectSnapshot("reticle", 2), projectSnapshot("mcp-typescript-sdk", 3)], now });
  const name = { full_name: repository };
  const run = { id: source.id, created_at: earlier, updated_at: "2026-12-04T10:50:00Z", conclusion: "success", status: "completed",
    path: ".github/workflows/portfolio-factory.lock.yml", run_attempt: 1, head_branch: "main", head_sha: "d".repeat(40),
    event: "schedule", repository: name, head_repository: name, display_title: "Portfolio software factory" };
  const merge = "c".repeat(40);
  const deployment = { ...run, id: 901, path: ".github/workflows/deploy.yml", head_sha: merge, updated_at: "2026-12-04T11:10:00Z" };
  const pr = { number: 21, merged: true, base: { ref: "main" }, merge_commit_sha: merge, merged_at: "2026-12-04T11:00:00Z",
    user: { login: "github-actions[bot]" }, created_at: "2026-12-04T10:45:00Z",
    body: `<!-- gh-aw-execution: ${JSON.stringify({ repository, aw_workflow_id: "portfolio-factory", run_id: String(source.id), run_attempt: "1" })} -->` };
  const github = { paginate: () => [], rest: {
    pulls: { get: () => ({ data: pr }) },
    actions: {
      listWorkflowRuns: ({ workflow_id }) => {
        const rows = workflow_id === "deploy.yml" ? [deployment] : workflow_id === "portfolio-factory.lock.yml" ? [run] : [];
        return { data: { total_count: rows.length, workflow_runs: rows } };
      },
      listJobsForWorkflowRun: () => ({ data: { total_count: 1, jobs: [{ name: "deploy", conclusion: "success", head_sha: merge,
        steps: [{ name: "Deploy to GitHub Pages", conclusion: "success" }], completed_at: deployment.updated_at }] } })
    }
  } };
  const flow = await portfolioFlow(github, snapshot.projects[0], [], [{ number: pr.number, outcome: "merged" }], now);
  assert.deepEqual(flow.checkpoints, [{ source: saved.id, stage: "stranded" }]);
  assert.equal(flow.changes[0].credits, 2);
  assert.equal(flow.changes[0].deliveryMinutes, 70);
  assert.equal(snapshot.runs.length, 100);
});

test("successful workflows with queued inference jobs are counted as zero only when both jobs are verified skipped", () => {
  const result = buildSnapshot({
    metadata: {
      total_count: 1,
      workflow_runs: [{
        id: 31, run_attempt: 1, created_at: "2026-12-09T17:00:00Z", updated_at: "2026-12-09T17:05:00Z",
        status: "completed", conclusion: "success", head_branch: "main"
      }]
    },
    report: { runs: [] },
    jobsByRun: new Map([[31, [
      { name: "agent", status: "completed", conclusion: "skipped" },
      { name: "detection", status: "completed", conclusion: "skipped" }
    ]]]),
    items: [],
    policy,
    now
  });
  assert.equal(result.runs[0].credits, 0);
  assert.equal(result.budget.complete, true);
});
