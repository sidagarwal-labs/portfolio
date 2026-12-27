import { nextDecision } from "./factory-cases.mjs";
import { repository } from "./factory-dashboard.mjs";
import { OrderHold } from "./factory-quality-gate.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const branch = "factory-journal";
const bot = "github-actions[bot]";
const workflow = "portfolio-factory.lock.yml";
const sha = /^[a-f0-9]{40}$/;
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const day = 86_400_000;

// The issue describes an outcome. Only code selects the checks, spending
// ceiling and publication class. No issue-supplied program or arbitrary ref.
export function trialContract(item) {
  const field = (name) => {
    const values = [...item.body.matchAll(new RegExp(`^Factory ${name}: (.*)$`, "gm"))];
    return values.length === 1 ? values[0][1].trim() : "";
  };
  const outcome = field("outcome");
  const depends = field("depends");
  if (!outcome || outcome.length > 240 || field("check") !== "writing-journey" ||
      !/^(none|#[1-9]\d*(, #[1-9]\d*){0,2})$/.test(depends)) return null;
  const dependencies = depends === "none" ? [] : depends.split(", ").map((value) => Number(value.slice(1)));
  if (new Set(dependencies).size !== dependencies.length || dependencies.some((id) => !positive(id) || id === item.number)) return null;
  return { version: 1, scope: "writing", check: "writing-journey", dependencies, release: "portfolio", attempts: 1 };
}

async function readFile(github, path, optional = false) {
  let file;
  try {
    file = (await github.rest.repos.getContent({ ...repo, ref: branch, path })).data;
  } catch (error) {
    if (!optional || error.status !== 404) throw error;
    return null;
  }
  if (file.type !== "file" || file.encoding !== "base64" || !sha.test(file.sha) || !(file.size <= 4096)) {
    throw new Error("Invalid case journal record.");
  }
  return { sha: file.sha, value: JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) };
}

function trialKey(ticket) {
  if (!positive(ticket.number) || !new RegExp(`^${ticket.number}-writing-[a-f0-9]{64}$`).test(ticket.key) ||
      ticket.scope !== "writing" || ticket.contract?.check !== "writing-journey" || ticket.reporter) {
    throw new Error("Invalid writing trial.");
  }
  return `cases/${ticket.number}`;
}

async function authorization(github, ticket, base) {
  const path = `${trialKey(ticket)}/approval.json`;
  const { data: journal } = await github.rest.repos.getBranch({ ...repo, branch });
  if (journal.protected !== true) throw new OrderHold("Protect the dedicated case journal before activation.");
  const file = await readFile(github, path);
  const { data: commits } = await github.rest.repos.listCommits({ ...repo, sha: branch, path, per_page: 2 });
  const approval = file.value;
  if (commits.length !== 1 || commits[0].author?.login !== repo.owner ||
      commits[0].commit?.verification?.verified !== true || approval.version !== 1 || approval.order !== ticket.key ||
      approval.base !== base || !sha.test(base) || approval.reviewedDifferences !== true ||
      !Array.isArray(approval.observations) || approval.observations.length !== 8 ||
      !approval.observations.every(positive) || new Set(approval.observations).size !== 8) {
    throw new OrderHold("Missing, changed or unsigned owner trial approval.");
  }
  for (const number of ticket.contract.dependencies) {
    const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
    if (pr.number !== number || !pr.merged || pr.base?.repo?.full_name !== repository || pr.base.ref !== "main") {
      throw new OrderHold("Unmet trial dependency.");
    }
  }
  return file;
}

async function observationWeek(github, ids, now) {
  const times = [];
  for (const id of ids) {
    const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: id });
    const { data } = await github.rest.actions.listJobsForWorkflowRun({ ...repo, run_id: id, per_page: 100 });
    const snapshots = data.jobs.filter((job) => job.name === "snapshot");
    const [job] = snapshots;
    if (run.id !== id || run.run_attempt !== 1 || run.repository?.full_name !== repository ||
        run.head_repository?.full_name !== repository || run.path !== ".github/workflows/factory-dashboard.yml" ||
        run.head_branch !== "main" || !sha.test(run.head_sha) || run.event !== "workflow_dispatch" ||
        run.actor?.login !== bot || run.status !== "completed" || run.conclusion !== "success" ||
        data.total_count !== data.jobs.length || snapshots.length !== 1 || job.run_id !== id ||
        job.run_attempt !== 1 || job.head_sha !== run.head_sha || job.conclusion !== "success" ||
        !job.steps.some((step) => step.name === "Record read-only controller comparison" && step.conclusion === "success")) {
      throw new OrderHold("Unverified shadow run.");
    }
    times.push(Date.parse(job.completed_at));
  }
  if (!times.every((t, index) => t <= now && (!index || (t > times[index - 1] && t - times[index - 1] <= 1.5 * day))) ||
      times.at(-1) - times[0] < 7 * day || now - times.at(-1) > day) throw new OrderHold("A recent observation week is required.");
}

function matches(effect, ticket, base, approval) {
  return effect?.version === 1 && effect.order === ticket.key && effect.base === base && effect.approval === approval &&
    positive(effect.controller) && Number.isFinite(Date.parse(effect.claimedAt));
}

export async function verifyTrialRun(github, ticket, run) {
  const approval = await authorization(github, ticket, run.head_sha);
  const file = await readFile(github, `${trialKey(ticket)}/dispatch.json`);
  const effect = file.value;
  if (!matches(effect, ticket, run.head_sha, approval.sha) || run.run_attempt !== 1 ||
      effect.state !== "recorded" || effect.run !== run.id || run.display_title !== `Portfolio order ${ticket.key}` ||
      run.actor?.login !== bot || !(Date.parse(run.created_at) >= Date.parse(effect.claimedAt))) {
    throw new OrderHold("Trial requires a matching dispatch receipt.");
  }
}

// A first create is conditional on absence. A conflict, timeout or lost
// response leaves a durable claim: reconciliation can only record a run.
export async function dispatchTrial(github, context, ticket, runs, recheck, now = Date.now()) {
  const { sha: base, runId: controller } = context;
  if (context.ref !== "refs/heads/main" || context.actor !== bot || context.eventName !== "workflow_dispatch" ||
      context.payload.repository.full_name !== repository || !positive(controller) || !sha.test(base)) {
    throw new Error("Only the trusted heartbeat can commission the trial.");
  }
  const approval = await authorization(github, ticket, base);
  const path = `${trialKey(ticket)}/dispatch.json`;
  const existing = await readFile(github, path, true);
  const candidates = runs.filter((r) => r.display_title === `Portfolio order ${ticket.key}`);
  const save = async (value, previous) => {
    const { data } = await github.rest.repos.createOrUpdateFileContents({
      ...repo, branch, path, ...(previous && { sha: previous }),
      message: `Record case ${ticket.number}: ${value.state}\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`,
      content: Buffer.from(JSON.stringify(value)).toString("base64")
    });
    if (!sha.test(data.content?.sha)) throw new Error("Case journal update unconfirmed.");
    return data.content.sha;
  };
  if (existing) {
    const claim = existing.value;
    if (!matches(claim, ticket, base, approval.sha)) throw new OrderHold("Different trial claim already exists.");
    if (claim.state === "recorded" && positive(claim.run)) return claim.run;
    const [run] = candidates;
    if (claim.state !== "claimed" || candidates.length !== 1 || !positive(run.id) || run.head_sha !== base ||
        run.head_branch !== "main" || run.run_attempt !== 1 || run.path !== `.github/workflows/${workflow}` ||
        run.repository?.full_name !== repository || run.head_repository?.full_name !== repository ||
        run.actor?.login !== bot || run.event !== "workflow_dispatch" ||
        !(Date.parse(run.created_at) >= Date.parse(claim.claimedAt))) throw new OrderHold("Ambiguous case dispatch; do not repeat.");
    await save({ ...claim, state: "recorded", run: run.id }, existing.sha);
    return run.id;
  }
  if (candidates.length) throw new OrderHold("An earlier assignment exists.");
  await observationWeek(github, approval.value.observations, now);
  const facts = await recheck();
  if (nextDecision(facts, now).action !== "build") throw new OrderHold("Case no longer eligible.");
  const claim = { version: 1, order: ticket.key, base, approval: approval.sha, controller,
    state: "claimed", claimedAt: isoSeconds(now) };
  const claimed = await save(claim);
  const { status, data } = await github.request("POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches", {
    ...repo, workflow_id: workflow, ref: "main", headers: { "X-GitHub-Api-Version": "2026-03-10" },
    inputs: { mode: "investigate", publish: "true", order: ticket.key, issue: String(ticket.number) }
  });
  if (status !== 200 || !positive(data?.workflow_run_id)) throw new Error("Missing trial run receipt; reconcile the claim.");
  await save({ ...claim, state: "recorded", run: data.workflow_run_id }, claimed);
  return data.workflow_run_id;
}

function isoSeconds(now) {
  return new Date(Math.floor(now / 1000) * 1000).toISOString();
}
