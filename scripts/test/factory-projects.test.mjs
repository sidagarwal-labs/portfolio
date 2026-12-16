import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSnapshot, readPolicy, repository } from "../factory-dashboard.mjs";
import { admissionMetadata, projectItems, selectPilot, sharedSnapshot, validateProjects } from "../factory-projects.mjs";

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
