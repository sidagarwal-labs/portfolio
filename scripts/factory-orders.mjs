import { createHash } from "node:crypto";
import { projectItems } from "./factory-projects.mjs";
import { trialContract, verifyTrialRun } from "./factory-trial.mjs";
import { decideFactoryAdmission, fileContract, OrderHold, portfolioConflicts, portfolioRoute, requestedScope, ticketScopes, verifyContract } from "./factory-quality-gate.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const workflow = "portfolio-factory.lock.yml";
const hour = 3_600_000;
export const orderWindowMs = 6 * 24 * hour;
const positive = (n) => Number.isSafeInteger(n) && n > 0;

export async function portfolioQueue(github) {
  return projectItems(await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "open", labels: "software-factory", per_page: 100
  }), "portfolio");
}

export async function withContracts(github, items) {
  const result = [];
  for (const item of items) {
    if (!item.pull_request) {
      result.push(item);
      continue;
    }
    const changes = await github.paginate(github.rest.pulls.listFiles, { ...repo, pull_number: item.number, per_page: 100 });
    if (!changes.length || changes.length >= 3000 || changes.some((entry) => !entry.filename)) throw new Error("Incomplete PR file coverage.");
    const files = changes.flatMap(({ filename, previous_filename }) => previous_filename ? [filename, previous_filename] : [filename]);
    result.push({ ...item, files, contracts: [...new Set(files.map(fileContract).filter(Boolean))] });
  }
  return result;
}

// The immutable Actions run ID is the attempt. A title identifies the request,
// not its authority: repeat the owner/event and content checks at every gate.
export function ticketForRun(run) {
  const match = /^Portfolio order (([1-9]\d*)-([a-z]+)-[a-f0-9]{64})(?: (peer|resume) ([1-9]\d*))?$/.exec(run.display_title);
  if (!match || !ticketScopes.includes(match[3]) || !positive(Number(match[2])) || !positive(run.id) ||
      (match[5] && !positive(Number(match[5]))) || run.path !== `.github/workflows/${workflow}` ||
      run.event !== "workflow_dispatch" || run.actor?.login !== bot || run.head_branch !== "main" ||
      run.repository?.full_name !== "sidagarwal-labs/portfolio" || run.head_repository?.full_name !== run.repository.full_name) return null;
  return { number: Number(match[2]), scope: match[3], key: match[1], peer: match[4] === "peer" ? Number(match[5]) : 0,
    ...(match[4] === "resume" && { resume: Number(match[5]) }), runId: run.id,
    expiresAt: Date.parse(run.created_at) + 90 * 60_000 };
}

export const orderInput = (ticket) => ticket.handoff ? `${ticket.key} resume ${ticket.handoff.source}` : ticket.key;

const ownerApproval = (event) => event?.event === "labeled" && event.label?.name === "factory-ready" &&
  event.actor?.login === repo.owner && event.actor.type === "User" && positive(event.id);

function orderKey(item, scope, event) {
  const digest = createHash("sha256").update(JSON.stringify([item.number, event.id, item.title, item.body])).digest("hex");
  return `${item.number}-${scope}-${digest}`;
}

export function historicalApprovals(item, scope, events) {
  return new Map(events.filter(ownerApproval).map((event) => [orderKey(item, scope, event), event]));
}

// Reporting only. Reporter and UI orders share a file boundary and title
// format. Match the original digest, not the issue's current queue state.
export async function stagedReporterRuns(github, items, runs) {
  const contracts = new Map();
  const staged = new Set();
  for (const run of runs) {
    const order = ticketForRun(run);
    if (order?.scope !== "factory" || run.run_attempt !== 1) continue;
    if (!contracts.has(order.number)) {
      const ref = { ...repo, issue_number: order.number };
      const item = items.find((i) => i.number === order.number) ?? (await github.rest.issues.get(ref)).data;
      const scope = requestedScope(item);
      if (item.number !== order.number || item.pull_request || item.user?.login !== repo.owner ||
          item.author_association !== "OWNER" || !["factory", "research-reporter"].includes(scope)) {
        throw new Error("Unverified historical Factory order.");
      }
      const events = await github.paginate(github.rest.issues.listEvents, { ...ref, per_page: 100 });
      contracts.set(order.number, { scope, keys: historicalApprovals(item, order.scope, events) });
    }
    const { scope, keys } = contracts.get(order.number);
    if (!(Date.parse(keys.get(order.key)?.created_at) <= Date.parse(run.created_at))) throw new Error("Historical Factory order digest changed.");
    if (scope === "research-reporter") staged.add(run.id);
  }
  return staged;
}

export async function approvedTicket(github, item, now, { claiming = false } = {}) {
  const route = item && portfolioRoute(item);
  if (route?.state !== "ready") return null;
  const events = await github.paginate(github.rest.issues.listEvents, { ...repo, issue_number: item.number, per_page: 100 });
  const last = events.filter((event) => ["labeled", "unlabeled"].includes(event.event) && event.label?.name === "factory-ready").at(-1);
  if (!ownerApproval(last)) return null;
  const approved = Date.parse(last.created_at);
  if (!Number.isFinite(approved) || approved > now || (claiming && (now - approved >= orderWindowMs ||
      Date.parse(item.updated_at) !== approved))) return null;
  const contract = route.trial && trialContract(item);
  if (route.trial && !contract) return null;
  return { number: item.number, scope: route.scope, key: orderKey(item, route.scope, last),
    ...(route.reporter && { reporter: true }), ...(contract && { contract }) };
}

async function orderJobs(github, run) {
  const { data } = await github.rest.actions.listJobsForWorkflowRun({ ...repo, run_id: run.id, filter: "latest", per_page: 100 });
  if (data.jobs.length !== data.total_count || new Set(data.jobs.map((j) => j.name)).size !== data.jobs.length ||
      data.jobs.some((j) => j.run_id !== run.id || j.head_sha !== run.head_sha || j.run_attempt !== 1 || j.status !== "completed")) {
    console.warn(`Incomplete job evidence for order run ${run.id}; holding its handoff.`);
    return null;
  }
  return (name, conclusion = "success") => data.jobs.find((j) => j.name === name && j.conclusion === conclusion);
}

function confirmed(job, name, conclusion = "success") {
  const matches = job?.steps?.filter((step) => step.name === name);
  const [step] = matches ?? [];
  return matches?.length === 1 && step.status === "completed" && step.conclusion === conclusion ? step : null;
}

// This only selects a read-only preflight. The queue must independently
// verify the writer operations and detector before the paid step can run.
export async function orderHandoff(github, ticket, run, now) {
  if (process.env.FACTORY_ORDER_HANDOFFS !== "true" || !ticket || ticket.contract || ticket.reporter || !run) return null;
  const original = ticketForRun(run);
  if (original?.key !== ticket.key || original.peer || original.resume || run.run_attempt !== 1 ||
      run.triggering_actor?.login !== bot || run.status !== "completed" || run.conclusion !== "failure" ||
      !/^[a-f0-9]{40}$/.test(run.head_sha) || !(Date.parse(run.updated_at) <= Math.min(original.expiresAt, now))) return null;
  const job = await orderJobs(github, run);
  if (!job) return null;
  const queue = job("queue"), agent = job("agent"), end = job("conclusion", "failure");
  const cli = confirmed(agent, "Execute GitHub Copilot CLI");
  if (!confirmed(queue, "Check the factory backlog") || !confirmed(queue, "Enforce shared paid admission") ||
      !confirmed(queue, "Confirm funded room portfolio") || !confirmed(queue, "Confirm paired reservation", "skipped") ||
      !cli || !(Date.parse(cli.started_at) >= Date.parse(run.created_at) && Date.parse(cli.completed_at) <= Date.parse(run.updated_at) &&
        Date.parse(cli.completed_at) - Date.parse(cli.started_at) >= 35 * 60_000) ||
      !confirmed(agent, "Redact secrets in logs") || !confirmed(agent, "Separate approved and unreviewed work before teardown") ||
      !["Record explicit no-op", "Preserve approved candidate", "Preserve unreviewed candidate", "Preserve rejected candidate"]
        .every((name) => confirmed(agent, name, "skipped")) ||
      !confirmed(job("detection"), "Conclude threat detection") || !confirmed(job("safe_outputs"), "Process Safe Outputs") ||
      !confirmed(end, "Record incomplete") || !confirmed(end, "Handle agent failure", "failure") ||
      end.steps.some((s) => s.conclusion === "failure" && s.name !== "Handle agent failure")) return null;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
  if (data.artifacts.length !== data.total_count || data.artifacts.some((a) => /^(factory-|portfolio-return-input)/.test(a.name))) return null;
  const artifacts = {};
  for (const name of ["agent", "usage", "safe-outputs-items"]) {
    const matches = data.artifacts.filter((a) => a.name === name);
    const [a] = matches;
    if (matches.length !== 1 || !positive(a.id) || a.expired !== false || !(Date.parse(a.expires_at) > now) ||
        a.workflow_run?.id !== run.id || a.workflow_run?.head_sha !== run.head_sha || a.workflow_run?.head_branch !== "main" ||
        !/^sha256:[a-f0-9]{64}$/.test(a.digest)) return null;
    artifacts[name] = { id: a.id, digest: a.digest };
  }
  return { source: run.id, base: run.head_sha, order: ticket.key, scope: ticket.scope, artifacts };
}

export async function availableTickets(github, items, runs, now, { currentId, trialNumber, allowHandoff = false } = {}) {
  const prior = runs.filter((run) => !currentId || run.id < currentId);
  const claimed = prior
    .map((run) => ({ claim: ticketForRun(run), finished: run.status === "completed" }))
    .filter(({ claim, finished }) => claim && (!finished || items.some((item) => item.number === claim.number)))
    .map(({ claim }) => claim);
  const ready = [];
  for (const item of [...items].sort((a, b) => a.number - b.number)) {
    const ticket = await approvedTicket(github, item, now, { claiming: true });
    if (!ticket || (ticket.contract && ticket.number !== trialNumber) || claimed.some((claim) => claim.key !== ticket.key &&
        claim.expiresAt > now && (claim.scope === ticket.scope || claim.number === ticket.number))) continue;
    if (!decideFactoryAdmission({ mode: "investigate", issue: String(item.number), publish: true, items }).allow) continue;
    const attempts = claimed.filter((claim) => claim.key === ticket.key);
    if (!attempts.length) {
      ready.push(ticket);
      continue;
    }
    const sources = attempts.map((claim) => prior.find((run) => run.id === claim.runId));
    // Any edit, label or comment after the first claim needs a fresh approval.
    if (sources.some((run) => !(Date.parse(run.created_at) >= Date.parse(item.updated_at)))) continue;
    if (allowHandoff && attempts.length === 1) {
      const handoff = await orderHandoff(github, ticket, sources[0], now);
      if (handoff) {
        ready.push({ ...ticket, handoff });
        continue;
      }
    }
    // Repair imports this module; load it lazily to keep the cycle out of startup.
    // A case trial is single-attempt by contract, and a reporter is supervised.
    if (ticket.contract || ticket.reporter) continue;
    const { paidRetry } = await import("./factory-repair.mjs");
    if (await paidRetry(github, sources, now)) ready.push({ ...ticket, retry: attempts.length });
  }
  return ready;
}

export function checkLease(run, ticket, now, peer = 0) {
  const claim = ticketForRun(run);
  if (!claim || !ticket || claim.key !== ticket.key || claim.resume !== ticket.handoff?.source || claim.peer !== peer || run.run_attempt !== 1 ||
      run.status !== "in_progress" || !(claim.expiresAt > now && Date.parse(run.created_at) <= now)) {
    throw new Error("Expired or unverified Portfolio lease.");
  }
  return claim;
}

export async function verifyTicket(github, run, items, now = Date.now()) {
  const order = ticketForRun(run);
  if (!order) {
    if (run.display_title?.startsWith("Portfolio order ")) throw new Error("Invalid Portfolio order origin.");
    return null;
  }
  const current = await approvedTicket(github, items.find((item) => item.number === order.number), now);
  if (current?.key !== order.key || run.run_attempt !== 1 || !(Date.parse(run.updated_at) <= order.expiresAt)) {
    throw new OrderHold("Portfolio ticket approval, scope, lease or hold changed.");
  }
  if (order.resume) {
    const { data: source } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: order.resume });
    const handoff = await orderHandoff(github, current, source, now);
    const job = await orderJobs(github, run);
    if (!job || !handoff || handoff.source !== order.resume || order.resume >= run.id || run.triggering_actor?.login !== bot ||
        !(Date.parse(source.updated_at) <= Date.parse(run.created_at)) ||
        !confirmed(job("queue"), "Enforce shared paid admission") ||
        !confirmed(job("queue"), "Transfer only the verified candidate to the isolated agent job") ||
        !confirmed(job("agent"), "Restore isolated order drafts")) {
      throw new OrderHold("Unverified order handoff.");
    }
    return { ...current, handoff };
  }
  if (current.contract) await verifyTrialRun(github, current, run);
  return current;
}

export async function verifyProposalScope(github, run, pr, parent, queue) {
  const items = queue ?? await portfolioQueue(github);
  const ticket = parent?.ticket ?? await verifyTicket(github, run, items);
  if (ticket?.reporter) throw new OrderHold("The research reporter is staged for supervision only.");
  const held = items.filter((item) => item.number !== pr.number && !parent?.branches?.some((prior) => prior.number === item.number) &&
    item.number !== parent?.number &&
    !(ticket && portfolioRoute(item).state === "ready" && portfolioRoute(item).scope === ticket.scope));
  const contracts = await withContracts(github, held);
  const bounds = { ...portfolioConflicts(contracts), scope: ticket?.scope };
  if (bounds.scope || bounds.occupied.length || bounds.exclude.length) {
    const [proposal] = await withContracts(github, [{ number: pr.number, pull_request: true }]);
    verifyContract(proposal.files, bounds);
  }
  if (ticket && !new RegExp(`^Closes #${ticket.number}\\s*$`, "m").test(pr.body)) {
    throw new OrderHold("A ticket proposal must close its exact work order.");
  }
  return ticket;
}

export async function publicationBase(github, head, source, current) {
  if (source === current) return source;
  const { data: commit } = await github.rest.git.getCommit({ ...repo, commit_sha: head });
  if (commit.sha !== head || commit.parents.length !== 1) throw new OrderHold("Unexpected publication parent.");
  const parent = commit.parents[0].sha;
  for (const [base, tip] of [[source, parent], [parent, current]]) {
    if (base === tip) continue;
    const { data } = await github.rest.repos.compareCommits({ ...repo, base, head: tip, per_page: 1 });
    if (data.status !== "ahead" || data.merge_base_commit?.sha !== base) throw new OrderHold("Publication is not on the current main history.");
  }
  return parent;
}
