import assert from "node:assert/strict";
import { test } from "node:test";
import { maintenancePlan } from "../factory-maintenance.mjs";

const now = Date.parse("2026-12-18T18:05:00Z");
const time = (minutes) => new Date(now - minutes * 60_000).toISOString();
const base = "a".repeat(40);
const bot = { login: "github-actions[bot]" };
const repo = { full_name: "sidagarwal-labs/portfolio" };

// One completed, ordinary, automatic main Portfolio run that finished 120
// minutes ago. The Copilot CLI step ran for `minutes` and ended with `cli`.
function scenario({ cli, minutes, preserve = true, agent = cli }) {
  const runs = [];
  const jobs = new Map();
  const status = {};
  const github = { rest: {
    issues: { listForRepo() {} }, pulls: {},
    repos: { getBranch: () => ({ data: { commit: { sha: base } } }),
      getContent: () => ({ data: { content: Buffer.from(JSON.stringify(status)).toString("base64") } }) },
    actions: {
      listWorkflowRuns: ({ workflow_id, created }) => {
        const input = workflow_id === "portfolio-factory.lock.yml" ? runs : [];
        const selected = input.filter((r) => r.created_at >= created.slice(2));
        return { data: { total_count: selected.length, workflow_runs: selected } };
      },
      listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: jobs.get(run_id).length, jobs: jobs.get(run_id) } }),
      listWorkflowRunArtifacts: () => ({ data: { total_count: 0, artifacts: [] } }),
      createWorkflowDispatch() {}
    }
  }, paginate: () => [] };
  const id = 700, age = 120;
  runs.push({ id, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
    run_attempt: 1, head_sha: base, head_branch: "main", head_repository: repo, repository: repo,
    display_title: "Portfolio software factory", created_at: time(age + 60), updated_at: time(age),
    status: "completed", conclusion: "failure" });
  const steps = [{ name: "Execute GitHub Copilot CLI", conclusion: cli,
    started_at: time(age + 2 + minutes), completed_at: time(age + 2) }];
  if (preserve) steps.push({ name: "Preserve unreviewed candidate", conclusion: "success" });
  jobs.set(id, ["agent", "queue", "safe_outputs", "detection", "conclusion"].map((name) => ({
    name, run_attempt: 1, head_sha: base, status: "completed",
    conclusion: name === "conclusion" ? "failure" : name === "agent" ? agent : "success",
    steps: name === "agent" ? steps : name === "conclusion" ? [{ name: "Record incomplete", conclusion: "success" }] : []
  })));
  return { github, id };
}

test("a Copilot CLI step that fails after 45 minutes with a preserved candidate is an interrupted review", async () => {
  const { github, id } = scenario({ cli: "failure", minutes: 45 });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, `handoff-${id}`);
  assert.deepEqual(plan.brief, { kind: "handoff", evidence: [{ id, minutes: 45 }] });
  assert.equal(plan.lessons.interruptedReviews, 1);
});

test("a Copilot CLI step that fails at exactly 30 minutes is an interrupted review", async () => {
  const { github, id } = scenario({ cli: "failure", minutes: 30 });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, `handoff-${id}`);
  assert.deepEqual(plan.brief, { kind: "handoff", evidence: [{ id, minutes: 30 }] });
  assert.equal(plan.lessons.interruptedReviews, 1);
});

test("control: a successful Copilot CLI step with a preserved candidate is still an interrupted review", async () => {
  const { github, id } = scenario({ cli: "success", minutes: 38 });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, `handoff-${id}`);
  assert.deepEqual(plan.brief, { kind: "handoff", evidence: [{ id, minutes: 38 }] });
  assert.equal(plan.lessons.interruptedReviews, 1);
});

test("control: a cancelled Copilot CLI step is not an interrupted review", async () => {
  const { github } = scenario({ cli: "cancelled", minutes: 45 });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("control: a failed Copilot CLI step without a preserved candidate is not an interrupted review", async () => {
  const { github } = scenario({ cli: "failure", minutes: 45, preserve: false });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("control: a Copilot CLI failure under 30 minutes is not an interrupted review", async () => {
  const { github } = scenario({ cli: "failure", minutes: 29 });
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.interruptedReviews, 0);
});
