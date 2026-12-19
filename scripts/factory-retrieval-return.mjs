import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rejectedReview, session, terminalOutcome } from "./factory-delivery-evidence.mjs";
import { retrievalRole } from "./factory-quality-gate.mjs";

export const rejection = "5c91fc783c295e6790a5bb37cf44e2f4403646de982ce0d1b8b70296d25357ab";
export const rejectedRun = 50526133458;
const prior = {
  builder: "43ba565bf536f60e412aeabd357e1ab16b2347872d1dfbfc11b63ced3e7aeb98",
  "test-author": "85baf9c805085b25cc7848a2f36893507bc75e15565a7a09e40bcdc139301253"
};
const sha = (input) => createHash("sha256").update(input).digest("hex");

// The unapproved run retained the successful writer operations but no patch
// artifact. Replay only these two additions, never arbitrary shell commands.
export async function rejectedInputs(root) {
  if (await terminalOutcome(root) !== "report_incomplete" || !await rejectedReview(root, rejection)) {
    throw new Error("No matching independent rejection.");
  }
  const writers = new Map();
  const pending = new Map();
  const files = new Map();
  for await (const { type, data, agentId } of await session(root)) {
    if (type === "subagent.started") writers.set(agentId, data.agentName);
    if (type === "tool.execution_start" && ["create", "edit"].includes(data.toolName)) {
      const file = data.arguments.path.split("/worktrees/")[1]?.split("/").slice(1).join("/");
      const role = retrievalRole(file);
      if (!role || writers.get(agentId) !== `factory-${role}`) throw new Error("Unexpected retrieval writer.");
      pending.set(data.toolCallId, { agentId, file, args: data.arguments });
    }
    if (type !== "tool.execution_complete" || !pending.has(data.toolCallId)) continue;
    const call = pending.get(data.toolCallId);
    if (call.agentId !== agentId || data.success !== true) throw new Error("Unconfirmed retrieval operation.");
    const { file_text, old_str, new_str } = call.args;
    const current = files.get(call.file);
    if (current === undefined && typeof file_text === "string") files.set(call.file, file_text);
    else if (current && old_str && current.split(old_str).length === 2 && typeof new_str === "string") {
      files.set(call.file, current.replace(old_str, () => new_str));
    } else throw new Error("Ambiguous retrieval operation.");
    pending.delete(data.toolCallId);
  }
  if (pending.size || files.size !== 2) throw new Error("Incomplete rejected retrieval inputs.");
  const inputs = {};
  for (const [file, text] of files) {
    const role = retrievalRole(file);
    if (sha(text) !== prior[role]) throw new Error("Rejected input no longer matches its writer.");
    inputs[role] = text;
  }
  return inputs;
}

export async function retrievalInputs(github, context) {
  const artifact = 17325154802;
  const { data } = await github.rest.actions.getArtifact({ ...context.repo, artifact_id: artifact });
  if (data.id !== artifact || data.name !== "agent" || data.expired !== false || data.workflow_run?.id !== rejectedRun ||
      data.digest !== "sha256:9f7d8cab4ddc85e937642a352c2a90db6aabe387de4c0b810cd20d6f00ffbf7e") {
    throw new Error("Expected the pinned unexpired retrieval session.");
  }
  const root = mkdtempSync(path.join(process.env.RUNNER_TEMP, "rejected-retrieval-"));
  execFileSync("gh", ["run", "download", String(rejectedRun), "--repo", "sidagarwal-labs/portfolio", "--name", "agent", "--dir", root]);
  const result = path.join(root, "retrieval.json");
  writeFileSync(result, JSON.stringify(await rejectedInputs(root)), { flag: "wx" });
  return result;
}

export function seedReturn(work, file) {
  const inputs = JSON.parse(readFileSync(file, "utf8"));
  for (const role of Object.keys(prior)) {
    if (sha(inputs[role]) !== prior[role]) throw new Error("Wrong prior writer input.");
    writeFileSync(path.join(work, `prior-${role}`), inputs[role], { flag: "wx" });
  }
}

export function verifyTestRevision(text) {
  const start = text.indexOf("def test_weighting_direction(example):");
  const end = text.indexOf("def test_equal_weight_tie_is_averaged(");
  if (start < 0 || end <= start || sha(text) === prior["test-author"] ||
      sha(text.slice(0, start)) !== "805044d6de428ba7a185d000730c1a3a923c73561ca9c789087f5a672ce5ec37" ||
      sha(text.slice(end)) !== "15a2d6699b435c64f57378c696e740257e98319b0b07cf3037007319ae15d23d") {
    throw new Error("Only the rejected test_weighting_direction body may be corrected.");
  }
}
