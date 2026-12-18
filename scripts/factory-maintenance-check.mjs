import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { pathToFileURL } from "node:url";
import { checkTitle, checkWorkflow, maintenanceArtifact } from "./factory-maintenance.mjs";
import { inspectMaintenancePatch } from "./factory-quality-gate.mjs";
import { history } from "./factory-repair.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const plan = () => path.join(process.env.RUNNER_TEMP, "maintenance-check.json");

export async function prepareEvaluation(github, context) {
  const { source, digest } = context.payload.inputs;
  const id = Number(source);
  if (!Number.isSafeInteger(id) || id < 1 || String(id) !== source || !/^[a-f0-9]{64}$/.test(digest) ||
      git("rev-parse", "HEAD") !== context.sha) throw new Error("Invalid maintenance check.");
  const { data: origin } = await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: id });
  if (origin.id !== id || origin.head_sha !== context.sha || await maintenanceArtifact(github, origin) !== digest) {
    throw new Error("Stale maintenance proposal.");
  }
  const checks = await history(github, checkWorkflow, origin.created_at);
  const matches = checks.filter((r) => r.actor?.login === "github-actions[bot]" && r.display_title === checkTitle(id, digest));
  if (!matches.some((r) => r.id === context.runId) || matches.some((r) => r.id < context.runId)) {
    throw new Error("Missing or duplicate maintenance check.");
  }
  const dir = path.join(process.env.RUNNER_TEMP, "maintenance-proposal");
  execFileSync("gh", ["run", "download", source, "--repo", "sidagarwal-labs/portfolio",
    "--name", `factory-maintenance-${digest}`, "--dir", dir]);
  const receipt = JSON.parse(readFileSync(path.join(dir, "receipt.json"), "utf8"));
  const patch = inspectMaintenancePatch({ repository: process.cwd(), base: context.sha,
    file: path.join(dir, "candidate.patch"), digest });
  const frozen = patch.regressionFiles.map((file) => ({ file, blob: git("rev-parse", `${patch.tree}:${file}`) }));
  if (receipt.version !== 1 || receipt.source !== id || receipt.digest !== digest || receipt.base !== context.sha ||
      receipt.tree !== patch.tree || receipt.pending !== false || receipt.supervised !== true || receipt.verdict !== "APPROVE" ||
      `Portfolio maintenance ${receipt.key}` !== origin.display_title || JSON.stringify(receipt.frozen) !== JSON.stringify(frozen)) {
    throw new Error("Maintenance receipt, tree or tests changed.");
  }
  writeFileSync(plan(), JSON.stringify(patch), { flag: "wx" });
}

export async function regression(file, baseline) {
  let passed = 0, failed = 0;
  for await (const { type, data } of run({ files: [file] })) {
    if (type === "test:pass") {
      if (data.skip || data.todo) throw new Error(`Skipped maintenance test in ${file}.`);
      passed++;
    }
    if (type !== "test:fail") continue;
    const error = data.details.error;
    if (!baseline || (error.cause?.code !== "ERR_ASSERTION" && error.failureType !== "subtestsFailed")) {
      throw new Error(`Unexpected maintenance test failure in ${file}.`, { cause: error });
    }
    if (error.cause?.code === "ERR_ASSERTION") failed++;
  }
  if (baseline ? !failed : !passed) throw new Error(`Missing ${baseline ? "red" : "green"} evidence in ${file}.`);
  return { file, passed, failed };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { tree, changedFiles, regressionFiles } = JSON.parse(readFileSync(plan(), "utf8"));
  const restore = (files) => git("restore", `--source=${tree}`, "--staged", "--worktree", "--", ...files);
  restore(regressionFiles);
  for (const file of regressionFiles) console.log("Baseline", await regression(file, true));
  restore(changedFiles);
  if (git("write-tree") !== tree || git("diff", "--name-only")) throw new Error("Test checkout differs from the reviewed tree.");
  for (const file of regressionFiles) console.log("Candidate", await regression(file, false));
}
