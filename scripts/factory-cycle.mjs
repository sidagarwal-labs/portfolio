import { publishedBudgetReady, repository } from "./factory-dashboard.mjs";
import { projectItems } from "./factory-projects.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const workflow = "portfolio-factory.lock.yml";
const hour = 3_600_000;
const slotLength = 6 * hour;
const offset = 21 * 60_000;
const bot = "github-actions[bot]";
const positive = (number) => Number.isSafeInteger(number) && number > 0;

// Match the compiled 21 */6 UTC schedule, including delayed cron deliveries.
export function slotStart(now) {
  return Math.floor((now - offset) / slotLength) * slotLength + offset;
}

export async function automaticSlot(github, currentId, now = Date.now()) {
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
  return !data.workflow_runs.some((run) => !currentId || run.id < currentId);
}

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
  const slot = Math.floor(slotStart(now) / slotLength);
  const start = Math.floor(slot / 2) % topics.length;
  const areas = [...topics.slice(start), ...topics.slice(0, start)].map(([area]) => area);
  const cost = (area) => outcomes.reduce((sum, item) =>
    sum + (item.areas.includes(area) ? (item.outcome === "declined" ? 3 : 1) : 0), 0);
  return { focus: slot % 2 ? areas[0] : areas.sort((a, b) => cost(a) - cost(b))[0], outcomes };
}

export async function requestMissedSlot(github, now = Date.now()) {
  if (!await automaticSlot(github, null, now)) return "No missed Portfolio slot.";
  if (!await publishedBudgetReady(github, now)) {
    return "Recovery paused: disabled, active, stale, or insufficient budget evidence.";
  }
  const items = await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "open", labels: "software-factory", per_page: 100
  });
  if (projectItems(items, "portfolio").length) return "Portfolio work already awaits review.";
  // The actual workflow rechecks this slot, the queue and all paid admission evidence.
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: workflow, ref: "main", inputs: { mode: "investigate", publish: "true" }
  });
  return "Requested one missed Portfolio investigation.";
}

export function factoryProposal(pr) {
  return positive(pr.number) && pr.user?.login === bot && pr.state === "open" &&
    pr.base.ref === "main" && pr.head.repo?.full_name === repository && pr.head.ref.startsWith("factory/") &&
    /^[a-f0-9]{40}$/.test(pr.head.sha) && pr.title.startsWith("[factory] ") &&
    pr.labels.some(({ name }) => name === "software-factory");
}

export function factoryDraft(pr) {
  return pr.draft === true && factoryProposal(pr);
}

async function openDrafts(github) {
  const prs = await github.paginate(github.rest.pulls.list, { ...repo, state: "open", base: "main", per_page: 100 });
  return prs.filter(factoryDraft);
}

export async function reconcilePortfolio(github, now = Date.now()) {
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
  return requestMissedSlot(github, now);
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
  const name = `Validate factory draft ${pr.number} at ${pr.head.sha}`;
  if (checks.workflow_runs.some((check) => check.display_title === name)) return "Draft revision already checked or queued.";
  const automatic = run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor?.login === bot);
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: "test-portfolio.yml", ref: "main",
    inputs: { factory_pr: String(pr.number), factory_head: pr.head.sha, ...(automatic ? { factory_run: String(run.id) } : {}) }
  });
  return `Requested independent checks on draft ${pr.number} at ${pr.head.sha}.`;
}
