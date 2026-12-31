import { createHash } from "node:crypto";
import { repository } from "./factory-dashboard.mjs";
import { projectItems } from "./factory-projects.mjs";
import { publicationBase, ticketForRun, verifyTicket } from "./factory-orders.mjs";
import { OrderHold } from "./factory-quality-gate.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const reviewer = "chatgpt-codex-connector";
export const copilot = "BOT_kgDOCnlnWA";
export const copilotLogin = "copilot-pull-request-reviewer[bot]";
const positive = (number) => Number.isSafeInteger(number) && number > 0;
const sha = /^[a-f0-9]{40}$/;
const factory = "portfolio-factory.lock.yml";
const validation = "test-portfolio.yml";
export const repairHistoryMs = 7 * 86_400_000;
export const validationTitle = (number, head) => `Validate factory draft ${number} at ${head}`;
export const deliveryTitle = (number, head) => `Resume factory delivery ${number} at ${head}`;
export const checkpointTitle = (source, digest) => `Validate checkpoint ${source} at ${digest}`;
export const reassessmentTitle = (number, source, head) => `Portfolio reassess ${number}-${source}-${head}`;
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
    pr.base.repo.full_name === repository && (pr.base.sha === target.base || (sha.test(target.originalBase) && pr.base.sha === target.originalBase)) &&
    pr.head.sha === target.head;
}

export function firstAttempt(run, file, base) {
  return run.path === `.github/workflows/${file}` && run.repository?.full_name === repository &&
    run.head_repository?.full_name === repository && run.head_branch === "main" && run.head_sha === base &&
    run.status === "completed" && run.run_attempt === 1 &&
    ((file === factory && run.event === "schedule") || (run.event === "workflow_dispatch" && run.actor?.login === bot));
}

export function controllerCheck(run) {
  return positive(run.id) && run.run_attempt === 1 && run.event === "workflow_dispatch" &&
    run.actor?.login === bot && run.head_branch === "main" && sha.test(run.head_sha) &&
    run.path === `.github/workflows/${validation}` && run.repository?.full_name === repository &&
    run.head_repository?.full_name === repository;
}

export function automaticOrigin(run, pr, base) {
  return run.conclusion === "success" && automaticPublication(run, pr, base);
}

function automaticPublication(run, pr, base) {
  return firstAttempt(run, factory, base) &&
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
    if (!job) throw new OrderHold(`Missing successful first-attempt job: ${name}`);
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
    if (review?.commit_sha === head) {
      const receipt = positive(comment.id) && Number.isFinite(Date.parse(comment.updated_at))
        ? { id: comment.id, at: new Date(comment.updated_at).toISOString() } : undefined;
      reviews.push({ ...review, receipt });
    }
  }
  return reviews;
}

export async function history(github, file, since, { includeUnpaid = false, event } = {}) {
  // Seven hourly days exceed one API page. Never lose an earlier keyed attempt.
  const runs = [];
  const seen = new Set();
  let total;
  for (let page = 1; page <= 10; page++) {
    const { data } = await github.rest.actions.listWorkflowRuns({
      ...repo, workflow_id: file, branch: "main", ...(event && { event }), created: `>=${since}`, per_page: 100, page
    });
    if (page === 1) total = data.total_count;
    if (data.total_count !== total || !Number.isSafeInteger(total) || total < 0 || total > 1000 ||
        data.workflow_runs.length !== Math.min(100, total - runs.length)) break;
    for (const run of data.workflow_runs) {
      if (!positive(run.id) || seen.has(run.id)) throw new Error("Incomplete repair history.");
      seen.add(run.id);
      runs.push(run);
    }
    if (runs.length === total) {
      if (file !== factory || includeUnpaid) return runs;
      return paidAttempts(github, runs);
    }
  }
  throw new Error("Incomplete repair history.");
}

export async function paidAttempts(github, runs) {
  const deferred = new Set();
  const seenTitles = new Set();
  for (const run of [...runs].sort((a, b) => a.id - b.id)) {
    const reason = await deferredBeforeInference(github, run);
    if (reason === "admission" || (reason === "preparation" && !seenTitles.has(run.display_title))) deferred.add(run.id);
    seenTitles.add(run.display_title);
  }
  return runs.filter((run) => !deferred.has(run.id));
}

// Keep the dispatch in slot history and billing, but not in the paid work
// ledger. Never infer non-execution just from a failed run or a missing cost.
async function deferredBeforeInference(github, run) {
  if (run.conclusion !== "failure" || run.event !== "workflow_dispatch" ||
      !firstAttempt(run, factory, run.head_sha) || !sha.test(run.head_sha) ||
      !(ticketForRun(run) || run.display_title?.startsWith(prefix))) return null;
  const jobs = await runJobs(github, run.id);
  const queue = finishedJob(jobs, "queue", run.head_sha, "failure");
  if (!queue || !["agent", "detection"].every((name) => finishedJob(jobs, name, run.head_sha, "skipped"))) return null;
  if (step(queue, "Check the factory backlog") && step(queue, "Enforce shared paid admission", "failure") &&
      queue.steps.every((s) => s.conclusion !== "failure" || s.name === "Enforce shared paid admission")) return "admission";
  if (/^Portfolio repair (?:ci|review|tests|revise|finding|checkpoint|continue)-\d+-\d+-\d+-(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(run.display_title) &&
      step(queue, "Check the factory backlog", "failure") && step(queue, "Enforce shared paid admission", "skipped") &&
      queue.steps.every((s) => s.conclusion !== "failure" || s.name === "Check the factory backlog")) return "preparation";
  return null;
}

function publication(item) {
  const matches = [...(item.body ?? "").matchAll(/<!-- gh-aw-execution: (.+?) -->/g)];
  if (matches.length !== 1) return null;
  let record;
  try {
    record = JSON.parse(matches[0][1]);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn(`Invalid factory publication receipt on item ${item.number}.`);
    return null;
  }
  if (record?.repository !== repository || record.aw_workflow_id !== "portfolio-factory" ||
      record.run_attempt !== "1" || !positive(Number(record.run_id))) return null;
  return record;
}

export function publishedBy(item) {
  const record = publication(item);
  return record ? Number(record.run_id) : null;
}

const human = (comment) => comment.user?.type !== "Bot";
const step = (job, name, conclusion = "success") =>
  Array.isArray(job?.steps) && job.steps.some((s) => s.name === name && s.conclusion === conclusion);

// Only a postflight failure with a confirmed publication can enter the
// read-only queue. The queue must still prove the exact ordering error.
export async function reviewGap(github, run, pr) {
  const receipt = publication(pr);
  if (run.conclusion !== "failure" || !sha.test(run.head_sha) || !automaticPublication(run, pr, run.head_sha) ||
      !(run.display_title === normalTitle || run.display_title?.startsWith(prefix) || ticketForRun(run)) ||
      Number(receipt?.run_id) !== run.id || receipt.publishing_job?.key !== "safe_outputs" ||
      !factoryProposal(pr) || !allowedLabels(pr) || pr.locked !== false || pr.commits !== 1) return false;
  const jobs = await runJobs(github, run.id);
  const agent = finishedJob(jobs, "agent", run.head_sha, "failure");
  const published = finishedJob(jobs, "safe_outputs", run.head_sha);
  return Boolean(published && positive(published.id) && String(published.id) === receipt.publishing_job.check_run_id &&
    Date.parse(published.started_at) <= Date.parse(pr.created_at) && Date.parse(pr.created_at) <= Date.parse(published.completed_at) &&
    ["queue", "detection", "conclusion"].every((name) => finishedJob(jobs, name, run.head_sha)) &&
    step(agent, "Execute GitHub Copilot CLI") && step(agent, "Redact secrets in logs") &&
    step(agent, "Separate approved and unreviewed work before teardown", "failure") &&
    agent.steps.filter((s) => s.conclusion === "failure").length === 1);
}

export function reassessments(runs, number, source) {
  return runs.filter((run) => run.event === "workflow_dispatch" && run.actor?.login === bot &&
    run.display_title?.startsWith(reassessmentTitle(number, source, "")));
}

// A retry keeps the title. The newest attempt is the review; each earlier one
// must have failed and is proven empty by publicationProof before use.
export function completedReassessment(runs, source, number, head) {
  const [review, ...earlier] = reassessments(runs, number, source.id).sort((a, b) => b.id - a.id);
  if (!review || earlier.length > paidRetries || !positive(review.id) || review.id <= source.id ||
      earlier.some((run) => run.display_title !== review.display_title || !["failure", "timed_out"].includes(run.conclusion)) ||
      !sha.test(review.head_sha) || !firstAttempt(review, factory, review.head_sha) || review.conclusion !== "success" ||
      !(Date.parse(review.created_at) >= Date.parse(source.updated_at)) ||
      review.display_title !== reassessmentTitle(number, source.id, head)) return null;
  return review;
}

// An ordinary failed run is never a successful origin. A separate staged
// review can complete its proof; attest replays both sessions.
export async function publicationProof(github, run, item, runs) {
  if (automaticOrigin(run, item, run.head_sha)) return {};
  if (run.conclusion !== "failure" || !automaticPublication(run, item, run.head_sha) ||
      publishedBy(item) !== run.id || (!item.head && !item.pull_request)) return null;
  const pr = item.head ? item : (await github.rest.pulls.get({ ...repo, pull_number: item.number })).data;
  const ledger = runs ?? await history(github, factory, run.created_at);
  const review = completedReassessment(ledger, run, pr.number, pr.head.sha);
  if (!review || !await reviewGap(github, run, pr)) return null;
  for (const prior of reassessments(ledger, pr.number, run.id)) {
    if (prior.id !== review.id && !await emptyAttempt(github, prior)) return null;
  }
  const jobs = await runJobs(github, review.id);
  const queue = finishedJob(jobs, "queue", review.head_sha);
  const agent = finishedJob(jobs, "agent", review.head_sha);
  if (!step(queue, "Check the factory backlog") || !step(queue, "Enforce shared paid admission") ||
      !step(agent, "Execute GitHub Copilot CLI") || !step(agent, "Verify ordered read-only review") ||
      !["detection", "safe_outputs", "conclusion"].every((name) => finishedJob(jobs, name, review.head_sha))) return null;
  return { reassessment: { id: review.id, head_sha: review.head_sha } };
}

export function humanHold(comment) {
  return human(comment) && !(comment.user?.login === repo.owner && comment.user.type === "User" &&
    comment.created_at === comment.updated_at && comment.body?.trim() === "@codex review");
}

const promotion = "Promote the verified draft for heartbeat review";

// Promotion is the handoff. A runner cleanup failure after it cannot undo the
// Ready PR, and the draft reconciler no longer sees it, so accept that job.
function promotedDraft(jobs, base) {
  if (finishedJob(jobs, "handoff", base)) return true;
  const job = finishedJob(jobs, "handoff", base, "failure");
  return Boolean(step(job, promotion) && job.steps.every((s) => ["success", "skipped"].includes(s.conclusion) ||
    /^Post /.test(s.name) || s.name === "Complete job"));
}

export function verifiedHandoff(jobs, base) {
  const test = finishedJob(jobs, "test", base);
  // Older releases promoted the draft and then timed out in the same job.
  const promoted = promotedDraft(jobs, base) || finishedJob(jobs, "deliver", base, "failure");
  return Boolean(promoted && finishedJob(jobs, "attest", base) && test && requiredSteps.every((name) => step(test, name)));
}

export const checkRetries = 1;
export const paidRetries = 1;
export const paidRetryMs = 3_600_000;
// Promotion and delivery also run gates, so their failures are results.
const serviceSteps = new Set([
  "Set up job", "Complete job", "Checkout", "Setup Node", "Install dependencies", "Install Chromium",
  "Upload factory baseline evidence", "Upload browser-check build", "Upload failure artifacts",
  "Download the source run's publication and reviewer evidence"
]);
const serviceStep = (name) => serviceSteps.has(name) || /^(Post |Run actions\/(checkout|setup-node|upload-artifact|download-artifact)@)/.test(name);

// Runner, network, artifact or GitHub API failures around the evidence. A
// failed verification, guard, baseline, suite, attestation, promotion or
// delivery is a result, even when the job later timed out uploading it.
// A cancelled run may be a person stopping the work and is never retried.
export function transientCheck(run, jobs) {
  if (!controllerCheck(run) || !firstAttempt(run, validation, run.head_sha) ||
      !["failure", "timed_out"].includes(run.conclusion) ||
      jobs.some((job) => job.head_sha !== run.head_sha || job.run_attempt !== 1 || job.status !== "completed")) return false;
  const failed = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion));
  return failed.length > 0 && failed.every((job) => {
    // A recorded promotion is the handoff even when cleanup then failed; a new check could only hide it.
    if (job.name === "handoff" && step(job, promotion)) return false;
    const steps = Array.isArray(job.steps) ? job.steps : [];
    const broken = steps.filter((s) => s.conclusion === "failure");
    if (broken.some((s) => !serviceStep(s.name))) return false;
    const timedOut = job.conclusion === "timed_out" ||
      (job.conclusion === "failure" && !broken.length && steps.some((s) => s.conclusion === "cancelled"));
    if (timedOut) return ["test", "deliver"].includes(job.name);
    return job.conclusion === "failure" && broken.length > 0;
  });
}

// The newest check with a title decides. Each earlier one must be a verified
// service failure, so a retry can never replace a red or attested result.
export async function decisiveCheck(github, checks) {
  const [latest, ...earlier] = [...checks].sort((a, b) => b.id - a.id);
  if (!latest || earlier.length > checkRetries) return null;
  for (const run of earlier) if (!transientCheck(run, await runJobs(github, run.id))) return null;
  return latest;
}

// An admitted paid attempt whose agent session never started: the Copilot CLI
// step was skipped, so no publication, retained candidate or detection
// verdict exists. A failed CLI step may still have recorded a no-op or an
// incomplete report, and the controller cannot read artifacts, so it stands.
// So does any completed session, a hold raised before inference or a cancellation.
// Only runner, network and install failures before the session are empty: the
// baseline, staging and integrity gates that also precede the CLI are results.
export const agentSetupSteps = new Set([
  "Set up job", "Setup Scripts", "Set runtime paths", "Checkout repository (gh-aw default)", "Create gh-aw temp directory",
  "Download activation artifact", "Setup Node", "Configure Git credentials", "Checkout PR branch", "Install GitHub Copilot CLI",
  "Install AWF binary", "Install Playwright CLI", "Install Playwright browsers", "Install Playwright CLI skills",
  "Download container images", "Start MCP Gateway", "Mount MCP servers as CLIs", "Install locked dependencies",
  "Install the test suite's Chromium"
]);
const agentSetup = (name) => agentSetupSteps.has(name) || name === "Complete job" ||
  /^(Post |Run actions\/(checkout|setup-node|download-artifact)@)/.test(name);
export async function emptyAttempt(github, run) {
  if (!firstAttempt(run, factory, run.head_sha) || !sha.test(run.head_sha) ||
      !["failure", "timed_out"].includes(run.conclusion)) return false;
  const jobs = await runJobs(github, run.id);
  const agent = jobs.filter((job) => job.name === "agent");
  const detection = jobs.filter((job) => job.name === "detection");
  const cli = Array.isArray(agent[0]?.steps) ? agent[0].steps.filter((s) => s.name === "Execute GitHub Copilot CLI") : [];
  const stopped = Array.isArray(agent[0]?.steps) ? agent[0].steps.filter((s) => ["failure", "cancelled"].includes(s.conclusion)) : [];
  if (!finishedJob(jobs, "queue", run.head_sha) || agent.length !== 1 || detection.length > 1 ||
      !["failure", "timed_out"].includes(agent[0].conclusion) || cli.length !== 1 || cli[0].conclusion !== "skipped" ||
      !stopped.length || !stopped.every((s) => agentSetup(s.name)) ||
      (detection[0] && !["success", "skipped"].includes(detection[0].conclusion)) ||
      jobs.some((job) => job.head_sha !== run.head_sha || job.run_attempt !== 1 || job.status !== "completed")) return false;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
  if (data.total_count !== data.artifacts.length || data.artifacts.some((a) => a.name.startsWith("factory-"))) return false;
  const published = await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "all", creator: bot, since: run.created_at, per_page: 100
  });
  return !published.some((item) => publishedBy(item) === run.id);
}

// One more paid attempt for the same key, after a quiet period, only when
// every earlier attempt is verified empty and the cap is not reached.
export async function paidRetry(github, attempts, now) {
  const [latest] = [...attempts].sort((a, b) => b.id - a.id);
  return Boolean(latest && now - Date.parse(latest.updated_at) >= paidRetryMs) && await retryRemains(github, attempts);
}

// The same check without the quiet period: whether the key is not yet spent.
export async function retryRemains(github, attempts) {
  if (!attempts.length || attempts.length > paidRetries || attempts.some((run) => run.status !== "completed")) return false;
  for (const run of attempts) if (!await emptyAttempt(github, run)) return false;
  return true;
}

async function reviewsPermitRepair(github, ref, head, requireFinding) {
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...ref, per_page: 100 });
  const lines = await github.paginate(github.rest.pulls.listReviewComments, { ...ref, per_page: 100 });
  if (reviews.some((review) => human(review) || review.state === "CHANGES_REQUESTED") || lines.some(human)) return false;
  return !requireFinding || lines.some((line) => reviewerFinding(line, head));
}

export async function unresolvedAppReview(github, number, head) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 });
  const reviews = appReviews(comments, head);
  return !comments.some(humanHold) && reviews.length === 1 && reviews[0].status === "completed" &&
    reviews[0].has_any_findings === true && reviews[0].has_unresolved_findings === true &&
    await reviewsPermitRepair(github, { ...repo, pull_number: number }, head, true);
}

function secondaryLine(thread, head, reviewId) {
  const [line] = thread.comments.nodes;
  if (thread.isResolved !== false || thread.isOutdated !== false || thread.comments.totalCount !== 1 ||
      typeof line?.id !== "string" || !line.id || line.author?.id !== copilot || line.lastEditedAt !== null ||
      line.pullRequestReview?.id !== reviewId || line.commit?.oid !== head) return null;
  return line;
}

// A retried primary review posts a new receipt. Only failures can be superseded.
export function currentReview(reviews) {
  return reviews.slice(0, -1).every((review) => review.status === "failed") ? reviews.at(-1) : null;
}

export const secondaryRounds = 2;
const overview = /^<!-- ccr-overview-v2 -->\n\n### (\u{1F7E2} Approval recommended|\u{1F7E1} Changes recommended|\u{1F535} Needs a closer look)\n/u;
const verdict = (review) => overview.exec(review.body?.replaceAll("\r\n", "\n") ?? "")?.[1];
// Only a round that neither rejected the commit nor used an unknown format
// can be superseded by a later approval of the same commit.
const supersedable = (review) => ["\u{1F535} Needs a closer look", "\u{1F7E2} Approval recommended"].includes(verdict(review));
// Any other Copilot review of this exact commit stands against it. Only the
// Copilot app can post one, and here it can only withhold a clearance.
export const copilotRejected = (decisions, head) => decisions.some((review) => review.is_copilot_code_review === true &&
  review.user?.node_id === copilot && review.commit_id === head && !supersedable(review));

// An inline comment is a concrete finding on the commit. Resolving its thread
// changes no code, so it stands against a primary retry or a clean primary verdict.
export async function copilotFindings(github, number, decisions, head) {
  const ids = new Set(decisions.filter((review) => review.is_copilot_code_review === true &&
    review.user?.node_id === copilot && review.commit_id === head).map((review) => review.id));
  if (!ids.size) return false;
  const lines = await github.paginate(github.rest.pulls.listReviewComments, { ...repo, pull_number: number, per_page: 100 });
  return lines.some((line) => ids.has(line.pull_request_review_id));
}

// The reviewer's own summary, as plain text, for the next round's context.
export function reviewConcern(body) {
  const [title = "", summary = ""] = (body ?? "").replaceAll("\r\n", "\n").replace(/<!--[\s\S]*?-->/g, "")
    .split(/\n\s*\n/).map((part) => part.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  return { heading: title.replace(/^#+\s*/, "").slice(0, 80) || "Unrecognized review", concern: summary.slice(0, 500) };
}

function ownerRequest(request) {
  return request.__typename === "ReviewRequestedEvent" && request.actor?.login === repo.owner &&
    request.actor.__typename === "User" && request.requestedReviewer?.id === copilot;
}

function copilotDecision(review, record, request, { number, head }) {
  return positive(review.id) && review.is_copilot_code_review === true && review.user?.type === "Bot" &&
    review.user.node_id === copilot && review.user.login === copilotLogin && review.commit_id === head &&
    review.pull_request_url === `https://api.github.com/repos/${repository}/pulls/${number}` &&
    Date.parse(review.submitted_at) >= Date.parse(request.createdAt) && review.state === "COMMENTED" &&
    record?.author?.id === copilot && typeof record.id === "string" && !!record.id && record.id === review.node_id &&
    record.commit?.oid === head && record.lastEditedAt === null && record.state === review.state &&
    record.submittedAt === review.submitted_at;
}

// A service failure is not a verdict. Require each actual owner request,
// immutable reviewer identity and exact revision in both GitHub APIs. An
// inconclusive summary earns one follow-up round, never an approval.
export async function secondaryReview(github, { number, head }, receipt, decisions) {
  const held = (reason) => ({ state: "held", reason });
  if (process.env.FACTORY_SECONDARY_REVIEW !== "copilot" || !receipt) return held("disabled");
  if (decisions.length > secondaryRounds) return held("exhausted");
  const { repository: { pullRequest: pr } } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) {
      pullRequest(number:$number) {
        headRefOid state isDraft locked reviewDecision reviewRequests(first:1) { totalCount }
        reviewThreads(first:5) { totalCount nodes { isResolved isOutdated comments(first:1) { totalCount nodes {
          id lastEditedAt author { ... on Bot { id } } pullRequestReview { id } commit { oid }
        } } } }
        timelineItems(last:10,itemTypes:[REVIEW_REQUESTED_EVENT,REVIEW_REQUEST_REMOVED_EVENT]) {
          pageInfo { hasPreviousPage }
          nodes { __typename ... on ReviewRequestedEvent {
            actor { login __typename } requestedReviewer { ... on Bot { id } } createdAt
          } }
        }
        reviews(last:3) { totalCount nodes { id state lastEditedAt submittedAt author { ... on Bot { id } } commit { oid } } }
      }
    }
  }`, { ...repo, number });
  if (pr?.state !== "OPEN" || pr.isDraft !== false || pr.locked !== false || pr.headRefOid !== head ||
      ![null, "APPROVED"].includes(pr.reviewDecision) || pr.reviewThreads.totalCount !== pr.reviewThreads.nodes.length ||
      pr.timelineItems.pageInfo.hasPreviousPage !== false ||
      pr.reviews.totalCount !== decisions.length || pr.reviews.nodes.length !== decisions.length) return held("invalid");
  const requests = pr.timelineItems.nodes;
  const threads = pr.reviewThreads.nodes;
  if (!requests.length && !decisions.length && !threads.length && pr.reviewRequests.totalCount === 0) return { state: "request" };
  if (requests.length !== decisions.length && requests.length !== decisions.length + 1) return held("invalid");
  // Each round answers its own request. A later round must follow the previous
  // answer; the first may predate the failed primary, as it reviews the same exact head.
  let since = null;
  for (const [i, request] of requests.entries()) {
    if (!ownerRequest(request) || (since !== null && !(Date.parse(request.createdAt) >= Date.parse(since)))) return held("invalid");
    if (i === decisions.length) break;
    if (!copilotDecision(decisions[i], pr.reviews.nodes[i], request, { number, head })) return held("invalid");
    since = decisions[i].submitted_at;
  }
  if (requests.length > decisions.length || pr.reviewRequests.totalCount !== 0) return held("pending");
  const review = decisions.at(-1);
  const record = pr.reviews.nodes.at(-1);
  const body = review.body?.replaceAll("\r\n", "\n") ?? "";
  const kind = verdict(review);
  // Inline comments are concrete, addressable findings under either cautionary heading.
  if (threads.length && kind && !kind.endsWith("Approval recommended")) {
    const ids = [];
    for (const thread of threads) {
      const line = secondaryLine(thread, head, record.id);
      if (!line || ids.includes(line.id)) return held("invalid");
      ids.push(line.id);
    }
    return { state: "findings", review: review.id, reviewNode: record.id, ids };
  }
  // Unknown formats, incomplete coverage and even one resolved thread never clear.
  if (threads.length) return held("invalid");
  if (/^<!-- ccr-overview-v2 -->\n\n### \u{1F7E2} Approval recommended\n\n[^\n]+\n\n\*\*No open issues\*\* \u{1F389}\n/u.test(body) &&
      !/files? not reviewed|unable to review|could not review|partial review|changes recommended|needs a closer look/i.test(body)) {
    // A summary-only rejection is still a rejection: a later approval cannot clear it.
    return decisions.slice(0, -1).every(supersedable) ? { state: "clear" } : held("rejected");
  }
  // A summary-only rejection can still ask for inline findings, which lead to a repair or a hold, never to clear.
  // Once the rounds are spent, a rejection in either one still stands: no primary retry may replace it.
  if (decisions.length >= secondaryRounds) return held(decisions.every(supersedable) ? "exhausted" : "rejected");
  return { state: "followup", round: decisions.length + 1, review: review.id, ...reviewConcern(body) };
}

async function failedEvaluation(github, item, base, comments, sourceBase) {
  const number = item.number;
  const ref = { ...repo, pull_number: number };
  const { data: pr } = await github.rest.pulls.get(ref);
  const head = pr.head.sha;
  const originalBase = await publicationBase(github, head, sourceBase, base);
  if (!eligibleProposal(pr, { number, head, base, originalBase }) || pr.requested_reviewers?.length || pr.requested_teams?.length) return null;
  const records = (await history(github, validation, pr.created_at)).filter(controllerCheck);
  const initial = await decisiveCheck(github, records.filter((run) => run.display_title === validationTitle(number, head)));
  if (!initial || !sha.test(initial.head_sha) || !firstAttempt(initial, validation, initial.head_sha)) return null;
  const deliveries = records.filter((run) => run.display_title === deliveryTitle(number, head) && run.head_sha === base);
  const delivery = deliveries.length ? await decisiveCheck(github, deliveries) : null;
  if ((deliveries.length && !delivery) || (delivery && (pr.draft || !verifiedHandoff(await runJobs(github, initial.id), initial.head_sha)))) return null;
  const resumed = delivery ? [delivery] : [];
  const check = delivery ?? initial;
  const reviews = appReviews(comments, head);
  const review = currentReview(reviews);
  // A Ready PR whose handoff failed only in cleanup after promotion is as
  // reviewed as a green one; verifiedHandoff proves the promotion.
  const promoted = check.conclusion === "success" ||
    (check.conclusion === "failure" && verifiedHandoff(await runJobs(github, check.id), check.head_sha));
  const fallback = !pr.draft && !resumed.length && promoted && review?.status === "failed" &&
    process.env.FACTORY_SECONDARY_REVIEW === "copilot";
  const validated = fallback ? check.head_sha : base;
  if (!firstAttempt(check, validation, validated) ||
      !(check.conclusion === "failure" || (!pr.draft && check.conclusion === "success"))) return null;
  if (validated !== base) {
    const { data } = await github.rest.repos.compareCommits({ ...repo, base: validated, head: base, per_page: 1 });
    if (data.status !== "ahead" || data.merge_base_commit?.sha !== validated) return null;
  }
  const jobs = await runJobs(github, check.id);
  const attest = finishedJob(jobs, "attest", validated);
  if (!attest) return null;
  const red = pr.draft || (resumed.length > 0 && !!finishedJob(jobs, "test", base, "failure"));
  const test = finishedJob(jobs, "test", validated, red ? "failure" : "success");
  if (!test) return null;
  let secondary;
  if (red) {
    const suite = "Build and test portfolio";
    if (check.conclusion !== "failure" ||
        !requiredSteps.filter((name) => ![suite, "Verify actual factory regression execution"].includes(name)).every((name) => step(test, name)) ||
        !step(test, suite, "failure") || test.steps.some((s) => s.conclusion === "failure" && s.name !== suite) ||
        !step(attest, "Verify candidate assertion failures")) return null;
  } else {
    if (!verifiedHandoff(jobs, validated) || !review) return null;
    if (fallback) {
      const decisions = await github.paginate(github.rest.pulls.listReviews, { ...ref, per_page: 100 });
      secondary = await secondaryReview(github, { number, head }, reviews[0].receipt, decisions);
      if (secondary.state !== "findings") return null;
    } else if (review.status !== "completed" || review.has_any_findings !== true) return null;
  }
  if (!await reviewsPermitRepair(github, ref, head, !red && !secondary)) return null;
  const { data: commit } = await github.rest.git.getCommit({ ...repo, commit_sha: head });
  if (commit.sha !== head || commit.parents.length !== 1 || commit.parents[0].sha !== originalBase) return null;
  return { reason: red ? "ci" : "review", evaluation: check.id, revision: head, branch: pr.head.ref, originalBase,
    ...(secondary && { secondary }) };
}

async function unfinished(github, run, issue, continuationOnly = false) {
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
  if (data.total_count !== data.artifacts.length) throw new Error("Incomplete return artifact evidence.");
  const pending = data.artifacts.filter((entry) => entry.name.startsWith("factory-pending-"));
  const offers = data.artifacts.filter((entry) => entry.name.startsWith("factory-continuation-"));
  if (offers.length) {
    const revision = /^factory-continuation-([0-9a-f]{64})$/.exec(offers[0].name)?.[1];
    if (process.env.FACTORY_CONTINUATIONS !== "true" || issue || !revision || offers.length !== 1 ||
        offers[0].expired !== false || run.display_title !== normalTitle || run.conclusion !== "failure" ||
        data.artifacts.some((entry) => /^factory-(pending|approved|return|unreviewed)-/.test(entry.name)) ||
        data.artifacts.filter((entry) => entry.name === "agent" && entry.expired === false).length !== 1) return null;
    const jobs = await runJobs(github, run.id);
    const agent = finishedJob(jobs, "agent", run.head_sha);
    const end = finishedJob(jobs, "conclusion", run.head_sha, "failure");
    if (!["queue", "detection", "safe_outputs"].every((name) => finishedJob(jobs, name, run.head_sha)) ||
        !step(end, "Record incomplete") || !step(agent, "Preserve unreviewed candidate") ||
        !step(agent, "Confirm deliberate continuation") || !step(agent, "Execute GitHub Copilot CLI")) return null;
    return { reason: "continue", revision, evaluation: run.id };
  }
  if (continuationOnly) return null;
  if (!issue && pending.length === 1 && !pending[0].expired) {
    const revision = pending[0].name.slice("factory-pending-".length);
    if (!/^[a-f0-9]{64}$/.test(revision)) return null;
    const checks = (await history(github, validation, run.created_at)).filter((check) =>
      controllerCheck(check) && check.display_title === checkpointTitle(run.id, revision));
    const [check] = checks;
    if (checks.length !== 1 || !firstAttempt(check, validation, run.head_sha) || check.conclusion !== "failure") return null;
    const jobs = await runJobs(github, check.id);
    const test = finishedJob(jobs, "test", run.head_sha, "failure");
    const attest = finishedJob(jobs, "attest", run.head_sha);
    if (!test || !attest || !step(test, "Build and test portfolio", "failure") ||
        !step(test, "Independently reproduce new factory regressions on unfixed source") ||
        test.steps.some((entry) => entry.conclusion === "failure" && entry.name !== "Build and test portfolio") ||
        !step(attest, "Verify candidate assertion failures")) return null;
    return { reason: "checkpoint", revision, evaluation: check.id };
  }
  const evidence = data.artifacts.filter((artifact) => artifact.name.startsWith("factory-return-"));
  if (issue && !evidence.length && !issue.body.includes("Factory return:")) {
    // An automatic finding is evidence for one fresh investigation, never a patch.
    const publisher = publication(issue)?.publishing_job;
    if (issue.user.type !== "Bot" || issue.locked !== false || issue.comments !== 0 || publisher?.key !== "safe_outputs") return null;
    const jobs = await runJobs(github, run.id);
    const job = finishedJob(jobs, "safe_outputs", run.head_sha);
    if (!job || !positive(job.id) || String(job.id) !== publisher.check_run_id ||
        !(Date.parse(job.started_at) <= Date.parse(issue.created_at) && Date.parse(issue.created_at) <= Date.parse(job.completed_at)) ||
        !["queue", "agent", "detection", "conclusion"].every((name) => finishedJob(jobs, name, run.head_sha))) return null;
    const revision = createHash("sha256").update(JSON.stringify([issue.title, issue.body])).digest("hex");
    return { reason: "finding", revision, evaluation: run.id };
  }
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
export async function findRepair(github, items, { base, now = Date.now(), currentId, key } = {}) {
  const since = new Date(now - repairHistoryMs).toISOString();
  const runs = await history(github, factory, since);
  const candidates = items.filter((item) => item.user?.login === bot && item.title?.startsWith("[factory] "))
    .sort((a, b) => a.number - b.number);
  const parent = key && Number(key.split("-")[1]);
  let spent = null;
  for (const item of candidates) {
    if (key && parent !== item.number) continue;
    let result;
    try {
      result = await repairFor(github, item, items, runs, base, currentId, now, key);
    } catch (error) {
      if (error instanceof OrderHold) continue;
      throw error;
    }
    if (!result || (key && result.key !== key)) continue;
    if (!result.attempt || key) return result;
    spent ??= result;
  }
  if (!parent) {
    // A verified red checkpoint can belong to a successful source workflow.
    // Search by evaluation rather than assuming the latest failure owns it.
    const checks = runs.some((run) => run.conclusion === "success" && run.display_title?.startsWith("Portfolio "))
      ? (await history(github, validation, since)).filter(controllerCheck) : [];
    const ids = checks.filter((check) => check.conclusion === "failure")
      .map((check) => Number(/^Validate checkpoint ([1-9]\d*) at [a-f0-9]{64}$/.exec(check.display_title)?.[1])).filter(positive);
    const [prior, ...older] = runs.filter((r) => r.display_title === normalTitle && r.conclusion === "failure" && r.id !== currentId)
      .sort((a, b) => b.id - a.id);
    if (prior) ids.push(prior.id);
    const ordinary = new Set(ids);
    // Look past newer failures only for deliberate handoffs. A generic old
    // rejected candidate must not become eligible through the wider lookup.
    if (older.length && process.env.FACTORY_CONTINUATIONS === "true") {
      base ??= (await github.rest.repos.getBranch({ ...repo, branch: "main" })).data.commit.sha;
      for (const run of older) if (firstAttempt(run, factory, base)) ids.push(run.id);
    }
    for (const id of new Set(ids)) {
      const run = runs.find((entry) => entry.id === id);
      if (!run || items.some((entry) => entry.user?.login === bot && publishedBy(entry) === id)) continue;
      try {
        const result = await repairFor(github, null, items, runs, base, currentId, now, key, run, !ordinary.has(id));
        if (!result || (key && result.key !== key)) continue;
        if (!result.attempt || key) return result;
        spent ??= result;
      } catch (error) {
        if (!(error instanceof OrderHold)) throw error;
      }
    }
  }
  return spent;
}

// Parking and unparking move updated_at without touching the finding. Before its
// first repair, accept only an unedited body and label or notification events.
// Any other activity (a rename, close, assignment or reference) still needs supervision.
const untouchedLabels = ["parked", "software-factory", "factory-project:portfolio"];
async function untouchedFinding(github, item) {
  if (item.updated_at === item.created_at) return true;
  const { repository: record } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) { issue(number:$number) { lastEditedAt } }
  }`, { ...repo, number: item.number });
  if (!record?.issue || record.issue.lastEditedAt !== null) return false;
  const events = await github.paginate(github.rest.issues.listEventsForTimeline, { ...repo, issue_number: item.number, per_page: 100 });
  return events.every((entry) => ["mentioned", "subscribed"].includes(entry.event) ||
    (["labeled", "unlabeled"].includes(entry.event) && untouchedLabels.includes(entry.label?.name)));
}

async function repairFor(github, item, items, runs, base, currentId, now, selectedKey, unpublished, continuationOnly = false) {
  if (item && (!allowedLabels(item) || item.locked || !positive(item.number) || item.user?.login !== bot ||
      item.state !== "open" || !item.title.startsWith("[factory] "))) return null;
  const source = item && publishedBy(item);
  if (item && !source) return null;
  const run = item ? runs.find((candidate) => candidate.id === source) : unpublished;
  if (!run || (run.display_title !== normalTitle && !ticketForRun(run)) || !sha.test(run.head_sha)) return null;
  if (!base) base = (await github.rest.repos.getBranch({ ...repo, branch: "main" })).data.commit.sha;
  if (item ? !await publicationProof(github, run, item, runs) : !firstAttempt(run, factory, base)) return null;
  const ticket = await verifyTicket(github, run, items, now);
  // Both scheduling and paid admission reconstruct the family here. A
  // single-attempt trial cannot grant another writer through a rejection.
  if (ticket?.reporter || ticket?.contract) return null;
  const root = item?.number ?? 0;
  const finding = item && !item.pull_request ? root : null;
  const branches = [];
  const revisions = new Set();
  let origin = run;
  let last = null;
  // Follow the authenticated family forward, never a replacement title in
  // isolation. Each new leg needs a different, independently rejected input.
  while (true) {
    const comments = item ? await github.paginate(github.rest.issues.listComments, {
      ...repo, issue_number: item.number, per_page: 100
    }) : [];
    if (comments.some(humanHold)) return null;
    const failure = item?.pull_request ? await failedEvaluation(github, item, base, comments, origin.head_sha)
      : await unfinished(github, origin, item, continuationOnly && origin === run);
    if (!failure || revisions.has(failure.revision)) return last;
    if (!item?.pull_request && failure.reason !== "finding" && origin.head_sha !== base) {
      // A numbered retained patch must still reproduce byte-for-byte on the
      // descendant in prepareReturn, before paid admission and on attestation.
      if (!root) return last;
      const { data } = await github.rest.repos.compareCommits({ ...repo, base: origin.head_sha, head: base, per_page: 1 });
      if (data.status !== "ahead" || data.merge_base_commit?.sha !== origin.head_sha) return null;
    }
    revisions.add(failure.revision);
    const number = item?.number ?? branches.at(-1)?.number ?? root;
    if (failure.branch) {
      if (branches.some((prior) => prior.branch === failure.branch)) return null;
      branches.push({ number, branch: failure.branch, revision: failure.revision, originalBase: failure.originalBase });
    }
    const key = `${failure.reason}-${root}-${origin.id}-${failure.evaluation}-${failure.revision}`;
    const attempts = runs.filter((r) => r.display_title === prefix + key && (!currentId || r.id < currentId) &&
      r.event === "workflow_dispatch" && r.actor?.login === bot);
    // A retry keeps the key. Every earlier attempt must be a verified empty
    // run, so no completed session's result can be replaced by a re-roll.
    const [latest, ...earlier] = [...attempts].sort((a, b) => b.id - a.id);
    if (earlier.length > paidRetries) throw new OrderHold("Ambiguous repair attempts.");
    for (const prior of earlier) if (!await emptyAttempt(github, prior)) throw new OrderHold("Ambiguous repair attempts.");
    const retry = await paidRetry(github, attempts, now);
    const attempt = retry ? undefined : latest;
    // Linking a draft can change updated_at, but not the pinned finding digest.
    if (failure.reason === "finding" && (comments.length || (!attempts.length && !await untouchedFinding(github, item)))) return null;
    last = { ...failure, number, source: origin.id, base, key, branches, finding, round: revisions.size,
      ...(last?.reason === "revise" && failure.reason === "revise" && { priorRevision: last.revision }),
      ...(!item?.pull_request && origin.head_sha !== base && { retainedBase: origin.head_sha }),
      ...(ticket && { ticket }), ...(attempt && { attempt: attempt.id, stopped: attempt.status === "completed" }),
      ...(retry && { retry: attempts.length }) };
    if (!last.stopped || selectedKey === key || attempt.id <= origin.id ||
        !firstAttempt(attempt, factory, attempt.head_sha) || !sha.test(attempt.head_sha)) return last;
    const proposals = items.filter((entry) => entry.pull_request && entry.user?.login === bot && publishedBy(entry) === attempt.id);
    if (proposals.length === 1) {
      const [proposal] = proposals;
      if (!allowedLabels(proposal) || proposal.locked || proposal.state !== "open" ||
          !await publicationProof(github, attempt, proposal, runs)) return last;
      item = proposal;
    } else if (!proposals.length && attempt.conclusion === "failure") {
      const agent = finishedJob(await runJobs(github, attempt.id), "agent", attempt.head_sha);
      if (!agent || !step(agent, "Preserve rejected candidate")) return last;
      item = null;
    } else return last;
    origin = attempt;
  }
}

export async function replacementParent(github, run, target, queue) {
  if (run.display_title === normalTitle || ticketForRun(run)) return null;
  if (!run.display_title?.startsWith(prefix)) throw new Error("Unrecognized automatic Portfolio run.");
  const items = queue ?? await github.paginate(github.rest.issues.listForRepo, {
    ...repo, state: "open", labels: "software-factory", per_page: 100
  });
  const others = projectItems(items, "portfolio").filter((item) => item.number !== target.number);
  const parent = await findRepair(github, others, { base: target.base, key: run.display_title.slice(prefix.length) });
  if (!parent || parent.attempt !== target.source || prefix + parent.key !== run.display_title || run.event !== "workflow_dispatch") {
    if (queue) return false;
    throw new Error("Repair parent, evaluation or hold changed.");
  }
  return parent;
}

export async function repairStatus(github, items, now = Date.now()) {
  const result = await findRepair(github, items, { now });
  if (!result) return null;
  const { reason, evaluation, attempt, stopped, round } = result;
  const status = { reason, evaluation, round };
  const replacement = attempt && items.find((item) => item.pull_request && item.user?.login === bot && publishedBy(item) === attempt);
  if (!replacement) {
    if (!attempt) return { ...status, state: "queued" };
    return { ...status, state: stopped ? "stopped" : "requested", attempt };
  }
  if (!attempt || !replacement.pull_request || replacement.user?.login !== bot || !allowedLabels(replacement) ||
      publishedBy(replacement) !== attempt) return null;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: replacement.number });
  if (!factoryProposal(pr)) return null;
  const [latest] = (await history(github, validation, pr.created_at))
    .filter((run) => controllerCheck(run) && run.display_title === validationTitle(pr.number, pr.head.sha))
    .sort((a, b) => b.id - a.id);
  const failed = (latest?.status === "completed" && latest.conclusion !== "success") ||
    (!latest && stopped && (await github.rest.actions.getWorkflowRun({ ...repo, run_id: attempt })).data.conclusion !== "success");
  return { ...status, state: failed ? "stopped" : "proposed", attempt };
}

function reviewerFinding(comment, head) {
  return comment.user?.login === `${reviewer}[bot]` && comment.user.type === "Bot" &&
    comment.commit_id === head && !comment.in_reply_to_id && typeof comment.body === "string" && comment.body.trim();
}

export async function reviewFeedback(github, repair) {
  const comments = await github.paginate(github.rest.pulls.listReviewComments, { ...repo, pull_number: repair.number, per_page: 100 });
  const findings = repair.secondary ? comments.filter((line) => line.user?.node_id === copilot && line.user.type === "Bot" &&
    line.pull_request_review_id === repair.secondary.review && repair.secondary.ids.includes(line.node_id) &&
    line.commit_id === repair.revision && !line.in_reply_to_id && line.body?.trim())
    : comments.filter((comment) => reviewerFinding(comment, repair.revision));
  if (repair.secondary) {
    // REST can update timestamps when publishing a review. GraphQL identifies
    // actual edits; compare its current text with the REST feedback as well.
    const { repository: { pullRequest: pr } } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
      repository(owner:$owner, name:$repo) {
        pullRequest(number:$number) {
          headRefOid state isDraft locked
          reviewThreads(first:5) { totalCount nodes { isResolved isOutdated comments(first:1) { totalCount nodes {
            id lastEditedAt body path line author { ... on Bot { id } }
            pullRequestReview { id } commit { oid }
          } } } }
        }
      }
    }`, { ...repo, number: repair.number });
    const threads = pr?.reviewThreads;
    const remaining = new Map(findings.map((line) => [line.node_id, line]));
    if (findings.length !== repair.secondary.ids.length || pr?.headRefOid !== repair.revision ||
        pr.state !== "OPEN" || pr.isDraft !== false || pr.locked !== false ||
        threads.totalCount !== threads.nodes.length || threads.nodes.length !== findings.length ||
        remaining.size !== findings.length) throw new Error("Secondary review feedback changed.");
    for (const thread of threads.nodes) {
      const line = secondaryLine(thread, repair.revision, repair.secondary.reviewNode);
      const finding = line && remaining.get(line.id);
      if (!finding || finding.body !== line.body || finding.path !== line.path || finding.line !== line.line) {
        throw new Error("Secondary review feedback changed.");
      }
      remaining.delete(line.id);
    }
  }
  if (!findings.length) throw new Error("No exact-head findings available to give the repair team.");
  return findings.slice(0, 5).map(({ path, line, body }) => ({ path, line, finding: body.slice(0, 1200) }));
}
