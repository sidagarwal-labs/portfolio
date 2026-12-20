import { createHash } from "node:crypto";
import { publishedBudgetReady, repository } from "./factory-dashboard.mjs";
import { projectCatalog, projectItems, selectPilot } from "./factory-projects.mjs";
import { completedJobs } from "./factory-repair.mjs";
import { compactLimits } from "./factory-quality-gate.mjs";
import { reticleRole } from "./factory-workspace.mjs";

const controller = { owner: "sidagarwal-labs", repo: "portfolio" };
const upstream = { owner: "reticlehq", repo: "reticle" };
const fork = { owner: controller.owner, repo: upstream.repo };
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
  if (!assignment) return { state: "unassigned" };
  if (!issue.title || typeof issue.body !== "string" || comments.some((comment) =>
    !positive(comment.id) || typeof comment.body !== "string" || !comment.user?.login || !Date.parse(comment.updated_at))) {
    return { state: "incomplete" };
  }
  // Only the assigned issue enters the sandbox. No comment is an instruction
  // or a grant of authority, and a partial conversation is not a valid brief.
  const brief = {
    number: issue.number, title: issue.title, body: issue.body, assignment: assignment.id,
    comments: comments.map((c) => ({
      id: c.id, updated: c.updated_at, body: c.body,
      role: c.user.login === assignment.actor.login ? "assigner" : owner(c.user) ? "contributor" : "participant"
    }))
  };
  const encoded = JSON.stringify(brief);
  if (Buffer.byteLength(encoded) > 24 * 1024) return { state: "incomplete" };
  return { state: "assigned", assignment: assignment.id, brief, feedback: createHash("sha256").update(encoded).digest("hex") };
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

async function unchangedRules(github, revision) {
  for (const path of ["CONTRIBUTING.md", "AGENTS.md"]) {
    const { data: pinned } = await github.rest.repos.getContent({ ...fork, path, ref: revision });
    const { data: current } = await github.rest.repos.getContent({ ...upstream, path, ref: "main" });
    if (pinned.type !== "file" || !pinned.sha || current.type !== "file" || current.sha !== pinned.sha) return false;
  }
  return true;
}

async function retainedCandidate(github, run) {
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...controller, run_id: run.id, per_page: 100 });
  if (data.total_count !== data.artifacts.length) throw new Error("Incomplete Reticle artifact history.");
  const artifacts = data.artifacts.filter((artifact) => artifact.name.startsWith("reticle-candidate-"));
  if (artifacts.length !== 1 || artifacts[0].expired !== false) return null;
  const match = /^reticle-candidate-([a-f0-9]{64})-([a-f0-9]{40})$/.exec(artifacts[0].name);
  return match && { artifact: match[0], digest: match[1], tree: match[2] };
}

async function ownerSignoff(github, ticket, validation, digest, now) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...controller, issue_number: ticket, per_page: 100 });
  const comment = comments.findLast((entry) => owner(entry.user));
  if (!comment || !positive(comment.id) || !positive(comment.user.id) || comment.author_association !== "OWNER" ||
      comment.performed_via_github_app || comment.created_at !== comment.updated_at) return null;
  const created = Date.parse(comment.created_at);
  if (!(created > Date.parse(validation.updated_at) && created <= now && now - created <= 24 * 3_600_000)) return null;
  const [order, trailer, ...extra] = comment.body.trim().split(/\r?\n/);
  if (extra.length || order !== `/factory publish-reticle ${validation.id} ${digest}`) return null;
  const match = /^Signed-off-by: ([^<>\x00-\x1f]{1,100}) <([^<>\s]+)>$/.exec(trailer);
  if (!match || match[1] !== match[1].trim() || match[2] !== `${comment.user.id}+${controller.owner}@users.noreply.github.com`) return null;
  return { id: comment.id, userId: comment.user.id, trailer, author: { name: match[1], email: match[2] } };
}

async function forkBase(github, project) {
  const { data: repo } = await github.rest.repos.get(fork);
  if (repo.full_name !== project.repository || repo.fork !== true || repo.private !== false || repo.archived !== false ||
      repo.default_branch !== "main" || repo.parent?.full_name !== project.upstream) return null;
  const { data: branch } = await github.rest.repos.getBranch({ ...fork, branch: "main" });
  return branch.commit.sha === project.baseline ? branch.commit : null;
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
  if (!await forkBase(github, project)) return result("fork-changed");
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
  if (!await unchangedRules(github, revision)) return result("rules-changed");
  status.commentCount = target.brief.comments.length;
  const runs = await runsFor(github, project.workflow, currentId);
  // Pin the event at admission but spend at most once per issue and base,
  // even across later edits, removal and reassignment.
  const name = `Reticle repair for ${candidate} at ${revision}`;
  const matching = runs.filter((r) => r.display_title === name || r.display_title.startsWith(`${name} / `));
  if (matching.length > 1) return result("held");
  const [run] = matching;
  if (!run) {
    if (runs.some((r) => r.status !== "completed")) return result("busy");
    return { ...result("assigned", {
      workflow_id: project.workflow, inputs: { revision, candidate: String(candidate), assignment: String(target.assignment), feedback: target.feedback }
    }), brief: target.brief };
  }
  status.runId = run.id;
  if (run.display_title !== `${name} / ${target.feedback}`) return result("feedback-changed");
  if (run.status !== "completed") return result("building");
  if (run.conclusion !== "success" || run.run_attempt !== 1) return result("build-failed");
  const [agent] = await completedJobs(github, run.id, ["agent", "queue", "detection", "safe_outputs", "conclusion"], run.head_sha);
  if (!agent.steps.some((s) => s.name === "Retain reviewed fork patch" && s.conclusion === "success")) return result("build-failed");
  const proof = history.find((entry) => entry.display_title === checkTitle(revision, run.id));
  if (proof) status.validationRun = proof.id;
  if (proof && proof.status !== "completed") {
    status.check = { id: proof.id, status: proof.status, createdAt: proof.created_at };
    return result("validating");
  }
  if (proof && !await checked(github, proof, "Verify the staged correction")) return result("validation-failed");
  const push = proof && history.find((entry) => entry.display_title === `Reticle fork push ${proof.id} at ${revision}`);
  if (push) {
    status.publicationRun = push.id;
    if (push.status !== "completed") {
      status.check = { id: push.id, status: push.status, createdAt: push.created_at };
      return result("publishing");
    }
    if (push.run_attempt !== 1 || push.conclusion !== "success") return result("publish-failed");
    const [job] = await completedJobs(github, push.id, ["publish"], push.head_sha);
    return result(job.steps.some((step) => step.name === "Create the signed-off fork branch" &&
      step.conclusion === "success") ? "published" : "publish-failed");
  }
  const retained = await retainedCandidate(github, run);
  if (!retained) return result("held");
  const request = check(run.id);
  request.inputs.artifact = retained.artifact;
  if (!proof) return result("submitted", request);
  status.digest = retained.digest;
  const signoff = await ownerSignoff(github, ticket, proof, retained.digest, now);
  if (!signoff) return result("review");
  request.inputs.validation = String(proof.id);
  request.inputs.approval = String(signoff.id);
  return { ...result("fork-ready", request), publication: {
    revision, candidate, validation: proof.id, tree: retained.tree, digest: retained.digest, signoff
  } };
}

export async function reticleSnapshot(github) {
  const { status } = await planReticle(github);
  if (status.state !== "paused") status.discovery = await scoutReticle(github, status.candidate);
  return status;
}

export async function reconcileReticle(github, context, now = Date.now(), forkEnabled = false) {
  if (!["workflow_dispatch", "workflow_run"].includes(context.eventName)) return "Reticle: not a controller cycle.";
  const { status, request } = await planReticle(github, { now });
  if (!request) return `Reticle: ${status.state}.`;
  if (process.env.FACTORY_COORDINATED === "true" && request.workflow_id === "reticle-factory.lock.yml") {
    return "Reticle: paid work goes through the shared scheduler.";
  }
  if (request.inputs.approval && (!forkEnabled || context.actor !== bot || context.eventName !== "workflow_dispatch")) {
    return "Reticle: signed off; waiting for the configured fork publisher on the automatic heartbeat.";
  }
  if (request.workflow_id !== checks && !await publishedBudgetReady(github, now, { project: "reticle" })) return "Reticle: waiting for shared budget clearance.";
  await github.rest.actions.createWorkflowDispatch({ ...controller, ...request, ref: "main" });
  return `Reticle: dispatched ${request.workflow_id} from ${status.state}.`;
}

export async function verifyReticleDispatch(github, context, workflow, now = Date.now()) {
  const { inputs } = context.payload;
  if (context.actor !== bot || context.eventName !== "workflow_dispatch" || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !positive(context.runId)) throw new Error("Not a trusted Reticle dispatch.");
  const { request, brief, publication } = await planReticle(github, { now, currentId: context.runId });
  if (!request || request.workflow_id !== workflow || Object.entries(request.inputs).some(([key, value]) => (inputs[key] ?? "") !== value) ||
      Object.entries(inputs).some(([key, value]) => value && request.inputs[key] !== value)) {
    throw new Error("Reticle assignment, baseline or eligibility changed, or this request was already used.");
  }
  return { brief, publication };
}

// Called on a fresh runner with only the owned fork's credential. The author
// supplied the exact DCO trailer after reviewing this particular validation.
export async function publishReticleFork(github, order, files) {
  const project = (await projectCatalog()).projects.find((entry) => entry.id === "reticle");
  const { candidate, revision, signoff, validation, tree } = order;
  const { data: user } = await github.rest.users.getAuthenticated();
  if (project.paused || !owner(user) || user.id !== signoff.userId || !positive(validation) ||
      revision !== project.baseline || candidate !== project.candidate || !/^[a-f0-9]{40}$/.test(tree) ||
      signoff.author.email !== `${user.id}+${user.login}@users.noreply.github.com` ||
      signoff.trailer !== `Signed-off-by: ${signoff.author.name} <${signoff.author.email}>`) {
    throw new Error("Unexpected Reticle publisher, sign-off or work order.");
  }
  const base = await forkBase(github, project);
  const baseTree = base?.commit?.tree?.sha;
  if (!baseTree || !Array.isArray(files) || !files.length || files.length > compactLimits.files ||
      files.some((file) => !reticleRole(file.path) || !/^[0-9a-f]{40}$/.test(file.sha))) {
    throw new Error("Reticle fork pin or file scope changed.");
  }
  const ref = `refs/heads/factory/reticle-${candidate}-${validation}`;
  const { data: refs } = await github.rest.git.listMatchingRefs({ ...fork, ref: ref.slice(5) });
  if (refs.length) throw new Error("Refusing to update an existing Reticle branch.");
  const entries = [];
  for (const file of files) {
    const { data } = await github.rest.git.createBlob({ ...fork, content: file.content, encoding: "base64" });
    if (data.sha !== file.sha) throw new Error("Reticle blob differs from the verified file.");
    entries.push({ path: file.path, sha: data.sha, type: "blob", mode: "100644" });
  }
  const { data: recreated } = await github.rest.git.createTree({ ...fork, base_tree: baseTree, tree: entries });
  if (recreated.sha !== tree) throw new Error("Reticle tree differs from the independently checked patch.");
  const message = "fix(browser): check live form control values\n\n" +
    `AI-assisted change. Verified by Portfolio run ${validation}.\n\n${signoff.trailer}\n` +
    "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>";
  const { data: commit } = await github.rest.git.createCommit({
    ...fork, parents: [revision], tree, author: signoff.author, message
  });
  if (commit.parents.length !== 1 || commit.parents[0].sha !== revision || commit.tree.sha !== tree ||
      commit.message !== message || !/^[0-9a-f]{40}$/.test(commit.sha) || !await forkBase(github, project)) {
    throw new Error("Reticle commit or fork changed; no branch created.");
  }
  const { data: result } = await github.rest.git.createRef({ ...fork, ref, sha: commit.sha });
  if (result.ref !== ref || result.object.sha !== commit.sha) throw new Error("Reticle branch creation was not confirmed.");
  return commit.sha;
}
