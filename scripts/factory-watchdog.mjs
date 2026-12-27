import { repository } from "./factory-dashboard.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const operations = "Factory 3.0: operations";
const actors = new Set(["owner", "controller", "ci", "worker", "reviewer"]);
const reasons = new Set(["incident", "expired", "failed", "hold", "approval", "unverified", "spent", "review-unavailable",
  "review", "testing", "running", "budget", "capacity", "conflict", "slot", "eligible", "ready"]);

export function notices(snapshot, now) {
  const time = Date.parse(snapshot?.generatedAt);
  const flow = Array.isArray(snapshot?.projects) && snapshot.projects.find((p) => p?.id === "portfolio")?.flow;
  const report = flow?.controller;
  if (snapshot?.repository !== repository || snapshot.version !== 1 || !(now >= time && now - time <= 1800000) ||
      !Array.isArray(report?.cases) || report.mode !== "observe" || report.at !== snapshot.generatedAt) {
    const last = Date.parse(flow?.observationUnavailableSince);
    return [{ key: `telemetry-${last <= time ? last : Number.isFinite(time) && time <= now ? time : 0}`,
      body: "Factory telemetry is stale or unavailable. Check the dashboard publisher and heartbeat. Do not infer idle workers or zero spend." }];
  }
  const result = [];
  for (const row of report.cases) {
    if (typeof row?.alert !== "boolean") throw new Error("Invalid case observation.");
    if (!row.alert) continue;
    const since = Date.parse(row.since);
    if (typeof row.id !== "string" || !/^(item|run)-[1-9]\d*$/.test(row.id) || !actors.has(row.actor) || !reasons.has(row.reason) ||
        !(since > 0 && since <= time) || (row.item !== null && !(Number.isSafeInteger(row.item) && row.item > 0))) {
      throw new Error("Invalid exception data. No notice sent.");
    }
    const deadline = Date.parse(row.deadline);
    result.push({
      key: row.urgent && Number.isFinite(deadline) ? `${row.id}-deadline-${deadline}` : `${row.id}-${row.reason}-${since}`,
      body: `Portfolio ${row.id}: **${row.reason}**. Next actor: ${row.actor}. ` +
        (row.item ? `[Inspect #${row.item}](https://github.com/${repository}/issues/${row.item}). ` : "") +
        (Number.isFinite(deadline) ? `Evidence deadline: ${new Date(deadline).toISOString()}. ` : "") +
        "Check the live evidence; this notice does not grant a retry or release."
    });
  }
  return result;
}

export async function notifyOperations(github, number, now = Date.now()) {
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error("Expected one operations issue.");
  const ref = { ...repo, issue_number: number };
  const { data: issue } = await github.rest.issues.get(ref);
  if (issue.number !== number || issue.title !== operations || issue.state !== "open" || issue.locked !== false ||
      issue.pull_request || issue.user?.login !== repo.owner || issue.author_association !== "OWNER" ||
      issue.labels.length !== 1 || issue.labels[0].name !== "factory-alerts") {
    throw new Error("Notifications require the dedicated, open owner operations issue.");
  }
  let snapshot;
  try {
    const { data } = await github.rest.repos.getContent({ ...repo, ref: "factory-status", path: "status.json" });
    snapshot = JSON.parse(Buffer.from(data.content, "base64"));
  } catch (error) {
    if (!(error instanceof SyntaxError) && ![404, 502, 503, 504].includes(error.status)) throw error;
    console.warn("Unable to verify the public dashboard; alerting on missing telemetry.");
  }
  const pending = notices(snapshot, now);
  if (!pending.length) return 0;
  const comments = await github.paginate(github.rest.issues.listComments, { ...ref, per_page: 100 });
  const sent = new Set(comments.filter((c) => c.user?.type === "Bot" && c.user.login === "github-actions[bot]")
    .map((c) => c.body.split("\n")[0]));
  let count = 0;
  for (const { key, body } of pending) {
    const marker = `<!-- factory-episode:${key} -->`;
    if (sent.has(marker)) continue;
    await github.rest.issues.createComment({ ...ref, body: `${marker}\n${body}` });
    sent.add(marker);
    if (++count === 5) break;
  }
  return count;
}
