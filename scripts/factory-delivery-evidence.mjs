import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { lstat, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { createInterface } from "node:readline";
import path from "node:path";
import { repository } from "./factory-dashboard.mjs";
import { compactLimits, inspectFactoryPatch, inspectReturnPatch, portfolioLimits, requireAutomaticScope, verifyRegressionResults, verifyReplacement } from "./factory-quality-gate.mjs";

async function* records(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw new Error("Invalid factory evidence file.");
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new Error("Malformed factory evidence record.");
    }
  }
}

async function publication(root, name) {
  const results = [];
  for await (const item of records(path.join(root, "safe-outputs-items", name))) {
    if (item.type === "create_pull_request") results.push(item);
  }
  if (results.length !== 1 || results[0].status !== "success") throw new Error("No unique successful factory publication.");
  return results[0];
}

export async function session(root) {
  const sessions = path.join(root, "sandbox", "agent", "logs", "copilot-session-state");
  const dirs = (await readdir(sessions, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  if (dirs.length !== 1) throw new Error("Expected a single factory agent session.");
  return records(path.join(sessions, dirs[0].name, "events.jsonl"));
}

// Use specialists' own final messages, never a report copied by the coordinator.
async function* specialistResults(events, prefix = "factory-") {
  const agents = new Map();
  let shutdown = false;
  for await (const { type, data, agentId } of events) {
    if (type === "abort" || type === "subagent.failed") yield { interrupted: true };
    if (type === "session.shutdown") shutdown = true;
    if (type === "subagent.started") {
      if (!agentId || agents.has(agentId) || !data.toolCallId) throw new Error("Ambiguous specialist identity.");
      const name = data.agentName;
      const role = name.startsWith(prefix) ? `factory-${name.slice(prefix.length)}` : null;
      agents.set(agentId, { role, name, call: data.toolCallId });
    }
    const agent = agents.get(agentId);
    if (!agent) continue;
    if (type === "assistant.message" && ["factory-reviewer", "factory-explorer"].includes(agent.role)) agent.message = data.content;
    if (type !== "subagent.completed") continue;
    if (agent.done || agent.name !== data.agentName || agent.call !== data.toolCallId) throw new Error("Mismatched specialist completion.");
    agent.done = true;
    if (agent.role === "factory-reviewer") {
      const verdicts = agent.message?.trim().split(/\r?\n/).filter((line) => line.startsWith("FACTORY_REVIEW ")) ?? [];
      const verdict = /^FACTORY_REVIEW (APPROVE|REVISE|BLOCKED) ([0-9a-f]{64})$/.exec(verdicts[0]);
      if (verdicts.length !== 1 || !verdict || !agent.message.trim().endsWith(verdict[0])) {
        throw new Error("No unambiguous final reviewer verdict.");
      }
      yield { role: agent.role, verdict: verdict[1], digest: verdict[2], message: agent.message };
    } else {
      yield { role: agent.role, message: agent.message };
    }
  }
  if (!shutdown || [...agents.values()].some((agent) => !agent.done)) yield { interrupted: true };
}

export async function verifyVisitorJourney(events) {
  for await (const { role, message } of specialistResults(events)) {
    if (role !== "factory-explorer" || typeof message !== "string") continue;
    const lines = message.split(/\r?\n/).map((line) => line.trim());
    const answered = (label) => lines.some((line) => line.startsWith(label) && line.slice(label.length).trim());
    if (["Find:", "Contribution:", "Destination:"].every(answered)) return;
  }
  throw new Error("Missing first-time visitor journey: the explorer must report Find, Contribution and Destination.");
}

export async function verifySpecialists(events, digest, prefix, requireExplorer = false) {
  const completed = new Set();
  let approved = false;
  for await (const result of specialistResults(events, prefix)) {
    if (result.interrupted) throw new Error("Interrupted specialist session.");
    completed.add(result.role);
    if (result.role === "factory-builder" || result.role === "factory-test-author") approved = false;
    if (result.role !== "factory-reviewer") continue;
    if (result.verdict === "BLOCKED" || (result.digest === digest && result.verdict !== "APPROVE")) {
      throw new Error("Reviewer blocked this revision.");
    }
    if (result.verdict === "REVISE") completed.delete("factory-builder");
    approved = result.digest === digest && completed.has("factory-builder") && completed.has("factory-test-author") &&
      (!requireExplorer || completed.has("factory-explorer"));
  }
  if (!approved) throw new Error("Incomplete independent approval for this exact patch.");
}

export async function rejectedReview(root, digest) {
  let last;
  const writers = new Set();
  for await (const result of specialistResults(await session(root))) {
    if (result.role === "factory-reviewer") last = result;
    if (result.role === "factory-builder" || result.role === "factory-test-author") {
      writers.add(result.role);
      last = undefined;
    }
  }
  if (writers.size === 2 && last?.verdict === "REVISE" && last.digest === digest) return last.message.slice(0, 4000);
  return null;
}

// Retain only a canonical, in-scope diff. Never upload the workspace or a transcript.
export async function checkpointReturn({ root, workRoot, base, destination, repository = process.cwd() }) {
  const output = JSON.parse(await readFile(path.join(root, "agent_output.json"), "utf8"));
  const issues = output.items.filter((item) => item.type === "create_issue");
  const interrupted = output.collectorFailureCause === "missing_terminal_safe_output";
  const marker = issues.length === 1 && /^Factory return: (revise|tests) ([a-f0-9]{64})\s*$/m.exec(issues[0].body);
  if ((!marker && !interrupted) || output.items.some((item) => item.type === "create_pull_request")) return null;
  const file = path.join(workRoot, "review.patch");
  const stat = await lstat(file).catch((error) => {
    if (error.code === "ENOENT" && interrupted) return null;
    throw error;
  });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > portfolioLimits.bytes) throw new Error("Invalid review patch.");
  const bytes = await readFile(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const reason = marker ? marker[1] : "revise";
  if (marker && marker[2] !== digest) throw new Error("Stale return marker.");
  if (reason === "revise" && !await rejectedReview(root, digest)) {
    if (interrupted) return null;
    throw new Error("No matching independent request for revision.");
  }
  const patch = inspectReturnPatch({ repository, base, file, digest });
  if (reason === "tests") {
    await assertionFeedback(path.join(workRoot, "results.json"), patch.regressionFiles, stat.mtimeMs);
  }
  await writeFile(destination, bytes, { flag: "wx" });
  return `factory-return-${reason}-${digest}`;
}

export async function assertionFeedback(file, regressionFiles, after = 0) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 32 * 1024 * 1024 || stat.mtimeMs < after) throw new Error("Invalid or stale assertion evidence.");
  return verifyRegressionResults(JSON.parse(await readFile(file, "utf8")), regressionFiles, { phase: "feedback" });
}

export async function prepareReturn(repair, workRoot, { brief = false, findings } = {}) {
  const { base, reason, source, revision, evaluation, number } = repair;
  const checkout = process.cwd();
  const file = path.join(workRoot, "candidate.patch");
  const download = (run, name, dir) => execFileSync("gh", ["run", "download", String(run), "--repo", repository, "-n", name, "--dir", dir]);
  const git = (...args) => execFileSync("git", args, { cwd: checkout });
  if (brief && git("rev-parse", "HEAD").toString().trim() !== base) throw new Error("The selected repair base moved.");
  let patch;
  if (repair.branch) {
    const originalBase = repair.originalBase ?? base;
    git("fetch", "--no-tags", "--depth=2", "origin", `refs/pull/${number}/head`);
    if (git("rev-parse", "FETCH_HEAD", "FETCH_HEAD^").toString().trim() !== `${revision}\n${originalBase}`) {
      throw new Error("The rejected proposal changed.");
    }
    patch = inspectFactoryPatch({ repository: checkout, base: originalBase, head: revision });
    requireAutomaticScope(patch);
    if (brief || base !== originalBase) {
      await writeFile(file, git("diff", "--binary", "--full-index", "--no-renames", originalBase, revision, "--"), { flag: "wx" });
      if (base !== originalBase) patch = inspectReturnPatch({ repository: checkout, base, file, digest: patch.patchDigest });
    }
  } else {
    download(source, `factory-return-${reason}-${revision}`, workRoot);
    patch = inspectReturnPatch({ repository: checkout, base, file, digest: revision });
  }
  if (brief) {
    const temp = await mkdtemp(path.join(os.tmpdir(), "portfolio-feedback-"));
    try {
      let feedback = findings;
      if (reason === "ci") {
        download(evaluation, "factory-assertions", temp);
        feedback = await assertionFeedback(path.join(temp, "results.json"), patch.regressionFiles);
      } else if (reason === "revise") {
        download(source, "agent", temp);
        feedback = await rejectedReview(temp, revision);
        if (!feedback) throw new Error("Missing original reviewer counterexample.");
      }
      await writeFile(path.join(workRoot, "repair.json"), JSON.stringify({
        reason, number, base, source, evaluation, revision, digest: patch.patchDigest, regressions: patch.regressionFiles, feedback
      }), { flag: "wx" });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  return patch.tree ?? revision;
}

const gitText = (checkout, ...args) => execFileSync("git", args, { cwd: checkout, encoding: "utf8" }).trim();

// Run independently on test and attest. Never check out a candidate on attest.
export function prepareIntegration({ base, head, preview }, checkout = process.cwd()) {
  const git = (...args) => gitText(checkout, ...args);
  const fetched = git("rev-parse", "FETCH_HEAD");
  const [parent, tip, extra] = git("show", "-s", "--format=%P", fetched).split(" ");
  if (tip !== head || extra) throw new Error("Unexpected PR merge parents.");
  if (parent === base) return { base, merge: fetched, preview: fetched };
  if (fetched !== preview || git("merge-base", parent, base) !== parent ||
      git("merge-base", base, head) !== git("show", "-s", "--format=%P", head)) {
    throw new Error("The preview or publication is not on the current main history.");
  }
  const tree = git("merge-tree", "--write-tree", base, head);
  const merge = git("-c", "user.name=Portfolio CI", "-c", "user.email=portfolio-ci@example.invalid",
    "commit-tree", tree, "-p", base, "-p", head, "-m", "Validate current Portfolio integration",
    "-m", "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>");
  return { base, merge, preview, staleBase: parent };
}

export function integrationProof({ base, merge, preview, staleBase }, testedTree, checkout = process.cwd()) {
  const tree = gitText(checkout, "rev-parse", `${merge}^{tree}`);
  if (tree !== testedTree) throw new Error("The independently verified tree differs from the tested tree.");
  if (!staleBase) return { preview, tree };
  // The rebuilt tree exists only locally. Pass the verified blob identifiers,
  // not file contents or a candidate-supplied artifact, to the release job.
  const raw = gitText(checkout, "diff", "--raw", "--no-abbrev", "--no-renames", "-z", base, merge, "--").split("\0");
  const entries = [];
  for (let i = 0; i < raw.length - 1; i += 2) {
    const [before, mode, , sha, status] = raw[i].slice(1).split(" ");
    entries.push({ path: raw[i + 1], type: "blob", mode: status === "D" ? before : mode, sha: status === "D" ? null : sha });
  }
  return { preview, staleBase, tree, entries };
}

export async function verifyDeliveryEvidence(root, { number, head, base, priorTree, integration }, checkout = process.cwd()) {
  const item = await publication(root, "safe-output-items.jsonl");
  const execution = await publication(root, "safe-output-executions.jsonl");
  const url = `https://github.com/${repository}/pull/${number}`;
  if (execution.staged !== false || execution.url !== url || item.url !== url || item.number !== number ||
      item.provider !== "github" || item.repo !== repository || item.head_repo !== repository ||
      item.revision_status !== "confirmed" || item.head_sha !== head || item.commit_sha !== head) {
    throw new Error("Publication evidence does not match this Portfolio revision.");
  }
  const patch = inspectFactoryPatch({ repository: checkout, base, head });
  requireAutomaticScope(patch);
  if (integration) {
    const parents = (commit) => gitText(checkout, "show", "-s", "--format=%P", commit);
    if (parents(head) !== base || parents(integration.merge) !== `${integration.base} ${head}`) {
      throw new Error("Publication or integration parents changed.");
    }
    const merged = inspectFactoryPatch({ repository: checkout, base: integration.base, head: integration.merge });
    if (merged.patchDigest !== patch.patchDigest) throw new Error("The latest merge no longer contains the exact reviewed patch.");
  }
  if (priorTree) verifyReplacement(checkout, priorTree, head);
  const large = patch.changedFiles.length > compactLimits.files || patch.patchBytes > compactLimits.bytes;
  await verifySpecialists(await session(path.join(root, "agent")), patch.patchDigest, "factory-", large);
  return patch.patchDigest;
}
