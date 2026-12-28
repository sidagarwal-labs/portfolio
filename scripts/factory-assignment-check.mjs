import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { approved, checkoutFork, checkoutRetrieval, requireHeldDraft, reviewed, spladePin, verifyPublicMain } from "./factory-assignment.mjs";
import { repository } from "./factory-dashboard.mjs";
import { session, terminalOutcome, verifyReassessment, verifySpecialists } from "./factory-delivery-evidence.mjs";
import { inspectForkPatch, inspectRetrievalPatch } from "./factory-quality-gate.mjs";
import { verifyForkSource } from "./factory-forks.mjs";
import { completedJobs } from "./factory-repair.mjs";
import { rejection, verifyTestRevision } from "./factory-retrieval-return.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const read = (dir, file) => JSON.parse(readFileSync(path.join(dir, "usage", file), "utf8"));

export function requireCleanAssessment(info, verdict, run) {
  return cleanAssessment(info, verdict, run, "sidagarwal-labs");
}

export function verifyRunDetector(dir, run, actor, staged) {
  cleanAssessment(read(dir, "aw_info.json"), read(dir, "detection/detection_result.json"), run, actor, staged);
}

function cleanAssessment(info, verdict, run, actor, staged = true) {
  if (info.run_id !== run.id || info.run_attempt !== "1" || info.repository !== repository ||
      !actor || info.actor !== actor || info.staged !== staged || info.dry_run !== false ||
      info.sha !== run.head_sha || info.ref !== "refs/heads/main" ||
      info.workflow_id !== `${repository}/.github/workflows/portfolio-factory.lock.yml@refs/heads/main` ||
      verdict.job_result !== "success" || verdict.conclusion !== "success" || verdict.reason !== "" ||
      verdict.prompt_injection !== false || verdict.malicious_patch !== false || verdict.secret_leak !== false) {
    throw new Error("Missing clean detector verdict for this exact run.");
  }
}

export async function prepareFork(github, context, phase) {
  if (!["baseline", "candidate"].includes(phase) || process.env.GITHUB_RUN_ATTEMPT !== "1" ||
      git(".", "rev-parse", "HEAD") !== context.sha) throw new Error("Invalid fork check environment.");
  const { run, task, digest } = await verifyForkSource(github, context);
  const dir = mkdtempSync(path.join(process.env.RUNNER_TEMP, "fork-proof-"));
  try {
    const artifact = `factory-fork-${task.ticket}-${digest}`;
    execFileSync("gh", ["run", "download", String(run.id), "--repo", repository, "-n", "agent", "-n", "usage",
      "-n", artifact, "--dir", dir]);
    verifyRunDetector(dir, run, task.id === "livebench" ? "sidagarwal-labs" : "github-actions[bot]", true);
    const agent = path.join(dir, "agent");
    if (await terminalOutcome(agent) !== "noop") throw new Error("Fork proposal has no staged result.");
    await verifySpecialists(await session(agent), digest);
    checkoutFork(task);
    return materializeFork({
      repository: "factory-target", base: task.pin, file: path.join(dir, artifact, "candidate.patch"), digest
    }, task.id, phase);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function materializeFork(input, project, phase) {
  const { repository: target, base, digest } = input;
  // A post-restore check alone misses dirty files overwritten by the patch.
  if (git(target, "rev-parse", "HEAD") !== base || git(target, "status", "--porcelain", "--untracked-files=all", "--ignored")) {
    throw new Error("Require a clean fork checkout at the exact reviewed revision.");
  }
  const patch = inspectForkPatch(input, project);
  const paths = phase === "candidate" ? patch.changedFiles : phase === "baseline" ? patch.regressionFiles : null;
  if (!paths) throw new Error("Invalid fork check phase.");
  git(target, "restore", `--source=${patch.tree}`, "--staged", "--worktree", "--", ...paths);
  const tree = git(target, "write-tree");
  if (git(target, "diff", "--name-only") || git(target, "ls-files", "--others", "--exclude-standard") ||
      (phase === "candidate" ? tree !== patch.tree :
        git(target, "diff", "--cached", "--name-only", base) !== paths.join("\n"))) {
    throw new Error("Unexpected fork integration.");
  }
  console.log(`Verified ${phase} inputs for ${project} at ${base}, proposal ${digest}, tree ${tree}.`);
  return { project, tests: patch.regressionFiles, python: patch.changedFiles.filter((file) => file.endsWith(".py")) };
}

async function evidence(github, context, ticket, source, extra, key = approved[ticket].pin) {
  const id = Number(source);
  if (context.actor !== "sidagarwal-labs" || context.ref !== "refs/heads/main" || context.eventName !== "workflow_dispatch" ||
      context.payload.repository.full_name !== repository || git(".", "rev-parse", "HEAD") !== context.sha ||
      !Number.isSafeInteger(id) || id < 1 || String(id) !== source) throw new Error("Owner dispatch on current main required.");
  const { data: run } = await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: id });
  if (run.id !== id || run.head_branch !== "main" || run.head_sha !== context.sha || run.actor.login !== context.actor ||
      run.event !== "workflow_dispatch" || run.run_attempt !== 1 || run.status !== "completed" || run.conclusion !== "success" ||
      run.repository.full_name !== repository || run.head_repository.full_name !== repository ||
      run.path !== ".github/workflows/portfolio-factory.lock.yml" ||
      run.display_title !== `Factory assignment ${ticket} at ${key}`) throw new Error("Wrong assignment source.");
  const [, agent] = await completedJobs(github, id, ["queue", "agent", "detection", "safe_outputs", "conclusion"], context.sha);
  const passed = (name) => agent.steps.some((step) => step.name === name && step.conclusion === "success");
  if (!passed("Verify the owner assignment") || (extra && !passed("Retain reviewed retrieval example"))) {
    throw new Error("Missing hosted assignment proof.");
  }
  const dir = mkdtempSync(path.join(process.env.RUNNER_TEMP, "assignment-"));
  execFileSync("gh", ["run", "download", source, "--repo", repository, "--name", "agent", "--name", "usage",
    ...(extra ? ["--name", extra] : []), "--dir", dir]);
  requireCleanAssessment(read(dir, "aw_info.json"), read(dir, "detection/detection_result.json"), run);
  return dir;
}

export async function prepareRetrieval(github, context) {
  const { source, digest, splade } = context.payload.inputs;
  const pin = splade === "true" ? spladePin : approved[233].pin;
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("Invalid retrieval digest.");
  const artifact = `factory-retrieval-${digest}`;
  const dir = await evidence(github, context, 233, source, artifact, pin === spladePin ? pin : rejection);
  const agent = path.join(dir, "agent");
  if (await terminalOutcome(agent) !== "noop") throw new Error("No completed staging report.");
  await verifySpecialists(await session(agent), digest);
  if (pin === spladePin) {
    await verifyPublicMain(github, "huggingface", "sentence-transformers", pin);
    await verifyPublicMain(github, "sidagarwal-labs", "sentence-transformers", pin, "huggingface/sentence-transformers");
  }
  checkoutRetrieval(pin);
  const input = { repository: "factory-target", base: pin, file: path.join(dir, artifact, "candidate.patch"), digest };
  if (pin === spladePin) return materializeSplade(input, process.env.RUNNER_TEMP);
  const { tree, changedFiles, regressionFiles } = inspectRetrievalPatch(input);
  git("factory-target", "restore", `--source=${tree}`, "--staged", "--worktree", "--", ...changedFiles);
  verifyTestRevision(readFileSync(path.join("factory-target", regressionFiles[0]), "utf8"));
  if (git("factory-target", "write-tree") !== tree || git("factory-target", "diff", "--name-only")) {
    throw new Error("Retrieval integration changed.");
  }
  console.log(`Verified ${digest} on ${approved[233].pin}; tested input tree ${tree}.`);
}

export function materializeSplade(input, output) {
  const { repository: cwd, base } = input;
  const { tests: [check] } = materializeFork(input, "splade", "candidate");
  const script = "examples/sparse_encoder/training/nli/train_splade_nli.py";
  const before = execFileSync("git", ["show", `${base}:${script}`], { cwd, encoding: "utf8" });
  if (readFileSync(path.join(cwd, script), "utf8") !== before.replaceAll('"pair-score"', '"pair"') ||
      git(cwd, "diff", "--cached", "--summary", base, "--", "examples")) {
    throw new Error("Unexpected changes outside the two AllNLI subset selections.");
  }
  // The reviewer signed both writers' files. Keep the probe outside the two-file contribution.
  writeFileSync(path.join(output, "baseline.py"), before, { flag: "wx" });
  writeFileSync(path.join(output, "check_nli.py"), readFileSync(path.join(cwd, check)), { flag: "wx" });
  git(cwd, "restore", "--source=HEAD", "--staged", "--worktree", "--", check);
  const tree = git(cwd, "write-tree");
  const patch = execFileSync("git", ["diff", "--binary", "--full-index", "--no-renames", base, tree, "--"], { cwd });
  writeFileSync(path.join(output, "splade-nli.patch"), patch, { flag: "wx" });
  console.log(`SPLADE contribution tree ${tree}, SHA-256 ${createHash("sha256").update(patch).digest("hex")}.`);
}

// Test only. An operator must independently check the original publication
// and explicitly resolve the hold. This path cannot promote or deliver.
export async function checkHeldDraft(github, context, pr) {
  const { factory_recheck: source, factory_run, factory_resume, factory_merge, factory_candidate } = context.payload.inputs;
  if (factory_run || factory_resume || factory_merge || factory_candidate) throw new Error("Conflicting test request.");
  requireHeldDraft(pr);
  const dir = await evidence(github, context, 230, source);
  const agent = path.join(dir, "agent");
  if (await terminalOutcome(agent) !== "create_pull_request") throw new Error("Missing staged PR.");
  await verifyReassessment(await session(agent), reviewed);
  const patches = readdirSync(agent).filter((file) => file.endsWith(".patch"));
  if (patches.length !== 1) throw new Error("Missing exact detector patch.");
  const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, "index") };
  execFileSync("git", ["read-tree", context.sha], { env });
  execFileSync("git", ["apply", "--cached"], { env, input: readFileSync(path.join(agent, patches[0])) });
  const raw = execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "--no-renames", context.sha, "--"], { env });
  if (createHash("sha256").update(raw).digest("hex") !== reviewed) throw new Error("Detector input changed.");
  return reviewed;
}
