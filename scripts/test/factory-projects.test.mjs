import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSnapshot, publishedBudgetReady, readPolicy, repository } from "../factory-dashboard.mjs";
import { contributionProgress } from "../factory-contributions.mjs";
import { approved } from "../factory-assignment.mjs";
import { prepareFork } from "../factory-assignment-check.mjs";
import { admitPortfolio, requestMissedSlot } from "../factory-cycle.mjs";
import { checkFork, describeForkTeams, forkPlans, verifyForkSource } from "../factory-forks.mjs";
import { admissionMetadata, benchmarkWatch, contributionWatches, fundRoom, projectItems, selectPilot, sharedSnapshot, teamAllocation, validateProjects } from "../factory-projects.mjs";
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

test("the LiveBench room follows one public report, never a funded ticket or an automatic repair", async () => {
  const target = { id: "livebench", repository: "LiveBench/LiveBench", issue: 638 };
  for (const change of [{ issue: 639 }, { repository: "other/LiveBench" }, { ticket: 232 }, { paused: "false" }]) {
    assert.throws(() => validateProjects({ ...catalog, benchmarkWatch: { ...catalog.benchmarkWatch, ...change } }), /benchmark watch/);
  }
  assert.throws(() => selectPilot({ catalog, projectId: target.id, issue: "638", items: [] }), /not allowlisted/);
  assert.deepEqual(await benchmarkWatch({}, false), { ...target, state: "paused" });
  const { github, proposal, matches, events } = watchClient();
  const report = { ...proposal, number: 638, html_url: "https://github.com/LiveBench/LiveBench/issues/638" };
  github.rest.issues.get = async (args) => {
    assert.deepEqual(args, { owner: "LiveBench", repo: "LiveBench", issue_number: 638 });
    return { data: report };
  };
  const read = () => benchmarkWatch(github, true);
  assert.deepEqual(await read(), { ...target, state: "open" });
  matches.total_count = 1;
  assert.equal((await read()).state, "review");
  matches.total_count = 0;
  events.push({ event: "cross-referenced", source: { issue: { pull_request: {} } } });
  assert.equal((await read()).state, "review");
  events.pop();
  matches.incomplete_results = true;
  assert.equal((await read()).state, "unverified");
  report.comments++;
  assert.equal((await read()).state, "review");
  report.state = "closed";
  assert.equal((await read()).state, "closed");
  report.html_url = "https://github.com/other/LiveBench/issues/638";
  assert.equal((await read()).state, "unverified");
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

function followUp(head = "b".repeat(40)) {
  const watches = catalog.contributionWatches.map((watch) => ({ ...watch, state: "review" }));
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
  return { github, read, reads, watches, pull, data, checks, run };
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

function setEnv(t, key, value) {
  const prior = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
}

function forkFixture(t, base = "c".repeat(40), head) {
  for (const key of ["FACTORY_COORDINATED", "FACTORY_SPEC_KIT", "FACTORY_SENTENCE_TRANSFORMERS"]) setEnv(t, key, "true");
  const owner = "sidagarwal-labs";
  const bot = "github-actions[bot]";
  const { github, pull, data } = followUp(head);
  const issued = new Date(now - 3600000).toISOString();
  const issue = { ...data.repository.issues.nodes[0], comments: 0, state: "open", assignees: [], updated_at: issued,
    body: "A CLI flag gives the wrong output.", html_url: "https://github.com/github/spec-kit/issues/42",
    labels: [{ name: "bug" }, { name: "help wanted" }] };
  const controllers = catalog.contributionWatches.map((watch) => ({ number: watch.ticket, state: "open", locked: false,
    user: { login: owner }, author_association: "OWNER", labels: [{ name: "software-factory" }, { name: `factory-project:${watch.id}` }] }));
  const actor = { login: "maintainer", type: "User" };
  const review = { id: 23, user: actor, author_association: "MEMBER", commit_id: pull.headRefOid,
    body: "Please cover the other encoding.", state: "CHANGES_REQUESTED", submitted_at: issued };
  const events = [], runs = [], validations = [], calls = [];
  const matches = { incomplete_results: false, total_count: 0 };
  const status = { version: 1, repository, generatedAt: new Date(now).toISOString(),
    policy: { recurring: true, dailyLimit: 10000, jobLimit: 1000, detectionLimit: 100 },
    budget: { complete: true, state: "below-limit", knownCredits: 2500, forkCredits: { 232: 0, 233: 0 } },
    projects: catalog.projects.map((p) => ({ id: p.id, runs: [] })) };
  const spec = { ...data, open: { issueCount: 0, nodes: [] }, repository: { nameWithOwner: "github/spec-kit", issues: {
    nodes: [{ ...data.repository.issues.nodes[0], labels: { pageInfo: { hasNextPage: false }, nodes: issue.labels }, comments: { totalCount: 0 } }]
  } } };
  pull.repository.nameWithOwner = "huggingface/sentence-transformers";
  pull.headRepository.nameWithOwner = "sidagarwal-labs/sentence-transformers";
  pull.reviewDecision = "CHANGES_REQUESTED";
  const hf = { ...data, repository: { nameWithOwner: pull.repository.nameWithOwner, issues: { nodes: [] } } };
  github.graphql = (_, variables) => variables.owner === "github" ? spec : hf;
  const pin = (repo) => approved[repo === "spec-kit" ? 232 : 233].pin;
  github.rest.repos = {
    get: ({ owner: org, repo }) => ({ data: { full_name: `${org}/${repo}`, private: false, archived: false, disabled: false,
      default_branch: "main", fork: org === owner, parent: org === owner ? { full_name: repo === "spec-kit" ? "github/spec-kit" : pull.repository.nameWithOwner } : undefined } }),
    getBranch: ({ repo }) => ({ data: { commit: { sha: repo === "portfolio" ? base : pin(repo) } } }),
    getContent: () => ({ data: { content: Buffer.from(JSON.stringify(status)).toString("base64") } })
  };
  github.rest.issues = { listForRepo() {}, get: ({ issue_number }) => ({
    data: issue_number === issue.number ? issue : controllers.find((i) => i.number === issue_number) }),
    listEventsForTimeline: () => ({ data: events, headers: {} }) };
  github.rest.search = { issuesAndPullRequests: () => ({ data: matches }) };
  github.rest.pulls = { listReviews() {}, listReviewComments() {}, get: () => ({ data: {
    number: pull.number, title: "Own change", user: { login: owner }, locked: false, draft: false, state: "open", labels: [],
    base: { repo: { full_name: pull.repository.nameWithOwner }, ref: "main" },
    head: { repo: { full_name: pull.headRepository.nameWithOwner }, sha: pull.headRefOid }
  } }) };
  github.paginate = (fn) => fn === github.rest.pulls.listReviews ? [review] : [];
  Object.assign(github.rest.actions, {
    listWorkflowRunsForRepo: () => ({ data: { total_count: 0, workflow_runs: [] } }),
    listWorkflowRuns: ({ workflow_id }) => {
      const batch = workflow_id === "portfolio-factory.lock.yml" ? runs : validations;
      return { data: { total_count: batch.length, workflow_runs: batch } };
    },
    createWorkflowDispatch: (value) => calls.push(value)
  });
  const ctx = { runId: 100, sha: base, actor: bot, ref: "refs/heads/main", eventName: "workflow_dispatch",
    payload: { repository: { full_name: repository } } };
  const add = ({ brief, key }) => {
    const run = { id: ctx.runId, repository: ctx.payload.repository, head_repository: ctx.payload.repository, head_sha: base,
      run_attempt: 1, path: ".github/workflows/portfolio-factory.lock.yml", head_branch: "main", event: "workflow_dispatch",
      actor: { login: bot }, status: "in_progress", created_at: issued, display_title: `Factory fork ${brief.ticket} ${key}` };
    runs.push(run);
    return { run, inputs: { mode: "fork", publish: false, issue: String(brief.ticket), assignment: key } };
  };
  return { github, ctx, controllers, runs, review, events, matches, issue, status, calls, validations, add };
}

test("coordinator prefers human maintainer feedback, still funds another invited room, and the receiving job rejects changed evidence", async (t) => {
  const f = forkFixture(t);
  const plans = await forkPlans(f.github, now);
  assert.deepEqual(plans.map(({ brief }) => [brief.ticket, brief.kind]), [[233, "feedback"], [232, "issue"]]);
  await requestMissedSlot(f.github, now, true, true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].inputs.assignment, plans[0].key);
  assert.equal(f.calls[0].inputs.publish, "false");
  const { run, inputs } = f.add(plans[0]);
  const admit = (args = inputs) => admitPortfolio(f.github, f.ctx, args, now);
  assert.deepEqual((await admit()).assignment, plans[0].brief);
  await assert.rejects(admit({ ...inputs, publish: true }), /Bot-only/);
  await assert.rejects(admitPortfolio(f.github, { ...f.ctx, actor: "sidagarwal-labs" }, inputs, now), /Bot-only/);
  f.review.body = "Edited request";
  await assert.rejects(admit(), /changed/);
  f.review.user.type = "Bot";
  await assert.rejects(admit(), /changed/);
  f.review.user.type = "User";
  run.status = "completed";
  run.created_at = new Date(now - 12 * 86400000).toISOString();
  assert.deepEqual((await forkPlans(f.github, now)).map((p) => p.brief.ticket), [232], "a spent PR head cannot replay");
  await requestMissedSlot(f.github, now, true, true);
  assert.equal(f.calls[1].inputs.assignment, plans[1].key);
});

test("fork health distinguishes sync from owner review without advancing the grant or spending", async (t) => {
  const f = forkFixture(t);
  const snapshot = { ...f.status, contributionWatches: catalog.contributionWatches,
    contributionProgress: [{ id: "spec-kit" }, { id: "sentence-transformers" }] };
  const actual = "a".repeat(40);
  const branch = f.github.rest.repos.getBranch;
  f.github.rest.repos.getBranch = (args) => args.owner === "sidagarwal-labs" && args.repo === "spec-kit"
    ? branch(args) : { data: { commit: { sha: actual } } };
  const room = { policy: f.status.policy, runs: [] };
  await describeForkTeams(f.github, snapshot, room);
  const [spec, hf] = snapshot.contributionProgress;
  assert.equal(spec.team.base.state, "out-of-sync");
  assert.equal(hf.team.base.state, "review-base");
  assert.equal(hf.team.base.pin, approved[233].pin);
  assert.deepEqual(await forkPlans(f.github, now), []);
  f.github.rest.repos.getBranch = () => { throw Object.assign(new Error("unavailable"), { status: 503 }); };
  await describeForkTeams(f.github, snapshot, room);
  assert.equal(spec.team.base.state, "unknown");
  assert.equal(spec.team.base.upstream, undefined);
  assert.deepEqual(f.calls, []);
});

test("a watch, comment, competing PR, held grant or incomplete timeline cannot purchase a fork issue", async (t) => {
  const f = forkFixture(t);
  f.review.state = "COMMENTED";
  const plan = () => forkPlans(f.github, now);
  const [candidate] = await plan();
  assert.equal(candidate.brief.id, "spec-kit");
  for (const [item, key, value] of [[f.issue, "comments", 1], [f.issue, "locked", true], [f.issue, "assignees", [{}]],
    [f.issue, "labels", [{ name: "bug" }]], [f.matches, "total_count", 1], [f.matches, "incomplete_results", true],
    [f.controllers[0], "locked", true], [process.env, "FACTORY_SPEC_KIT", "false"], [process.env, "FACTORY_COORDINATED", "false"]]) {
    const old = item[key];
    item[key] = value;
    assert.deepEqual(await plan(), []);
    item[key] = old;
  }
  f.events.push({ event: "cross-referenced", source: { issue: { pull_request: {} } } });
  assert.deepEqual(await plan(), []);
  f.events.pop();
  const { run } = f.add(candidate);
  run.status = "completed";
  run.display_title = run.display_title.replace("issue-42-", "issue-52-");
  assert.deepEqual(await plan(), [], "one new issue per room per day");
});

async function reviewedFork(f, ticket, digest) {
  const candidate = (await forkPlans(f.github, now)).find((plan) => plan.brief.ticket === ticket);
  const { run } = f.add(candidate);
  Object.assign(run, { status: "completed", conclusion: "success" });
  const artifact = { name: `factory-fork-${ticket}-${digest}`, expired: false };
  const jobs = ["queue", "agent", "detection", "safe_outputs", "conclusion", "verify (baseline)", "verify (candidate)"]
    .map((name) => ({ name, run_attempt: 1, head_sha: run.head_sha, status: "completed", conclusion: "success",
      steps: ["Retain reviewed fork proposal", "Check every new test file for genuine red or clean green",
        "Validate the candidate on Linux CPU"].map((name) => ({ name, conclusion: "success" })) }));
  Object.assign(f.github.rest.actions, { getWorkflowRun: () => ({ data: run }),
    listJobsForWorkflowRun: () => ({ data: { total_count: jobs.length, jobs } }),
    listWorkflowRunArtifacts: () => ({ data: { total_count: 1, artifacts: [artifact] } }) });
  await checkFork(f.github, run);
  const [request] = f.calls;
  assert.equal(request.workflow_id, "factory-fork-checks.yml");
  f.validations.push({ ...run, id: 101, path: ".github/workflows/factory-fork-checks.yml", display_title: `Check fork 100 at ${digest}` });
  const context = { ...f.ctx, runId: 101, payload: { ...f.ctx.payload, inputs: request.inputs } };
  return { run, artifact, jobs, context };
}

test("a single reviewed fork proposal gets one isolated check; stale or missing evidence never reports sign-off", async (t) => {
  const f = forkFixture(t);
  const { run, artifact, jobs, context } = await reviewedFork(f, 232, "e".repeat(64));
  await checkFork(f.github, run);
  assert.equal(f.calls.length, 1);
  const check = () => verifyForkSource(f.github, context);
  assert.equal((await check()).task.pin, approved[232].pin);
  artifact.expired = true;
  await assert.rejects(check(), /ambiguous/);
  const snapshot = { ...f.status, contributionWatches: catalog.contributionWatches, contributionProgress: [{ id: "spec-kit" }] };
  const room = { policy: f.status.policy, runs: [{ id: run.id, createdAt: run.created_at, conclusion: "success", assignment: 232, fork: { staged: true } }] };
  await describeForkTeams(f.github, snapshot, room);
  assert.equal(snapshot.contributionProgress[0].team.check.state, "sign-off");
  jobs.at(-1).conclusion = "skipped";
  await describeForkTeams(f.github, snapshot, room);
  assert.equal(snapshot.contributionProgress[0].team.check.state, "inspect");
  snapshot.contributionProgress.push({ id: "sentence-transformers" });
  const ledger = structuredClone(snapshot.budget);
  f.github.rest.actions.listJobsForWorkflowRun = () => { throw Object.assign(new Error("service unavailable"), { status: 503 }); };
  await describeForkTeams(f.github, snapshot, room);
  assert.equal(snapshot.contributionProgress[0].team.check, undefined, "withdraw stale evaluation evidence");
  assert.equal(snapshot.contributionProgress[1].team.enabled, true);
  assert.deepEqual(snapshot.budget, ledger);
});

test("prepareFork binds both clean runners to the staged run, detector, reviewer and exact maintainer-requested head", async (t) => {
  const home = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), "fork-check-"));
  t.after(() => {
    process.chdir(home);
    rmSync(dir, { recursive: true, force: true });
  });
  setEnv(t, "RUNNER_TEMP", dir);
  setEnv(t, "GITHUB_RUN_ATTEMPT", "1");
  setEnv(t, "GIT_ALLOW_PROTOCOL", "file");
  const exec = childProcess.execFileSync;
  const git = (...args) => exec("git", args, { encoding: "utf8" }).trim();
  const write = (file, text) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  process.chdir(dir);
  git("init", "-q");
  git("config", "user.name", "Factory fixture");
  git("config", "user.email", "factory-fixture@example.invalid");
  git("config", "core.autocrlf", "false");
  const commit = (message) => git("commit", "--allow-empty", "-qm", `${message}\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`);
  commit("Controller fixture");
  const controller = git("rev-parse", "HEAD");
  const source = "sentence_transformers/example.py", spec = "tests/test_value.py";
  write(source, "value = 1\n");
  git("add", source);
  commit("Contributor revision");
  const pin = git("rev-parse", "HEAD");
  write(spec, "from sentence_transformers.example import value\n\ndef test_value():\n    assert value == 2\n");
  git("add", spec);
  const baseline = git("write-tree");
  write(source, "value = 2\n");
  git("add", source);
  const candidate = git("write-tree");
  const patch = exec("git", ["diff", "--cached", "--binary", "--full-index", "--no-renames", pin, "--"]);
  const digest = createHash("sha256").update(patch).digest("hex");
  const f = forkFixture(t, controller, pin);
  const { context, run, artifact } = await reviewedFork(f, 233, digest);
  const detector = { job_result: "success", conclusion: "success", reason: "", prompt_injection: false, secret_leak: false, malicious_patch: false };
  let verdict = digest;
  // Replace only the two network transports. Git checkout, evidence verification and restoration are real.
  const transport = t.mock.method(childProcess, "execFileSync", (cmd, args, options) => {
    if (cmd === "git") {
      if (args[0] === "fetch") {
        assert.deepEqual(args.slice(-2), ["https://github.com/sidagarwal-labs/sentence-transformers.git", pin]);
        return exec(cmd, [...args.slice(0, -2), pathToFileURL(dir).href, pin], options);
      }
      return exec(cmd, args, options);
    }
    assert.equal(cmd, "gh");
    assert.deepEqual(args.slice(0, -1), ["run", "download", String(run.id), "--repo", repository, "-n", "agent",
      "-n", "usage", "-n", artifact.name, "--dir"]);
    const save = (file, body) => write(path.join(args.at(-1), file), body);
    save(`${artifact.name}/candidate.patch`, patch);
    save("usage/aw_info.json", JSON.stringify({ run_id: run.id, run_attempt: "1", repository, sha: controller, ref: context.ref,
      actor: context.actor, staged: true, dry_run: false, workflow_id: `${repository}/${run.path}@${context.ref}` }));
    save("usage/detection/detection_result.json", JSON.stringify(detector));
    const events = [];
    for (const agentId of ["test-author", "builder", "reviewer"]) {
      const data = { agentName: `factory-${agentId}`, toolCallId: agentId };
      events.push({ type: "subagent.started", agentId, data });
      if (agentId === "reviewer") events.push({ type: "assistant.message", agentId, data: { content: `FACTORY_REVIEW APPROVE ${verdict}` } });
      events.push({ type: "subagent.completed", agentId, data });
    }
    events.push({ type: "tool.execution_start", data: { toolCallId: "end", toolName: "safeoutputs-noop" } },
      { type: "tool.execution_complete", data: { toolCallId: "end", success: true } }, { type: "session.shutdown" });
    save("agent/sandbox/agent/logs/copilot-session-state/session/events.jsonl", events.map((e) => JSON.stringify(e)).join("\n"));
  });
  syncBuiltinESMExports();
  t.after(() => {
    transport.mock.restore();
    syncBuiltinESMExports();
  });
  for (const [phase, tree] of [["baseline", baseline], ["candidate", candidate]]) {
    const runner = path.join(dir, phase);
    git("worktree", "add", "-q", "--detach", runner, controller);
    process.chdir(runner);
    const result = await prepareFork(f.github, context, phase);
    assert.deepEqual(result, { project: "sentence-transformers", tests: [spec], python: [source, spec] });
    assert.equal(git("-C", "factory-target", "rev-parse", "HEAD"), pin);
    assert.equal(git("-C", "factory-target", "write-tree"), tree);
  }
  detector.malicious_patch = true;
  await assert.rejects(prepareFork(f.github, context, "candidate"), /clean detector/);
  detector.malicious_patch = false;
  verdict = "0".repeat(64);
  await assert.rejects(prepareFork(f.github, context, "candidate"), /independent approval/);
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

test("an independent Portfolio pair needs automatic delivery and parallel work, but not cross-room coordination", () => {
  const controls = { autoMerge: true, parallel: true, coordinated: false, room: "portfolio" };
  const portfolio = { ...policy, recurring: true, jobLimit: 1000, detectionLimit: 100 };
  const status = { policy: portfolio, projects: [{ id: "portfolio", policy: portfolio }],
    budget: { complete: true, state: "below-limit", knownCredits: 0 } };
  for (const pair of [{ requestPair: true }, { partnerCredits: 0 }]) {
    const fund = (change) => fundRoom(status, "portfolio", { ...controls, ...pair, ...change });
    assert.equal(fund().reserved, 2340);
    assert.throws(() => fund({ autoMerge: false }), /denied/);
    assert.throws(() => fund({ parallel: false }), /denied/);
  }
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

test("a previously enabled dashboard cannot authorize overlap after automatic delivery or parallel work stops", async (t) => {
  const { github, status, calls } = forkFixture(t);
  status.projects[0].policy = { autoMerge: true, parallel: true, coordinated: true };
  status.projects[0].runs.push({ id: 99, status: "in_progress", attempt: 1 });
  Object.assign(status.budget, { complete: false, state: "unknown", teams: [{ id: 99, room: "portfolio", extra: 1170 }] });
  await requestMissedSlot(github, now, false, true);
  await requestMissedSlot(github, now, true, false);
  assert.equal(calls.length, 0);
  await requestMissedSlot(github, now, true, true);
  assert.deepEqual(calls.map((call) => call.inputs.issue), ["233"]);
  status.projects[0].runs = [];
  Object.assign(status.budget, { complete: true, state: "below-limit", teams: [] });
  await requestMissedSlot(github, now, false, true);
  assert.equal(calls.length, 2, "a separately granted staged team may still run alone");
});

test("a fourth disjoint room must cover all live reservations at dispatch and inside the queue", async () => {
  const controls = { autoMerge: true, parallel: true, coordinated: true };
  const head = "d".repeat(40);
  const names = ["Portfolio order 1-writing-" + "a".repeat(64),
    `Portfolio order 2-factory-${"b".repeat(64)} peer 1`, `Factory fork 232 issue-77-${head}-${"a".repeat(64)}`];
  const rows = names.map((display_title, index) => ({ id: index + 1, head_sha: head, head_branch: "main",
    path: ".github/workflows/portfolio-factory.lock.yml", display_title, event: "workflow_dispatch",
    actor: "github-actions[bot]", run_attempt: 1, status: "in_progress", conclusion: null,
    created_at: new Date(now - 240000).toISOString(), updated_at: new Date(now - 60000).toISOString() }));
  const jobs = new Map(rows.map(({ id }) => {
    const common = { run_id: id, run_attempt: 1, head_sha: head };
    const room = ["portfolio", "peer", "232"][id - 1];
    return [id, [{ ...common, name: "queue", status: "completed", conclusion: "success", steps: [
      { name: "Enforce shared paid admission", conclusion: "success" }, { name: `Confirm funded room ${room}`, conclusion: "success" },
      { name: "Confirm paired reservation", conclusion: id === 1 ? "success" : "skipped" }
    ] }, { ...common, name: "agent", status: "in_progress" }]];
  }));
  const collect = (known, total_count = rows.length) => {
    const team = buildSnapshot({ metadata: { total_count, workflow_runs: rows }, jobsByRun: jobs,
      policy: { ...policy, recurring: true, jobLimit: 1000, detectionLimit: 100 }, now, items: [], report: { runs: [] } });
    Object.assign(team.policy, controls);
    return sharedSnapshot({ catalog, now, snapshots: [team, projectSnapshot("reticle", 100, known), projectSnapshot("mcp-typescript-sdk", 101, 0)] });
  };
  let status = collect(5320);
  const github = { rest: { repos: { getContent: () => ({ data: { content: Buffer.from(JSON.stringify(status)).toString("base64") } }) } } };
  const can = () => publishedBudgetReady(github, now, { project: "portfolio", room: "233", controls });
  const fund = (room = "233", changes) => fundRoom(status, "portfolio", { room, ...controls, ...changes });
  assert.equal(status.budget.complete, false);
  assert.equal(status.projects[0].runs[2].assignment, 232);
  assert.equal(await can(), true);
  assert.equal(fund().reserved, 1170);
  assert.throws(() => fund("232"), /room allowance|denied/);
  assert.throws(() => fund("portfolio"), /denied/);
  for (const flag of Object.keys(controls)) {
    assert.throws(() => fund("233", { [flag]: false }), /denied/, `paid queue requires ${flag}`);
    status.projects[0].policy[flag] = false;
    assert.equal(await can(), false, `the published reservation also requires ${flag}`);
    status.projects[0].policy[flag] = true;
  }
  status = collect(5320.01);
  assert.equal(await can(), false);
  assert.throws(() => fund(), /Insufficient/);
  rows.splice(1, 1);
  status = collect(5321);
  assert.equal(await can(), false, "a promised peer that has not started is still funded");
  status = collect(0, 10);
  assert.throws(() => fund(), /denied/);
  jobs.get(3)[0].steps[1].conclusion = "skipped";
  status = collect(0);
  assert.equal(await can(), false);
  assert.throws(() => fund(), /denied/);
  jobs.get(3)[0].steps[1].conclusion = "success";
  status = collect(0);
  status.budget.forkCredits[233] = 1170.01;
  assert.throws(() => fund(), /room allowance/);
  assert.equal(await can(), false);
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
        run_id: deployment.id, run_attempt: 1, status: "completed",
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
