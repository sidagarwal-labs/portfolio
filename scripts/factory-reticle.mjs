import { publishedBudgetReady, repository } from "./factory-dashboard.mjs";
import { projectCatalog, projectItems, selectPilot } from "./factory-projects.mjs";
import { completedJobs } from "./factory-repair.mjs";

const controller = { owner: "sidagarwal-labs", repo: "portfolio" };
const upstream = { owner: "reticlehq", repo: "reticle" };
const bot = "github-actions[bot]";
const checks = "reticle-checks.yml";
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const owner = (user) => user?.type === "User" && user.login === controller.owner;

const invited = (issue) => issue.labels.some(({ name }) => ["help wanted", "good first issue"].includes(name));
const claim = /\b(?:assign (?:me|this to me)|claim(?:ing|ed)?|work(?:ing)? on (?:this|it)|take this|pick this up)\b/i;
const proposal = /\b(?:pull request|pr)\b/i;

function competingClaim(entry, assigner) {
  if (owner(entry.user)) return false;
  // Reticle's assigner often includes PR instructions in the handoff.
  const guidance = assigner && entry.user?.login === assigner.login;
  return claim.test(entry.body) || (!guidance && proposal.test(entry.body));
}

async function inspectIssue(github, issue) {
  const args = { ...upstream, issue_number: issue.number };
  if (!positive(issue.number) || issue.pull_request || issue.locked || issue.state !== "open" ||
      issue.labels.some(({ name }) => /^(blocked|duplicate|on hold|needs[ -]|security|fix proposed)/i.test(name)) ||
      issue.assignees.some((user) => !owner(user)) || competingClaim(issue)) {
    return { state: "held" };
  }
  const { data: events, headers } = await github.rest.issues.listEventsForTimeline({ ...args, per_page: 100 });
  const comments = events.filter((event) => event.event === "commented");
  if (headers.link?.includes('rel="next"') || comments.length !== issue.comments) return { state: "incomplete" };
  // Require both the current assignee and GitHub's latest assignment event.
  // No comment, self-assignment or app action can start a paid run.
  const assigned = issue.assignees.length === 1 && owner(issue.assignees[0]);
  const change = events.findLast((event) => ["assigned", "unassigned"].includes(event.event) && owner(event.assignee));
  if (assigned !== (change?.event === "assigned")) return { state: "incomplete" };
  const assignment = assigned ? change : null;
  if (assignment && (!positive(assignment.id) || assignment.actor?.type !== "User" || !assignment.actor.login ||
      owner(assignment.actor) || assignment.performed_via_github_app)) return { state: "held" };
  if (events.some((event) => event.event === "connected" || event.source?.issue?.pull_request) ||
      comments.some((entry) => competingClaim(entry, assignment?.actor))) {
    return { state: "held" };
  }
  const { data: matches } = await github.rest.search.issuesAndPullRequests({
    q: `repo:${upstream.owner}/${upstream.repo} is:pr is:open in:title,body "#${issue.number}"`, per_page: 1
  });
  if (matches.incomplete_results !== false || !Number.isSafeInteger(matches.total_count)) return { state: "incomplete" };
  if (matches.total_count !== 0) return { state: "held" };
  return assignment ? { state: "assigned", assignment: assignment.id } : { state: "unassigned" };
}

// Discovery is intentionally wider than authorization. Recent untriaged
// reports may be leads, but no upstream content becomes a paid work order.
export async function scoutReticle(github, candidate) {
  const { data } = await github.rest.issues.listForRepo({
    ...upstream, state: "open", sort: "created", direction: "desc", per_page: 100
  });
  const recent = data.filter((issue) => !issue.pull_request && issue.number !== candidate && !issue.assignees.length &&
    !/\b(auth\w*|security|credentials?|tokens?|cve|ghsa|vulnerabilit\w*)\b/i.test(issue.title)).slice(0, 5);
  const leads = [];
  let complete = true;
  for (const issue of recent) {
    const { state } = await inspectIssue(github, issue);
    if (state === "incomplete") complete = false;
    if (state === "unassigned") leads.push({ number: issue.number, invited: invited(issue) });
  }
  return { checked: recent.length, complete, leads };
}

async function runsFor(github, workflow, currentId) {
  const runs = await github.paginate(github.rest.actions.listWorkflowRuns, {
    ...controller, workflow_id: workflow, branch: "main", event: "workflow_dispatch", actor: bot, per_page: 100
  });
  if (runs.some((r) => !positive(r.id) || r.actor?.login !== bot || r.repository?.full_name !== repository ||
      r.head_repository?.full_name !== repository || r.path !== `.github/workflows/${workflow}` ||
      r.event !== "workflow_dispatch" || r.head_branch !== "main")) throw new Error("Invalid Reticle history.");
  return runs.filter((run) => run.id !== currentId).sort((a, b) => b.id - a.id);
}

function checkTitle(pin, source) {
  return source ? `Reticle validation ${source} at ${pin}` : `Reticle baseline at ${pin}`;
}

async function checked(github, run, step) {
  if (run.run_attempt !== 1 || run.conclusion !== "success") return false;
  const [job] = await completedJobs(github, run.id, ["verify"], run.head_sha);
  return job.steps.some((entry) => entry.name === step && entry.conclusion === "success");
}

// Both dispatch and the receiving workflow repeat this decision. Only the
// bounded status goes on the public dashboard, not assignment or comment text.
export async function planReticle(github, { now = Date.now(), currentId } = {}) {
  const catalog = await projectCatalog();
  const project = catalog.projects.find((item) => item.id === "reticle");
  const { candidate, ticket, baseline: revision } = project;
  const status = { ticket, candidate, checkedAt: new Date(now).toISOString() };
  const result = (state, request) => ({ status: { ...status, state }, request });
  if (project.paused) return result("paused");
  const items = projectItems(await github.paginate(github.rest.issues.listForRepo, {
    ...controller, state: "open", labels: "software-factory", per_page: 100
  }), project.id);
  if (items.length !== 1 || items[0].number !== ticket || !owner(items[0].user) || items[0].pull_request ||
      !items[0].labels.some(({ name }) => name === "factory-pilot-approved")) return result("paused");
  selectPilot({ catalog, projectId: project.id, issue: String(ticket), items });
  const fork = { owner: controller.owner, repo: upstream.repo };
  const { data: repo } = await github.rest.repos.get(fork);
  if (repo.full_name !== project.repository || repo.fork !== true || repo.private !== false || repo.archived !== false ||
      repo.default_branch !== "main" || repo.parent?.full_name !== project.upstream) return result("fork-changed");
  const { data: branch } = await github.rest.repos.getBranch({ ...fork, branch: "main" });
  if (branch.commit.sha !== revision) return result("fork-changed");
  const history = await runsFor(github, checks, currentId);
  const baseline = history.find((r) => r.display_title === checkTitle(revision));
  const check = (source) => ({ workflow_id: checks, inputs: { revision, source: source ? String(source) : "" } });
  if (!baseline) return result("pending", check());
  status.baselineRun = baseline.id;
  if (baseline.status !== "completed") {
    status.check = { id: baseline.id, status: baseline.status, createdAt: baseline.created_at };
    return result("checking");
  }
  if (!await checked(github, baseline, "Verify the pinned fork")) return result("baseline-failed");

  const { data: issue } = await github.rest.issues.get({ ...upstream, issue_number: candidate });
  if (issue.number !== candidate) return result("held");
  const target = await inspectIssue(github, issue);
  if (target.state !== "assigned") return result(target.state);
  const runs = await runsFor(github, project.workflow, currentId);
  // Pin the event at admission but spend at most once per issue and base,
  // even across later edits, removal and reassignment.
  const name = `Reticle repair for ${candidate} at ${revision}`;
  const run = runs.find((r) => r.display_title === name);
  if (!run) {
    if (runs.some((r) => r.status !== "completed")) return result("busy");
    return result("assigned", {
      workflow_id: project.workflow, inputs: { revision, candidate: String(candidate), assignment: String(target.assignment) }
    });
  }
  status.runId = run.id;
  if (run.status !== "completed") return result("building");
  if (run.conclusion !== "success" || run.run_attempt !== 1) return result("build-failed");
  const [agent] = await completedJobs(github, run.id, ["agent", "queue", "detection", "safe_outputs", "conclusion"], run.head_sha);
  if (!agent.steps.some((s) => s.name === "Retain reviewed fork patch" && s.conclusion === "success")) return result("build-failed");
  const proof = history.find((entry) => entry.display_title === checkTitle(revision, run.id));
  if (!proof) return result("submitted", check(run.id));
  status.validationRun = proof.id;
  if (proof.status !== "completed") {
    status.check = { id: proof.id, status: proof.status, createdAt: proof.created_at };
    return result("validating");
  }
  return result(await checked(github, proof, "Verify the staged correction") ? "review" : "validation-failed");
}

export async function reticleSnapshot(github) {
  const { status } = await planReticle(github);
  if (status.state !== "paused") status.discovery = await scoutReticle(github, status.candidate);
  return status;
}

export async function reconcileReticle(github, context, now = Date.now()) {
  if (!["workflow_dispatch", "workflow_run"].includes(context.eventName)) return "Reticle: not a controller cycle.";
  const { status, request } = await planReticle(github, { now });
  if (!request) return `Reticle: ${status.state}.`;
  if (request.workflow_id !== checks && !await publishedBudgetReady(github, now)) return "Reticle: waiting for shared budget clearance.";
  await github.rest.actions.createWorkflowDispatch({ ...controller, ...request, ref: "main" });
  return `Reticle: dispatched ${request.workflow_id} from ${status.state}.`;
}

export async function verifyReticleDispatch(github, context, workflow, now = Date.now()) {
  const { inputs } = context.payload;
  if (context.actor !== bot || context.eventName !== "workflow_dispatch" || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !positive(context.runId)) throw new Error("Not a trusted Reticle dispatch.");
  const { request } = await planReticle(github, { now, currentId: context.runId });
  if (!request || request.workflow_id !== workflow || Object.entries(request.inputs).some(([key, value]) => (inputs[key] ?? "") !== value)) {
    throw new Error("Reticle assignment, baseline or eligibility changed, or this request was already used.");
  }
}
