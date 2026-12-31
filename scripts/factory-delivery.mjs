import { setTimeout as sleep } from "node:timers/promises";
import { completedJobs, eligibleProposal, publicationProof, replacementParent, requiredSteps } from "./factory-repair.mjs";
import { externalGate, verifyHandoff } from "./factory-handoff.mjs";
import { portfolioLimits } from "./factory-quality-gate.mjs";
import { repository } from "./factory-dashboard.mjs";
import { publicationBase, verifyProposalScope } from "./factory-orders.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const sha = /^[a-f0-9]{40}$/;
const id = (value) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));

export function deliveryTarget(context) {
  const { factory_pr: pr, factory_head: head, factory_run: source, factory_resume: resume, factory_merge: merge } = context.payload.inputs;
  if (context.eventName !== "workflow_dispatch" || context.actor !== bot || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !id(pr) || !id(source) || !sha.test(head) || !sha.test(context.sha) ||
      ((resume || merge) && (!id(resume) || !sha.test(merge)))) {
    throw new Error("Delivery requires a trusted Portfolio controller dispatch.");
  }
  return { number: Number(pr), head, source: Number(source), base: context.sha, validation: context.runId,
    ...(resume ? { resume: Number(resume), merge } : {}) };
}

async function proposal(github, target, draft) {
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: target.number });
  if (!eligibleProposal(pr, target) || pr.draft !== draft) {
    throw new Error("Proposal changed, was held, or is not a single owned factory fix.");
  }
  return pr;
}

export async function verifyOrigin(github, target) {
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: target.source });
  const originalBase = await publicationBase(github, target.head, run.head_sha, target.base);
  const pr = await proposal(github, { ...target, originalBase }, !target.resume);
  const proof = await publicationProof(github, run, pr);
  if (!sha.test(run.head_sha) || !sha.test(originalBase) || run.id !== target.source || !proof) {
    throw new Error("No successful automatic Portfolio investigation on this base.");
  }
  if (!proof.reassessment) await completedJobs(github, target.source, ["queue", "agent", "detection", "safe_outputs", "conclusion"], run.head_sha);
  if (target.resume) await verifyHandoff(github, { ...target, originalBase });
  const parent = await replacementParent(github, run, { ...target, base: run.head_sha });
  const ticket = await verifyProposalScope(github, run, pr, parent);
  if (parent?.finding && !new RegExp(`^Closes #${parent.finding}\\s*$`, "m").test(pr.body)) {
    throw new Error("A returned finding must be closed by the verified merge.");
  }
  return { nodeId: pr.node_id, run, parent, originalBase, ticket, ...proof };
}

async function verifyValidation(github, target) {
  const origin = await verifyOrigin(github, target);
  const [test] = await completedJobs(github, target.validation, ["test", "attest"], target.base);
  for (const name of requiredSteps) {
    if (!test.steps.some((step) => step.name === name && step.conclusion === "success")) {
      throw new Error(`Validation did not complete: ${name}`);
    }
  }
  return origin;
}

export async function promotePortfolio(github, target) {
  if (target.resume) throw new Error("A delivery retry cannot promote a draft.");
  const { nodeId } = await verifyValidation(github, target);
  await github.graphql(`mutation($id:ID!) {
    markPullRequestReadyForReview(input:{pullRequestId:$id}) { pullRequest { id } }
  }`, { id: nodeId });
}

async function readyToMerge(github, target, baseTree) {
  const gate = await externalGate(github, target);
  if (gate.state !== "clear") throw new Error(`GitHub approval, review or checks block delivery: ${gate.state}.`);
  const { repository: { pullRequest: pr } } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) {
      pullRequest(number:$number) {
        baseRefOid headRefOid reviewDecision mergeStateStatus mergeable
        potentialMergeCommit { oid tree { oid } parents(first:2) { nodes { oid } } }
        closingIssuesReferences(first:2) { nodes { number repository { nameWithOwner } } pageInfo { hasNextPage } }
        reviewRequests(first:1) { totalCount }
        reviewThreads(first:100) { nodes { isResolved } pageInfo { hasNextPage } }
      }
    }
  }`, { ...repo, number: target.number });
  const merge = pr.potentialMergeCommit;
  const { proof } = target;
  if (pr.closingIssuesReferences.pageInfo.hasNextPage || pr.closingIssuesReferences.nodes.some((issue) =>
    issue.repository.nameWithOwner !== repository || issue.number !== target.ticket)) {
    throw new Error("Proposal would close an unrelated issue.");
  }
  const current = merge?.parents.nodes[0]?.oid === target.base;
  // A cached preview may catch up during validation. A fresh preview must
  // agree with the tested tree; a stale one must still be the pinned snapshot.
  const refreshed = sha.test(proof.staleBase) && proof.preview === target.merge && merge?.oid !== target.merge;
  const matches = current
    ? merge.tree.oid === proof.tree && (merge.oid === proof.preview || refreshed)
    : merge?.oid === target.merge && proof.preview === target.merge && sha.test(proof.staleBase) &&
      merge.parents.nodes[0]?.oid === proof.staleBase;
  if (pr.headRefOid !== target.head || ![target.originalBase, target.base].includes(pr.baseRefOid) ||
      !matches || !sha.test(merge.oid) || !sha.test(merge.tree.oid) ||
      merge.parents.nodes[1]?.oid !== target.head || pr.reviewDecision === "CHANGES_REQUESTED" ||
      pr.reviewThreads.pageInfo.hasNextPage || pr.reviewThreads.nodes.some((thread) => !thread.isResolved) ||
      pr.mergeable === "CONFLICTING") throw new Error("Revision, review or merge conflict blocks delivery.");
  if (pr.reviewRequests.totalCount || ![null, "APPROVED"].includes(pr.reviewDecision) ||
      pr.mergeable !== "MERGEABLE" || pr.mergeStateStatus !== "CLEAN") throw new Error("GitHub is not ready for delivery.");
  const ref = { ...repo, ref: target.head, per_page: 100 };
  const { data: checks } = await github.rest.checks.listForRef({ ...ref, filter: "latest" });
  const { data: statuses } = await github.rest.repos.getCombinedStatusForRef(ref);
  if (checks.total_count !== checks.check_runs.length || statuses.total_count !== statuses.statuses.length) {
    throw new Error("Incomplete head check coverage.");
  }
  // These dispatch-only jobs are intentionally skipped on the separate pull_request event.
  if (!checks.check_runs.some((check) => check.name === "test" && check.app?.slug === "github-actions" && check.conclusion === "success") ||
      !checks.check_runs.every((check) => check.status === "completed" && (check.conclusion === "success" ||
        (check.conclusion === "skipped" && check.app?.slug === "github-actions" && ["attest", "handoff", "deliver"].includes(check.name)))) ||
      !statuses.statuses.every((status) => status.state === "success")) throw new Error("Head checks are not green.");
  if (current) return proof.tree;
  if (!sha.test(baseTree) || !proof.entries?.length || proof.entries.length > portfolioLimits.files) throw new Error("Missing verified tree entries.");
  const { data: tree } = await github.rest.git.createTree({ ...repo, base_tree: baseTree, tree: proof.entries });
  if (tree.sha !== proof.tree) throw new Error("GitHub did not reproduce the tested tree.");
  return tree.sha;
}

// Raised only by a failed base comparison. The workflow reports it, and only
// that report lets the controller revalidate once on the new base.
const baseMoved = () => Object.assign(new Error("Main moved after validation. No refs updated."), { baseMoved: true });

// GitHub answers a stale beforeOid only with its generic GraphQL failure, with
// no type, path or code. A typed or explicit refusal, such as a permission or
// ruleset rejection, or a lost response, is the real error whatever main did.
const staleRejection = (error) => Array.isArray(error?.errors) && error.errors.length > 0 &&
  error.errors.every((entry) => /^Something went wrong while executing your query\b/.test(entry?.message ?? "") &&
    !entry.type && !entry.path && !entry.extensions?.code);

// The transaction also rejects a moved head or replaced branch; only main alone is drift.
// main's log must show another push replacing the base before GitHub answered: a lost
// response after our own update, or a push after an unrelated error, is not drift.
async function staleBase(github, target, parent, merge, by) {
  const { data: main } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
  if (main.commit.sha === target.base || main.commit.sha === merge) return false;
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: target.number });
  if (pr.head.sha !== target.head) return false;
  for (const { branch, revision } of parent?.branches ?? []) {
    const { data } = await github.rest.repos.getBranch({ ...repo, branch });
    if (data.commit.sha !== revision) return false;
  }
  const { data: log } = await github.request("GET /repos/{owner}/{repo}/activity", { ...repo, ref: "refs/heads/main", per_page: 100 });
  const left = Array.isArray(log) ? log.filter((entry) => entry.ref === "refs/heads/main" && entry.before === target.base) : [];
  return left.every((entry) => entry.after !== merge) && left.some((entry) => Date.parse(entry.timestamp) <= by);
}

async function mergeValidatedTree(github, target, run, pause, finding) {
  const { data: config } = await github.rest.repos.get(repo);
  const { data: main } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
  if (config.full_name !== repository || config.default_branch !== "main" || !config.allow_merge_commit || main.protected !== false) {
    throw new Error("Main is protected or does not allow regular merge commits. No automatic update.");
  }
  if (main.commit.sha !== target.base) throw baseMoved();
  const { data: head } = await github.rest.git.getCommit({ ...repo, commit_sha: target.head });
  if (head.sha !== target.head || head.parents.length !== 1 || head.parents[0].sha !== target.originalBase) {
    throw new Error("The validated head must descend directly from the publication base.");
  }
  const tree = await readyToMerge(github, { ...target, ticket: finding }, main.commit.commit?.tree?.sha);
  // GitHub's PR merge endpoint can pin only the head. Prepare the regular two-parent
  // merge without moving any ref, then compare both refs in one non-forced transaction.
  const { data: merge } = await github.rest.git.createCommit({
    ...repo, parents: [target.base, target.head], tree,
    message: `Merge pull request #${target.number} from the Portfolio factory\n\n` +
      (finding ? `Closes #${finding}\n\n` : "") + "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
  });
  if (!sha.test(merge.sha) || merge.tree.sha !== tree || merge.parents.length !== 2 ||
      merge.parents[0].sha !== target.base || merge.parents[1].sha !== target.head) {
    throw new Error("Unexpected merge tree or parents. No refs updated.");
  }
  const pr = await proposal(github, target, false);
  const parent = await replacementParent(github, run, { ...target, base: run.head_sha });
  await verifyProposalScope(github, run, pr, parent);
  const id = `factory-${target.validation}`;
  let updated;
  try {
    updated = await github.graphql(`mutation($input:UpdateRefsInput!) {
      updateRefs(input:$input) { clientMutationId }
    }`, { input: {
      repositoryId: config.node_id, clientMutationId: id,
      refUpdates: [
        { name: `refs/heads/${pr.head.ref}`, beforeOid: target.head, afterOid: target.head, force: false },
        ...(parent?.branches ?? []).map(({ branch, revision }) => ({
          name: `refs/heads/${branch}`, beforeOid: revision, afterOid: revision, force: false
        })),
        { name: "refs/heads/main", beforeOid: target.base, afterOid: merge.sha, force: false }
      ]
    } });
  } catch (error) {
    if (staleRejection(error) && await staleBase(github, target, parent, merge.sha, Date.now())) throw baseMoved();
    throw error;
  }
  if (updated?.updateRefs?.clientMutationId !== id) throw new Error("GitHub did not confirm the atomic update.");
  for (let attempt = 0; attempt < 12; attempt++) {
    const { data: result } = await github.rest.pulls.get({ ...repo, pull_number: target.number });
    if (result.merged && result.head.sha === target.head && result.base.ref === "main") {
      const { data: branch } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
      if (branch.commit.sha !== merge.sha) throw new Error("Main moved after delivery; not deploying an unverified revision.");
      return merge.sha;
    }
    await pause(5000);
  }
  throw new Error("GitHub has not confirmed the PR as merged; deployment stopped.");
}

export async function deliverPortfolio(github, target, pause = sleep) {
  if (!target.resume || !sha.test(target.merge) || !sha.test(target.proof?.tree) || !sha.test(target.proof?.preview)) {
    throw new Error("Delivery requires a revalidated merge revision.");
  }
  const { run, parent, originalBase, ticket } = await verifyValidation(github, target);
  const merge = await mergeValidatedTree(github, { ...target, originalBase }, run, pause, ticket?.number ?? parent?.finding);

  // A merge made by GITHUB_TOKEN does not trigger the normal push deployment.
  await github.rest.actions.createWorkflowDispatch({ ...repo, workflow_id: "deploy.yml", ref: "main", inputs: { factory_merge: merge } });
  for (let attempt = 0; attempt < 40; attempt++) {
    await pause(15_000);
    const { data } = await github.rest.actions.listWorkflowRuns({
      ...repo, workflow_id: "deploy.yml", event: "workflow_dispatch", branch: "main", head_sha: merge, per_page: 5
    });
    const deployment = data.workflow_runs.find((run) => run.actor.login === bot && run.head_sha === merge);
    if (deployment?.status !== "completed") continue;
    if (deployment.conclusion !== "success") throw new Error(`Pages deployment ${deployment.id} failed.`);
    for (const predecessor of parent?.branches ?? []) {
      const ref = { ...repo, pull_number: predecessor.number };
      const { data: prior } = await github.rest.pulls.get(ref);
      if (prior.state !== "closed") {
        // GitHub can keep the predecessor's opening base even after main moved.
        if (!eligibleProposal(prior, { number: predecessor.number, head: predecessor.revision, base: merge, originalBase: predecessor.originalBase }) ||
            prior.head.ref !== predecessor.branch || prior.locked || prior.requested_reviewers?.length || prior.requested_teams?.length) {
          throw new Error("Deployed replacement; predecessor changed and was not closed.");
        }
        await github.rest.issues.createComment({ ...repo, issue_number: predecessor.number,
          body: `Superseded by #${target.number}, verified and deployed in [Actions](https://github.com/${repository}/actions/runs/${deployment.id}).` });
        await github.rest.pulls.update({ ...ref, state: "closed" });
      }
    }
    return { merge, deployment: deployment.id };
  }
  throw new Error(`Could not confirm Pages deployment of ${merge}.`);
}
