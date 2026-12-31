import { repository } from "./factory-dashboard.mjs";
import { publicationBase, ticketForRun, verifyProposalScope } from "./factory-orders.mjs";
import { OrderHold } from "./factory-quality-gate.mjs";
import {
  appReviews, publicationProof, checkRetries, controllerCheck, copilotFindings, copilotRejected, currentReview, decisiveCheck, deliveryTitle, eligibleProposal, finishedJob, firstAttempt,
  history, humanHold, publishedBy, replacementParent, runJobs, transientCheck, validationTitle, verifiedHandoff, copilot, secondaryReview
} from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const workflow = "test-portfolio.yml";
const sha = /^[a-f0-9]{40}$/;
const id = (value) => Number.isSafeInteger(value) && value > 0;
const marker = (head) => `<!-- factory-handoff:${head} -->`;
const activity = (run) => ({ id: run.id, status: run.status, createdAt: run.created_at });
const needsApproval = (run) => run.actor?.login === bot && run.run_attempt === 1 &&
  run.status === "completed" && run.conclusion === "action_required";
// PR CI is not controller evidence: the trusted check already passed. Re-run
// its failed jobs once; a second failure on the same run stands.
const rerunnable = (run) => run.run_attempt === 1 && run.status === "completed" && ["failure", "timed_out"].includes(run.conclusion);

// A PR event and the trusted dispatch are different workflow runs. The
// former may be waiting for GitHub approval with no check runs at all.
export async function nativeCheck(github, { number, head, originalBase, base }) {
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo, workflow_id: workflow, event: "pull_request", head_sha: head, per_page: 100
  });
  if (data.total_count !== data.workflow_runs.length) throw new Error("Incomplete PR workflow evidence.");
  if (data.workflow_runs.some((run) => !run.pull_requests?.length)) return null;
  const runs = data.workflow_runs.filter((run) => run.pull_requests.some((pr) => pr.number === number));
  if (!runs.some((run) => run.actor?.login === bot)) return null;
  for (const run of runs) {
    const [pr] = run.pull_requests;
    if (!id(run.id) || !id(run.repository?.id) || run.event !== "pull_request" ||
        run.repository.full_name !== repository || run.head_repository?.full_name !== repository ||
        run.path !== `.github/workflows/${workflow}` || run.head_sha !== head || run.pull_requests.length !== 1 ||
        pr.head?.sha !== head || pr.head.ref !== run.head_branch || !run.head_branch?.startsWith("factory/") ||
        pr.base?.ref !== "main" || ![originalBase, base].includes(pr.base.sha) ||
        pr.head.repo?.id !== run.repository.id || pr.base.repo?.id !== run.repository.id) return null;
  }
  // Opening, labeling and promoting can produce distinct runs for one head.
  // An unrelated PR sharing the commit cannot supply or receive approval.
  return runs.find((r) => r.status === "completed" && r.conclusion !== "success" && !needsApproval(r)) ??
    runs.find(needsApproval) ?? runs.find((r) => r.status !== "completed") ?? runs[0];
}

export async function verifyHandoff(github, target) {
  const { data: validation } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: target.resume });
  if (validation.id !== target.resume || validation.display_title !== validationTitle(target.number, target.head) ||
      !firstAttempt(validation, workflow, validation.head_sha) || !sha.test(validation.head_sha) ||
      !["failure", "success"].includes(validation.conclusion) ||
      !verifiedHandoff(await runJobs(github, validation.id), validation.head_sha)) {
    throw new Error("No verified draft handoff on the published revision.");
  }
}

export const codexRetries = 2;
export const codexCooldownMs = 6 * 3_600_000;
export const followupMarker = (head, round) => `<!-- factory-review-followup:${head}:${round} -->`;
const retryRequest = (comment) => comment.user?.login === repo.owner && comment.user.type === "User" &&
  comment.created_at === comment.updated_at && comment.body?.trim() === "@codex review";

// A quota or service failure is retried as the owner, with a cooldown and a
// hard cap. Never while a human review exists or a request is unanswered.
function codexRetry(comments, reviews, decisions, now) {
  const first = comments.find((comment) => comment.id === reviews[0]?.receipt?.id);
  const latest = reviews.at(-1).receipt;
  if (!Number.isFinite(Date.parse(first?.created_at)) || !latest || decisions.some((review) => review.user?.type !== "Bot")) return null;
  const requests = comments.filter((comment) => retryRequest(comment) && Date.parse(comment.created_at) > Date.parse(first.created_at));
  if (requests.length >= codexRetries) return null;
  const quiet = Math.max(Date.parse(latest.at), ...requests.map((comment) => Date.parse(comment.created_at)));
  return now - quiet >= codexCooldownMs ? requests.length + 1 : null;
}

export async function externalGate(github, target, now = Date.now()) {
  const { number, head } = target;
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 });
  const reviews = appReviews(comments, head);
  const review = currentReview(reviews);
  if (comments.some(humanHold) || (reviews.length && !review)) return { state: "held" };
  const decisions = await github.paginate(github.rest.pulls.listReviews, { ...repo, pull_number: number, per_page: 100 });
  if (decisions.some((review) => review.state === "CHANGES_REQUESTED")) return { state: "held" };
  // The app can set both finding flags when a quota error prevents any review.
  const failed = review?.status === "failed";
  const secondary = failed && await secondaryReview(github, target, reviews[0].receipt, decisions);
  if (failed && secondary.state === "findings") return { state: "findings" };
  if (review?.status === "completed" && (review.has_any_findings || review.has_unresolved_findings)) {
    return { state: "findings" };
  }
  // A clean primary retry never clears a commit the secondary reviewer rejected or annotated.
  const rejected = copilotRejected(decisions, head) || await copilotFindings(github, number, decisions, head);
  if (!failed && rejected) return { state: "held" };
  const native = await nativeCheck(github, target);
  if (!native) return { state: "held" };
  const rerun = rerunnable(native) ? { handoff: { ...target, rerun: native.id } } : {};
  const approval = needsApproval(native);
  const notice = comments.some((c) => c.user?.login === bot && c.body.includes(marker(head)));
  const approve = (request) => ({ handoff: { number, head, base: target.base, originalBase: target.originalBase,
    approval: approval ? native.id : null, notice: approval && !notice, ...request } });
  if (failed) {
    const stuck = { state: "review-failed", receipt: review.receipt };
    // Checks the owner has not approved yet can still run; review waits for them.
    if (approval) return { ...stuck, native: native.id, ...approve({ reviewRequest: false, ownerRequest: false }) };
    if (native.status !== "completed" || native.conclusion !== "success") return { ...stuck, ...rerun };
    // GraphQL can lag the REST inline comments; any annotation keeps the commit off the fast path.
    if (secondary.state === "clear") return rejected ? stuck : { state: "clear", secondary: true };
    if (secondary.state === "request") return { ...stuck, handoff: { ...target, secondary: review.receipt.id } };
    if (secondary.state === "followup") {
      const { round, heading, concern } = secondary;
      return { ...stuck, handoff: { ...target, secondary: review.receipt.id, round, followup: { review: secondary.review, heading, concern } } };
    }
    // An authenticated rejection or inline finding stands even when secondary review is disabled or its evidence is invalid.
    const retry = !["pending", "rejected"].includes(secondary.reason) && !rejected &&
      codexRetry(comments, reviews, decisions, now);
    return retry ? { ...stuck, handoff: { ...target, codexRetry: retry } } : stuck;
  }
  const missing = !reviews.length;
  const requestedBy = (login) => comments.some((c) => c.user?.login === login && c.body.trim() === "@codex review");
  const ownerRequest = missing && !requestedBy(repo.owner);
  const reviewRequest = ownerRequest && !requestedBy(bot);
  if (native.status === "completed" && !approval && native.conclusion !== "success") return { state: "held", native: native.id, ...rerun };
  if (missing || approval) {
    return { state: approval ? "approval" : "review-needed", native: native.id, ...approve({ reviewRequest, ownerRequest }) };
  }
  if (review.status !== "completed" || review.has_any_findings !== false || review.has_unresolved_findings !== false) {
    return { state: "review" };
  }
  if (native.status !== "completed") return { state: "checks", native: native.id, check: activity(native) };
  return { state: "clear" };
}

// Whether requestHandoff will write anything for this order. Discovery treats
// only such handoffs as live; an exhausted or unanswered request can be parked.
export function handoffActs(order, delegated) {
  if (order.secondary || order.codexRetry || order.rerun) return Boolean(delegated);
  const request = delegated ? order.ownerRequest : order.reviewRequest;
  return Boolean(request || (order.approval && (delegated || order.notice)));
}

// Called only in the trusted controller, after proving the exact bot PR
// passed test + attest. Never use the agent or merge token for approvals.
export async function requestHandoff(github, order, delegated) {
  const { number, head, approval, reviewRequest, ownerRequest, notice } = order;
  const request = delegated ? ownerRequest : reviewRequest;
  const owned = order.secondary || order.codexRetry || order.rerun;
  if (owned && !delegated) {
    console.warn("A secondary Copilot request, primary review retry or PR CI re-run needs the delegated owner.");
    return;
  }
  if (!handoffActs(order, delegated)) return;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (pr.draft !== false || pr.locked === true || !eligibleProposal(pr, order) || pr.requested_reviewers?.length || pr.requested_teams?.length) {
    throw new Error("PR changed or was held before requesting checks.");
  }
  if (delegated) {
    const { data: actor } = await github.rest.users.getAuthenticated();
    if (actor.login !== repo.owner || actor.type !== "User") throw new Error("Unexpected handoff identity.");
  }
  const comment = (body) => github.rest.issues.createComment({ ...repo, issue_number: number, body });
  if (owned) {
    await requireLiveHandoff(github, order);
    if (order.rerun) {
      const native = await nativeCheck(github, order);
      if (native?.id !== order.rerun || native.head_branch !== pr.head.ref || !rerunnable(native)) {
        throw new Error("Not a failed first-attempt Portfolio PR check.");
      }
      return github.request("POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs", { ...repo, run_id: order.rerun });
    }
    if (order.codexRetry) return comment("@codex review");
    if (order.round > 1 && !pr.body?.includes(followupMarker(head, order.round))) throw new Error("Missing review follow-up context.");
    await github.graphql(`mutation($input:RequestReviewsInput!) {
      requestReviews(input:$input) { pullRequest { number } }
    }`, { input: { pullRequestId: pr.node_id, botIds: [copilot], union: true } });
    return;
  }
  if (approval && delegated) {
    const native = await nativeCheck(github, order);
    if (native?.id !== approval || native.head_branch !== pr.head.ref || !needsApproval(native) ||
        (await runJobs(github, approval)).length) {
      throw new Error("Not an unstarted, approval-required Portfolio test run.");
    }
    await github.request("POST /repos/{owner}/{repo}/actions/runs/{run_id}/approve", { ...repo, run_id: approval });
  } else if (notice && approval) {
    await comment(`${marker(head)}\nGitHub requires a repository writer to **Approve workflows to run** on this PR. ` +
      `[PR checks](https://github.com/${repository}/actions/runs/${approval}) have not run yet. ` +
      "The factory will pick this up automatically after checks and independent review pass.");
  }
  if (request) await comment("@codex review");
}

// Recompute the gate from a clean target, so a stale order can't carry fields.
async function requireLiveHandoff(github, order) {
  const { number, head, base, originalBase, source } = order;
  const live = (await externalGate(github, { number, head, base, originalBase, source })).handoff ?? {};
  if (!(order.secondary || order.codexRetry || order.rerun) || live.secondary !== order.secondary || live.round !== order.round ||
      live.codexRetry !== order.codexRetry || live.rerun !== order.rerun) {
    throw new Error("Independent review eligibility changed.");
  }
  return live;
}

const plain = (text) => text.replaceAll("<", "&lt;").replace(/[@#](?=\w)/g, "$&\u200b");

// The decisive controller validation of this exact head, accepted only when it
// verified the handoff: green, or failed solely in cleanup after promotion.
async function trustedValidation(github, runs, number, head) {
  const initial = await decisiveCheck(github, runs.filter((run) => controllerCheck(run) && run.display_title === validationTitle(number, head)));
  return initial && sha.test(initial.head_sha) && firstAttempt(initial, workflow, initial.head_sha) &&
    ["failure", "success"].includes(initial.conclusion) && verifiedHandoff(await runJobs(github, initial.id), initial.head_sha) ? initial : null;
}

// Runs with the repository token before the owner's re-request. Copilot code
// review reads the description, never PR comments, so the evidence goes there.
export async function publishFollowup(github, order) {
  if (!order.followup || !(order.round > 1)) return "No review follow-up.";
  const { number, head, round } = order;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (pr.draft !== false || pr.locked === true || !eligibleProposal(pr, order)) throw new Error("PR changed or was held before review follow-up.");
  const mark = followupMarker(head, round);
  if (pr.body?.includes(mark)) return `Review follow-up ${round} already published on #${number}.`;
  const { followup } = await requireLiveHandoff(github, order);
  const trusted = await trustedValidation(github, await history(github, workflow, pr.created_at), number, head);
  const native = await nativeCheck(github, order);
  const link = (id) => `[run ${id}](https://github.com/${repository}/actions/runs/${id})`;
  const evidence = [
    trusted && `- Trusted controller validation passed in ${link(trusted.id)}: build, data-script tests, the Playwright suite, ` +
      "and an independent check that each new regression spec fails on the unfixed source and passes on this commit.",
    native?.conclusion === "success" && `- Pull-request CI passed in ${link(native.id)}.`,
    "- Automated browser tests run on Chromium only. WebKit, Firefox and real devices are not covered."
  ].filter(Boolean);
  const section = [
    mark,
    `## Independent review follow-up (round ${round})`,
    "",
    `The previous automated review of \`${head.slice(0, 7)}\` ended with **${plain(followup.heading)}** and no inline comments:`,
    "",
    `> ${plain(followup.concern) || "No summary was provided."}`,
    "",
    "Evidence the Factory verified for this exact commit:",
    ...evidence,
    "",
    "Reviewer: please give a decisive assessment of the diff. File each remaining concern as an inline comment on the line it affects, " +
      "naming the behavior at risk and the check that would settle it, or state that no concerns remain."
  ].join("\n");
  // The evidence lookups take time: write only onto the description they were checked against,
  // and only while requestHandoff would still act on the PR.
  const { data: current } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (current.body !== pr.body || current.head?.sha !== pr.head?.sha || current.draft !== false || current.locked === true ||
      current.requested_reviewers?.length || current.requested_teams?.length ||
      !eligibleProposal(current, order)) throw new Error("PR changed during review follow-up; retrying on the next tick.");
  await github.rest.pulls.update({ ...repo, pull_number: number, body: `${pr.body ?? ""}\n\n${section}\n` });
  return `Published review follow-up ${round} on #${number}.`;
}

// Proof of drift: main left the run's dispatch base before the failing job
// finished. A later, unrelated advance cannot explain the failure.
async function mainLeft(github, from, job) {
  const by = Date.parse(job?.completed_at);
  if (!Number.isFinite(by)) return false;
  const { data } = await github.request("GET /repos/{owner}/{repo}/activity", { ...repo, ref: "refs/heads/main", per_page: 100 });
  return Array.isArray(data) && data.some((entry) => entry.ref === "refs/heads/main" && entry.before === from &&
    entry.after !== from && Date.parse(entry.timestamp) <= by);
}

export const deliveryStep = "Recheck the reviewed merge, deliver and confirm Pages";
export const driftReport = "Report that main moved before delivery";
export const validationGates = ["Verify the factory draft from trusted main", "Check out the exact draft merge without write credentials"];
export const validationDrift = "Report that main moved before validation";

// The trusted step that failed must itself report that its base comparison failed.
function reported(job, failing, report) {
  const failed = Array.isArray(job?.steps) ? job.steps.filter((s) => s.conclusion === "failure") : [];
  return failed.length === 1 && failing.includes(failed[0].name) && job.steps.some((s) => s.name === report && s.conclusion === "success");
}
const reportedDrift = (job) => reported(job, [deliveryStep], driftReport);

// Permit one more integration for a different base, never for a failed
// test, missing attestation, unchanged head/base pair, partial rollout or a
// failure that main's recorded history does not show it could have caused.
async function movedDuringValidation(github, last, currentBase) {
  if (last.head_sha === currentBase || !firstAttempt(last, workflow, last.head_sha) || last.conclusion !== "failure") return false;
  const jobs = await runJobs(github, last.id);
  const test = finishedJob(jobs, "test", last.head_sha, "failure");
  if (!test) {
    const deliver = finishedJob(jobs, "deliver", last.head_sha, "failure");
    return verifiedHandoff(jobs, last.head_sha) && reportedDrift(deliver) && mainLeft(github, last.head_sha, deliver);
  }
  return reported(test, validationGates, validationDrift) &&
    test.steps.some((s) => s.name === "Install dependencies" && s.conclusion === "skipped") && mainLeft(github, last.head_sha, test);
}

// At most one integration lost to a moving base and one to a service
// failure. A merge closes the PR, so a partial rollout is never retried.
async function deliveryRetry(github, previous, currentBase) {
  let moved = 0;
  let transient = 0;
  for (const run of previous) {
    if (await movedDuringValidation(github, run, currentBase)) moved++;
    else if (transientCheck(run, await runJobs(github, run.id))) transient++;
    else return false;
  }
  return moved <= 1 && transient <= checkRetries;
}

// Reconcile ready proposals independently of discovery slots and the
// 24-hour draft search. Only the existing authenticated publication qualifies.
// `live` lists every PR this or a later tick can still advance, so parking
// leaves them alone; PRs left unevaluated behind a request count as live.
export async function deliveryPlan(github, items, delegated = false) {
  let pending = null;
  let rank = -1;
  const live = [];
  const proposals = [...items].filter((item) => item.pull_request && item.user?.login === bot).sort((a, b) => a.number - b.number);
  for (const [i, item] of proposals.entries()) {
    try {
      const plan = await planProposal(github, items, item);
      if (plan?.request) return { ...plan, live: [...live, ...proposals.slice(i).map((entry) => entry.number)] };
      const acts = Boolean(plan?.handoff && handoffActs(plan.handoff, delegated));
      if (acts) live.push(item.number);
      // One handoff runs per tick, so one that cannot act must not starve one that can.
      const next = acts ? 2 : plan?.handoff ? 1 : 0;
      if (plan && next > rank) [pending, rank] = [plan, next];
    } catch (error) {
      if (!(error instanceof OrderHold)) throw error;
      if (!pending) [pending, rank] = [{ status: { number: item.number, state: "held" } }, 0];
    }
  }
  return pending && { ...pending, live };
}

async function planProposal(github, items, item) {
  const source = publishedBy(item);
  if (!source) return null;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: item.number });
  if (pr.draft !== false) return null;
  // requestHandoff refuses a locked PR, so never plan review or CI recovery for one.
  if (pr.locked === true) return { status: { number: item.number, state: "held" } };
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: source });
  if (!sha.test(run.head_sha) || run.id !== source || !await publicationProof(github, run, pr) ||
      (run.display_title !== "Portfolio software factory" && !run.display_title?.startsWith("Portfolio repair ") && !ticketForRun(run))) return null;
  const { data: main } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
  const originalBase = await publicationBase(github, pr.head.sha, run.head_sha, main.commit.sha);
  const target = { number: item.number, head: pr.head.sha, source, base: run.head_sha };
  const status = (state, evidence = {}) => ({ status: { number: item.number, state, ...evidence } });
  if (main.protected !== false || !sha.test(main.commit.sha) || pr.requested_reviewers?.length || pr.requested_teams?.length ||
      !eligibleProposal(pr, { ...target, originalBase, base: main.commit.sha })) return status("held");
  const parent = await replacementParent(github, run, target, items);
  if (parent === false) return status("held");
  await verifyProposalScope(github, run, pr, parent, items);
  const runs = (await history(github, workflow, pr.created_at)).filter(controllerCheck);
  const initial = await trustedValidation(github, runs, target.number, target.head);
  if (!initial) return status("held");
  const previous = runs.filter((entry) => entry.display_title === deliveryTitle(target.number, target.head)).sort((a, b) => b.id - a.id);
  if (previous.length) {
    const [last] = previous;
    if (last.status !== "completed") return status("validating", { runId: last.id, check: activity(last) });
    if (!await deliveryRetry(github, previous, main.commit.sha)) return status("held", { runId: last.id });
  }
  const gate = await externalGate(github, { ...target, base: main.commit.sha, originalBase });
  if (gate.state === "review-failed") return { ...status(gate.state, gate.receipt ? { receipt: gate.receipt } : {}),
    ...(gate.handoff && { handoff: gate.handoff }) };
  if (gate.state === "findings") return status("findings", { runId: initial.id });
  if (gate.state !== "clear") {
    const evidence = { runId: gate.native ?? initial.id, ...(gate.check ? { check: gate.check } : {}) };
    return { ...status(gate.state, evidence), handoff: gate.handoff };
  }
  if (pr.mergeable !== true || pr.mergeable_state !== "clean" || !sha.test(pr.merge_commit_sha)) return status("held");
  const { data: merge } = await github.rest.git.getCommit({ ...repo, commit_sha: pr.merge_commit_sha });
  if (merge.sha !== pr.merge_commit_sha || merge.parents.length !== 2 || merge.parents[1].sha !== target.head ||
      !sha.test(merge.parents[0].sha)) return status("held");
  const previewBase = merge.parents[0].sha;
  if (previewBase !== main.commit.sha) {
    // Even a clean PR can retain a cached merge ref. Only rebuild forward along main.
    const { data: comparison } = await github.rest.repos.compareCommits({
      ...repo, base: previewBase, head: main.commit.sha, per_page: 1
    });
    if (comparison.status !== "ahead" || comparison.merge_base_commit?.sha !== previewBase) return status("held");
  }
  return {
    ...status("ready", { runId: initial.id }),
    request: { ...repo, workflow_id: workflow, ref: "main", inputs: {
      factory_pr: String(item.number), factory_head: target.head, factory_run: String(source),
      factory_resume: String(initial.id), factory_merge: pr.merge_commit_sha
    } }
  };
}
