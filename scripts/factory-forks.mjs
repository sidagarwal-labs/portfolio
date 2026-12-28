import { createHash } from "node:crypto";
import { approved, publicMain, verifyBenchmarkOrder } from "./factory-assignment.mjs";
import { readContribution } from "./factory-contributions.mjs";
import { forkRun, repository, teamReservation } from "./factory-dashboard.mjs";
import { observationOrder, projectCatalog } from "./factory-projects.mjs";
import { completedJobs, finishedJob, firstAttempt, history, runJobs } from "./factory-repair.mjs";

const controller = { owner: "sidagarwal-labs", repo: "portfolio" };
const workflow = "portfolio-factory.lock.yml";
const checks = "factory-fork-checks.yml";
const bot = "github-actions[bot]";
const day = 86_400_000;
// Automatic grants change only by review. Owner-only recipe exceptions are
// not a way to advance either room's approved base.
export const automaticBases = { 232: approved[232].pin, 233: approved[233].pin };
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const maintainer = (record) => record.user?.type === "User" && record.user.login !== controller.owner &&
  ["OWNER", "MEMBER", "COLLABORATOR"].includes(record.author_association);
const sensitive = /\b(auth\w*|security|credential\w*|tokens?|cve|ghsa|vulnerabilit\w*|exploit\w*|secrets?|cryptograph\w*)\b/i;

export function forkEnabled(id) {
  return process.env.FACTORY_COORDINATED === "true" && ((id === "spec-kit" && process.env.FACTORY_SPEC_KIT === "true") ||
    (id === "sentence-transformers" && process.env.FACTORY_SENTENCE_TRANSFORMERS === "true"));
}

export async function forkReadiness(github, watch) {
  const pin = automaticBases[watch.ticket];
  if (!pin || approved[watch.ticket].id !== watch.id) throw new Error("Unknown fork enrollment.");
  if (!forkEnabled(watch.id)) return { state: "off", pin };
  const { data } = await github.rest.issues.get({ ...controller, issue_number: watch.ticket });
  if (!observationOrder(watch, [data], true).enabled) return { state: "held", pin };
  const [owner, repo] = watch.repository.split("/");
  const upstream = await publicMain(github, owner, repo);
  const fork = await publicMain(github, controller.owner, repo, watch.repository);
  return { state: fork !== upstream ? "out-of-sync" : upstream !== pin ? "review-base" : "current", pin, upstream, fork };
}

async function enrolled(github, watch) {
  const { state } = await forkReadiness(github, watch);
  if (state === "out-of-sync" || state === "review-base") console.warn(`Holding ${watch.id} fork: ${state}.`);
  return state === "current";
}

// Neither a dashboard lead nor arbitrary issue text grants work. Limit new
// builds to explicitly invited, unclaimed bugs with no competing discussion.
async function invitedBug(github, watch, number) {
  const [owner, repo] = watch.repository.split("/");
  const ref = { owner, repo, issue_number: number };
  const { data: issue } = await github.rest.issues.get(ref);
  if (issue.number !== number || issue.html_url !== `https://github.com/${watch.repository}/issues/${number}` ||
      issue.state !== "open" || issue.locked !== false || issue.pull_request || issue.assignees?.length !== 0 ||
      issue.comments !== 0 || !issue.body || !issue.title || sensitive.test(`${issue.title} ${issue.body}`) ||
      /\b(assign me|i(?:'m| am) working|i (will|can) (submit|open)|my (pr|pull request)|claiming)\b/i.test(issue.body)) return null;
  const labels = issue.labels.map((tag) => tag.name.toLowerCase());
  if (!labels.some((name) => ["bug", "bug-fix"].includes(name)) ||
      !labels.some((name) => ["help wanted", "good first issue", "good second issue"].includes(name)) ||
      labels.some((name) => /stale|security|blocked|pending|hold|needs-|out-of-scope|duplicate|invalid|fix proposed/.test(name))) return null;
  const { data: events, headers } = await github.rest.issues.listEventsForTimeline({ ...ref, per_page: 100 });
  if (headers.link?.includes('rel="next"') || events.some((e) =>
    ["connected", "assigned", "commented", "closed"].includes(e.event) || e.source?.issue?.pull_request)) return null;
  const { data } = await github.rest.search.issuesAndPullRequests({
    q: `repo:${watch.repository} is:pr in:title,body "#${number}"`, per_page: 1
  });
  if (data.incomplete_results !== false || data.total_count !== 0) return null;
  return { title: issue.title, body: issue.body, updated: issue.updated_at };
}

async function feedback(github, watch, number, pin) {
  const [owner, repo] = watch.repository.split("/");
  const ref = { owner, repo, pull_number: number };
  const { data: pr } = await github.rest.pulls.get(ref);
  if (pr.number !== number || pr.state !== "open" || pr.locked !== false || pr.draft !== false ||
      pr.user.login !== controller.owner || pr.base.repo.full_name !== watch.repository || pr.base.ref !== "main" ||
      pr.head.repo?.full_name !== `${controller.owner}/${repo}` || pr.head.sha !== pin ||
      pr.labels.some(({ name }) => /hold|blocked|duplicate|security|stale|out-of-scope/.test(name.toLowerCase()))) return null;
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...ref, per_page: 100 });
  const current = reviews.filter((r) => maintainer(r) && r.commit_id === pin && !r.performed_via_github_app);
  const latest = current.at(-1);
  if (!latest || !positive(latest.id) || latest.state !== "CHANGES_REQUESTED" ||
      !Number.isFinite(Date.parse(latest.submitted_at))) return null;
  const comments = await github.paginate(github.rest.pulls.listReviewComments, { ...ref, per_page: 100 });
  const findings = comments.filter((c) => c.pull_request_review_id === latest.id && c.commit_id === pin &&
    maintainer(c) && c.user.login === latest.user.login && !c.in_reply_to_id && c.created_at === c.updated_at)
    .map(({ id, path, line, body }) => ({ id, path, line, body }));
  if (!latest.body?.trim() && !findings.length) return null;
  const result = { title: pr.title, review: latest.id, submitted: latest.submitted_at, body: latest.body, findings };
  if (sensitive.test(JSON.stringify(result))) return null;
  return result;
}

function order(watch, kind, number, pin, evidence) {
  if (!evidence || !positive(number) || !/^[a-f0-9]{40}$/.test(pin)) return null;
  const brief = { ticket: watch.ticket, id: watch.id, kind, number, pin, evidence };
  const data = JSON.stringify(brief);
  if (Buffer.byteLength(data) > 12_000) return null;
  const digest = createHash("sha256").update(data).digest("hex");
  return { brief, key: `${kind}-${number}-${pin}-${digest}` };
}

async function roomPlan(github, watch, runs, now) {
  if (!await enrolled(github, watch)) return null;
  const prior = runs.filter((r) => forkRun(r)?.ticket === watch.ticket);
  const recent = prior.filter((r) => Date.parse(r.created_at) > now - day);
  if (prior.some((r) => r.status !== "completed") || recent.length >= 2) return null;
  const activity = await readContribution(github, watch);
  if (activity.open !== activity.pulls.length || activity.pulls.some((p) => p.review === "unverified" || p.checks === "unverified")) return null;
  const used = (kind, number, pin) => prior.some((r) => forkRun(r).key.startsWith(`${kind}-${number}-${pin}-`));
  for (const pr of activity.pulls) {
    if (pr.review !== "feedback" || pr.draft || used("feedback", pr.number, pr.head)) continue;
    const candidate = order(watch, "feedback", pr.number, pr.head, await feedback(github, watch, pr.number, pr.head));
    if (candidate) return candidate;
  }
  if (recent.some((r) => forkRun(r).kind === "issue") ||
      (watch.id === "spec-kit" ? activity.open >= 3 : activity.pulls.filter((pr) => !pr.draft).length >= 2)) return null;
  const pin = automaticBases[watch.ticket];
  for (const lead of activity.leads) {
    if (!lead.invited || lead.comments || used("issue", lead.number, pin)) continue;
    const candidate = order(watch, "issue", lead.number, pin, await invitedBug(github, watch, lead.number));
    if (candidate) return candidate;
  }
  return null;
}

// Unfiltered history avoids GitHub's 1,000-result cap on filtered queries.
// A spent issue/revision stays spent when it leaves the public seven-day view.
async function runsFor(github) {
  const rows = [];
  let total;
  for (let page = 1; page <= 100; page++) {
    const { data } = await github.rest.actions.listWorkflowRuns({ ...controller, workflow_id: workflow, page, per_page: 100 });
    total ??= data.total_count;
    if (!Number.isSafeInteger(total) || total < 0 || data.total_count !== total ||
        data.workflow_runs.length !== Math.min(100, total - rows.length)) break;
    rows.push(...data.workflow_runs);
    if (rows.length === total && new Set(rows.map((run) => run.id)).size === total) return rows;
  }
  throw new Error("Incomplete fork assignment history.");
}

export async function forkPlans(github, now = Date.now()) {
  const watches = (await projectCatalog()).contributionWatches.filter((w) => forkEnabled(w.id));
  if (!watches.length) return [];
  const runs = await runsFor(github);
  const results = await Promise.allSettled(watches.map((w) => roomPlan(github, w, runs, now)));
  return results.flatMap((result, index) => {
    if (result.status === "rejected") {
      console.warn(`Holding ${watches[index].id} fork: ${result.reason?.status ?? "unverified evidence"}.`);
      return [];
    }
    return result.value ? [result.value] : [];
  }).sort((a, b) => Number(a.brief.kind === "issue") - Number(b.brief.kind === "issue") ||
    Date.parse(a.brief.evidence.submitted ?? a.brief.evidence.updated) - Date.parse(b.brief.evidence.submitted ?? b.brief.evidence.updated));
}

export async function admitFork(github, context, inputs, now = Date.now()) {
  const { issue, assignment, publish, repair, maintenance, peer, order: ticket } = inputs;
  const watch = (await projectCatalog()).contributionWatches.find((w) => String(w.ticket) === issue);
  if (!watch || publish !== false || repair || maintenance || peer || ticket || inputs.mode !== "fork" ||
      context.eventName !== "workflow_dispatch" || context.actor !== bot || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !positive(context.runId)) throw new Error("Bot-only staged fork assignment.");
  const runs = await runsFor(github);
  const run = runs.find((r) => r.id === context.runId);
  if (run?.status !== "in_progress" || run.run_attempt !== 1 || run.head_sha !== context.sha ||
      run.repository?.full_name !== repository || run.head_repository?.full_name !== repository ||
      forkRun(run)?.ticket !== watch.ticket || forkRun(run).key !== assignment) throw new Error("Invalid fork dispatch identity.");
  const plan = await roomPlan(github, watch, runs.filter((r) => r.id < run.id), now);
  if (!plan || plan.key !== assignment) throw new Error("Fork target, ownership, budget or feedback changed.");
  return { allow: true, mode: "fork", assignment: plan.brief };
}

// This owner-staged order borrows the two validation runners, never a
// recurring fork grant, the bot's publication identity or a parallel lane.
export function benchmarkSource(run) {
  return run.display_title === `Factory assignment 258 at ${approved[258].pin}` && positive(run.id) &&
    run.path === `.github/workflows/${workflow}` && run.head_branch === "main" && /^[a-f0-9]{40}$/.test(run.head_sha) &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.event === "workflow_dispatch" && run.actor?.login === controller.owner && run.triggering_actor?.login === controller.owner &&
    run.run_attempt === 1 && run.status === "completed" && run.conclusion === "success";
}

function checkTask(run) {
  return benchmarkSource(run) ? { ...approved[258], ticket: 258 } : forkRun(run);
}

export async function forkArtifact(github, run) {
  const task = checkTask(run);
  if (!task || (task.ticket !== 258 && !firstAttempt(run, workflow, run.head_sha)) || run.conclusion !== "success") return null;
  const [, agent] = await completedJobs(github, run.id, ["queue", "agent", "detection", "safe_outputs", "conclusion"], run.head_sha);
  const steps = task.ticket === 258 ? ["Verify the owner assignment", "Retain reviewed benchmark proposal"] : ["Retain reviewed fork proposal"];
  if (!steps.every((name) => agent.steps.some((s) => s.name === name && s.conclusion === "success"))) return null;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...controller, run_id: run.id, per_page: 100 });
  const artifacts = data.artifacts.filter((a) => a.name.startsWith("factory-fork-"));
  const digest = new RegExp(`^factory-fork-${task.ticket}-([0-9a-f]{64})$`).exec(artifacts[0]?.name)?.[1];
  if (data.total_count !== data.artifacts.length || artifacts.length !== 1 || artifacts[0].expired !== false || !digest) {
    throw new Error("Missing or ambiguous staged fork proof.");
  }
  return digest;
}

export const forkCheckTitle = (source, digest) => `Check fork ${source} at ${digest}`;

async function checkedProposal(github, source) {
  const previous = await history(github, checks, source.createdAt);
  const matches = previous.filter((r) => r.actor?.login === bot && r.event === "workflow_dispatch" &&
    r.display_title?.startsWith(`Check fork ${source.id} at `));
  const [run] = matches;
  if (matches.length !== 1 || !positive(run.id) || run.run_attempt !== 1 ||
      !/^Check fork [1-9]\d* at [a-f0-9]{64}$/.test(run.display_title)) return null;
  const status = { source: source.id, run: run.id, state: "checking" };
  if (run.status !== "completed") return status;
  const jobs = await runJobs(github, run.id);
  const passed = (phase, name) => finishedJob(jobs, `verify (${phase})`, run.head_sha)?.steps
    .some((s) => s.name === name && s.conclusion === "success");
  const benchmark = source.assignment === 258;
  const focused = benchmark ? "Compare public table grades with and without Python optimization"
    : "Check every new test file for genuine red or clean green";
  const verified = firstAttempt(run, checks, run.head_sha) && run.conclusion === "success" &&
    passed("baseline", focused) && passed("candidate", focused) &&
    (benchmark || passed("candidate", "Validate the candidate on Linux CPU"));
  return { ...status, state: verified ? "sign-off" : "inspect" };
}

export async function describeForkTeams(github, snapshot, portfolio) {
  const lab = snapshot.benchmarkWatch;
  if (lab) {
    delete lab.check;
    const source = portfolio.runs.slice(0, 100).find((r) => r.assignment === 258);
    if (!["paused", "unverified"].includes(lab.state) && source?.attempt === 1 &&
        source.status === "completed" && source.conclusion === "success") {
      const [check] = await Promise.allSettled([checkedProposal(github, source)]);
      if (check.status === "rejected") console.warn("LiveBench validation unavailable; withholding its verdict.");
      else if (check.value) lab.check = check.value;
    }
  }
  for (const row of snapshot.contributionProgress) {
    const watch = snapshot.contributionWatches.find((w) => w.id === row.id);
    row.team = { enabled: forkEnabled(row.id), limit: 2 * teamReservation(portfolio.policy),
      used: snapshot.budget.forkCredits[watch.ticket] };
    const [readiness] = await Promise.allSettled([forkReadiness(github, watch)]);
    if (readiness.status === "fulfilled") row.team.base = readiness.value;
    else {
      console.warn(`Could not verify ${row.id} base (${readiness.reason?.status ?? "metadata error"}).`);
      row.team.base = { state: "unknown", pin: automaticBases[watch.ticket] };
    }
    const staged = portfolio.runs.find((r) => r.assignment === watch.ticket && r.fork?.staged &&
      r.conclusion === "success" && Date.parse(r.createdAt) > Date.parse(snapshot.generatedAt) - 7 * day);
    if (staged) {
      try {
        const check = await checkedProposal(github, staged);
        if (check) row.team.check = check;
      } catch (error) {
        console.warn(`Cannot verify ${row.id} fork check for run ${staged.id} (${error.status ?? "incomplete evidence"}).`);
      }
    }
  }
}

export async function checkFork(github, run) {
  const task = checkTask(run);
  if (!task || (task.ticket === 258 ? process.env.FACTORY_ENABLED !== "true" : !forkEnabled(approved[task.ticket].id))) {
    return "Fork work paused.";
  }
  const digest = await forkArtifact(github, run);
  if (!digest) return "No approved fork proposal.";
  const previous = await history(github, checks, run.created_at);
  if (previous.some((r) => r.display_title === forkCheckTitle(run.id, digest))) return "Fork check already requested.";
  const { data } = await github.rest.repos.getBranch({ ...controller, branch: "main" });
  if (data.commit.sha !== run.head_sha) return "Controller changed; inspect the fork proposal.";
  await github.rest.actions.createWorkflowDispatch({ ...controller, workflow_id: checks, ref: "main", inputs: { source: String(run.id), digest } });
  return "Requested isolated checks on the reviewed fork proposal.";
}

export async function verifyForkSource(github, context) {
  const { source, digest } = context.payload.inputs;
  if (context.eventName !== "workflow_dispatch" || context.actor !== bot || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !positive(Number(source)) || String(Number(source)) !== source ||
      !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid fork verification request.");
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...controller, run_id: Number(source) });
  if (run.id !== Number(source) || run.head_sha !== context.sha || await forkArtifact(github, run) !== digest) {
    throw new Error("Unverified fork source or digest.");
  }
  const task = checkTask(run);
  if (task.ticket === 258) {
    await verifyBenchmarkOrder(github, run);
  } else {
    const watch = (await projectCatalog()).contributionWatches.find((w) => w.ticket === task.ticket);
    if (!await enrolled(github, watch)) throw new Error("Fork team no longer enrolled.");
    const evidence = task.kind === "feedback" ? await feedback(github, watch, task.number, task.pin) :
      task.pin === automaticBases[task.ticket] && await invitedBug(github, watch, task.number);
    if (order(watch, task.kind, task.number, task.pin, evidence)?.key !== task.key) throw new Error("Staged fork scope changed.");
  }
  const attempts = (await history(github, checks, run.created_at)).filter((r) => r.display_title === forkCheckTitle(run.id, digest));
  if (attempts.length !== 1 || attempts[0].id !== context.runId || attempts[0].run_attempt !== 1 ||
      attempts[0].actor?.login !== bot || attempts[0].head_sha !== context.sha) throw new Error("Ambiguous fork validation history.");
  return { run, task: { ...task, id: approved[task.ticket].id }, digest };
}
