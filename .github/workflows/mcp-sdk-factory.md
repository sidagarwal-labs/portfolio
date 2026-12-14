---
description: Independently validate a pinned public MCP SDK fork and stage a contribution-readiness report, without upstream writes.
on:
  workflow_dispatch:
    inputs:
      issue:
        description: Approved controller pilot issue number
        type: string
        required: true
      candidate:
        description: Screened upstream issue number
        type: string
        required: true
      approval:
        description: Fresh owner approval comment ID on the controller issue
        type: string
        required: true
if: >-
  github.repository == 'sidagarwal-labs/portfolio' && github.ref == 'refs/heads/main' &&
  github.actor == 'github-actions[bot]' && github.run_attempt == 1 && vars.SOFTWARE_FACTORY_ENABLED == 'true'
permissions:
  contents: read
  issues: read
  pull-requests: read
  actions: read
  copilot-requests: none
engine:
  id: copilot
  model: claude-opus-5.5
  agent: factory-oss-coordinator
runs-on: ubuntu-24.04
timeout-minutes: 35
max-turns: 35
max-ai-credits: 150
max-daily-ai-credits: 10000
concurrency:
  group: software-factory
  cancel-in-progress: false
  job-discriminator: ${{ github.run_id }}
network:
  allowed:
    - defaults
tools:
  github:
    toolsets: [repos, issues, pull_requests]
    min-integrity: approved
    allowed-repos:
      - sidagarwal-labs/portfolio
      - sidagarwal-labs/typescript-sdk
      - modelcontextprotocol/typescript-sdk
      - modelcontextprotocol/modelcontextprotocol
  bash:
    - "cat:*"
    - "ls:*"
    - "rg:*"
    - "cd:*"
    - "git status:*"
    - "git diff:*"
    - "git rev-parse:*"
    - "node --version"
    - "pnpm --version"
    - "pnpm install:*"
    - "pnpm run:*"
steps:
  - name: Fetch the pinned public fork without credentials
    run: |
      node --input-type=module <<'JS'
      import { execFileSync } from 'node:child_process';
      import { readFileSync, appendFileSync } from 'node:fs';
      import { validateProjects } from './scripts/factory-projects.mjs';
      const catalog = validateProjects(JSON.parse(readFileSync('.github/factory-projects.json', 'utf8')));
      const project = catalog.projects.find((entry) => entry.id === 'mcp-typescript-sdk');
      const url = `https://github.com/${project.repository}.git`;
      execFileSync('git', ['clone', '--depth=1', '--filter=blob:none', '--no-checkout', url, 'factory-target'], { stdio: 'inherit' });
      execFileSync('git', ['-C', 'factory-target', 'fetch', '--depth=1', 'origin', project.baseline], { stdio: 'inherit' });
      execFileSync('git', ['-C', 'factory-target', 'checkout', '--detach', project.baseline], { stdio: 'inherit' });
      appendFileSync('.git/info/exclude', '\n/factory-target/\n');
      JS
  - name: Setup Node
    uses: actions/setup-node@v4
    with:
      node-version: 24
  - name: Setup pinned package manager without running target scripts
    uses: pnpm/action-setup@v4
    with:
      version: 10.26.1
      run_install: false
      dest: ${{ runner.temp }}/gh-aw/pnpm-10.26.1
  - name: Expose pinned pnpm on the sandbox tool-cache search path
    run: |
      bin="$RUNNER_TOOL_CACHE/factory-pnpm/10.26.1/bin"
      mkdir -p "$bin"
      ln -s "$RUNNER_TEMP/gh-aw/pnpm-10.26.1/node_modules/pnpm/bin/pnpm.cjs" "$bin/pnpm"
      test "$("$bin/pnpm" --version)" = 10.26.1
  - name: Verify the approved target without executing its code
    id: target
    run: |
      node --input-type=module <<'JS'
      import { readFileSync, appendFileSync } from 'node:fs';
      import { execFileSync } from 'node:child_process';
      import { validateProjects } from './scripts/factory-projects.mjs';
      const catalog = validateProjects(JSON.parse(readFileSync('.github/factory-projects.json', 'utf8')));
      const project = catalog.projects.find((entry) => entry.id === 'mcp-typescript-sdk');
      const git = (...args) => execFileSync('git', ['-C', 'factory-target', ...args], { encoding: 'utf8' }).trim();
      const origin = new URL(git('config', '--get', 'remote.origin.url'));
      if (git('rev-parse', 'HEAD') !== project.baseline ||
          origin.protocol !== 'https:' || origin.hostname !== 'github.com' ||
          origin.pathname.replace(/\.git$/, '') !== `/${project.repository}`) {
        throw new Error('Checkout does not match the approved project and baseline.');
      }
      const manifest = JSON.parse(readFileSync('factory-target/package.json', 'utf8'));
      if (manifest.packageManager !== 'pnpm@10.26.1') throw new Error('The project adapter must be reviewed for this package manager.');
      appendFileSync(process.env.GITHUB_ENV, `FACTORY_START_SHA=${execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()}\n`);
      JS
post-steps:
  - name: Verify both read-only checkouts
    if: always() && steps.target.outcome == 'success'
    run: |
      test "$(git rev-parse HEAD)" = "$FACTORY_START_SHA"
      git diff --exit-code "$FACTORY_START_SHA"
      test -z "$(git ls-files --others --exclude-standard)"
      test "$(git -C factory-target rev-parse HEAD)" = "afbf9de8303246c7af7a60fa5baa5c85fe6e20db"
      git -C factory-target diff --exit-code HEAD
      test -z "$(git -C factory-target ls-files --others --exclude-standard)"
safe-outputs:
  staged: true
  create-issue: false
  report-failed-jobs: false
  threat-detection:
    max-ai-credits: 30
jobs:
  queue:
    runs-on: ubuntu-24.04
    outputs:
      allow: ${{ steps.selection.outputs.allow == 'true' && steps.budget.outcome == 'success' }}
    steps:
      - name: Checkout trusted controller policy
        uses: actions/checkout@v4
        with:
          ref: main
          persist-credentials: false
      - name: Check approved project queue
        id: selection
        uses: actions/github-script@v7
        env:
          FACTORY_ISSUE: ${{ inputs.issue }}
          FACTORY_CANDIDATE: ${{ inputs.candidate }}
          FACTORY_APPROVAL: ${{ inputs.approval }}
        with:
          script: |
            const { readFileSync } = require('node:fs');
            const { pathToFileURL } = require('node:url');
            const { resolve } = require('node:path');
            const { selectPilot } = await import(pathToFileURL(resolve('scripts/factory-projects.mjs')).href);
            const { verifyPilotApproval } = await import(pathToFileURL(resolve('scripts/factory-pilot.mjs')).href);
            await verifyPilotApproval(github, {
              issue: process.env.FACTORY_ISSUE, candidate: process.env.FACTORY_CANDIDATE, approval: process.env.FACTORY_APPROVAL
            });
            const items = await github.paginate(github.rest.issues.listForRepo, {
              ...context.repo, state: 'open', labels: 'software-factory', per_page: 100
            });
            const project = selectPilot({
              catalog: JSON.parse(readFileSync('.github/factory-projects.json', 'utf8')),
              projectId: 'mcp-typescript-sdk', issue: process.env.FACTORY_ISSUE.trim(), items
            });
            const fork = (await github.rest.repos.get({ owner: 'sidagarwal-labs', repo: 'typescript-sdk' })).data;
            if (!fork.fork || fork.private || fork.parent?.full_name !== project.upstream) {
              throw new Error('The selected repository is not the approved public upstream fork.');
            }
            core.setOutput('allow', 'true');
      - name: Enforce shared paid admission
        id: budget
        uses: ./.github/actions/factory-budget
        with:
          project: mcp-typescript-sdk
        env:
          GH_TOKEN: ${{ github.token }}
          FACTORY_ENABLED: ${{ vars.SOFTWARE_FACTORY_ENABLED == 'true' && 'true' || 'false' }}
  agent:
    needs: [queue]
    if: needs.queue.outputs.allow == 'true'
    timeout-minutes: 50
---

# MCP SDK factory pilot

Run the explicitly approved controller pilot issue `${{ github.event.inputs.issue }}`
for upstream issue `modelcontextprotocol/typescript-sdk#${{ github.event.inputs.candidate }}`
using GitHub Copilot CLI and the trusted adapter
`docs/factory-projects/mcp-typescript-sdk.md`.
The controller checkout is the working directory and supplies trusted profiles;
the public fork is a separate, pinned checkout at `factory-target`.

This is a **read-only, staged readiness pilot**, not permission to implement or
submit a fix. There are no upstream write tools, fork-write credentials, PR
outputs, recurring trigger, or publication switch. Never claim an issue or send
upstream comments. Do not run checkout-controlled scripts on the host: dependency
installation, build, lint, and tests run only inside the agent sandbox.

Delegate independent baseline validation to `factory-oss-validator`. Use scouts
only for useful bounded lookups. Evaluate only the upstream issue a human vetted
and named via the owner approval command in the controller issue. The scout is
only a prefilter, not evidence that a task is ready. If there is no such candidate, or
the approved-integrity filter prevents verification, report blocked; do not
search for a substitute. Check current contribution eligibility and AI disclosure rules.
Exclude issues already covered by proposed fixes, assigned work, or unresolved
design/reproduction requirements. Do not label an unexecuted hypothesis a bug.

Return one evidence-based readiness report for the approved controller issue.
Include baseline SHA, exact commands/results, actual roles/models, any failed or
unavailable checks, candidate evidence and duplicate searches, and the human
approvals needed next. If the baseline or eligibility checks fail, report
blocked instead of inventing successful completion. Do not create a patch,
modify accepted tests, open issues, or sign any legal attestation. A human will
post the final report to the controller issue after reviewing the run. Stop all
commands and await specialists before finishing.
