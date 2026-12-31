import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { createInterface } from "node:readline";
import path from "node:path";
import { repository } from "./factory-dashboard.mjs";
import { inspectFactoryPatch, inspectMaintenancePatch, inspectReporterPatch, inspectReturnPatch, portfolioLimits, requireAutomaticScope, requiresExplorer, verifyContract, verifyRegressionResults, verifyReplacement } from "./factory-quality-gate.mjs";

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

export async function terminalOutcome(root) {
  const calls = new Map();
  const completed = [];
  for await (const { type, data, agentId } of await session(root)) {
    if (agentId) continue;
    if (type === "tool.execution_start" && /^safeoutputs-(noop|report_incomplete|create_pull_request|create_issue)$/.test(data.toolName)) {
      calls.set(data.toolCallId, data.toolName.slice("safeoutputs-".length));
    }
    if (type === "tool.execution_complete" && data.success === true && calls.has(data.toolCallId)) completed.push(calls.get(data.toolCallId));
  }
  // Copilot sometimes acknowledges a single completed write with a trailing noop.
  if (completed.length === 2 && ["create_issue", "create_pull_request"].includes(completed[0]) && completed[1] === "noop") {
    return completed[0];
  }
  if (completed.length > 1) throw new Error("Ambiguous terminal outcome.");
  return completed[0] ?? "unfinished";
}

// Use specialists' own final messages, never a report copied by the coordinator.
async function* specialistResults(events, prefix = "factory-") {
  const agents = new Map();
  let shutdown = false;
  let sequence = 0;
  for await (const { type, data, agentId } of events) {
    if (type === "abort" || type === "subagent.failed") yield { interrupted: true, terminal: type === "abort" };
    if (type === "session.shutdown") shutdown = true;
    if (type === "subagent.started") {
      if (!agentId || agents.has(agentId) || !data.toolCallId) throw new Error("Ambiguous specialist identity.");
      const name = data.agentName;
      const role = name.startsWith(prefix) ? `factory-${name.slice(prefix.length)}` : null;
      agents.set(agentId, { role, name, call: data.toolCallId, start: ++sequence });
    }
    const agent = agents.get(agentId);
    if (!agent) continue;
    if (type === "assistant.message" && ["factory-reviewer", "factory-explorer"].includes(agent.role)) agent.message = data.content;
    if (type !== "subagent.completed") continue;
    if (agent.done || agent.name !== data.agentName || agent.call !== data.toolCallId) throw new Error("Mismatched specialist completion.");
    agent.done = true;
    const timing = { start: agent.start, end: ++sequence };
    if (agent.role === "factory-reviewer") {
      const verdicts = agent.message?.trim().split(/\r?\n/).filter((line) => line.startsWith("FACTORY_REVIEW ")) ?? [];
      const verdict = /^FACTORY_REVIEW (APPROVE|REVISE|BLOCKED) ([0-9a-f]{64})$/.exec(verdicts[0]);
      if (verdicts.length !== 1 || !verdict || !agent.message.trim().endsWith(verdict[0])) {
        throw new Error("No unambiguous final reviewer verdict.");
      }
      yield { role: agent.role, verdict: verdict[1], digest: verdict[2], message: agent.message, ...timing };
    } else {
      yield { role: agent.role, message: agent.message, ...timing };
    }
  }
  if ([...agents.values()].some((agent) => !agent.done)) yield { interrupted: true };
  if (!shutdown) yield { interrupted: true, terminal: true };
}

export async function verifyVisitorJourney(events) {
  for await (const { role, message } of specialistResults(events)) {
    if (role !== "factory-explorer" || typeof message !== "string") continue;
    const lines = message.split(/\r?\n/).map((line) =>
      line.trim().replace(/^\*\*((?:Find|Contribution|Destination):)\*\*/, "$1"));
    const answered = (label) => lines.some((line) => line.startsWith(label) && line.slice(label.length).trim());
    if (["Find:", "Contribution:", "Destination:"].every(answered)) {
      return lines.filter((line) => line.startsWith("Probe:"));
    }
  }
  throw new Error("Missing first-time visitor journey: the explorer must report Find, Contribution and Destination.");
}

export async function verifySpecialists(events, digest, prefix, requireExplorer = false, recovery = false) {
  return verifyOrder(events, digest, { prefix, requireExplorer, recovery });
}

// A new assessment of a frozen patch is not a replacement writer receipt.
export async function verifyReassessment(events, digest, requireExplorer = false) {
  let reviewed = false;
  let assessment;
  for await (const result of specialistResults(events)) {
    if (result.interrupted || ["factory-builder", "factory-test-author"].includes(result.role)) {
      throw new Error("Interrupted or writable reassessment.");
    }
    if (result.role === "factory-explorer") assessment = result.end;
    if (result.role === "factory-reviewer") {
      if (requireExplorer && (reviewed || !(assessment < result.start))) {
        throw new Error("One fresh reviewer must start after the explorer has completed.");
      }
      if (result.verdict !== "APPROVE" || result.digest !== digest) throw new Error("Held revision not approved.");
      reviewed = true;
    }
  }
  if (!reviewed) throw new Error("Missing independent reassessment.");
}

export async function verifyOrderedReview(root, digest) {
  if (await terminalOutcome(root) !== "noop") throw new Error("Reassessment must be a staged no-op.");
  await verifyReassessment(await session(root), digest, true);
}

class LateAssessment extends Error {}

async function verifyOrder(events, digest, { prefix, requireExplorer, recovery, addedTests }) {
  const completed = new Set();
  let approved;
  let assessment;
  let writer;
  let revision;
  for await (const result of specialistResults(events, prefix)) {
    if (result.terminal && recovery && approved && (!requireExplorer || assessment < approved.start)) continue;
    if (result.interrupted) throw new Error("Interrupted specialist session.");
    completed.add(result.role);
    if (result.role === "factory-explorer") assessment ??= result.end;
    if (result.role === "factory-builder" || result.role === "factory-test-author") {
      writer = result.end;
      approved = undefined;
    }
    if (result.role === "factory-builder") revision = undefined;
    if (result.role === "factory-test-author" && revision && result.start > revision.end) revision.author = result.end;
    if (result.role !== "factory-reviewer") continue;
    if (result.verdict === "BLOCKED" || (result.digest === digest && result.verdict !== "APPROVE")) {
      throw new Error("Reviewer blocked this revision.");
    }
    if (result.verdict === "REVISE") {
      revision = addedTests && completed.has("factory-builder") && completed.has("factory-test-author")
        ? { digest: result.digest, end: result.end } : undefined;
      completed.delete("factory-builder");
    }
    approved = result.digest === digest && completed.has("factory-test-author") && writer < result.start &&
      (completed.has("factory-builder") || Boolean(revision?.author && result.start > revision.author && addedTests(revision.digest)))
      ? result : undefined;
  }
  if (!approved || (requireExplorer && !assessment)) throw new Error("Incomplete independent approval for this exact patch.");
  if (requireExplorer && assessment >= approved.start) {
    throw new LateAssessment("Incomplete independent approval: the explorer must finish before the reviewer starts.");
  }
}

function frozenFiles(checkout, patch) {
  return patch.changedFiles.filter((file) => file.startsWith("tests/e2e/") || file.startsWith("scripts/test/")).map((file) => ({
    file, blob: gitText(checkout, "rev-parse", `${patch.tree}:${file}`)
  }));
}

async function attestReview(root, patch, discovery, recovery) {
  if (discovery) await verifyVisitorJourney(await session(root));
  await verifySpecialists(await session(root), patch.patchDigest, "factory-", requiresExplorer(patch), recovery);
}

async function saveCheckpoint(destination, file, receipt) {
  const bytes = await readFile(file);
  if (createHash("sha256").update(bytes).digest("hex") !== receipt.digest) throw new Error("Checkpoint patch changed during retention.");
  await mkdir(destination);
  await writeFile(path.join(destination, "candidate.patch"), bytes, { flag: "wx" });
  await writeFile(path.join(destination, "receipt.json"), JSON.stringify(receipt), { flag: "wx" });
}

async function finalReview(root, pinned = false) {
  let last;
  for await (const result of specialistResults(await session(root))) {
    if (!pinned && ["factory-test-author", "factory-builder"].includes(result.role)) last = undefined;
    if (result.role === "factory-reviewer") last = result;
  }
  return last;
}

// A maintenance suggestion is never a product checkpoint or a publication grant.
export async function stageMaintenance({ root, workRoot, base, source, destination, key, checkout = process.cwd() }) {
  const review = await finalReview(root);
  if (await terminalOutcome(root) !== "noop") throw new Error("Incomplete maintenance investigation.");
  if (!review && !gitText(checkout, "status", "--porcelain")) return null;
  if (review?.verdict !== "APPROVE") throw new Error("No independent maintenance approval.");
  const { digest } = review;
  const file = path.join(workRoot, `review-${digest}.patch`);
  const patch = inspectMaintenancePatch({ repository: checkout, base, file, digest });
  // An isolated author may answer a coverage request without a new builder
  // only in this staged lane. Compare both canonical trees, never review prose.
  const addedTests = (prior) => {
    const previous = inspectMaintenancePatch({ repository: checkout, base, digest: prior,
      file: path.join(workRoot, `review-${prior}.patch`) });
    return patch.regressionFiles.length > previous.regressionFiles.length &&
      !gitText(checkout, "diff", "--name-only", "--no-renames", "--diff-filter=a", previous.tree, patch.tree, "--");
  };
  await verifyOrder(await session(root), digest, { addedTests });
  await saveCheckpoint(destination, file, { version: 1, source, base, digest, key, tree: patch.tree,
    verdict: "APPROVE", frozen: frozenFiles(checkout, patch), pending: false, supervised: true });
  return `factory-maintenance-${digest}`;
}

// A separately scoped proposal, never an automatic validation or safe-output PR.
export async function stageProposal({ root, workRoot, base, source, destination, order, repair, bounds, checkout = process.cwd() }) {
  if (repair) {
    if (order || repair.reason !== "supervised" || repair.base !== base || !/^[a-f0-9]{40}$/.test(repair.revision)) {
      throw new Error("Missing supervised draft identity.");
    }
  } else if (!/^[1-9]\d*-factory-[a-f0-9]{64}$/.test(order) || bounds?.scope !== "factory") throw new Error("Missing reporter order.");
  if (!["noop", "report_incomplete", "unfinished"].includes(await terminalOutcome(root))) throw new Error("Staged proposals cannot publish.");
  const review = await finalReview(root);
  if (review?.verdict !== "APPROVE") return null;
  const { digest } = review;
  const file = path.join(workRoot, `review-${digest}.patch`);
  const inspect = repair ? inspectReturnPatch : inspectReporterPatch;
  const patch = inspect({ repository: checkout, base, file, digest });
  if (repair) {
    const prior = inspectReturnPatch({ repository: checkout, base, file: path.join(workRoot, "candidate.patch"), digest: repair.digest });
    verifyReplacement(checkout, prior.tree, patch.tree);
  }
  verifyContract(patch.changedFiles, bounds);
  await attestReview(root, patch, false, true);
  await saveCheckpoint(destination, file, { version: 1, source, base, digest, order, tree: patch.tree,
    ...(repair && { draft: repair.number, head: repair.revision, input: repair.digest }),
    verdict: "APPROVE", frozen: frozenFiles(checkout, patch), pending: false, supervised: true });
  return `factory-supervised-${digest}`;
}

// Trusted post-step: no additional model turn, terminal report or full suite is
// needed to retain an independently approved candidate for read-only CI.
export async function checkpointApproved({ root, workRoot, base, source, destination, order = "", repair = "", bounds, checkout = process.cwd() }) {
  const last = await finalReview(root);
  const outcome = await terminalOutcome(root);
  if (last?.verdict !== "APPROVE") {
    if (outcome === "create_pull_request") throw new Error("No independently approved proposal.");
    return null;
  }
  const digest = last.digest;
  const file = path.join(workRoot, `review-${digest}.patch`);
  const patch = inspectReturnPatch({ repository: checkout, base, file, digest });
  verifyContract(patch.changedFiles, bounds);
  const pending = ["unfinished", "report_incomplete"].includes(outcome);
  await attestReview(root, patch, !order && !repair, pending);
  const receipt = { version: 1, source, base, digest, order, repair, verdict: "APPROVE", tree: patch.tree,
    frozen: frozenFiles(checkout, patch), pending };
  await saveCheckpoint(destination, file, receipt);
  return `factory-${pending ? "pending" : "approved"}-${digest}`;
}

// Only a completed workspace command after the final writer identifies the
// prepared bytes. Never take a digest from the coordinator's narrative.
async function lastPreparation(root) {
  let call;
  let digest;
  for await (const { type, data, agentId } of await session(root)) {
    if (type === "subagent.completed" && ["factory-builder", "factory-test-author"].includes(data.agentName)) {
      call = digest = undefined;
    }
    if (agentId) continue;
    if (type === "tool.execution_start" && data.toolName === "bash" &&
        /^npm run(?: --silent)? factory:workspace -- review$/.test(data.arguments?.command?.trim())) {
      call = data.toolCallId;
      digest = undefined;
    }
    if (type !== "tool.execution_complete" || !call || call !== data.toolCallId) continue;
    call = undefined;
    if (data.success !== true) continue;
    const results = [...(data.result?.content ?? "").matchAll(/"patchDigest"\s*:\s*"([a-f0-9]{64})"/g)];
    if (results.length === 1) digest = results[0][1];
  }
  return digest;
}

async function preparedWithoutReview(root) {
  if (!["report_incomplete", "unfinished"].includes(await terminalOutcome(root))) return null;
  const writers = new Set();
  for await (const result of specialistResults(await session(root))) {
    if (result.role === "factory-reviewer" || (result.interrupted && !result.terminal)) return null;
    if (result.role === "factory-builder" || result.role === "factory-test-author") writers.add(result.role);
  }
  if (writers.size !== 2) return null;
  return lastPreparation(root);
}

async function continuationNote(root, digest) {
  let note;
  for await (const { type, data, agentId } of await session(root)) {
    if (agentId || type !== "tool.execution_start" || data.toolName !== "safeoutputs-report_incomplete") continue;
    const matches = Object.values(data.arguments ?? {}).filter((value) => typeof value === "string")
      .flatMap((value) => value.split(/\r?\n/)).filter((line) => line.startsWith("Factory continuation:"));
    const prefix = `Factory continuation: ${digest} `;
    if (note || matches.length !== 1 || !matches[0].startsWith(prefix)) return null;
    note = matches[0].slice(prefix.length).trim();
    if (!note || note.length > 500) return null;
  }
  return note;
}

// A crash or ordinary incomplete result stays for inspection only. A deliberate
// handoff has its own artifact namespace; neither receipt constitutes approval.
export async function checkpointUnreviewed({ root, workRoot, base, source, destination, order = "", repair = "", bounds, checkout = process.cwd() }) {
  const digest = await preparedWithoutReview(root);
  if (!digest) return null;
  const file = path.join(workRoot, `review-${digest}.patch`);
  const patch = inspectReturnPatch({ repository: checkout, base, file, digest });
  verifyContract(patch.changedFiles, bounds);
  const continuation = !order && !repair && process.env.FACTORY_CONTINUATIONS === "true" &&
    await terminalOutcome(root) === "report_incomplete" && await continuationNote(root, digest);
  if (continuation) await verifyVisitorJourney(await session(root));
  await saveCheckpoint(destination, file, { version: 1, source, base, digest, order, repair, verdict: "UNREVIEWED",
    ...(continuation && { continuation: true }),
    tree: patch.tree, frozen: frozenFiles(checkout, patch), pending: false });
  return `factory-${continuation ? "continuation" : "unreviewed"}-${digest}`;
}

async function checkpointFiles(root, { source, base, digest }, checkout) {
  const receiptPath = path.join(root, "receipt.json");
  const stat = await lstat(receiptPath);
  if (!stat.isFile() || stat.size > 64 * 1024) throw new Error("Invalid checkpoint receipt.");
  const receipt = JSON.parse(await readFile(receiptPath, "utf8"));
  const file = path.join(root, "candidate.patch");
  const patch = inspectReturnPatch({ repository: checkout, base, file, digest });
  if (receipt.version !== 1 || receipt.source !== source || receipt.base !== base || receipt.digest !== digest ||
      receipt.tree !== patch.tree || JSON.stringify(receipt.frozen) !== JSON.stringify(frozenFiles(checkout, patch))) {
    throw new Error("Checkpoint identity, verdict or frozen tests changed.");
  }
  return { receipt, patch, file };
}

// Local inspection verifies bytes only. It has no approval or dispatch path.
export async function inspectHandoff(root, { source, base, digest }, checkout = process.cwd()) {
  if (!Number.isSafeInteger(source) || source <= 0 || !/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error("Expected a source run, original base and exact patch digest.");
  }
  const { receipt, patch } = await checkpointFiles(root, { source, base, digest }, checkout);
  if (receipt.verdict !== "UNREVIEWED" || receipt.pending !== false) throw new Error("Not an unreviewed handoff.");
  return { verdict: "UNREVIEWED", source, base, digest, tree: patch.tree, files: patch.changedFiles,
    regressions: patch.regressionFiles, frozen: receipt.frozen };
}

export async function verifyContinuation(root, target, checkout = process.cwd()) {
  const { receipt, patch } = await checkpointFiles(root, target, checkout);
  const logs = path.join(root, "agent");
  if (receipt.verdict !== "UNREVIEWED" || receipt.pending !== false || receipt.continuation !== true ||
      receipt.order !== "" || receipt.repair !== "" || await terminalOutcome(logs) !== "report_incomplete" ||
      await preparedWithoutReview(logs) !== target.digest) throw new Error("Not an eligible discovery continuation.");
  await verifyVisitorJourney(await session(logs));
  const next = await continuationNote(logs, target.digest);
  if (!next) throw new Error("Missing checkpoint next step.");
  return { patch, next };
}

export async function verifyCheckpoint(root, { source, base, digest, order = "", repair = "", bounds, current = base }, checkout = process.cwd()) {
  const { receipt, patch, file } = await checkpointFiles(root, { source, base, digest }, checkout);
  if (receipt.verdict !== "APPROVE" || receipt.pending !== true || receipt.order !== order || receipt.repair !== repair) {
    throw new Error("Checkpoint identity, verdict or frozen tests changed.");
  }
  verifyContract(patch.changedFiles, bounds);
  if (!["unfinished", "report_incomplete"].includes(await terminalOutcome(path.join(root, "agent")))) {
    throw new Error("Not an unpublished checkpoint.");
  }
  await attestReview(path.join(root, "agent"), patch, !order && !repair, true);
  if (current === base) return patch;
  if (gitText(checkout, "merge-base", base, current) !== base) throw new Error("Checkpoint is not on current main history.");
  return inspectReturnPatch({ repository: checkout, base: current, file, digest });
}

export async function rejectedReview(root, digest, pinned = false) {
  let last;
  const writers = new Set();
  for await (const result of specialistResults(await session(root))) {
    if (result.role === "factory-reviewer") last = writers.size === 2 ? result : undefined;
    if (result.role === "factory-builder" || result.role === "factory-test-author") {
      writers.add(result.role);
      if (!pinned) last = undefined;
    }
  }
  if (writers.size === 2 && last?.verdict === "REVISE" && last.digest === digest) return last.message.slice(0, 4000);
  return null;
}

// Retain only a canonical, in-scope diff. Never upload the workspace or a transcript.
export async function checkpointReturn({ root, workRoot, base, destination, repair, bounds, repository = process.cwd() }) {
  if (repair) {
    // A later writer can run out of time before integration. Keep the last
    // independently rejected digest, never the unreviewed workspace.
    const review = await finalReview(root, true);
    if (review?.verdict !== "REVISE" || !["unfinished", "report_incomplete"].includes(await terminalOutcome(root))) return null;
    const { digest } = review;
    if (!await rejectedReview(root, digest, true)) return null;
    const file = path.join(workRoot, `review-${digest}.patch`);
    const next = inspectReturnPatch({ repository, base, file, digest });
    verifyContract(next.changedFiles, bounds);
    if (repair.base !== base) throw new Error("The repair base changed.");
    if (repair.reason !== "finding") {
      const prior = inspectReturnPatch({ repository, base, file: path.join(workRoot, "candidate.patch"), digest: repair.digest });
      verifyReplacement(repository, prior.tree, next.tree);
    }
    await writeFile(destination, await readFile(file), { flag: "wx" });
    return `factory-return-revise-${digest}`;
  }
  const output = JSON.parse(await readFile(path.join(root, "agent_output.json"), "utf8"));
  const issues = output.items.filter((item) => item.type === "create_issue");
  const interrupted = output.collectorFailureCause === "missing_terminal_safe_output";
  const marker = issues.length === 1 && /^Factory return: (revise|tests) ([a-f0-9]{64})\s*$/m.exec(issues[0].body);
  if ((!marker && !interrupted) || output.items.some((item) => item.type === "create_pull_request")) return null;
  // A later unreviewed writer may have replaced review.patch. Only an explicit
  // REVISE marker may recover the exact input to the last completed review.
  const pinned = marker?.[1] === "revise";
  const file = path.join(workRoot, pinned ? `review-${marker[2]}.patch` : "review.patch");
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
  if (reason === "revise" && !await rejectedReview(root, digest, pinned)) {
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

// A supervisor may pin an independent author's already-recorded correction
// to an unpublished spec that timed out before it could establish a baseline.
// No test text comes from the approval, issue, coordinator or a builder.
function baselineInvocation(command, specs) {
  const match = /^npm run(?: --silent)? factory:workspace -- check baseline ((?:tests\/e2e\/[\w./-]+\.spec\.ts)(?: tests\/e2e\/[\w./-]+\.spec\.ts)*)$/.exec(command);
  if (!match) return false;
  const files = match[1].split(" ");
  return files.length === specs.length && specs.every((file) => files.includes(file));
}

function timeoutExit(data, name) {
  const id = data.result?.structuredContent?.shellId;
  const lines = data.result?.content?.trimEnd().split(/\r?\n/) ?? [];
  return data.success === true && /^\d+$/.test(id) && lines.at(-1) === `<shellId: ${id} completed with exit code 1>` &&
    lines.includes(`Error: Test did not pass cleanly: ${name} (timedOut, unexpected)`) &&
    lines.some((line) => /^\s+at verifyRegressionResults \(file:\/\/.*\/factory-quality-gate\.mjs:\d+:\d+\)$/.test(line));
}

async function provisionalEdits(root, name, specs) {
  const authors = new Set();
  const pending = new Map();
  let baseline, report, writerPath, author, rejected = false, timedOut = false;
  const edits = [];
  for await (const { type, data, agentId } of await session(root)) {
    if (type === "subagent.started" && data.agentName === "factory-test-author" && agentId) authors.add(agentId);
    if (type === "tool.execution_start") {
      const args = data.arguments;
      if (!agentId && data.toolName === "bash" && args?.command?.includes("factory:workspace -- check ")) {
        baseline = baselineInvocation(args.command, specs) ? data.toolCallId : undefined;
        report = undefined;
        rejected = timedOut = false;
      }
      if (!agentId && rejected && data.toolName === "grep" && args?.output_mode === "content" &&
          args.paths === `${writerPath.split("/worktrees/")[0]}/results.json`) {
        report = data.toolCallId;
      }
      if (!authors.has(agentId) || !args?.path?.endsWith(`/${name}`)) continue;
      if (data.toolName === "create" && /^\/tmp\/gh-aw\/factory-workspaces\.[\w-]+\/worktrees\/[\w-]+\//.test(args.path)) {
        if (author) throw new Error("Ambiguous provisional author.");
        author = agentId;
        writerPath = args.path;
      }
      if (data.toolName === "edit" && timedOut && agentId === author && args.path === writerPath) {
        pending.set(data.toolCallId, args);
      }
    }
    if (type !== "tool.execution_complete") continue;
    if (!agentId && baseline && data.toolCallId === baseline) {
      rejected = !!author && timeoutExit(data, name);
      baseline = undefined;
    }
    // Legacy runs persisted the Playwright report's matched JSON lines in a
    // separate read tool result. A shell diagnostic alone is not a timeout.
    if (!agentId && report && data.toolCallId === report) {
      timedOut = data.success === true && data.result?.content?.split(/\r?\n/).some((line) =>
        /^results\.json:\s+"message": "Error: .*Test timeout of \d+ms exceeded\./.test(line) &&
        line.includes(`/baseline/${name} `));
      report = undefined;
    }
    if (agentId === author && pending.has(data.toolCallId)) {
      if (data.success !== true) throw new Error("Unconfirmed provisional edit.");
      edits.push(pending.get(data.toolCallId));
      pending.delete(data.toolCallId);
    }
  }
  if (pending.size || !edits.length) throw new Error("Missing timed-out baseline or independent correction.");
  return edits;
}

export async function recoverProvisionalTest({ root, file, checkout, base, patch, prior, approval }) {
  const name = approval.file;
  if (!/^tests\/e2e\/[\w.-]+\.spec\.ts$/.test(name) || !patch.regressionFiles.includes(name) ||
      prior.changedFiles.includes(name) || patch.patchDigest !== approval.revision || !/^[a-f0-9]{64}$/.test(approval.digest)) {
    throw new Error("Only a new provisional test can be recovered.");
  }
  verifyReplacement(checkout, prior.tree, patch.tree);
  if (!await rejectedReview(root, patch.patchDigest)) throw new Error("Missing matching independent rejection.");
  const temporary = await mkdtemp(path.join(os.tmpdir(), "factory-provisional-"));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(temporary, "index") };
    const git = (args, input) => execFileSync("git", args, { cwd: checkout, env, input });
    let text = git(["show", `${patch.tree}:${name}`]).toString("utf8");
    for (const { old_str: before, new_str: after } of await provisionalEdits(root, name, patch.regressionFiles)) {
      if (!before || typeof after !== "string" || text.split(before).length !== 2) throw new Error("Provisional edit no longer matches.");
      text = text.replace(before, () => after);
      if (Buffer.byteLength(text) > portfolioLimits.bytes) throw new Error("Provisional test exceeds the patch allowance.");
    }
    git(["read-tree", patch.tree]);
    const blob = git(["hash-object", "-w", "--stdin"], text).toString().trim();
    git(["update-index", "--cacheinfo", `100644,${blob},${name}`]);
    const bytes = git(["diff", "--cached", "--binary", "--full-index", "--no-renames", base, "--"]);
    if (createHash("sha256").update(bytes).digest("hex") !== approval.digest || approval.digest === patch.patchDigest) {
      throw new Error("No supervisor approval for these exact bytes.");
    }
    const corrected = path.join(temporary, "candidate.patch");
    await writeFile(corrected, bytes);
    const accepted = inspectReturnPatch({ repository: checkout, base, file: corrected, digest: approval.digest });
    verifyReplacement(checkout, prior.tree, accepted.tree);
    await writeFile(file, bytes);
    return accepted;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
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
    const staged = reason === "supervised" && repair.stagedDigest;
    git("fetch", "--no-tags", "--depth=2", "origin", `refs/pull/${number}/head`);
    if (git("rev-parse", "FETCH_HEAD").toString().trim() !== revision ||
        (!staged && git("rev-parse", "FETCH_HEAD^").toString().trim() !== originalBase)) {
      throw new Error("The rejected proposal changed.");
    }
    // The last commit alone omits carried tests and source from the earlier draft.
    if (staged && originalBase !== base) git("fetch", "--no-tags", "--depth=1", "origin", originalBase);
    patch = inspectFactoryPatch({ repository: checkout, base: originalBase, head: revision });
    requireAutomaticScope(patch);
    if (staged && patch.patchDigest !== staged) throw new Error("The complete PR differs from the supervised proposal.");
    if (brief || base !== originalBase) {
      await writeFile(file, git("diff", "--binary", "--full-index", "--no-renames", originalBase, revision, "--"), { flag: "wx" });
      if (base !== originalBase) patch = inspectReturnPatch({ repository: checkout, base, file, digest: patch.patchDigest });
    }
  } else if (reason === "continue") {
    // Never overlay the original session on the new team's attestation logs.
    const original = await mkdtemp(path.join(os.tmpdir(), "portfolio-continuation-"));
    try {
      download(source, `factory-continuation-${revision}`, original);
      download(source, "agent", path.join(original, "agent"));
      const evidence = await verifyContinuation(original, { source, base, digest: revision }, checkout);
      patch = evidence.patch;
      findings = evidence.next;
      if (brief) await writeFile(file, await readFile(path.join(original, "candidate.patch")), { flag: "wx" });
    } finally {
      await rm(original, { recursive: true, force: true });
    }
  } else {
    download(source, reason === "checkpoint" ? `factory-pending-${revision}` : `factory-return-${reason}-${revision}`, workRoot);
    if (repair.retainedBase) {
      git("fetch", "--no-tags", "--depth=1", "origin", repair.retainedBase);
      inspectReturnPatch({ repository: checkout, base: repair.retainedBase, file, digest: revision });
    }
    patch = inspectReturnPatch({ repository: checkout, base, file, digest: revision });
  }
  const approval = process.env.FACTORY_PROVISIONAL_TEST && JSON.parse(process.env.FACTORY_PROVISIONAL_TEST);
  if (approval && approval.source === source && approval.revision === revision) {
    if (reason !== "revise" || !repair.priorRevision) throw new Error("Only a rejected follow-up has a provisional test.");
    const root = await mkdtemp(path.join(os.tmpdir(), "factory-author-"));
    try {
      download(source, "portfolio-return-input", root);
      const prior = inspectReturnPatch({ repository: checkout, base, file: path.join(root, "candidate.patch"), digest: repair.priorRevision });
      download(source, "agent", root);
      patch = await recoverProvisionalTest({ root, file, checkout, base, patch, prior, approval });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
  if (brief) {
    const temp = await mkdtemp(path.join(os.tmpdir(), "portfolio-feedback-"));
    try {
      let feedback = reason === "supervised" ? repair.feedback : findings;
      if (reason === "ci" || reason === "checkpoint") {
        download(evaluation, "factory-assertions", temp);
        feedback = await assertionFeedback(path.join(temp, "results.json"), patch.regressionFiles);
      } else if (reason === "revise") {
        download(source, "agent", temp);
        feedback = await rejectedReview(temp, revision, true);
        if (!feedback) throw new Error("Missing original reviewer counterexample.");
        if (patch.patchDigest !== revision) {
          feedback = `The independent author's provisional test correction has already been verified and applied. All tests are now frozen. Reproduce the combined red baseline and repair the remaining source defects.\n${feedback}`;
        }
      }
      await writeFile(path.join(workRoot, "repair.json"), JSON.stringify({
        reason, number, base, source, evaluation, revision, digest: patch.patchDigest, regressions: patch.regressionFiles, feedback,
        finding: repair.finding, supersedes: repair.branches?.map((prior) => prior.number),
        ...(repair.ticket && { ticket: repair.ticket.number })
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
  // GitHub refreshed the preview for the same head on a newer main: drift, not a bad preview.
  if (git("merge-base", base, parent) === base) {
    throw Object.assign(new Error("Main moved after this check was dispatched."), { baseMoved: true });
  }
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

async function publishedPatch(root, { number, head, base, priorTree, integration }, checkout) {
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
  return patch;
}

// This proves an ordering failure, never approval. Both the paid queue and the
// independent attester replay the original immutable publication and session.
export async function verifyLateAssessment(root, target, checkout = process.cwd()) {
  const patch = await publishedPatch(root, target, checkout);
  const agent = path.join(root, "agent");
  if (!requiresExplorer(patch) || await terminalOutcome(agent) !== "create_pull_request" ||
      await lastPreparation(agent) !== patch.patchDigest) throw new Error("Missing the exact prepared large proposal.");
  if (target.discovery) await verifyVisitorJourney(await session(agent));
  try {
    await verifySpecialists(await session(agent), patch.patchDigest, "factory-", true);
  } catch (error) {
    if (error instanceof LateAssessment) return patch;
    throw error;
  }
  throw new Error("This proposal already had an ordered approval.");
}

export async function verifyDeliveryEvidence(root, target, checkout = process.cwd()) {
  if (target.reassessment) {
    const patch = await verifyLateAssessment(root, target, checkout);
    await verifyOrderedReview(path.join(root, "reassessment", "agent"), patch.patchDigest);
    return patch.patchDigest;
  }
  const patch = await publishedPatch(root, target, checkout);
  await verifySpecialists(await session(path.join(root, "agent")), patch.patchDigest, "factory-", requiresExplorer(patch));
  return patch.patchDigest;
}
