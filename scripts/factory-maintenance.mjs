import { setTimeout as sleep } from "node:timers/promises";
import { repository, teamReservation } from "./factory-dashboard.mjs";
import { readDiscovery } from "./factory-memory.mjs";
import { ticketForRun } from "./factory-orders.mjs";
import { finishedJob, firstAttempt, history, runJobs } from "./factory-repair.mjs";

const [owner, repo] = repository.split("/");
const bot = "github-actions[bot]";
const workflow = "portfolio-factory.lock.yml";
const hour = 3_600_000;
const day = 24 * hour;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const minutes = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
const prefix = "Portfolio maintenance ";
const kinds = ["handoff", "setup", "slow", "no-change"];

export function maintenanceKey(value) {
  const [, kind, source] = /^([a-z-]+)-([1-9]\d*)$/.exec(value) ?? [];
  return kinds.includes(kind) && positive(Number(source)) ? { kind, source: Number(source) } : null;
}

export async function retryTransientRead(request, options, pause = sleep) {
  try {
    return await request(options);
  } catch (error) {
    if (options.method !== "GET" || ![502, 503, 504].includes(error.status)) throw error;
    console.warn(`Factory metadata read returned ${error.status}. Retrying once.`);
    await pause(2000);
    return request(options);
  }
}

// Only ordinary, automatic main investigations can supply a maintenance case.
// Never pass an issue body, a log, or an unreviewed product patch to this lane.
async function observation(github, run, advisoryBase) {
  const jobs = await runJobs(github, run.id);
  const agent = finishedJob(jobs, "agent", run.head_sha, "success") ?? finishedJob(jobs, "agent", run.head_sha, "failure");
  const passed = (job, name) => job?.steps.some((s) => s.name === name && s.conclusion === "success");
  if (!agent || !finishedJob(jobs, "queue", run.head_sha) || !finishedJob(jobs, "detection", run.head_sha) ||
      !finishedJob(jobs, "safe_outputs", run.head_sha)) return null;
  const cli = agent.steps.filter((s) => s.name === "Execute GitHub Copilot CLI");
  if (cli.length !== 1) return null;
  if (cli[0].conclusion === "skipped" && agent.conclusion === "failure" && run.conclusion === "failure" &&
      agent.steps.some((s) => s.name === "Install locked dependencies" && s.conclusion === "failure")) {
    return { id: run.id, setup: true };
  }
  // The CLI may itself fail (timeout or non-zero exit) while post-steps still preserve the candidate.
  const failedCli = agent.conclusion === "failure" && cli[0].conclusion === "failure";
  if (!failedCli && (agent.conclusion !== "success" || cli[0].conclusion !== "success")) return null;
  const duration = Math.floor((Date.parse(cli[0].completed_at) - Date.parse(cli[0].started_at)) / 60_000);
  if (!Number.isFinite(duration) || duration < 0) return null;
  const incomplete = finishedJob(jobs, "conclusion", run.head_sha, "failure");
  const handoff = run.conclusion === "failure" && duration >= 30 && passed(incomplete, "Record incomplete") &&
    passed(agent, "Preserve unreviewed candidate");
  // A failed CLI run is evidence only as a handoff; otherwise it stays out of slow and no-change streaks.
  if (failedCli && !handoff) return null;
  const noChange = run.conclusion === "success" && passed(agent, "Record explicit no-op");
  const note = noChange && run.head_sha === advisoryBase && agent.run_id === run.id && readDiscovery(agent);
  return {
    id: run.id, minutes: duration, finished: run.updated_at,
    noChange, handoff, ...(note && note.probes.length && { note })
  };
}

async function unusedPreflight(github, run) {
  if (run.conclusion !== "failure" || !firstAttempt(run, workflow, run.head_sha) || !/^[a-f0-9]{40}$/.test(run.head_sha)) return false;
  const jobs = await runJobs(github, run.id);
  const queue = finishedJob(jobs, "queue", run.head_sha, "failure");
  return queue?.steps.some((s) => s.name === "Check the factory backlog" && s.conclusion === "failure") &&
    queue.steps.every((s) => s.conclusion !== "failure" || s.name === "Check the factory backlog") &&
    queue.steps.some((s) => s.name === "Enforce shared paid admission" && s.conclusion === "skipped") &&
    ["agent", "detection"].every((name) => finishedJob(jobs, name, run.head_sha, "skipped"));
}

// Consecutive explicit no-change discoveries of one main revision defer the
// next discovery from the newest completion: the third by 2 hours, the fourth
// by 6 and any later one by 24. Another result, a new main revision or a newer
// owner order restarts the count; orders and repairs never wait for it.
const backoff = [2 * hour, 6 * hour, 24 * hour];

const discoveries = (runs, now, currentId) => runs.filter((r) => (!currentId || r.id < currentId) &&
  r.display_title === "Portfolio software factory" && firstAttempt(r, workflow, r.head_sha) &&
  /^[a-f0-9]{40}$/.test(r.head_sha) && Date.parse(r.updated_at) <= now).sort((a, b) => b.id - a.id);

export async function coolingUntil(github, runs, now, currentId, observed = new Map()) {
  const order = Math.max(0, ...runs.filter((r) => (!currentId || r.id < currentId) && ticketForRun(r)).map((r) => r.id));
  const streak = [];
  let reads = 0;
  for (const run of discoveries(runs, now, currentId)) {
    if (run.id < order || streak.length === backoff.length + 2) break;
    let record = observed.get(run.id);
    if (record === undefined) {
      // An admission-denied cron ends within a minute or two; a paid run cannot.
      if (Date.parse(run.updated_at) - Date.parse(run.created_at) < 5 * 60_000) continue;
      if (reads++ === 12) break;
      record = await observation(github, run);
    }
    if (!record) continue;
    if (!record.noChange || (streak.length && run.head_sha !== streak[0].base)) break;
    streak.push({ id: run.id, base: run.head_sha, finished: record.finished });
  }
  if (streak.length < 3) return 0;
  const { data } = await github.rest.repos.getBranch({ owner, repo, branch: "main" });
  if (data.commit.sha !== streak[0].base) return 0;
  return Date.parse(streak[0].finished) + backoff[streak.length - 3];
}

// Rebuild the same decision at dispatch and inside the serialized queue. A
// maintenance run replaces discovery; it cannot become evidence for itself.
export async function maintenancePlan(github, now, context, currentId = context?.runId, advisoryBase) {
  const runs = await history(github, workflow, new Date(now - 7 * day).toISOString());
  const attempts = runs.filter((r) => r.actor?.login === bot && r.event === "workflow_dispatch" &&
    r.display_title?.startsWith(prefix) && (!currentId || r.id < currentId));
  const recent = discoveries(runs, now, currentId).filter((r) => Date.parse(r.created_at) > now - day).slice(0, 12);
  const evidence = [];
  const observed = new Map();
  for (const run of recent) {
    const record = await observation(github, run, advisoryBase);
    observed.set(run.id, record);
    if (record) evidence.push(record);
  }
  const streak = [];
  for (const result of evidence) {
    if (!result.noChange) break;
    streak.push(result);
  }
  const coolUntil = await coolingUntil(github, runs, now, currentId, observed);
  const cooldown = coolUntil > now ? new Date(coolUntil).toISOString() : null;
  const available = !runs.some((run) => run.status !== "completed" && (!currentId || run.id < currentId));
  const interrupted = evidence.filter((e) => e.handoff);
  const slow = evidence.filter((e) => e.minutes >= 35);
  const problems = [
    ["handoff", interrupted, 1],
    ["setup", evidence.filter((e) => e.setup), 2],
    ["slow", slow, 2],
    ["no-change", streak, 3]
  ];
  const lessons = { noChanges: streak.length, interruptedReviews: interrupted.length, slowRuns: slow.length };
  const handoffs = evidence.filter((e) => e.note).slice(0, 3).map(({ id, note }) => ({ id, ...note }));
  if (handoffs.length) lessons.handoffs = handoffs;
  const match = available && problems.find(([kind, rows, threshold]) => rows.length >= threshold &&
    !attempts.some((run) => run.display_title.startsWith(`${prefix}${kind}-`) && Date.parse(run.created_at) <= now - day));
  if (!match) return { cooldown, lessons };
  const [kind, rows] = match;
  const key = `${kind}-${rows[0].id}`;
  // A failed metadata request can precede admission. Keep its hourly slot,
  // permit one new preflight for the same case, and never retry a paid run.
  const today = attempts.filter((run) => Date.parse(run.created_at) > now - day);
  if (today.length && !(today.length === 1 && today[0].display_title === prefix + key &&
      await unusedPreflight(github, today[0]))) return { cooldown, lessons };
  if (context) {
    const current = runs.find((r) => r.id === context.runId);
    if (current?.display_title !== prefix + key || current.actor?.login !== bot || current.event !== "workflow_dispatch" ||
        current.run_attempt !== 1 || current.status !== "in_progress" || current.head_sha !== context.sha ||
        current.path !== `.github/workflows/${workflow}` || current.head_branch !== "main" ||
        current.repository?.full_name !== repository || current.head_repository?.full_name !== repository) {
      throw new Error("Missing or changed maintenance assignment.");
    }
  }
  return { key, cooldown, lessons, brief: { kind, evidence: rows.slice(0, 5).map(({ id, minutes }) => ({ id, minutes })) } };
}

export const checkWorkflow = "factory-maintenance-checks.yml";
export const checkTitle = (id, digest) => `Check maintenance ${id} at ${digest}`;

export async function maintenanceArtifact(github, run) {
  if (!firstAttempt(run, workflow, run.head_sha) || run.event !== "workflow_dispatch" || run.conclusion !== "success" ||
      !positive(run.id) || !run.display_title?.startsWith(prefix) || !maintenanceKey(run.display_title.slice(prefix.length))) return null;
  const jobs = await runJobs(github, run.id);
  const agent = finishedJob(jobs, "agent", run.head_sha);
  if (!agent?.steps.some((s) => s.name === "Preserve maintenance proposal" && s.conclusion === "success")) return null;
  if (!["queue", "detection", "safe_outputs", "conclusion"].every((name) => finishedJob(jobs, name, run.head_sha))) {
    throw new Error("Missing maintenance completion evidence.");
  }
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ owner, repo, run_id: run.id, per_page: 100 });
  const proposals = data.artifacts.filter((entry) => entry.name.startsWith("factory-maintenance-"));
  const digest = /^factory-maintenance-([a-f0-9]{64})$/.exec(proposals[0]?.name)?.[1];
  if (data.total_count !== data.artifacts.length || proposals.length !== 1 || !digest || proposals[0].expired !== false) {
    throw new Error("Missing or ambiguous maintenance artifact.");
  }
  return digest;
}

export async function checkMaintenance(github, run) {
  const digest = await maintenanceArtifact(github, run);
  if (!digest) return "Maintenance finished without a staged change.";
  const checks = await history(github, checkWorkflow, run.created_at);
  if (checks.some((check) => check.display_title === checkTitle(run.id, digest) && check.actor?.login === bot)) {
    return "Maintenance evaluation already requested.";
  }
  const { data } = await github.rest.repos.getBranch({ owner, repo, branch: "main" });
  if (data.commit.sha !== run.head_sha) return "Maintenance base changed. Inspect the proposal before testing.";
  await github.rest.actions.createWorkflowDispatch({ owner, repo, workflow_id: checkWorkflow, ref: "main",
    inputs: { source: String(run.id), digest } });
  return `Requested isolated evaluation of maintenance run ${run.id}.`;
}

function diagnose(project, snapshot, now, cooling = 0) {
  const order = project.workOrder;
  const active = project.runs.find((r) => (!r.assignment || r.assignment === 230) && r.status !== "completed") ?? project.delivery?.check ?? order?.check;
  if (active) return { state: "active", runId: active.id };
  if (!project.policy.recurring || project.policy.paused || order?.state === "paused") return { state: "paused" };
  if (project.id === "reticle") {
    if (!order || order.state === "incomplete") return { state: "unverified" };
    if (order.state === "unassigned") return { state: "assignment" };
    if (order.state.endsWith("-failed")) return { state: "check-failed", runId: order.publicationRun ?? order.validationRun ?? order.runId ?? order.baselineRun };
    if (["review", "held", "feedback-changed", "fork-changed", "rules-changed"].includes(order.state)) return { state: "held" };
    if (order.state !== "assigned") return { state: "watching" };
  }
  if (project.id === "mcp-typescript-sdk") {
    if (!project.scout || project.scout.state === "unavailable") return { state: "unverified" };
    return { state: ["watching", "validating"].includes(project.scout.state) ? "watching" : "held" };
  }
  if (project.repair?.state === "stopped") return { state: "check-failed", runId: project.repair.attempt };
  if (project.delivery || project.flow?.tickets.some((item) => ["held", "supervised", "sign-off", "review", "awaiting-ci"].includes(item.stage))) {
    return { state: "held" };
  }
  if (snapshot.projects.some((p) => p.runs.some((run) => run.status !== "completed"))) return { state: "busy" };
  if (!snapshot.budget.complete) {
    const gap = snapshot.projects.flatMap((p) => p.runs).find((r) => Date.parse(r.updatedAt) > now - day &&
      (r.credits === null || r.attempt !== 1));
    return { state: "usage", runId: gap?.id };
  }
  if (snapshot.budget.state !== "below-limit" ||
      snapshot.budget.knownCredits + teamReservation(project.policy) > snapshot.policy.dailyLimit) {
    return { state: "budget" };
  }
  if (project.id !== "portfolio") return { state: "watching" };
  if (project.repair || project.flow?.tickets.some((item) => item.stage === "ready")) return { state: "scheduled" };
  if (project.backlog.length) return { state: "held" };
  const last = project.runs.find((run) => !run.assignment && run.branch === "main" && run.jobs.some((job) => job.name === "agent" && job.conclusion !== "skipped"));
  if (last?.setupOnly) return { state: "setup", runId: last.id };
  if (last?.unreviewed) return { state: "unreviewed", runId: last.id };
  if (last?.conclusion === "failure") return { state: "check-failed", runId: last.id };
  // A deliberate no-change cooldown is not a missed slot; allow the usual grace after it.
  if (Math.max(last ? Date.parse(last.updatedAt) : 0, cooling) < now - 2 * hour) return { state: "overdue", runId: last?.id };
  return { state: "watching" };
}

const stalls = ["usage", "setup", "unreviewed", "check-failed", "overdue", "unverified", "signal"];
const states = [...stalls, "active", "paused", "assignment", "watching", "held", "busy", "budget", "scheduled", "local"];
const validTime = (time, now) => typeof time === "string" && Date.parse(time) <= now && Date.parse(time) >= now - 7 * day &&
  new Date(time).toISOString() === time;

// History is presentation only. Copy allowlisted fields, never replay an old
// snapshot as authority for a dispatch or proof that an incident was fixed.
export function roomReport(snapshot, previous, signal, enabled, now = Date.now(), probeId, cooling = 0) {
  const rooms = snapshot.projects.map((project) => ({ id: project.id, ...diagnose(project, snapshot, now, cooling) }));
  if (snapshot.localResearch) {
    const age = now - Date.parse(signal?.reportedAt);
    const reported = signal && Object.keys(signal).length === 2 && age >= 0 && age < 8 * 60_000 &&
      ["waiting", "completed", "stopped", "training", "experimenting"].includes(signal.phase);
    rooms.push({ id: snapshot.localResearch.id, state: !snapshot.localResearch.enabled ? "paused" : reported ? "local" : "signal" });
  }
  const lessons = [];
  const time = new Date(now).toISOString();
  for (const room of rooms) {
    const old = previous?.rooms?.find((entry) => entry.id === room.id);
    const continuing = old && old.state === room.state && old.runId === room.runId;
    // A pending cron can temporarily hide a fault, then skip both workers.
    // The same failed run is still one episode, not a new diagnostic request.
    const prior = continuing ? old : positive(room.runId) && previous?.lessons?.find((event) =>
      event.id === room.id && event.state === room.state && event.runId === room.runId && validTime(event.since, now));
    room.since = prior && validTime(prior.since, now) ? prior.since : time;
    if (enabled && stalls.includes(room.state) && positive(probeId)) {
      room.probe = prior && positive(prior.probe) ? prior.probe : probeId;
    }
    if (old && !continuing && stalls.includes(old.state) && validTime(old.since, now)) {
      lessons.push({ id: room.id, state: old.state, since: old.since, until: time, next: room.state,
        ...(positive(old.runId) && { runId: old.runId }), ...(positive(old.probe) && { probe: old.probe }) });
    }
  }
  for (const event of previous?.lessons ?? []) {
    if (positive(event.runId) && rooms.some((room) =>
      room.id === event.id && room.state === event.state && room.runId === event.runId)) continue;
    if (rooms.some((room) => room.id === event.id) && stalls.includes(event.state) && states.includes(event.next) &&
        validTime(event.since, now) && validTime(event.until, now) && Date.parse(event.since) <= Date.parse(event.until)) {
      lessons.push({ id: event.id, state: event.state, since: event.since, until: event.until, next: event.next,
        ...(positive(event.runId) && { runId: event.runId }), ...(positive(event.probe) && { probe: event.probe }) });
    }
  }
  const portfolio = snapshot.projects.find((p) => p.id === "portfolio");
  const recent = portfolio.runs.filter((r) => !r.assignment && r.branch === "main" && r.status === "completed" && Date.parse(r.updatedAt) > now - 7 * day);
  const noChange = recent.filter((r) => r.noChange && r.conclusion === "success");
  const unreviewed = recent.filter((r) => r.unreviewed).slice(0, 5).map((r) => r.id);
  const slowest = recent.filter((r) => r.jobs.some((j) => j.name === "agent" && j.conclusion === "success"))
    .map((r) => ({ runId: r.id, minutes: minutes(r.createdAt, r.updatedAt) })).sort((a, b) => b.minutes - a.minutes)[0];
  return { enabled, rooms, lessons: lessons.slice(0, 12), unreviewed, attempts: [], ...(slowest && { slowest }),
    noChange: { count: noChange.length, minutes: noChange.reduce((sum, r) => sum + minutes(r.createdAt, r.updatedAt), 0),
      credits: noChange.every((r) => Number.isFinite(r.credits)) ? Math.round(noChange.reduce((sum, r) => sum + r.credits, 0)) : null } };
}

// The dashboard locates a retained handoff but never downloads a candidate.
async function handoffMetadata(github, source, now) {
  const { data: run } = await github.rest.actions.getWorkflowRun({ owner, repo, run_id: source });
  if (run.id !== source || !firstAttempt(run, workflow, run.head_sha) || !/^[a-f0-9]{40}$/.test(run.head_sha)) return null;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ owner, repo, run_id: source, per_page: 100 });
  const entries = data.artifacts.filter((entry) => entry.name.startsWith("factory-unreviewed-"));
  const [item] = entries;
  const digest = /^factory-unreviewed-([a-f0-9]{64})$/.exec(item?.name)?.[1];
  const origin = item?.workflow_run;
  if (data.total_count !== data.artifacts.length || entries.length !== 1 || !digest || item.expired !== false ||
      !(Date.parse(item.expires_at) > now) || origin?.id !== source || origin.head_sha !== run.head_sha ||
      origin.head_branch !== "main" || !positive(run.repository.id) || origin.repository_id !== run.repository.id ||
      origin.head_repository_id !== run.repository.id) return null;
  return { source, base: run.head_sha, digest, expiresAt: item.expires_at };
}

export async function maintenanceReport(github, snapshot, previous, enabled, probeId, now = Date.now()) {
  let signal;
  if (snapshot.localResearch?.enabled) {
    try {
      const { data } = await github.rest.repos.getContent({ owner, repo, path: "research.json", ref: "factory-status" });
      signal = JSON.parse(Buffer.from(data.content, "base64"));
    } catch (error) {
      if (error.status !== 404 && !(error instanceof SyntaxError)) throw error;
      console.warn("No valid local reporter observation. Do not infer worker activity.");
    }
  }
  // Read the discovery cooldown only when the Portfolio room would otherwise report a long gap.
  const portfolio = snapshot.projects.find((p) => p.id === "portfolio");
  let cooling = 0;
  if (portfolio && diagnose(portfolio, snapshot, now).state === "overdue") {
    try {
      cooling = await coolingUntil(github, await history(github, workflow, new Date(now - 7 * day).toISOString()), now);
    } catch (error) {
      console.warn(`Discovery cooldown unavailable (${error.status ?? "incomplete evidence"}). Reporting the gap.`);
    }
  }
  const report = roomReport(snapshot, previous, signal, enabled, now, probeId, cooling);
  if (report.unreviewed.length) {
    const metadata = await Promise.allSettled(report.unreviewed.map((id) => handoffMetadata(github, id, now)));
    report.handoffs = metadata.flatMap((result, index) => {
      if (result.status === "fulfilled") return result.value ? [result.value] : [];
      console.warn(`Cannot verify handoff ${report.unreviewed[index]} (${result.reason?.status ?? "metadata error"}).`);
      return [];
    });
  }
  const recent = snapshot.projects.find((p) => p.id === "portfolio").runs.filter((run) =>
    maintenanceKey(run.maintenance) && Date.parse(run.createdAt) >= now - 7 * day).slice(0, 7);
  if (!recent.length) return report;
  const checks = await history(github, checkWorkflow, new Date(now - 7 * day).toISOString());
  for (const run of recent) {
    const { kind, source } = maintenanceKey(run.maintenance);
    const item = { runId: run.id, kind, source, state: "running" };
    if (run.status === "completed") {
      item.state = run.conclusion !== "success" ? "stopped" : run.staged ? "staged" : "no-proposal";
      if (["agent", "detection"].every((name) => run.jobs.some((j) => j.name === name && j.conclusion === "skipped"))) {
        item.notStarted = true;
        item.state = "stopped";
      }
        const matches = checks.filter((c) => c.actor?.login === bot && c.event === "workflow_dispatch" &&
          c.display_title?.startsWith(`Check maintenance ${run.id} at `));
      if (run.staged && matches.length === 1) {
        const [check] = matches;
        item.check = check.id;
        item.state = "checking";
        if (check.status === "completed") {
          const job = check.conclusion === "success" && finishedJob(await runJobs(github, check.id), "evaluate", check.head_sha);
          item.state = job?.steps?.some((s) => s.name === "Run all script tests" && s.conclusion === "success") ? "sign-off" : "stopped";
        }
      }
    }
    report.attempts.push(item);
  }
  return report;
}
