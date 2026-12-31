import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

const git = (repository, ...args) => execFileSync("git", ["--literal-pathspecs", ...args], { cwd: repository, maxBuffer: 8 * 1024 * 1024 });
const fields = (buffer) => buffer.toString("utf8").split("\0").filter(Boolean);
export const compactLimits = { files: 6, bytes: 64 * 1024 };
export const portfolioLimits = { files: 24, bytes: 256 * 1024 };

export function requiresExplorer({ changedFiles, patchBytes }) {
  return changedFiles.length > compactLimits.files || patchBytes > compactLimits.bytes;
}

export function retrievalRole(file) {
  if (file === "examples/sparse_encoder/applications/retrieve_rerank/weighted_rrf.py") return "builder";
  if (file === "tests/sparse_encoder/test_weighted_rrf_example.py") return "test-author";
  return null;
}

export function forkRole(project, file) {
  if (project === "livebench") {
    if (file === "livebench/judges/v1/data_analysis/tablereformat/utils.py") return "builder";
    return file === "tests/test_tablereformat_optimized.py" ? "test-author" : null;
  }
  if (project === "splade") {
    if (/^examples\/sparse_encoder\/training\/nli\/(train_splade_nli\.py|README\.md)$/.test(file)) return "builder";
    return file === "tests/sparse_encoder/check_splade_nli.py" ? "test-author" : null;
  }
  if (!["spec-kit", "sentence-transformers"].includes(project)) return null;
  if (/^tests\/(?:[a-zA-Z0-9_]+\/)*test_[a-zA-Z0-9_]+\.py$/.test(file)) return "test-author";
  const root = project === "spec-kit" ? "src/specify_cli/" : "sentence_transformers/";
  if (file.startsWith(root) && /^(?:[a-zA-Z0-9_]+\/)*[a-zA-Z0-9_]+\.py$/.test(file.slice(root.length)) &&
      !/(?:^|\/)(?:tests?|fixtures|generated|__pycache__|conftest\.py|setup\.py|test_[^/]+\.py)(?:\/|$)/.test(file)) return "builder";
  if (project === "spec-kit" && /^templates\/commands\/(?:analyze|converge)\.md$/.test(file)) return "builder";
  if (project === "sentence-transformers" && /^examples\/sparse_encoder\/applications\/retrieve_rerank\/weighted_rrf\.py$/.test(file)) return "builder";
  return null;
}

// A ticket grants a single existing feature boundary, never a user-supplied glob.
export const ticketScopes = ["factory", "live", "robotics", "writing"];
const labelsOf = (item) => (item.labels ?? []).map((label) => typeof label === "string" ? label : label.name);
// An owner hold pauses that item and, unlike `parked`, waits for the owner.
export const holdLabels = ["parked", "hold", "factory-hold"];
export const onHold = (item) => labelsOf(item).some((label) => holdLabels.includes(label));

export function requestedScope(item) {
  const matches = [...(item.body ?? "").matchAll(/^Factory scope: (.+)$/gm)];
  return matches.length === 1 ? matches[0][1] : null;
}

export function portfolioRoute(item) {
  const labels = labelsOf(item);
  if (item.state !== "open" || !labels.includes("software-factory")) return { state: "unknown" };
  if (item.pull_request) return { state: "proposal" };
  if (item.user?.login === "github-actions[bot]") {
    return { state: item.locked || onHold(item) ? "held" : "finding" };
  }
  const requested = requestedScope(item);
  // Reporter proposals share the Factory room's files, but never its publication authority.
  const reporter = requested === "research-reporter";
  const trial = requested === "case-writing";
  const scope = reporter ? "factory" : trial ? "writing" : ticketScopes.includes(requested) ? requested : null;
  const kind = { ...(reporter && { reporter }), ...(trial && { trial }) };
  if (item.user?.login !== "sidagarwal-labs" || item.author_association !== "OWNER") return { state: "supervised", ...kind };
  if (item.locked !== false || item.assignees?.length || onHold(item)) {
    return { state: "held", scope, ...kind };
  }
  if (!scope || !labels.includes("factory-ready") || !labels.every((label) =>
    ["software-factory", "factory-project:portfolio", "factory-ready", "enhancement", "bug"].includes(label))) {
    return { state: "supervised", scope, ...kind };
  }
  return { state: item.comments === 0 && item.assignees?.length === 0 ? "ready" : "held", scope, ...kind };
}

export function fileContract(file) {
  if (reporterRole(file)) return "factory";
  const feature = /^src\/features\/([a-z-]+)\//.exec(file)?.[1];
  if (feature === "views") return path.posix.dirname(file).slice("src/features/".length);
  if (feature) return feature;
  // A viewport or test kind (phone, focus, etc.) is not a product contract.
  const prefix = /^tests\/e2e\/([a-z]+)-/.exec(file)?.[1];
  return ticketScopes.includes(prefix) ? prefix : null;
}

export function reporterRole(file) {
  if (["scripts/factory-research.mjs", "docs/factory-projects/looped-compute-budget.md",
    "src/features/factory/factoryData.ts", "src/features/factory/FactoryWorkshop.tsx", "src/features/factory/factory.css"].includes(file)) return "builder";
  if (/^(?:scripts\/test\/factory-research-[\w-]+\.test\.mjs|tests\/e2e\/factory-research-[\w-]+\.spec\.ts)$/.test(file)) return "test-author";
  return null;
}

export function maintenanceRole(file) {
  if (["scripts/factory-cycle.mjs", "scripts/factory-flow.mjs", "scripts/factory-maintenance.mjs"].includes(file)) return "builder";
  return /^scripts\/test\/factory-maintenance-[\w-]+\.test\.mjs$/.test(file) ? "test-author" : null;
}

export class OrderHold extends Error {}

export function verifyContract(files, { scope, exclude = [], occupied = [] } = {}) {
  if (scope && !ticketScopes.includes(scope)) throw new Error("Unknown ticket contract.");
  for (const file of files) {
    const area = fileContract(file);
    if ((scope && area !== scope) || exclude.includes(area) || occupied.includes(file)) {
      throw new OrderHold(`Conflicting or unassigned Portfolio contract: ${file}`);
    }
  }
}

export function portfolioConflicts(items, exempt = []) {
  const exclude = new Set();
  const occupied = new Set();
  for (const item of items) {
    if (exempt.includes(item.number)) continue;
    const { scope } = portfolioRoute(item);
    if (scope) exclude.add(scope);
    for (const file of item.files ?? []) occupied.add(file);
    for (const area of item.contracts ?? []) exclude.add(area);
  }
  return { exclude: [...exclude], occupied: [...occupied] };
}

// An explicit owner hold outranks parking: the item waits for the owner, so
// it still blocks discovery even if it was parked before the hold was added.
export function discoveryBlockers(items) {
  return items.filter((item) => portfolioRoute(item).state === "unknown" || !labelsOf(item).includes("parked") ||
    labelsOf(item).some((label) => ["hold", "factory-hold"].includes(label))).map((item) => item.number);
}

export function decideFactoryAdmission({ mode, issue, publish, items }) {
  if (!["investigate", "review", "verify-roles", "design-preview"].includes(mode) || !Array.isArray(items)) throw new Error("Invalid factory admission request.");
  if (mode === "verify-roles" || mode === "review") {
    if (publish || issue) throw new Error("Read-only review and role verification cannot publish or select a product issue.");
    return { allow: true, mode, issue: null, blockers: [] };
  }
  if (issue && (!/^[1-9]\d*$/.test(issue) || !Number.isSafeInteger(Number(issue)))) throw new Error("Select an issue using its positive integer number.");
  const selected = issue ? Number(issue) : null;
  if (selected && !items.some((item) => item.number === selected && !item.pull_request)) {
    throw new Error("The selected issue must be an open software-factory issue in this repository.");
  }
  if (mode === "design-preview") {
    if (publish) throw new Error("Design previews cannot publish product issues or pull requests.");
    const item = items.find((item) => item.number === selected && !item.pull_request);
    if (!item?.labels?.some((label) => (typeof label === "string" ? label : label.name) === "factory-design-approved")) {
      throw new Error("Select an open software-factory issue with explicit factory-design-approved approval.");
    }
    return { allow: true, mode, issue: selected, blockers: [] };
  }
  if (!selected) {
    const blockers = discoveryBlockers(items);
    return { allow: blockers.length === 0, mode, issue: null, blockers };
  }
  const scope = portfolioRoute(items.find((item) => item.number === selected)).scope;
  const blockers = items.filter((item) => {
    const route = portfolioRoute(item);
    if (route.state === "unknown") return true;
    if (item.number === selected) return route.state !== "ready";
    if (route.state === "proposal") return !Array.isArray(item.contracts) || (scope && item.contracts.includes(scope));
    return scope && route.scope === scope && route.state !== "ready";
  }).map((item) => item.number);
  return { allow: blockers.length === 0, mode, issue: selected, blockers };
}

export function inspectFactoryPatch({ repository, base, head = "HEAD" }) {
  const before = git(repository, "rev-parse", "--verify", "--end-of-options", `${base}^{commit}`).toString("utf8").trim();
  const after = git(repository, "rev-parse", "--verify", "--end-of-options", `${head}^{commit}`).toString("utf8").trim();
  return inspectRange(repository, before, after);
}

function inspectRange(repository, before, after, roleFor) {
  const limits = roleFor ? compactLimits : portfolioLimits;
  const changes = fields(git(repository, "diff", "--name-status", "-z", "--no-renames", before, after, "--"));
  const changedFiles = [];
  const regressionFiles = [];
  for (let i = 0; i < changes.length; i += 2) {
    const [status, file] = changes.slice(i, i + 2);
    if (!["A", "M", "D", "T"].includes(status) || !file) throw new Error("Unrecognized Git change record.");
    if (file.startsWith("src/content/generated/")) throw new Error(`Generated content is protected: ${file}`);
    if (roleFor) {
      const role = roleFor(file);
      const scope = roleFor === reporterRole ? "research reporter" : roleFor === retrievalRole ? "retrieval" :
        roleFor === maintenanceRole ? "maintenance" : "fork";
      if (!role || status !== (role === "builder" && roleFor !== retrievalRole ? "M" : "A")) throw new Error(`Outside staged ${scope} scope: ${file}`);
      if (file.endsWith(".spec.ts") || (roleFor !== reporterRole && role === "test-author")) regressionFiles.push(file);
    } else if (file.startsWith("tests/e2e/")) {
      if (status !== "A") throw new Error(`Existing tests and helpers are immutable for factory PRs: ${file}`);
      if (file.endsWith(".spec.ts")) regressionFiles.push(file);
    } else if (!file.startsWith("src/")) {
      throw new Error(`Factory changes cannot modify this path: ${file}`);
    }
    for (const revision of [before, after]) {
      for (const entry of fields(git(repository, "ls-tree", "-z", revision, "--", file))) {
        const mode = entry.split(" ", 1)[0];
        if (!["100644", "100755"].includes(mode)) throw new Error(`Only regular text files are permitted: ${file} (${mode})`);
      }
    }
    changedFiles.push(file);
  }
  if (roleFor === maintenanceRole && (!regressionFiles.length || !changedFiles.some((file) => maintenanceRole(file) === "builder"))) {
    throw new Error("A maintenance proposal requires both an automation fix and a new Node regression.");
  }
  if (roleFor === retrievalRole && changedFiles.length !== 2) throw new Error("Require the example and its new independent test.");
  if (!regressionFiles.length) throw new Error("A factory fix requires at least one new regression .spec.ts file.");
  if (roleFor === reporterRole && (!changedFiles.includes("scripts/factory-research.mjs") || !changedFiles.some((file) => file.endsWith(".test.mjs")))) {
    throw new Error("A staged reporter change requires the reporter and an independent script regression.");
  }
  if (changedFiles.length > limits.files) throw new Error(`Factory patch changes ${changedFiles.length} files; maximum is ${limits.files}.`);
  const numstat = git(repository, "diff", "--numstat", "--no-renames", before, after, "--").toString("utf8");
  if (numstat.split("\n").some((line) => line.startsWith("-\t-\t"))) throw new Error("Binary changes are outside the factory scope.");
  const patch = git(repository, "diff", "--binary", "--full-index", "--no-renames", before, after, "--");
  const patchBytes = patch.length;
  if (patchBytes > limits.bytes) throw new Error(`Factory patch is ${patchBytes} bytes; maximum is ${limits.bytes}.`);
  return { changedFiles, regressionFiles, patchBytes, patchDigest: createHash("sha256").update(patch).digest("hex") };
}

export function requireAutomaticScope(patch) {
  if (!patch.changedFiles.some((file) => file.startsWith("src/")) ||
      patch.changedFiles.some((file) => !/^(src\/(?!content\/).+\.(?:tsx?|css)|tests\/e2e\/.+\.ts)$/.test(file))) {
    throw new Error("Patch is outside automatic Portfolio delivery scope.");
  }
}

// Reconstruct a rejected candidate as Git data only. No checkout of the patch,
// alternate worktree code, or artifact-supplied script runs on the trusted host.
export function inspectReturnPatch({ repository, base, file, digest }) {
  return inspectSavedPatch({ repository, base, file, digest });
}

export function inspectReporterPatch({ repository, base, file, digest }) {
  return inspectSavedPatch({ repository, base, file, digest }, reporterRole);
}

export function inspectMaintenancePatch({ repository, base, file, digest }) {
  return inspectSavedPatch({ repository, base, file, digest }, maintenanceRole);
}

export function inspectRetrievalPatch({ repository, base, file, digest }) {
  return inspectSavedPatch({ repository, base, file, digest }, retrievalRole);
}

export function inspectForkPatch(options, project) {
  const patch = inspectSavedPatch(options, (file) => forkRole(project, file));
  if (project === "splade" && patch.changedFiles.length !== 3) {
    throw new Error("Require the SPLADE NLI recipe, its README and the independent CI check.");
  }
  if (!patch.changedFiles.some((file) => forkRole(project, file) === "builder")) {
    throw new Error("A fork proposal needs an existing source change and new independent tests.");
  }
  return patch;
}

function inspectSavedPatch({ repository, base, file, digest }, roleFor) {
  const stat = lstatSync(file);
  const limits = roleFor ? compactLimits : portfolioLimits;
  if (!stat.isFile() || stat.size > limits.bytes || !/^[a-f0-9]{40}$/.test(base)) throw new Error("Invalid repair patch or base.");
  const raw = readFileSync(file);
  const actual = createHash("sha256").update(raw).digest("hex");
  if (digest !== actual) throw new Error("Repair patch digest mismatch.");
  const temp = mkdtempSync(path.join(os.tmpdir(), "portfolio-return-"));
  const options = { cwd: repository, env: { ...process.env, GIT_INDEX_FILE: path.join(temp, "index") } };
  try {
    execFileSync("git", ["read-tree", base], options);
    execFileSync("git", ["apply", "--cached", "--whitespace=nowarn"], { ...options, input: raw });
    const tree = execFileSync("git", ["write-tree"], options).toString("utf8").trim();
    const patch = inspectRange(repository, base, tree, roleFor);
    if (!roleFor) requireAutomaticScope(patch);
    if (patch.patchDigest !== actual) throw new Error("Repair is not the canonical patch on the selected base.");
    return { ...patch, tree };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function verifyReplacement(repository, priorTree, head) {
  if (git(repository, "diff", "--no-renames", "--name-only", "--diff-filter=AMD", priorTree, head, "--", "src/").length === 0) {
    throw new Error("A returned repair requires a changed source revision.");
  }
  if (git(repository, "diff", "--no-renames", "--name-only", "--diff-filter=a", priorTree, head, "--", "tests/e2e/").length) {
    throw new Error("Replacement changed a frozen regression or helper.");
  }
}

function reportFile(file, rootDir) {
  if (typeof file !== "string" || typeof rootDir !== "string") throw new Error("A report must identify its test files and rootDir.");
  const root = rootDir.replaceAll("\\", "/").replace(/\/$/, "");
  const normalized = file.replaceAll("\\", "/");
  if (!root.endsWith("/tests/e2e") || path.posix.normalize(root) !== root) throw new Error(`Unexpected test root: ${rootDir}`);
  let relative = normalized;
  if (/^(?:\/|[a-zA-Z]:\/)/.test(relative)) {
    if (!relative.startsWith(`${root}/`)) throw new Error(`Reported test is outside rootDir: ${file}`);
    relative = relative.slice(root.length + 1);
  } else if (relative.startsWith("tests/e2e/")) {
    relative = relative.slice("tests/e2e/".length);
  }
  if (!relative || relative.startsWith("/") || relative.split("/").includes("..") || path.posix.normalize(relative) !== relative) {
    throw new Error(`Invalid reported test path: ${file}`);
  }
  return `tests/e2e/${relative}`;
}

export function verifyRegressionResults(report, regressionFiles, { phase = "candidate", proposed = [] } = {}) {
  if (!["candidate", "baseline", "feedback"].includes(phase)) throw new Error(`Unknown validation phase: ${phase}`);
  if (!Array.isArray(regressionFiles) || !regressionFiles.length || regressionFiles.some((file) => !/^tests\/e2e\/.+\.spec\.ts$/.test(file))) {
    throw new Error("Specify the new regression files to verify.");
  }
  if (!report || !Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length) {
    throw new Error("The test report is missing, malformed, or contains infrastructure errors.");
  }
  const executed = new Set();
  const unproven = new Set(proposed);
  let totalTests = 0;
  let regressionTests = 0;
  let failingAssertions = 0;
  const failures = [];
  function visit(suites) {
    if (!Array.isArray(suites)) throw new Error("Malformed test suites.");
    for (const suite of suites) {
      if (!suite || !Array.isArray(suite.specs)) throw new Error("Malformed test suite.");
      for (const spec of suite.specs) {
        if (!spec || !Array.isArray(spec.tests)) throw new Error("Malformed test specification.");
        const file = reportFile(spec.file, report.config?.rootDir);
        const regression = regressionFiles.includes(file);
        for (const test of spec.tests) {
          totalTests++;
          if (regression) {
            executed.add(file);
            regressionTests++;
          }
          if (test.expectedStatus !== "passed" || !Array.isArray(test.results) || test.results.length !== 1) {
            throw new Error(`Test was skipped, expected to fail, retried, or never executed: ${file}`);
          }
          const result = test.results[0];
          if (!result || (result.retry !== undefined && result.retry !== 0)) throw new Error(`Retried or malformed test result: ${file}`);
          if (result.errors !== undefined && !Array.isArray(result.errors)) throw new Error(`Malformed test errors: ${file}`);
          const errors = [...(result.errors || []), ...(result.error ? [result.error] : [])];
          if (result.status === "passed" && test.status === "expected" && !errors.length) continue;
          if (phase === "candidate" || (phase === "baseline" && !regression) ||
              result.status !== "failed" || test.status !== "unexpected") {
            throw new Error(`Test did not pass cleanly: ${file} (${result.status}, ${test.status})`);
          }
          // Playwright can put an ANSI color code directly before `expect`, hiding the word boundary.
          const messages = errors.map((error) => typeof error?.message === "string" ? stripVTControlCharacters(error.message) : null);
          const assertion = (message) => message && /\b(?:expect\(|AssertionError\b|ERR_ASSERTION\b)/.test(message);
          if (!messages.some(assertion)) throw new Error(`Failure is not an observed assertion about the regression: ${file}`);
          if (!messages.every(assertion)) throw new Error(`Mixed test and infrastructure errors: ${file}`);
          unproven.delete(file);
          if (phase === "feedback" && failures.length < 5) {
            failures.push({ file, title: spec.title.slice(0, 160), assertion: messages[0].slice(0, 800) });
          }
          failingAssertions++;
        }
      }
      visit(suite.suites || []);
    }
  }
  visit(report.suites);
  if (!totalTests || regressionFiles.some((file) => !executed.has(file))) throw new Error("Every new regression file must actually execute.");
  if (phase === "baseline" && !failingAssertions) throw new Error("The unfixed baseline did not fail a regression assertion.");
  if (phase === "baseline" && unproven.size) throw new Error(`No failing assertion in proposed spec: ${[...unproven].join(", ")}`);
  if (phase === "feedback") {
    if (!failingAssertions) throw new Error("No failed candidate assertions to repair.");
    return failures;
  }
  return { totalTests, regressionTests, failingAssertions };
}

function run(repository, args, env = process.env) {
  const result = spawnSync("npm", args, { cwd: repository, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.signal || result.status === null) throw new Error(`npm was terminated: ${result.signal}`);
  return result.status;
}

export function checkedResult(status, report, files, phase, proposed) {
  if (!["baseline", "candidate"].includes(phase) || ![0, 1].includes(status)) throw new Error(`Unexpected ${phase} exit: ${status}.`);
  const failed = status === 1;
  const evidence = verifyRegressionResults(report, files, { phase: failed ? "baseline" : "candidate", proposed });
  if (phase === "baseline" && !failed) throw new Error("The baseline did not reproduce a failing assertion.");
  const failures = failed ? verifyRegressionResults(report, files, { phase: "feedback" }) : [];
  return { phase, status, ...evidence, failures };
}

function withBaseline(repository, base, tests, check, proposed) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "portfolio-regression-"));
  const checkout = path.join(temporary, "baseline");
  let created = false;
  try {
    git(repository, "worktree", "add", "--detach", checkout, base);
    created = true;
    for (const file of tests) {
      if (!file.startsWith("tests/e2e/") || file.includes("\\") || path.posix.normalize(file) !== file) {
        throw new Error(`Invalid baseline regression path: ${file}`);
      }
      const destination = path.join(checkout, ...file.split("/"));
      mkdirSync(path.dirname(destination), { recursive: true });
      const source = proposed?.get(file) ?? repository;
      copyFileSync(path.join(source, ...file.split("/")), destination, constants.COPYFILE_EXCL);
    }
    return check(checkout, temporary);
  } finally {
    if (created) git(repository, "worktree", "remove", "--force", checkout);
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function focusedCheck({ repository, base, tests, phase, files, workRoot, proposed }) {
  if (!process.env.npm_execpath || !["baseline", "candidate"].includes(phase) || !files.length ||
      files.some((file) => !/^tests\/e2e\/(?:[\w-]+\/)*[\w.-]+\.spec\.ts$/.test(file))) {
    throw new Error("Run the workspace check with a phase and explicit regression specs.");
  }
  if (files.some((file) => !tests.has(file))) throw new Error("Select only accepted regression specs from the registered authors or return.");
  const report = path.join(workRoot, "results.json");
  rmSync(report, { force: true });
  const selectors = files.map((file) => `${file.replaceAll(".", "\\.")}$`);
  const execute = (cwd) => spawnSync(process.execPath, [process.env.npm_execpath, "run", "test:e2e", "--", ...selectors, "--workers=2", "--reporter=json"], {
    cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report }
  });
  const child = phase === "candidate" ? execute(repository) : withBaseline(repository, base, tests, (checkout) => {
    // The paid sandbox has locked dependencies but must not install packages.
    const link = path.join(checkout, "node_modules");
    symlinkSync(path.join(repository, "node_modules"), link, process.platform === "win32" ? "junction" : "dir");
    try {
      return execute(checkout);
    } finally {
      unlinkSync(link);
    }
  }, proposed);
  if (child.error) throw child.error;
  if (child.signal || !existsSync(report)) {
    throw new Error(`No focused report (exit ${child.status}, signal ${child.signal}): ${child.stdout.slice(-600)} ${child.stderr.slice(-600)}`);
  }
  const newSpecs = proposed && files.filter((file) => proposed.has(file));
  return checkedResult(child.status, JSON.parse(readFileSync(report, "utf8")), files, phase, newSpecs);
}

function verifyBaseline(repository, base) {
  if (process.platform !== "linux") throw new Error("The baseline execution command is for the Linux CI runner; inspection and unit tests are portable.");
  const patch = inspectFactoryPatch({ repository, base });
  const tests = patch.changedFiles.filter((name) => name.startsWith("tests/e2e/"));
  return withBaseline(repository, base, tests, (checkout, temporary) => {
    const reportPath = path.join(temporary, "baseline.json");
    if (run(checkout, ["ci", "--legacy-peer-deps"]) !== 0) throw new Error("Could not install the unchanged baseline's locked dependencies.");
    const selectors = patch.regressionFiles.map((file) => path.join(checkout, ...file.split("/")).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const status = run(checkout, ["run", "test:e2e", "--", ...selectors, "--workers=2", "--reporter=list,json"], {
      ...process.env,
      PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath
    });
    if (process.env.FACTORY_EVIDENCE_ROOT && existsSync(reportPath)) {
      mkdirSync(process.env.FACTORY_EVIDENCE_ROOT, { recursive: true });
      copyFileSync(reportPath, path.join(process.env.FACTORY_EVIDENCE_ROOT, "baseline.json"));
    }
    const evidence = checkedResult(status, JSON.parse(readFileSync(reportPath, "utf8")), patch.regressionFiles, "baseline");
    return { ...evidence, regressionFiles: patch.regressionFiles };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [command, base, reportPath] = process.argv.slice(2);
  if (!base) throw new Error("Use scope <base>, baseline <base>, or results <base> <report.json>.");
  const repository = process.cwd();
  let result;
  if (command === "scope" && !reportPath) result = inspectFactoryPatch({ repository, base });
  else if (command === "baseline" && !reportPath) result = verifyBaseline(repository, base);
  else if (command === "results" && reportPath) {
    const patch = inspectFactoryPatch({ repository, base });
    result = { phase: "candidate", ...verifyRegressionResults(JSON.parse(readFileSync(reportPath, "utf8")), patch.regressionFiles) };
  } else throw new Error("Use scope <base>, baseline <base>, or results <base> <report.json>.");
  console.log(JSON.stringify(result));
}
