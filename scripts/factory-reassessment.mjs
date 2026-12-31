import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { verifyRunDetector } from "./factory-assignment-check.mjs";
import { repository } from "./factory-dashboard.mjs";
import { prepareReturn, verifyLateAssessment } from "./factory-delivery-evidence.mjs";
import { nativeCheck } from "./factory-handoff.mjs";
import { publicationBase, verifyProposalScope } from "./factory-orders.mjs";
import { inspectReturnPatch, OrderHold } from "./factory-quality-gate.mjs";
import {
  controllerCheck, eligibleProposal, history, paidRetry, publishedBy, reassessments, reassessmentTitle, replacementParent,
  reviewGap, validationTitle
} from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const git = (...args) => execFileSync("git", args);

// One read-only pass on a published revision. Never another writer lease,
// and another pass only after a verified empty attempt.
export async function nextReassessment(github, items, runs, current, now = Date.now()) {
  for (const item of items) {
    if (!item.pull_request || item.user?.login !== bot) continue;
    const source = publishedBy(item);
    const run = runs.find((r) => r.id === source);
    if (run?.conclusion !== "failure") continue;
    const prior = reassessments(runs, item.number, source).filter((r) => r.id !== current?.id);
    if (prior.length && !await paidRetry(github, prior, now)) continue;
    const ref = { ...repo, pull_number: item.number };
    const { data: pr } = await github.rest.pulls.get(ref);
    if (!pr.draft || pr.comments !== 0 || pr.review_comments !== 0 || pr.requested_reviewers?.length ||
        pr.requested_teams?.length || !await reviewGap(github, run, pr)) continue;
    const head = pr.head.sha;
    const number = item.number;
    // A retry keeps the exact assignment; a prior attempt on another head cannot fund this one.
    if (prior.some((r) => r.display_title !== reassessmentTitle(number, source, head))) continue;
    if (current && current.display_title !== reassessmentTitle(number, source, head)) continue;
    const reviews = await github.paginate(github.rest.pulls.listReviews, { ...ref, per_page: 100 });
    if (reviews.length) continue;
    const checks = await history(github, "test-portfolio.yml", pr.created_at);
    if (checks.some((check) => controllerCheck(check) && check.display_title === validationTitle(number, head))) continue;
    const base = (await github.rest.repos.getBranch({ ...repo, branch: "main" })).data.commit.sha;
    if (current && current.head_sha !== base) continue;
    try {
      const originalBase = await publicationBase(github, head, run.head_sha, base);
      const target = { number, base, originalBase, head };
      if (!eligibleProposal(pr, target)) continue;
      const native = await nativeCheck(github, target);
      if (native?.status === "completed" && !["success", "action_required"].includes(native.conclusion)) continue;
      const parent = await replacementParent(github, run, { source, number, base: run.head_sha }, items);
      if (parent === false) continue;
      const ticket = await verifyProposalScope(github, run, pr, parent, items);
      if (ticket?.contract) continue;
      return { run, ...target, parent, assignment: `${source}-${head}`, nativeCI: native?.conclusion === "success" ? native.id : undefined,
        discovery: run.display_title === "Portfolio software factory", description: pr.body.slice(0, 12000) };
    } catch (error) {
      if (!(error instanceof OrderHold)) throw error;
      console.warn(`Holding draft #${number}: ${error.message}`);
    }
  }
  return null;
}

export function downloadReviewEvidence(root, source, reassessment) {
  const download = (id, dir, names) => execFileSync("gh", ["run", "download", String(id), "--repo", repository,
    ...names.flatMap((name) => ["-n", name]), "--dir", dir]);
  download(source.id, root, ["safe-outputs-items", "agent", "usage"]);
  verifyRunDetector(root, source, source.actor.login, false);
  if (reassessment) {
    const second = path.join(root, "reassessment");
    download(reassessment.id, second, ["agent", "usage"]);
    verifyRunDetector(second, reassessment, bot, true);
  }
}

// Executed on trusted main before paid admission. Only a canonical diff and
// bounded public brief cross into the sandbox, never the original agent log.
export async function prepareReassessment({ run, number, head, base, originalBase, parent, discovery, description, nativeCI }) {
  const root = await mkdtemp(path.join(process.env.RUNNER_TEMP, "review-order-"));
  if (git("rev-parse", "HEAD").toString().trim() !== base) throw new Error("Reassessment base moved.");
  git("fetch", "--no-tags", "--depth=2", "origin", `refs/pull/${number}/head`);
  if (git("rev-parse", "FETCH_HEAD").toString().trim() !== head ||
      git("show", "-s", "--format=%P", head).toString().trim() !== originalBase) throw new Error("Reassessment head changed.");
  downloadReviewEvidence(root, run);
  const priorTree = parent && parent.reason !== "finding" ? await prepareReturn(parent, await mkdtemp(path.join(root, "prior-"))) : null;
  const patch = await verifyLateAssessment(root, { number, head, base: originalBase, priorTree, discovery });
  const file = path.join(root, "candidate.patch");
  await writeFile(file, git("diff", "--binary", "--full-index", "--no-renames", originalBase, head, "--"), { flag: "wx" });
  const digest = patch.patchDigest;
  inspectReturnPatch({ repository: process.cwd(), base, file, digest });
  return { file, brief: { number, head, base, source: run.id, digest, files: patch.changedFiles, nativeCI, description } };
}
