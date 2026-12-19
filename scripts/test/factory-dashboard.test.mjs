import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSnapshot, calculateBudget, collectRunMetadata, detectorOverrun, repository, summarizeModels } from "../factory-dashboard.mjs";

const now = Date.parse("2026-12-09T15:00:00Z");
const policy = { recurring: false, dailyLimit: 300, jobLimit: 150, detectionLimit: 30, roles: [{ role: "builder", model: "claude-sonnet-5.5", secret: "DO_NOT_PUBLISH" }] };
const run = (overrides = {}) => ({ id: 1, run_attempt: 1, created_at: "2026-12-09T02:00:00Z", updated_at: "2026-12-09T02:05:00Z", status: "completed", conclusion: "failure", head_branch: "main", ...overrides });
const usage = (overrides = {}) => ({ run_id: 1, run_attempt: "1", repository, aic: 117.5, aic_coverage: "available", ...overrides });
const snapshot = (overrides = {}) => buildSnapshot({
  metadata: { total_count: 1, workflow_runs: [run()] },
  report: { runs: [usage()] },
  modelsByRun: new Map([[1, { complete: true, models: [
    { model: "claude-opus-5.5", phase: "agent", requests: 2, credits: 117.5 },
    { model: "claude-opus-5.5", phase: "detection", requests: 1, credits: 1.5 }
  ] }]]),
  items: [],
  policy,
  now,
  ...overrides
});

test("publishes only selected metadata, including failed-run charges, not logs or credentials", () => {
  const result = snapshot({
    metadata: { total_count: 1, workflow_runs: [run({ token: "DO_NOT_PUBLISH", html_url: "javascript:DO_NOT_PUBLISH" })] },
    report: { runs: [usage({ transcript: "DO_NOT_PUBLISH", logs_path: "DO_NOT_PUBLISH" })] },
    items: [{ number: 138, title: "Focus finding", body: "DO_NOT_PUBLISH" }]
  });
  assert.equal(result.runs[0].agentCredits, 117.5);
  assert.equal(result.runs[0].detectionCredits, 1.5);
  assert.equal(result.budget.knownCredits, 119);
  assert.equal(result.budget.complete, true);
  assert.equal(result.runs[0].conclusion, "failure");
  assert.deepEqual(result.backlog, [{ number: 138, title: "Focus finding", kind: "issues" }]);
  assert.equal(JSON.stringify(result).includes("DO_NOT_PUBLISH"), false);
});

test("a rejection-keyed assignment routes only to retrieval without publishing its key", () => {
  const digest = "b".repeat(64);
  const assignment = (number, actor = "sidagarwal-labs") => snapshot({
    metadata: { total_count: 1, workflow_runs: [run({
      actor, event: "workflow_dispatch", path: ".github/workflows/portfolio-factory.lock.yml",
      display_title: `Factory assignment ${number} at ${digest}`
    })] }
  }).runs[0];
  const result = assignment(233);
  assert.equal(result.assignment, 233);
  assert.equal(JSON.stringify(result).includes(digest), false);
  assert.equal(assignment(232).assignment, undefined);
  assert.equal(assignment(233, "another").assignment, undefined);
});

test("active work carries a known trigger and numeric job link, never a raw title, URL, or past step", () => {
  const job = {
    id: 42, name: "agent", status: "in_progress", conclusion: null, html_url: "DO_NOT_PUBLISH",
    steps: [{ name: "Setup", status: "completed" }, { name: "Execute GitHub Copilot CLI", status: "in_progress" }]
  };
  const active = (event, id) => snapshot({
    metadata: { total_count: 1, workflow_runs: [run({ event, display_title: "DO_NOT_PUBLISH", status: "in_progress", conclusion: null })] },
    jobsByRun: new Map([[1, [{ ...job, id }]]])
  }).runs[0];
  const result = active("schedule", job.id);
  assert.equal(result.event, "schedule");
  assert.equal(result.jobs[0].id, 42);
  assert.deepEqual(result.jobs[0].currentSteps, ["Execute GitHub Copilot CLI"]);
  assert.equal(JSON.stringify(result).includes("DO_NOT_PUBLISH"), false);
  assert.equal(active("workflow_dispatch", 43).event, "workflow_dispatch");
  const unknown = active("DO_NOT_PUBLISH", "DO_NOT_PUBLISH");
  assert.equal(unknown.event, undefined);
  assert.equal(unknown.jobs[0].id, undefined);
});

test("missing usage, mismatched attempts, active work and truncated windows never imply a zero-cost ready state", () => {
  for (const entry of [usage({ aic: null }), usage({ aic_coverage: "unknown" }), usage({ repository: "another/repo" }), usage({ run_attempt: "2" })]) {
    const result = snapshot({ report: { runs: [entry] } });
    assert.equal(result.runs[0].credits, null);
    assert.equal(result.budget.state, "unknown");
  }
  assert.equal(snapshot({ metadata: { total_count: 2, workflow_runs: [run()] } }).budget.complete, false);
  const missingDetection = snapshot({ modelsByRun: new Map() });
  assert.equal(missingDetection.runs[0].detectionCredits, null);
  assert.equal(missingDetection.budget.knownCredits, 117.5);
  assert.equal(missingDetection.budget.complete, false);
  assert.equal(snapshot({ metadata: { total_count: 1, workflow_runs: [run({ status: "in_progress", conclusion: null })] } }).budget.complete, false);
  assert.equal(snapshot({
    metadata: { total_count: 1, workflow_runs: [run({ run_attempt: 2 })] },
    report: { runs: [usage({ run_attempt: "2" })] }
  }).budget.complete, false);
});

test("an over-budget detector with an empty usage file requires two matching step-local amounts", () => {
  const source = run({ head_sha: "a".repeat(40), conclusion: "success" });
  const job = { name: "detection", id: 42, status: "completed", head_sha: source.head_sha, run_id: 1, run_attempt: 1,
    steps: ["Execute threat detection with AWF", "Parse threat detection token usage for step summary"].map((name, i) => ({
      name, status: "completed", started_at: `2026-12-19T06:26:2${i}Z`, completed_at: `2026-12-19T06:26:2${i}Z`
    })) };
  const log = "2026-12-19T06:26:20.088Z [engine] 403 Maximum AI credits exceeded (37.645800 / 30).\n" +
    "2026-12-19T06:26:21.999Z AI Credits: 37.6458\n";
  const charge = (raw, jobs = [job]) => detectorOverrun(source, jobs, () => raw);
  const bill = (overrun) => snapshot({ modelsByRun: new Map([[1, { models: [], complete: false, detectorFailed: true, overrun }]]) });
  assert.equal(bill(charge(log)).budget.knownCredits, 155.1458);
  assert.equal(bill(charge(log)).runs[0].modelsComplete, false);
  for (const value of [charge(log + log), charge(log, [job, job]), charge(log.replace("21.999", "31.999")),
    charge(log.replace("Credits: 37", "Credits: 17")), charge(log, [{ ...job, run_attempt: 2 }])]) {
    assert.equal(bill(value).budget.complete, false);
  }
});

test("a proven failed install before Copilot counts the detection-only headline exactly once", () => {
  const sha = "a".repeat(40);
  const workflow = ".github/workflows/portfolio-factory.lock.yml";
  const source = run({ path: workflow, event: "workflow_dispatch", actor: "github-actions[bot]", head_sha: sha });
  const headline = usage({ workflow_path: workflow, head_sha: sha, branch: "main", aic: 56.39504 });
  const observed = { complete: false, missing: ["agent"], models: [
    { phase: "detection", model: "example", requests: 2, credits: 56.39504 }
  ] };
  const step = (number, name, conclusion) => ({ number, name, conclusion, status: "completed" });
  const job = (name, conclusion, steps) => ({ name, conclusion, steps, run_id: 1, run_attempt: 1, head_sha: sha, status: "completed" });
  const agent = job("agent", "failure", [
    step(12, "Install locked dependencies", "failure"), step(41, "Execute GitHub Copilot CLI", "skipped")
  ]);
  const detection = job("detection", "success", [step(20, "Execute threat detection with AWF", "success")]);
  const jobs = [job("queue", "success", []), agent, detection];
  const check = () => snapshot({ metadata: { total_count: 1, workflow_runs: [source] }, report: { runs: [headline] },
    jobsByRun: new Map([[1, jobs]]), modelsByRun: new Map([[1, observed]]) });
  const result = check();
  assert.equal(result.runs[0].agentCredits, 0);
  assert.equal(result.runs[0].detectionCredits, 56.39504);
  assert.equal(result.budget.knownCredits, 56.39504);
  assert.equal(result.budget.complete, true);
  assert.equal(result.runs[0].conclusion, "failure");
  for (const [item, field, value] of [
    [source, "run_attempt", 2], [source, "head_branch", "topic"], [source, "status", "in_progress"],
    [agent.steps[1], "conclusion", "cancelled"], [agent.steps[0], "number", 42], [agent, "steps", []],
    [detection, "head_sha", "b".repeat(40)], [detection, "run_id", 2], [detection, "conclusion", "failure"],
    [headline, "aic", 56.5], [headline, "workflow_path", "other"], [observed, "missing", ["detection"]],
    [observed, "models", []], [observed, "models", [...observed.models, { phase: "agent", requests: 1, credits: 1 }]]
  ]) {
    const original = item[field];
    item[field] = value;
    assert.equal(check().budget.complete, false, field);
    item[field] = original;
  }
  jobs.push(agent);
  assert.equal(check().budget.complete, false, "ambiguous agent job");
});

test("rolling admission uses a strict threshold, excludes exactly expired runs and predicts eligibility conditionally", () => {
  const rows = [
    { updatedAt: "2026-12-08T15:00:00Z", credits: 999, status: "completed", attempt: 1 },
    { updatedAt: "2026-12-08T20:00:00Z", credits: 100, status: "completed", attempt: 1 },
    { updatedAt: "2026-12-09T02:00:00Z", credits: 200, status: "completed", attempt: 1 }
  ];
  const result = calculateBudget(rows, { now, limit: 300, windowComplete: true });
  assert.equal(result.knownCredits, 300);
  assert.equal(result.state, "over-limit");
  assert.equal(result.nextEligibleAt, "2026-12-09T20:00:00.000Z");
  assert.equal(calculateBudget(rows, { now: now + 5 * 3600000, limit: 300, windowComplete: true }).state, "below-limit");
  assert.equal(calculateBudget(rows, { now, limit: 300, windowComplete: false }).nextEligibleAt, null);
});

test("model costs come from deduplicated response evidence, not cumulative totals or configured model names", () => {
  const record = (request_id, model, credits, phase = "agent") => ({
    phase, entry: { event: "token_usage", request_id, model, ai_credits_this_response: credits, ai_credits_total: 9999, prompt: "DO_NOT_PUBLISH" }
  });
  const first = record("a", "claude-sonnet-5.5", 2);
  const models = summarizeModels([first, first, record("b", "claude-sonnet-5.5", 3), record("a", "claude-sonnet-5.5", 1, "detection")]);
  assert.deepEqual(models, [
    { model: "claude-sonnet-5.5", phase: "agent", requests: 2, credits: 5 },
    { model: "claude-sonnet-5.5", phase: "detection", requests: 1, credits: 1 }
  ]);
  assert.equal(summarizeModels([record("a", "claude-opus-5.5", undefined)])[0].credits, null);
  assert.equal(JSON.stringify(models).includes("DO_NOT_PUBLISH"), false);
});

test("invalid or duplicate run identities are rejected instead of double-counted", () => {
  assert.throws(() => snapshot({ metadata: { total_count: 2, workflow_runs: [run(), run()] } }), /duplicate/);
  assert.throws(() => snapshot({ metadata: { total_count: 1, workflow_runs: [run({ created_at: "not a date" })] } }), /Invalid/);
  assert.throws(() => snapshot({ metadata: { total_count: 1, workflow_runs: [run({ created_at: "2027-01-01T00:00:00Z" })] } }), /Invalid/);
});

test("a missing report is zero only when trusted job metadata proves the first attempt was entirely skipped", () => {
  const options = {
    metadata: { total_count: 1, workflow_runs: [run({ conclusion: "skipped" })] },
    report: { runs: [] },
    modelsByRun: new Map(),
    jobsByRun: new Map([[1, [{ name: "agent", status: "completed", conclusion: "skipped" }]]])
  };
  assert.equal(snapshot(options).budget.knownCredits, 0);
  assert.equal(snapshot(options).budget.complete, true);
  assert.equal(snapshot({ ...options, jobsByRun: new Map() }).budget.complete, false);
  assert.equal(snapshot({ ...options, metadata: { total_count: 1, workflow_runs: [run({ conclusion: "cancelled" })] } }).budget.complete, false);
  assert.throws(() => snapshot({ ...options, report: { runs: [usage()] } }), /contradict/);
});

test("older runs restarted or completed today cannot disappear from budget admission", () => {
  for (const status of ["in_progress", "completed"]) {
    const result = snapshot({
      metadata: { total_count: 1, workflow_runs: [run({
        created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-09T14:00:00Z", run_attempt: 2, status
      })] },
      report: { runs: [] },
      modelsByRun: new Map()
    });
    assert.equal(result.budget.complete, false, status);
    assert.equal(result.budget.state, "unknown", status);
  }
  const delayedFirstAttempt = snapshot({
    metadata: { total_count: 1, workflow_runs: [run({ created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-09T14:00:00Z" })] }
  });
  assert.equal(delayedFirstAttempt.budget.knownCredits, 119);
  const longRunning = snapshot({
    metadata: { total_count: 1, workflow_runs: [run({ created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T11:00:00Z", status: "in_progress" })] }
  });
  assert.equal(longRunning.budget.complete, false);
});

test("metadata pagination finds older reruns beyond the first page and truncated history cannot prove coverage", () => {
  const first = Array.from({ length: 100 }, (_, i) => run({ id: i + 1 }));
  const oldRerun = run({ id: 101, created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-09T14:00:00Z", run_attempt: 2, status: "in_progress" });
  const requested = [];
  const metadata = collectRunMetadata((page) => {
    requested.push(page);
    return { total_count: 101, workflow_runs: page === 1 ? first : [oldRerun] };
  });
  assert.deepEqual(requested, [1, 2]);
  assert.equal(metadata.workflow_runs.at(-1).id, 101);
  const result = snapshot({ metadata, report: { runs: [] }, modelsByRun: new Map() });
  assert.equal(result.runs[0].id, 101);
  assert.equal(result.budget.complete, false);
  assert.equal(snapshot({ metadata: { total_count: 2, workflow_runs: [run({ created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T11:00:00Z" })] } }).budget.complete, false);
});
