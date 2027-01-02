import assert from "node:assert/strict";
import { test } from "node:test";
import { maintenancePlan } from "../factory-maintenance.mjs";

const repository = "sidagarwal-labs/portfolio";
const now = Date.parse("2026-12-18T18:05:00Z");
const time = (minutes) => new Date(now - minutes * 60_000).toISOString();
const base = "a".repeat(40);
const bot = { login: "github-actions[bot]" };
const repo = { full_name: repository };

// Minimal fake GitHub client, newest run first, shaped like the existing maintenance fixture.
function fixture() {
  const runs = [];
  const jobs = new Map();
  const github = { rest: {
    repos: { getBranch: () => ({ data: { commit: { sha: base } } }) },
    actions: {
      listWorkflowRuns: ({ created }) => {
        const selected = runs.filter((r) => r.created_at >= created.slice(2));
        return { data: { total_count: selected.length, workflow_runs: selected } };
      },
      listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: jobs.get(run_id).length, jobs: jobs.get(run_id) } })
    }
  } };
  // kind: "empty" (no-change), "handoff" (verified failed-CLI handoff), "failed-cli" (failed CLI, nothing preserved)
  const add = (id, age, kind, cliMinutes = 10) => {
    const failed = kind !== "empty";
    const run = { id, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
      run_attempt: 1, head_sha: base, head_branch: "main", head_repository: repo, repository: repo,
      display_title: "Portfolio software factory", created_at: time(age + 45), updated_at: time(age),
      status: "completed", conclusion: failed ? "failure" : "success" };
    const steps = [{ name: "Execute GitHub Copilot CLI", conclusion: failed ? "failure" : "success",
      started_at: time(age + 2 + cliMinutes), completed_at: time(age + 2) }];
    if (kind === "handoff") steps.push({ name: "Preserve unreviewed candidate", conclusion: "success" });
    if (kind === "empty") steps.push({ name: "Record explicit no-op", conclusion: "success" });
    jobs.set(id, ["agent", "queue", "safe_outputs", "detection", "conclusion"].map((name) => ({
      name, run_attempt: 1, head_sha: base, status: "completed",
      conclusion: name === "conclusion" ? run.conclusion : name === "agent" && failed ? "failure" : "success",
      steps: name === "agent" ? steps : name === "conclusion" && failed ? [{ name: "Record incomplete", conclusion: "success" }] : []
    })));
    runs.unshift(run);
    return run;
  };
  return { github, add };
}

test("a verified failed-CLI handoff inside a no-change run stops the streak and is the maintenance case", async () => {
  const { github, add } = fixture();
  add(1, 240, "empty");
  add(2, 180, "handoff", 40);
  add(3, 120, "empty");
  add(4, 60, "empty");
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "handoff-2");
  assert.equal(plan.lessons.interruptedReviews, 1);
  assert.equal(plan.lessons.noChanges, 2, "the streak stops at the handoff");
  assert.equal(plan.cooldown, null);
  assert.deepEqual(plan.brief, { kind: "handoff", evidence: [{ id: 2, minutes: 40 }] });
});

test("failed-CLI runs that preserved nothing are not slow-run evidence", async () => {
  const { github, add } = fixture();
  add(1, 180, "failed-cli", 40);
  add(2, 60, "failed-cli", 40);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined, "no slow case from runs that are not verified handoffs");
  assert.equal(plan.brief, undefined);
  assert.equal(plan.lessons.interruptedReviews, 0);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.cooldown, null);
});

test("a failed-CLI run that preserved nothing neither breaks nor joins a no-change streak", async () => {
  const { github, add } = fixture();
  add(1, 240, "empty");
  add(2, 180, "empty");
  add(3, 120, "failed-cli", 40);
  add(4, 60, "empty");
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "no-change-4");
  assert.equal(plan.lessons.noChanges, 3, "only the three real no-change results are counted");
  assert.equal(plan.lessons.interruptedReviews, 0);
  assert.equal(plan.cooldown, time(60 - 120), "the cooldown starts from the newest no-change completion");
  assert.deepEqual(plan.brief, { kind: "no-change", evidence: [{ id: 4, minutes: 10 }, { id: 2, minutes: 10 }, { id: 1, minutes: 10 }] });
});
