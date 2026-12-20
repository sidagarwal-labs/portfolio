import { publishedBudgetReady } from "./factory-dashboard.mjs";

const controller = { owner: "sidagarwal-labs", repo: "portfolio" };
const sdk = { owner: "modelcontextprotocol", repo: "typescript-sdk" };
export const pilotIssue = 146;
const ticket = { ...controller, issue_number: pilotIssue };
const interval = 6 * 60 * 60 * 1000;
const marker = "<!-- factory-sdk-scout:v1 ";
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const command = /^\/factory (approve|skip)-sdk ([1-9]\d*)$/;
const isOwner = (comment) => comment.user?.login === controller.owner && comment.user.type === "User";
const labels = (issue) => issue.labels.map(({ name }) => name.toLowerCase());

export function eligibleIssue(issue) {
  if (!positive(issue.number) || [2165, 2661].includes(issue.number) || issue.state !== "open" ||
      issue.pull_request || issue.locked || issue.assignees?.length !== 0 || typeof issue.title !== "string") return false;
  const tags = labels(issue);
  return tags.includes("bug") && tags.some((tag) => ["good first issue", "help wanted", "ready for work"].includes(tag)) &&
    !tags.some((tag) => /^(needs[ -]|fix proposed|auth|oauth|security|on hold|backlog|breaking change|pending sep|potentially close|duplicate)/.test(tag)) &&
    (!tags.includes("v1") || tags.includes("v2")) &&
    !/\b(auth\w*|oauth\w*|security|credentials?|sessions?|tokens?|cve|ghsa|vulnerabilit\w*|tracking|cancellation)\b/i.test(issue.title);
}

async function uncovered(github, issue) {
  const { data: events, headers } = await github.rest.issues.listEventsForTimeline({
    ...sdk, issue_number: issue.number, per_page: 100
  });
  if (headers.link?.includes('rel="next"') || events.filter((e) => e.event === "commented").length !== issue.comments) return false;
  if (events.some((e) => e.source?.issue?.pull_request || e.event === "connected" ||
      (e.event === "commented" && /assign|claim|work(?:ing)? on|take this|pick this|pull request|\bpr\b|(?:have|proposed|submitted) a fix|\/compare\//i.test(e.body)))) return false;
  const { data } = await github.rest.search.issuesAndPullRequests({
    q: `repo:${sdk.owner}/${sdk.repo} is:pr in:title,body "#${issue.number}"`, per_page: 1
  });
  if (data.incomplete_results || !Number.isSafeInteger(data.total_count)) throw new Error("Incomplete SDK duplicate search.");
  return data.total_count === 0;
}

export async function scoutSdk(github, { previous, skipped, now }) {
  const pool = new Map();
  for (const label of ["good first issue", "help wanted", "ready for work"]) {
    const issues = await github.paginate(github.rest.issues.listForRepo, {
      ...sdk, labels: `bug,${label}`, state: "open", per_page: 100
    });
    for (const issue of issues) if (!skipped.has(issue.number) && eligibleIssue(issue)) pool.set(issue.number, issue);
  }
  const options = [...pool.values()].sort((a, b) => b.number - a.number);
  const start = options.findIndex((issue) => issue.number <= (previous?.candidate ?? (previous?.cursor || Infinity)));
  const ordered = start > 0 ? [...options.slice(start), ...options.slice(0, start)] : options;
  const result = { state: "watching", checkedAt: new Date(now).toISOString(), checked: 0, cursor: 0, candidate: null };
  // Limit timeline/search requests per pass; the next sweep resumes with the next issue.
  for (const issue of ordered.slice(0, 10)) {
    result.checked++;
    if (await uncovered(github, issue)) return { ...result, state: "candidate", candidate: issue.number };
  }
  return { ...result, cursor: ordered[result.checked]?.number ?? 0 };
}

export function scoutRecord(comments) {
  const records = comments.filter((entry) => entry.user?.login === "github-actions[bot]" && entry.body?.startsWith(marker));
  if (!records.length) return null;
  if (records.length !== 1) throw new Error("Ambiguous SDK scout records.");
  const comment = records[0];
  const line = comment.body.split(/\r?\n/, 1)[0];
  if (!line.endsWith(" -->")) throw new Error("Invalid SDK scout marker.");
  const { state, checkedAt, checked, cursor, candidate, approval, runId } = JSON.parse(line.slice(marker.length, -4));
  if (!["watching", "candidate", "validating", "report", "blocked", "unavailable"].includes(state) ||
      typeof checkedAt !== "string" || !Number.isFinite(Date.parse(checkedAt)) ||
      !Number.isInteger(checked) || checked < 0 || checked > 10 || !(cursor === 0 || positive(cursor)) ||
      (["watching", "unavailable"].includes(state) ? candidate !== null : !positive(candidate)) ||
      (["validating", "report", "blocked"].includes(state) && !positive(approval)) ||
      (state === "report" && !positive(runId))) throw new Error("Invalid SDK scout state.");
  return {
    commentId: comment.id,
    status: { state, checkedAt, checked, cursor, candidate,
      ...(positive(approval) ? { approval } : {}), ...(positive(runId) ? { runId } : {}) }
  };
}

function message(status) {
  const { state, candidate, checked, checkedAt, runId } = status;
  const lines = [`${marker}${JSON.stringify(status)} -->`, "## SDK scout: automated status", ""];
  if (state === "watching") {
    lines.push("**No action needed.** No uncovered lead in this batch. I will keep looking every six hours.");
  } else if (state === "unavailable") {
    lines.push("**Search incomplete.** No decision or run requested. Check the Factory cycle log; the next sweep will retry.");
  } else {
    // Inline code avoids creating an upstream cross-reference from the controller.
    lines.push(`Lead: \`https://github.com/${sdk.owner}/${sdk.repo}/issues/${candidate}\`.`,
      "Screened an unassigned bug with eligible labels. Found no proposed fix label, linked PR, detected claim or PR number match at check time.",
      "This is a lead, not proof of reproducibility or permission to contribute.", "");
    if (state === "candidate") {
      lines.push("**Repository owner:** check the issue and related proposals. Post one new comment **here** with exactly one line:",
        `- \`/factory approve-sdk ${candidate}\` confirms your vetting and authorizes one paid, read-only fork validation.`,
        `- \`/factory skip-sdk ${candidate}\` remembers your decision and resumes scouting.`);
    } else if (state === "validating") {
      lines.push("Owner approval recorded. One read-only validation requested. Do not repeat the command.");
    } else {
      lines.push(state === "report" ? "**Run finished.** Inspect the staged report; a green workflow alone does not establish readiness."
        : "**Validation blocked.** Check Actions before deciding what to do. No automatic paid retry.",
      `To retire this lead and continue looking, the owner can comment \`/factory skip-sdk ${candidate}\`.`);
      if (runId) lines.push(`Run: https://github.com/${controller.owner}/${controller.repo}/actions/runs/${runId}`);
    }
  }
  lines.push("", `Checked ${checked} shortlisted issue(s) at ${checkedAt}. No upstream writes or issue claims.`);
  return lines.join("\n");
}

export function ownerDecision(comment, status, now) {
  const match = command.exec(comment.body?.trim());
  if (!match || !isOwner(comment) || !positive(comment.id) || comment.updated_at !== comment.created_at ||
      !status || Number(match[2]) !== status.candidate || !positive(status.candidate)) throw new Error("No matching owner decision.");
  const created = Date.parse(comment.created_at);
  const checked = Date.parse(status.checkedAt);
  if (!Number.isFinite(created) || created < checked || created > now || now - created > 15 * 60_000 ||
      (match[1] === "approve" && (status.state !== "candidate" || now - checked > interval)) ||
      (match[1] === "skip" && !["candidate", "report", "blocked"].includes(status.state))) {
    throw new Error("Decision expired or already handled. Check the latest scout message.");
  }
  return match[1];
}

export async function verifyPilotApproval(github, { issue, candidate, approval, now = Date.now() }) {
  if (issue !== String(pilotIssue) || !/^[1-9]\d*$/.test(candidate) || !/^[1-9]\d*$/.test(approval)) {
    throw new Error("The pilot requires the current numeric issue, candidate and approval.");
  }
  const comments = await github.paginate(github.rest.issues.listComments, { ...ticket, per_page: 100 });
  const status = scoutRecord(comments)?.status;
  const comment = comments.find((item) => String(item.id) === approval);
  if (!comment || status?.state !== "validating" || String(status.candidate) !== candidate || String(status.approval) !== approval ||
      !isOwner(comment) || comment.updated_at !== comment.created_at || comment.body.trim() !== `/factory approve-sdk ${candidate}` ||
      !(Date.parse(comment.created_at) <= now && now - Date.parse(comment.created_at) < 30 * 60_000)) {
    throw new Error("Missing, changed or expired pilot approval.");
  }
}

export async function reconcilePilot(github, context, now = Date.now()) {
  const { data: issue } = await github.rest.issues.get(ticket);
  if (issue.state !== "open" || issue.pull_request || issue.user.login !== controller.owner ||
      !["software-factory", "factory-pilot-approved", "factory-project:mcp-typescript-sdk"].every((tag) => labels(issue).includes(tag))) {
    return "Pilot ticket closed or not approved; no action.";
  }
  const comments = await github.paginate(github.rest.issues.listComments, { ...ticket, per_page: 100 });
  const record = scoutRecord(comments);
  const previous = record?.status;
  const save = async (status) => {
    const body = message(status);
    if (record) await github.rest.issues.updateComment({ ...controller, comment_id: record.commentId, body });
    else await github.rest.issues.createComment({ ...ticket, body });
    return status.state;
  };
  const event = context.payload;
  if (previous?.state === "validating") {
    const { data } = await github.rest.actions.listWorkflowRuns({
      ...controller, workflow_id: "mcp-sdk-factory.lock.yml", branch: "main", actor: "github-actions[bot]",
      created: `>=${previous.checkedAt}`, per_page: 2
    });
    if (data.total_count > 1) throw new Error("Ambiguous pilot runs.");
    const run = data.workflow_runs[0];
    if (!run && now - Date.parse(previous.checkedAt) > 30 * 60_000) return save({ ...previous, state: "blocked" });
    if (!run || run.status !== "completed" || !positive(run.id)) return "Pilot still pending.";
    return save({ ...previous, state: run.conclusion === "success" ? "report" : "blocked", runId: run.id });
  }
  const skipped = new Set(comments.filter(isOwner).map((comment) =>
    /^\/factory skip-sdk ([1-9]\d*)$/.exec(comment.body?.trim())?.[1]).filter(Boolean).map(Number));
  if (context.eventName === "issue_comment") {
    const comment = comments.find((item) => item.id === event.comment.id);
    if (context.actor !== controller.owner || event.action !== "created" || event.issue.number !== pilotIssue ||
        !comment || comment.body !== event.comment.body) throw new Error("Unrecognized pilot approval event.");
    if (ownerDecision(comment, previous, now) === "approve") {
      const { data: target } = await github.rest.issues.get({ ...sdk, issue_number: previous.candidate });
      if (target.number !== previous.candidate || skipped.has(target.number) || !eligibleIssue(target) ||
          !(Date.parse(target.updated_at) <= Date.parse(previous.checkedAt)) || !await uncovered(github, target)) {
        await save({ state: "watching", checkedAt: new Date(now).toISOString(), candidate: null, checked: 1, cursor: 0 });
        throw new Error("Lead changed or is already covered. Await the next scan.");
      }
      const pending = { ...previous, state: "validating", checkedAt: new Date(Math.floor(now / 1000) * 1000).toISOString(), approval: comment.id };
      if (!await publishedBudgetReady(github, now, { project: "mcp-typescript-sdk" })) {
        await save({ ...pending, state: "blocked" });
        throw new Error("Pilot dispatch blocked: active work, stale evidence, or incomplete budget coverage.");
      }
      await save(pending);
      try {
        await github.rest.actions.createWorkflowDispatch({
          ...controller, workflow_id: "mcp-sdk-factory.lock.yml", ref: "main",
          inputs: { issue: String(pilotIssue), candidate: String(target.number), approval: String(comment.id) }
        });
      } catch (error) {
        await save({ ...pending, state: "blocked" });
        throw error;
      }
      return "One owner-approved read-only pilot requested.";
    }
  } else if (previous && (["report", "blocked"].includes(previous.state) ||
      ((context.eventName !== "workflow_dispatch" || context.actor === "github-actions[bot]") &&
        now - Date.parse(previous.checkedAt) < interval))) {
    return "No new scout pass due.";
  }
  let status;
  try {
    status = await scoutSdk(github, { previous, skipped, now });
  } catch (error) {
    await save({ state: "unavailable", checkedAt: new Date(now).toISOString(), candidate: null, checked: 0, cursor: 0 });
    throw error;
  }
  return save(status);
}
