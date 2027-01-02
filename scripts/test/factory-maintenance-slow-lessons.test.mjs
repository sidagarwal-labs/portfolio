import assert from "node:assert/strict";
import { test } from "node:test";
import { maintenancePlan } from "../factory-maintenance.mjs";

const repository = "sidagarwal-labs/portfolio";
const now = Date.parse("2026-12-18T18:05:00Z");
const time = (minutes) => new Date(now - minutes * 60_000).toISOString();
const base = "a".repeat(40);
const bot = { login: "github-actions[bot]" };
const repo = { full_name: repository };

// Minimal synthetic GitHub client, newest run first.
function fixture() {
  const runs = [];
  const jobs = new Map();
  const github = { rest: { actions: {
    listWorkflowRuns: ({ created }) => {
      const selected = runs.filter((r) => r.created_at >= created.slice(2));
      return { data: { total_count: selected.length, workflow_runs: selected } };
    },
    listJobsForWorkflowRun: ({ run_id }) => ({ data: { total_count: jobs.get(run_id).length, jobs: jobs.get(run_id) } })
  }, repos: { getBranch: () => ({ data: { commit: { sha: base } } }) } } };
  // kind: "work" (successful run that changed something), "empty" (successful no-change run),
  // "handoff" (failed CLI with a preserved candidate), "failed-cli" (failed CLI, nothing preserved).
  // `age` is how many minutes ago the run finished; the CLI step ends two minutes earlier.
  const add = (id, age, kind, cliMinutes, overrides = {}) => {
    const failed = kind === "handoff" || kind === "failed-cli";
    const run = { id, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
      run_attempt: 1, head_sha: base, head_branch: "main", head_repository: repo, repository: repo,
      display_title: "Portfolio software factory", created_at: time(age + 45), updated_at: time(age),
      status: "completed", conclusion: failed ? "failure" : "success", ...overrides };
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
  // A bot-dispatched maintenance run that already used today's slot.
  const attempt = (id, age, title) => {
    runs.unshift({ id, actor: bot, path: ".github/workflows/portfolio-factory.lock.yml", event: "workflow_dispatch",
      run_attempt: 1, head_sha: base, head_branch: "main", head_repository: repo, repository: repo,
      display_title: title, created_at: time(age + 10), updated_at: time(age), status: "completed", conclusion: "success" });
  };
  return { github, add, attempt };
}

test("two slow runs are the maintenance case and both are reported as slowRuns", async () => {
  const { github, add } = fixture();
  add(1, 180, "work", 36);
  add(2, 60, "work", 50);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "slow-2");
  assert.deepEqual(plan.brief, { kind: "slow", evidence: [{ id: 2, minutes: 50 }, { id: 1, minutes: 36 }] });
  assert.equal(plan.lessons.slowRuns, 2);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("a single slow run returns no key but is still reported as slowRuns 1", async () => {
  const { github, add } = fixture();
  add(1, 180, "work", 10);
  add(2, 60, "work", 40);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.brief, undefined);
  assert.equal(plan.lessons.slowRuns, 1);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("no slow runs reports slowRuns 0 rather than omitting it", async () => {
  const { github, add } = fixture();
  add(1, 180, "work", 10);
  add(2, 60, "work", 20);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.slowRuns, 0);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("with no runs at all slowRuns is 0", async () => {
  const { github } = fixture();
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.slowRuns, 0);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("a slow case already attempted today returns no key but still reports slowRuns", async () => {
  const { github, add, attempt } = fixture();
  add(1, 300, "work", 36);
  add(2, 240, "work", 45);
  add(3, 180, "work", 38);
  attempt(9, 120, "Portfolio maintenance slow-1");
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined, "one maintenance attempt per day");
  assert.equal(plan.brief, undefined);
  assert.equal(plan.lessons.slowRuns, 3);
  assert.equal(plan.lessons.noChanges, 0);
  assert.equal(plan.lessons.interruptedReviews, 0);
});

test("the 35-minute floor counts exactly 35 and 35.9 minutes but not 34.9 minutes", async () => {
  const { github, add } = fixture();
  add(1, 240, "work", 34.9);
  add(2, 180, "work", 35);
  add(3, 120, "work", 35.9);
  add(4, 60, "work", 34.9);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.lessons.slowRuns, 2, "34.9 minutes floors to 34 and does not count");
  assert.equal(plan.key, "slow-3");
  assert.deepEqual(plan.brief, { kind: "slow", evidence: [{ id: 3, minutes: 35 }, { id: 2, minutes: 35 }] });
});

test("a lone 34.9-minute run is not slow evidence", async () => {
  const { github, add } = fixture();
  add(1, 60, "work", 34.9);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, undefined);
  assert.equal(plan.lessons.slowRuns, 0);
});

test("runs that are not valid evidence do not count toward slowRuns", async () => {
  const { github, add } = fixture();
  add(1, 1500, "work", 60); // finished more than 24 hours ago
  add(2, 240, "failed-cli", 60); // failed CLI, nothing preserved
  add(3, 180, "work", 60, { actor: { login: "octocat" } }); // human dispatch
  add(4, 120, "handoff", 32); // verified handoff, but under the 35 minute floor
  add(5, 60, "work", 40); // the only valid slow run
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.lessons.slowRuns, 1);
  assert.equal(plan.lessons.interruptedReviews, 1);
  assert.equal(plan.key, "handoff-4", "the handoff remains the higher-priority case");
});

test("a verified failed-CLI handoff of 40 minutes counts as a slow run alongside its interrupted review", async () => {
  const { github, add } = fixture();
  add(1, 180, "work", 36);
  add(2, 60, "handoff", 40);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "handoff-2");
  assert.equal(plan.lessons.interruptedReviews, 1);
  assert.equal(plan.lessons.slowRuns, 2);
  assert.equal(plan.lessons.noChanges, 0);
});

test("slowRuns sits beside the no-change streak when a no-change case is returned", async () => {
  const { github, add } = fixture();
  add(1, 240, "empty", 40);
  add(2, 180, "empty", 10);
  add(3, 120, "empty", 10);
  add(4, 60, "empty", 10);
  const plan = await maintenancePlan(github, now);
  assert.equal(plan.key, "no-change-4");
  assert.equal(plan.lessons.noChanges, 4);
  assert.equal(plan.lessons.interruptedReviews, 0);
  assert.equal(plan.lessons.slowRuns, 1);
});
