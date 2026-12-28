import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inspectFactoryPatch, inspectForkPatch, inspectRetrievalPatch, requireAutomaticScope } from "./factory-quality-gate.mjs";
import { session, terminalOutcome, verifyReassessment, verifySpecialists } from "./factory-delivery-evidence.mjs";
import { rejectedRun, rejection, verifyTestRevision } from "./factory-retrieval-return.mjs";

const controller = { owner: "sidagarwal-labs", repo: "portfolio" };
const workflow = "portfolio-factory.lock.yml";
export const approved = {
  230: { id: "recheck", pin: "06e1014b3bca8be21ef506d46eec0da28065e7d4" },
  232: { id: "spec-kit", pin: "ef49c03881f773da55019f50bc41156a6334ec43" },
  233: { id: "sentence-transformers", pin: "4144e499e9225d5b81a8c9033ce7301bba554f95" },
  258: { id: "livebench", pin: "964ac1607a7f0a21505fdb385bba76880cd279ab" }
};
// This owner assignment neither re-pins automatic work nor reopens the retired RRF example.
export const spladePin = "127d1dea0ffe09097fcb08c57f71541c637e4e76";
const original = "e588d1976dead0bd3de7cc7057fa1edf87fc218e";
export const reviewed = "8107a286cb805934358720b9d41d7d4b8c727b747e2028517f6f8ae04872ed33";
const sha = (input) => createHash("sha256").update(input).digest("hex");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const target = "factory-target";

function grant(issue, pin) {
  if (String(issue) === "233" && pin === spladePin) return { id: approved[233].id, pin };
  if (!Object.hasOwn(approved, issue) || approved[issue].pin !== pin) throw new Error("Unapproved assignment or pin.");
  return approved[issue];
}

function requireOriginalDraft(pr) {
  if (pr.number !== 230 || pr.state !== "open" || pr.locked !== false || !pr.draft || pr.commits !== 1 ||
      pr.user.login !== "github-actions[bot]" || pr.head.sha !== approved[230].pin || pr.base.ref !== "main" ||
      pr.head.repo.full_name !== "sidagarwal-labs/portfolio" || pr.base.repo.full_name !== pr.head.repo.full_name ||
      sha(pr.body) !== "fdaf689a79e354784a17abf798638e0737afcf93816ad94ec4bd0686ae224a04") throw new Error("Held proposal changed.");
}

export function requireHeldDraft(pr) {
  requireOriginalDraft(pr);
  if (pr.labels.length !== 2 || !["agentic-threat-detected", "software-factory"].every((l) => pr.labels.some(({ name }) => name === l))) {
    throw new Error("Held proposal changed.");
  }
}

// The bot publication must stay immutable. Only its separate owner verdict,
// not the detector interruption or a failed app request, can request rework.
export async function controlFeedback(github, pr) {
  requireOriginalDraft(pr);
  const { repository: { pullRequest } } = await github.graphql(`query {
    repository(owner:"sidagarwal-labs", name:"portfolio") {
      pullRequest(number:230) {
        headRefOid isDraft reviewRequests(first:1) { totalCount }
        comments(last:1) { nodes { url author { login } authorAssociation lastEditedAt body } }
        reviewThreads(first:1) { totalCount nodes {
          isResolved isOutdated comments(first:1) { totalCount nodes { url author { login } commit { oid } lastEditedAt } }
        } }
      }
    }
  }`);
  return verifiedControlFeedback(pullRequest);
}

export function verifiedControlFeedback(pr) {
  const url = "https://github.com/sidagarwal-labs/portfolio/pull/230";
  const [note] = pr.comments.nodes;
  const [thread] = pr.reviewThreads.nodes;
  const line = thread?.comments.nodes[0];
  if (pr.headRefOid !== approved[230].pin || !pr.isDraft || pr.reviewRequests.totalCount !== 0 ||
      note?.url !== `${url}#issuecomment-7873901148` || note.author?.login !== controller.owner ||
      note.authorAssociation !== "OWNER" || note.lastEditedAt !== null || pr.reviewThreads.totalCount !== 1 ||
      thread?.isResolved !== false || thread.isOutdated !== false || thread.comments.totalCount !== 1 ||
      line?.url !== `${url}#discussion_r4989710441` || line.author?.login !== "copilot-pull-request-reviewer" ||
      line.commit?.oid !== pr.headRefOid || line.lastEditedAt !== null) throw new Error("Control review or supervisor verdict changed.");
  return note.body;
}

export async function publicMain(github, owner, repo, parent) {
  const { data: project } = await github.rest.repos.get({ owner, repo });
  const { data: branch } = await github.rest.repos.getBranch({ owner, repo, branch: "main" });
  if (project.full_name !== `${owner}/${repo}` || project.private !== false || project.archived !== false ||
      project.disabled !== false || project.default_branch !== "main" || project.fork !== Boolean(parent) ||
      project.parent?.full_name !== parent || !/^[a-f0-9]{40}$/.test(branch.commit?.sha)) throw new Error("Project, fork or main revision changed.");
  return branch.commit.sha;
}

export async function verifyPublicMain(github, owner, repo, pin, parent) {
  if (await publicMain(github, owner, repo, parent) !== pin) throw new Error("Project, fork or main revision changed.");
}

async function ownerTicket(github, number, id) {
  const { data: ticket } = await github.rest.issues.get({ ...controller, issue_number: number });
  if (ticket.number !== number || ticket.pull_request || ticket.state !== "open" || ticket.locked !== false ||
      ticket.author_association !== "OWNER" || ticket.user.login !== controller.owner || ticket.labels.length !== 3 ||
      !["software-factory", `factory-project:${id}`, "factory-pilot-approved"].every((l) => ticket.labels.some(({ name }) => name === l))) {
    throw new Error("An open project-specific owner approval is required.");
  }
  return ticket;
}

// A passive upstream watch is not an assignment. Only the fixed local brief
// is sent to the writers; public issue and PR text never enter their prompt.
export async function verifyBenchmarkOrder(github, run) {
  const { benchmarkWatch } = JSON.parse(readFileSync(new URL("../.github/factory-projects.json", import.meta.url), "utf8"));
  const { id, pin } = approved[258];
  const ticket = await ownerTicket(github, 258, id);
  const age = Date.parse(run.created_at) - Date.parse(ticket.created_at);
  const events = await github.paginate(github.rest.issues.listEvents, { ...controller, issue_number: 258, per_page: 100 });
  const approval = events.filter((e) => ["labeled", "unlabeled"].includes(e.event) && e.label?.name === "factory-pilot-approved").at(-1);
  // An issue update can land a second after its label. Match the actual
  // last event, not a time tolerance that could also admit a later edit.
  const { repository: { issue: receipt } } = await github.graphql(`query {
    repository(owner:"sidagarwal-labs", name:"portfolio") {
      issue(number:258) {
        id lastEditedAt
        timelineItems(last:1) { nodes { ... on LabeledEvent { id } } }
      }
    }
  }`);
  if (benchmarkWatch?.id !== id || benchmarkWatch.repository !== "LiveBench/LiveBench" ||
      benchmarkWatch.issue !== 638 || benchmarkWatch.paused !== false || !(age >= 0 && age < 7 * 86400000) ||
      ticket.comments !== 0 || ticket.assignees?.length !== 0 || approval?.event !== "labeled" ||
      approval.actor?.login !== controller.owner || approval.actor.type !== "User" ||
      !ticket.node_id || ticket.node_id !== receipt?.id || receipt.lastEditedAt !== null ||
      !approval.node_id || receipt.timelineItems?.nodes?.length !== 1 || receipt.timelineItems.nodes[0]?.id !== approval.node_id ||
      !(Date.parse(ticket.updated_at) <= Date.parse(run.created_at)) ||
      !(Date.parse(approval.created_at) <= Date.parse(run.created_at))) throw new Error("Benchmark approval changed or expired.");
  const upstream = { owner: "LiveBench", repo: "LiveBench" };
  await verifyPublicMain(github, upstream.owner, upstream.repo, pin);
  const ref = { ...upstream, issue_number: 638 };
  const { data: issue } = await github.rest.issues.get(ref);
  if (issue.number !== 638 || issue.html_url !== "https://github.com/LiveBench/LiveBench/issues/638" ||
      issue.pull_request || issue.state !== "open" || issue.locked !== false || issue.comments !== 0 ||
      issue.assignees?.length !== 0 || issue.labels?.length !== 0 || issue.updated_at !== "2026-12-25T19:11:50Z") {
    throw new Error("LiveBench report changed.");
  }
  const timeline = await github.rest.issues.listEventsForTimeline({ ...ref, per_page: 100 });
  const parser = "https://github.com/LiveBench/LiveBench/pull/624";
  const room = "https://github.com/sidagarwal-labs/portfolio/pull/256";
  const { data: search } = await github.rest.search.issuesAndPullRequests({
    q: 'repo:LiveBench/LiveBench is:open is:pr ("#638" OR "PYTHONOPTIMIZE" OR "tablereformat" OR "table reformat")', per_page: 10
  });
  const { data: html } = await github.rest.pulls.get({ ...upstream, pull_number: 624 });
  if (timeline.headers.link?.includes('rel="next"') || timeline.data.some((e) =>
    e.event !== "cross-referenced" || ![parser, room].includes(e.source?.issue?.html_url)) ||
      search.incomplete_results !== false || search.total_count !== 1 || search.items?.length !== 1 ||
      search.items[0].html_url !== parser || html.html_url !== parser || html.state !== "open" ||
      html.head?.sha !== "ad475efe18abc6f537441659ca9d80828e8c4b95") throw new Error("Recheck competing LiveBench work.");
  return { id, pin, number: 258 };
}

export async function admitAssignment(github, context, { issue, assignment, mode, publish, order, peer, repair, maintenance }, runs) {
  const correction = issue === "233" && assignment === rejection;
  const { id, pin } = grant(issue, correction ? approved[233].pin : assignment);
  const splade = pin === spladePin;
  if (id === "sentence-transformers" && !correction && !splade) throw new Error("The original retrieval pin is retired.");
  if (splade && (process.env.FACTORY_COORDINATED !== "true" || process.env.FACTORY_SENTENCE_TRANSFORMERS !== "true")) {
    throw new Error("Sentence Transformers team is not enabled.");
  }
  const name = `Factory assignment ${issue} at ${assignment}`;
  const current = runs.find((run) => run.id === context.runId);
  if (mode !== "assignment" || publish !== false || order || peer || repair || maintenance ||
      context.ref !== "refs/heads/main" || context.actor !== controller.owner || context.eventName !== "workflow_dispatch" ||
      current?.display_title !== name || current.actor?.login !== controller.owner || current.event !== context.eventName ||
      current.status !== "in_progress" || current.run_attempt !== 1 || current.head_sha !== context.sha ||
      current.path !== `.github/workflows/${workflow}` || current.head_branch !== "main" ||
      current.repository?.full_name !== "sidagarwal-labs/portfolio" || current.head_repository?.full_name !== current.repository.full_name ||
      runs.some((run) => run.id < current.id && run.display_title === name && run.actor?.login === controller.owner)) {
    throw new Error("Only a fresh, staged owner assignment on main is permitted.");
  }
  const number = Number(issue);
  if (id === "recheck") {
    const { data: pr } = await github.rest.pulls.get({ ...controller, pull_number: number });
    requireHeldDraft(pr);
    return { id, pin, number, digest: reviewed, body: pr.body };
  }
  if (id === "livebench") return verifyBenchmarkOrder(github, current);
  await ownerTicket(github, number, id);
  const spec = id === "spec-kit";
  const owner = spec ? "github" : "huggingface";
  await verifyPublicMain(github, owner, id, pin);
  const query = splade ? "in:title SPLADE NLI" : `in:title,body "${spec ? "#5909" : "dense_weight"}"`;
  const { data: search } = await github.rest.search.issuesAndPullRequests({
    q: `repo:${owner}/${id} is:pr is:open ${query}`, per_page: 1
  });
  if (search.incomplete_results !== false || search.total_count !== 0) throw new Error("Recheck competing work.");
  if (spec) {
    const { data } = await github.rest.issues.get({ owner, repo: id, issue_number: 5909 });
    if (data.number !== 5909 || data.html_url !== "https://github.com/github/spec-kit/issues/5909" ||
        data.pull_request || data.state !== "open" || data.locked !== false ||
        data.assignees.length || data.comments !== 0 || data.labels.length || data.user.login !== "Kiborgik" ||
        typeof data.body !== "string" || !data.body || Buffer.byteLength(data.body) > 12000) throw new Error("Spec Kit discussion changed.");
    const timeline = await github.rest.issues.listEventsForTimeline({ owner, repo: id, issue_number: 5909, per_page: 100 });
    if (timeline.headers.link?.includes('rel="next"') || timeline.data.some((event) =>
      ["connected", "commented", "assigned"].includes(event.event) || event.source?.issue?.pull_request)) {
      throw new Error("Spec Kit discussion or linked work changed.");
    }
    return { id, pin, number, body: data.body };
  }
  await verifyPublicMain(github, controller.owner, id, pin, `${owner}/${id}`);
  if (splade) return { id, pin, number, recipe: "splade" };
  if (!runs.some((run) => run.id === rejectedRun && run.id < current.id && run.run_attempt === 1 &&
      run.status === "completed" && run.conclusion === "failure" && run.actor?.login === controller.owner &&
      run.display_title === `Factory assignment 233 at ${pin}`)) throw new Error("Missing original retrieval rejection in recent history.");
  return { id, pin, number, correction: rejection };
}

export function checkoutRetrieval(pin) {
  grant(233, pin);
  checkout("sidagarwal-labs/sentence-transformers", pin);
}

function stagingTarget({ ticket, pin, id }) {
  if (ticket === 258 && id === approved[258].id && pin === approved[258].pin) return "LiveBench/LiveBench";
  if (![232, 233].includes(ticket) || approved[ticket].id !== id || !/^[a-f0-9]{40}$/.test(pin)) {
    throw new Error("Invalid scoped fork checkout.");
  }
  return `${controller.owner}/${id}`;
}

export function checkoutFork(task) {
  checkout(stagingTarget(task), task.pin);
}

function checkout(repository, pin) {
  git(".", "init", "--quiet", target);
  git(target, "fetch", "--no-tags", "--depth=1", `https://github.com/${repository}.git`, pin);
  git(target, "checkout", "--detach", "--quiet", pin);
  if (git(target, "rev-parse", "HEAD") !== pin) throw new Error("Unexpected assignment checkout.");
}

function prepare({ number, pin }) {
  const { id } = grant(number, pin);
  if (id === "recheck") {
    git(".", "fetch", "--no-tags", "--depth=2", "https://github.com/sidagarwal-labs/portfolio.git", "refs/pull/230/head");
    if (git(".", "rev-parse", "FETCH_HEAD") !== pin || git(".", "show", "-s", "--format=%P", pin) !== original) {
      throw new Error("Proposal identity changed.");
    }
    const patch = inspectFactoryPatch({ repository: ".", base: original, head: pin });
    requireAutomaticScope(patch);
    if (patch.patchDigest !== reviewed) throw new Error("Original reviewed digest changed.");
    const raw = execFileSync("git", ["diff", "--binary", "--full-index", "--no-renames", original, pin, "--"]);
    writeFileSync("/tmp/gh-aw/recheck.patch", raw, { flag: "wx" });
    execFileSync("git", ["apply", "--index"], { input: raw });
    return;
  }
  if (id === "livebench") checkoutFork({ id, pin, ticket: number });
  else if (id === "spec-kit") checkout("github/spec-kit", pin);
  else checkoutRetrieval(pin);
  appendFileSync(".git/info/exclude", "\n/factory-target/\n");
}

async function retainFork({ ticket, pin, id }, root, work, base, output) {
  stagingTarget({ ticket, pin, id });
  if (git(".", "rev-parse", "HEAD") !== base || git(".", "status", "--porcelain") ||
      git(target, "rev-parse", "HEAD") !== pin || git(target, "ls-files", "--others", "--exclude-standard") ||
      git(target, "diff", "--name-only") || await terminalOutcome(root) !== "noop") throw new Error("Invalid staged fork result.");
  if (git(target, "write-tree") === git(target, "rev-parse", "HEAD^{tree}")) return null;
  const file = path.join(work, "review.patch");
  const patch = readFileSync(file);
  const digest = sha(patch);
  const checked = inspectForkPatch({ repository: target, base: pin, file, digest }, id);
  if (git(target, "write-tree") !== checked.tree) throw new Error("Staged fork differs from the reviewed patch.");
  await verifySpecialists(await session(root), digest);
  writeFileSync(path.join(output, "candidate.patch"), patch, { flag: "wx" });
  return `factory-fork-${ticket}-${digest}`;
}

export async function retainAssignment({ number, pin, correction }, root, work, base, output) {
  const { id } = grant(number, pin);
  if (id === "livebench") {
    const artifact = await retainFork({ id, pin, ticket: number }, root, work, base, output);
    if (!artifact) throw new Error("Missing staged benchmark proposal.");
    return artifact;
  }
  const recheck = id === "recheck";
  const outcome = await terminalOutcome(root);
  if (outcome !== (recheck ? "create_pull_request" : "noop")) throw new Error("Missing staged terminal evidence.");
  if (git(".", "ls-files", "--others", "--exclude-standard")) throw new Error("Unexpected files in controller.");
  if (recheck) {
    const raw = execFileSync("git", ["diff", "--binary", "--full-index", "--no-renames", base, "--"]);
    if (sha(raw) !== reviewed) throw new Error("Reassessment must preserve the exact patch.");
    await verifyReassessment(await session(root), reviewed);
    return;
  }
  if (git(".", "rev-parse", "HEAD") !== base || git(".", "status", "--porcelain") ||
      git(target, "rev-parse", "HEAD") !== pin || git(target, "ls-files", "--others", "--exclude-standard") ||
      (id === "spec-kit" && git(target, "status", "--porcelain"))) throw new Error("Assignment changed a read-only checkout.");
  if (id === "sentence-transformers") {
    const file = path.join(work, "review.patch");
    const patch = readFileSync(file);
    const digest = sha(patch);
    const input = { repository: target, base: pin, file, digest };
    const checked = pin === spladePin ? inspectForkPatch(input, "splade") : inspectRetrievalPatch(input);
    if (git(target, "write-tree") !== checked.tree || git(target, "diff", "--name-only")) throw new Error("Review input changed.");
    if (pin !== spladePin) {
      if (correction !== rejection) throw new Error("Missing pinned retrieval rejection.");
      verifyTestRevision(readFileSync(path.join(target, checked.regressionFiles[0]), "utf8"));
    }
    await verifySpecialists(await session(root), digest);
    writeFileSync(path.join(output, "candidate.patch"), patch, { flag: "wx" });
    return `factory-retrieval-${digest}`;
  }
  const completed = new Set();
  for await (const { type, data } of await session(root)) {
    if (type === "subagent.completed") completed.add(data.agentName);
  }
  if (!completed.has("factory-reviewer") || !completed.has("factory-thinker")) {
    throw new Error("Independent assignment review is missing.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const env = process.env;
  const brief = JSON.parse(env.ASSIGNMENT);
  if (process.argv[2] === "prepare") prepare(brief);
  else if (process.argv[2] === "fork") {
    checkoutFork(brief);
    appendFileSync(".git/info/exclude", "\n/factory-target/\n");
  } else if (process.argv[2] === "retain-fork") {
    const artifact = await retainFork(brief, "/tmp/gh-aw", env.FACTORY_WORK_ROOT, env.FACTORY_START_SHA, env.RUNNER_TEMP);
    if (artifact) appendFileSync(env.GITHUB_OUTPUT, `artifact=${artifact}\n`);
  }
  else if (process.argv[2] === "retain") {
    const artifact = await retainAssignment(brief, "/tmp/gh-aw", env.FACTORY_WORK_ROOT, env.FACTORY_START_SHA, env.RUNNER_TEMP);
    if (artifact) appendFileSync(env.GITHUB_OUTPUT, `artifact=${artifact}\n`);
  } else throw new Error("Unknown assignment operation.");
}
