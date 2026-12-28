import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { verifyRunDetector } from "./factory-assignment-check.mjs";
import { repository } from "./factory-dashboard.mjs";
import { session, terminalOutcome } from "./factory-delivery-evidence.mjs";
import { portfolioLimits, ticketScopes } from "./factory-quality-gate.mjs";
import { prepareWorkspace } from "./factory-workspace.mjs";

const bot = "github-actions[bot]";
const sha = /^[a-f0-9]{40}$/;
const digest = (text) => createHash("sha256").update(text).digest("hex");
const git = (cwd, ...args) => execFileSync("git", ["--literal-pathspecs", ...args],
  { cwd, encoding: "utf8", maxBuffer: portfolioLimits.bytes });

function roleFor(name, scope) {
  if (!ticketScopes.includes(scope) || typeof name !== "string") return null;
  if (name.startsWith(`src/features/${scope}/`) && /^src\/features\/(?:[\w-]+\/)+[\w-][\w.-]*\.(?:tsx?|css)$/.test(name)) return "builder";
  if (name.startsWith(`tests/e2e/${scope}-`) && /^tests\/e2e\/[\w-][\w.-]*\.ts$/.test(name)) return "test-author";
  return null;
}

function original(checkout, base, file) {
  const entry = git(checkout, "ls-tree", "-z", base, "--", file);
  if (!entry) return null;
  if (!entry.startsWith("100644 blob ")) throw new Error("Order drafts require regular text files.");
  return git(checkout, "show", `${base}:${file}`);
}

// Do not try to parse alternate npm flags or infer that a failing command
// never ran. Once a spec exists, only workspace bookkeeping is eligible.
function inspection(command, hasTests) {
  if (/^npm run (?:--silent )?factory:workspace -- (?:inspect [a-z][a-z0-9-]*|cleanup)$/.test(command) ||
      command === "git status --short") return true;
  if (hasTests || typeof command !== "string" || /[$`]|\\\r?\n/.test(command)) return false;
  if (/^npm run (?:build(?: 2>&1 \| tail -\d+)?|preview -- --host 127\.0\.0\.1 --port 4176 --strictPort|factory:preview-ready)$/.test(command)) return true;
  if (/^cd \/tmp\/gh-aw\/factory-workspaces\.[\w-]+\/worktrees\/[\w-]+(?: && (?:git --no-pager diff|cat) [\w ./-]+)+$/.test(command)) return true;
  if (/\b(?:npm|npx|node)\b|factory[:-]workspace|worktrees|playwright\s+test/.test(command)) return false;
  // Local baseline captures are separate from Playwright test execution.
  if (/^playwright-cli (?:open|close|(?:eval|run-code) "(?:[^"\\\n]|\\.)*"|run-code --filename=\/tmp\/gh-aw\/agent\/[\w-]+\.js)$/.test(command) ||
      /^cat > \/tmp\/gh-aw\/agent\/[\w-]+\.js <<'EOF'\n[^\n]+\nEOF$/.test(command)) return !command.includes(".spec.");
  const reads = command.replace(/"(?:[^"\\\n]|\\.)*"|'[^'\n]*'/g, "literal").replaceAll("2>/dev/null", "");
  return !/[\r\n'"\\&<>]/.test(reads) && reads.split(/[;|]/).every((part) =>
    /^(?:ls|cat|grep|rg|head|tail|sort|uniq|cut|wc|sed -n \d+(?:,\d+)?p)(?: |$)/.test(part.trim()));
}

// Restore data, never commands, conversations, or a writer's filesystem.
// Nothing was integrated, so these are provisional inputs, not frozen tests.
async function writerEdits(root, scope, tree) {
  const preparations = new Map(), tasks = new Map(), pending = new Map(), agents = new Map();
  const workspaces = new Map(), paths = new Set(), unrecognized = new Set();
  let shutdown = false, handoff = false, hasTests = false;
  for await (const { type, data, agentId } of await session(root)) {
    const id = data.toolCallId;
    if (type === "abort" || type === "subagent.failed") throw new Error("Interrupted order specialist.");
    if (type === "session.shutdown") shutdown = true;
    if (type === "subagent.started") {
      if (data.agentName === "factory-reviewer") throw new Error("Review already started; no provisional handoff.");
      if (["factory-builder", "factory-test-author"].includes(data.agentName)) {
        const task = tasks.get(id);
        if (!task || !agentId || agents.has(agentId) || task.writer || data.agentName !== `factory-${task.role}`) {
          throw new Error("Ambiguous order writer.");
        }
        task.writer = agentId;
        agents.set(agentId, task);
      }
    }
    const writer = agents.get(agentId);
    if (type === "subagent.completed" && writer) {
      if (writer.done || tasks.get(id) !== writer || data.agentName !== `factory-${writer.role}`) {
        throw new Error("Missing or mismatched writer completion.");
      }
      writer.done = true;
    }
    if (type === "tool.execution_start") {
      const args = data.arguments;
      if (data.toolName === "bash") {
        const prep = /^npm run (?:--silent )?factory:workspace -- prepare ([\w ./-]+?)(?: 2>&1)?(?: \| tail -\d+)?$/.exec(args.command);
        if (writer) throw new Error("Order is past the isolated writer boundary.");
        if (!agentId && prep) preparations.set(id, prep[1]);
        else if ((workspaces.size || preparations.size || /factory[:-]workspace|worktrees|playwright\s+test/.test(args.command)) &&
            !inspection(args.command, hasTests)) {
          if (hasTests || !id || /factory[:-]workspace[^;\n]*\b(?:check|integrate|review|resume)\b|test:e2e|playwright\s+test/.test(args.command)) {
            throw new Error("Order is past the isolated writer boundary.");
          }
          // Only the host's explicit pre-execution denial can clear this.
          unrecognized.add(id);
        }
      }
      if (data.toolName === "task" && ["factory-builder", "factory-test-author"].includes(args.agent_type)) {
        const dirs = new Set(args.prompt?.match(/\/tmp\/gh-aw\/factory-workspaces\.[\w-]+\/worktrees\/[a-z0-9-]+/g));
        const workspace = workspaces.get([...dirs][0]);
        if (!id || agentId || tasks.has(id) || dirs.size !== 1 || !workspace || workspace.assigned ||
            args.agent_type !== `factory-${workspace.role}`) throw new Error("Unverified order writer assignment.");
        workspace.assigned = true;
        tasks.set(id, workspace);
      }
      if (!agentId && data.toolName === "safeoutputs-report_incomplete") {
        handoff = [...agents.values()].some((agent) => !agent.done) ||
          args.details?.split(/\r?\n/).includes("Factory handoff: isolated writers");
      }
      if (data.toolName === "apply_patch") throw new Error("Unsupported order draft operation.");
      if (!["create", "edit"].includes(data.toolName)) continue;
      const file = args.path?.slice(writer?.directory.length + 1);
      if (!id || pending.has(id) || !writer || writer.done || args.path !== `${writer.directory}/${file}` || !writer.files.has(file)) {
        throw new Error("Unowned order draft write.");
      }
      if (writer.role === "test-author") hasTests = true;
      pending.set(id, { agentId, edits: writer.files.get(file), op: data.toolName, args });
    }
    if (type !== "tool.execution_complete") continue;
    if (unrecognized.delete(id) && !(data.success === false && data.error?.code === "denied")) {
      throw new Error("Order is past the isolated writer boundary.");
    }
    if (tasks.has(id)) {
      const task = tasks.get(id);
      if (agentId || data.success !== true || task.confirmed) throw new Error("Unconfirmed order delegation.");
      task.confirmed = true;
    }
    if (preparations.has(id)) {
      if (!id || agentId || data.success !== true) throw new Error("Unconfirmed workspace preparation.");
      const lines = data.result?.content?.split(/\r?\n/).filter((line) => line.startsWith('{"id":'));
      if (lines?.length !== 1) throw new Error("Missing unique writer workspace receipt.");
      const w = JSON.parse(lines[0]);
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(w.id) || workspaces.has(w.directory) || w.snapshot !== tree ||
          !/^\/tmp\/gh-aw\/factory-workspaces\.[\w-]+\/worktrees\/[a-z0-9-]+$/.test(w.directory) ||
          !w.directory.endsWith(`/worktrees/${w.id}`) || !Array.isArray(w.files) || !w.files.length ||
          preparations.get(id) !== [w.id, w.role, ...w.files].join(" ")) {
        throw new Error("Unverified baseline workspace.");
      }
      preparations.delete(id);
      for (const file of w.files) {
        if (!w.role || roleFor(file, scope) !== w.role || paths.has(file.toLowerCase())) throw new Error("Conflicting or out-of-scope order draft.");
        paths.add(file.toLowerCase());
      }
      if (paths.size > portfolioLimits.files) throw new Error("Too many draft files.");
      workspaces.set(w.directory, { id: w.id, role: w.role, directory: w.directory, files: new Map(w.files.map((f) => [f, []])) });
    }
    const call = pending.get(id);
    if (!call) continue;
    if (call.agentId !== agentId || data.success !== true || writer.done) throw new Error("Unconfirmed order draft write.");
    const { file_text, old_str, new_str } = call.args;
    call.edits.push(call.op === "create" ? { create: file_text } : { before: old_str, after: new_str });
    pending.delete(id);
  }
  if (unrecognized.size) throw new Error("Unconfirmed command at the isolated writer boundary.");
  if (!shutdown || !handoff || pending.size || preparations.size ||
      [...workspaces.values()].some((w) => !w.done || !w.confirmed) || new Set([...agents.values()].map((a) => a.role)).size !== 2) {
    throw new Error("Both isolated writer roles must finish before handoff.");
  }
  return workspaces.values();
}

function replay(initial, edits) {
  let text = initial;
  for (const edit of edits) {
    if (text === null && typeof edit.create === "string") text = edit.create;
    else if (text && typeof edit.before === "string" && edit.before && typeof edit.after === "string" &&
        text.split(edit.before).length === 2) text = text.replace(edit.before, () => edit.after);
    else throw new Error("Ambiguous or conflicting order edit.");
    if (text.includes("\0") || Buffer.byteLength(text) > portfolioLimits.bytes) throw new Error("Invalid order draft size or encoding.");
  }
  if (!text || initial === text) throw new Error("Missing draft changes.");
  return text;
}

export async function orderDrafts(root, { source, base, order, scope }, current, checkout = process.cwd()) {
  if (!sha.test(base) || !sha.test(current) || !ticketScopes.includes(scope) || !Number.isSafeInteger(source) || source < 1 ||
      !new RegExp(`^[1-9]\\d*-${scope}-[a-f0-9]{64}$`).test(order)) throw new Error("Invalid order handoff.");
  verifyRunDetector(root, { id: source, head_sha: base }, bot, false);
  const outputs = path.join(root, "safe-outputs-items");
  const execution = JSON.parse(await readFile(path.join(outputs, "safe-output-executions.jsonl"), "utf8"));
  const agent = path.join(root, "agent");
  if (execution.type !== "report_incomplete" || execution.status !== "success" || execution.staged !== false ||
      (await readFile(path.join(outputs, "safe-output-items.jsonl"), "utf8")).trim() ||
      await terminalOutcome(agent) !== "report_incomplete") throw new Error("Not a unique unpublished interruption.");
  const tree = git(checkout, "rev-parse", `${base}^{tree}`).trim();
  const writers = [];
  for (const workspace of await writerEdits(agent, scope, tree)) {
    const files = [];
    for (const [name, edits] of workspace.files) {
      if (!edits.length) continue;
      const before = original(checkout, base, name);
      const live = base === current ? before : original(checkout, current, name);
      if ((workspace.role === "test-author" && before !== null) || (before === null) !== (live === null)) {
        throw new Error("Existing test or changed draft file ownership.");
      }
      const text = replay(before, edits);
      // Never replace a concurrent change. Let the same role port only its own edits.
      files.push(before === live ? { name, text } : { name, edits });
    }
    if (!files.length || (workspace.role === "test-author" && !files.some(({ name }) => name.endsWith(".spec.ts")))) {
      throw new Error("Missing provisional author or builder work.");
    }
    writers.push({ id: workspace.id, role: workspace.role, files });
  }
  const result = JSON.stringify({ source, base: current, scope, order, writers });
  if (Buffer.byteLength(result) > portfolioLimits.bytes) throw new Error("Combined order drafts exceed the transfer limit.");
  return result;
}

export async function prepareOrderHandoff(github, context, handoff) {
  const { source, base, artifacts } = handoff;
  if (git(process.cwd(), "rev-parse", "HEAD").trim() !== context.sha) throw new Error("Handoff main changed.");
  if (base !== context.sha) {
    const { data } = await github.rest.repos.compareCommits({ ...context.repo, base, head: context.sha, per_page: 1 });
    if (data.status !== "ahead" || data.merge_base_commit?.sha !== base) throw new Error("Unrelated order base.");
    execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", base]);
  }
  const root = await mkdtemp(path.join(process.env.RUNNER_TEMP, "interrupted-order-"));
  try {
    execFileSync("gh", ["run", "download", String(source), "--repo", repository, "--dir", root,
      ...Object.keys(artifacts).flatMap((name) => ["-n", name])]);
    for (const [name, { id, digest }] of Object.entries(artifacts)) {
      const { data } = await github.rest.actions.getArtifact({ ...context.repo, artifact_id: id });
      if (data.id !== id || data.name !== name || data.workflow_run?.id !== source || data.expired !== false ||
          data.digest !== digest) throw new Error("Order evidence changed during transfer.");
    }
    const contents = await orderDrafts(root, handoff, context.sha);
    const file = path.join(process.env.RUNNER_TEMP, "order-drafts.json");
    await writeFile(file, contents, { flag: "wx" });
    return { file, digest: digest(contents) };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function restoreOrderDrafts(checkout, workRoot, contents, expected, order) {
  if (!expected || digest(contents) !== expected) throw new Error("Order draft transfer changed.");
  const bundle = JSON.parse(contents);
  if (`${bundle.order} resume ${bundle.source}` !== order || bundle.base !== git(checkout, "rev-parse", "HEAD").trim() ||
      git(checkout, "status", "--porcelain", "--untracked-files=no")) {
    throw new Error("Order or baseline changed before restoring drafts.");
  }
  const writers = [];
  for (const { id, role, files } of bundle.writers) {
    const names = files.map((file) => file.name);
    if (names.some((name) => roleFor(name, bundle.scope) !== role)) throw new Error("Order file ownership changed.");
    const workspace = prepareWorkspace(checkout, workRoot, id, role, names);
    const references = files.filter((f) => f.edits);
    if (references.length) {
      workspace.reference = path.join(workRoot, `prior-${id}.json`);
      await writeFile(workspace.reference, JSON.stringify(references), { flag: "wx" });
    }
    for (const { name, text } of files) {
      if (text === undefined) continue;
      const file = path.join(workspace.directory, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    writers.push(workspace);
  }
  return { source: bundle.source, writers };
}
