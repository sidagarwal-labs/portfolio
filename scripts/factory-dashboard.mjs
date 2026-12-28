import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export const repository = "sidagarwal-labs/portfolio";
export const runMetadataQuery = "{total_count, workflow_runs: [.workflow_runs[] | {id, run_attempt, created_at, updated_at, status, conclusion, head_branch, head_sha, event, path, display_title, actor: .actor.login}]}";
const workflow = "portfolio-factory.lock.yml";
const day = 86_400_000;
const finite = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const rounded = (value) => Math.round(value * 1_000_000) / 1_000_000;
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const timestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const text = (value, limit = 160) => typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").slice(0, limit) : "";

export function forkRun(run) {
  const match = /^Factory fork (232|233) ((feedback|issue)-([1-9]\d*)-([0-9a-f]{40})-[0-9a-f]{64})$/.exec(run.display_title);
  if (!match || !positiveId(Number(match[4])) || run.path !== `.github/workflows/${workflow}` ||
      run.head_branch !== "main" || run.event !== "workflow_dispatch" ||
      (run.actor?.login ?? run.actor) !== "github-actions[bot]") return null;
  return { ticket: Number(match[1]), key: match[2], kind: match[3], number: Number(match[4]), pin: match[5] };
}

export function parallelEnabled(controls) {
  return controls?.autoMerge === true && controls.parallel === true;
}

// A conservative dispatch check only. The paid queue still rebuilds the complete ledger.
export async function publishedBudgetReady(github, now, { project, peerId, room = "portfolio", controls }) {
  const [owner, repo] = repository.split("/");
  const { data } = await github.rest.repos.getContent({ owner, repo, ref: "factory-status", path: "status.json" });
  const status = JSON.parse(Buffer.from(data.content, "base64").toString("utf8"));
  const { projects, dailyLimit } = JSON.parse(await readFile(new URL("../.github/factory-projects.json", import.meta.url), "utf8"));
  const age = now - Date.parse(status.generatedAt);
  const parallel = project === "portfolio" && parallelEnabled(controls);
  if (!Array.isArray(status.projects) || !projects.some((p) => p.id === project) ||
      (peerId !== undefined && (!parallel || !positiveId(peerId)))) return false;
  const published = status.projects.find((p) => p.id === project)?.policy;
  const policy = project === "portfolio" ? status.policy : published;
  const reserved = positiveId(peerId) && status.budget?.reservedRun === peerId;
  // A recent snapshot can still predate a switch being turned off.
  const overlap = parallel && controls.coordinated === true && parallelEnabled(published) && published.coordinated === true;
  const extra = overlap ? roomReservation(status, room, peerId) : null;
  if (room !== "portfolio" && (project !== "portfolio" || peerId || !roomBudget(status, room))) return false;
  return status.repository === repository && status.version === 1 && age >= 0 && age <= 30 * 60_000 &&
    status.policy?.recurring === true && (reserved || extra !== null || (status.budget?.complete === true && status.budget.state === "below-limit")) &&
    finite(status.budget.knownCredits) && status.policy.dailyLimit === dailyLimit && policy?.dailyLimit === dailyLimit &&
    policy.recurring === true && !policy.paused && finite(policy.jobLimit) && finite(policy.detectionLimit) &&
    status.budget.knownCredits + (extra ?? 0) + (peerId ? 2 : 1) * teamReservation(policy) <= dailyLimit &&
    projects.length === status.projects.length &&
    projects.every(({ id }) => status.projects.some((p) => p.id === id)) &&
    status.projects.every((p) => Array.isArray(p.runs) && p.runs.every((run) => run.status === "completed" || extra !== null ||
      (reserved && p.id === "portfolio" && run.id === peerId && run.attempt === 1 && run.status === "in_progress")));
}

// Stop controls can overshoot on the final response. This is a conservative
// admission reservation, not a guarantee about account billing.
export function teamReservation(policy) {
  if (!finite(policy.jobLimit) || !finite(policy.detectionLimit)) throw new Error("Missing team reservation limits.");
  return policy.jobLimit + policy.detectionLimit + 70;
}

export function roomBudget(snapshot, room) {
  const used = snapshot.budget?.forkCredits?.[room];
  return ["232", "233"].includes(room) && finite(used) && finite(snapshot.policy?.jobLimit) &&
    finite(snapshot.policy.detectionLimit) && used + teamReservation(snapshot.policy) <= 2 * teamReservation(snapshot.policy);
}

// Only the controller's serialized queue can record a live reservation. The
// public budget remains incomplete during work; no other gap is excused.
export function roomReservation(snapshot, room, peerId) {
  const { budget, policy, projects } = snapshot;
  const teams = budget?.teams;
  if (!Array.isArray(teams) || !teams.length || !finite(policy?.jobLimit) || !finite(policy.detectionLimit) ||
      !["portfolio", "232", "233"].includes(room) || !projects.every((p) => Array.isArray(p.runs)) ||
      projects.some((p) => p.id !== "portfolio" && p.runs.some((r) => r.status !== "completed"))) return null;
  const active = projects.find((p) => p.id === "portfolio")?.runs.filter((r) => r.status !== "completed");
  if (teams.length !== active?.length || new Set(teams.map((t) => t.id)).size !== teams.length ||
      new Set(teams.map((t) => t.room)).size !== teams.length ||
      teams.some((t) => !["portfolio", "peer", "232", "233"].includes(t.room) || !finite(t.extra) ||
        !active.some((r) => r.id === t.id && r.status === "in_progress" && r.attempt === 1))) return null;
  if (peerId && !teams.some((t) => t.id === peerId && t.room === "portfolio" && t.paired)) return null;
  if (teams.some((t) => t.room === room && t.id !== peerId || room === "portfolio" && t.room === "peer")) return null;
  const spare = teams.some((t) => t.paired) && !peerId && !teams.some((t) => t.room === "peer");
  return teams.reduce((sum, t) => sum + (t.id === peerId ? 0 : t.extra), spare ? teamReservation(policy) : 0);
}

function fundedTeam(run, row, jobs, policy, now) {
  if (!run || run.run_attempt !== 1 || run.status !== "in_progress" || run.head_branch !== "main" ||
      run.path !== `.github/workflows/${workflow}` || !/^[a-f0-9]{40}$/.test(run.head_sha) ||
      !(run.event === "schedule" || run.event === "workflow_dispatch" && run.actor === "github-actions[bot]") ||
      now - Date.parse(run.created_at) >= 90 * 60000) return null;
  const matching = (name) => jobs.filter((j) => j.name === name && j.head_sha === run.head_sha &&
    j.run_id === run.id && j.run_attempt === 1);
  const [queue] = matching("queue");
  if (matching("queue").length !== 1 || queue.status !== "completed" || queue.conclusion !== "success" ||
      matching("agent").length !== 1 || matching("agent")[0].status !== "in_progress") return null;
  const room = row.fork ? String(row.assignment) : /^Portfolio order .+ peer [1-9]\d*$/.test(run.display_title) ? "peer" : "portfolio";
  const passed = (name) => queue.steps.filter((s) => s.name === name && s.conclusion === "success").length === 1;
  if (!passed("Enforce shared paid admission") || !passed(`Confirm funded room ${room}`)) return null;
  const paired = room === "portfolio" && passed("Confirm paired reservation");
  const observed = row.models.reduce((sum, model) => sum + (model.credits ?? 0), 0);
  return { id: run.id, room, paired, extra: Math.max(teamReservation(policy), observed, row.knownCredits) - row.knownCredits };
}

export function summarizeModels(records) {
  const models = new Map();
  const seen = new Set();
  for (const { phase, entry } of records) {
    if (entry.event !== "token_usage") continue;
    if (!["agent", "detection"].includes(phase) || typeof entry.request_id !== "string" ||
        typeof entry.model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,99}$/.test(entry.model)) {
      throw new Error("Unrecognized model usage record.");
    }
    const request = `${phase}:${entry.request_id}`;
    if (seen.has(request)) continue;
    seen.add(request);
    const key = `${phase}:${entry.model}`;
    const model = models.get(key) ?? { model: entry.model, phase, requests: 0, credits: 0 };
    model.requests++;
    // Per-response charges, never the running total or a guessed token price.
    model.credits = finite(model.credits) && finite(entry.ai_credits_this_response)
      ? model.credits + entry.ai_credits_this_response : null;
    models.set(key, model);
  }
  return [...models.values()].sort((a, b) => a.model.localeCompare(b.model) || a.phase.localeCompare(b.phase));
}

export function calculateBudget(runs, { now, limit, windowComplete }) {
  const recent = runs.filter((run) => run.status !== "completed" || Date.parse(run.updatedAt) > now - day);
  const knownCredits = rounded(recent.reduce((sum, run) => sum + (run.knownCredits ?? run.credits ?? 0), 0));
  const complete = windowComplete && recent.every((run) =>
    run.status === "completed" && run.credits !== null && run.attempt === 1);
  let nextEligibleAt = null;
  if (complete && knownCredits >= limit) {
    let remaining = knownCredits;
    for (const run of [...recent].sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))) {
      remaining = rounded(remaining - run.credits);
      if (remaining < limit) {
        nextEligibleAt = new Date(Date.parse(run.updatedAt) + day).toISOString();
        break;
      }
    }
  }
  return {
    knownCredits,
    complete,
    state: !complete ? "unknown" : knownCredits >= limit ? "over-limit" : "below-limit",
    nextEligibleAt
  };
}

// A detector can exceed its cap on the very first response, leaving an empty
// proxy file. Only the detector's own matching execution and billing steps count.
export function detectorOverrun(run, jobs, readLog) {
  const candidates = jobs.filter((job) => job.name === "detection");
  const [job] = candidates;
  if (candidates.length !== 1 || !positiveId(job.id) || job.run_id !== run.id || job.head_sha !== run.head_sha ||
      job.status !== "completed" || job.run_attempt !== 1 || run.run_attempt !== 1 || run.status !== "completed") return null;
  const lines = readLog(job.id).split(/\r?\n/);
  const amount = (name, pattern) => {
    const steps = job.steps.filter((step) => step.name === name);
    const [step] = steps;
    if (steps.length !== 1 || step.status !== "completed" || !timestamp(step.started_at) || !timestamp(step.completed_at)) return null;
    const matches = lines.map((line) => pattern.exec(line)).filter((match) => match &&
      Date.parse(match[1]) >= Date.parse(step.started_at) && Date.parse(match[1]) < Date.parse(step.completed_at) + 1000);
    return matches.length === 1 ? Number(matches[0][2]) : null;
  };
  const spent = amount("Execute threat detection with AWF", /^(\S+) \[engine\] 403 Maximum AI credits exceeded \((\d+(?:\.\d+)?) \/ \d+\)\.$/);
  const summary = amount("Parse threat detection token usage for step summary", /^(\S+) AI Credits: (\d+(?:\.\d+)?)$/);
  return finite(spent) && spent > 0 && spent === summary ? spent : null;
}

// With no agent telemetry, gh-aw can report the detection total as the headline.
// Only reattribute it if both the job timeline and the independent charges agree.
function detectionOnly(run, jobs, usage, observed) {
  if (run.path !== `.github/workflows/${workflow}` || run.head_branch !== "main" ||
      !(run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor === "github-actions[bot]")) ||
      run.run_attempt !== 1 || run.status !== "completed" || run.conclusion !== "failure" ||
      !/^[a-f0-9]{40}$/.test(run.head_sha) || usage?.head_sha !== run.head_sha || usage.workflow_path !== run.path ||
      usage.branch !== "main" || usage.aic_coverage !== "available" || !finite(usage.aic) || usage.aic === 0 ||
      observed.missing?.length !== 1 || observed.missing[0] !== "agent" || observed.complete ||
      !observed.models.every((m) => m.phase === "detection" && positiveId(m.requests) && finite(m.credits)) ||
      rounded(observed.models.reduce((sum, m) => sum + m.credits, 0)) !== usage.aic) return false;

  const job = (name, conclusion) => {
    const matches = jobs.filter((entry) => entry.name === name);
    const [entry] = matches;
    return matches.length === 1 && entry.run_id === run.id && entry.head_sha === run.head_sha &&
      entry.run_attempt === 1 && entry.status === "completed" && entry.conclusion === conclusion ? entry : null;
  };
  const step = (entry, name, conclusion) => {
    const matches = entry?.steps?.filter((s) => s.name === name) ?? [];
    const [s] = matches;
    return matches.length === 1 && s.status === "completed" && s.conclusion === conclusion && positiveId(s.number) ? s.number : null;
  };
  const agent = job("agent", "failure");
  const install = step(agent, "Install locked dependencies", "failure");
  const execute = step(agent, "Execute GitHub Copilot CLI", "skipped");
  return Boolean(job("queue", "success") && install && execute && install < execute &&
    step(job("detection", "success"), "Execute threat detection with AWF", "success"));
}

function productTiming(run, jobs) {
  if (run.path !== `.github/workflows/${workflow}` || run.head_branch !== "main" || run.run_attempt !== 1 ||
      !/^[0-9a-f]{40}$/.test(run.head_sha) || !(run.event === "schedule" ||
        (run.event === "workflow_dispatch" && run.actor === "github-actions[bot]"))) return null;
  const step = (name, label) => {
    const matches = jobs.filter((job) => job.name === name && job.run_id === run.id &&
      job.run_attempt === 1 && job.head_sha === run.head_sha);
    const steps = matches.length === 1 && matches[0].steps?.filter((s) => s.name === label);
    return steps?.length === 1 ? steps[0] : null;
  };
  const gate = step("queue", "Enforce shared paid admission");
  if (gate?.conclusion !== "success" || !timestamp(gate.completed_at) ||
      Date.parse(gate.completed_at) < Date.parse(run.created_at)) return null;
  const agent = step("agent", "Execute GitHub Copilot CLI");
  return {
    admittedAt: gate.completed_at,
    ...(timestamp(agent?.started_at) && agent.conclusion !== "skipped" &&
      Date.parse(agent.started_at) >= Date.parse(gate.completed_at) && {
      startedAt: agent.started_at,
      ...(timestamp(agent.completed_at) && Date.parse(agent.completed_at) >= Date.parse(agent.started_at) &&
        { endedAt: agent.completed_at })
    })
  };
}

export function buildSnapshot({ metadata, report, modelsByRun = new Map(), jobsByRun = new Map(), items, policy, now = Date.now(), runLimit = 100 }) {
  if (!Array.isArray(metadata?.workflow_runs) || !Array.isArray(report?.runs) || !Array.isArray(items) ||
      !Number.isFinite(now) || ![policy?.dailyLimit, policy?.jobLimit, policy?.detectionLimit].every(finite) ||
      policy.dailyLimit === 0 || typeof policy.recurring !== "boolean" || !Array.isArray(policy.roles)) {
    throw new Error("Incomplete factory dashboard inputs.");
  }
  const evidence = new Map(report.runs.map((run) => [run.run_id, run]));
  const seen = new Set();
  const runs = metadata.workflow_runs.map((run) => {
    if (!positiveId(run.id) || seen.has(run.id) || !timestamp(run.created_at) ||
        !timestamp(run.updated_at) || Date.parse(run.updated_at) < Date.parse(run.created_at) ||
        Date.parse(run.created_at) > now || !positiveId(run.run_attempt)) {
      throw new Error("Invalid or duplicate workflow run metadata.");
    }
    seen.add(run.id);
    const usage = evidence.get(run.id);
    const matched = usage?.repository === repository && Number(usage.run_attempt) === run.run_attempt;
    const observed = modelsByRun.get(run.id) ?? { models: [], complete: false };
    const jobs = jobsByRun.get(run.id) ?? [];
    const reported = (name) => jobs.some((job) => job.name === "agent" &&
      job.steps?.some((step) => step.name === name && step.conclusion === "success"));
    const inferenceJobs = jobs.filter((job) => ["agent", "detection"].includes(job.name));
    const skipped = run.status === "completed" && run.run_attempt === 1 && (
      (run.conclusion === "skipped" && jobs.length > 0 && jobs.every((job) => job.conclusion === "skipped")) ||
      (inferenceJobs.length === 2 && new Set(inferenceJobs.map((job) => job.name)).size === 2 &&
        inferenceJobs.every((job) => job.conclusion === "skipped"))
    );
    if (skipped && ((matched && usage.aic > 0) || observed.models.some((model) => model.credits > 0))) {
      throw new Error("Skipped jobs contradict recorded inference charges.");
    }
    const setupOnly = matched && detectionOnly(run, jobs, usage, observed);
    const agentCredits = skipped || setupOnly ? 0 : matched && usage.aic_coverage === "available" && finite(usage.aic) ? usage.aic : null;
    const detection = observed.models.filter((model) => model.phase === "detection");
    const detectionCredits = skipped ? 0 : observed.detectorFailed && !detection.length
      ? observed.overrun ?? null : (setupOnly || observed.complete) && detection.every((model) => finite(model.credits))
      ? rounded(detection.reduce((sum, model) => sum + model.credits, 0)) : null;
    const knownCredits = rounded((agentCredits ?? 0) + (detectionCredits ?? 0));
    const credits = agentCredits === null || detectionCredits === null ? null : knownCredits;
    const maintenance = run.actor === "github-actions[bot]" && run.event === "workflow_dispatch" && run.head_branch === "main" &&
      /^Portfolio maintenance ((?:handoff|setup|slow|no-change)-[1-9]\d*)$/.exec(run.display_title)?.[1];
    const fork = forkRun(run);
    const assignment = fork?.ticket || run.path === `.github/workflows/${workflow}` && run.actor === "sidagarwal-labs" &&
      run.event === "workflow_dispatch" && run.head_branch === "main" &&
      (/^Factory assignment (230|232|233|258) at [a-f0-9]{40}$/.exec(run.display_title) ??
        /^Factory assignment (233) at [a-f0-9]{64}$/.exec(run.display_title))?.[1];
    const timing = !maintenance && !assignment && productTiming(run, jobs);
    return {
      id: run.id,
      attempt: run.run_attempt,
      ...(timing && { timing }),
      ...(setupOnly && { setupOnly: true }),
      ...(maintenance && { maintenance, staged: reported("Preserve maintenance proposal") }),
      ...(assignment && { assignment: Number(assignment) }),
      ...(fork && { fork: { kind: fork.kind, number: fork.number, staged: reported("Retain reviewed fork proposal") } }),
      ...(reported("Preserve unreviewed candidate") && { unreviewed: true }),
      ...(reported("Record explicit no-op") && { noChange: true }),
      ...(reported("Record pending validation") && reported("Preserve approved candidate") && { saved: true }),
      ...(run.event === "schedule" || run.event === "workflow_dispatch" ? { event: run.event } : {}),
      createdAt: run.created_at,
      updatedAt: run.updated_at,
      status: text(run.status, 40),
      conclusion: run.conclusion === null ? null : text(run.conclusion, 40),
      branch: run.head_branch === "main" ? "main" : "non-main",
      agentCredits,
      detectionCredits,
      knownCredits,
      credits,
      models: observed.models,
      modelsComplete: skipped || setupOnly || (observed.complete && !observed.detectorFailed),
      jobs: jobs.map((job) => ({
        ...(positiveId(job.id) ? { id: job.id } : {}),
        name: text(job.name),
        status: text(job.status, 40),
        conclusion: job.conclusion === null ? null : text(job.conclusion, 40),
        currentSteps: (job.steps ?? []).filter((step) => step.status === "in_progress").map((step) => text(step.name))
      }))
    };
  }).sort((a, b) => Number(b.status !== "completed") - Number(a.status !== "completed") || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const windowComplete = metadata.total_count === runs.length;
  const budget = calculateBudget(runs, { now, limit: policy.dailyLimit, windowComplete });
  const active = runs.filter((run) => run.status !== "completed");
  if (active.length && calculateBudget(runs.filter((r) => r.status === "completed"), { now, limit: policy.dailyLimit, windowComplete }).complete) {
    const teams = active.map((row) => fundedTeam(metadata.workflow_runs.find((r) => r.id === row.id), row,
      jobsByRun.get(row.id) ?? [], policy, now));
    if (teams.every(Boolean)) budget.teams = teams;
  }
  if (active.length === 1 && active[0].attempt === 1 && active[0].status === "in_progress" &&
      jobsByRun.get(active[0].id)?.some((job) => job.name === "queue" && job.conclusion === "success" &&
        job.steps?.some((step) => step.name === "Confirm paired reservation" && step.conclusion === "success")) &&
      calculateBudget(runs.filter((run) => run !== active[0]), { now, limit: policy.dailyLimit, windowComplete }).complete) {
    budget.reservedRun = active[0].id;
  }
  return {
    version: 1,
    repository,
    generatedAt: new Date(now).toISOString(),
    policy: {
      recurring: policy.recurring,
      dailyLimit: policy.dailyLimit,
      jobLimit: policy.jobLimit,
      detectionLimit: policy.detectionLimit,
      ...(policy.runtime && { runtime: { calls: policy.runtime.calls, agentMinutes: policy.runtime.agentMinutes,
        jobMinutes: policy.runtime.jobMinutes, reservation: teamReservation(policy) } }),
      roles: policy.roles.map((role) => ({ role: text(role.role, 50), model: text(role.model, 100) }))
    },
    budget,
    backlog: items.map((item) => {
      if (!positiveId(item.number)) throw new Error("Invalid factory backlog item.");
      return { number: item.number, title: text(item.title), kind: item.pull_request ? "pull" : "issues" };
    }),
    runs: runs.slice(0, runLimit)
  };
}

export function collectRunMetadata(fetchPage) {
  const metadata = { total_count: 0, workflow_runs: [] };
  for (let page = 1; page <= 100; page++) {
    const result = fetchPage(page);
    if (!Number.isSafeInteger(result?.total_count) || result.total_count < 0 || !Array.isArray(result.workflow_runs)) {
      throw new Error("Invalid workflow metadata page.");
    }
    metadata.total_count = Math.max(metadata.total_count, result.total_count);
    metadata.workflow_runs.push(...result.workflow_runs);
    if (result.workflow_runs.length < 100) break;
  }
  return metadata;
}

const json = (contents) => JSON.parse(contents.replace(/^\uFEFF/, ""));
const gh = (...args) => json(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }));

export async function readModels(directory) {
  const records = [];
  const missing = [];
  for (const phase of ["agent", "detection"]) {
    const file = path.join(directory, "usage", phase, "token_usage.jsonl");
    try {
      const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
      for await (const line of lines) if (line.trim()) records.push({ phase, entry: json(line) });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      missing.push(phase);
      console.warn(`factory dashboard: ${phase} model telemetry unavailable for ${path.basename(directory)}`);
    }
  }
  const models = summarizeModels(records);
  if (!models.some((model) => model.phase === "detection") && !missing.includes("detection")) {
    const result = await readFile(path.join(directory, "usage", "detection", "detection_result.json"), "utf8")
      .catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
    if (result && json(result).reason === "agent_failure") return { models, complete: false, missing, detectorFailed: true };
  }
  return { models, complete: !missing.length, missing };
}

export async function readPolicy(workflowSource = ".github/workflows/portfolio-factory.md", roleNames = ["coordinator", "explorer", "thinker", "builder", "test-author", "reviewer", "scout"]) {
  const source = await readFile(workflowSource, "utf8");
  const number = (expression) => {
    const match = source.match(expression);
    if (!match) throw new Error("Factory budget policy was not found in the workflow source.");
    return Number(match[1]);
  };
  if (!["true", "false"].includes(process.env.FACTORY_ENABLED)) throw new Error("FACTORY_ENABLED must explicitly be true or false.");
  const roles = [];
  for (const role of roleNames) {
    const profile = await readFile(`.github/agents/factory-${role}.agent.md`, "utf8");
    const model = profile.match(/^model: ([a-zA-Z0-9._-]+)\r?$/m)?.[1];
    if (!model) throw new Error(`Missing configured model for ${role}.`);
    roles.push({ role, model });
  }
  return {
    recurring: process.env.FACTORY_ENABLED === "true",
    dailyLimit: number(/^max-daily-ai-credits: (\d+)\r?$/m),
    jobLimit: number(/^max-ai-credits: (\d+)\r?$/m),
    detectionLimit: number(/^  threat-detection:\r?\n    max-ai-credits: (\d+)\r?$/m),
    runtime: {
      calls: number(/^max-turns: (\d+)\r?$/m),
      agentMinutes: number(/^timeout-minutes: (\d+)\r?$/m),
      jobMinutes: number(/^  agent:\r?\n(?:    .*\r?\n)*?    timeout-minutes: (\d+)\r?$/m)
    },
    roles
  };
}

async function main() {
  const [reportFile, usageRoot, outputFile] = process.argv.slice(2);
  if (!reportFile || !usageRoot || !outputFile || process.argv.length !== 5) {
    throw new Error("Usage: node scripts/factory-dashboard.mjs <gh-aw-report.json> <usage-directory> <output.json>");
  }
  const report = json(await readFile(reportFile, "utf8"));
  const metadata = collectRunMetadata((page) => gh(
    `repos/${repository}/actions/workflows/${workflow}/runs?per_page=100&page=${page}`,
    "--jq", runMetadataQuery
  ));
  const items = gh("--paginate", "--slurp", `repos/${repository}/issues?state=open&labels=software-factory&per_page=100`).flat();
  const modelsByRun = new Map();
  const jobsByRun = new Map();
  for (const run of metadata.workflow_runs) {
    if (!positiveId(run.id)) throw new Error("Invalid run ID.");
    const evidence = report.runs.find((entry) => entry.run_id === run.id && Number(entry.run_attempt) === run.run_attempt);
    if (evidence) modelsByRun.set(run.id, await readModels(path.join(usageRoot, `run-${run.id}`)));
    if (run.status !== "completed" || Date.parse(run.updated_at) > Date.now() - day) {
      const pages = gh("--paginate", "--slurp", `repos/${repository}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
      jobsByRun.set(run.id, pages.flatMap((page) => page.jobs));
    }
  }
  const snapshot = buildSnapshot({ metadata, report, modelsByRun, jobsByRun, items, policy: await readPolicy() });
  await writeFile(outputFile, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`factory dashboard: ${snapshot.runs.length} runs; rolling known credits ${snapshot.budget.knownCredits.toFixed(6)}; coverage ${snapshot.budget.complete ? "complete" : "incomplete"}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
