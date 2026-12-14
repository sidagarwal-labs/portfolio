import { setTimeout as sleep } from "node:timers/promises";
import { factoryProposal } from "./factory-cycle.mjs";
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
  if (!factoryProposal(pr) || pr.number !== target.number || pr.draft !== draft || pr.commits !== 1 ||
      pr.base.repo.full_name !== repository || pr.base.sha !== target.base || pr.head.sha !== target.head ||
      pr.labels.some(({ name }) => !["software-factory", "factory-project:portfolio"].includes(name))) {
    throw new Error("Proposal changed, was held, or is not a single owned factory fix.");
  }
  return pr;
}

async function completedJobs(github, runId, names, base) {
  const { data } = await github.rest.actions.listJobsForWorkflowRun({ ...repo, run_id: runId, filter: "latest", per_page: 100 });
  if (data.total_count !== data.jobs.length) throw new Error("Incomplete job evidence.");
  return names.map((name) => {
    const matches = data.jobs.filter((job) => job.name === name);
    if (matches.length !== 1 || matches[0].head_sha !== base || matches[0].run_attempt !== 1 ||
        matches[0].status !== "completed" || matches[0].conclusion !== "success") {
      throw new Error(`Missing successful first-attempt job: ${name}`);
    }
    return matches[0];
  });
}

export async function verifyOrigin(github, target) {
  const pr = await proposal(github, target, true);
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: target.source });
  if (run.path !== ".github/workflows/portfolio-factory.lock.yml" || run.repository.full_name !== repository ||
      run.head_repository?.full_name !== repository || run.head_branch !== "main" || run.head_sha !== target.base ||
      run.status !== "completed" || run.conclusion !== "success" || run.run_attempt !== 1 ||
      !(run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor.login === bot)) ||
      !(Date.parse(pr.created_at) >= Date.parse(run.created_at) && Date.parse(pr.created_at) <= Date.parse(run.updated_at))) {
    throw new Error("No successful automatic Portfolio investigation on this base.");
  }
  await completedJobs(github, target.source, ["queue", "agent", "detection", "safe_outputs", "conclusion"], target.base);
  return pr.node_id;
}

const requiredSteps = [
  "Verify the factory draft from trusted main", "Check out the exact draft merge without write credentials",
  "Load the factory guard from the trusted base", "Test GitHub proxy", "Test data scripts",
  "Independently reproduce new factory regressions on unfixed source", "Build and test portfolio",
  "Verify actual factory regression execution", "Upload factory baseline evidence"
];

async function independentReview(github, target) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: target.number, per_page: 100 });
  const reviews = [];
  for (const comment of comments) {
    if (comment.user?.login !== "chatgpt-codex-connector[bot]" || comment.user.type !== "Bot" ||
        comment.performed_via_github_app?.slug !== "chatgpt-codex-connector") continue;
    const match = /<!-- codex-review-state:v1 (.+?) -->/.exec(comment.body);
    if (!match) continue;
    const review = JSON.parse(match[1]).code_review;
    if (review?.commit_sha === target.head) reviews.push(review);
  }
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

async function mergeValidatedTree(github, target, pause) {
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
  const id = `factory-${target.validation}`;
  const { updateRefs } = await github.graphql(`mutation($input:UpdateRefsInput!) {
    updateRefs(input:$input) { clientMutationId }
  }`, { input: {
    repositoryId: config.node_id, clientMutationId: id,
    refUpdates: [
      { name: `refs/heads/${pr.head.ref}`, beforeOid: target.head, afterOid: target.head, force: false },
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
  const nodeId = await verifyOrigin(github, target);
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
  const merge = await mergeValidatedTree(github, target, pause);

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
    return { merge, deployment: deployment.id };
  }
  throw new Error(`Could not confirm Pages deployment of ${merge}.`);
}
