import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { reticleRole } from "./factory-workspace.mjs";
import { session, verifySpecialists } from "./factory-delivery-evidence.mjs";

const target = path.resolve("factory-target");
const origin = "https://github.com/sidagarwal-labs/reticle.git";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const git = (cwd, ...args) => execFileSync("git", ["--literal-pathspecs", ...args], { cwd, encoding: "utf8" });
const changes = (cwd) => git(cwd, "diff", "--cached", "--binary", "--full-index", "--no-renames", "HEAD", "--");

function checkout(pin) {
  const catalog = JSON.parse(readFileSync(".github/factory-projects.json", "utf8"));
  if (catalog.projects.find((p) => p.id === "reticle")?.baseline !== pin || !/^[0-9a-f]{40}$/.test(pin)) {
    throw new Error("Unapproved Reticle revision.");
  }
  execFileSync("git", ["clone", "--depth=1", "--no-tags", "--no-checkout", origin, target], { stdio: "inherit" });
  git(target, "checkout", "--detach", pin);
  const pkg = JSON.parse(readFileSync(path.join(target, "package.json"), "utf8"));
  if (git(target, "rev-parse", "HEAD").trim() !== pin || git(target, "remote", "get-url", "origin").trim() !== origin ||
      pkg.packageManager !== "pnpm@10.33.2" || pkg.name !== "reticle-monorepo") throw new Error("Unexpected fork checkout or pnpm version.");
}

export function inspectReticle(cwd, pin, testsOnly = false) {
  if (git(cwd, "rev-parse", "HEAD").trim() !== pin || git(cwd, "diff", "--name-only") ||
      git(cwd, "ls-files", "--others", "--exclude-standard")) throw new Error("Reticle base or unstaged files changed.");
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
  if (!tests.length || (!testsOnly && !source) || files.length > 12 || Buffer.byteLength(patch) > 65536 ||
      patch.includes("GIT binary patch")) throw new Error("Expected a bounded Reticle patch with new regression tests.");
  return { tests, patch, digest: hash(patch) };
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
  if (git(target, "rev-parse", "HEAD").trim() !== pin) throw new Error("Reticle checkout moved.");
  if (command === "retain") {
    const { patch, digest } = inspectReticle(target, pin);
    await verifySpecialists(await session("/tmp/gh-aw"), digest, "factory-reticle-");
    writeFileSync(path.join(directory, "candidate.patch"), patch, { flag: "wx" });
    console.log(`Reticle candidate independently reviewed: ${digest}`);
    return;
  }
  if (command === "baseline" || command === "validate") {
    pnpm(["install", "--frozen-lockfile"]);
    pnpm(["build"]);
    if (git(target, "status", "--porcelain")) throw new Error("Baseline build changed Reticle.");
    if (command === "baseline") return;
    const file = path.join(directory, "candidate.patch");
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 65536) throw new Error("Invalid retained patch.");
    const patch = readFileSync(file);
    const apply = (filter) => execFileSync("git", ["apply", "--index", filter], { cwd: target, input: patch });
    apply("--include=*.test.ts");
    focused(inspectReticle(target, pin, true).tests, true);
    apply("--exclude=*.test.ts");
    if (inspectReticle(target, pin).digest !== hash(patch)) throw new Error("Reconstructed patch differs from the reviewed candidate.");
  } else if (!["red", "green"].includes(command)) throw new Error("Unknown Reticle verification command.");
  const red = command === "red";
  const { tests } = inspectReticle(target, pin, red);
  if (!red) pnpm(["build"]);
  focused(tests, red);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await run(process.argv[2], process.argv[3]);
}
