import { caseMetrics, compareDecisions, observeCase } from "./factory-cases.mjs";
import { repository, teamReservation } from "./factory-dashboard.mjs";
import { historicalApprovals, orderWindowMs, ticketForRun } from "./factory-orders.mjs";
import { portfolioRoute } from "./factory-quality-gate.mjs";
import { deploymentsFor, stability } from "./factory-releases.mjs";
import {
  automaticOrigin, copilot, copilotLogin, deliveryTitle, publicationProof, publishedBy, reassessmentTitle,
  repairHistoryMs, runJobs, validationTitle
} from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const product = "portfolio-factory.lock.yml";
const correction = /^Portfolio repair (?:review|ci|tests|revise|continue|checkpoint|finding)-(\d+)-([1-9]\d*)-([1-9]\d*)-([a-f0-9]{40}|[a-f0-9]{64})$/;
const reassessment = /^Portfolio reassess ([1-9]\d*)-([1-9]\d*)-[a-f0-9]{40}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const iso = (time) => new Date(time).toISOString();

function automatic(run) {
  return run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.path === `.github/workflows/${product}` && run.run_attempt === 1 && run.head_branch === "main" &&
    /^[a-f0-9]{40}$/.test(run.head_sha) && (run.event === "schedule" ||
      (run.event === "workflow_dispatch" && run.actor?.login === bot));
}

// Rebuild links from first-attempt run identities, not PR titles or the
// public dashboard. Missing ancestors may be displayed, never authorized.
export function caseFamilies({ runs, portfolio, pulls, items, changes, staged }, reassessed = new Set(), archived = new Set()) {
  const families = new Map(), byRun = new Map(), byItem = new Map();
  const charges = new Map(portfolio.runs.map((row) => [row.id, row]));
  function family(id, root = null) {
    if (!families.has(id)) families.set(id, { id, root, attempts: [], pulls: [], items: [], scope: "portfolio" });
    return families.get(id);
  }
  for (const run of [...runs].sort((a, b) => a.id - b.id)) {
    if (!automatic(run)) continue;
    const row = charges.get(run.id);
    const order = ticketForRun(run);
    const repair = correction.exec(run.display_title);
    const review = reassessment.exec(run.display_title);
    if (row?.assignment || row?.maintenance || (!order && !repair && !review &&
        (run.display_title !== "Portfolio software factory" || (!row?.timing && !archived.has(run.id))))) continue;
    const parent = order?.resume ?? Number((repair ?? review)?.[2]);
    // An assessment without its original run is not a new work item.
    if (review && !byRun.has(parent)) continue;
    const root = order?.number ?? (Number(repair?.[1]) || null);
    const group = byRun.get(parent) ?? (root && byItem.get(root)) ??
      family(order ? `item-${root}` : `run-${parent || run.id}`, root);
    if (archived.has(run.id) || (parent && (!byRun.has(parent) || parent >= run.id))) group.incomplete = true;
    if (order?.resume && !group.attempts.some(({ run: prior }) =>
      prior.id === order.resume && prior.display_title === `Portfolio order ${order.key}`)) group.incomplete = true;
    if (root && byItem.has(root) && byItem.get(root) !== group) group.incomplete = true;
    if (order) group.scope = order.scope;
    if (staged?.has(run.id)) group.staged = true;
    if (repair) group.rejected = true;
    if (root && !group.root) group.root = root;
    if (root) byItem.set(root, group);
    group.attempts.push({ run, row, order, repair, review });
    byRun.set(run.id, group);
  }
  for (const pr of [...pulls.values()].sort((a, b) => a.number - b.number)) {
    const source = pr.user?.login === bot && publishedBy(pr);
    const group = byRun.get(source);
    if (!group) continue;
    const run = group.attempts.find((a) => a.run.id === source).run;
    const delivered = changes.find((change) => change.source === source && change.number === pr.number);
    if ((!automaticOrigin(run, pr, run.head_sha) && !delivered && !reassessed.has(pr.number)) || pr.base?.repo?.full_name !== repository ||
        pr.base.ref !== "main" || pr.head?.repo?.full_name !== repository || !pr.head.ref?.startsWith("factory/")) {
      group.incomplete = true;
      continue;
    }
    group.root ??= pr.number;
    group.pulls.push(pr);
    byItem.set(pr.number, group);
  }
  for (const item of items) {
    const published = item.user?.login === bot && publishedBy(item);
    const group = byItem.get(item.number) ?? byRun.get(published) ??
      family(published ? `run-${published}` : `item-${item.number}`, item.number);
    group.items.push(item);
    group.root ??= item.number;
    if (published && !byRun.has(published)) group.incomplete = true;
    const route = portfolioRoute(item);
    if (route.scope) group.scope = route.scope;
    if (route.reporter) group.staged = true;
    if (route.trial && !group.attempts.length) group.needsGrant = true;
  }
  for (const change of changes) {
    const group = byRun.get(change.source);
    if (group) group.change = change;
  }
  return [...families.values()].filter((group) => !group.staged);
}

const orderDecisions = new Set(["labeled", "unlabeled", "assigned", "unassigned", "locked", "unlocked",
  "closed", "reopened", "renamed", "commented", "comment_deleted"]);

// A replacement may use a new authorization on the same root. Initial
// approval is intake, but intervening holds, re-grants and edits are not.
async function orderActivity(github, group, admittedAt, during, record) {
  const orders = group.attempts.filter(({ order }) => order);
  if (!orders.length) return true;
  const number = orders[0].order.number;
  const ref = { ...repo, issue_number: number };
  const item = group.items.find((entry) => entry.number === number) ?? (await github.rest.issues.get(ref)).data;
  if (item.number !== number || item.pull_request || item.user?.login !== repo.owner || item.author_association !== "OWNER") return false;
  const { data: events, headers } = await github.rest.issues.listEventsForTimeline({ ...ref, per_page: 100 });
  const approvals = historicalApprovals(item, orders[0].order.scope, events);
  const first = orders.find(({ row }) => row?.timing?.admittedAt === admittedAt);
  const initial = approvals.get(first?.order.key);
  const complete = !!initial && !headers.link?.includes('rel="next"') && item.comments === events.filter((e) => e.event === "commented").length &&
    orders.every(({ run, order }) => order.number === number && Date.parse(approvals.get(order.key)?.created_at) <= Date.parse(run.created_at));
  for (const event of events) {
    if (!orderDecisions.has(event.event) || (event.event === "labeled" && event.id === initial?.id)) continue;
    if (!during(event.created_at)) continue;
    const actor = event.actor ?? event.user;
    if (actor?.type === "Bot" && actor.login === bot) continue;
    const human = actor?.type === "User" && actor.login && !event.performed_via_github_app;
    record(event.event === "commented" ? "order-comment" : "order", number, event.id, human ? "human" : "unknown");
  }
  return complete;
}

// A green replacement cannot vouch for the missing conversation on an
// earlier rejected head. Check each PR-bearing leg, not just the final one.
function completeProposals(group, checks) {
  const proposals = new Map(group.pulls.map((pr) => [publishedBy(pr), pr]));
  if (!proposals.size || proposals.size !== group.pulls.length) return false;
  if (group.change) {
    const delivered = proposals.get(group.change.source);
    if (!delivered?.merged || delivered.number !== group.change.number) return false;
  }
  for (const { run, review, repair } of group.attempts) {
    if (review) {
      const pr = proposals.get(Number(review[2]));
      if (!pr || run.display_title !== reassessmentTitle(pr.number, Number(review[2]), pr.head.sha)) return false;
    }
    if (!repair || !/^Portfolio repair (ci|review)-/.test(run.display_title)) continue;
    const pr = proposals.get(Number(repair[2]));
    const check = checks.find((c) => c.id === Number(repair[3]));
    if (!pr || pr.head.sha !== repair[4] || !check ||
        ![validationTitle(pr.number, pr.head.sha), deliveryTitle(pr.number, pr.head.sha)].includes(check.display_title)) return false;
  }
  return true;
}

// Delegated workflow approvals and owner review requests look human in the
// API. Without a service receipt they cannot count as unattended or manual.
async function attribution(github, group, { native, checks, deployments }, facts, now) {
  const start = Date.parse(facts.admittedAt);
  const stop = facts.deployedAt ?? facts.finishedAt;
  const end = stop ? Math.min(now, Date.parse(stop)) : now;
  if (!(end >= start)) return { manual: 0, receipts: [], attribution: "unknown" };
  const decisions = new Map();
  let unknown = group.incomplete || !completeProposals(group, checks) || native.length >= 1000;
  const during = (value) => {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) unknown = true;
    return time >= start && time <= end;
  };
  const record = (kind, number, id, actor) => {
    if (actor === "unknown") unknown = true;
    if (!positive(id)) { unknown = true; return; }
    decisions.set(`${kind}-${id}`, { kind, number, id, actor });
  };
  const [activity] = await Promise.allSettled([orderActivity(github, group, facts.admittedAt, during, record)]);
  if (activity.status === "rejected" || !activity.value) {
    console.warn(`Unverified order history for ${group.id}; attribution unknown.`);
    unknown = true;
  }
  for (const pr of group.pulls) {
    const number = pr.number;
    const matches = native.filter((r) => r.head_branch === pr.head.ref && r.head_sha === pr.head.sha &&
      r.event === "pull_request" && r.repository?.full_name === repository && r.head_repository?.full_name === repository &&
      during(r.run_started_at ?? r.created_at));
    if (!matches.length) unknown = true;
    for (const r of matches) {
      if (r.run_attempt !== 1 || r.actor?.login !== bot || (r.triggering_actor && r.triggering_actor.login !== bot)) {
        record("check", number, r.id, r.triggering_actor?.type === "User" &&
          r.triggering_actor.login !== repo.owner ? "human" : "unknown");
      }
    }
    if (!checks.some((c) => c.display_title === validationTitle(number, pr.head.sha) && during(c.created_at))) unknown = true;
    if (pr.commits !== 1 || !during(pr.created_at)) unknown = true;
    if (pr.merged && !during(pr.merged_at)) unknown = true;
    else if (pr.merged && pr.merged_by?.type === "User") record("merge", number, number, "human");
    else if (pr.merged && pr.merged_by?.login !== bot) unknown = true;
    if (pr.merged && !checks.some((c) => c.display_title === deliveryTitle(number, pr.head.sha) &&
        c.conclusion === "success" && during(c.created_at))) {
      unknown = true;
    }
    const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 });
    const reviews = await github.paginate(github.rest.pulls.listReviews, { ...repo, pull_number: number, per_page: 100 });
    const lines = pr.review_comments ? await github.paginate(github.rest.pulls.listReviewComments, { ...repo, pull_number: number, per_page: 100 }) : [];
    if (pr.review_comments !== lines.length || pr.comments !== comments.length) unknown = true;
    const discussion = comments.filter((c) => during(c.created_at));
    const verdicts = reviews.filter((r) => during(r.submitted_at));
    const inline = lines.filter((line) => during(line.created_at) &&
      !verdicts.some((r) => r.id === line.pull_request_review_id && r.user?.login === line.user?.login));
    if (!verdicts.length && !discussion.some((c) =>
      c.user?.type === "Bot" && c.performed_via_github_app?.slug === "chatgpt-codex-connector")) unknown = true;
    for (const entry of [...discussion, ...verdicts, ...inline]) {
      const kind = entry.submitted_at ? "review" : entry.pull_request_review_id ? "inline" : "comment";
      if (!positive(entry.id) || !entry.user?.login) unknown = true;
      if (entry.user?.type === "Bot") {
        if (entry.is_copilot_code_review === true || entry.user.login === copilotLogin || entry.user.node_id === copilot) {
          record(kind, number, entry.id, "unknown");
        }
        continue;
      }
      const uncertain = entry.user?.type !== "User" || (entry.user.login === repo.owner && entry.body?.trim() === "@codex review");
      record(kind, number, entry.id, uncertain ? "unknown" : "human");
    }
  }
  if (group.change?.deployment) {
    const release = deployments.find((r) => r.id === group.change.deployment);
    if (release?.actor?.login !== bot || release.run_attempt !== 1 || release.event !== "workflow_dispatch") {
      record("deployment", group.change.number, group.change.deployment, release?.event === "workflow_dispatch" &&
        release.actor?.type === "User" ? "human" : "unknown");
    }
  }
  const receipts = [...decisions.values()];
  const manual = receipts.filter((r) => r.actor === "human").length;
  return { manual, receipts: receipts.slice(0, 12), attribution: unknown ? "unknown" : manual ? "human" : "service" };
}

function timing(group, checks, native, deployments, now, ticket) {
  const spans = [];
  let admittedAt = null;
  let deadline = Infinity;
  const add = (stage, start, end) => spans.push([stage, Date.parse(start), end ? Date.parse(end) : now]);
  for (const [index, { run, row }] of group.attempts.entries()) {
    deadline = Math.min(deadline, Date.parse(run.created_at) + repairHistoryMs);
    const next = group.attempts[index + 1];
    if (next?.order?.resume === run.id) add("blocked", run.updated_at, next.run.created_at);
    if (!next && ticket?.handoffFrom === run.id) {
      const grant = group.items.find((item) => item.number === ticket.number);
      deadline = Math.min(deadline, Date.parse(grant.updated_at) + orderWindowMs);
      add("blocked", run.updated_at);
    }
    if (run.conclusion === "failure" && row?.jobs.some((j) => j.name === "queue" && j.conclusion === "failure") &&
        ["agent", "detection"].every((name) => row.jobs.some((j) => j.name === name && j.conclusion === "skipped"))) {
      add("blocked", run.updated_at, group.attempts[index + 1]?.run.created_at);
    }
    const timing = row?.timing;
    if (!timing) continue;
    admittedAt ??= timing.admittedAt;
    add("preparation", timing.admittedAt, timing.startedAt ?? run.updated_at);
    if (timing.startedAt) add("inference", timing.startedAt, timing.endedAt ?? (run.status === "completed" ? run.updated_at : null));
  }
  for (const pr of group.pulls) {
    const draft = checks.filter((c) => c.display_title === validationTitle(pr.number, pr.head.sha));
    const release = checks.filter((c) => c.display_title === deliveryTitle(pr.number, pr.head.sha));
    const visible = native.filter((r) => r.head_branch === pr.head.ref && r.head_sha === pr.head.sha &&
      r.repository?.full_name === repository && r.head_repository?.full_name === repository);
    for (const c of [...draft, ...release, ...visible]) {
      add("ci", c.run_started_at ?? c.created_at, c.status === "completed" ? c.updated_at : null);
    }
    const [decided] = [...draft].sort((a, b) => b.id - a.id);
    if (decided?.conclusion === "success" && visible.length && visible.every((c) => c.conclusion === "success")) {
      const from = Math.max(...[decided, ...visible].map((r) => Date.parse(r.updated_at)));
      const next = group.attempts.find(({ repair }) => Number(repair?.[3]) === decided.id);
      const to = Math.min(now, ...release.map((r) => Date.parse(r.created_at)),
        ...[next?.run.created_at, pr.merged_at, pr.closed_at].filter(Boolean).map(Date.parse));
      spans.push(["review", from, to]);
    }
  }
  for (const deployment of deployments) {
    const end = deployment.id === group.change.deployment ? group.change.deployedAt
      : deployment.status === "completed" ? deployment.updated_at : null;
    add("deployment", deployment.created_at, end);
  }
  return { spans, admittedAt: group.incomplete ? null : admittedAt, deadline: Number.isFinite(deadline) ? iso(deadline) : null };
}

function currentFacts(group, input, now, byDeployment) {
  const { portfolio, tickets, budget, checks, native, nextSlot } = input;
  const last = group.attempts.at(-1);
  const latest = group.pulls.at(-1);
  const change = group.change;
  const deployments = deploymentsFor(input.pulls.get(change?.number), input.deployments);
  const incidents = deployments.map((run) => byDeployment.get(run.id)).filter(Boolean);
  const restoredAt = incidents.length && incidents.every((entry) => entry.restoredAt)
    ? incidents.map((entry) => entry.restoredAt).sort().at(-1) : null;
  const incident = incidents.length > 0 || change?.stage === "deploy-failed" || change?.smoke === "failed";
  const item = latest?.number ?? group.items[0]?.number ?? group.root;
  const statuses = tickets.filter((t) => group.items.some((i) => i.number === t.number));
  const ticket = statuses.find((t) => t.number === item);
  const repair = portfolio.repair && (statuses.some((t) => t.runId === portfolio.repair.evaluation) ||
    group.attempts.some(({ run }) => run.id === portfolio.repair.attempt || run.id === portfolio.repair.evaluation))
    ? portfolio.repair : null;
  const gate = portfolio.delivery?.number === item ? portfolio.delivery.state : null;
  const running = last && last.run.status !== "completed";
  const deployed = change?.stage === "deployed" && !!change.deployedAt;
  const order = ticket?.stage === "ready" || ticket?.stage === "conflict";
  const resumed = !group.incomplete && group.attempts.findLast(({ order }) => order?.resume);
  const handoff = resumed ? { source: resumed.order.resume, run: resumed.run.id }
    : ticket?.handoffFrom ? { source: ticket.handoffFrom } : null;
  const stage = ticket?.stage;
  const busy = portfolio.runs.some((row) => row.status !== "completed" && row.id !== last?.run.id);
  const needed = teamReservation(portfolio.policy);
  const occupied = portfolio.runs.filter((row) => row.status !== "completed");
  const reserved = busy && budget.teams?.length === occupied.length && occupied.every((run) =>
    budget.teams.filter((t) => t.id === run.id && Number.isFinite(t.extra) && t.extra >= 0).length === 1);
  const funded = (budget.complete && budget.state === "below-limit" || reserved) &&
    budget.knownCredits + needed + (reserved ? budget.teams.reduce((sum, t) => sum + t.extra, 0) : 0) <= portfolio.policy.dailyLimit;
  const noChange = last?.row?.noChange && last.run.conclusion === "success" && !group.items.length && !group.pulls.length;
  const legacy = deployed || noChange ? "done" : running ? "wait" : repair?.state === "queued" ? "repair"
    : repair?.state === "stopped" ? "inspect" : gate === "ready" ? "revalidate" : stage === "ready" ? "build"
    : ["claimed", "awaiting-ci", "review", "conflict"].includes(stage) ? "wait" : "inspect";
  const activeReturn = repair?.state === "queued";
  return {
    id: group.id, root: group.root, item, scope: group.scope, run: last?.run.id,
    attempts: group.attempts.length, handoff,
    ...timing(group, checks, native, deployments, now, ticket),
    deployed, deployedAt: deployed ? change.deployedAt : null, noChange, finishedAt: noChange ? last.run.updated_at : restoredAt,
    incident, restoredAt, incidentRuns: incidents.map((entry) => entry.id),
    rejected: group.rejected || !!repair || gate === "findings",
    recovered: deployed && input.repairs.has(change.number) && (!incident || !!restoredAt),
    held: !portfolio.policy.autoMerge || group.needsGrant || statuses.some((t) => ["held", "supervised", "sign-off"].includes(t.stage)) ||
      gate === "held" || group.items.some((entry) => entry.locked),
    verified: !group.incomplete && (order || !!last),
    running, testing: gate === "validating" || gate === "checks" || stage === "awaiting-ci",
    failed: !activeReturn && !order && (stage === "investigate" || (!latest && last?.run.conclusion === "failure")),
    reviewFailed: gate === "review-failed", approval: gate === "approval", revalidate: gate === "ready",
    review: !activeReturn && repair?.state !== "stopped" && stage === "review" && gate !== "findings",
    repair: activeReturn, spent: repair?.state === "stopped" || gate === "findings" && !activeReturn,
    order, conflict: stage === "conflict", slotAt: nextSlot, busy,
    funded, budgetAt: budget.nextEligibleAt, legacy
  };
}

async function earliestEvidence(github, group, deadline) {
  if (!deadline || !group.items.length) return deadline;
  let earliest = Date.parse(deadline);
  for (const { run, row } of group.attempts) {
    if (run.status !== "completed" || !row?.timing) continue;
    const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
    if (data.total_count !== data.artifacts.length) throw new Error("Incomplete case artifact metadata.");
    for (const file of data.artifacts) {
      if (!/^(agent|usage|safe-outputs-items|factory-(?:approved|return-(?:tests|revise)|pending|continuation)-[a-f0-9]{64})$/.test(file.name)) continue;
      if (file.workflow_run?.id !== run.id || file.workflow_run.head_sha !== run.head_sha ||
          !Number.isFinite(Date.parse(file.expires_at))) throw new Error("Unverified case artifact identity.");
      earliest = Math.min(earliest, Date.parse(file.expires_at));
    }
  }
  return iso(earliest);
}

async function ciMeasurements(github, checks) {
  const completed = checks.filter((c) => c.status === "completed" && c.display_title.startsWith("Validate factory draft "))
    .sort((a, b) => b.id - a.id);
  const samples = [];
  for (const check of completed.slice(0, 20)) {
    const jobs = await runJobs(github, check.id);
    const job = jobs.find((j) => j.run_id === check.id && j.head_sha === check.head_sha && j.run_attempt === 1 && j.name === "test");
    if (!job) continue;
    const seconds = (name) => {
      const step = job.steps.find((s) => s.name === name);
      return step && ["success", "failure"].includes(step.conclusion)
        ? (Date.parse(step.completed_at) - Date.parse(step.started_at)) / 1000 : NaN;
    };
    const baseline = seconds("Independently reproduce new factory regressions on unfixed source");
    const suite = seconds("Build and test portfolio");
    const total = (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000;
    if ([baseline, suite, total].every((n) => Number.isFinite(n) && n >= 0) && total >= baseline + suite) {
      samples.push({ run: check.id, baseline, suite, total });
    }
  }
  return { completed: completed.length, samples };
}

export async function observePortfolio(github, input, previous, now) {
  const reassessed = new Set();
  const archived = new Map();
  for (const pr of input.pulls.values()) {
    if (pr.state !== "open" || pr.user?.login !== bot) continue;
    const id = publishedBy(pr);
    if (!id) continue;
    const source = input.runs.find((r) => r.id === id);
    // Keep expired predecessors linked for display, never in admission history.
    if (!source) {
      try {
        const { data } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: id });
        if (data.id === id && Date.parse(data.created_at) < now - repairHistoryMs && automatic(data) &&
            automaticOrigin(data, pr, data.head_sha)) archived.set(id, data);
      } catch (error) {
        if (![404, 410].includes(error.status)) throw error;
        console.warn(`Published source ${id} is no longer available for reporting.`);
      }
    }
    if (source?.conclusion === "failure" && await publicationProof(github, source, pr, input.runs)) reassessed.add(pr.number);
  }
  const families = caseFamilies({ ...input, runs: [...archived.values(), ...input.runs] }, reassessed, archived);
  const { byDeployment, ...releases } = await stability(github, input.deployments, now);
  const rows = [];
  for (const group of families) {
    const facts = currentFacts(group, input, now, byDeployment);
    const actors = await attribution(github, group, input, facts, now);
    facts.deadline = await earliestEvidence(github, group, facts.deadline);
    const old = Array.isArray(previous?.cases) && previous.cases.find((c) => c?.id === group.id);
    if (group.incomplete && !facts.deployed && Date.parse(old?.deadline) <= now) {
      facts.deadline = iso(Date.parse(old.deadline));
    }
    if (old?.reason === "hold" && facts.held && Date.parse(old.since) <= now) {
      facts.spans.push(["decision", Date.parse(old.since), now]);
    }
    rows.push(observeCase({ ...facts, ...actors }, old, now));
  }
  rows.sort((a, b) => Number(b.alert) - Number(a.alert) || a.since.localeCompare(b.since) || a.id.localeCompare(b.id));
  const ci = await ciMeasurements(github, input.checks);
  return { mode: "observe", at: iso(now), cases: rows, metrics: caseMetrics(rows, now), ci, releases,
    comparisons: compareDecisions(rows, previous?.comparisons, now) };
}
