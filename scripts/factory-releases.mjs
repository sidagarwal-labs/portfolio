import { repository } from "./factory-dashboard.mjs";
import { repairHistoryMs, runJobs } from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const positive = (id) => Number.isSafeInteger(id) && id > 0;

function pagesRun(run) {
  return positive(run?.id) && positive(run.run_attempt) && run.path === ".github/workflows/deploy.yml" &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.head_branch === "main" && /^[a-f0-9]{40}$/.test(run.head_sha) &&
    ["push", "schedule", "workflow_dispatch"].includes(run.event) &&
    Date.parse(run.updated_at) >= Date.parse(run.created_at);
}

export function deploymentsFor(pr, deployments) {
  if (!pr?.merged || pr.base.ref !== "main") return [];
  return deployments.filter((run) => pagesRun(run) && run.head_sha === pr.merge_commit_sha &&
    Date.parse(run.updated_at) >= Date.parse(pr.merged_at)).sort((a, b) => b.id - a.id);
}

// Older deployments predate verify-live. They can establish delivery, but
// only a matching Pages job and live check together can prove recovery.
export async function deploymentReceipt(github, run) {
  if (!pagesRun(run) || run.status !== "completed" || run.conclusion !== "success") return null;
  const jobs = await runJobs(github, run.id);
  const verified = (name, step) => {
    const matches = jobs.filter((job) => job.name === name);
    const [job] = matches;
    return matches.length === 1 && job.run_id === run.id && job.run_attempt === run.run_attempt &&
      job.head_sha === run.head_sha && job.status === "completed" && job.conclusion === "success" &&
      job.steps.filter((s) => s.name === step && s.conclusion === "success").length === 1 ? job : null;
  };
  const deploy = verified("deploy", "Deploy to GitHub Pages");
  const at = Date.parse(deploy?.completed_at);
  if (!(at >= Date.parse(run.created_at) && at <= Date.parse(run.updated_at))) return null;
  const live = jobs.some((job) => job.name === "verify-live");
  if (live && !verified("verify-live", "Verify the deployed revision and visitor journey")) return null;
  return { deployment: run.id, deployedAt: new Date(at).toISOString(), ...(live && { smoke: "passed" }) };
}

// The workflow listing shows only the latest attempt. A manual rerun must
// not erase an earlier failure or count one deployment ID more than once.
async function firstFailure(github, run) {
  for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
    const entry = attempt === run.run_attempt ? run : (await github.rest.actions.getWorkflowRunAttempt({
      ...repo, run_id: run.id, attempt_number: attempt
    })).data;
    if (!pagesRun(entry) || entry.id !== run.id || entry.run_attempt !== attempt || entry.head_sha !== run.head_sha) {
      throw new Error("Unverified deployment attempt.");
    }
    if (entry.status === "completed" && ["failure", "timed_out"].includes(entry.conclusion)) return entry;
  }
  return null;
}

export async function stability(github, deployments, now) {
  const runs = deployments.filter(pagesRun);
  const failures = new Map();
  for (const run of runs) {
    const failed = await firstFailure(github, run);
    if (failed) failures.set(run.id, failed);
  }
  const { data: issues } = await github.rest.issues.listForRepo({
    ...repo, labels: "factory-incident", state: "all", since: new Date(now - repairHistoryMs).toISOString(), per_page: 100
  });
  if (issues.length >= 100) throw new Error("Incomplete incident history.");
  const byDeployment = new Map([...failures.keys()].map((id) => [id, { id }]));
  const unresolved = new Set();
  const fixes = new Map();
  let rollbacks = 0, corrections = 0, incomplete = false;
  for (const issue of issues) {
    if (issue.pull_request || issue.user?.login !== repo.owner || issue.author_association !== "OWNER") continue;
    const lines = [...(issue.body ?? "").matchAll(/^Factory incident: (incident|rollback|correction) ([1-9]\d*)(?: recovered by ([1-9]\d*))?$/gm)];
    const [line] = lines;
    const source = Number(line?.[2]), fix = Number(line?.[3]);
    if (lines.length !== 1 || !positive(source)) { incomplete = true; continue; }
    const from = failures.get(source) ?? runs.find((r) => r.id === source && r.status === "completed" && r.conclusion === "success");
    if (!from) continue;
    if (!byDeployment.has(source)) byDeployment.set(source, { id: source });
    if (line[1] === "rollback") rollbacks++;
    if (line[1] === "correction") corrections++;
    if (issue.state !== "closed" || !positive(fix) || source === fix) {
      unresolved.add(source);
      if (issue.state === "closed") incomplete = true;
      continue;
    }
    if (!fixes.has(fix)) fixes.set(fix, await deploymentReceipt(github, runs.find((r) => r.id === fix)));
    const receipt = fixes.get(fix);
    const seconds = (Date.parse(receipt?.deployedAt) - Date.parse(from.updated_at)) / 1000;
    if (receipt?.smoke !== "passed" || !(seconds > 0)) {
      unresolved.add(source);
      incomplete = true;
      continue;
    }
    const incident = byDeployment.get(source);
    if (!incident.restoredAt || receipt.deployedAt > incident.restoredAt) {
      byDeployment.set(source, { id: source, restoredAt: receipt.deployedAt, seconds });
    }
  }
  for (const id of unresolved) byDeployment.set(id, { id });
  const recovered = [...byDeployment.values()].filter((entry) => entry.restoredAt);
  return { byDeployment, failures: failures.size, incidents: byDeployment.size, rollbacks, corrections,
    recovered: recovered.length, recoverySeconds: recovered.reduce((sum, entry) => sum + entry.seconds, 0), incomplete };
}
