import { repository } from "./factory-dashboard.mjs";
import { observePortfolio } from "./factory-case-observer.mjs";
import { approvedTicket, availableTickets, stagedReporterRuns, ticketForRun, withContracts } from "./factory-orders.mjs";
import { decideFactoryAdmission, portfolioRoute } from "./factory-quality-gate.mjs";
import { deploymentReceipt, deploymentsFor } from "./factory-releases.mjs";
import {
  automaticOrigin, completedReassessment, controllerCheck, deliveryTitle, firstAttempt, history,
  paidAttempts, publicationProof, publishedBy, repairHistoryMs, validationTitle
} from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const factory = "portfolio-factory.lock.yml";
const validation = "test-portfolio.yml";
const day = 86_400_000;
const correctionTitle = /^Portfolio repair (?:ci|review|tests|revise|finding|checkpoint|continue)-(\d+)-(\d+)-/;
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const minutes = (start, end) => {
  const elapsed = Date.parse(end) - Date.parse(start);
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 60000) : null;
};

async function changes(github, number) {
  const files = await github.paginate(github.rest.pulls.listFiles, { ...repo, pull_number: number, per_page: 100 });
  if (!files.length || files.length > 24 || files.some((file) => !file.filename || !/^[a-f0-9]{40}$/.test(file.sha))) return null;
  return files.map((file) => [file.filename, file.status, file.sha, file.previous_filename]).sort();
}

export async function supersededBy(github, item) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: item.number, per_page: 100 });
  const links = comments.filter((comment) => comment.created_at === comment.updated_at &&
    ((comment.user?.login === repo.owner && comment.author_association === "OWNER") ||
     (comment.user?.login === bot && comment.user.type === "Bot")))
    .map((comment) => ({ comment, number: Number(/^Superseded by #([1-9]\d*),/.exec(comment.body)?.[1]) }))
    .filter((entry) => positive(entry.number));
  if (links.length !== 1) return null;
  const { number, comment } = links[0];
  if (number <= item.number) return null;
  const { data: next } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (next.number !== number || next.base.ref !== "main" || next.base.repo.full_name !== repository || !next.merged ||
      ![bot, repo.owner].includes(next.user.login) || !(Date.parse(next.merged_at) >= Date.parse(item.created_at))) return null;
  if (next.user.login === bot && publishedBy(next)) {
    const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: publishedBy(next) });
    if (run.id === publishedBy(next) && new RegExp(`^Portfolio repair (ci|review)-${item.number}-${publishedBy(item)}-`).test(run.display_title) &&
        (automaticOrigin(run, next, run.head_sha) || (next.merged_by?.login === bot && comment.user.login === bot &&
          run.conclusion === "failure" && firstAttempt(run, factory, run.head_sha) &&
          await deliveredReassessment(github, next, run)))) return number;
  }
  const previous = await changes(github, item.number);
  const replacement = await changes(github, number);
  if (!previous || !replacement) return null;
  if (JSON.stringify(previous) === JSON.stringify(replacement)) return number;
  // A supervised correction can add tests and change source. Require the
  // owner's reciprocal, merge-pinned link and the original frozen test blobs.
  if (comment.user.login !== repo.owner || next.user.login !== repo.owner || next.author_association !== "OWNER" ||
      next.head?.repo?.full_name !== repository || !/^[0-9a-f]{40}$/.test(next.merge_commit_sha) ||
      !comment.body.includes(next.merge_commit_sha) || Date.parse(comment.created_at) < Date.parse(next.merged_at) ||
      !new RegExp(`^Supersedes #${item.number}\\s*$`, "m").test(next.body)) return null;
  const tests = previous.filter(([file]) => file.startsWith("tests/e2e/"));
  if (!tests.some(([file]) => file.endsWith(".spec.ts")) || tests.some(([file, status, sha]) =>
    status !== "added" || !replacement.some(([path, change, id]) => file === path && change === "added" && sha === id))) return null;
  return previous.some(([file]) => file.startsWith("src/") && replacement.some(([path]) => path === file)) ? number : null;
}

// Reporting only. Do not credit a failed builder on the strength of a later
// review alone; require the controller's final delivery check for that head.
async function deliveredReassessment(github, pr, source, runs, checks) {
  const review = completedReassessment(runs ?? await history(github, factory, source.created_at), source, pr.number, pr.head.sha);
  if (!review) return null;
  const validations = checks ?? await history(github, validation, pr.created_at);
  return validations.some((check) => controllerCheck(check) && check.conclusion === "success" &&
    check.display_title === deliveryTitle(pr.number, pr.head.sha)) ? review : null;
}

export function duplicateCI(runs) {
  const seen = new Set();
  let extra = 0;
  for (const run of runs) {
    if (run.event !== "pull_request" || run.head_repository?.full_name !== repository ||
        !run.head_branch || !run.head_sha || !["success", "failure"].includes(run.conclusion)) continue;
    const key = `${run.head_branch}:${run.head_sha}`;
    if (seen.has(key)) extra++;
    seen.add(key);
  }
  return extra;
}

export function classifyResult(run, checks) {
  const jobs = run.jobs;
  const done = (name, conclusion) => jobs.some((job) => job.name === name && job.conclusion === conclusion);
  if (run.status !== "completed") return "working";
  if (run.noChange && run.conclusion === "success" && done("agent", "success")) return "no-op";
  if (done("agent", "skipped")) return "not-started";
  if (run.saved) {
    if (checks.length !== 1) return "stranded";
    if (checks[0].status !== "completed") return "awaiting-ci";
    return checks[0].conclusion === "success" ? "sign-off" : "investigate";
  }
  if (run.conclusion === "failure") return done("agent", "success") && done("detection", "success") &&
    done("safe_outputs", "success") && done("conclusion", "failure") ? "incomplete" : "investigate";
  return "idle";
}

export function improvementMetrics(tickets, changes, performance) {
  const waits = tickets.map((ticket) => ticket.postCiMinutes).filter(Number.isFinite);
  const delivery = changes.filter((change) => change.stage === "deployed" && change.source)
    .map((change) => change.deliveryMinutes).filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(delivery.length / 2);
  const round = (value) => Math.round(value * 100) / 100;
  return {
    waitingAfterCi: waits.length,
    overdueAfterCi: waits.filter((minutes) => minutes > 120).length,
    unmeasuredTickets: tickets.length - waits.length,
    oldestPostCiMinutes: waits.length ? Math.max(...waits) : null,
    deliverySamples: delivery.length,
    medianDeliveryMinutes: delivery.length ? (delivery.length % 2 ? delivery[middle]
      : (delivery[middle - 1] + delivery[middle]) / 2) : null,
    creditsPerDelivery: performance.delivered && Number.isFinite(performance.credits)
      ? round(performance.credits / performance.delivered) : null,
    firstPassPercent: performance.validations ? round(performance.passed * 100 / performance.validations) : null
  };
}

// Last observation per UTC day, not daily totals. Never add overlapping weeks
// or count an already-live deployment toward the post-rollout sample.
export function rolloutProgress(previous, now, deployments, performance, metrics) {
  const at = new Date(now).toISOString();
  const validTime = (t) => typeof t === "string" && Date.parse(t) <= now && new Date(t).toISOString() === t;
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  const measure = (n) => n === null || (Number.isFinite(n) && n >= 0);
  if (previous && (!validTime(previous.since) || !Array.isArray(previous.deliveries) || previous.deliveries.length > 10 ||
      !Array.isArray(previous.daily) || previous.daily.length > 28)) {
    console.warn("Invalid Portfolio progress history; starting a new observation period.");
    previous = undefined;
  }
  const since = previous?.since ?? at;
  const deliveries = [];
  for (const item of [...(previous?.deliveries ?? []), ...deployments]) {
    if (!positive(item?.number) || !positive(item.deployment) || !validTime(item.deployedAt) ||
        item.deployedAt < since || typeof item.recovered !== "boolean" ||
        deliveries.some((d) => d.number === item.number || d.deployment === item.deployment)) continue;
    const { number, deployment, deployedAt, recovered } = item;
    deliveries.push({ number, deployment, deployedAt, recovered });
  }
  deliveries.sort((a, b) => a.deployedAt.localeCompare(b.deployedAt) || a.deployment - b.deployment);

  const { delivered, recovered, passed, validations } = performance;
  const { waitingAfterCi, overdueAfterCi, unmeasuredTickets, medianDeliveryMinutes, creditsPerDelivery } = metrics;
  const daily = [{ at, delivered, recovered, passed, validations, waitingAfterCi, overdueAfterCi, unmeasuredTickets,
    medianDeliveryMinutes, creditsPerDelivery }];
  const earliest = new Date(now - 27 * day).toISOString().slice(0, 10);
  for (const row of previous?.daily ?? []) {
    if (!validTime(row?.at) || row.at < since || row.at.slice(0, 10) < earliest ||
        daily.some((entry) => entry.at.slice(0, 10) === row.at.slice(0, 10))) continue;
    const { at, delivered, recovered, passed, validations, waitingAfterCi, overdueAfterCi, unmeasuredTickets,
      medianDeliveryMinutes, creditsPerDelivery } = row;
    if (![delivered, recovered, passed, validations, waitingAfterCi, overdueAfterCi, unmeasuredTickets].every(count) ||
        recovered > delivered || passed > validations || overdueAfterCi > waitingAfterCi ||
        !measure(medianDeliveryMinutes) || !measure(creditsPerDelivery)) {
      console.warn("Discarding an invalid daily Portfolio observation.");
      continue;
    }
    daily.push({ at, delivered, recovered, passed, validations, waitingAfterCi, overdueAfterCi, unmeasuredTickets,
      medianDeliveryMinutes, creditsPerDelivery });
  }
  return { since, deliveries: deliveries.slice(0, 10), daily: daily.sort((a, b) => b.at.localeCompare(a.at)) };
}

// This interval includes review, decisions, merge and deployment. It is not reviewer latency.
function afterChecks(pr, checks, native, end) {
  if (pr.user.login !== bot || !pr.head?.ref?.startsWith("factory/") || native.length >= 1000) return {};
  const [initial] = checks.filter((run) => run.display_title === validationTitle(pr.number, pr.head.sha)).sort((a, b) => b.id - a.id);
  const matching = native.filter((run) => run.head_sha === pr.head.sha && run.head_branch === pr.head.ref &&
    run.path === `.github/workflows/${validation}` && run.event === "pull_request" &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository);
  // GitHub drops the PR references from native runs after the branch closes.
  // A retried check has the same title; the newest one is the result.
  if (!initial || !matching.length || matching.some((run) =>
    !((pr.merged && run.pull_requests?.length === 0) ||
      (run.pull_requests?.length === 1 && run.pull_requests[0].number === pr.number)))) return {};
  const both = [initial, ...matching];
  if (both.some((run) => run.status !== "completed" || run.conclusion !== "success")) return {};
  const latest = Math.max(...both.map((run) => Date.parse(run.updated_at)));
  if (!(latest >= Date.parse(pr.created_at) && latest <= Date.parse(end))) return {};
  return { postCiMinutes: minutes(new Date(latest).toISOString(), end) };
}

async function deployedChange(github, pr, source, runs, costs, deployments, checks, native, review) {
  const matching = deploymentsFor(pr, deployments);
  const receipt = await deploymentReceipt(github, matching.findLast((run) => run.conclusion === "success"));
  if (!receipt || Date.parse(receipt.deployedAt) < Date.parse(pr.merged_at)) {
    return { number: pr.number, stage: ["failure", "timed_out"].includes(matching[0]?.conclusion) ? "deploy-failed" : "unconfirmed",
      ...(matching[0] && { deploymentRun: matching[0].id }), ...(source && { source: source.id }) };
  }
  const result = { number: pr.number, stage: "deployed", ...receipt,
    claimMinutes: null, deliveryMinutes: minutes(pr.created_at, receipt.deployedAt), credits: null };
  if (!source) return result;
  result.source = source.id;
  result.deliveryMinutes = minutes(source.created_at, receipt.deployedAt);
  Object.assign(result, afterChecks(pr, checks, native, receipt.deployedAt));
  const correction = correctionTitle.exec(source.display_title);
  const ids = [source.id];
  const assessments = review ? [review.id] : [];
  let previous = correction;
  while (previous) {
    const id = Number(previous[2]);
    if (!positive(id) || id >= ids.at(-1)) return result;
    const prior = runs.find((run) => run.id === id);
    // The root ticket can differ from the PR that failed this leg. Bind
    // the supplemental cost to the evaluation's actual PR and revision.
    const link = /^Portfolio repair (?:ci|review)-\d+-\d+-(\d+)-([a-f0-9]{40})$/.exec(previous.input);
    if (prior?.conclusion === "failure" && link) {
      const check = checks.find((entry) => entry.id === Number(link[1]) && entry.id < ids.at(-1));
      const match = /^(?:Validate factory draft|Resume factory delivery) ([1-9]\d*) at ([a-f0-9]{40})$/.exec(check?.display_title);
      if (!match || match[2] !== link[2]) return result;
      const assessment = completedReassessment(runs, prior, Number(match[1]), match[2]);
      if (!assessment || assessment.id >= check.id) return result;
      assessments.push(assessment.id);
    }
    ids.push(id);
    previous = correctionTitle.exec(prior?.display_title);
  }
  // A correction names the rejected PR. Follow the chain back to the
  // actual owner order before measuring claim and end-to-end time.
  const root = runs.find((run) => run.id === ids.at(-1));
  const order = ticketForRun(root ?? {});
  let claimedAt = order ? root.created_at : source.created_at;
  if (order?.resume) {
    const first = runs.find((run) => run.id === order.resume);
    if (!first || first.id >= root.id || first.display_title !== `Portfolio order ${order.key}` ||
        !firstAttempt(first, factory, first.head_sha)) return result;
    ids.push(first.id);
    claimedAt = first.created_at;
  }
  const ticket = order?.number ?? (correction && Number(correction[1]));
  if (ticket) {
    const { data: issue } = await github.rest.issues.get({ ...repo, issue_number: ticket });
    if (!issue.pull_request) {
      result.ticket = ticket;
      result.claimMinutes = minutes(issue.created_at, claimedAt);
      result.deliveryMinutes = minutes(issue.created_at, receipt.deployedAt);
    }
  }
  ids.push(...assessments);
  const charges = ids.map((id) => costs.find((row) => row.id === id && row.attempt === 1 && row.status === "completed")?.credits);
  if (ids.every((id) => runs.some((run) => run.id === id && firstAttempt(run, factory, run.head_sha))) && charges.every(Number.isFinite)) {
    result.credits = Math.round(charges.reduce((sum, amount) => sum + amount, 0) * 100) / 100;
  }
  return result;
}

function supervisedStatus(pr, native) {
  const number = pr.number;
  const [current] = native.filter((run) => run.event === "pull_request" && run.path === `.github/workflows/${validation}` &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.head_sha === pr.head.sha && run.head_branch === pr.head.ref && run.pull_requests?.some((ref) => ref.number === number))
    .sort((a, b) => b.id - a.id);
  if (!current || native.length >= 1000) return { number, stage: "supervised" };
  // A reopened supervisor PR can have a new run on the same commit. This is
  // presentation only; automatic delivery still checks every relevant run.
  const stage = current.status !== "completed" ? "awaiting-ci" : current.conclusion === "success" ? "sign-off" : "investigate";
  return { number, stage, runId: current.id };
}

async function ticketStatus(github, item, items, runs, checks, native, now, pulls, handoffs) {
  const route = portfolioRoute(item);
  const number = item.number;
  const sourceId = item.user?.login === bot && publishedBy(item);
  const source = sourceId && runs.find((run) => run.id === sourceId);
  if (source && route.state === "finding") {
    const correction = runs.find((run) => run.actor?.login === bot && run.event === "workflow_dispatch" &&
      Number(correctionTitle.exec(run.display_title)?.[1]) === number);
    if (correction) return { number, stage: correction.status === "completed" ? "inspect" : "claimed", runId: correction.id };
    if (source.status === "completed" && source.conclusion !== "success") return { number, stage: "investigate", runId: source.id };
  }
  if (route.state === "proposal") {
    const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
    pulls.set(number, pr);
    const check = checks.find((run) => run.display_title === validationTitle(number, pr.head.sha));
    if (pr.locked || pr.labels.some(({ name }) => !["software-factory", "factory-project:portfolio"].includes(name))) {
      return { number, stage: "held" };
    }
    if (pr.user.login === repo.owner && pr.base.ref === "main" && pr.head.repo?.full_name === repository) {
      return supervisedStatus(pr, native);
    }
    if (pr.user.login !== bot) return { number, stage: "held" };
    const ticket = { number };
    if (sourceId && publishedBy(pr) === sourceId && pr.head?.ref?.startsWith("factory/")) {
      const until = Date.parse(source?.created_at) + repairHistoryMs;
      if (!source) ticket.historyUntil = null;
      else if (until <= now + day && await publicationProof(github, source, pr, runs)) {
        ticket.historyUntil = new Date(until).toISOString();
      }
    }
    if (!check && source?.status === "completed" && source.conclusion !== "success") {
      return { ...ticket, stage: "investigate", runId: source.id };
    }
    if (!check) return { ...ticket, stage: pr.draft ? "awaiting-ci" : "review" };
    return { ...ticket, runId: check.id, ...afterChecks(pr, checks, native, new Date(now).toISOString()),
      stage: check.status !== "completed" ? "awaiting-ci"
      : check.conclusion === "success" ? "review" : "investigate" };
  }
  if (route.state !== "ready") return { number, stage: route.state === "unknown" ? "held" : route.state };
  const ticket = await approvedTicket(github, item, now);
  if (!ticket) return { number, stage: "held" };
  const attempts = runs.filter((entry) => ticketForRun(entry)?.key === ticket.key).sort((a, b) => a.id - b.id);
  const run = attempts.at(-1);
  if (run) return { number, runId: run.id, claimMinutes: minutes(item.created_at, attempts[0].created_at),
    ...(handoffs.has(run.id) ? { stage: "ready", handoffFrom: run.id }
      : { stage: run.status === "completed" ? "inspect" : "claimed" }) };
  if (!await approvedTicket(github, item, now, { claiming: true })) return { number, stage: "held" };
  const { allow } = decideFactoryAdmission({ mode: "investigate", issue: String(number), publish: true, items });
  return { number, stage: allow ? "ready" : "conflict" };
}

export async function portfolioFlow(github, portfolio, items, outcomes, now = Date.now(), previousProgress, observation) {
  const since = new Date(now - repairHistoryMs).toISOString();
  const allRuns = await history(github, factory, since, { includeUnpaid: true });
  const runs = await paidAttempts(github, allRuns);
  const checks = (await history(github, validation, since)).filter(controllerCheck);
  const deployments = await history(github, "deploy.yml", since);
  const native = await github.paginate(github.rest.actions.listWorkflowRuns, {
    ...repo, workflow_id: validation, created: `>=${since}`, event: "pull_request", per_page: 100
  });
  const queue = await withContracts(github, items);
  const [contracts] = await Promise.allSettled([stagedReporterRuns(github, queue, allRuns)]);
  const staged = contracts.status === "fulfilled" ? contracts.value : null;
  if (!staged) console.warn("Historical order classification unavailable. Portfolio product cost is unknown.");
  const handoffs = new Set();
  if (portfolio.policy?.autoMerge && process.env.FACTORY_ORDER_HANDOFFS === "true" &&
      runs.some((run) => run.conclusion === "failure" && ticketForRun(run))) {
    const [offers] = await Promise.allSettled([availableTickets(github, queue, runs, now, { allowHandoff: true })]);
    if (offers.status === "rejected") console.warn("Order handoffs unavailable; do not infer a continuation.");
    else for (const ticket of offers.value) if (ticket.handoff) handoffs.add(ticket.handoff.source);
  }
  const tickets = [];
  const pulls = new Map();
  for (const item of queue) tickets.push(await ticketStatus(github, item, queue, runs, checks, native, now, pulls, handoffs));
  const changes = [];
  const published = new Set(items.filter((item) => item.user?.login === bot).map(publishedBy));
  const first = new Map();
  for (const check of checks) {
    const number = Number(/^Validate factory draft ([1-9]\d*) at [a-f0-9]{40}$/.exec(check.display_title)?.[1]);
    if (positive(number) && (!first.has(number) || first.get(number).id > check.id)) first.set(number, check);
  }
  // Do not let the twelve-item learning brief truncate the delivery numerator.
  const proposals = new Set(outcomes.filter((entry) => entry.outcome === "merged").map((entry) => entry.number));
  for (const number of first.keys()) if (!items.some((item) => item.number === number)) proposals.add(number);
  const repairs = new Set();
  for (const number of proposals) {
    const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
    pulls.set(number, pr);
    if (!pr.merged || pr.base.ref !== "main" || Date.parse(pr.merged_at) < Date.parse(since)) continue;
    const prior = outcomes.find((entry) => entry.replacement === pr.number);
    const proposal = prior && pr.user.login !== bot ? (await github.rest.pulls.get({ ...repo, pull_number: prior.number })).data : pr;
    const original = proposal.user.login === bot && runs.find((run) => run.id === publishedBy(proposal));
    const review = original?.conclusion === "failure" && pr.merged_by?.login === bot && firstAttempt(original, factory, original.head_sha)
      ? await deliveredReassessment(github, pr, original, runs, checks) : null;
    const source = original && (review || automaticOrigin(original, proposal, original.head_sha)) ? original : null;
    if (source) published.add(source.id);
    const change = await deployedChange(github, pr, source, runs, portfolio.runs, deployments, checks, native, review);
    changes.push(change);
    if (change.stage === "deployed" && source && correctionTitle.test(source.display_title) &&
        pr.merged_by?.login === bot && checks.some((c) => c.conclusion === "success" &&
          c.display_title === deliveryTitle(pr.number, pr.head.sha))) repairs.add(pr.number);
  }
  const checkpoints = [];
  let last;
  for (const run of portfolio.runs) {
    if (run.assignment || staged?.has(run.id) || run.branch !== "main" || run.attempt !== 1 || Date.parse(run.createdAt) < Date.parse(since)) continue;
    const evidence = checks.filter((entry) => entry.display_title.startsWith(`Validate checkpoint ${run.id} at `));
    const stage = classifyResult(run, evidence);
    if (run.saved && !published.has(run.id)) checkpoints.push({ source: run.id, stage, ...(evidence[0] && { runId: evidence[0].id }) });
    if (!last && stage !== "not-started") {
      const change = changes.find((entry) => entry.source === run.id);
      last = { runId: run.id, stage: change?.stage ?? (published.has(run.id) && run.conclusion === "success" ? "idle" : stage) };
    }
  }
  const completed = [...first.values()].filter((check) => check.status === "completed");
  const product = runs.filter((run) => !staged?.has(run.id) && firstAttempt(run, factory, run.head_sha) &&
    (run.display_title === "Portfolio software factory" || correctionTitle.test(run.display_title) || ticketForRun(run) ||
      /^Portfolio reassess [1-9]\d*-[1-9]\d*-[a-f0-9]{40}$/.test(run.display_title)));
  const costs = new Map(portfolio.runs.filter((run) => run.attempt === 1 && run.status === "completed")
    .map((run) => [run.id, run.credits]));
  const credits = staged && product.every((run) => Number.isFinite(costs.get(run.id)))
    ? Math.round(product.reduce((sum, run) => sum + costs.get(run.id), 0) * 100) / 100 : null;
  const delivered = changes.filter((entry) => entry.stage === "deployed" && product.some((run) => run.id === entry.source))
    .map((change) => ({ ...change, recovered: repairs.has(change.number) }));
  const performance = { delivered: delivered.length, credits, recovered: delivered.filter((d) => d.recovered).length, validations: completed.length,
    passed: completed.filter((check) => check.conclusion === "success").length };
  const metrics = improvementMetrics(tickets, delivered, performance);
  let controller, observationUnavailableSince;
  if (observation) {
    // An unavailable advisory source must not take the independent spend
    // ledger offline. Omit the report and do not issue a trial-day receipt.
    const observe = async () => {
      if (!staged) throw contracts.reason;
      const nextSlot = await observation.getNextSlot();
      if (!Number.isFinite(nextSlot) || nextSlot < now) throw new Error("Unverified Portfolio slot time.");
      return observePortfolio(github, {
        portfolio, items: queue, tickets, pulls, checks, native, deployments, changes, repairs,
        runs: allRuns, staged, budget: observation.budget, nextSlot
      }, observation.previous, now);
    };
    const [result] = await Promise.allSettled([observe()]);
    if (result.status === "fulfilled") controller = result.value;
    else {
      console.warn(`Portfolio case observation unavailable (${result.reason?.status ?? "incomplete evidence"}).`);
      const from = Date.parse(observation.unavailableSince);
      observationUnavailableSince = new Date(from <= now ? from : now).toISOString();
    }
  }
  return { tickets, changes: changes.slice(0, 12), checkpoints, performance, metrics,
    ...(controller && { controller }),
    ...(observationUnavailableSince && { observationUnavailableSince }),
    progress: rolloutProgress(previousProgress, now, delivered, performance, metrics),
    duplicateCI: native.length < 1000 ? duplicateCI(native) : null, ...(last && { last }) };
}
