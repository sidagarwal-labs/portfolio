import { setTimeout as sleep } from "node:timers/promises";
import { appReviews, automaticOrigin, completedJobs, eligibleProposal, replacementParent, requiredSteps } from "./factory-repair.mjs";
import { repository } from "./factory-dashboard.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const bot = "github-actions[bot]";
const sha = /^[a-f0-9]{40}$/;
const id = (value) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));

export function deliveryTarget(context) {
  const { factory_pr: pr, factory_head: head, factory_run: source } = context.payload.inputs;
  if (context.eventName !== "workflow_dispatch" || context.actor !== bot || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || !id(pr) || !id(source) || !sha.test(head) || !sha.test(context.sha)) {
    throw new Error("Delivery requires a trusted Portfolio controller dispatch.");
  }
  return { number: Number(pr), head, source: Number(source), base: context.sha, validation: context.runId };
}

async function proposal(github, target, draft) {
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: target.number });
  if (!eligibleProposal(pr, target) || pr.draft !== draft) {
    throw new Error("Proposal changed, was held, or is not a single owned factory fix.");
  }
  return pr;
}

export async function verifyOrigin(github, target) {
  const pr = await proposal(github, target, true);
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: target.source });
  if (!automaticOrigin(run, pr, target.base)) {
    throw new Error("No successful automatic Portfolio investigation on this base.");
  }
  await completedJobs(github, target.source, ["queue", "agent", "detection", "safe_outputs", "conclusion"], target.base);
  const parent = await replacementParent(github, run, target);
  if (parent?.number && !parent.branch && !new RegExp(`^Closes #${parent.number}\\s*$`, "m").test(pr.body)) {
    throw new Error("A returned finding must be closed by the verified merge.");
  }
  return { nodeId: pr.node_id, run, parent };
}

async function independentReview(github, target) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: target.number, per_page: 100 });
  const reviews = appReviews(comments, target.head);
  if (reviews.some((review) => review.has_any_findings || review.has_unresolved_findings)) {
    throw new Error("Independent GitHub review found issues; leaving the PR open.");
  }
  return reviews.length === 1 && reviews[0].status === "completed" &&
    reviews[0].has_any_findings === false && reviews[0].has_unresolved_findings === false;
}

async function readyToMerge(github, target) {
  await proposal(github, target, false);
  if (!await independentReview(github, target)) return false;
  const { repository: { pullRequest: pr } } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) {
      pullRequest(number:$number) {
        baseRefOid headRefOid reviewDecision mergeStateStatus mergeable
        reviewRequests(first:1) { totalCount }
        reviewThreads(first:100) { nodes { isResolved } pageInfo { hasNextPage } }
      }
    }
  }`, { ...repo, number: target.number });
  if (pr.headRefOid !== target.head || pr.baseRefOid !== target.base || pr.reviewDecision === "CHANGES_REQUESTED" ||
      pr.reviewThreads.pageInfo.hasNextPage || pr.reviewThreads.nodes.some((thread) => !thread.isResolved) ||
      pr.mergeable === "CONFLICTING") throw new Error("Revision, review or merge conflict blocks delivery.");
  if (pr.reviewRequests.totalCount || ![null, "APPROVED"].includes(pr.reviewDecision) ||
      pr.mergeable !== "MERGEABLE" || pr.mergeStateStatus !== "CLEAN") return false;
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...repo, pull_number: target.number, per_page: 100 });
  if (reviews.some((review) => review.state === "CHANGES_REQUESTED")) throw new Error("A reviewer requested changes.");
  const ref = { ...repo, ref: target.head, per_page: 100 };
  const { data: checks } = await github.rest.checks.listForRef({ ...ref, filter: "latest" });
  const { data: statuses } = await github.rest.repos.getCombinedStatusForRef(ref);
  if (checks.total_count !== checks.check_runs.length || statuses.total_count !== statuses.statuses.length) {
    throw new Error("Incomplete head check coverage.");
  }
  // These dispatch-only jobs are intentionally skipped on the separate pull_request event.
  return checks.check_runs.every((check) => check.status === "completed" && (check.conclusion === "success" ||
      (check.conclusion === "skipped" && check.app?.slug === "github-actions" && ["attest", "deliver"].includes(check.name)))) &&
    statuses.statuses.every((status) => status.state === "success");
}

async function mergeValidatedTree(github, target, run, pause) {
  const { data: config } = await github.rest.repos.get(repo);
  const { data: main } = await github.rest.repos.getBranch({ ...repo, branch: "main" });
  if (config.full_name !== repository || config.default_branch !== "main" || !config.allow_merge_commit ||
      main.protected !== false || main.commit.sha !== target.base) {
    throw new Error("Main changed, is protected or does not allow regular merge commits. No automatic update.");
  }
  const { data: head } = await github.rest.git.getCommit({ ...repo, commit_sha: target.head });
  if (head.sha !== target.head || head.parents.length !== 1 || head.parents[0].sha !== target.base || !sha.test(head.tree.sha)) {
    throw new Error("The validated head must descend directly from the tested base.");
  }
  // GitHub's PR merge endpoint can pin only the head. Prepare the regular two-parent
  // merge without moving any ref, then compare both refs in one non-forced transaction.
  const { data: merge } = await github.rest.git.createCommit({
    ...repo, parents: [target.base, target.head], tree: head.tree.sha,
    message: `Merge pull request #${target.number} from the Portfolio factory\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`
  });
  if (!sha.test(merge.sha) || merge.tree.sha !== head.tree.sha || merge.parents.length !== 2 ||
      merge.parents[0].sha !== target.base || merge.parents[1].sha !== target.head) {
    throw new Error("Unexpected merge tree or parents. No refs updated.");
  }
  const pr = await proposal(github, target, false);
  const parent = await replacementParent(github, run, target);
  const id = `factory-${target.validation}`;
  const { updateRefs } = await github.graphql(`mutation($input:UpdateRefsInput!) {
    updateRefs(input:$input) { clientMutationId }
  }`, { input: {
    repositoryId: config.node_id, clientMutationId: id,
    refUpdates: [
      { name: `refs/heads/${pr.head.ref}`, beforeOid: target.head, afterOid: target.head, force: false },
      ...(parent?.branch ? [{ name: `refs/heads/${parent.branch}`, beforeOid: parent.revision, afterOid: parent.revision, force: false }] : []),
      { name: "refs/heads/main", beforeOid: target.base, afterOid: merge.sha, force: false }
    ]
  } });
  if (updateRefs?.clientMutationId !== id) throw new Error("GitHub did not confirm the atomic update.");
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
  const { nodeId, run, parent } = await verifyOrigin(github, target);
  const [test] = await completedJobs(github, target.validation, ["test", "attest"], target.base);
  for (const name of requiredSteps) {
    if (!test.steps.some((step) => step.name === name && step.conclusion === "success")) {
      throw new Error(`Validation did not complete: ${name}`);
    }
  }
  await github.graphql(`mutation($id:ID!) {
    markPullRequestReadyForReview(input:{pullRequestId:$id}) { pullRequest { id } }
  }`, { id: nodeId });

  for (let attempt = 0; !await readyToMerge(github, target); attempt++) {
    if (attempt >= 30) throw new Error("Timed out waiting for clean exact-head review and checks. No merge.");
    await pause(30_000);
  }
  const merge = await mergeValidatedTree(github, target, run, pause);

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
    if (parent?.branch) {
      const ref = { ...repo, pull_number: parent.number };
      const { data: prior } = await github.rest.pulls.get(ref);
      if (prior.state !== "closed") {
        if (!eligibleProposal(prior, { number: parent.number, head: parent.revision, base: merge }) || prior.head.ref !== parent.branch) {
          throw new Error("Deployed replacement; predecessor changed and was not closed.");
        }
        await github.rest.issues.createComment({ ...repo, issue_number: parent.number,
          body: `Superseded by #${target.number}, verified and deployed in [Actions](https://github.com/${repository}/actions/runs/${deployment.id}).` });
        await github.rest.pulls.update({ ...ref, state: "closed" });
      }
    }
    return { merge, deployment: deployment.id };
  }
  throw new Error(`Could not confirm Pages deployment of ${merge}.`);
}
