import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cleanupWorkspaces, createReviewPatch, initializeWorkspaces, inspectWorkspace, integrateWorkspace, prepareWorkspace } from "../factory-workspace.mjs";
import { verifyDeliveryEvidence } from "../factory-delivery-evidence.mjs";

function fixture(t) {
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
  git("add", ".");
  git("commit", "-qm", "Seed fixture\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  initializeWorkspaces(repository, workRoot);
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
  assert.throws(() => f.prepare("too-many", "builder", Array.from({ length: 7 }, (_, i) => `src/new${i}.ts`)), /6-file/);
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

test("binary and oversized writer patches are rejected before touching the candidate", (t) => {
  const f = fixture(t);
  const writer = f.prepare("one", "builder", ["src/one.ts"]);
  f.write(writer.directory, "src/one.ts", Buffer.from([0, 1, 2]));
  assert.throws(() => f.integrate("one"), /Binary/);
  f.write(writer.directory, "src/one.ts", `${"x".repeat(65536)}\n`);
  assert.throws(() => f.integrate("one"), /64 KiB/);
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
