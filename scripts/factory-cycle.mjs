import { publishedBudgetReady, repository } from "./factory-dashboard.mjs";
import { projectItems } from "./factory-projects.mjs";
import { decideFactoryAdmission } from "./factory-quality-gate.mjs";
import { factoryProposal, findRepair, finishedJob, runJobs, validationTitle } from "./factory-repair.mjs";
import { deliveryPlan } from "./factory-handoff.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const workflow = "portfolio-factory.lock.yml";
const hour = 3_600_000;
const offset = 21 * 60_000;
const bot = "github-actions[bot]";
const positive = (number) => Number.isSafeInteger(number) && number > 0;

// Match the compiled hourly :21 UTC schedule, including delayed cron deliveries.
export function slotStart(now) {
  return Math.floor((now - offset) / hour) * hour + offset;
}

export async function automaticSlot(github, currentId, now = Date.now(), repair = false) {
  const start = slotStart(now);
  if (!currentId && now - start < hour / 2) return false;
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: workflow, branch: "main",
    created: `>=${new Date(start).toISOString()}`, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length || data.workflow_runs.some((run) => !positive(run.id))) {
    throw new Error("Incomplete Portfolio slot history.");
  }
  if (currentId && !data.workflow_runs.some((run) => run.id === currentId)) {
    throw new Error("Current run not visible in its Portfolio slot.");
  }
  const earlier = data.workflow_runs.filter((run) => !currentId || run.id < currentId);
  if (!earlier.length) return true;
  // A native cron can't carry a repair key. Only reclaim its slot when
  // trusted job evidence proves the backlog stopped it before paid admission.
  const [cron] = earlier;
  if (!repair || earlier.length !== 1 || cron.event !== "schedule" || cron.status !== "completed" ||
      cron.run_attempt !== 1 || !["success", "skipped"].includes(cron.conclusion)) return false;
  const jobs = await runJobs(github, cron.id);
  const queue = finishedJob(jobs, "queue", cron.head_sha);
  return Boolean(queue?.steps.some((step) => step.name === "Enforce shared paid admission" && step.conclusion === "skipped") &&
    ["agent", "detection"].every((name) => finishedJob(jobs, name, cron.head_sha, "skipped")));
}

export async function portfolioQueue(github) {
  return projectItems(await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "open", labels: "software-factory", per_page: 100
  }), "portfolio");
}

export async function admitPortfolio(github, context, { mode, issue, publish, repair, autoMerge }, now = Date.now()) {
  const automatic = context.eventName === "schedule" || context.actor === bot;
  if (repair && !(autoMerge && context.eventName === "workflow_dispatch" && context.actor === bot &&
      context.ref === "refs/heads/main" && mode === "investigate" && publish && !issue)) {
    throw new Error("Only the automatic Portfolio controller can request a repair.");
  }
  if (automatic && !await automaticSlot(github, context.runId, now, Boolean(repair))) {
    return { allow: false, reason: "This Portfolio slot already has an attempt." };
  }
  const items = await portfolioQueue(github);
  if (automatic && autoMerge && (repair || !items.length)) {
    const pending = await findRepair(github, items, { base: context.sha, currentId: context.runId, now });
    if (repair) {
      if (!pending || pending.key !== repair || pending.attempt) throw new Error("Unverified, stale or exhausted repair request.");
      return { allow: true, mode, repair: pending };
    }
    if (pending && !pending.attempt) return { allow: false, reason: "Reserved for the interrupted repair." };
  }
  return decideFactoryAdmission({ mode, issue, publish, items });
}

const visitorGoal = "Can a first-time visitor find a relevant project, understand my contribution and reach the demo or source easily on a phone?";
const topics = [
  ["keyboard and focus", /\b(keyboard|focus|tab|escape)\b/i],
  ["navigation", /\b(nav|navigation|link|back|history|route)\b/i],
  ["mobile layout", /\b(mobile|phone|narrow|overflow|touch)\b/i],
  ["desktop layout", /\b(desktop|window|resize|layout)\b/i],
  ["storage and reload", /\b(storage|persist|reload|restore|settings)\b/i],
  ["loading and error states", /\b(load\w*|failure|error|unavailable|offline)\b/i]
];

export async function readLearningBrief(github, now = Date.now()) {
  const { data } = await github.rest.issues.listForRepo({
    ...repo, state: "closed", labels: "software-factory", sort: "updated", direction: "desc", per_page: 50
  });
  const items = projectItems(data, "portfolio")
    .filter((item) => item.state === "closed" && positive(item.number) &&
      [repo.owner, bot].includes(item.user?.login) && !item.labels.some((tag) => tag.name === "factory-design-approved"))
    .slice(0, 12);
  const outcomes = [];
  for (const item of items) {
    let outcome = item.state_reason === "completed" ? "resolved" : "declined";
    if (item.pull_request) {
      let mergedAt = item.pull_request.merged_at;
      if (mergedAt === undefined) {
        const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: item.number });
        if (pr.state !== "closed") continue;
        mergedAt = pr.merged_at;
      }
      if (mergedAt !== null && !Number.isFinite(Date.parse(mergedAt))) throw new Error("Unknown factory PR outcome.");
      outcome = mergedAt === null ? "declined" : "merged";
    }
    const areas = topics.filter(([, pattern]) => pattern.test(item.title)).map(([area]) => area);
    outcomes.push({ number: item.number, outcome, areas });
  }
  // Alternate coverage gaps with a full rotation so no area is permanently excluded.
  const slot = Math.floor(slotStart(now) / hour);
  const start = Math.floor(slot / 2) % topics.length;
  const areas = [...topics.slice(start), ...topics.slice(0, start)].map(([area]) => area);
  const cost = (area) => outcomes.reduce((sum, item) =>
    sum + (item.areas.includes(area) ? (item.outcome === "declined" ? 3 : 1) : 0), 0);
  const intent = slot % 4 < 2 ? "improve" : "repair";
  const focus = slot % 2 ? areas[0] : areas.sort((a, b) => cost(a) - cost(b))[0];
  return { goal: visitorGoal, intent, focus, outcomes };
}

export async function requestMissedSlot(github, now = Date.now(), autoMerge = false) {
  const free = await automaticSlot(github, null, now);
  if (!free && !(autoMerge && await automaticSlot(github, null, now, true))) return "No missed Portfolio slot.";
  if (!await publishedBudgetReady(github, now)) {
    return "Recovery paused: disabled, active, stale, or insufficient budget evidence.";
  }
  const items = await portfolioQueue(github);
  const pending = autoMerge && await findRepair(github, items, { now });
  const repair = pending && !pending.attempt ? pending.key : null;
  if (!repair && (!free || items.length)) return "Portfolio work already awaits review.";
  // The actual workflow rechecks this slot, the queue and all paid admission evidence.
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: workflow, ref: "main", inputs: { mode: "investigate", publish: "true", ...(repair ? { repair } : {}) }
  });
  return repair ? `Returned ${repair} for one correction.` : "Requested one missed Portfolio investigation.";
}

export function factoryDraft(pr) {
  return pr.draft === true && factoryProposal(pr);
}

async function openDrafts(github) {
  const prs = await github.paginate(github.rest.pulls.list, { ...repo, state: "open", base: "main", per_page: 100 });
  return prs.filter(factoryDraft);
}

export async function reconcilePortfolio(github, now = Date.now(), autoMerge = false) {
  // The completion event may be missing when the controller itself started the run.
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: workflow, branch: "main", status: "success",
    created: `>=${new Date(now - 24 * hour).toISOString()}`, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length) throw new Error("Incomplete factory completion history.");
  if (data.workflow_runs.length) {
    const drafts = await openDrafts(github);
    for (const run of data.workflow_runs) await checkNewDraft(github, run, drafts);
  }
  if (autoMerge) {
    const delivery = await deliveryPlan(github, await portfolioQueue(github));
    if (delivery && !["findings", "held"].includes(delivery.status.state)) {
      if (delivery.request) await github.rest.actions.createWorkflowDispatch(delivery.request);
      return { status: delivery.status, handoff: delivery.handoff };
    }
  }
  return requestMissedSlot(github, now, autoMerge);
}

export async function checkNewDraft(github, run, proposals) {
  if (run.head_branch !== "main" || run.conclusion !== "success" || !positive(run.id)) return "No successful main run.";
  const prs = proposals ?? await openDrafts(github);
  const source = new RegExp(`https://github\\.com/${repository}/actions/runs/${run.id}(?!\\d)`);
  const drafts = prs.filter((pr) => Date.parse(pr.created_at) >= Date.parse(run.created_at) &&
    Date.parse(pr.created_at) <= Date.parse(run.updated_at) && source.test(pr.body));
  if (!drafts.length) return "No new factory draft.";
  if (drafts.length !== 1) throw new Error("Ambiguous factory proposals.");
  const [pr] = drafts;
  const { data: checks } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: "test-portfolio.yml", branch: "main", event: "workflow_dispatch",
    created: `>=${pr.created_at}`, per_page: 100
  });
  if (checks.workflow_runs.length !== checks.total_count) throw new Error("Incomplete draft check history.");
  const name = validationTitle(pr.number, pr.head.sha);
  if (checks.workflow_runs.some((check) => check.display_title === name)) return "Draft revision already checked or queued.";
  const automatic = run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor?.login === bot);
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: "test-portfolio.yml", ref: "main",
    inputs: { factory_pr: String(pr.number), factory_head: pr.head.sha, ...(automatic ? { factory_run: String(run.id) } : {}) }
  });
  return `Requested independent checks on draft ${pr.number} at ${pr.head.sha}.`;
}
