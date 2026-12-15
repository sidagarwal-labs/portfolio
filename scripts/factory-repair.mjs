import { repository } from "./factory-dashboard.mjs";
import { projectItems } from "./factory-projects.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const reviewer = "chatgpt-codex-connector";
const positive = (number) => Number.isSafeInteger(number) && number > 0;
const sha = /^[a-f0-9]{40}$/;
const factory = "portfolio-factory.lock.yml";
const validation = "test-portfolio.yml";
const normalTitle = "Portfolio software factory";
const prefix = "Portfolio repair ";
const allowedLabels = (item) => item.labels.some(({ name }) => name === "software-factory") &&
  item.labels.every(({ name }) => ["software-factory", "factory-project:portfolio"].includes(name));

export function factoryProposal(pr) {
  return positive(pr.number) && pr.user?.login === bot && pr.state === "open" &&
    pr.base.ref === "main" && pr.head.repo?.full_name === repository && pr.head.ref.startsWith("factory/") &&
    sha.test(pr.head.sha) && pr.title.startsWith("[factory] ") &&
    pr.labels.some(({ name }) => name === "software-factory");
}

export function eligibleProposal(pr, target) {
  return factoryProposal(pr) && allowedLabels(pr) && pr.number === target.number && pr.commits === 1 &&
    pr.base.repo.full_name === repository && pr.base.sha === target.base && pr.head.sha === target.head;
}

function firstAttempt(run, file, base) {
  return run.path === `.github/workflows/${file}` && run.repository?.full_name === repository &&
    run.head_repository?.full_name === repository && run.head_branch === "main" && run.head_sha === base &&
    run.status === "completed" && run.run_attempt === 1 &&
    ((file === factory && run.event === "schedule") || (run.event === "workflow_dispatch" && run.actor?.login === bot));
}

export function automaticOrigin(run, pr, base) {
  return firstAttempt(run, factory, base) && run.conclusion === "success" &&
    Date.parse(pr.created_at) >= Date.parse(run.created_at) && Date.parse(pr.created_at) <= Date.parse(run.updated_at);
}

export async function runJobs(github, runId) {
  const { data } = await github.rest.actions.listJobsForWorkflowRun({ ...repo, run_id: runId, filter: "latest", per_page: 100 });
  if (data.total_count !== data.jobs.length) throw new Error("Incomplete job evidence.");
  return data.jobs;
}

export function finishedJob(jobs, name, base, conclusion = "success") {
  const matches = jobs.filter((job) => job.name === name);
  if (matches.length !== 1 || matches[0].head_sha !== base || matches[0].run_attempt !== 1 ||
      matches[0].status !== "completed" || matches[0].conclusion !== conclusion) return null;
  return matches[0];
}

export async function completedJobs(github, runId, names, base) {
  const jobs = await runJobs(github, runId);
  return names.map((name) => {
    const job = finishedJob(jobs, name, base);
    if (!job) throw new Error(`Missing successful first-attempt job: ${name}`);
    return job;
  });
}

export const requiredSteps = [
  "Verify the factory draft from trusted main", "Check out the exact draft merge without write credentials",
  "Load the factory guard from the trusted base", "Test GitHub proxy", "Test data scripts",
  "Independently reproduce new factory regressions on unfixed source", "Build and test portfolio",
  "Verify actual factory regression execution", "Upload factory baseline evidence"
];

export function appReviews(comments, head) {
  const reviews = [];
  for (const comment of comments) {
    if (comment.user?.login !== `${reviewer}[bot]` || comment.user.type !== "Bot" ||
        comment.performed_via_github_app?.slug !== reviewer) continue;
    const match = /<!-- codex-review-state:v1 (.+?) -->/.exec(comment.body);
    if (!match) continue;
    const review = JSON.parse(match[1]).code_review;
    if (review?.commit_sha === head) reviews.push(review);
  }
  return reviews;
}

async function history(github, file, since) {
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: file, branch: "main", created: `>=${since}`, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length || data.workflow_runs.some((run) => !positive(run.id))) {
    throw new Error("Incomplete repair history.");
  }
  return data.workflow_runs;
}

function publishedBy(item) {
  const matches = [...(item.body ?? "").matchAll(/<!-- gh-aw-execution: (.+?) -->/g)];
  if (matches.length !== 1) return null;
  const record = JSON.parse(matches[0][1]);
  if (record.repository !== repository || record.aw_workflow_id !== "portfolio-factory" ||
      record.run_attempt !== "1" || !positive(Number(record.run_id))) return null;
  return Number(record.run_id);
}

const human = (comment) => comment.user?.type !== "Bot";
const step = (job, name, conclusion = "success") => job.steps.some((s) => s.name === name && s.conclusion === conclusion);

async function failedEvaluation(github, item, base, comments) {
  const number = item.number;
  const ref = { ...repo, pull_number: number };
  const { data: pr } = await github.rest.pulls.get(ref);
  const head = pr.head.sha;
  if (!eligibleProposal(pr, { number, head, base }) || pr.requested_reviewers?.length || pr.requested_teams?.length) return null;
  const checks = (await history(github, validation, pr.created_at))
    .filter((run) => run.display_title === `Validate factory draft ${number} at ${head}`);
  const [check] = checks;
  if (checks.length !== 1 || !firstAttempt(check, validation, base) || check.conclusion !== "failure") return null;
  const jobs = await runJobs(github, check.id);
  const attest = finishedJob(jobs, "attest", base);
  if (!attest) return null;
  const test = finishedJob(jobs, "test", base, pr.draft ? "failure" : "success");
  if (!test) return null;
  if (pr.draft) {
    const suite = "Build and test portfolio";
    if (!requiredSteps.filter((name) => ![suite, "Verify actual factory regression execution"].includes(name)).every((name) => step(test, name)) ||
        !step(test, suite, "failure") || test.steps.some((s) => s.conclusion === "failure" && s.name !== suite) ||
        !step(attest, "Verify candidate assertion failures")) return null;
  } else {
    const reviews = appReviews(comments, head);
    if (!requiredSteps.every((name) => step(test, name)) || !finishedJob(jobs, "deliver", base, "failure") || reviews.length !== 1 ||
        reviews[0].status !== "completed" || reviews[0].has_any_findings !== true) return null;
  }
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...ref, per_page: 100 });
  const lines = await github.paginate(github.rest.pulls.listReviewComments, { ...ref, per_page: 100 });
  if (reviews.some((review) => human(review) || review.state === "CHANGES_REQUESTED") || lines.some(human)) return null;
  if (!pr.draft && !lines.some((line) => reviewerFinding(line, head))) return null;
  const { data: commit } = await github.rest.git.getCommit({ ...repo, commit_sha: head });
  if (commit.sha !== head || commit.parents.length !== 1 || commit.parents[0].sha !== base) return null;
  return { reason: pr.draft ? "ci" : "review", evaluation: check.id, revision: head, branch: pr.head.ref };
}

async function unfinished(github, run, issue) {
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
  if (data.total_count !== data.artifacts.length) throw new Error("Incomplete return artifact evidence.");
  const evidence = data.artifacts.filter((artifact) => artifact.name.startsWith("factory-return-"));
  if (evidence.length !== 1 || evidence[0].expired !== false) return null;
  const match = /^factory-return-(revise|tests)-([0-9a-f]{64})$/.exec(evidence[0].name);
  if (!match) return null;
  const [, reason, revision] = match;
  if (issue ? !issue.body.includes(`Factory return: ${reason} ${revision}`) : reason !== "revise") return null;
  const jobs = await runJobs(github, run.id);
  if (!["queue", "agent", "detection", "safe_outputs"].every((name) => finishedJob(jobs, name, run.head_sha)) ||
      !finishedJob(jobs, "conclusion", run.head_sha, issue ? "success" : "failure") ||
      !step(finishedJob(jobs, "agent", run.head_sha), "Preserve rejected candidate")) return null;
  return { reason, revision, evaluation: run.id };
}

// The run title is the idempotency key, not authority. Rebuild the evidence
// before spending, and again before a replacement can supersede its parent.
export async function findRepair(github, items, { base, now = Date.now(), currentId } = {}) {
  if (items.length > 1) return null;
  const [item] = items;
  if (item && (!allowedLabels(item) || !positive(item.number) || item.user?.login !== bot ||
      item.state !== "open" || !item.title.startsWith("[factory] "))) return null;
  const source = item && publishedBy(item);
  if (item && !source) return null;
  const since = new Date(now - 7 * 86_400_000).toISOString();
  const runs = await history(github, factory, since);
  const run = item ? runs.find((candidate) => candidate.id === source) :
    runs.filter((r) => r.display_title === normalTitle && r.conclusion === "failure" && r.id !== currentId)
      .sort((a, b) => b.id - a.id)[0];
  if (!run || run.display_title !== normalTitle || !sha.test(run.head_sha)) return null;
  if (!base) base = (await github.rest.repos.getBranch({ ...repo, branch: "main" })).data.commit.sha;
  if (item ? !automaticOrigin(run, item, base) : !firstAttempt(run, factory, base)) return null;
  const comments = item ? await github.paginate(github.rest.issues.listComments, {
    ...repo, issue_number: item.number, per_page: 100
  }) : [];
  if (comments.some(human)) return null;
  const failure = item?.pull_request ? await failedEvaluation(github, item, base, comments) : await unfinished(github, run, item);
  if (!failure) return null;
  const number = item?.number ?? 0;
  const key = `${failure.reason}-${number}-${run.id}-${failure.evaluation}-${failure.revision}`;
  const attempts = runs.filter((r) => r.display_title === prefix + key && (!currentId || r.id < currentId) &&
    r.event === "workflow_dispatch" && r.actor?.login === bot);
  if (attempts.length > 1) throw new Error("Ambiguous repair attempts.");
  const [attempt] = attempts;
  return { ...failure, number, source: run.id, base, key,
    ...(attempt ? { attempt: attempt.id, stopped: attempt.status === "completed" } : {}) };
}

export async function replacementParent(github, run, target) {
  if (run.display_title === normalTitle) return null;
  if (!run.display_title?.startsWith(prefix)) throw new Error("Unrecognized automatic Portfolio run.");
  const items = await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "open", labels: "software-factory", per_page: 100
  });
  const others = projectItems(items, "portfolio").filter((item) => item.number !== target.number);
  const parent = await findRepair(github, others, { base: target.base });
  if (!parent || parent.attempt !== target.source || prefix + parent.key !== run.display_title || run.event !== "workflow_dispatch") {
    throw new Error("Repair parent, evaluation or hold changed.");
  }
  return parent;
}

export async function repairStatus(github, items, now = Date.now()) {
  if (items.length > 2) return null;
  const [parent, replacement] = [...items].sort((a, b) => a.number - b.number);
  const result = await findRepair(github, parent ? [parent] : [], { now });
  if (!result) return null;
  const { reason, evaluation, attempt, stopped } = result;
  if (!replacement) {
    if (!attempt) return { reason, evaluation, state: "queued" };
    return { reason, evaluation, state: stopped ? "stopped" : "requested", attempt };
  }
  if (!attempt || !replacement.pull_request || replacement.user?.login !== bot || !allowedLabels(replacement) ||
      publishedBy(replacement) !== attempt) return null;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: replacement.number });
  if (!factoryProposal(pr)) return null;
  const checks = (await history(github, validation, pr.created_at))
    .filter((run) => run.display_title === `Validate factory draft ${pr.number} at ${pr.head.sha}`);
  const failed = checks.some((run) => run.status === "completed" && run.conclusion !== "success");
  return { reason, evaluation, state: failed ? "stopped" : "proposed", attempt };
}

function reviewerFinding(comment, head) {
  return comment.user?.login === `${reviewer}[bot]` && comment.user.type === "Bot" &&
    comment.commit_id === head && !comment.in_reply_to_id && typeof comment.body === "string" && comment.body.trim();
}

export async function reviewFeedback(github, repair) {
  const comments = await github.paginate(github.rest.pulls.listReviewComments, { ...repo, pull_number: repair.number, per_page: 100 });
  const findings = comments.filter((comment) => reviewerFinding(comment, repair.revision));
  if (!findings.length) throw new Error("No exact-head findings available to give the repair team.");
  return findings.slice(0, 5).map(({ path, line, body }) => ({ path, line, finding: body.slice(0, 1200) }));
}
