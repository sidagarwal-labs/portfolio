import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { repository } from "./factory-dashboard.mjs";
import { inspectHandoff, verifyCheckpoint } from "./factory-delivery-evidence.mjs";
import { orderInput, portfolioQueue, verifyTicket, withContracts } from "./factory-orders.mjs";
import { OrderHold, portfolioConflicts, portfolioRoute } from "./factory-quality-gate.mjs";
import { checkpointTitle, completedJobs, controllerCheck, firstAttempt, history, replacementParent } from "./factory-repair.mjs";

const repo = { owner: "sidagarwal-labs", repo: "portfolio" };
const workflow = "test-portfolio.yml";
const sourceWorkflow = "portfolio-factory.lock.yml";
const bot = "github-actions[bot]";

export async function pendingCheckpoint(github, run) {
  if (!Number.isSafeInteger(run.id) || !/^[a-f0-9]{40}$/.test(run.head_sha) ||
      !firstAttempt(run, sourceWorkflow, run.head_sha) || !["success", "failure"].includes(run.conclusion)) return null;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: run.id, per_page: 100 });
  if (data.total_count !== data.artifacts.length) throw new Error("Incomplete checkpoint history.");
  const entries = data.artifacts.filter((item) => item.name.startsWith("factory-pending-"));
  if (entries.length !== 1 || entries[0].expired !== false) return null;
  const digest = /^factory-pending-([a-f0-9]{64})$/.exec(entries[0].name)?.[1];
  if (!digest) throw new Error("Malformed pending checkpoint.");
  const [, agent] = await completedJobs(github, run.id, ["queue", "agent", "detection", "safe_outputs"], run.head_sha);
  if (!agent.steps.some((step) => step.name === "Preserve approved candidate" && step.conclusion === "success")) {
    throw new OrderHold("No trusted checkpoint upload.");
  }
  return digest;
}

export async function dispatchCheckpoint(github, run) {
  const digest = await pendingCheckpoint(github, run);
  if (!digest) return "No pending checkpoint.";
  const checks = await history(github, workflow, run.created_at);
  if (checks.some((check) => controllerCheck(check) && check.display_title === checkpointTitle(run.id, digest))) {
    return "Checkpoint already requested.";
  }
  await github.rest.actions.createWorkflowDispatch({
    ...repo, workflow_id: workflow, ref: "main", inputs: { factory_candidate: String(run.id), factory_digest: digest }
  });
  return `Requested independent checkpoint verification for ${run.id}.`;
}

// Both callers have read-only credentials. Only the test runner checks out
// the proposed tree; attest reconstructs it independently from Git objects.
export async function loadCheckpoint(github, context, testedTree = null) {
  const { factory_candidate: input, factory_digest: digest, ...others } = context.payload.inputs;
  const source = Number(input);
  if (context.eventName !== "workflow_dispatch" || context.actor !== bot || context.ref !== "refs/heads/main" ||
      context.payload.repository.full_name !== repository || process.env.GITHUB_RUN_ATTEMPT !== "1" ||
      !Number.isSafeInteger(source) || source <= 0 || String(source) !== input || !/^[a-f0-9]{64}$/.test(digest) ||
      Object.values(others).some(Boolean)) throw new Error("Invalid checkpoint dispatch.");
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: source });
  if (run.id !== source || await pendingCheckpoint(github, run) !== digest) throw new Error("Checkpoint origin changed.");
  const items = await portfolioQueue(github);
  const base = run.head_sha;
  const parent = await replacementParent(github, run, { source, base, number: 0 });
  const order = await verifyTicket(github, run, items);
  const ticket = order ?? parent?.ticket;
  if (ticket?.reporter) throw new OrderHold("A staged reporter has no automatic checkpoint.");
  const held = items.filter((item) => item.number !== parent?.number && !parent?.branches?.some((prior) => prior.number === item.number) &&
    !(ticket && portfolioRoute(item).state === "ready"));
  const bounds = { ...portfolioConflicts(await withContracts(github, held)), scope: ticket?.scope };
  const root = path.join(process.env.RUNNER_TEMP, "portfolio-checkpoint");
  const download = (name, dir) => execFileSync("gh", ["run", "download", input, "--repo", repository, "-n", name, "--dir", dir]);
  download(`factory-pending-${digest}`, root);
  download("agent", path.join(root, "agent"));
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  if (base !== context.sha) git("fetch", "--no-tags", "--unshallow", "origin", base, context.sha);
  const patch = await verifyCheckpoint(root, {
    source, base, digest, order: order ? orderInput(order) : "", repair: parent?.key, bounds, current: context.sha
  });
  if (testedTree !== null && testedTree !== patch.tree) throw new Error("Checkpoint test and attestation trees disagree.");
  const head = git("-c", "user.name=Portfolio CI", "-c", "user.email=portfolio-ci@example.invalid",
    "commit-tree", patch.tree, "-p", context.sha, "-m", `Check recovered candidate ${source}`,
    "-m", "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  if (testedTree === null) git("switch", "--detach", head);
  return { tree: patch.tree, head };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [command, root, run, base, digest] = process.argv.slice(2);
  if (command !== "inspect" || !root || !/^[1-9]\d*$/.test(run) || process.argv.length !== 7) {
    throw new Error("Usage: node scripts/factory-checkpoint.mjs inspect <directory> <source-run> <base> <patch-sha256>");
  }
  const report = await inspectHandoff(root, { source: Number(run), base, digest });
  console.log(JSON.stringify(report, null, 2));
  console.warn("Unreviewed data only. Verify origin, assignment, frozen tests, independent review and current-tree CI before use.");
}
