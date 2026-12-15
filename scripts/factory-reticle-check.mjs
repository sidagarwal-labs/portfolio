import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { reticleRole } from "./factory-workspace.mjs";
import { compactLimits } from "./factory-quality-gate.mjs";
import { session, verifySpecialists } from "./factory-delivery-evidence.mjs";

const target = path.resolve("factory-target");
const origin = "https://github.com/sidagarwal-labs/reticle.git";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const git = (cwd, ...args) => execFileSync("git", ["--literal-pathspecs", ...args], { cwd, encoding: "utf8" });
const changes = (cwd) => git(cwd, "diff", "--cached", "--binary", "--full-index", "--no-renames", "HEAD", "--");

function checkout(pin, indexOnly = false) {
  const catalog = JSON.parse(readFileSync(".github/factory-projects.json", "utf8"));
  if (catalog.projects.find((p) => p.id === "reticle")?.baseline !== pin || !/^[0-9a-f]{40}$/.test(pin)) {
    throw new Error("Unapproved Reticle revision.");
  }
  execFileSync("git", ["clone", "--depth=1", "--no-tags", "--no-checkout", origin, target], { stdio: "inherit" });
  const pkg = JSON.parse(git(target, "show", "HEAD:package.json"));
  if (git(target, "rev-parse", "HEAD").trim() !== pin || git(target, "remote", "get-url", "origin").trim() !== origin ||
      pkg.packageManager !== "pnpm@10.33.2" || pkg.name !== "reticle-monorepo") throw new Error("Unexpected fork checkout or pnpm version.");
  if (indexOnly) git(target, "read-tree", pin);
  else git(target, "checkout", "--detach", pin);
}

export function inspectReticle(cwd, pin, testsOnly = false) {
  if (git(cwd, "diff", "--name-only") ||
      git(cwd, "ls-files", "--others", "--exclude-standard")) throw new Error("Reticle base or unstaged files changed.");
  return inspectIndex(cwd, pin, testsOnly);
}

function inspectIndex(cwd, pin, testsOnly) {
  if (git(cwd, "rev-parse", "HEAD").trim() !== pin) throw new Error("Reticle base changed.");
  const files = git(cwd, "diff", "--cached", "--raw", "--no-renames", "-z", "HEAD").split("\0").filter(Boolean);
  const tests = [];
  let source = false;
  for (let i = 0; i < files.length; i += 2) {
    const [change, file] = files.slice(i, i + 2);
    const role = reticleRole(file);
    if (!role || !/^:(000000|100644) 100644 [a-f0-9]+ [a-f0-9]+ [AM]$/.test(change)) {
      throw new Error(`Unexpected Reticle change: ${file}`);
    }
    if (role === "test-author") {
      if (!change.endsWith(" A")) throw new Error(`Existing Reticle test changed: ${file}`);
      tests.push(file);
    } else if (testsOnly) throw new Error("The baseline may receive only new tests.");
    else if (file.endsWith(".ts")) source = true;
    else if (!change.endsWith(" A")) throw new Error("Only a new release note is allowed.");
  }
  const patch = changes(cwd);
  if (!tests.length || (!testsOnly && !source) || files.length / 2 > compactLimits.files || Buffer.byteLength(patch) > compactLimits.bytes ||
      patch.includes("GIT binary patch")) throw new Error("Expected a bounded Reticle patch with new regression tests.");
  return { tests, patch, digest: hash(patch), paths: files.filter((_, i) => i % 2 === 1) };
}

function candidateName(cwd, candidate) {
  const notes = candidate.paths.filter((file) => file.startsWith(".changes/"));
  if (notes.length !== 1 || !/^\.changes\/2271-[a-z0-9-]+\.md$/.test(notes[0]) ||
      !/^### (Added|Changed|Fixed)\r?\n\r?\n- \S/.test(git(cwd, "show", `:${notes[0]}`).trim())) {
    throw new Error("Expected one new Reticle 2271 changelog entry.");
  }
  return `reticle-candidate-${candidate.digest}-${git(cwd, "write-tree").trim()}`;
}

function readPatch(directory) {
  const file = path.join(directory, "candidate.patch");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > compactLimits.bytes) throw new Error("Invalid retained patch.");
  return readFileSync(file);
}

// The publisher uses only the Git index. It never checks out or runs fork code.
export function prepareForkFiles(cwd, pin, directory, expected) {
  const patch = readPatch(directory);
  execFileSync("git", ["apply", "--cached"], { cwd, input: patch });
  const candidate = inspectIndex(cwd, pin, false);
  if (hash(patch) !== candidate.digest || candidateName(cwd, candidate) !== expected) {
    throw new Error("Fork publication differs from the reviewed patch or tree.");
  }
  return candidate.paths.map((file) => ({
    path: file, sha: git(cwd, "rev-parse", `:${file}`).trim(),
    content: execFileSync("git", ["show", `:${file}`], { cwd }).toString("base64")
  }));
}

export function verifyVitest(report, file, red, exit) {
  const [suite] = report.testResults;
  if (report.testResults.length !== 1 || !suite.name.replaceAll("\\", "/").endsWith(`/${file}`) ||
      !suite.assertionResults.length || report.numTotalTests !== suite.assertionResults.length ||
      report.numRuntimeErrorTestSuites || suite.message) throw new Error("Incomplete Vitest evidence.");
  const failures = suite.assertionResults.filter((entry) => entry.status === "failed");
  if (suite.assertionResults.some((entry) => !["failed", "passed"].includes(entry.status)) ||
      failures.length !== report.numFailedTests || report.success !== !red || exit !== (red ? 1 : 0) ||
      (red ? !failures.length : failures.length > 0) ||
      failures.some((entry) => !entry.failureMessages?.length || !entry.failureMessages.every((message) => /\bAssertionError\b|\bexpect\(/.test(message)))) {
    throw new Error(`Expected ${red ? "an assertion failure" : "a clean pass"} for ${file}.`);
  }
  return { file, passed: report.numTotalTests - failures.length, failed: failures.length };
}

function pnpm(args, allowFailure = false) {
  const cli = process.env.RETICLE_PNPM;
  const result = spawnSync(cli ? process.execPath : "pnpm", cli ? [cli, ...args] : args, { cwd: target, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.signal || result.status === null || (!allowFailure && result.status !== 0)) {
    throw new Error(`pnpm ${args[0]} failed: ${result.signal ?? result.status}`);
  }
  return result.status;
}

function focused(tests, red) {
  const temp = mkdtempSync(path.join(os.tmpdir(), "reticle-results-"));
  try {
    for (const [index, file] of tests.entries()) {
      const report = path.join(temp, `${index}.json`);
      const dir = file.slice(0, file.indexOf("/src/"));
      const exit = pnpm(["--dir", dir, "exec", "vitest", "run", file.slice(dir.length + 1),
        "--reporter=default", "--reporter=json", `--outputFile.json=${report}`, "--retry=0"], true);
      console.log(JSON.stringify(verifyVitest(JSON.parse(readFileSync(report, "utf8")), file, red, exit)));
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

async function run(command, directory) {
  const pin = process.env.RETICLE_BASE;
  if (command === "checkout") return checkout(pin);
  if (command === "prepare-fork") {
    checkout(pin, true);
    const files = prepareForkFiles(target, pin, directory, process.env.RETICLE_ARTIFACT);
    writeFileSync(path.join(directory, "blobs.json"), JSON.stringify(files), { flag: "wx" });
    return;
  }
  if (git(target, "rev-parse", "HEAD").trim() !== pin) throw new Error("Reticle checkout moved.");
  if (command === "retain") {
    const candidate = inspectReticle(target, pin);
    const { patch, digest } = candidate;
    await verifySpecialists(await session("/tmp/gh-aw"), digest, "factory-reticle-");
    writeFileSync(path.join(directory, "candidate.patch"), patch, { flag: "wx" });
    appendFileSync(process.env.GITHUB_OUTPUT, `artifact=${candidateName(target, candidate)}\n`);
    console.log(`Reticle candidate independently reviewed: ${digest}`);
    return;
  }
  if (command === "baseline" || command === "validate") {
    pnpm(["install", "--frozen-lockfile"]);
    pnpm(["build"]);
    if (git(target, "status", "--porcelain")) throw new Error("Baseline build changed Reticle.");
    if (command === "baseline") return;
    const patch = readPatch(directory);
    const apply = (filter) => execFileSync("git", ["apply", "--index", filter], { cwd: target, input: patch });
    apply("--include=*.test.ts");
    focused(inspectReticle(target, pin, true).tests, true);
    apply("--exclude=*.test.ts");
    const candidate = inspectReticle(target, pin);
    if (candidate.digest !== hash(patch) || candidateName(target, candidate) !== process.env.RETICLE_ARTIFACT) {
      throw new Error("Reconstructed patch differs from the reviewed candidate.");
    }
  } else if (!["red", "green"].includes(command)) throw new Error("Unknown Reticle verification command.");
  const red = command === "red";
  const { tests } = inspectReticle(target, pin, red);
  if (!red) pnpm(["build"]);
  focused(tests, red);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await run(process.argv[2], process.argv[3]);
}
