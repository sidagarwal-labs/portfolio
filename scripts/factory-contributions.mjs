// Read-only follow-up for enrolled watches. No issue descriptions, replies or patches enter a work order.
const contributor = "sidagarwal-labs";
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const positive = (n) => count(n) && n > 0;
const query = `query($owner:String!, $repo:String!, $open:String!, $closed:String!) {
  open: search(query:$open, type:ISSUE, first:4) {
    issueCount nodes { ... on PullRequest {
      number state isDraft author { login } repository { nameWithOwner }
      headRepository { nameWithOwner } headRefName headRefOid baseRefName mergeable reviewDecision
      comments(last:50) { pageInfo { hasPreviousPage } nodes { author { __typename login } updatedAt } }
      latestReviews(first:50) { pageInfo { hasNextPage } nodes { author { __typename login } state submittedAt } }
      reviewThreads(first:50) { pageInfo { hasNextPage } nodes { isResolved } }
      commits(last:1) { nodes { commit { oid statusCheckRollup { state } } } }
    } }
  }
  closed: search(query:$closed, type:ISSUE, first:1) {
    issueCount nodes { ... on PullRequest { number state author { login } repository { nameWithOwner } } }
  }
  repository(owner:$owner, name:$repo) {
    nameWithOwner issues(first:45, states:OPEN, orderBy:{field:CREATED_AT, direction:DESC}) {
      nodes {
        number title locked assignees { totalCount } comments { totalCount }
        labels(first:12) { pageInfo { hasNextPage } nodes { name } }
        timelineItems(first:12, itemTypes:[CROSS_REFERENCED_EVENT,CONNECTED_EVENT]) {
          totalCount nodes { __typename ... on CrossReferencedEvent { source { __typename } } }
        }
      }
    }
  }
}`;

function shortlist(issues, spec) {
  const leads = [];
  for (const issue of issues) {
    if (!positive(issue?.number) || issue.locked !== false || issue.assignees?.totalCount !== 0 ||
        (spec && issue.number === 5909) || issue.labels?.pageInfo?.hasNextPage !== false || !count(issue.comments?.totalCount) ||
        typeof issue.title !== "string" || !issue.title.trim()) continue;
    const labels = issue.labels.nodes.map(({ name }) => name.toLowerCase());
    if (labels.some((label) => /stale|duplicate|blocked|hold|security|out-of-scope|awaiting|needs-|submission|fix proposed|invalid/.test(label)) ||
        /^\[(extension|bundle|preset|agent|aw)\]|^(discussion|feedback request):|\b(auth\w*|security|credentials?|tokens?|cve|ghsa|vulnerabilit\w*|exploits?|secrets?)\b/i.test(issue.title)) continue;
    const timeline = issue.timelineItems;
    if (!Array.isArray(timeline?.nodes) || timeline.totalCount !== timeline.nodes.length ||
        timeline.nodes.some((event) => event?.__typename !== "CrossReferencedEvent" || event.source?.__typename !== "Issue")) continue;
    const invited = labels.some((label) => ["help wanted", "good first issue", "good second issue"].includes(label));
    leads.push({ number: issue.number, invited, comments: issue.comments.totalCount });
  }
  return leads.sort((a, b) => Number(b.invited) - Number(a.invited)).slice(0, 3);
}

function reviewState(pr) {
  if (pr.reviewThreads.pageInfo.hasNextPage !== false || pr.latestReviews.pageInfo.hasNextPage !== false ||
      pr.comments.pageInfo.hasPreviousPage !== false) return "unverified";
  if (pr.reviewDecision === "CHANGES_REQUESTED" || pr.reviewThreads.nodes.some((t) => !t.isResolved) ||
      pr.latestReviews.nodes.some((r) => r.state === "CHANGES_REQUESTED")) return "feedback";
  const messages = [...pr.comments.nodes, ...pr.latestReviews.nodes.filter((r) => ["COMMENTED", "APPROVED"].includes(r.state))];
  if (messages.some((m) => !m.author?.login || !Number.isFinite(Date.parse(m.updatedAt ?? m.submittedAt)))) return "unverified";
  const last = messages.filter((m) => m.author.__typename === "User")
    .sort((a, b) => Date.parse(b.updatedAt ?? b.submittedAt) - Date.parse(a.updatedAt ?? a.submittedAt))[0];
  if (last && last.author.login !== contributor && last.state !== "APPROVED") return "discussion";
  if (pr.mergeable === "CONFLICTING") return "conflict";
  if (pr.isDraft) return "draft";
  return pr.reviewDecision === "APPROVED" ? "approved" : "waiting";
}

// An action_required fork workflow may have no jobs, even with a green license check.
async function pullChecks(github, owner, repo, pr, rollup) {
  const { data } = await github.rest.actions.listWorkflowRunsForRepo({
    owner, repo, event: "pull_request", head_sha: pr.headRefOid, per_page: 100
  });
  if (!Array.isArray(data.workflow_runs) || data.total_count !== data.workflow_runs.length) {
    throw new Error("Incomplete contribution workflow history.");
  }
  const matching = data.workflow_runs.filter((r) => r.event === "pull_request" && r.repository?.full_name === `${owner}/${repo}` &&
    r.head_repository?.full_name === pr.headRepository.nameWithOwner && r.head_sha === pr.headRefOid &&
    r.head_branch === pr.headRefName && Array.isArray(r.pull_requests) &&
    (!r.pull_requests.length || r.pull_requests.some((ref) => ref.number === pr.number)));
  if (data.total_count && !matching.length) throw new Error("Missing matching fork workflow.");
  // Reopening a PR can start a new invocation on the same commit. The run
  // number, unlike updated_at, cannot be advanced by retrying an older run.
  const latest = new Map();
  for (const run of matching) {
    if (!positive(run.workflow_id) || !positive(run.run_number)) throw new Error("Missing upstream workflow identity.");
    const previous = latest.get(run.workflow_id);
    if (previous?.run_number === run.run_number) throw new Error("Ambiguous workflow invocation.");
    if (!previous || previous.run_number < run.run_number) latest.set(run.workflow_id, run);
  }
  const runs = [...latest.values()];
  const approvals = runs.filter((r) => r.status === "completed" && r.conclusion === "action_required").length;
  if (["FAILURE", "ERROR"].includes(rollup) || runs.some((r) => r.status === "completed" &&
      !["action_required", "success", "skipped", "neutral"].includes(r.conclusion))) return { checks: "inspect", approvals };
  if (approvals) return { checks: "approval", approvals };
  if (runs.some((r) => r.status !== "completed") || ["PENDING", "EXPECTED"].includes(rollup)) return { checks: "running" };
  return { checks: rollup === "SUCCESS" && runs.some((r) => r.conclusion === "success") ? "passed" : "unreported" };
}

export async function readContribution(github, { id, repository }) {
  const [owner, repo] = repository.split("/");
  const filter = `repo:${repository} is:pr author:${contributor}`;
  const data = await github.graphql(query, { owner, repo,
    open: `${filter} is:open sort:updated-desc`, closed: `${filter} is:closed sort:updated-desc` });
  const { open, closed } = data;
  if (data.repository.nameWithOwner !== repository || !count(open.issueCount) || !count(closed.issueCount) ||
      open.nodes.length !== Math.min(4, open.issueCount) || closed.nodes.length !== Math.min(1, closed.issueCount) ||
      new Set([...open.nodes, ...closed.nodes].map((pr) => pr.number)).size !== open.nodes.length + closed.nodes.length ||
      [...open.nodes, ...closed.nodes].some((pr) => !positive(pr.number) || pr.author?.login !== contributor ||
        pr.repository?.nameWithOwner !== repository)) throw new Error("Incomplete or unrelated contribution evidence.");
  const [last] = closed.nodes;
  if (last && !["CLOSED", "MERGED"].includes(last.state)) throw new Error("Unexpected closed contribution.");
  for (const pr of open.nodes) {
    const commit = pr.commits.nodes[0]?.commit;
    if (pr.state !== "OPEN" || pr.headRepository?.nameWithOwner !== `${contributor}/${repo}` ||
        pr.baseRefName !== "main" || !pr.headRefName || !/^[a-f0-9]{40}$/.test(pr.headRefOid) ||
        commit?.oid !== pr.headRefOid || typeof pr.isDraft !== "boolean") throw new Error("Unverified contribution revision.");
  }
  const checks = await Promise.allSettled(open.nodes.map((pr) =>
    pullChecks(github, owner, repo, pr, pr.commits.nodes[0].commit.statusCheckRollup?.state)));
  const pulls = open.nodes.map((pr, index) => {
    const result = checks[index];
    if (result.status === "rejected") console.warn(`Cannot verify ${id} checks for ${pr.number} (${result.reason?.status ?? "incomplete metadata"}).`);
    return { number: pr.number, head: pr.headRefOid, draft: pr.isDraft, review: reviewState(pr),
      ...(result.status === "fulfilled" ? result.value : { checks: "unverified" }) };
  });
  return { open: open.issueCount, pulls, ...(last && { last: { number: last.number, merged: last.state === "MERGED" } }),
    leads: shortlist(data.repository.issues.nodes, id === "spec-kit") };
}

export async function contributionProgress(github, watches, runs, now = Date.now()) {
  const active = watches.filter((watch) => !["paused", "unverified"].includes(watch.state));
  const results = await Promise.allSettled(active.map((watch) => readContribution(github, watch)));
  return active.map(({ id, ticket }, index) => {
    const jobs = runs.filter((run) => run.assignment === ticket && Date.parse(run.createdAt) >= now - 7 * 86400000);
    const credits = jobs.every((run) => run.status === "completed" && run.attempt === 1 && Number.isFinite(run.credits))
      ? Math.round(jobs.reduce((sum, run) => sum + run.credits, 0) * 100) / 100 : null;
    const result = results[index];
    if (result.status === "rejected") console.warn(`Cannot verify ${id} PR activity (${result.reason?.status ?? "incomplete metadata"}).`);
    return { id, assignments: jobs.length, credits, activity: result.status === "fulfilled" ? result.value : null };
  });
}
