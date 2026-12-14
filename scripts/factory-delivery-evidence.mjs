import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import path from "node:path";
import { repository } from "./factory-dashboard.mjs";
import { inspectFactoryPatch } from "./factory-quality-gate.mjs";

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

// Use the reviewer's own final message, never a verdict copied into the PR by the coordinator.
export async function verifySpecialists(events, digest) {
  const agents = new Map();
  const completed = new Set();
  let approved = false;
  let shutdown = false;
  for await (const { type, data, agentId } of events) {
    if (type === "abort" || type === "subagent.failed") throw new Error("Interrupted specialist session.");
    if (type === "session.shutdown") shutdown = true;
    if (type === "subagent.started") {
      if (!agentId || agents.has(agentId) || !data.toolCallId) throw new Error("Ambiguous specialist identity.");
      agents.set(agentId, { role: data.agentName, call: data.toolCallId });
    }
    const agent = agents.get(agentId);
    if (!agent) continue;
    if (type === "assistant.message" && agent.role === "factory-reviewer") agent.message = data.content;
    if (type !== "subagent.completed") continue;
    if (agent.done || agent.role !== data.agentName || agent.call !== data.toolCallId) throw new Error("Mismatched specialist completion.");
    agent.done = true;
    completed.add(agent.role);
    if (agent.role === "factory-builder" || agent.role === "factory-test-author") approved = false;
    if (agent.role === "factory-reviewer") {
      const verdicts = agent.message?.trim().split(/\r?\n/).filter((line) => line.startsWith("FACTORY_REVIEW ")) ?? [];
      const verdict = /^FACTORY_REVIEW (APPROVE|REVISE|BLOCKED) ([0-9a-f]{64})$/.exec(verdicts[0]);
      if (verdicts.length !== 1 || !verdict || !agent.message.trim().endsWith(verdict[0])) {
        throw new Error("No unambiguous final reviewer verdict.");
      }
      if (verdict[2] === digest && verdict[1] !== "APPROVE") throw new Error("Reviewer blocked this revision.");
      approved = verdict[2] === digest && completed.has("factory-builder") && completed.has("factory-test-author");
    }
  }
  if (!shutdown || !approved || [...agents.values()].some((agent) => !agent.done)) {
    throw new Error("Incomplete independent approval for this exact patch.");
  }
}

export async function verifyDeliveryEvidence(root, { number, head, base }, checkout = process.cwd()) {
  const item = await publication(root, "safe-output-items.jsonl");
  const execution = await publication(root, "safe-output-executions.jsonl");
  const url = `https://github.com/${repository}/pull/${number}`;
  if (execution.staged !== false || execution.url !== url || item.url !== url || item.number !== number ||
      item.provider !== "github" || item.repo !== repository || item.head_repo !== repository ||
      item.revision_status !== "confirmed" || item.head_sha !== head || item.commit_sha !== head) {
    throw new Error("Publication evidence does not match this Portfolio revision.");
  }
  const patch = inspectFactoryPatch({ repository: checkout, base, head });
  if (!patch.changedFiles.some((file) => file.startsWith("src/")) ||
      patch.changedFiles.some((file) => !/^(src\/(?!content\/).+\.(?:tsx?|css)|tests\/e2e\/.+\.ts)$/.test(file))) {
    throw new Error("Patch is outside automatic Portfolio delivery scope.");
  }
  const sessions = path.join(root, "agent", "sandbox", "agent", "logs", "copilot-session-state");
  const dirs = (await readdir(sessions, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  if (dirs.length !== 1) throw new Error("Expected a single factory agent session.");
  await verifySpecialists(records(path.join(sessions, dirs[0].name, "events.jsonl")), patch.patchDigest);
  return patch.patchDigest;
}
