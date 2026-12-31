import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { forkRun, publishedBudgetReady, repository } from "./factory-dashboard.mjs";
import { admitFork, benchmarkSource, checkFork, forkPlans } from "./factory-forks.mjs";
import { planReticle } from "./factory-reticle.mjs";
import { projectItems } from "./factory-projects.mjs";
import { decideFactoryAdmission, discoveryBlockers, holdLabels, onHold, OrderHold, portfolioConflicts, portfolioRoute } from "./factory-quality-gate.mjs";
import { checkRetries, completedJobs, controllerCheck, deliveryTitle, factoryProposal, findRepair, finishedJob, history, publicationProof, publishedBy, retryRemains, runJobs, transientCheck, unresolvedAppReview, validationTitle } from "./factory-repair.mjs";
import { nextReassessment } from "./factory-reassessment.mjs";
import { deliveryPlan, handoffActs } from "./factory-handoff.mjs";
import { dispatchCheckpoint } from "./factory-checkpoint.mjs";
import { checkMaintenance, maintenanceKey, maintenancePlan } from "./factory-maintenance.mjs";
import { topics } from "./factory-memory.mjs";
import { admitAssignment, controlFeedback } from "./factory-assignment.mjs";
import { supersededBy } from "./factory-flow.mjs";
import { approvedTicket, availableTickets, checkLease, orderHandoff, orderInput, portfolioQueue, ticketForRun, withContracts } from "./factory-orders.mjs";
import { dispatchTrial, verifyTrialRun } from "./factory-trial.mjs";

export { portfolioQueue };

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
  // Only discovery waits for cron. Keyed builder jobs cannot be sent by cron.
  if (!currentId && !repair && now - start < hour / 2) return false;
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
  const earlier = data.workflow_runs.filter((run) => (!currentId || run.id < currentId) && !forkRun(run));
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

const orderHistory = (github, now) => history(github, workflow, new Date(now - 7 * 24 * hour).toISOString());
const hasOrders = (items) => items.some((item) => portfolioRoute(item).state === "ready");
export const parkGraceMs = 12 * hour;
const ownerHold = (item) => (item.labels ?? []).some((label) => holdLabels.includes(typeof label === "string" ? label : label.name));
const parkedLabel = (item) => (item.labels ?? []).some((label) => (typeof label === "string" ? label : label.name) === "parked");

// Orders, findings and predecessors an open Factory PR still needs. Its next
// handoff or delivery re-verifies that provenance, so they stay unparked until
// the PR itself is parked or closed. Over-protecting only delays parking.
async function dependencies(github, items) {
  const needed = new Set();
  for (const pr of items) {
    const source = pr.pull_request && pr.user?.login === bot && !parkedLabel(pr) && publishedBy(pr);
    if (!source) continue;
    let run;
    try {
      ({ data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: source }));
    } catch (error) {
      if (error.status === 404) continue;
      throw error;
    }
    const order = ticketForRun(run)?.number;
    if (order) needed.add(order);
    // Portfolio repair <reason>-<root>-<origin run>-<evaluation>-<revision>
    const [, root, origin] = /^Portfolio repair [a-z]+-(\d+)-([1-9]\d*)-/.exec(run.display_title ?? "") ?? [];
    if (Number(root) > 0) needed.add(Number(root));
    for (const item of items) if (origin && publishedBy(item) === Number(origin)) needed.add(item.number);
  }
  return needed;
}

// PR CI, including a delegated re-run that keeps its original creation time,
// is progress for as long as it is queued or running. So is a trusted draft or
// delivery check, which runs on main under the PR's exact title, however long
// it has waited in the queue.
async function prChecksRunning(github, number, now) {
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: "test-portfolio.yml", head_sha: pr.head.sha, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length || data.workflow_runs.some((run) => run.status !== "completed")) return true;
  const titles = [validationTitle(number, pr.head.sha), deliveryTitle(number, pr.head.sha)];
  const since = new Date(Math.max(Date.parse(pr.created_at) || 0, now - 7 * 24 * hour)).toISOString();
  return (await history(github, "test-portfolio.yml", since))
    .some((run) => controllerCheck(run) && titles.includes(run.display_title) && run.status !== "completed");
}

// Discovery waits for unfinished work, but not forever. After a quiet grace
// period a stalled blocker is set aside with `parked`; removing the label
// resumes it. Owner holds, live handoffs, running PR checks, dependencies of
// open Factory PRs and usable approvals are never parked.
async function parkStalled(github, items, blockers, now, exempt = []) {
  const since = new Date(now - parkGraceMs).toISOString();
  if ((await history(github, workflow, since, { includeUnpaid: true })).some((run) => !forkRun(run) &&
      run.display_title?.startsWith("Portfolio ") && (run.status !== "completed" || run.event === "workflow_dispatch")) ||
      (await history(github, "test-portfolio.yml", since)).some(controllerCheck)) return [];
  let orders = null;
  let needed = null;
  const parked = [];
  for (const item of items) {
    if (!blockers.includes(item.number) || exempt.includes(item.number) || ownerHold(item) ||
        !(now - Date.parse(item.updated_at) >= parkGraceMs) || portfolioRoute(item).state === "unknown") continue;
    needed ??= await dependencies(github, items);
    if (needed.has(item.number) || (item.pull_request && item.user?.login === bot && await prChecksRunning(github, item.number, now))) continue;
    if (portfolioRoute(item).state === "ready") {
      // Labeling consumes an approval. Only park one that is expired, edited or
      // spent: a verified empty claim keeps its same-key retry, even while a
      // file conflict delays it, and an interrupted claim may still hand off.
      const ticket = await approvedTicket(github, item, now, { claiming: true });
      if (ticket) {
        orders ??= await orderHistory(github, now);
        const claims = orders.filter((run) => ticketForRun(run)?.key === ticket.key);
        if (!claims.some((run) => run.status === "completed") || (!ticket.contract && !ticket.reporter &&
            (await retryRemains(github, claims) || (claims.length === 1 && await orderHandoff(github, ticket, claims[0], now))))) continue;
      }
    }
    // The queue snapshot may be stale: an owner hold or new activity since then wins.
    const { data: current } = await github.rest.issues.get({ ...repo, issue_number: item.number });
    if (current.state !== "open" || ownerHold(current) || !(now - Date.parse(current.updated_at) >= parkGraceMs)) continue;
    await github.rest.issues.addLabels({ ...repo, issue_number: item.number, labels: ["parked"] });
    // A comment on a finding or an owner order would change its repair or approval evidence,
    // and one on a draft would bar its read-only reassessment after it is unparked.
    if (item.pull_request && item.user?.login === bot &&
        (await github.rest.pulls.get({ ...repo, pull_number: item.number })).data.draft === false) {
      await github.rest.issues.createComment({ ...repo, issue_number: item.number, body:
        `The Factory parked this pull request after ${parkGraceMs / hour} quiet hours in which its checks, review or delivery ` +
        "could not advance automatically, so new Portfolio work can continue. Its files stay reserved. " +
        "Remove the `parked` label to resume review and delivery." });
    }
    parked.push(item.number);
  }
  return parked;
}

// A supervisor can integrate a staged proposal without rewriting the original
// draft. Only that exact, subsequently challenged proposal can be returned.
async function reviewedDraft(github, pr, prior, base) {
  const [, number, input] = /^Portfolio supervised ([1-9]\d*)-([a-f0-9]{40})-[a-f0-9]{64}$/.exec(prior?.display_title) ?? [];
  if (!prior || Number(number) !== pr.number || prior.actor?.login !== repo.owner || prior.event !== "workflow_dispatch" ||
      prior.run_attempt !== 1 || prior.status !== "completed" || prior.conclusion !== "success" ||
      prior.path !== `.github/workflows/${workflow}` || prior.head_branch !== "main" || !/^[a-f0-9]{40}$/.test(prior.head_sha) ||
      prior.repository?.full_name !== repository || prior.head_repository?.full_name !== repository ||
      pr.requested_reviewers?.length || pr.requested_teams?.length || !await unresolvedAppReview(github, pr.number, pr.head.sha)) {
    throw new Error("No verified app rejection of a prior supervised draft.");
  }
  const [, agent] = await completedJobs(github, prior.id, ["queue", "agent", "detection", "safe_outputs", "conclusion"], prior.head_sha);
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: prior.id, per_page: 100 });
  const stages = data.artifacts.filter((artifact) => artifact.name.startsWith("factory-supervised-"));
  const digest = /^factory-supervised-([a-f0-9]{64})$/.exec(stages[0]?.name)?.[1];
  if (!agent.steps.some((step) => step.name === "Preserve proposal for supervised review" && step.conclusion === "success") ||
      data.total_count !== data.artifacts.length || stages.length !== 1 || !digest || stages[0].expired !== false) {
    throw new Error("Missing or ambiguous supervised proposal.");
  }
  const compare = async (from, to) => (await github.rest.repos.compareCommits({
    ...repo, base: from, head: to, per_page: 1
  })).data;
  const previous = await compare(input, pr.head.sha);
  const current = await compare(base, pr.head.sha);
  const originalBase = current.merge_base_commit?.sha;
  if (previous.status !== "ahead" || previous.merge_base_commit?.sha !== input ||
      !["ahead", "diverged"].includes(current.status) || !/^[a-f0-9]{40}$/.test(originalBase)) {
    throw new Error("Unrelated supervised proposal history.");
  }
  if (prior.head_sha !== originalBase) {
    const ancestry = await compare(prior.head_sha, originalBase);
    if (ancestry.status !== "ahead" || ancestry.merge_base_commit?.sha !== prior.head_sha) throw new Error("Unrelated staging base.");
  }
  return { originalBase, stagedDigest: digest };
}

// A supervisor can return an unpublished product draft after reviewing
// recovered work. This route never grants automatic publication authority.
async function supervisedDraft(github, context, key, now) {
  const [, input, revision, digest] = /^([1-9]\d*)-([a-f0-9]{40})-([a-f0-9]{64})$/.exec(key) ?? [];
  const number = Number(input);
  if (!positive(number) || context.actor !== repo.owner || context.eventName !== "workflow_dispatch" ||
      context.ref !== "refs/heads/main" || !positive(context.runId)) throw new Error("Expected an owner-pinned draft.");
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
  const items = await portfolioQueue(github);
  if (!items.some((item) => item.number === number && item.pull_request) || pr.number !== number ||
      pr.state !== "open" || pr.locked !== false || !pr.draft ||
      (number !== 230 && (pr.user.login !== repo.owner || pr.author_association !== "OWNER")) ||
      pr.head.repo?.full_name !== repository || pr.base.repo.full_name !== repository || pr.base.ref !== "main" ||
      pr.head.sha !== revision || !positive(pr.commits) ||
      pr.labels.length !== 1 || pr.labels[0].name !== "software-factory" || !pr.title.startsWith("[factory] ")) {
    throw new Error("The supervised draft, review or hold changed.");
  }
  const feedback = number === 230 ? await controlFeedback(github, pr) : pr.body;
  if (!/^## Supervisor verdict: REVISE$/m.test(feedback) || createHash("sha256").update(feedback).digest("hex") !== digest) {
    throw new Error("The supervised draft, review or hold changed.");
  }
  const runs = await orderHistory(github, now);
  const title = `Portfolio supervised ${key}`;
  const current = runs.find((run) => run.id === context.runId);
  const prior = runs.filter((run) => run.id < context.runId && run.actor?.login === repo.owner &&
    run.display_title?.startsWith(`Portfolio supervised ${number}-`)).sort((a, b) => b.id - a.id);
  if (current?.display_title !== title || current.head_sha !== context.sha || current.run_attempt !== 1 ||
      current.actor?.login !== repo.owner || current.event !== "workflow_dispatch" ||
      current.status !== "in_progress" || prior.some((run) => run.display_title.startsWith(`Portfolio supervised ${number}-${revision}-`))) {
    throw new Error("Missing or exhausted supervised draft assignment.");
  }
  const { data: head } = await github.rest.git.getCommit({ ...repo, commit_sha: revision });
  if (head.sha !== revision || head.parents.length !== 1) throw new Error("Expected a single product change.");
  const origin = pr.commits === 1 ? { originalBase: head.parents[0].sha } : await reviewedDraft(github, pr, prior[0], context.sha);
  const { originalBase } = origin;
  if (![originalBase, context.sha].includes(pr.base.sha)) throw new Error("Unexpected supervised draft base.");
  if (originalBase !== context.sha) {
    const { data } = await github.rest.repos.compareCommits({ ...repo, base: originalBase, head: context.sha, per_page: 1 });
    if (data.status !== "ahead" || data.merge_base_commit?.sha !== originalBase) throw new Error("Unrelated draft base.");
  }
  const others = await withContracts(github, items.filter((item) => item.number !== number));
  return { allow: true, mode: "supervised", bounds: portfolioConflicts(others),
    repair: { reason: "supervised", number, base: context.sha, ...origin, branch: pr.head.ref, revision, feedback: feedback.slice(0, 4000) } };
}

async function activePartner(github, runs, items, now, currentId) {
  const active = runs.filter((run) => run.status !== "completed" && run.id !== currentId && !forkRun(run));
  if (active.length !== 1) return null;
  const [run] = active;
  if (run.status !== "in_progress" || run.run_attempt !== 1 ||
      runs.some((entry) => entry.id !== currentId && ticketForRun(entry)?.peer === run.id)) return null;
  const jobs = await runJobs(github, run.id);
  const queue = finishedJob(jobs, "queue", run.head_sha);
  if (!queue?.steps.some((step) => step.name === "Confirm paired reservation" && step.conclusion === "success") ||
      !jobs.some((job) => job.name === "agent" && job.head_sha === run.head_sha && job.status === "in_progress")) return null;
  const lease = ticketForRun(run);
  if (lease) {
    if (lease.peer || lease.resume || lease.expiresAt <= now) return null;
    const ticket = await approvedTicket(github, items.find((item) => item.number === lease.number), now);
    return ticket?.key === lease.key && !ticket.contract ? { ...lease, base: run.head_sha } : null;
  }
  if (run.actor?.login !== bot || run.event !== "workflow_dispatch" || !run.display_title?.startsWith("Portfolio repair ")) return null;
  const key = run.display_title.slice("Portfolio repair ".length);
  const repair = await findRepair(github, items, { base: run.head_sha, key, now });
  const expiresAt = Date.parse(run.created_at) + 90 * 60_000;
  if (repair?.attempt !== run.id || !(expiresAt > now)) return null;
  const companion = queue.steps.find((step) => step.name.startsWith("Pair with ") && step.conclusion === "success")?.name.slice(10);
  if (!companion) return null;
  return { key, runId: run.id, base: run.head_sha, expiresAt, companion, scope: repair.ticket?.scope, number: repair.number };
}

export async function admitPortfolio(github, context, { mode, issue, publish, repair, autoMerge, order, peer, parallel, maintenance, upkeep, assignment, advisory }, now = Date.now()) {
  if (mode === "reassess") {
    if (!autoMerge || !upkeep || context.eventName !== "workflow_dispatch" || context.actor !== bot ||
        context.ref !== "refs/heads/main" || context.payload.repository.full_name !== repository || !positive(context.runId) ||
        publish !== false || repair || order || peer || maintenance || !await automaticSlot(github, context.runId, now, true)) {
      throw new Error("Only a fresh controller slot may request a staged reassessment.");
    }
    const runs = await orderHistory(github, now);
    const current = runs.find((run) => run.id === context.runId);
    if (current?.status !== "in_progress" || current.run_attempt !== 1 || current.head_sha !== context.sha ||
        current.head_branch !== "main" || current.event !== context.eventName || current.actor?.login !== bot ||
        current.path !== `.github/workflows/${workflow}` || current.repository?.full_name !== repository ||
        current.head_repository?.full_name !== repository || current.display_title !== `Portfolio reassess ${issue}-${assignment}`) {
      throw new Error("Unverified reassessment dispatch.");
    }
    const reassessment = await nextReassessment(github, await portfolioQueue(github), runs, current, now);
    if (!reassessment || String(reassessment.number) !== issue || reassessment.assignment !== assignment) {
      throw new Error("Changed, held or already attempted reassessment.");
    }
    return { allow: true, mode, reassessment };
  }
  if (mode === "fork") {
    return admitFork(github, context, { mode, issue, publish, repair, order, peer, maintenance, assignment }, now);
  }
  if (mode === "assignment" || assignment) {
    const input = { mode, issue, publish, repair, order, peer, maintenance, assignment };
    const brief = await admitAssignment(github, context, input, await orderHistory(github, now));
    return { allow: true, mode, assignment: brief };
  }
  const maintaining = mode === "maintenance";
  if ((maintaining || maintenance) && !(maintaining && upkeep && autoMerge && maintenanceKey(maintenance) &&
      context.eventName === "workflow_dispatch" && context.actor === bot && context.ref === "refs/heads/main" &&
      positive(context.runId) && publish === false && !issue && !order && !repair && !peer)) {
    throw new Error("Only the enabled controller can stage a maintenance investigation.");
  }
  if (mode === "supervised") {
    if (publish !== false || issue || order || peer) throw new Error("Supervised draft work is staged and cannot claim an order.");
    return supervisedDraft(github, context, repair, now);
  }
  const automatic = context.eventName === "schedule" || context.actor === bot;
  const reporter = mode === "reporter";
  if ((order || peer || reporter) && !(autoMerge && context.eventName === "workflow_dispatch" && context.actor === bot &&
      context.ref === "refs/heads/main" && (reporter ? publish === false : mode === "investigate" && publish) &&
      issue && order && !repair && (!peer || parallel))) {
    throw new Error("Only the automatic Portfolio controller can claim a ticket.");
  }
  if (repair && !(autoMerge && context.eventName === "workflow_dispatch" && context.actor === bot &&
      context.ref === "refs/heads/main" && mode === "investigate" && publish && !issue)) {
    throw new Error("Only the automatic Portfolio controller can request a repair.");
  }
  if (automatic && !peer && !await automaticSlot(github, context.runId, now, Boolean(repair || order || maintaining))) {
    return { allow: false, reason: "This Portfolio slot already has an attempt." };
  }
  const items = await portfolioQueue(github);
  if (automatic && (issue && !order || items.some((item) => portfolioRoute(item).state === "unknown"))) {
    return { allow: false, reason: "Missing order key or incomplete queue evidence." };
  }
  if (automatic && autoMerge && !order) {
    const pending = await findRepair(github, items, { base: context.sha, currentId: context.runId, now, key: repair });
    if (repair) {
      if (!pending || pending.key !== repair || pending.attempt) throw new Error("Unverified, stale or exhausted repair request.");
      const other = await withContracts(github, items.filter((item) => item.number !== pending.number && item.number !== pending.ticket?.number &&
        !pending.branches.some((prior) => prior.number === item.number)));
      // The repair must exclude this exact companion's contract from the
      // input patch and every subsequent revision through delivery.
      const companion = parallel && pending.reason !== "finding" && hasOrders(other)
        ? (await availableTickets(github, other, await orderHistory(github, now), now, { currentId: context.runId }))
          .find((entry) => entry.scope !== pending.ticket?.scope) : null;
      return { allow: true, mode, repair: pending, bounds: { ...portfolioConflicts(other), scope: pending.ticket?.scope },
        ...(companion && { pair: true, companion: companion.key }) };
    }
    if (pending && !pending.attempt) return { allow: false, reason: "Reserved for the interrupted repair." };
  }
  let lessons;
  if (automatic && upkeep && autoMerge && !issue && !order && (maintaining || mode === "investigate")) {
    if (maintaining && items.length) return { allow: false, reason: "Portfolio work arrived before maintenance." };
    if (!items.length) {
      const plan = await maintenancePlan(github, now, maintaining ? context : undefined, context.runId,
        !maintaining && advisory === true ? context.sha : undefined);
      if (maintaining) {
        if (plan.key !== maintenance) throw new Error("No current matching idle-room evidence.");
        return { allow: true, mode, maintenance: plan.brief };
      }
      if (plan.key || plan.cooldown) return { allow: false, reason: "Discovery deferred for factory maintenance or cooldown." };
      lessons = plan.lessons;
    }
  }
  if (mode !== "investigate" && !reporter) return decideFactoryAdmission({ mode, issue, publish, items });
  const queue = issue ? await withContracts(github, items) : items;
  const decision = decideFactoryAdmission({ mode: "investigate", issue, publish, items: queue });
  if (!decision.allow) return decision;
  if (order) {
    const runs = await orderHistory(github, now);
    const run = runs.find((entry) => entry.id === context.runId);
    if (!run || run.head_sha !== context.sha) throw new Error("Missing current claim on this revision.");
    const resume = !peer && !reporter && ticketForRun(run)?.resume;
    const available = await availableTickets(github, queue, runs, now, {
      currentId: context.runId, trialNumber: Number(issue), allowHandoff: Boolean(resume)
    });
    const ticket = available.find((entry) => orderInput(entry) === order && String(entry.number) === issue);
    const lease = checkLease(run, ticket, now, Number(peer || 0));
    if (reporter !== !!ticket.reporter) throw new Error("The staged reporter mode must match the approved contract.");
    if (ticket.handoff) {
      const source = runs.find((entry) => entry.id === lease.resume);
      if (run.triggering_actor?.login !== bot || !(Date.parse(source.updated_at) <= Date.parse(run.created_at))) {
        throw new Error("Unverified order handoff dispatch.");
      }
      return { ...decision, mode, lease, pair: false, bounds: { scope: ticket.scope }, handoff: ticket.handoff };
    }
    if (ticket.contract) {
      if (peer) throw new Error("The case trial cannot request a peer.");
      await verifyTrialRun(github, ticket, run);
      return { ...decision, mode, lease, pair: false, bounds: { scope: ticket.scope } };
    }
    const partner = peer && await activePartner(github, runs, items, now, run.id);
    if (peer && (partner?.runId !== lease.peer || partner.base !== context.sha || partner.scope === lease.scope ||
        (partner.companion && partner.companion !== ticket.key))) {
      throw new Error("No active, disjoint, reserved partner.");
    }
    return { ...decision, mode, lease, pair: Boolean(peer || (parallel && available.some((entry) => entry.scope !== lease.scope))),
      bounds: { scope: lease.scope }, ...(partner && { partner }) };
  }
  if (issue) {
    const ticket = await approvedTicket(github, items.find((item) => item.number === decision.issue), now, { claiming: true });
    if (!ticket || ticket.reporter || ticket.contract || publish) throw new Error("Ticket publication requires the controller lease; manual inspection is staged only.");
    return { ...decision, bounds: { scope: ticket.scope } };
  }
  return { ...decision, bounds: portfolioConflicts(await withContracts(github, items)), ...(lessons && { lessons }) };
}

const visitorGoal = "Can a first-time visitor find a relevant project, understand my contribution and reach the demo or source easily on a phone?";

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
    let replacement;
    if (item.pull_request) {
      let mergedAt = item.pull_request.merged_at;
      if (mergedAt === undefined) {
        const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: item.number });
        if (pr.state !== "closed") continue;
        mergedAt = pr.merged_at;
      }
      if (mergedAt !== null && !Number.isFinite(Date.parse(mergedAt))) throw new Error("Unknown factory PR outcome.");
      outcome = mergedAt === null ? "declined" : "merged";
      if (mergedAt === null && item.comments > 0) {
        replacement = await supersededBy(github, item);
        if (replacement) outcome = "superseded";
      }
    }
    const areas = topics.filter(([, pattern]) => pattern.test(item.title)).map(([area]) => area);
    outcomes.push({ number: item.number, outcome, areas, ...(replacement && { replacement }) });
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

async function dispatchWork(github, now, controls, { ticket, repair, partner, maintenance, reassessment }) {
  if (!await publishedBudgetReady(github, now, { project: "portfolio", peerId: partner?.runId, controls })) {
    return "Recovery paused: disabled, active, stale, or insufficient budget evidence.";
  }
  // The actual workflow rechecks this slot, the queue and all paid admission evidence.
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: workflow, ref: "main", inputs: reassessment ? {
      mode: "reassess", issue: String(reassessment.number), assignment: reassessment.assignment, publish: "false"
    } : {
      mode: maintenance ? "maintenance" : ticket?.reporter ? "reporter" : "investigate",
      publish: String(!maintenance && !ticket?.reporter), ...(maintenance && { maintenance }), ...(repair && { repair }),
      ...(ticket && { issue: String(ticket.number), order: orderInput(ticket) }), ...(partner && { peer: String(partner.runId) }) }
  });
  return null;
}

const disjoint = (ticket, primary) => ticket.scope !== primary.scope && ticket.number !== primary.number &&
  (!primary.companion || primary.companion === ticket.key);

// Short repairs can finish before the next heartbeat. Wait only for a
// newly dispatched primary's reservation, never for its implementation.
async function joinNewPrimary(github, title, since, pause, controls) {
  for (let i = 0; i < 8; i++) {
    await pause(15_000);
    const recent = await history(github, workflow, new Date(since).toISOString());
    const primary = recent.find((run) => run.display_title === title && run.actor?.login === bot);
    if (!primary) continue;
    if (primary.status === "completed") break;
    if (primary.status !== "in_progress") continue;
    const now = Date.now();
    const items = await portfolioQueue(github);
    const runs = await orderHistory(github, now);
    const partner = await activePartner(github, runs, items, now);
    if (!partner) continue;
    if (partner.runId !== primary.id) break;
    const ready = await availableTickets(github, await withContracts(github, items), runs, now);
    const ticket = ready.find((entry) => disjoint(entry, partner));
    if (!ticket) break;
    const hold = await dispatchWork(github, now, controls, { ticket, partner });
    return hold ?? `Requested scoped Portfolio ticket #${ticket.number} alongside ${primary.id}.`;
  }
  return "No confirmed peer yet; the next heartbeat rechecks.";
}

async function roomRequests(github, now) {
  const [forks, reticle] = await Promise.allSettled([forkPlans(github, now), planReticle(github, { now })]);
  const requests = [];
  if (forks.status === "fulfilled") {
    for (const { brief, key } of forks.value) {
      requests.push({ project: "portfolio", room: String(brief.ticket), priority: brief.kind === "feedback" ? 0 : 2,
        request: { workflow_id: workflow, inputs: { mode: "fork", issue: String(brief.ticket), assignment: key, publish: "false" } } });
    }
  } else console.warn("Holding fork work: unavailable assignment history.");
  if (reticle.status === "rejected") console.warn("Holding Reticle: unavailable assignment evidence.");
  else if (reticle.value.request?.workflow_id === "reticle-factory.lock.yml") {
    requests.push({ project: "reticle", priority: 1, request: reticle.value.request });
  }
  return requests.sort((a, b) => a.priority - b.priority);
}

// Fund one new room per heartbeat. A waiting room does not consume a slot;
// every receiving queue recomputes its assignment and full reservation.
async function dispatchRoom(github, now, controls, requests) {
  for (const { project, room, request } of requests) {
    if (!await publishedBudgetReady(github, now, { project, room, controls })) continue;
    await github.rest.actions.createWorkflowDispatch({ ...repo, ref: "main", ...request });
    return `Reserved work requested for ${room ?? project}.`;
  }
  return null;
}

export async function requestMissedSlot(github, now = Date.now(), autoMerge = false, parallel = false, pause = sleep, upkeep = false, trial, exempt = []) {
  const controls = { autoMerge, parallel, coordinated: process.env.FACTORY_COORDINATED === "true" };
  const rooms = controls.coordinated ? await roomRequests(github, now) : [];
  const feedback = await dispatchRoom(github, now, controls, rooms.filter((r) => r.priority === 0));
  if (feedback) return feedback;
  const other = () => dispatchRoom(github, now, controls, rooms.filter((r) => r.priority > 0));
  const free = await automaticSlot(github, null, now);
  const reclaim = !free && autoMerge && await automaticSlot(github, null, now, true);
  if (!free && !reclaim && !(autoMerge && parallel)) return await other() ?? "No missed Portfolio slot.";
  const items = await portfolioQueue(github);
  if (items.some((item) => portfolioRoute(item).state === "unknown")) return await other() ?? "Incomplete Portfolio queue.";
  const tickets = autoMerge && hasOrders(items);
  const runs = tickets ? await orderHistory(github, now) : [];
  const partner = tickets && parallel && await activePartner(github, runs, items, now);
  if (!free && !reclaim && !partner) return await other() ?? "No missed Portfolio slot.";
  const pending = autoMerge && !partner && await findRepair(github, items, { now });
  const repair = pending && !pending.attempt ? pending.key : null;
  if (!repair && !partner && autoMerge && upkeep && items.some((item) => item.pull_request && item.user?.login === bot)) {
    const reassessment = await nextReassessment(github, items, tickets ? runs : await orderHistory(github, now), undefined, now);
    if (reassessment) {
      const hold = await dispatchWork(github, now, controls, { reassessment });
      return hold ?? `Requested one ordered read-only review of #${reassessment.number} at ${reassessment.head}.`;
    }
  }
  const trialNumber = !repair && !partner && upkeep && trial ? trial.number : null;
  const available = tickets && (!repair || parallel) ? await availableTickets(github, await withContracts(github, items), runs, now,
    { trialNumber, allowHandoff: !repair && !partner }) : [];
  const ticket = !repair && available.find((entry) => !partner || disjoint(entry, partner));
  if (ticket?.contract) {
    if (!await publishedBudgetReady(github, now, { project: "portfolio", controls })) return "Trial awaiting verified capacity.";
    trial.select(ticket);
    return `Reserved owner order #${ticket.number} for the case controller only.`;
  }
  if (!repair && !ticket) {
    const assigned = await other();
    if (assigned) return assigned;
    const blockers = discoveryBlockers(items);
    if (blockers.length) {
      const parked = autoMerge && !partner && (!pending || pending.stopped) && await parkStalled(github, items, blockers, now, exempt);
      if (parked?.length) return `Parked stalled Portfolio work ${parked.map((n) => `#${n}`).join(", ")}; discovery resumes next heartbeat.`;
      return `Discovery paused: finish or explicitly park Portfolio work ${blockers.join(", ")}.`;
    }
    if (upkeep && autoMerge && !partner && !items.length) {
      const plan = await maintenancePlan(github, now);
      if (plan.key) {
        const hold = await dispatchWork(github, now, controls, { maintenance: plan.key });
        return hold ?? `Requested staged maintenance ${plan.key} instead of discovery.`;
      }
      if (plan.cooldown) return `Repeated no-change investigations. Discovery cooling until ${plan.cooldown}.`;
    }
    if (!free || partner) return "No eligible Portfolio ticket.";
  }
  const hold = await dispatchWork(github, now, controls, { ticket, repair, partner });
  if (hold) return await other() ?? hold;
  if (ticket?.handoff) return `Requested order #${ticket.number} handoff preflight from ${ticket.handoff.source}.`;
  const result = ticket ? `Requested scoped Portfolio ticket #${ticket.number}.`
    : repair ? `Returned ${repair} for correction.` : "Requested one missed Portfolio investigation.";
  if (parallel && !partner && (ticket || (repair && pending.reason !== "finding")) &&
      available.some((entry) => disjoint(entry, ticket || { scope: pending.ticket?.scope, number: pending.number }))) {
    const title = repair ? `Portfolio repair ${repair}` : `Portfolio order ${ticket.key}`;
    return `${result} ${await joinNewPrimary(github, title, now, pause, controls)}`;
  }
  return result;
}

export function factoryDraft(pr) {
  return pr.draft === true && factoryProposal(pr);
}

export async function runTrial(github, context, number, selected) {
  if (!positive(number) || Number(process.env.GITHUB_RUN_ATTEMPT) !== 1) throw new Error("Invalid trial invocation.");
  const items = await portfolioQueue(github);
  const ticket = await approvedTicket(github, items.find((item) => item.number === number), Date.now());
  if (!ticket?.contract || (selected && selected !== ticket.key)) {
    if (selected) throw new OrderHold("Trial order changed.");
    return "No current trial order.";
  }
  const runs = await history(github, workflow, new Date(Date.now() - 7 * 86400000).toISOString(), { includeUnpaid: true });
  if (!selected && !runs.some((r) => ticketForRun(r)?.key === ticket.key)) return "No trial receipt to reconcile.";
  const id = await dispatchTrial(github, context, ticket, runs, async () => {
    const now = Date.now();
    const current = await portfolioQueue(github);
    const history = await orderHistory(github, now);
    const { data: main } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
    const eligible = await availableTickets(github, await withContracts(github, current), history, now, { trialNumber: number });
    const pending = await findRepair(github, current, { now });
    const verified = selected === ticket.key && eligible[0]?.key === ticket.key && main.commit.sha === context.sha &&
      main.protected === false && (!pending || pending.attempt) && !await nextReassessment(github, current, history, undefined, now) &&
      await automaticSlot(github, null, now, true);
    return { order: true, verified, funded: verified && await publishedBudgetReady(github, now, { project: "portfolio" }) };
  });
  return `Case #${number}: recorded controller run ${id}.`;
}

async function openDrafts(github) {
  const prs = await github.paginate(github.rest.pulls.list, { ...repo, state: "open", base: "main", per_page: 100 });
  return prs.filter(factoryDraft);
}

export async function reconcileSource(github, run, autoMerge, drafts, upkeep = false) {
  if (forkRun(run) || benchmarkSource(run)) return checkFork(github, run);
  if (run.display_title?.startsWith("Portfolio reassess ")) {
    if (!autoMerge || run.conclusion !== "success") return "Reassessment not approved for validation.";
    const [, number, source, head] = /^Portfolio reassess ([1-9]\d*)-([1-9]\d*)-([a-f0-9]{40})$/.exec(run.display_title) ?? [];
    if (!positive(Number(number)) || !positive(Number(source)) || run.actor?.login !== bot ||
        (drafts && !drafts.some((pr) => pr.number === Number(number)))) return "No matching reassessment draft.";
    const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: Number(number) });
    const { data: original } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: Number(source) });
    if (!factoryDraft(pr) || pr.head.sha !== head || original.id !== Number(source) ||
        (await publicationProof(github, original, pr))?.reassessment?.id !== run.id) return "Unverified reassessment.";
    return dispatchDraftCheck(github, original, pr);
  }
  if (run.display_title?.startsWith("Portfolio maintenance ")) {
    return upkeep && autoMerge ? checkMaintenance(github, run) : "Automatic maintenance disabled.";
  }
  const draft = await checkNewDraft(github, run, drafts);
  if (!autoMerge || !["success", "failure"].includes(run.conclusion)) return draft;
  try {
    return `${draft} ${await dispatchCheckpoint(github, run)}`;
  } catch (error) {
    if (!(error instanceof OrderHold)) throw error;
    const reason = `Held checkpoint for run ${run.id}: ${error.message}`;
    console.warn(reason);
    return reason;
  }
}

// The 24-hour sweep misses a draft whose hold outlived it. Once the hold
// lifts, its source run gets the same check, including an unused retry. A
// reassessment the sweep saw is its business, so the draft is not dispatched twice.
// History that cannot be verified holds only that draft until the next tick.
async function resumeDrafts(github, drafts, recent, autoMerge) {
  const swept = new Set(recent.map((run) => run.id));
  const reassessed = new Set(recent.map((run) => Number(/^Portfolio reassess ([1-9]\d*)-/.exec(run.display_title ?? "")?.[1])));
  for (const pr of drafts) {
    const source = publishedBy(pr);
    if (!positive(source) || swept.has(source) || reassessed.has(pr.number) || onHold(pr)) continue;
    let run;
    try {
      ({ data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: source }));
    } catch (error) {
      if (error.status !== 404) throw error;
      continue;
    }
    if (run.id !== source || run.head_branch !== "main" || forkRun(run)) continue;
    try {
      if (run.conclusion === "success") await checkNewDraft(github, run, [pr]);
      else if (autoMerge && (await publicationProof(github, run, pr))?.reassessment) await dispatchDraftCheck(github, run, pr);
    } catch (error) {
      if (!/^Incomplete /.test(error.message)) throw error;
      console.warn(`Held draft #${pr.number}: ${error.message}`);
    }
  }
}

export async function reconcilePortfolio(github, now = Date.now(), autoMerge = false, parallel = false, upkeep = false, trial) {
  // The completion event may be missing when the controller itself started the run.
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: workflow, branch: "main",
    created: `>=${new Date(now - 24 * hour).toISOString()}`, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length) throw new Error("Incomplete factory completion history.");
  const drafts = await openDrafts(github);
  for (const run of data.workflow_runs) await reconcileSource(github, run, autoMerge, drafts, upkeep);
  await resumeDrafts(github, drafts, data.workflow_runs, autoMerge);
  if (autoMerge) {
    const delegated = process.env.FACTORY_HANDOFF_DELEGATED === "true";
    const delivery = await deliveryPlan(github, await portfolioQueue(github), delegated);
    // Work this or a later tick can still advance is not stalled.
    const live = delivery?.live ?? [];
    if (delivery && (delivery.handoff || !["findings", "held", "review-failed"].includes(delivery.status.state))) {
      if (delivery.request) await github.rest.actions.createWorkflowDispatch(delivery.request);
      const scheduling = await requestMissedSlot(github, now, autoMerge, parallel, sleep, upkeep, trial, live);
      // Hand off only what requestHandoff can act on; any other PR may just have been parked.
      const acts = delivery.handoff && handoffActs(delivery.handoff, delegated);
      return { status: delivery.status, ...(acts && { handoff: delivery.handoff }), scheduling };
    }
    return requestMissedSlot(github, now, autoMerge, parallel, sleep, upkeep, trial, live);
  }
  return requestMissedSlot(github, now, autoMerge, parallel, sleep, upkeep, trial);
}

// A CI completion can wake the handoff early, never start a paid job. The
// heartbeat remains responsible for missed events and later review changes.
export async function reconcileValidation(github, run) {
  const match = /^Validate factory draft ([1-9]\d*) at ([a-f0-9]{40})$/.exec(run.display_title);
  if (!controllerCheck(run) || run.status !== "completed" || run.conclusion !== "success" || !match) {
    return "No trusted draft completion.";
  }
  const items = await portfolioQueue(github);
  const delegated = process.env.FACTORY_HANDOFF_DELEGATED === "true";
  const result = await deliveryPlan(github, items, delegated);
  if (!result || result.status.number !== Number(match[1]) ||
      (result.handoff && result.handoff.head !== match[2]) ||
      (result.request && (result.request.inputs.factory_head !== match[2] || result.request.inputs.factory_resume !== String(run.id)))) {
    return "No matching current delivery.";
  }
  if (result.request) await github.rest.actions.createWorkflowDispatch(result.request);
  const acts = result.handoff && handoffActs(result.handoff, delegated);
  return { status: result.status, ...(acts && { handoff: result.handoff }) };
}

export async function checkNewDraft(github, run, proposals) {
  if (run.head_branch !== "main" || run.conclusion !== "success" || !positive(run.id)) return "No successful main run.";
  const prs = proposals ?? await openDrafts(github);
  const source = new RegExp(`https://github\\.com/${repository}/actions/runs/${run.id}(?!\\d)`);
  const drafts = prs.filter((pr) => Date.parse(pr.created_at) >= Date.parse(run.created_at) &&
    Date.parse(pr.created_at) <= Date.parse(run.updated_at) && source.test(pr.body));
  if (!drafts.length) return "No new factory draft.";
  if (drafts.length !== 1) throw new Error("Ambiguous factory proposals.");
  return dispatchDraftCheck(github, run, drafts[0]);
}

async function dispatchDraftCheck(github, run, pr) {
  // A check on a held or parked draft fails its trusted origin guard and would
  // spend the key, including its one service retry, before the owner resumes it.
  if (onHold(pr)) return "Draft held; not checked.";
  let checks;
  try {
    checks = await history(github, "test-portfolio.yml", pr.created_at, { event: "workflow_dispatch" });
  } catch (error) {
    // Unverifiable history holds only this draft; the rest of the tick goes on.
    if (!/^Incomplete /.test(error.message)) throw error;
    const reason = `Held draft #${pr.number}: ${error.message}`;
    console.warn(reason);
    return reason;
  }
  const name = validationTitle(pr.number, pr.head.sha);
  const same = checks.filter((check) => controllerCheck(check) && check.display_title === name);
  // The title is the key, so a retry is a new dispatch, never a GitHub re-run.
  if (same.length > checkRetries || same.some((check) => check.status !== "completed" || !["failure", "timed_out"].includes(check.conclusion))) {
    return "Draft revision already checked or queued.";
  }
  for (const check of same) {
    if (!transientCheck(check, await runJobs(github, check.id))) return "Draft revision already checked or queued.";
  }
  // A hold or push can land while the earlier attempts are read.
  const { data: live } = await github.rest.pulls.get({ ...repo, pull_number: pr.number });
  if (onHold(live) || !factoryDraft(live) || live.head.sha !== pr.head.sha) return "Draft held or changed; not checked.";
  const automatic = run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor?.login === bot);
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: "test-portfolio.yml", ref: "main",
    inputs: { factory_pr: String(pr.number), factory_head: pr.head.sha, ...(automatic ? { factory_run: String(run.id) } : {}) }
  });
  return `Requested independent checks on draft ${pr.number} at ${pr.head.sha}${same.length ? " after a service failure" : ""}.`;
}
