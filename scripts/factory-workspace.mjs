import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compactLimits, focusedCheck, forkRole, inspectReturnPatch, maintenanceRole, portfolioLimits, reporterRole, requiresExplorer, retrievalRole, verifyReplacement } from "./factory-quality-gate.mjs";

const maxWorkspaces = 8;
const forkProjects = ["spec-kit", "sentence-transformers", "splade", "livebench"];
const limits = (state) => state.project === "portfolio" ? portfolioLimits : compactLimits;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const git = (repository, ...args) => execFileSync("git", args, { cwd: repository, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const entries = (value) => value.split("\0").filter(Boolean);

function ownedPath(repository, name) {
  if (!name || name.includes("\\") || path.posix.normalize(name) !== name || name.startsWith("/") || name.split("/").includes("..")) {
    throw new Error(`Not a canonical repository-relative path: ${name}`);
  }
  const absolute = path.resolve(repository, ...name.split("/"));
  const relative = path.relative(repository, absolute);
  if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`Path escapes the repository: ${name}`);
  let current = repository;
  for (const part of name.split("/")) {
    current = path.join(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Symlinks are not workspace ownership: ${name}`);
  }
  return absolute;
}

function fingerprint(repository, name) {
  const file = ownedPath(repository, name);
  if (!existsSync(file)) return null;
  if (!lstatSync(file).isFile()) throw new Error(`An owned path must be a regular file: ${name}`);
  return digest(readFileSync(file));
}

function writeState(workRoot, state) {
  const temporary = path.join(workRoot, "state.next.json");
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temporary, path.join(workRoot, "state.json"));
}

function readState(repository, workRoot) {
  const state = JSON.parse(readFileSync(path.join(workRoot, "state.json"), "utf8"));
  if (state.repository !== realpathSync(repository)) throw new Error("Workspace state belongs to another checkout.");
  return state;
}

function withState(repository, workRoot, operation) {
  const lock = path.join(workRoot, "operation.lock");
  mkdirSync(lock);
  try {
    const state = readState(repository, workRoot);
    const result = operation(state);
    writeState(workRoot, state);
    return result;
  } finally {
    rmdirSync(lock);
  }
}

export function initializeWorkspaces(repository, workRoot, project = "portfolio") {
  if (!["portfolio", "reticle", "reporter", "maintenance", "retrieval", ...forkProjects].includes(project)) throw new Error("Unsupported workspace project.");
  const root = realpathSync(repository);
  const workspaceRoot = realpathSync(workRoot);
  const relative = path.relative(root, workspaceRoot);
  if (!relative || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))) {
    throw new Error("Factory workspaces must be outside the application checkout.");
  }
  if (existsSync(path.join(workspaceRoot, "state.json"))) throw new Error("Factory workspace state already exists; do not overwrite it.");
  const state = { project, repository: root, base: git(root, "rev-parse", "HEAD").trim(), workspaces: [] };
  mkdirSync(path.join(workspaceRoot, "worktrees"));
  writeState(workspaceRoot, state);
  return { base: state.base, workRoot: workspaceRoot };
}

export function reticleRole(file) {
  if (/^\.changes\/[a-z0-9-]+\.md$/.test(file)) return "builder";
  if (!/^(?:core\/src|engine\/src\/question|adapters\/realm\/browser\/src)\/(?:[\w-]+\/)*[\w.-]+\.ts$/.test(file)) return null;
  if (file.endsWith(".test.ts")) return "test-author";
  if (/\/(?:__tests__|tests?|fixtures?|generated)\/|\.(?:spec|test|fixture|d)\./.test(file)) return null;
  return "builder";
}

export function resumeWorkspace(repository, workRoot) {
  return withState(repository, workRoot, (state) => {
    if (state.project !== "portfolio" || state.carried || state.workspaces.length || git(repository, "status", "--porcelain")) {
      throw new Error("Resume only once on the clean, unfixed baseline before assigning writers.");
    }
    const file = path.join(workRoot, "candidate.patch");
    const { base, digest: expected } = JSON.parse(readFileSync(path.join(workRoot, "repair.json"), "utf8"));
    if (base !== state.base) throw new Error("The repair base changed.");
    const { changedFiles, regressionFiles, tree } = inspectReturnPatch({ repository, base, file, digest: expected });
    execFileSync("git", ["apply", "--index"], { cwd: repository, input: readFileSync(file) });
    const tests = changedFiles.filter((name) => name.startsWith("tests/e2e/"));
    state.carried = { tree, changedFiles, accepted: Object.fromEntries(tests.map((name) => [name, fingerprint(repository, name)])) };
    return { changedFiles, regressionFiles, patchDigest: expected };
  });
}

export function prepareWorkspace(repository, workRoot, id, role, files) {
  return withState(repository, workRoot, (state) => {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id)) throw new Error("Workspace IDs must be short lowercase slugs.");
    if (!["builder", "test-author"].includes(role)) throw new Error(`Unknown writer role: ${role}`);
    if (!Array.isArray(files) || files.length === 0 || new Set(files).size !== files.length) throw new Error("Assign a nonempty, unique list of files.");
    if (state.workspaces.some((item) => item.id === id)) throw new Error(`Workspace already registered: ${id}`);
    const active = state.workspaces.filter((item) => item.status === "active");
    if (active.length >= maxWorkspaces) throw new Error(`At most ${maxWorkspaces} writer workspaces may be active.`);
    const allFiles = new Set([...(state.carried?.changedFiles ?? []), ...state.workspaces.filter((item) => item.status !== "discarded").flatMap((item) => item.files), ...files]);
    const maxFiles = limits(state).files;
    if (allFiles.size > maxFiles) throw new Error(`Combined ownership exceeds the ${maxFiles}-file change limit.`);
    for (const file of files) {
      ownedPath(state.repository, file);
      if (active.some((item) => item.files.some((claimed) => claimed.toLowerCase() === file.toLowerCase()))) {
        throw new Error(`Another active writer owns ${file}.`);
      }
      if (state.project === "reticle") {
        if (reticleRole(file) !== role) throw new Error(`Outside Reticle ${role} scope: ${file}`);
      } else if (state.project === "reporter") {
        if (reporterRole(file) !== role) throw new Error(`Outside reporter ${role} scope: ${file}`);
      } else if (state.project === "maintenance") {
        if (maintenanceRole(file) !== role) throw new Error(`Outside maintenance ${role} scope: ${file}`);
      } else if (state.project === "retrieval") {
        if (retrievalRole(file) !== role) throw new Error(`Outside retrieval ${role} scope: ${file}`);
      } else if (forkProjects.includes(state.project)) {
        if (forkRole(state.project, file) !== role || (role === "builder" && !existsSync(ownedPath(repository, file)))) {
          throw new Error(`Outside ${state.project} ${role} scope: ${file}`);
        }
      } else if (role === "builder" && (!file.startsWith("src/") || file.startsWith("src/content/generated/"))) {
        throw new Error(`Builders may own only non-generated source files: ${file}`);
      }
      if (role === "test-author") {
        if (state.project === "portfolio" && !file.startsWith("tests/e2e/")) throw new Error(`Test authors may own only new regression files: ${file}`);
        const present = spawnSync("git", ["cat-file", "-e", `${state.base}:${file}`], { cwd: state.repository, encoding: "utf8" });
        if (present.error) throw present.error;
        if (present.status !== 0 && present.status !== 128) throw new Error(`Could not inspect baseline path: ${file}`);
        if (present.status === 0 || existsSync(ownedPath(state.repository, file))) throw new Error(`Existing tests are frozen: ${file}`);
      }
    }
    const directory = path.join(workRoot, "worktrees", id);
    const original = Object.fromEntries(files.map((file) => [file, fingerprint(state.repository, file)]));
    git(state.repository, "worktree", "add", "--detach", directory, state.base);
    const item = { id, role, directory, files, original, status: "active", snapshot: state.base };
    // Record ownership before further operations so cleanup can recover a failed preparation.
    state.workspaces.push(item);
    writeState(workRoot, state);
    if (role === "builder") {
      const candidate = git(state.repository, "diff", "--binary", "--full-index", state.base);
      if (candidate) execFileSync("git", ["apply", "--index"], { cwd: directory, input: candidate, encoding: "utf8" });
    }
    item.snapshot = git(directory, "write-tree").trim();
    if (state.project === "retrieval" && files.length === 1 && original[files[0]] === null) {
      const prior = path.join(workRoot, `prior-${role}`);
      if (existsSync(prior)) copyFileSync(prior, ownedPath(directory, files[0]), constants.COPYFILE_EXCL);
    }
    return { id, role, directory, files, snapshot: item.snapshot };
  });
}

function inspectWriter(state, id) {
  const item = state.workspaces.find((entry) => entry.id === id);
  if (!item || item.status !== "active") throw new Error(`No active workspace: ${id}`);
  const changed = [...new Set([
    ...entries(git(item.directory, "diff", "--name-only", "--no-renames", "-z", item.snapshot)),
    ...entries(git(item.directory, "ls-files", "--others", "--exclude-standard", "-z"))
  ])];
  for (const file of changed) {
    if (!item.files.includes(file)) throw new Error(`Workspace ${id} changed an unowned file: ${file}`);
    fingerprint(item.directory, file);
    if (fingerprint(state.repository, file) !== item.original[file]) throw new Error(`Integration conflict: ${file} changed after assignment.`);
  }
  return { item, changed };
}

export function inspectWorkspace(repository, workRoot, id) {
  const { item, changed } = inspectWriter(readState(repository, workRoot), id);
  return { id, role: item.role, directory: item.directory, changedFiles: changed };
}

const fingerprints = (directory, files) => Object.fromEntries(files.map((file) => [file, fingerprint(directory, file)]));

function previewAuthor(repository, workRoot, id) {
  return withState(repository, workRoot, (state) => {
    const { item, changed } = inspectWriter(state, id);
    if (item.role !== "test-author" || !changed.some((file) => file.endsWith(".spec.ts"))) {
      throw new Error("Preview a test-author workspace with a new browser regression.");
    }
    const proposed = new Map(changed.filter((file) => file.startsWith("tests/e2e/")).map((file) => [file, item.directory]));
    const tests = new Set([...acceptedTests(state), ...proposed.keys()].filter((file) => file.startsWith("tests/e2e/")));
    const before = fingerprints(item.directory, changed);
    // A failed repeat preview cannot leave an older proof behind.
    if (item.preview) {
      delete item.preview;
      writeState(workRoot, state);
    }
    const result = focusedCheck({ repository, base: state.base, workRoot, phase: "baseline", proposed, tests,
      files: [...tests].filter((file) => file.endsWith(".spec.ts")) });
    item.preview = before;
    return result;
  });
}

export function integrateWorkspace(repository, workRoot, id, requirePreview = false) {
  return withState(repository, workRoot, (state) => {
    const { item, changed } = inspectWriter(state, id);
    if (!changed.length) throw new Error(`Workspace ${id} has no changes to integrate.`);
    if (state.project !== "reticle" && item.role === "test-author" && (item.preview ||
        (requirePreview && changed.some((file) => file.endsWith(".spec.ts")))) &&
        JSON.stringify(item.preview) !== JSON.stringify(fingerprints(item.directory, changed))) {
      throw new Error(`Preview the exact provisional files with check author ${id} before freezing them.`);
    }
    git(item.directory, "add", "--all", "--", ...changed);
    const raw = git(item.directory, "diff", "--cached", "--raw", "--no-abbrev", item.snapshot);
    if (raw.split("\n").some((line) => line && !/^:(100644|100755|000000) (100644|100755|000000) /.test(line))) throw new Error("Only regular source/test files may be integrated.");
    const numstat = git(item.directory, "diff", "--cached", "--numstat", item.snapshot);
    if (numstat.split("\n").some((line) => line.startsWith("-\t-\t"))) throw new Error("Binary changes are outside the factory scope.");
    const patch = git(item.directory, "diff", "--cached", "--binary", "--full-index", item.snapshot);
    const { bytes } = limits(state);
    if (Buffer.byteLength(patch) > bytes) throw new Error(`Writer patch exceeds ${bytes / 1024} KiB.`);
    execFileSync("git", ["apply", "--index", "--check"], { cwd: state.repository, input: patch, encoding: "utf8" });
    execFileSync("git", ["apply", "--index"], { cwd: state.repository, input: patch, encoding: "utf8" });
    item.status = "integrated";
    item.accepted = fingerprints(state.repository, changed);
    return { id, integrated: changed, patchDigest: digest(patch) };
  });
}

function acceptedTests(state) {
  const files = new Set();
  const authors = state.workspaces.filter((item) => item.status === "integrated" && item.role === "test-author");
  if (state.carried) authors.push(state.carried);
  for (const item of authors) {
    for (const [file, accepted] of Object.entries(item.accepted)) {
      if (!accepted || fingerprint(state.repository, file) !== accepted) throw new Error(`Accepted regression was changed: ${file}`);
      files.add(file);
    }
  }
  return files;
}

export function createReviewPatch(repository, workRoot) {
  return withState(repository, workRoot, (state) => {
    if (state.workspaces.some((item) => item.status === "active")) throw new Error("Await and integrate or discard every writer before review.");
    const integrated = state.workspaces.filter((item) => item.status === "integrated");
    acceptedTests(state);
    const changed = entries(git(state.repository, "diff", "--name-only", "-z", state.base));
    if (state.carried) verifyReplacement(repository, state.carried.tree, git(repository, "write-tree").trim());
    const accepted = new Set([...(state.carried?.changedFiles ?? []), ...integrated.flatMap((item) => Object.keys(item.accepted))]);
    if (!changed.length || changed.some((file) => !accepted.has(file))) throw new Error("The candidate contains missing or unowned changes.");
    const patch = git(state.repository, "diff", "--binary", "--full-index", "--no-renames", state.base, "--");
    const { files, bytes } = limits(state);
    const patchBytes = Buffer.byteLength(patch);
    if (changed.length > files || patchBytes > bytes) throw new Error(`The integrated candidate exceeds ${files} files / ${bytes / 1024} KiB.`);
    const patchPath = path.join(workRoot, "review.patch");
    const patchDigest = digest(patch);
    if (state.project !== "reticle") {
      // Keep the exact input to each reviewer even if the next tool never runs.
      const retained = path.join(workRoot, `review-${patchDigest}.patch`);
      if (!existsSync(retained)) writeFileSync(retained, patch, { flag: "wx" });
    }
    writeFileSync(patchPath, patch);
    const result = { patchPath, patchDigest, changedFiles: changed };
    if (state.project !== "portfolio") return result;
    const impact = requiresExplorer({ ...result, patchBytes });
    return { ...result, patchBytes, requiresExplorer: impact, ...(impact && {
      reviewOrder: "Wait for factory-explorer to finish before starting factory-reviewer. Replace any earlier approval with a fresh review."
    }) };
  });
}

export function cleanupWorkspaces(repository, workRoot, id) {
  return withState(repository, workRoot, (state) => {
    const selected = id ? state.workspaces.filter((item) => item.id === id) : state.workspaces;
    if (id && !selected.length) throw new Error(`Unknown workspace: ${id}`);
    for (const item of selected) {
      const expected = path.join(workRoot, "worktrees", item.id);
      if (item.directory !== expected || !/^[a-z][a-z0-9-]{0,39}$/.test(item.id)) throw new Error("Refusing to remove an unregistered workspace path.");
      if (item.status === "discarded" || item.cleaned) continue;
      git(state.repository, "worktree", "remove", "--force", expected);
      item.cleaned = true;
      if (item.status === "active") item.status = "discarded";
    }
    return { cleaned: selected.map((item) => item.id) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const reticle = process.env.FACTORY_PROJECT === "reticle";
  const fork = forkProjects.includes(process.env.FACTORY_PROJECT);
  const repository = reticle || fork || process.env.FACTORY_PROJECT === "retrieval" ? path.join(process.cwd(), "factory-target") : process.cwd();
  const workRoot = process.env.FACTORY_WORK_ROOT;
  if (!workRoot || !path.isAbsolute(workRoot)) throw new Error("FACTORY_WORK_ROOT must name the trusted setup's absolute temporary directory.");
  const [command, id, role, ...files] = process.argv.slice(2);
  let result;
  if (command === "init" && !id) result = initializeWorkspaces(repository, workRoot, process.env.FACTORY_PROJECT || "portfolio");
  else if (command === "resume" && !id && !reticle) result = resumeWorkspace(repository, workRoot);
  else if (command === "prepare") result = prepareWorkspace(repository, workRoot, id, role, files);
  else if (command === "inspect" && id && !role) result = inspectWorkspace(repository, workRoot, id);
  else if (command === "integrate" && id && !role) result = integrateWorkspace(repository, workRoot, id, true);
  else if (command === "review" && !id) result = createReviewPatch(repository, workRoot);
  else if (command === "check" && !reticle && !fork && id === "author" && role && !files.length) {
    result = previewAuthor(repository, workRoot, role);
    process.exitCode = result.status;
  }
  else if (command === "check" && !reticle && !fork) {
    result = withState(repository, workRoot, (state) => focusedCheck({
      repository: state.repository, base: state.base,
      tests: new Set([...acceptedTests(state)].filter((file) => file.startsWith("tests/e2e/"))),
      workRoot, phase: id, files: [role, ...files]
    }));
    process.exitCode = result.status;
  }
  else if (command === "cleanup" && !role) result = cleanupWorkspaces(repository, workRoot, id);
  else throw new Error("Use init, resume, prepare <id> <builder|test-author> <files...>, inspect <id>, integrate <id>, review, check author <id>, check <phase> <specs...>, or cleanup [id].");
  console.log(JSON.stringify(result));
}
