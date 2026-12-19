import { repository } from "./factory-dashboard.mjs";
import { approvedTicket, ticketForRun, withContracts } from "./factory-orders.mjs";
import { decideFactoryAdmission, portfolioRoute } from "./factory-quality-gate.mjs";
import { automaticOrigin, controllerCheck, firstAttempt, history, publishedBy, runJobs, validationTitle } from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const factory = "portfolio-factory.lock.yml";
const validation = "test-portfolio.yml";
const correctionTitle = /^Portfolio repair (?:ci|review|tests|revise|finding|checkpoint)-(\d+)-(\d+)-/;
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const minutes = (start, end) => {
  const elapsed = Date.parse(end) - Date.parse(start);
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 60000) : null;
};

async function changes(github, number) {
  const files = await github.paginate(github.rest.pulls.listFiles, { ...repo, pull_number: number, per_page: 100 });
  if (!files.length || files.length > 24 || files.some((file) => !file.filename || !/^[a-f0-9]{40}$/.test(file.sha))) return null;
  return JSON.stringify(files.map((file) => [file.filename, file.status, file.sha, file.previous_filename]).sort());
}

export async function supersededBy(github, item) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: item.number, per_page: 100 });
  const links = comments.filter((comment) => comment.created_at === comment.updated_at &&
    ((comment.user?.login === repo.owner && comment.author_association === "OWNER") ||
     (comment.user?.login === bot && comment.user.type === "Bot")))
    .map((comment) => /^Superseded by #([1-9]\d*),/.exec(comment.body)).filter(Boolean);
  if (links.length !== 1) return null;
  const number = Number(links[0][1]);
  if (!positive(number) || number <= item.number) return null;
  const { data: next } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (next.number !== number || next.base.ref !== "main" || next.base.repo.full_name !== repository || !next.merged ||
      ![bot, repo.owner].includes(next.user.login) || !(Date.parse(next.merged_at) >= Date.parse(item.created_at))) return null;
  if (next.user.login === bot && publishedBy(next)) {
    const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: publishedBy(next) });
    if (automaticOrigin(run, next, run.head_sha) && run.id === publishedBy(next) &&
        new RegExp(`^Portfolio repair (ci|review)-${item.number}-${publishedBy(item)}-`).test(run.display_title)) return number;
  }
  const previous = await changes(github, item.number);
  return previous && previous === await changes(github, number) ? number : null;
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

async function deployedChange(github, pr, source, runs, costs, deployments) {
  const matching = deployments.filter((run) => run.head_sha === pr.merge_commit_sha && run.path === ".github/workflows/deploy.yml" &&
    run.repository?.full_name === repository && Date.parse(run.updated_at) >= Date.parse(pr.merged_at));
  const deployment = matching.filter((run) => run.conclusion === "success").sort((a, b) => a.id - b.id)[0];
  const entry = { number: pr.number, stage: matching[0]?.conclusion === "failure" ? "deploy-failed" : "unconfirmed" };
  if (!deployment) return entry;
  const job = (await runJobs(github, deployment.id)).find((job) => job.name === "deploy" && job.conclusion === "success" &&
    job.head_sha === pr.merge_commit_sha && job.steps.some((step) => step.name === "Deploy to GitHub Pages" && step.conclusion === "success"));
  if (!job) return entry;
  const result = { number: pr.number, stage: "deployed", deployment: deployment.id,
    claimMinutes: null, deliveryMinutes: minutes(pr.created_at, job.completed_at), credits: null };
  if (!source) return result;
  result.source = source.id;
  result.deliveryMinutes = minutes(source.created_at, job.completed_at);
  const correction = correctionTitle.exec(source.display_title);
  const ticket = ticketForRun(source)?.number ?? (correction && Number(correction[1]));
  if (ticket) {
    const { data: issue } = await github.rest.issues.get({ ...repo, issue_number: ticket });
    if (!issue.pull_request) {
      result.ticket = ticket;
      result.claimMinutes = minutes(issue.created_at, source.created_at);
      result.deliveryMinutes = minutes(issue.created_at, job.completed_at);
    }
  }
  const ids = [source.id];
  let previous = correction;
  while (previous) {
    const id = Number(previous[2]);
    if (!positive(id) || id >= ids.at(-1)) return result;
    ids.push(id);
    const prior = runs.find((run) => run.id === id);
    previous = correctionTitle.exec(prior?.display_title);
  }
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

async function ticketStatus(github, item, items, runs, checks, native, now) {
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
    const check = checks.find((run) => run.display_title === validationTitle(number, pr.head.sha));
    if (pr.locked || pr.labels.some(({ name }) => !["software-factory", "factory-project:portfolio"].includes(name))) {
      return { number, stage: "held" };
    }
    if (pr.user.login === repo.owner && pr.base.ref === "main" && pr.head.repo?.full_name === repository) {
      return supervisedStatus(pr, native);
    }
    if (pr.user.login !== bot) return { number, stage: "held" };
    if (!check && source?.status === "completed" && source.conclusion !== "success") {
      return { number, stage: "investigate", runId: source.id };
    }
    if (!check) return { number, stage: pr.draft ? "awaiting-ci" : "review" };
    return { number, runId: check.id, stage: check.status !== "completed" ? "awaiting-ci"
      : check.conclusion === "success" ? "review" : "investigate" };
  }
  if (route.state !== "ready") return { number, stage: route.state === "unknown" ? "held" : route.state };
  const ticket = await approvedTicket(github, item, now);
  if (!ticket) return { number, stage: "held" };
  const run = runs.find((entry) => ticketForRun(entry)?.key === ticket.key);
  if (run) return { number, stage: run.status === "completed" ? "inspect" : "claimed", runId: run.id,
    claimMinutes: minutes(item.created_at, run.created_at) };
  if (!await approvedTicket(github, item, now, { claiming: true })) return { number, stage: "held" };
  const { allow } = decideFactoryAdmission({ mode: "investigate", issue: String(number), publish: true, items });
  return { number, stage: allow ? "ready" : "conflict" };
}

export async function portfolioFlow(github, portfolio, items, outcomes, now = Date.now()) {
  const since = new Date(now - 7 * 86400000).toISOString();
  const runs = await history(github, factory, since);
  const checks = (await history(github, validation, since)).filter(controllerCheck);
  const deployments = await history(github, "deploy.yml", since);
  const native = await github.paginate(github.rest.actions.listWorkflowRuns, {
    ...repo, workflow_id: validation, created: `>=${since}`, event: "pull_request", per_page: 100
  });
  const queue = await withContracts(github, items);
  const tickets = [];
  for (const item of queue) tickets.push(await ticketStatus(github, item, queue, runs, checks, native, now));
  const changes = [];
  const published = new Set(items.filter((item) => item.user?.login === bot).map(publishedBy));
  for (const outcome of outcomes.filter((entry) => entry.outcome === "merged")) {
    const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: outcome.number });
    if (!pr.merged || pr.base.ref !== "main" || Date.parse(pr.merged_at) < Date.parse(since)) continue;
    const prior = outcomes.find((entry) => entry.replacement === pr.number);
    const proposal = prior && pr.user.login !== bot ? (await github.rest.pulls.get({ ...repo, pull_number: prior.number })).data : pr;
    const source = proposal.user.login === bot && runs.find((run) => run.id === publishedBy(proposal) && automaticOrigin(run, proposal, run.head_sha));
    if (source) published.add(source.id);
    changes.push(await deployedChange(github, pr, source, runs, portfolio.runs, deployments));
  }
  const checkpoints = [];
  let last;
  for (const run of portfolio.runs) {
    if (run.assignment || run.branch !== "main" || run.attempt !== 1 || Date.parse(run.createdAt) < Date.parse(since)) continue;
    const evidence = checks.filter((entry) => entry.display_title.startsWith(`Validate checkpoint ${run.id} at `));
    const stage = classifyResult(run, evidence);
    if (run.saved && !published.has(run.id)) checkpoints.push({ source: run.id, stage, ...(evidence[0] && { runId: evidence[0].id }) });
    if (!last && stage !== "not-started") {
      const change = changes.find((entry) => entry.source === run.id);
      last = { runId: run.id, stage: change?.stage ?? (published.has(run.id) ? "idle" : stage) };
    }
  }
  return { tickets, changes, checkpoints, duplicateCI: native.length < 1000 ? duplicateCI(native) : null, ...(last && { last }) };
}
