import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanupWorkspaces, createReviewPatch, initializeWorkspaces, inspectWorkspace, integrateWorkspace, prepareWorkspace, resumeWorkspace } from "../factory-workspace.mjs";
import { checkpointApproved, checkpointReturn, checkpointUnreviewed, inspectHandoff, integrationProof, prepareIntegration, recoverProvisionalTest, stageMaintenance, stageProposal, terminalOutcome, verifyCheckpoint, verifyContinuation, verifyDeliveryEvidence, verifyLateAssessment } from "../factory-delivery-evidence.mjs";
import { inspectFactoryPatch, inspectForkPatch, inspectMaintenancePatch, inspectReporterPatch, inspectRetrievalPatch, inspectReturnPatch, verifyReplacement } from "../factory-quality-gate.mjs";
import { inspectReticle, prepareForkFiles } from "../factory-reticle-check.mjs";
import { materializeFork, materializeSplade } from "../factory-assignment-check.mjs";
import { orderDrafts, restoreOrderDrafts } from "../factory-order-handoff.mjs";

function fixture(t, project) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "portfolio-workspace-"));
  const repository = path.join(directory, "test repository");
  const workRoot = path.join(directory, "writers");
  mkdirSync(path.join(repository, "src"), { recursive: true });
  mkdirSync(path.join(repository, "tests", "e2e"), { recursive: true });
  mkdirSync(workRoot);
  const git = (...args) => execFileSync("git", args, { cwd: repository, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.name", "Factory fixture");
  git("config", "user.email", "factory-fixture@example.invalid");
  git("config", "core.autocrlf", "false");
  writeFileSync(path.join(repository, "src", "one.ts"), "export const one = 1;\n");
  writeFileSync(path.join(repository, "src", "two.ts"), "export const two = 2;\n");
  writeFileSync(path.join(repository, "tests", "e2e", "existing.spec.ts"), "// existing test contract\n");
  if (project === "maintenance") {
    mkdirSync(path.join(repository, "scripts", "test"), { recursive: true });
    writeFileSync(path.join(repository, "scripts", "factory-flow.mjs"), "export const state = 'unknown';\n");
  }
  if (project === "reporter") {
    mkdirSync(path.join(repository, "scripts", "test"), { recursive: true });
    writeFileSync(path.join(repository, "scripts", "factory-research.mjs"), "export const phase = 'unknown';\n");
    writeFileSync(path.join(repository, "scripts", "test", "factory-research-old.test.mjs"), "// accepted\n");
  }
  if (project === "retrieval") {
    for (const folder of ["examples/sparse_encoder/applications/retrieve_rerank", "tests/sparse_encoder"]) {
      mkdirSync(path.join(repository, folder), { recursive: true });
      writeFileSync(path.join(repository, folder, "existing.py"), "# upstream\n");
    }
  }
  if (project === "splade") {
    const folder = path.join(repository, "examples/sparse_encoder/training/nli");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "train_splade_nli.py"), 'train = "pair-score"\ndev = "pair-score"\n');
    writeFileSync(path.join(folder, "README.md"), "Original\n");
    mkdirSync(path.join(repository, "tests/sparse_encoder"));
  }
  if (project === "livebench") {
    const grader = path.join(repository, "livebench", "judges", "v1", "data_analysis", "tablereformat");
    mkdirSync(grader, { recursive: true });
    writeFileSync(path.join(grader, "utils.py"), "value = 1\n");
  }
  if (project === "spec-kit" || project === "sentence-transformers") {
    const folder = project === "spec-kit" ? "src/specify_cli" : "sentence_transformers";
    mkdirSync(path.join(repository, folder), { recursive: true });
    writeFileSync(path.join(repository, folder, "example.py"), "value = 1\n");
    writeFileSync(path.join(repository, "tests", "test_existing.py"), "def test_control(): assert True\n");
  }
  git("add", ".");
  git("commit", "-qm", "Seed fixture\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  initializeWorkspaces(repository, workRoot, project);
  t.after(() => {
    cleanupWorkspaces(repository, workRoot);
    rmSync(directory, { recursive: true, force: true });
  });
  const prepare = (id, role, files) => prepareWorkspace(repository, workRoot, id, role, files);
  const integrate = (id) => integrateWorkspace(repository, workRoot, id);
  const write = (target, file, content) => {
    const name = path.join(target, ...file.split("/"));
    mkdirSync(path.dirname(name), { recursive: true });
    writeFileSync(name, content);
  };
  return { repository, workRoot, git, prepare, integrate, write };
}

function check(f, phase, ...files) {
  const cli = fileURLToPath(new URL("../factory-workspace.mjs", import.meta.url));
  return spawnSync(process.execPath, [cli, "check", phase, ...files], {
    cwd: f.repository, encoding: "utf8",
    env: { ...process.env, FACTORY_PROJECT: "portfolio", FACTORY_WORK_ROOT: f.workRoot, npm_execpath: path.join(f.workRoot, "probe.cjs") }
  });
}

test("a retrieval correction starts each writer with only their own prior addition", (t) => {
  const f = fixture(t, "retrieval");
  const demo = "examples/sparse_encoder/applications/retrieve_rerank/weighted_rrf.py";
  const testFile = "tests/sparse_encoder/test_weighted_rrf_example.py";
  writeFileSync(path.join(f.workRoot, "prior-test-author"), "provisional test\n");
  writeFileSync(path.join(f.workRoot, "prior-builder"), "provisional example\n");
  const author = f.prepare("author", "test-author", [testFile]);
  const builder = f.prepare("builder", "builder", [demo]);
  assert.equal(readFileSync(path.join(author.directory, testFile), "utf8"), "provisional test\n");
  assert.equal(readFileSync(path.join(builder.directory, demo), "utf8"), "provisional example\n");
  assert.throws(() => readFileSync(path.join(author.directory, demo)), { code: "ENOENT" });
  assert.throws(() => readFileSync(path.join(builder.directory, testFile)), { code: "ENOENT" });
  f.write(author.directory, testFile, "corrected test\n");
  f.integrate("author");
  f.integrate("builder");
  assert.equal(f.git("show", `:${testFile}`), "corrected test\n");
  assert.equal(f.git("show", `:${demo}`), "provisional example\n");
});

function writerEvidence(t) {
  const f = fixture(t);
  const file = "src/features/factory/FactoryRoom.tsx", spec = "tests/e2e/factory-floor.spec.ts";
  f.write(f.repository, file, "export const scene = 'idle';\n");
  f.git("add", file);
  f.git("commit", "-qm", "Room fixture\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  const base = f.git("rev-parse", "HEAD").trim(), snapshot = f.git("rev-parse", "HEAD^{tree}").trim();
  const handoff = { source: 52227821936, base, order: `255-factory-${"d".repeat(64)}`, scope: "factory" };
  const root = f.workRoot;
  const ledger = "agent/sandbox/agent/logs/copilot-session-state/one/events.jsonl";
  const label = `${handoff.order} resume ${handoff.source}`;
  const records = [];
  function tool(agentId, toolCallId, toolName, args, content = "") {
    records.push({ type: "tool.execution_start", agentId, data: { toolCallId, toolName, arguments: args } });
    const result = { toolCallId, success: true, result: { content } };
    records.push({ type: "tool.execution_complete", agentId, data: result });
    return result;
  }
  function writer(id, role, ...files) {
    const directory = `/tmp/gh-aw/factory-workspaces.abc123/worktrees/${id}`;
    const receipt = { id, role, directory, files, snapshot };
    tool(null, `prep-${id}`, "bash", { command: `npm run factory:workspace -- prepare ${id} ${role} ${files.join(" ")} 2>&1 | tail -2` }, JSON.stringify(receipt));
    const data = { agentName: `factory-${role}`, toolCallId: `task-${id}` };
    tool(null, data.toolCallId, "task", { agent_type: data.agentName, prompt: `Use only ${directory}.` });
    records.push({ type: "subagent.started", agentId: id, data });
    return { directory, path: `${directory}/${files[0]}`, finish: () => records.push({ type: "subagent.completed", agentId: id, data }) };
  }
  const author = writer("tests", "test-author", spec);
  const nested = "src/features/factory/rooms/scene.css";
  const builder = writer("art", "builder", file, nested);
  const edit = { path: builder.path, old_str: "'idle'", new_str: "'active'" };
  const result = tool("art", "write", "edit", edit);
  tool("art", "css", "create", { path: `${builder.directory}/${nested}`, file_text: ".room {}\n" });
  builder.finish();
  tool(null, "stop", "safeoutputs-report_incomplete", { reason: "Insufficient integration time" });
  tool("tests", "test", "create", { path: author.path, file_text: "provisional assertion\n" });
  author.finish();
  records.push({ type: "session.shutdown", data: {} });
  const info = { run_id: handoff.source, repository: "sidagarwal-labs/portfolio", sha: base, run_attempt: "1",
    ref: "refs/heads/main", actor: "github-actions[bot]", staged: false, dry_run: false,
    workflow_id: "sidagarwal-labs/portfolio/.github/workflows/portfolio-factory.lock.yml@refs/heads/main" };
  const verdict = { job_result: "success", conclusion: "success", reason: "",
    prompt_injection: false, secret_leak: false, malicious_patch: false };
  f.write(root, "usage/aw_info.json", JSON.stringify(info));
  f.write(root, "usage/detection/detection_result.json", JSON.stringify(verdict));
  f.write(root, "safe-outputs-items/safe-output-items.jsonl", "");
  f.write(root, "safe-outputs-items/safe-output-executions.jsonl",
    JSON.stringify({ type: "report_incomplete", status: "success", staged: false }));
  const collect = () => {
    f.write(root, ledger, records.map((event) => JSON.stringify(event)).join("\n"));
    return orderDrafts(root, handoff, f.git("rev-parse", "HEAD").trim(), f.repository);
  };
  const restore = (text, expected = createHash("sha256").update(text).digest("hex"), input = label) => {
    const work = mkdtempSync(path.join(path.dirname(f.repository), "resume-writers-"));
    initializeWorkspaces(f.repository, work);
    return restoreOrderDrafts(f.repository, work, text, expected, input);
  };
  return { f, root, file, spec, nested, info, verdict, handoff, edit, result, records, collect, restore };
}

test("late test and builder drafts return to separate writers without modifying or freezing the candidate", async (t) => {
  const { f, file, spec, nested, collect, restore } = writerEvidence(t);
  const text = await collect();
  const { writers: [author, builder] } = await restore(text);
  assert.equal(readFileSync(path.join(author.directory, spec), "utf8"), "provisional assertion\n");
  assert.match(readFileSync(path.join(author.directory, file), "utf8"), /idle/);
  assert.match(readFileSync(path.join(builder.directory, file), "utf8"), /active/);
  assert.equal(readFileSync(path.join(builder.directory, nested), "utf8"), ".room {}\n");
  assert.throws(() => readFileSync(path.join(builder.directory, spec)), { code: "ENOENT" });
  assert.equal(f.git("status", "--porcelain"), "");
  const work = path.dirname(path.dirname(author.directory));
  assert.throws(() => integrateWorkspace(f.repository, work, author.id, true), /check author/);
  await assert.rejects(restore(text, "e".repeat(64)), /transfer/);
  await assert.rejects(restore(text, ""), /transfer/);
  await assert.rejects(restore(text, undefined, "other"), /baseline/);
  f.write(f.repository, file, "changed after preflight");
  await assert.rejects(restore(text), /baseline/);
});

test("a newer main preserves changed source as-is and gives only its builder a reference", async (t) => {
  const { f, file, collect, restore } = writerEvidence(t);
  f.write(f.repository, file, "export const scene = 'new room';\n");
  f.git("add", file);
  f.git("commit", "-qm", "Add a room\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  const { writers: [author, builder] } = await restore(await collect());
  assert.equal(author.reference, undefined);
  assert.match(readFileSync(path.join(builder.directory, file), "utf8"), /new room/);
  assert.deepEqual(JSON.parse(readFileSync(builder.reference, "utf8")), [
    { name: file, edits: [{ before: "'idle'", after: "'active'" }] }
  ]);
});

test("alternative previews, failed attempts and ambiguous shell commands cannot buy an order handoff", async (t) => {
  const { spec, records, collect } = writerEvidence(t);
  const run = (command, success) => {
    const toolCallId = "shell";
    records.splice(-1, 0,
      { type: "tool.execution_start", data: { toolName: "bash", toolCallId, arguments: { command } } },
      { type: "tool.execution_complete", data: { toolCallId, success } });
    return collect().finally(() => records.splice(-3, 2));
  };
  await run("npm run --silent factory:workspace -- inspect tests", true);
  for (const command of [
    "npm run factory:workspace --silent -- check author tests",
    "npm run factory:workspace -- \\\n  check author tests",
    `npx --no-install playwright test /tmp/gh-aw/factory-workspaces.abc123/worktrees/tests/${spec}`,
    `npm run test:e2e -- ${spec}`,
    "npm run factory:workspace -- inspect tests && npm run factory:workspace -- review",
    "node scripts/factory-workspace.mjs integrate art",
    "some-other-runner"
  ]) {
    await assert.rejects(run(command, false), /boundary/);
    await assert.rejects(run(command, true), /boundary/);
  }
});

test("reviewed, partially integrated, mismatched, interrupted or unsafe evidence never seeds a paid order", async (t) => {
  const { f, root, file, edit, result, records, collect, verdict } = writerEvidence(t);
  for (const event of [
    { type: "subagent.started", agentId: "review", data: { agentName: "factory-reviewer" } },
    { type: "tool.execution_start", data: { toolName: "bash", arguments: { command: "npm run factory:workspace -- integrate tests" } } },
    { type: "abort", data: {} }
  ]) {
    records.unshift(event);
    await assert.rejects(collect(), /Review already|boundary|Interrupted/);
    records.shift();
  }
  const task = records.find((e) => e.data.toolName === "task" && e.data.toolCallId === "task-art").data.arguments;
  const prep = records.find((e) => e.data.toolName === "bash").data.arguments;
  for (const [record, key, value] of [[task, "prompt", task.prompt.replace("/art", "/tests")],
    [task, "agent_type", "factory-test-author"], [prep, "command", prep.command.replace("tests test-author", "other test-author")],
    [edit, "path", edit.path.replace(file, "../outside.ts")],
    [edit, "old_str", "unmatched"], [result, "success", false], [records.at(-2), "agentId", "foreign"]]) {
    const original = record[key];
    record[key] = value;
    await assert.rejects(collect(), /Unverified|Unowned|Ambiguous|Unconfirmed|must finish/);
    record[key] = original;
  }
  f.write(root, "safe-outputs-items/safe-output-items.jsonl", "{\"type\":\"create_pull_request\"}");
  await assert.rejects(collect(), /unpublished/);
  f.write(root, "safe-outputs-items/safe-output-items.jsonl", "");
  f.write(root, "usage/detection/detection_result.json", JSON.stringify({ ...verdict, secret_leak: true }));
  await assert.rejects(collect(), /detector/);
});

test("retrieval writers own only the separate new example and its independent test", (t) => {
  const f = fixture(t, "retrieval");
  const demo = "examples/sparse_encoder/applications/retrieve_rerank/weighted_rrf.py";
  const testFile = "tests/sparse_encoder/test_weighted_rrf_example.py";
  assert.throws(() => f.prepare("wrong", "builder", [testFile]), /Outside retrieval/);
  assert.throws(() => f.prepare("old", "builder", [demo.replace("weighted_rrf", "hybrid_search")]), /Outside retrieval/);
  const author = f.prepare("author", "test-author", [testFile]);
  const builder = f.prepare("builder", "builder", [demo]);
  f.write(author.directory, testFile, "test fixture\n");
  f.write(builder.directory, demo, "example fixture\n");
  f.integrate("author");
  f.integrate("builder");
  const patch = createReviewPatch(f.repository, f.workRoot);
  const input = { repository: f.repository, base: f.git("rev-parse", "HEAD").trim(), file: patch.patchPath, digest: patch.patchDigest };
  assert.deepEqual(inspectRetrievalPatch(input).regressionFiles, [testFile]);
  assert.throws(() => inspectReturnPatch(input), /cannot modify/);
  f.write(f.repository, testFile, "replaced\n");
  assert.throws(() => createReviewPatch(f.repository, f.workRoot), /Accepted regression/);
});

test("benchmark validation isolates the active grader and a single new regression from frozen v1 and other rooms", (t) => {
  const f = fixture(t, "livebench");
  const file = "livebench/judges/v1/data_analysis/tablereformat/utils.py";
  const spec = "tests/test_tablereformat_optimized.py";
  const base = f.git("rev-parse", "HEAD").trim();
  assert.throws(() => f.prepare("bad", "builder", [`v1/${file}`]), /Outside/);
  assert.throws(() => f.prepare("bad", "test-author", ["tests/conftest.py"]), /Outside/);
  const tests = f.prepare("grades", "test-author", [spec]);
  const writer = f.prepare("scorer", "builder", [file]);
  f.write(tests.directory, spec, "independent test\n");
  f.write(writer.directory, file, "value = 2\n");
  f.integrate("grades");
  f.integrate("scorer");
  const patch = createReviewPatch(f.repository, f.workRoot);
  for (const phase of ["baseline", "candidate"]) {
    const repository = path.join(f.workRoot, phase);
    f.git("worktree", "add", "-q", "--detach", repository, base);
    const input = { repository, base, file: patch.patchPath, digest: patch.patchDigest };
    assert.throws(() => inspectForkPatch(input, "spec-kit"), /scope/);
    materializeFork(input, "livebench", phase);
    assert.equal(readFileSync(path.join(repository, spec), "utf8"), "independent test\n");
    assert.equal(readFileSync(path.join(repository, file), "utf8"), phase === "baseline" ? "value = 1\n" : "value = 2\n");
  }
});

test("SPLADE verification authenticates both writers but exports only the two recipe files", (t) => {
  const f = fixture(t, "splade");
  const script = "examples/sparse_encoder/training/nli/train_splade_nli.py";
  const readme = "examples/sparse_encoder/training/nli/README.md";
  const probe = "tests/sparse_encoder/check_splade_nli.py";
  const base = f.git("rev-parse", "HEAD").trim();
  assert.throws(() => f.prepare("bad", "builder", [probe]), /Outside/);
  assert.throws(() => f.prepare("bad", "test-author", ["tests/test_other.py"]), /Outside/);
  const author = f.prepare("check", "test-author", [probe]);
  const writer = f.prepare("recipe", "builder", [script, readme]);
  f.write(author.directory, probe, "independent check\n");
  f.write(writer.directory, script, 'train = "pair"\ndev = "pair"\n');
  f.write(writer.directory, readme, "Corrected\n");
  f.integrate("check");
  f.integrate("recipe");
  const prepare = (name) => {
    const { patchDigest: digest, patchPath: file } = createReviewPatch(f.repository, f.workRoot);
    const repository = path.join(f.workRoot, name);
    f.git("worktree", "add", "-q", "--detach", repository, base);
    const input = { repository, base, file, digest };
    assert.throws(() => inspectForkPatch(input, "sentence-transformers"), /scope/);
    materializeSplade(input, f.workRoot);
    return repository;
  };
  const target = prepare("verified");
  assert.equal(readFileSync(path.join(f.workRoot, "check_nli.py"), "utf8"), "independent check\n");
  assert.equal(readFileSync(path.join(f.workRoot, "baseline.py"), "utf8"), f.git("show", `${base}:${script}`));
  assert.equal(f.git("-C", target, "diff", "--cached", "--name-only"), `${readme}\n${script}\n`);
  assert.equal(readFileSync(path.join(f.workRoot, "splade-nli.patch"), "utf8"),
    f.git("diff", "--cached", "--binary", "--full-index", "--no-renames", base, "--", readme, script));
  const extra = f.prepare("more", "builder", [script]);
  f.write(extra.directory, script, 'train = "pair"\ndev = "pair"\nsteps = 9\n');
  f.integrate("more");
  assert.throws(() => prepare("extra"), /outside the two/);
});

for (const [project, folder] of [["spec-kit", "src/specify_cli"], ["sentence-transformers", "sentence_transformers"]]) {
  test(`${project} keeps a compact existing-source patch and new tests isolated from Portfolio`, (t) => {
    const f = fixture(t, project);
    const source = `${folder}/example.py`, spec = "tests/test_behavior.py";
    for (const wrong of [spec, "src/one.ts", ".github/workflows/check.yml", `${folder}/new.py`]) {
      assert.throws(() => f.prepare("wrong", "builder", [wrong]), /Outside/);
    }
    assert.throws(() => f.prepare("old", "test-author", ["tests/test_existing.py"]), /frozen/);
    const writer = f.prepare("writer", "builder", [source]);
    const tests = f.prepare("tests", "test-author", [spec]);
    f.write(writer.directory, source, "value = 2\n");
    assert.equal(readFileSync(path.join(tests.directory, source), "utf8"), "value = 1\n");
    f.write(tests.directory, spec, "def test_behavior(): assert value == 2\n");
    f.integrate("tests");
    f.integrate("writer");
    const result = createReviewPatch(f.repository, f.workRoot);
    const input = { repository: f.repository, base: f.git("rev-parse", "HEAD").trim(), file: result.patchPath, digest: result.patchDigest };
    assert.deepEqual(inspectForkPatch(input, project).regressionFiles, [spec]);
    assert.throws(() => inspectForkPatch(input, project === "spec-kit" ? "sentence-transformers" : "spec-kit"), /scope/);
    assert.throws(() => inspectReturnPatch(input), /cannot modify/);
    f.write(f.repository, spec, "# overwritten\n");
    assert.throws(() => createReviewPatch(f.repository, f.workRoot), /Accepted regression/);
  });
}

function forkCheckouts(t) {
  const f = fixture(t, "spec-kit");
  const source = "src/specify_cli/example.py";
  const tests = ["tests/cli/test_value.py", "tests/test_behavior.py"];
  const base = f.git("rev-parse", "HEAD").trim();
  for (const spec of tests) f.write(f.repository, spec, "from specify_cli.example import value\ndef test_value(): assert value == 2\n");
  f.git("add", ...tests);
  const baseline = f.git("write-tree");
  f.write(f.repository, source, "value = 2\n");
  f.git("add", source);
  const candidate = f.git("write-tree");
  const patch = f.git("diff", "--cached", "--binary", "--full-index", "--no-renames", base, "--");
  const file = path.join(f.workRoot, "candidate.patch");
  writeFileSync(file, patch);
  const digest = createHash("sha256").update(patch).digest("hex");
  const checkout = (name) => {
    const repository = path.join(f.workRoot, name);
    f.git("worktree", "add", "-q", "--detach", repository, base);
    const git = (...args) => f.git("-C", repository, ...args);
    const prepare = (phase, changes) => materializeFork({ repository, base, file, digest, ...changes }, "spec-kit", phase);
    return { repository, git, prepare };
  };
  return { f, source, tests, baseline, candidate, checkout };
}

test("fork checks restore just the reviewed tests on unfixed source and the exact candidate on a separate checkout", (t) => {
  const { source, tests, baseline, candidate, checkout } = forkCheckouts(t);
  const before = checkout("baseline"), after = checkout("candidate");
  const expected = { project: "spec-kit", tests, python: [source, ...tests] };
  assert.deepEqual(before.prepare("baseline"), expected);
  assert.deepEqual(after.prepare("candidate"), expected);
  assert.equal(before.git("write-tree"), baseline);
  assert.equal(after.git("write-tree"), candidate);
  assert.equal(before.git("diff", "--name-only"), "");
  assert.equal(after.git("diff", "--name-only"), "");
  assert.equal(readFileSync(path.join(before.repository, source), "utf8"), "value = 1\n");
  assert.equal(readFileSync(path.join(after.repository, source), "utf8"), "value = 2\n");
});

test("fork checks reject a mismatched review or checkout before overwriting local files", (t) => {
  const { f, source, tests, checkout } = forkCheckouts(t);
  const target = checkout("validation");
  assert.throws(() => target.prepare("candidate", { digest: "0".repeat(64) }), /digest mismatch/);
  assert.equal(target.git("status", "--porcelain"), "");
  f.write(target.repository, source, "unrelated change\n");
  assert.throws(() => target.prepare("candidate"), /clean fork/);
  assert.equal(readFileSync(path.join(target.repository, source), "utf8"), "unrelated change\n");
  const before = checkout("baseline");
  f.write(before.repository, tests[0], "different test\n");
  assert.throws(() => before.prepare("baseline"), /clean fork/);
  before.git("add", tests[0]);
  assert.throws(() => before.prepare("baseline"), /clean fork/);
  const moved = checkout("moved");
  moved.git("commit", "--allow-empty", "-qm", "Move checkout\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  assert.throws(() => moved.prepare("candidate"), /clean fork/);
});

test("review preparation counts carried files and full patch bytes before assigning a reviewer", (t) => {
  const f = fixture(t);
  const files = Array.from({ length: 5 }, (_, i) => `tests/e2e/test${i}.spec.ts`);
  const author = f.prepare("tests", "test-author", files);
  for (const file of files) f.write(author.directory, file, "// carried test\n");
  f.integrate("tests");
  const writer = f.prepare("source", "builder", ["src/one.ts"]);
  f.write(writer.directory, "src/one.ts", "export const one = 10;\n");
  f.integrate("source");
  const review = () => createReviewPatch(f.repository, f.workRoot);
  const prior = review();
  assert.equal(prior.requiresExplorer, false);
  const next = fixture(t);
  const base = next.git("rev-parse", "HEAD").trim();
  next.write(next.workRoot, "candidate.patch", readFileSync(prior.patchPath));
  next.write(next.workRoot, "repair.json", JSON.stringify({ base, digest: prior.patchDigest }));
  resumeWorkspace(next.repository, next.workRoot);
  const builder = next.prepare("fix", "builder", ["src/one.ts"]);
  next.write(builder.directory, "src/one.ts", "export const one = 11;\n");
  next.integrate("fix");
  const more = next.prepare("extra", "test-author", ["tests/e2e/more.spec.ts"]);
  next.write(more.directory, "tests/e2e/more.spec.ts", "// new case\n");
  next.integrate("extra");
  assert.equal(createReviewPatch(next.repository, next.workRoot).requiresExplorer, true);
  const big = f.prepare("large", "builder", ["src/one.ts"]);
  f.write(big.directory, "src/one.ts", `export const one = "${"x".repeat(65536)}";\n`);
  f.integrate("large");
  assert.equal(review().requiresExplorer, true);
});

test("a published late assessment needs the original receipts and an ordered second session for the same Git diff", async (t) => {
  const f = fixture(t);
  const base = f.git("rev-parse", "HEAD").trim();
  f.write(f.repository, "src/one.ts", "export const one = 2;\n");
  for (let i = 0; i < 6; i++) f.write(f.repository, `tests/e2e/test${i}.spec.ts`, "// frozen\n");
  f.git("add", ".");
  f.git("commit", "-qm", "Test publication\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  const head = f.git("rev-parse", "HEAD").trim();
  const { patchDigest } = inspectFactoryPatch({ repository: f.repository, base, head });
  const repo = "sidagarwal-labs/portfolio";
  const publication = { type: "create_pull_request", status: "success", url: `https://github.com/${repo}/pull/245` };
  const item = { ...publication, provider: "github", repo, head_repo: repo, number: 245, head_sha: head, commit_sha: head, revision_status: "confirmed" };
  f.write(f.workRoot, "safe-outputs-items/safe-output-items.jsonl", JSON.stringify(item));
  f.write(f.workRoot, "safe-outputs-items/safe-output-executions.jsonl", JSON.stringify({ ...publication, staged: false }));
  const role = (agentId, verdict = `APPROVE ${patchDigest}`) => {
    const data = { agentName: `factory-${agentId}`, toolCallId: agentId };
    return [{ type: "subagent.started", agentId, data },
      { type: "assistant.message", agentId, data: { content: `FACTORY_REVIEW ${verdict}` } },
      { type: "subagent.completed", agentId, data }];
  };
  const emit = (prefix, events, output) => {
    const stream = [...events, { type: "tool.execution_start", data: { toolName: `safeoutputs-${output}`, toolCallId: "end" } },
      { type: "tool.execution_complete", data: { toolCallId: "end", success: true } }, { type: "session.shutdown" }];
    f.write(f.workRoot, `${prefix}agent/sandbox/agent/logs/copilot-session-state/run/events.jsonl`, stream.map((e) => JSON.stringify(e)).join("\n"));
  };
  const original = (verdict) => emit("", [...role("test-author"), ...role("builder"),
    { type: "tool.execution_start", data: { toolName: "bash", toolCallId: "prep", arguments: { command: "npm run factory:workspace -- review" } } },
    { type: "tool.execution_complete", data: { toolCallId: "prep", success: true, result: { content: JSON.stringify({ patchDigest }) } } },
    ...role("reviewer", verdict), ...role("explorer")], "create_pull_request");
  const target = { number: 245, base, head };
  const check = () => verifyDeliveryEvidence(f.workRoot, { ...target, reassessment: 42 }, f.repository);
  original();
  await assert.rejects(verifyDeliveryEvidence(f.workRoot, target, f.repository), /explorer/);
  assert.equal((await verifyLateAssessment(f.workRoot, target, f.repository)).patchDigest, patchDigest);
  emit("reassessment/", [...role("explorer"), ...role("reviewer", `APPROVE ${"b".repeat(64)}`)], "noop");
  await assert.rejects(check(), /not approved/);
  emit("reassessment/", [...role("explorer"), ...role("reviewer")], "noop");
  assert.equal(await check(), patchDigest);
  original(`REVISE ${patchDigest}`);
  await assert.rejects(check(), /blocked/);
});

test("a timed-out author preview can be corrected in isolation; only the exact red version is frozen", (t) => {
  const f = fixture(t);
  const spec = "tests/e2e/frame.spec.ts";
  const existing = f.prepare("original", "test-author", ["tests/e2e/carried.spec.ts"]);
  f.write(existing.directory, "tests/e2e/carried.spec.ts", "// carried regression\n");
  f.integrate("original");
  const author = f.prepare("frame", "test-author", [spec]);
  f.write(f.repository, "node_modules/fixture", "locked");
  f.write(f.workRoot, "probe.cjs", `
    const fs = require("node:fs");
    const rootDir = require("node:path").resolve("tests/e2e");
    const text = fs.readFileSync("${spec}", "utf8");
    const failed = { status: "failed", error: { message: "AssertionError: still open" } };
    const result = text.includes("goBack") ? { status: "timedOut" } : text.includes("passes") ? { status: "passed" } : failed;
    const specs = [
      { title: "Carried", file: "carried.spec.ts", tests: [{ expectedStatus: "passed", status: "unexpected", results: [failed] }] },
      { title: "Back", file: "frame.spec.ts", tests: [{ expectedStatus: "passed", status: result.status === "passed" ? "expected" : "unexpected", results: [result] }] }
    ];
    fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_NAME, JSON.stringify({ config: { rootDir }, suites: [{ specs }], errors: [] }));
    process.exitCode = 1;
  `);
  const integrate = () => integrateWorkspace(f.repository, f.workRoot, "frame", true);
  const initial = f.git("write-tree");
  f.write(author.directory, spec, "await page.goBack();\n");
  assert.match(check(f, "author", "frame").stderr, /timedOut/);
  assert.throws(integrate, /check author/);
  assert.equal(f.git("write-tree"), initial);
  f.write(author.directory, spec, "// passes on unfixed source\n");
  assert.match(check(f, "author", "frame").stderr, /No failing assertion.*frame\.spec\.ts/);
  assert.throws(integrate, /check author/);
  const fixed = "await page.evaluate(() => history.back());\n";
  f.write(author.directory, spec, fixed);
  const red = check(f, "author", "frame");
  assert.equal(red.status, 1);
  assert.ok(red.stdout, red.stderr);
  assert.equal(JSON.parse(red.stdout).failingAssertions, 2);
  f.write(author.directory, spec, "// edited after preview\n");
  assert.throws(integrate, /check author/);
  f.write(author.directory, spec, fixed);
  assert.deepEqual(integrate().integrated, [spec]);
  assert.throws(() => f.prepare("another", "test-author", [spec]), /frozen/);
});

test("a late baseline runs all frozen specs and helpers on original source without disturbing the integrated checkout", (t) => {
  const f = fixture(t);
  const specs = ["tests/e2e/first.spec.ts", "tests/e2e/late.spec.ts"];
  const helper = "tests/e2e/support/fixture.ts";
  const first = f.prepare("first", "test-author", [specs[0], helper]);
  f.write(first.directory, specs[0], "// first\n");
  f.write(first.directory, helper, "// fixture\n");
  f.integrate("first");
  const builder = f.prepare("fix", "builder", ["src/one.ts"]);
  f.write(builder.directory, "src/one.ts", "export const one = 10;\n");
  f.integrate("fix");
  const late = f.prepare("late", "test-author", [specs[1]]);
  f.write(late.directory, specs[1], "// late\n");
  f.integrate("late");
  f.write(f.repository, "node_modules/staged.txt", "locked");
  f.write(f.workRoot, "probe.cjs", `
    const fs = require("node:fs");
    const assert = require("node:assert/strict");
    const read = file => fs.readFileSync(file, "utf8").trim();
    assert.equal(read("node_modules/staged.txt"), "locked");
    assert.equal(read("${helper}"), "// fixture");
    const red = read("src/one.ts") === "export const one = 1;";
    const specs = ["first", "late"].map(title => {
      const file = title + ".spec.ts";
      assert.equal(read("tests/e2e/" + file), "// " + title);
      const result = red ? { status: "failed", error: { message: "AssertionError: one" } } : { status: "passed" };
      return { file, title, tests: [{ expectedStatus: "passed", status: red ? "unexpected" : "expected", results: [result] }] };
    });
    const report = { config: { rootDir: require("node:path").resolve("tests/e2e") }, suites: [{ specs }], errors: [] };
    fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_NAME, JSON.stringify(report));
    process.exitCode = red ? 1 : 0;
  `);
  const before = () => [f.git("write-tree"), f.git("diff", "HEAD"), f.git("worktree", "list", "--porcelain")];
  const original = before();
  const red = check(f, "baseline", ...specs);
  assert.equal(red.status, 1);
  assert.ok(red.stdout, red.stderr);
  assert.equal(JSON.parse(red.stdout).failingAssertions, 2);
  const green = check(f, "candidate", ...specs);
  assert.equal(green.status, 0, green.stderr);
  assert.equal(JSON.parse(green.stdout).regressionTests, 2);
  assert.match(check(f, "baseline", "tests/e2e/existing.spec.ts").stderr, /accepted regression/i);
  unlinkSync(path.join(f.workRoot, "probe.cjs"));
  assert.match(check(f, "baseline", ...specs).stderr, /No focused report/);
  assert.deepEqual(before(), original, "success and infrastructure failure both release the temporary worktree");
  f.write(f.repository, helper, "// modified\n");
  assert.match(check(f, "baseline", ...specs).stderr, /Accepted regression was changed/);
});

test("isolated writers integrate disjoint changes without losing frozen regressions", (t) => {
  const f = fixture(t);
  const author = f.prepare("regression", "test-author", ["tests/e2e/regression.spec.ts"]);
  f.write(author.directory, "tests/e2e/regression.spec.ts", "// independently authored regression\n");
  f.integrate("regression");
  const one = f.prepare("one", "builder", ["src/one.ts"]);
  const two = f.prepare("two", "builder", ["src/two.ts"]);
  f.write(one.directory, "src/one.ts", "export const one = 10;\n");
  f.write(two.directory, "src/two.ts", "export const two = 20;\n");
  assert.equal(readFileSync(path.join(f.repository, "src", "one.ts"), "utf8"), "export const one = 1;\n");
  assert.throws(() => createReviewPatch(f.repository, f.workRoot), /every writer/);
  f.integrate("one");
  f.integrate("two");
  const review = createReviewPatch(f.repository, f.workRoot);
  assert.deepEqual(review.changedFiles, ["src/one.ts", "src/two.ts", "tests/e2e/regression.spec.ts"]);
  const patch = readFileSync(review.patchPath, "utf8");
  assert.match(patch, /\+export const one = 10;/);
  assert.match(patch, /\+export const two = 20;/);
  assert.match(patch, /independently authored regression/);
  assert.equal(f.git("diff", "--name-only").trim(), "", "integration stages all accepted changes");
});

test("ownership rejects overlapping writers, existing tests, and scope escapes", (t) => {
  const f = fixture(t);
  f.prepare("one", "builder", ["src/one.ts"]);
  assert.throws(() => f.prepare("collision", "builder", ["src/one.ts"]), /Another active writer/);
  assert.throws(() => f.prepare("case-collision", "builder", ["src/ONE.ts"]), /Another active writer/);
  assert.throws(() => f.prepare("test-edit", "test-author", ["tests/e2e/existing.spec.ts"]), /frozen/);
  assert.throws(() => f.prepare("builder-test", "builder", ["tests/e2e/new.spec.ts"]), /source files/);
  assert.throws(() => f.prepare("generated", "builder", ["src/content/generated/data.json"]), /source files/);
  assert.throws(() => f.prepare("escape", "builder", ["src/../../outside.ts"]), /canonical/);
  assert.throws(() => f.prepare("../escape", "builder", ["src/two.ts"]), /slugs/);
  assert.throws(() => f.prepare("too-many", "builder", Array.from({ length: 24 }, (_, i) => `src/new${i}.ts`)), /24-file/);
});

test("delivery binds the published commit and independent verdict to the actual integrated patch", async (t) => {
  const f = fixture(t);
  const base = f.git("rev-parse", "HEAD").trim();
  const author = f.prepare("regression", "test-author", ["tests/e2e/fix.spec.ts"]);
  f.write(author.directory, "tests/e2e/fix.spec.ts", "// independent regression\n");
  f.integrate("regression");
  const builder = f.prepare("fix", "builder", ["src/one.ts"]);
  f.write(builder.directory, "src/one.ts", "export const one = 2;\n");
  f.integrate("fix");
  const { patchDigest } = createReviewPatch(f.repository, f.workRoot);
  f.git("commit", "-qm", "Fixture fix\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  const head = f.git("rev-parse", "HEAD").trim();
  const target = { base, head, number: 38 };
  const repo = "sidagarwal-labs/portfolio";
  const url = `https://github.com/${repo}/pull/38`;
  const publication = { type: "create_pull_request", status: "success", url };
  const item = { ...publication, provider: "github", repo, head_repo: repo, number: 38, head_sha: head, commit_sha: head, revision_status: "confirmed" };
  const events = [];
  for (const role of ["factory-test-author", "factory-builder", "factory-reviewer"]) {
    const agentId = `id-${role}`;
    const data = { agentName: role, toolCallId: `call-${role}` };
    events.push({ type: "subagent.started", agentId, data });
    if (role === "factory-reviewer") events.push({ type: "assistant.message", agentId, data: { content: `Review complete\nFACTORY_REVIEW APPROVE ${patchDigest}` } });
    events.push({ type: "subagent.completed", agentId, data });
  }
  events.push({ type: "session.shutdown" });
  const receipt = "safe-outputs-items/safe-output-items.jsonl";
  const execution = "safe-outputs-items/safe-output-executions.jsonl";
  f.write(f.workRoot, "agent/sandbox/agent/logs/copilot-session-state/session/events.jsonl", events.map((e) => JSON.stringify(e)).join("\n"));
  f.write(f.workRoot, receipt, JSON.stringify(item));
  f.write(f.workRoot, execution, JSON.stringify({ ...publication, staged: false }));
  assert.equal(await verifyDeliveryEvidence(f.workRoot, target, f.repository), patchDigest);
  const commit = (message) => f.git("commit", "-qm", `${message}\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`);
  f.git("switch", "-qc", "current-main", base);
  f.write(f.repository, "src/two.ts", "export const two = 22;\n");
  f.git("add", "src/two.ts");
  commit("Unrelated change to main");
  const current = f.git("rev-parse", "HEAD").trim();
  const preview = f.git("commit-tree", `${head}^{tree}`, "-p", base, "-p", head, "-m",
    "Cached test merge\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>").trim();
  f.git("fetch", ".", preview);
  const rebuild = (args) => prepareIntegration({ base: current, head, preview, ...args }, f.repository);
  assert.throws(() => rebuild({ head: current }), /parents/);
  assert.throws(() => rebuild({ preview: current }), /history/);
  const rebuilt = rebuild();
  assert.equal(f.git("rev-parse", "HEAD").trim(), current);
  assert.equal(await verifyDeliveryEvidence(f.workRoot, { ...target, integration: rebuilt }, f.repository), patchDigest);
  assert.throws(() => integrationProof(rebuilt, f.git("rev-parse", `${preview}^{tree}`).trim(), f.repository), /tested tree/);
  f.git("merge", "--no-ff", "--no-commit", head);
  commit("Test exact integration");
  const integration = { base: current, merge: f.git("rev-parse", "HEAD").trim() };
  const tree = f.git("rev-parse", "HEAD^{tree}").trim();
  const entries = ["src/one.ts", "tests/e2e/fix.spec.ts"].map((file) => ({
    path: file, type: "blob", mode: "100644", sha: f.git("rev-parse", `${head}:${file}`).trim()
  }));
  assert.deepEqual(integrationProof(rebuilt, tree, f.repository), { tree, entries, preview, staleBase: base });
  f.git("fetch", ".", integration.merge);
  assert.deepEqual(integrationProof(rebuild(), tree, f.repository), { tree, preview: integration.merge });
  // GitHub refreshed the preview for the same head on a newer main than the one being validated.
  assert.throws(() => rebuild({ base }), (error) => error.baseMoved === true && /Main moved/.test(error.message));
  // The workflow's checkout reports that drift, so the controller can spend its one revalidation.
  const yml = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../.github/workflows/test-portfolio.yml"), "utf8")
    .replaceAll("\r\n", "\n");
  const [, snippet] = /merge=\$\(node --input-type=module -e '\n([\s\S]+?)'\)\n/.exec(yml);
  const evidence = new URL("../factory-delivery-evidence.mjs", import.meta.url).href;
  const checkout = (env) => {
    const output = path.join(f.workRoot, "github-output");
    writeFileSync(output, "");
    const result = spawnSync(process.execPath, ["--input-type=module", "-e",
      snippet.replace("./scripts/factory-delivery-evidence.mjs", evidence)],
    { cwd: f.repository, encoding: "utf8", env: { ...process.env, HEAD_SHA: head, MERGE_SHA: preview, GITHUB_OUTPUT: output, ...env } });
    return { status: result.status, stdout: result.stdout.trim(), output: readFileSync(output, "utf8") };
  };
  assert.deepEqual(checkout({ FACTORY_BASE_SHA: current }), { status: 0, stdout: integration.merge, output: "" });
  const moved = checkout({ FACTORY_BASE_SHA: base });
  assert.deepEqual([moved.status !== 0, moved.output], [true, "moved=true\n"]);
  const unrelated = checkout({ FACTORY_BASE_SHA: current, HEAD_SHA: base });
  assert.deepEqual([unrelated.status !== 0, unrelated.output], [true, ""], "a changed head is not drift");
  assert.equal(await verifyDeliveryEvidence(f.workRoot, { ...target, integration }, f.repository), patchDigest);
  await assert.rejects(verifyDeliveryEvidence(f.workRoot, { ...target, integration: { ...integration, base } }, f.repository), /parents/);
  f.git("switch", "-qc", "changed-integration", current);
  f.git("merge", "--no-ff", "--no-commit", head);
  f.write(f.repository, "src/one.ts", "export const one = 99;\n");
  f.git("add", "src/one.ts");
  commit("Unreviewed merge edit");
  integration.merge = f.git("rev-parse", "HEAD").trim();
  await assert.rejects(verifyDeliveryEvidence(f.workRoot, { ...target, integration }, f.repository), /exact reviewed patch/);
  f.write(f.workRoot, receipt, JSON.stringify({ ...item, head_sha: base }));
  await assert.rejects(verifyDeliveryEvidence(f.workRoot, target, f.repository), /does not match/);
  f.write(f.workRoot, receipt, JSON.stringify(item));
  f.write(f.workRoot, execution, JSON.stringify({ ...publication, staged: true }));
  await assert.rejects(verifyDeliveryEvidence(f.workRoot, target, f.repository), /does not match/);
});

test("inspection checks tracked and new writer changes without staging or integrating them", (t) => {
  const f = fixture(t);
  const writer = f.prepare("probe", "builder", ["src/one.ts", "src/probe.ts"]);
  f.write(writer.directory, "src/one.ts", "export const one = 10;\n");
  f.write(writer.directory, "src/probe.ts", "export const probe = true;\n");
  const inspection = inspectWorkspace(f.repository, f.workRoot, "probe");
  assert.deepEqual(inspection.changedFiles, ["src/one.ts", "src/probe.ts"]);
  assert.equal(f.git("status", "--porcelain"), "", "inspection leaves the shared checkout unchanged");
  assert.equal(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: writer.directory, encoding: "utf8" }), "");
  f.write(writer.directory, "src/unowned.ts", "export const surprise = true;\n");
  assert.throws(() => inspectWorkspace(f.repository, f.workRoot, "probe"), /unowned file/);
});

test("integration refuses unowned changes and never overwrites a changed destination", (t) => {
  const f = fixture(t);
  const builder = f.prepare("one", "builder", ["src/one.ts"]);
  f.write(builder.directory, "src/one.ts", "export const one = 10;\n");
  f.write(builder.directory, "src/unowned.ts", "export const surprise = true;\n");
  assert.throws(() => f.integrate("one"), /unowned file/);
  unlinkSync(path.join(builder.directory, "src", "unowned.ts"));
  f.write(f.repository, "src/one.ts", "export const one = 99;\n");
  assert.throws(() => f.integrate("one"), /Integration conflict/);
  assert.equal(readFileSync(path.join(f.repository, "src", "one.ts"), "utf8"), "export const one = 99;\n");
});

test("test authors receive the unfixed baseline and accepted tests cannot be rewritten", (t) => {
  const f = fixture(t);
  const builder = f.prepare("one", "builder", ["src/one.ts"]);
  f.write(builder.directory, "src/one.ts", "export const one = 10;\n");
  f.integrate("one");
  const author = f.prepare("regression", "test-author", ["tests/e2e/regression.spec.ts"]);
  assert.equal(readFileSync(path.join(author.directory, "src", "one.ts"), "utf8"), "export const one = 1;\n");
  f.write(author.directory, "tests/e2e/regression.spec.ts", "// requirement-based assertion\n");
  f.integrate("regression");
  f.write(f.repository, "tests/e2e/regression.spec.ts", "// weakened assertion\n");
  assert.throws(() => createReviewPatch(f.repository, f.workRoot), /Accepted regression was changed/);
});

test("Reticle workspaces keep Portfolio out, enforce new Vitest files, and bind the staged fork patch to its review", (t) => {
  const f = fixture(t, "reticle");
  const base = f.git("rev-parse", "HEAD").trim();
  const file = "engine/src/question/value.ts";
  const spec = "engine/src/question/value.test.ts";
  assert.throws(() => f.prepare("too-many", "builder", Array.from({ length: 7 }, (_, i) => `core/src/field${i}.ts`)), /6-file/);
  assert.throws(() => f.prepare("wrong-project", "builder", ["src/one.ts"]), /Reticle/);
  assert.throws(() => f.prepare("write-test", "builder", [spec]), /Reticle/);
  assert.throws(() => f.prepare("write-source", "test-author", [file]), /Reticle/);
  const testWriter = f.prepare("test", "test-author", [spec]);
  f.write(testWriter.directory, spec, "// independent test\n");
  f.integrate("test");
  assert.deepEqual(inspectReticle(f.repository, base, true).tests, [spec]);
  assert.throws(() => inspectReticle(f.repository, base), /bounded/);
  const builder = f.prepare("build", "builder", [file]);
  f.write(builder.directory, file, "export const current = true;\n");
  f.integrate("build");
  assert.throws(() => inspectReticle(f.repository, base, true), /only new tests/);
  const { patchDigest } = createReviewPatch(f.repository, f.workRoot);
  assert.equal(inspectReticle(f.repository, base).digest, patchDigest);
  f.write(f.repository, "package.json", "{}\n");
  f.git("add", "package.json");
  assert.throws(() => inspectReticle(f.repository, base), /Unexpected Reticle/);
});

test("Reticle publication reconstructs the exact signed-off artifact without checking out a fork change", (t) => {
  const f = fixture(t, "reticle");
  const pin = f.git("rev-parse", "HEAD").trim();
  const files = [
    [".changes/2271-live.md", "### Added\n\n- Check live values.\n"],
    ["core/src/value.test.ts", "// independent regression\n"],
    ["core/src/value.ts", "export const value = true;\n"]
  ];
  for (const [file, body] of files) f.write(f.repository, file, body);
  f.git("add", ".");
  const { patch, digest } = inspectReticle(f.repository, pin);
  const tree = f.git("write-tree").trim();
  f.write(f.workRoot, "candidate.patch", patch);
  const materialize = (name) => {
    f.git("read-tree", pin);
    return prepareForkFiles(f.repository, pin, f.workRoot, name);
  };
  const name = `reticle-candidate-${digest}-${tree}`;
  assert.throws(() => materialize(name.replace(tree, pin)), /tree/);
  assert.throws(() => materialize(name.replace(digest, "a".repeat(64))), /patch/);
  const received = materialize(name);
  assert.deepEqual(received.map(({ path, content }) => [path, Buffer.from(content, "base64").toString()]), files);
  assert.equal(f.git("rev-parse", "HEAD").trim(), pin);
});

test("a bounded follow-up builder starts from the integrated candidate, not stale source", (t) => {
  const f = fixture(t);
  const first = f.prepare("first", "builder", ["src/one.ts"]);
  f.write(first.directory, "src/one.ts", "export const one = 10;\n");
  f.integrate("first");
  const followup = f.prepare("followup", "builder", ["src/one.ts"]);
  assert.equal(readFileSync(path.join(followup.directory, "src", "one.ts"), "utf8"), "export const one = 10;\n");
  f.write(followup.directory, "src/one.ts", "export const one = 11;\n");
  f.integrate("followup");
  assert.equal(readFileSync(path.join(f.repository, "src", "one.ts"), "utf8"), "export const one = 11;\n");
});

test("a trailing acknowledgement after a single publication is not a second publication or a no-op", async (t) => {
  const f = fixture(t);
  const outcome = (...names) => {
    const events = names.flatMap((name, i) => [
      { type: "tool.execution_start", data: { toolCallId: String(i), toolName: `safeoutputs-${name}` } },
      { type: "tool.execution_complete", data: { toolCallId: String(i), success: true } }
    ]);
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl", events.map((e) => JSON.stringify(e)).join("\n"));
    return terminalOutcome(f.workRoot);
  };
  for (const name of ["create_pull_request", "create_issue"]) {
    assert.equal(await outcome("upload_artifact", name, "noop"), name);
    await assert.rejects(outcome(name, "report_incomplete"), /Ambiguous/);
    await assert.rejects(outcome(name, "create_issue"), /Ambiguous/);
  }
  assert.equal(await outcome("noop"), "noop");
});

function preparedCandidate(t) {
  const f = fixture(t);
  const base = f.git("rev-parse", "HEAD").trim();
  const spec = "tests/e2e/phone.spec.ts";
  const files = [spec, "tests/e2e/helper.ts"];
  const author = f.prepare("tests", "test-author", files);
  for (const file of files) f.write(author.directory, file, "// frozen\n");
  f.integrate("tests");
  const builder = f.prepare("code", "builder", ["src/one.ts"]);
  f.write(builder.directory, "src/one.ts", "export const one = 4;\n");
  f.integrate("code");
  const review = createReviewPatch(f.repository, f.workRoot);
  cleanupWorkspaces(f.repository, f.workRoot);
  unlinkSync(path.join(f.workRoot, "review.patch"));
  return { f, base, spec, review, digest: review.patchDigest };
}

test("interrupted work before review is recoverable only as an unreviewed, scoped patch", async (t) => {
  const { f, base, review, digest } = preparedCandidate(t);
  const destination = path.join(f.workRoot, "supervised");
  const options = { root: f.workRoot, workRoot: f.workRoot, base, source: 555, destination, checkout: f.repository };
  const save = (change) => checkpointUnreviewed({ ...options, ...change });
  const specialist = (role, id = role, message = "") => {
    const data = { agentName: `factory-${role}`, toolCallId: id };
    return [
      { type: "subagent.started", agentId: id, data },
      { type: "assistant.message", agentId: id, data: { content: message } },
      { type: "subagent.completed", agentId: id, data }
    ];
  };
  const writers = [...specialist("test-author"), ...specialist("builder")];
  const preparation = [
    { type: "tool.execution_start", data: { toolName: "bash", toolCallId: "prep", arguments: { command: "npm run factory:workspace -- review" } } },
    { type: "tool.execution_complete", data: { toolCallId: "prep", success: true, result: { content: `npm output\n${JSON.stringify(review)}\n` } } }
  ];
  const emit = (events, outcome = "report_incomplete") => {
    const records = !outcome ? [...events, { type: "abort" }] : [...events,
      { type: "tool.execution_start", data: { toolName: `safeoutputs-${outcome}`, toolCallId: "done" } },
      { type: "tool.execution_complete", data: { toolCallId: "done", success: true } }, { type: "session.shutdown" }];
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl", records.map((r) => JSON.stringify(r)).join("\n"));
  };
  for (const name of ["noop", "create_pull_request", "create_issue"]) {
    emit([...writers, ...preparation], name);
    assert.equal(await save(), null);
  }
  for (const verdict of ["REVISE", "BLOCKED", "APPROVE"]) {
    emit([...writers, ...preparation, ...specialist("reviewer", "read", `FACTORY_REVIEW ${verdict} ${digest}`)]);
    assert.equal(await save(), null);
  }
  emit([...specialist("builder"), ...preparation]);
  assert.equal(await save(), null, "an independent author must finish");
  emit([...writers, ...preparation, specialist("reviewer")[0]], null);
  assert.equal(await save(), null, "a started reviewer who never finished is not a missing review");
  emit([...writers, ...preparation, ...specialist("builder", "late")]);
  assert.equal(await save(), null, "a stale preparation is not the final candidate");
  emit([...writers, ...preparation], null);
  assert.equal(await save({ destination: path.join(f.workRoot, "aborted") }), `factory-unreviewed-${digest}`);
  emit([...writers, ...preparation]);
  assert.equal(await checkpointApproved(options), null);
  await assert.rejects(save({ bounds: { scope: "factory" } }), /contract/);
  assert.equal(await save(), `factory-unreviewed-${digest}`);
  const receipt = JSON.parse(readFileSync(path.join(destination, "receipt.json")));
  assert.equal(receipt.verdict, "UNREVIEWED");
  assert.equal(receipt.pending, false);
  assert.equal(receipt.source, 555);
  assert.equal(receipt.base, base);
  assert.equal(receipt.digest, digest);
  assert.equal(receipt.tree, f.git("write-tree").trim());
  assert.deepEqual(receipt.frozen.map(({ file }) => file), ["tests/e2e/helper.ts", "tests/e2e/phone.spec.ts"]);
  const inspect = () => inspectHandoff(destination, { source: 555, base, digest }, f.repository);
  const report = await inspect();
  assert.equal(report.verdict, "UNREVIEWED");
  assert.deepEqual(report.regressions, ["tests/e2e/phone.spec.ts"]);
  assert.deepEqual(report.frozen, receipt.frozen);
  await assert.rejects(verifyCheckpoint(destination, { source: 555, base, digest }, f.repository), /verdict/);
  f.write(destination, "receipt.json", JSON.stringify({ ...receipt, pending: true }));
  await assert.rejects(inspect(), /Not an unreviewed handoff/);
  f.write(destination, "receipt.json", JSON.stringify({ ...receipt, frozen: receipt.frozen.slice(1) }));
  await assert.rejects(inspect(), /frozen tests changed/);
  f.write(f.workRoot, `review-${digest}.patch`, "substitution");
  await assert.rejects(save(), /digest mismatch/);
});

test("only a deliberate first discovery handoff carries exact frozen tests and a next step, never approval", async (t) => {
  const { f, base, spec, review, digest } = preparedCandidate(t);
  const previous = process.env.FACTORY_CONTINUATIONS;
  process.env.FACTORY_CONTINUATIONS = "true";
  t.after(() => {
    if (previous === undefined) delete process.env.FACTORY_CONTINUATIONS;
    else process.env.FACTORY_CONTINUATIONS = previous;
  });
  const evidence = "sandbox/agent/logs/copilot-session-state/run/events.jsonl";
  const target = { source: 555, base, digest };
  const next = "Reproduce a second keyboard activation after restoring the window.";
  const rows = [];
  for (const role of ["explorer", "test-author", "builder"]) {
    const data = { agentName: `factory-${role}`, toolCallId: role };
    rows.push({ type: "subagent.started", data, agentId: role });
    if (role === "explorer") rows.push({ type: "assistant.message", agentId: role,
      data: { content: "Find: phone\nContribution: unclear\nDestination: link" } });
    rows.push({ type: "subagent.completed", data, agentId: role });
  }
  rows.push({ type: "tool.execution_start", data: { toolName: "bash", toolCallId: "prep", arguments: { command: "npm run factory:workspace -- review" } } },
    { type: "tool.execution_complete", data: { toolCallId: "prep", success: true, result: { content: JSON.stringify(review) } } },
    { type: "tool.execution_start", data: { toolName: "safeoutputs-report_incomplete", toolCallId: "stop",
      arguments: { reason: `Factory continuation: ${digest} ${next}` } } },
    { type: "tool.execution_complete", data: { toolCallId: "stop", success: true } }, { type: "session.shutdown" });
  const logs = rows.map((row) => JSON.stringify(row)).join("\n");
  f.write(f.workRoot, evidence, logs);
  const destination = path.join(f.workRoot, "deliberate");
  const options = { ...target, root: f.workRoot, workRoot: f.workRoot, destination, checkout: f.repository };
  assert.equal(await checkpointUnreviewed(options), `factory-continuation-${digest}`);
  f.write(destination, `agent/${evidence}`, logs);
  const result = await verifyContinuation(destination, target, f.repository);
  assert.equal(result.next, next);
  assert.deepEqual(result.patch.regressionFiles, [spec]);
  await assert.rejects(verifyCheckpoint(destination, target, f.repository), /verdict/);
  f.write(destination, `agent/${evidence}`, logs.replace("Factory continuation:", "Other:"));
  await assert.rejects(verifyContinuation(destination, target, f.repository), /next step/);
  assert.equal(await checkpointUnreviewed({ ...options, repair: "previous", destination: path.join(f.workRoot, "return") }),
    `factory-unreviewed-${digest}`);
});

test("an approval followed by report_incomplete is independently recoverable without a terminal publish call", async (t) => {
  const { f, base, spec, digest } = preparedCandidate(t);
  const events = [];
  for (const role of ["explorer", "test-author", "builder", "reviewer"]) {
    const data = { agentName: `factory-${role}`, toolCallId: role };
    events.push({ type: "subagent.started", agentId: role, data });
    if (role === "explorer" || role === "reviewer") events.push({ type: "assistant.message", agentId: role, data: {
      content: role === "explorer" ? "Find: phone\nContribution: hidden\nDestination: reachable" : `FACTORY_REVIEW APPROVE ${digest}`
    } });
    events.push({ type: "subagent.completed", agentId: role, data });
  }
  events.push({ type: "tool.execution_start", data: { toolName: "safeoutputs-report_incomplete", toolCallId: "done" } },
    { type: "tool.execution_complete", data: { toolCallId: "done", success: true } }, { type: "abort" });
  const destination = path.join(f.workRoot, "approved");
  const evidence = "sandbox/agent/logs/copilot-session-state/run/events.jsonl";
  const logs = events.map((entry) => JSON.stringify(entry)).join("\n");
  f.write(f.workRoot, evidence, logs);
  const identity = { source: 555, base, digest };
  assert.equal(await checkpointApproved({ ...identity, root: f.workRoot, workRoot: f.workRoot, destination, checkout: f.repository }),
    `factory-pending-${digest}`);
  f.write(destination, `agent/${evidence}`, logs);
  const check = (change) => verifyCheckpoint(destination, { ...identity, ...change }, f.repository);
  const patch = await check();
  assert.deepEqual(patch.regressionFiles, [spec]);
  assert.equal(patch.tree, f.git("write-tree").trim());
  f.write(f.repository, "src/two.ts", "export const two = 22;\n");
  f.git("commit", "-qm", "Advance main independently\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>", "--", "src/two.ts");
  const moved = await check({ current: f.git("rev-parse", "HEAD").trim() });
  assert.notEqual(moved.tree, patch.tree);
  assert.equal(moved.tree, f.git("write-tree").trim(), "keep both the reviewed changes and new main files");
  assert.equal(moved.patchDigest, digest);
  await assert.rejects(check({ source: 556 }), /identity/);
  await assert.rejects(check({ bounds: { scope: "robotics" } }), /contract/);
  f.write(destination, `agent/${evidence}`, logs.replace("APPROVE", "REVISE"));
  await assert.rejects(check(), /blocked/);
  f.write(destination, `agent/${evidence}`, logs);
  const receipt = JSON.parse(readFileSync(path.join(destination, "receipt.json")));
  assert.equal(receipt.frozen.length, 2);
  receipt.frozen.pop();
  f.write(destination, "receipt.json", JSON.stringify(receipt));
  await assert.rejects(check(), /frozen/);
});

test("the reporter host enforces the six-file and 64 KiB limits even for a patch prepared outside the workspace", (t) => {
  const f = fixture(t, "reporter");
  const base = f.git("rev-parse", "HEAD").trim();
  const script = "scripts/factory-research.mjs";
  const specs = Array.from({ length: 5 }, (_, i) => `tests/e2e/factory-research-case${i}.spec.ts`);
  const tests = ["scripts/test/factory-research-wait.test.mjs", ...specs];
  f.prepare("builder", "builder", [script]);
  assert.throws(() => f.prepare("author", "test-author", tests), /6-file/);
  const file = path.join(f.workRoot, "supplied.patch");
  const makePatch = (size) => {
    f.write(f.repository, script, `export const message = '${"x".repeat(size)}';\n`);
    f.git("add", "--all");
    const data = f.git("diff", "--cached", "--binary", "--full-index", "--no-renames", base, "--");
    writeFileSync(file, data);
    return { repository: f.repository, base, file, digest: createHash("sha256").update(data).digest("hex") };
  };
  for (const name of tests.slice(0, -1)) f.write(f.repository, name, "// test\n");
  const padding = 64 * 1024 - inspectReporterPatch(makePatch(0)).patchBytes;
  const exact = inspectReporterPatch(makePatch(padding));
  assert.equal(exact.changedFiles.length, 6);
  assert.equal(exact.patchBytes, 65536);
  assert.throws(() => inspectReporterPatch(makePatch(padding + 1)), /Invalid repair patch|maximum is 65536/);
  f.write(f.repository, specs.at(-1), "// additional test\n");
  assert.throws(() => inspectReporterPatch(makePatch(0)), /maximum is 6\./);
});

test("maintenance is isolated from products and permissions; only a reviewed patch can pass real red/green evaluation", async (t) => {
  const f = fixture(t, "maintenance");
  const base = f.git("rev-parse", "HEAD").trim();
  const spec = "scripts/test/factory-maintenance-missed.test.mjs";
  const file = "scripts/factory-flow.mjs";
  for (const path of ["src/one.ts", ".github/workflows/factory-cycle.yml", "scripts/factory-delivery.mjs", spec]) {
    assert.throws(() => f.prepare("bad", "builder", [path]), /scope/);
  }
  assert.throws(() => f.prepare("bad", "test-author", ["tests/e2e/extra.spec.ts"]), /scope/);
  const testFile = f.prepare("proof", "test-author", [spec]);
  f.write(testFile.directory, spec, `import { test } from "node:test";
    import assert from "node:assert/strict";
    import { state } from "../factory-flow.mjs";
    test("classify", () => assert.equal(state, "held"));`);
  f.integrate("proof");
  const source = f.prepare("fix", "builder", [file]);
  f.write(source.directory, file, "export const state = 'held';\n");
  f.integrate("fix");
  const { patchDigest: digest, patchPath } = createReviewPatch(f.repository, f.workRoot);
  const args = { repository: f.repository, base, file: patchPath, digest };
  assert.throws(() => inspectReturnPatch(args), /cannot modify/);
  assert.throws(() => inspectReporterPatch(args), /scope/);
  const patch = inspectMaintenancePatch(args);
  const records = [];
  const event = (role) => {
    const data = { agentName: `factory-${role}`, toolCallId: role };
    records.push({ type: "subagent.started", agentId: role, data });
    if (role === "reviewer") records.push({ type: "assistant.message", agentId: role, data: { content: `FACTORY_REVIEW APPROVE ${digest}` } });
    records.push({ type: "subagent.completed", agentId: role, data });
    const noop = { toolName: "safeoutputs-noop", toolCallId: "end", success: true };
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl", [...records,
      { type: "tool.execution_start", data: noop }, { type: "tool.execution_complete", data: noop },
      { type: "session.shutdown" }].map((entry) => JSON.stringify(entry)).join("\n"));
  };
  const options = { root: f.workRoot, workRoot: f.workRoot, source: 99, base, checkout: f.repository,
    destination: path.join(f.workRoot, "staged"), key: "slow-1" };
  event("test-author");
  event("builder");
  await assert.rejects(stageMaintenance(options), /approval/);
  event("reviewer");
  assert.equal(await stageMaintenance(options), `factory-maintenance-${digest}`);
  f.git("restore", "--source=HEAD", "--worktree", "--staged", "--", ...patch.changedFiles);
  f.write(f.workRoot, "maintenance-check.json", JSON.stringify(patch));
  const env = { ...process.env, RUNNER_TEMP: f.workRoot };
  delete env.NODE_TEST_CONTEXT;
  const check = () => spawnSync(process.execPath, [fileURLToPath(new URL("../factory-maintenance-check.mjs", import.meta.url))],
    { cwd: f.repository, encoding: "utf8", env });
  const result = check();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.git("write-tree").trim(), patch.tree);
  assert.notEqual(check().status, 0, "already green source is not a valid baseline");
});

test("a maintenance reviewer may accept additional independent coverage, never changed source or rewritten tests without a builder", async (t) => {
  const f = fixture(t, "maintenance");
  const base = f.git("rev-parse", "HEAD").trim();
  const script = "scripts/factory-flow.mjs";
  const spec = "scripts/test/factory-maintenance-a.test.mjs";
  const extra = "scripts/test/factory-maintenance-b.test.mjs";
  const write = (id, role, file, text) => {
    const writer = f.prepare(id, role, [file]);
    f.write(writer.directory, file, text);
    f.integrate(id);
  };
  write("author", "test-author", spec, "// regression\n");
  write("worker", "builder", script, "export const state = 'held';\n");
  const initial = createReviewPatch(f.repository, f.workRoot).patchDigest;
  write("boundary", "test-author", extra, "// regression boundary\n");
  const amended = createReviewPatch(f.repository, f.workRoot).patchDigest;
  const stage = (digest, withAuthor = true) => {
    const events = [];
    const result = (role, content) => {
      const agentId = `worker-${events.length}`;
      const data = { agentName: `factory-${role}`, toolCallId: agentId };
      events.push({ type: "subagent.started", data, agentId });
      if (content) events.push({ type: "assistant.message", agentId, data: { content } });
      events.push({ type: "subagent.completed", data, agentId });
    };
    result("test-author");
    result("builder");
    result("reviewer", `FACTORY_REVIEW REVISE ${initial}`);
    if (withAuthor) result("test-author");
    result("reviewer", `FACTORY_REVIEW APPROVE ${digest}`);
    const data = { toolName: "safeoutputs-noop", toolCallId: "end", success: true };
    events.push({ type: "tool.execution_start", data }, { type: "tool.execution_complete", data }, { type: "session.shutdown" });
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl", events.map((e) => JSON.stringify(e)).join("\n"));
    return stageMaintenance({ root: f.workRoot, workRoot: f.workRoot, source: 101, base,
      checkout: f.repository, key: "handoff-99", destination: path.join(f.workRoot, digest) });
  };
  await assert.rejects(stage(initial), /blocked/);
  await assert.rejects(stage(amended, false), /Incomplete/);
  assert.equal(await stage(amended), `factory-maintenance-${amended}`);
  const tamper = (file) => {
    f.write(f.repository, file, "// changed\n");
    f.git("add", file);
    const patch = f.git("diff", "--binary", "--full-index", "--no-renames", base, "--");
    const digest = createHash("sha256").update(patch).digest("hex");
    f.write(f.workRoot, `review-${digest}.patch`, patch);
    return stage(digest);
  };
  await assert.rejects(tamper(spec), /Incomplete/);
  f.write(f.repository, spec, "// regression\n");
  f.git("add", spec);
  await assert.rejects(tamper(script), /Incomplete/);
});

test("a reporter team can stage its exact reviewed proposal, never publish it or modify other automation", async (t) => {
  const f = fixture(t, "reporter");
  const base = f.git("rev-parse", "HEAD").trim();
  const script = "scripts/factory-research.mjs";
  const tests = ["scripts/test/factory-research-wait.test.mjs", "tests/e2e/factory-research-wait.spec.ts"];
  assert.throws(() => f.prepare("scheduler", "builder", ["scripts/factory-cycle.mjs"]), /scope/);
  assert.throws(() => f.prepare("unrelated", "builder", ["src/one.ts"]), /scope/);
  assert.throws(() => f.prepare("edit", "test-author", ["scripts/test/factory-research-old.test.mjs"]), /frozen/);
  assert.throws(() => f.prepare("unauthorized", "builder", tests), /scope/);
  const author = f.prepare("author", "test-author", tests);
  for (const file of tests) f.write(author.directory, file, "// regression\n");
  f.integrate("author");
  const builder = f.prepare("code", "builder", [script]);
  f.write(builder.directory, script, "export const phase = 'observed';\n");
  f.integrate("code");
  const { patchDigest: digest, patchPath: file } = createReviewPatch(f.repository, f.workRoot);
  const args = { repository: f.repository, base, file, digest };
  assert.throws(() => inspectReturnPatch(args), /cannot modify/);
  assert.equal(inspectReporterPatch(args).tree, f.git("write-tree").trim());
  const dest = path.join(f.workRoot, "supervised");
  const options = { root: f.workRoot, workRoot: f.workRoot, source: 42, base, checkout: f.repository,
    order: `209-factory-${"a".repeat(64)}`, destination: dest, bounds: { scope: "factory" } };
  const events = [];
  const record = (role) => {
    const data = { agentName: `factory-${role}`, toolCallId: role };
    events.push({ type: "subagent.started", agentId: role, data });
    if (role === "reviewer") events.push({ type: "assistant.message", agentId: role, data: { content: `FACTORY_REVIEW APPROVE ${digest}` } });
    events.push({ type: "subagent.completed", agentId: role, data });
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl",
      [...events, { type: "session.shutdown" }].map((entry) => JSON.stringify(entry)).join("\n"));
  };
  record("test-author");
  record("builder");
  assert.equal(await stageProposal(options), null);
  record("reviewer");
  await assert.rejects(stageProposal({ ...options, order: "" }), /order/);
  assert.equal(await stageProposal(options), `factory-supervised-${digest}`);
  const receipt = JSON.parse(readFileSync(path.join(dest, "receipt.json")));
  assert.equal(receipt.supervised, true);
  assert.equal(receipt.pending, false);
  assert.deepEqual(receipt.frozen.map(({ file }) => file), tests);
  await assert.rejects(verifyCheckpoint(dest, { source: 42, base, digest, order: options.order }, f.repository), /cannot modify/);
  f.write(f.repository, tests[0], "// tampered\n");
  assert.throws(() => createReviewPatch(f.repository, f.workRoot), /Accepted regression was changed/);
});

test("a watchdog after REVISE preserves the rejected candidate, not a stale verdict, and restores frozen tests on the next run", async (t) => {
  const first = fixture(t);
  const base = first.git("rev-parse", "HEAD").trim();
  const spec = "tests/e2e/return.spec.ts";
  const helper = "tests/e2e/helper.ts";
  const author = first.prepare("test", "test-author", [spec, helper]);
  first.write(author.directory, spec, "// original regression\n");
  first.write(author.directory, helper, "// helper\n");
  first.integrate("test");
  const original = first.prepare("original", "builder", ["src/one.ts"]);
  first.write(original.directory, "src/one.ts", "export const one = 2;\n");
  first.integrate("original");
  const { patchDigest: digest } = createReviewPatch(first.repository, first.workRoot);
  const next = fixture(t);
  const file = path.join(next.workRoot, "candidate.patch");
  const save = () => checkpointReturn({ root: first.workRoot, workRoot: first.workRoot, base, destination: file, repository: first.repository });
  first.write(first.workRoot, "agent_output.json", JSON.stringify({ items: [{ type: "report_incomplete" }], collectorFailureCause: "missing_terminal_safe_output" }));
  const events = (reviewed) => {
    const records = [];
    for (const role of ["factory-test-author", "factory-builder", "factory-reviewer"]) {
      const data = { agentName: role, toolCallId: role };
      records.push({ type: "subagent.started", agentId: role, data });
      if (role === "factory-reviewer") records.push({ type: "assistant.message", agentId: role, data: { content: `Counterexample\nFACTORY_REVIEW REVISE ${reviewed}` } });
      records.push({ type: "subagent.completed", agentId: role, data });
    }
    records.push({ type: "abort" }, { type: "session.shutdown" });
    first.write(first.workRoot, "sandbox/agent/logs/copilot-session-state/run/events.jsonl", records.map((r) => JSON.stringify(r)).join("\n"));
  };
  events("f".repeat(64));
  assert.equal(await save(), null);
  events(digest);
  assert.equal(await save(), `factory-return-revise-${digest}`);
  const stream = "sandbox/agent/logs/copilot-session-state/run/events.jsonl";
  const child = { agentName: "factory-test-author", toolCallId: "more" };
  first.write(first.workRoot, stream, [
    readFileSync(path.join(first.workRoot, stream), "utf8").split("\n").slice(0, -2).join("\n"),
    JSON.stringify({ type: "subagent.started", agentId: "extra", data: child }),
    JSON.stringify({ type: "subagent.completed", agentId: "extra", data: child }),
    JSON.stringify({ type: "session.shutdown" })
  ].join("\n"));
  first.write(first.workRoot, "agent_output.json", JSON.stringify({ items: [{ type: "create_issue", body: `Factory return: revise ${digest}` }] }));
  first.write(first.workRoot, "review.patch", "Unreviewed test changes\n");
  const sealed = path.join(next.workRoot, "retained.patch");
  assert.equal(await checkpointReturn({ root: first.workRoot, workRoot: first.workRoot, base, destination: sealed, repository: first.repository }),
    `factory-return-revise-${digest}`);
  assert.deepEqual(readFileSync(sealed), readFileSync(file));
  const nextBase = next.git("rev-parse", "HEAD").trim();
  const inspect = (expected) => inspectReturnPatch({ repository: next.repository, base: nextBase, file, digest: expected });
  assert.throws(() => inspect("a".repeat(64)), /digest mismatch/);
  const prior = inspect(digest);
  assert.equal(next.git("status", "--porcelain"), "", "host inspection never checks out the proposal");
  next.write(next.workRoot, "repair.json", JSON.stringify({ base: nextBase, digest }));
  assert.deepEqual(resumeWorkspace(next.repository, next.workRoot).regressionFiles, [spec]);
  assert.throws(() => resumeWorkspace(next.repository, next.workRoot), /only once/);
  assert.throws(() => createReviewPatch(next.repository, next.workRoot), /changed source/);
  assert.throws(() => next.prepare("rewrite", "test-author", [helper]), /frozen/);
  const followup = next.prepare("return", "builder", ["src/one.ts"]);
  assert.equal(readFileSync(path.join(followup.directory, "src/one.ts"), "utf8"), "export const one = 2;\n");
  const boundary = next.prepare("boundary", "test-author", ["tests/e2e/boundary.spec.ts"]);
  assert.equal(readFileSync(path.join(boundary.directory, "src/one.ts"), "utf8"), "export const one = 1;\n");
  next.write(boundary.directory, "tests/e2e/boundary.spec.ts", "// independent boundary\n");
  next.integrate("boundary");
  next.write(followup.directory, "src/one.ts", "export const one = 3;\n");
  next.integrate("return");
  const amended = createReviewPatch(next.repository, next.workRoot).patchDigest;
  assert.notEqual(amended, digest);
  verifyReplacement(next.repository, prior.tree, next.git("write-tree").trim());
  const further = path.join(next.workRoot, "next-rejection.patch");
  const retain = () => checkpointReturn({ root: first.workRoot, workRoot: next.workRoot, base: nextBase,
    destination: further, repository: next.repository, repair: { base: nextBase, digest, reason: "revise" } });
  events(amended);
  const reviewLog = readFileSync(path.join(first.workRoot, stream), "utf8");
  first.write(first.workRoot, stream, [
    reviewLog.split("\n").slice(0, -2).join("\n"),
    JSON.stringify({ type: "subagent.started", agentId: "extra", data: child }),
    JSON.stringify({ type: "subagent.completed", agentId: "extra", data: child }),
    JSON.stringify({ type: "session.shutdown" })
  ].join("\n"));
  assert.equal(await retain(), `factory-return-revise-${amended}`);
  assert.equal(inspectReturnPatch({ repository: next.repository, base: nextBase, file: further, digest: amended }).tree,
    next.git("write-tree").trim());
  const staged = path.join(next.workRoot, "supervised");
  const options = { root: first.workRoot, workRoot: next.workRoot, base: nextBase, source: 990, checkout: next.repository,
    destination: staged, repair: { base: nextBase, number: 216, revision: "a".repeat(40), reason: "supervised", digest } };
  assert.equal(await stageProposal(options), null, "a rejection is not an approval");
  first.write(first.workRoot, stream, reviewLog.replace("REVISE", "APPROVE"));
  await assert.rejects(stageProposal({ ...options, repair: { ...options.repair, digest: amended } }), /digest mismatch/);
  assert.equal(await stageProposal(options), `factory-supervised-${amended}`);
  const receipt = JSON.parse(readFileSync(path.join(staged, "receipt.json")));
  assert.equal(receipt.input, digest);
  assert.equal(receipt.head, options.repair.revision);
  assert.equal(receipt.pending, false);
  assert.equal(receipt.supervised, true);
  events(digest);
  next.write(next.workRoot, `review-${digest}.patch`, readFileSync(file));
  await assert.rejects(retain(), /changed source/);
  next.write(next.repository, helper, "// weakened\n");
  assert.match(check(next, "baseline", spec).stderr, /Accepted regression was changed/);
  assert.throws(() => createReviewPatch(next.repository, next.workRoot), /Accepted regression was changed/);
  next.git("add", helper);
  assert.throws(() => verifyReplacement(next.repository, prior.tree, next.git("write-tree").trim()), /frozen/);
});

test("a reviewed draft return restores the whole staged patch on newer main, never just the last commit", (t) => {
  const f = fixture(t);
  const commit = (message) => {
    f.git("add", ".");
    f.git("commit", "-qm", `${message}\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`);
    return f.git("rev-parse", "HEAD").trim();
  };
  const originalBase = f.git("rev-parse", "HEAD").trim();
  f.write(f.repository, "src/one.ts", "export const one = 3;\n");
  f.write(f.repository, "tests/e2e/first.spec.ts", "// frozen\n");
  const first = commit("Recovered draft");
  f.write(f.repository, "src/one.ts", "export const one = 4;\n");
  f.write(f.repository, "tests/e2e/second.spec.ts", "// new regression\n");
  const revision = commit("Integrated correction");
  f.git("update-ref", "refs/pull/218/head", revision);
  const digest = (base) => inspectFactoryPatch({ repository: f.repository, base, head: revision }).patchDigest;
  f.git("switch", "--detach", originalBase);
  f.write(f.repository, "src/two.ts", "export const two = 22;\n");
  const base = commit("Unrelated update");
  const checkout = path.join(f.workRoot, "shallow");
  f.git("clone", "-q", "--no-local", "--depth=1", f.repository, checkout);
  const cli = new URL("../factory-delivery-evidence.mjs", import.meta.url);
  const run = (stagedDigest) => {
    const repair = { reason: "supervised", number: 218, branch: "topic", revision, base, originalBase, stagedDigest };
    return spawnSync(process.execPath, ["--input-type=module", "-e",
      `import { prepareReturn } from "${cli}"; await prepareReturn(${JSON.stringify(repair)}, ${JSON.stringify(f.workRoot)}, { brief: true });`
    ], { cwd: checkout, encoding: "utf8" });
  };
  assert.match(run().stderr, /rejected proposal changed/);
  assert.match(run(digest(first)).stderr, /complete PR differs/);
  const returned = run(digest(originalBase));
  assert.equal(returned.status, 0, returned.stderr);
  const receipt = JSON.parse(readFileSync(path.join(f.workRoot, "repair.json"), "utf8"));
  assert.equal(receipt.digest, digest(originalBase));
  assert.deepEqual(receipt.regressions, ["tests/e2e/first.spec.ts", "tests/e2e/second.spec.ts"]);
});

test("only the supervisor-pinned, same-author correction of a new timed-out test can be carried forward", async (t) => {
  const { f, base, spec, review, digest } = preparedCandidate(t);
  const inspect = (file, expected) => inspectReturnPatch({ repository: f.repository, base, file, digest: expected });
  const prior = inspect(path.join(f.workRoot, `review-${digest}.patch`), digest);
  const name = "tests/e2e/new.spec.ts";
  const candidate = (command) => {
    f.write(f.repository, name, `${command}; verifyHome();\n`);
    f.write(f.repository, "src/one.ts", "export const one = 5;\n");
    f.git("add", ".");
    const diff = f.git("diff", "--cached", "--binary", "--full-index", "--no-renames", base);
    const revision = createHash("sha256").update(diff).digest("hex");
    f.write(f.workRoot, `${revision}.patch`, diff);
    return inspect(path.join(f.workRoot, `${revision}.patch`), revision);
  };
  const patch = candidate("waitForNavigation()");
  const corrected = candidate("back()");
  const approval = { file: name, revision: patch.patchDigest, digest: corrected.patchDigest };
  const data = { agentName: "factory-test-author", toolCallId: "author" };
  const file = review.patchPath;
  const work = "/tmp/gh-aw/factory-workspaces.abc123";
  const pathInWriter = `${work}/worktrees/author/${name}`;
  const record = ({ writer = "author", error = "timedOut", verdict = "REVISE", suffix = "", exit = 1, resultFile = name } = {}) => {
    const builder = { agentName: "factory-builder", toolCallId: "build" };
    const reviewer = { agentName: "factory-reviewer", toolCallId: "review" };
    const entries = [
      { type: "subagent.started", agentId: "author", data },
      { type: "tool.execution_start", agentId: "author", data: { toolName: "create", toolCallId: "create", arguments: { path: pathInWriter } } },
      { type: "tool.execution_complete", agentId: "author", data: { toolCallId: "create", success: true } },
      { type: "subagent.completed", agentId: "author", data },
      { type: "tool.execution_start", data: { toolName: "bash", toolCallId: "base", arguments: {
        command: `npm run factory:workspace -- check baseline ${spec} ${name}${suffix}`
      } } },
      { type: "tool.execution_complete", data: { toolCallId: "base", success: true, result: {
        structuredContent: { shellId: "14" },
        content: `Error: Test did not pass cleanly: ${name} (${error}, unexpected)\n    at verifyRegressionResults (file:///scripts/factory-quality-gate.mjs:287:3)\n<shellId: 14 completed with exit code ${exit}>`
      } } },
      { type: "tool.execution_start", data: { toolName: "grep", toolCallId: "report", arguments: {
        paths: `${work}/results.json`, output_mode: "content"
      } } },
      { type: "tool.execution_complete", data: { toolCallId: "report", success: true, result: {
        content: `results.json: "message": "Error: page.goBack: Test timeout of 30000ms exceeded. at /tmp/portfolio-regression-test/baseline/${resultFile} (2 match(es)):`
      } } },
      { type: "subagent.started", agentId: "builder", data: builder },
      { type: "tool.execution_start", agentId: writer, data: { toolCallId: "edit", toolName: "edit", arguments: {
        path: pathInWriter, old_str: "waitForNavigation()", new_str: "back()"
      } } },
      { type: "tool.execution_complete", agentId: writer, data: { toolCallId: "edit", success: true } },
      { type: "subagent.completed", agentId: "builder", data: builder },
      { type: "subagent.started", agentId: "reviewer", data: reviewer },
      { type: "assistant.message", agentId: "reviewer", data: { content: `FACTORY_REVIEW ${verdict} ${patch.patchDigest}` } },
      { type: "subagent.completed", agentId: "reviewer", data: reviewer }, { type: "session.shutdown" }
    ];
    f.write(f.workRoot, "sandbox/agent/logs/copilot-session-state/session/events.jsonl", entries.map((e) => JSON.stringify(e)).join("\n"));
  };
  const recover = (change) => recoverProvisionalTest({ base, approval: { ...approval, ...change }, file,
    root: f.workRoot, checkout: f.repository, patch, prior });
  record({ writer: "builder" });
  await assert.rejects(recover(), /independent correction/);
  for (const change of [{ error: "failed" }, { suffix: "; printf example" }, { exit: 0 }, { resultFile: spec }]) {
    record(change);
    await assert.rejects(recover(), /timed-out/);
  }
  record({ verdict: "BLOCKED" });
  await assert.rejects(recover(), /independent rejection/);
  record();
  await assert.rejects(recover({ file: spec }), /new provisional/);
  await assert.rejects(recover({ digest }), /approval/);
  const before = f.git("write-tree");
  assert.equal((await recover()).tree, corrected.tree);
  assert.equal(inspect(file, approval.digest).tree, corrected.tree);
  assert.equal(f.git("write-tree"), before);
});

test("binary and oversized writer patches are rejected before touching the candidate", (t) => {
  const f = fixture(t);
  const writer = f.prepare("one", "builder", ["src/one.ts"]);
  f.write(writer.directory, "src/one.ts", Buffer.from([0, 1, 2]));
  assert.throws(() => f.integrate("one"), /Binary/);
  f.write(writer.directory, "src/one.ts", `${"x".repeat(256 * 1024)}\n`);
  assert.throws(() => f.integrate("one"), /256 KiB/);
  assert.equal(readFileSync(path.join(f.repository, "src", "one.ts"), "utf8"), "export const one = 1;\n");
});

test("cleanup releases only registered worktrees and cannot overwrite existing state", (t) => {
  const f = fixture(t);
  const writer = f.prepare("one", "builder", ["src/one.ts"]);
  f.write(writer.directory, "src/one.ts", "unfinished work\n");
  assert.throws(() => initializeWorkspaces(f.repository, f.workRoot), /already exists/);
  assert.throws(() => cleanupWorkspaces(f.repository, f.workRoot, "unknown"), /Unknown workspace/);
  assert.deepEqual(cleanupWorkspaces(f.repository, f.workRoot, "one").cleaned, ["one"]);
  assert.equal(readFileSync(path.join(f.repository, "src", "one.ts"), "utf8"), "export const one = 1;\n");
  assert.throws(() => f.integrate("one"), /No active workspace/);
});
