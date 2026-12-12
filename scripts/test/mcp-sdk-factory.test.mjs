import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readProfile(relativePath) {
  const source = readFileSync(path.join(root, relativePath), "utf8");
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, `${relativePath} must have YAML frontmatter`);
  return { source, frontmatter: match[1] };
}

function inlineList(frontmatter, name) {
  const match = frontmatter.match(new RegExp(`^${name}:\\s*\\[([^\\]]*)\\]$`, "m"));
  assert.ok(match, `${name} must be an inline list`);
  return match[1].split(",").map((item) => item.trim().replace(/^["']|["']$/g, ""));
}

function readCompiledManifest() {
  const lock = readFileSync(path.join(root, ".github/workflows/mcp-sdk-factory.lock.yml"), "utf8");
  const manifestLine = lock.split(/\r?\n/).find((line) => line.startsWith("# gh-aw-manifest: "));
  assert.ok(manifestLine, "compiled workflow must include its gh-aw manifest");
  return JSON.parse(manifestLine.slice("# gh-aw-manifest: ".length));
}

test("OSS pilot only allows the specific sandbox baseline commands and read-only outputs", () => {
  const { frontmatter, source } = readProfile(".github/workflows/mcp-sdk-factory.md");
  const shellBlock = frontmatter.match(/^  bash:\r?\n((?:    - .*(?:\r?\n|$))+)/m);
  assert.ok(shellBlock, "workflow must define an explicit shell allowlist");
  const commands = [...shellBlock[1].matchAll(/^\s+-\s+"([^"]+)"\s*$/gm)].map((match) => match[1]);
  assert.deepEqual(commands, [
    "cat:*",
    "ls:*",
    "rg:*",
    "cd:*",
    "git status:*",
    "git diff:*",
    "git rev-parse:*",
    "node --version",
    "pnpm --version",
    "pnpm install:*",
    "pnpm run:*"
  ]);
  assert.doesNotMatch(commands.join("\n"), /(?:^|[\n ])(?:git -C|git:\*|pnpm:\*|node:\*|github:\*|gh:\*)/);
  assert.match(frontmatter, /dest: \$\{\{ runner\.temp \}\}\/gh-aw\/pnpm-10\.26\.1/);
  const lock = readFileSync(path.join(root, ".github/workflows/mcp-sdk-factory.lock.yml"), "utf8");
  assert.match(lock, /dest: \$\{\{ runner\.temp \}\}\/gh-aw\/pnpm-10\.26\.1/);
  assert.match(lock, /--allow-tool shell\(node --version\)/);
  assert.match(lock, /--allow-tool shell\(pnpm --version\)/);

  const permissions = frontmatter.match(/^permissions:\r?\n((?:  .*(?:\r?\n|$))+)/m)?.[1];
  assert.ok(permissions, "workflow must declare token permissions");
  assert.match(permissions, /^\s+contents:\s+read$/m);
  assert.match(permissions, /^\s+issues:\s+read$/m);
  assert.match(permissions, /^\s+pull-requests:\s+read$/m);
  assert.doesNotMatch(permissions, /\bwrite\b/);

  const safeOutputs = frontmatter.match(/^safe-outputs:\r?\n((?:  .*(?:\r?\n|$))+)/m)?.[1];
  assert.ok(safeOutputs, "workflow must declare safe outputs");
  assert.match(safeOutputs, /^\s+create-issue:\s+false$/m);
  assert.doesNotMatch(safeOutputs, /create-pull-request|push-to/);
  assert.match(source, /A human will\s+post the final report to the controller issue/);
});

test("OSS agent profiles expose only the read-only GitHub tools needed for the pilot", () => {
  const expectedCoordinatorTools = [
    "github/get_file_contents",
    "github/issue_read",
    "github/pull_request_read",
    "github/search_issues",
    "github/search_pull_requests"
  ];
  const expectedScoutTools = [
    "github/get_file_contents",
    "github/search_issues",
    "github/search_pull_requests"
  ];

  for (const [file, expected] of [
    [".github/agents/factory-oss-coordinator.agent.md", expectedCoordinatorTools],
    [".github/agents/factory-oss-validator.agent.md", expectedCoordinatorTools],
    [".github/agents/factory-scout.agent.md", expectedScoutTools]
  ]) {
    const { frontmatter } = readProfile(file);
    const tools = inlineList(frontmatter, "tools");
    const githubTools = tools.filter((tool) => tool.startsWith("github/")).sort();
    assert.deepEqual(githubTools, [...expected].sort(), `${file} GitHub access must remain explicit and read-only`);
    assert.match(frontmatter, /^strict-tools-list:\s*true$/m);
    assert.doesNotMatch(tools.join("\n"), /safeoutputs\/\*|github\/\*/);
  }

  const coordinator = readProfile(".github/agents/factory-oss-coordinator.agent.md").frontmatter;
  assert.match(coordinator, /"safeoutputs\/noop"/);
  assert.match(coordinator, /"safeoutputs\/report_incomplete"/);
  assert.match(coordinator, /"safeoutputs\/report_missing_tool"/);
  assert.doesNotMatch(coordinator, /safeoutputs\/\*|safeoutputs\/create_issue/);

  const manifest = readCompiledManifest();
  const compiledProfiles = Object.values(manifest.agent_metadata ?? {}).map((profile) => profile.tools ?? []);
  const compiledCoordinator = compiledProfiles.find((tools) => tools.includes("safeoutputs/noop"));
  const compiledValidator = compiledProfiles.find((tools) =>
    tools.includes("github/search_issues") && tools.includes("execute") && !tools.includes("agent")
  );
  assert.ok(compiledCoordinator, "compiled workflow must retain the restricted coordinator profile");
  assert.ok(compiledValidator, "compiled workflow must retain the restricted validator profile");
  assert.equal(compiledCoordinator.includes("safeoutputs/create_issue"), false);
  assert.equal(compiledValidator.includes("github/*"), false);
  const safeOutputs = manifest.mcp_servers.find((server) => server.name === "safeoutputs")?.tools ?? [];
  assert.equal(safeOutputs.includes("create_issue"), false);
});
