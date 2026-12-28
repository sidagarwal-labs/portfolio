import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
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

async function readFile(github, path, optional = false, ref = branch) {
  let file;
  try {
    file = (await github.rest.repos.getContent({ ...repo, ref, path })).data;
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
  if (journal.protected !== true || !sha.test(journal.commit?.sha)) throw new OrderHold("Protect the dedicated case journal before activation.");
  const file = await readFile(github, path, false, journal.commit.sha);
  const { data: commits } = await github.rest.repos.listCommits({ ...repo, sha: journal.commit.sha, path, per_page: 2 });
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
  return { ...file, signedAt: Date.parse(commits[0].commit.committer?.date) };
}

async function observationWeek(github, approval, now) {
  const times = [];
  for (const id of approval.value.observations) {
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
      times.at(-1) - times[0] < 7 * day || now - times.at(-1) > day ||
      !(approval.signedAt >= times.at(-1) && approval.signedAt <= now)) throw new OrderHold("A recent, reviewed observation week is required.");
}

function matches(effect, ticket, base, approval) {
  return effect?.version === 1 && effect.order === ticket.key && effect.base === base && effect.approval === approval &&
    effect.root === ticket.number && effect.actor === "controller" && effect.check === ticket.contract.check &&
    positive(effect.controller) && Number.isFinite(Date.parse(effect.claimedAt));
}

async function readEffect(github, path, optional = false) {
  const file = await readFile(github, path, optional);
  if (!file) return null;
  const { data: commits } = await github.rest.repos.listCommits({ ...repo, sha: branch, path, per_page: 3 });
  const recorded = file.value?.state === "recorded";
  if (commits.length !== (recorded ? 2 : 1) || commits.some((entry) =>
    !sha.test(entry.sha) || entry.author?.login !== bot || entry.commit?.verification?.verified !== true)) {
    throw new OrderHold("Unverified case journal writer or extra receipt revision.");
  }
  const latest = await readFile(github, path, false, commits[0].sha);
  const claim = recorded ? (await readFile(github, path, false, commits[1].sha)).value : latest.value;
  if (file.sha !== latest.sha || claim.state !== "claimed" || claim.run !== undefined ||
      (recorded && JSON.stringify({ ...claim, state: "recorded", run: file.value.run }) !== JSON.stringify(file.value))) {
    throw new OrderHold("Dispatch receipt changed or is not linked to the original claim.");
  }
  return file;
}

export async function verifyTrialRun(github, ticket, run) {
  const approval = await authorization(github, ticket, run.head_sha);
  const file = await readEffect(github, `${trialKey(ticket)}/dispatch.json`);
  const effect = file.value;
  if (!matches(effect, ticket, run.head_sha, approval.sha) || run.run_attempt !== 1 ||
      effect.state !== "recorded" || effect.run !== run.id || run.display_title !== `Portfolio order ${ticket.key}` ||
      run.actor?.login !== bot || run.event !== "workflow_dispatch" || run.path !== `.github/workflows/${workflow}` ||
      run.head_branch !== "main" || run.repository?.full_name !== repository || run.head_repository?.full_name !== repository ||
      !(Date.parse(run.created_at) >= Date.parse(effect.claimedAt) && Date.parse(run.created_at) < Date.parse(effect.claimedAt) + 90 * 60000)) {
    throw new OrderHold("Trial requires a matching dispatch receipt.");
  }
  const { data: controller } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: effect.controller });
  if (controller.id !== effect.controller || controller.actor?.login !== bot || controller.run_attempt !== 1 ||
      controller.path !== ".github/workflows/factory-cycle.yml" || controller.head_sha !== run.head_sha ||
      controller.repository?.full_name !== repository || controller.head_repository?.full_name !== repository ||
      controller.head_branch !== "main" || controller.event !== "workflow_dispatch" ||
      !(Date.parse(controller.created_at) <= Date.parse(effect.claimedAt))) {
    throw new OrderHold("Unverified trial controller.");
  }
  await observationWeek(github, approval, Date.parse(effect.claimedAt));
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
  const existing = await readEffect(github, path, true);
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
  const { data: prior } = await github.rest.repos.listCommits({ ...repo, sha: branch, path, per_page: 1 });
  if (candidates.length || prior.length) throw new OrderHold("An earlier assignment or deleted claim exists.");
  await observationWeek(github, approval, now);
  const facts = await recheck();
  if (nextDecision(facts, now).action !== "build") throw new OrderHold("Case no longer eligible.");
  const claim = { version: 1, root: ticket.number, order: ticket.key, base, approval: approval.sha, controller,
    actor: "controller", check: ticket.contract.check, state: "claimed", claimedAt: isoSeconds(now) };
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

// Preview the digest on an actual case-writing ticket. This reads GitHub,
// never initializes the journal, signs a receipt or grants work.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const number = Number(process.argv[2]);
  if (!positive(number) || process.argv.length !== 3) throw new Error("Specify one trial issue number.");
  const read = (path) => JSON.parse(execFileSync("gh", ["api", "--method", "GET", "--paginate", "--slurp",
    `repos/${repository}/${path}`], { encoding: "utf8" }));
  const [item] = read(`issues/${number}`);
  const { approvedTicket } = await import("./factory-orders.mjs");
  const ticket = await approvedTicket({ rest: { issues: { listEvents() {} } },
    paginate: () => read(`issues/${number}/events?per_page=100`).flat() }, item, Date.now(), { claiming: true });
  if (!ticket?.contract) throw new Error("An explicitly approved case-writing ticket is required.");
  const [main] = read("branches/main");
  console.log(JSON.stringify({ version: 1, order: ticket.key, base: main.commit.sha,
    reviewedDifferences: false, observations: [] }, null, 2));
}
