# Portfolio software factory

This is a small **GitHub Copilot CLI** factory hosted in GitHub Actions, not a
Claude Code integration. You do not need an Anthropic account or a separate model
API subscription. The website itself is unchanged by installing the factory.

## The loop

```text
manual run / opt-in daily schedule
  -> skip when a factory issue or PR is still open
  -> host browser diagnostics + unchanged view tests (before AI)
  -> baseline tests + a small browser investigation
  -> reproduce ONE defect
  -> design + codebase-impact checkpoint; direct fix vs targeted refactor
  -> regression test fails before the fix
  -> minimal fix + regression passes + full test suite
  -> whole-diff self-review: design, affected consumers, technical debt
  -> preview, or a draft PR
  -> human marks Ready for review -> independent CI -> human review/merge
  -> existing Pages deployment -> next cycle
```

An uncertain or subjective improvement becomes a finding issue instead of a
code change. "Nothing worth changing" is a valid result. No automatic merging,
deployment, upstream contributions, or infinite repair loop is configured.

The workflow source is
[portfolio-factory.md](../.github/workflows/portfolio-factory.md).
GitHub Agentic Workflows (`gh-aw`) compiles it into
[portfolio-factory.lock.yml](../.github/workflows/portfolio-factory.lock.yml),
which GitHub Actions executes. Commit **both** files; do not hand-edit the lock.
Keep the generated `.github/aw/actions-lock.json` action pins and `.gitattributes`
entry with them.
The framework handles the sandbox, inference authentication, threat detection,
limited publishing permissions, run artifacts, and usage reporting.

One agent performs several roles in sequence. More agents are not automatically
better: first learn whether a good reproduction and test can reliably constrain
one agent. The persistent memory is reviewed code, regression tests, and GitHub
issues/PRs, not an unreviewed private agent diary.

## Quality is more than green tests

The [design and engineering contract](design-engineering.md) is the maintained
reference for both the factory and human reviewers. It maps the active design
tokens, intentionally different views, and shared behavior to their source.
It is not a new visual redesign or a requirement to build a component framework.

Before changing code, the agent must trace affected consumers, reuse existing
patterns, compare a direct fix with a targeted refactor, and account for debt
removed, introduced, or deferred. A small refactor is preferable when it removes
the cause and simplifies the affected code; unrelated cleanup and speculative
abstractions are not. A coherent fix that exceeds the scope becomes a proposal,
not a smaller but brittle workaround.

PRs must include design and codebase-impact sections, relevant before/after
visual evidence, compatibility checks, and a final whole-diff self-review.
Missing evidence or an unresolved quality concern means a finding instead.
Reviewers should reject a technically green PR that violates this contract.

These are **agent instructions and human acceptance criteria**, not proof of
quality or a deterministic design checker. The current agent reviews its own
work; there is no separate builder/reviewer/fixer pipeline yet. Independent CI
checks behavior, and threat detection is not a maintainability review. A human
still reviews design, code structure, and the final diff before merging.
Visual evidence can be uploaded once per run from
`.playwright-cli/factory-*.png` with seven-day retention; it is not part of the
source patch. A previewed upload request is not a published artifact.

## Authentication and cost

### Use the Copilot seat on your account

The initial configuration deliberately uses the documented **user-token path**,
so inference authenticates as the account with your company-provided Copilot
seat. Employer approval and the account's Copilot/organization policies must
permit personal-repository automation.

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new).
2. Select your **user account** as resource owner. Grant **Account permissions ->
   Copilot Requests -> Read**. Do not add repository write permissions for this
   inference token. Set an expiration and plan to rotate it.
3. In this repository's **Settings -> Secrets and variables -> Actions**, add the
   repository secret **`COPILOT_GITHUB_TOKEN`**. Never paste the token into chat,
   source files, command-line arguments, logs, or an issue.
4. The built-in, short-lived `GITHUB_TOKEN` separately handles repository reads
   and safe-output publishing. No repository-write PAT is required.

The workflow sets `copilot-requests: none` to select this path explicitly.
Do not change it to `write` expecting it to keep using your PAT: gh-aw ignores
`COPILOT_GITHUB_TOKEN` for inference when that permission is `write`.

GitHub's CLI-in-Actions documentation describes a tokenless `GITHUB_TOKEN` path,
including owner-seat billing for personal repositories, while gh-aw's
authentication documentation currently describes that path as organization-only.
This setup avoids that documentation discrepancy. Tokenless auth can be evaluated
later with a separate trial and verified billing attribution.

Current Business/Enterprise billing uses pooled **AI credits**, not a guaranteed
personal bucket of free CLI tokens. Your administrator's policy and budget still
apply. Actions runner compute is separate from inference; public-repository
standard hosted runners are generally free, but confirm your account's billing.

Initial controls:

| Control | Setting |
| --- | --- |
| Recurring AI | Off unless `SOFTWARE_FACTORY_ENABLED=true` |
| Schedule when enabled | Daily at 14:43 UTC; GitHub may delay scheduled runs |
| Manual default | Preview; no issue/PR writes |
| Overlap | One run at a time |
| Backlog | An open `software-factory` issue or PR pauses new work |
| Main agent | 45-minute agent step (60-minute job), 60 turns, 150 estimated AI credits |
| Threat detection | Separate 30 estimated AI-credit allowance |
| Daily workflow guard | 300 estimated AI credits over the preceding 24 hours |
| Output | At most one draft PR and one issue allowed by the framework; prompt requires either, not both |
| Patch | At most 6 files / 64 KiB; only `src/**` and `tests/e2e/**` |

These are operational guardrails, **not an exact dollar invoice cap**. gh-aw's
estimated credits can differ from provider billing, detection is separately
metered, and a daily admission check is not an atomic billing limit. Preview runs
also use credits. Set a stop-usage budget with the billing owner before recurring
runs; inspect the first few runs in the real billing dashboard.

## First hosted run

1. Review and merge the factory setup into `main`. GitHub must register the
   compiled workflow on the default branch before manual dispatch works.
2. Add `COPILOT_GITHUB_TOKEN` as above. Make sure Actions and the required
   GitHub/Actions actions are allowed by repository/organization policy.
3. For publishing, enable **Settings -> Actions -> General -> Workflow
   permissions -> Allow GitHub Actions to create and approve pull requests**.
   This setting permits creation; the factory has no approve or merge output.
4. Create the label **`software-factory`** if it does not exist.
5. Leave `SOFTWARE_FACTORY_ENABLED` unset. In **Actions -> Portfolio software factory ->
   Run workflow**, select `main` and leave **publish** unchecked.
6. Inspect the run summary, proposed patch/finding, test evidence, failures, and
   usage. A preview is not a PR, and a failed run is not evidence that the site
   passed. Even in preview, if the agent reports an incomplete result or the
   agent job fails, gh-aw opens an `[aw] ...` issue labeled `agentic-workflows`.
   That issue does not pause the factory; close it once the cause is fixed.
7. Once satisfied, run manually with **publish** checked. Review the draft PR or
   finding. On a PR, mark **Ready for review** yourself to trigger
   [Test portfolio](../.github/workflows/test-portfolio.yml), then wait for its
   `test` check before merging. **The Actions-token-created PR does not
   automatically start CI on creation.**
8. Configure a branch rule for `main` requiring the `test` check and human review
   if available for your repository. The setup files do not install branch rules
   or prevent a maintainer from bypassing them.
9. After confirming billing and several useful runs, add the Actions repository
   variable **`SOFTWARE_FACTORY_ENABLED=true`** to enable daily publishing.

Run summaries and retained agent artifacts are the audit trail; never rely only
on the agent saying "tests pass." The independent CI job has read-only repository
permissions and no Copilot secret. It reruns worker tests, script tests, and the
test-mode build plus browser suite on the PR merge ref.

### Review queue and stop switch

- A finding issue intentionally pauses the factory. Decide whether to implement
  it manually, close it with a reason, or remove its `software-factory` label to
  unblock new investigations. Removing the label does not approve the proposal.
- An open draft PR also pauses new investigations. Fix/review it rather than
  accumulating automated PRs. Closed/rejected items inform later runs.
- Disable recurring runs by deleting the variable or setting it to `false`.
  Manual dispatch still works. To stop everything, disable **Portfolio software factory**
  in Actions and cancel any running job. Disabling a workflow does not cancel an
  already-running job; it may still publish until cancelled.
- If auth, networking, accounting, or browser provisioning fails, inspect the
  Actions logs. Do not widen permissions or disable the firewall/detection to get
  a green run. Rotate/revoke the inference token if necessary.

## Editing and validating the factory

Install the GitHub CLI and the pinned extension (Linux, macOS, or WSL are the
documented authoring environments):

```sh
gh extension install github/gh-aw --pin v1.4.8
gh aw compile portfolio-factory
git diff --check
```

Recompile after frontmatter changes and inspect the generated permission and
trigger changes. The compiler pins actions; don't replace its output with a
hand-written approximation. Upgrading gh-aw is a reviewed change, not part of the
autonomous loop.

### Shell command allowlist

The agent runs unattended, so Copilot CLI denies any shell command that does not
match a `tools.bash` entry. Each entry becomes `--allow-tool 'shell(...)'` in the
lock file. The CLI splits a command line into commands and checks their normalized
identifiers, not full argument prefixes. For tools such as npm and gh, only the
first subcommand is part of the name (`npm run`, `gh pr`). A `:*` suffix covers
that command and its subcommands; it is not an argument-filtering mechanism.

- Use the recognized command identifier. `npm run test:e2e:*` matched neither
  `npm run test:e2e` nor `npm run test:e2e -- views.spec.ts`; the first hosted
  trial was denied every test command this way. `npm run:*` covers the needed
  scripts, and the prompt restricts which scripts may run.
- That prompt restriction is not a per-script security boundary: the allowlist
  also permits other npm scripts. Keep runs supervised while this remains a
  known limitation; do not enable daily publishing merely because tests pass.
- The diagnostic uses `npm run factory:browser-env` through that same verified
  rule. In the third preview, Copilot CLI 1.0.115 identified the direct
  `node scripts/factory-browser-environment.mjs` command as `node`, so a rule
  containing the script path did not authorize it. The npm entrypoint avoids
  granting arbitrary `node` execution; it does not broaden the npm permission.
- Copilot's permission help also makes clear that flags are not part of `curl`'s
  command identifier.
  Consequently, `curl --fail --silent --show-error:*` did not authorize `curl`.
  The maintained `npm run factory:preview-ready` task reuses the already approved
  npm rule instead of adding unrestricted curl execution.
- In the first trial, `cd ... && npm run ... | tail; echo ...` was denied only for
  `npm run`; `cd`, `tail`, and `echo` were already permitted. The prompt still
  asks for one plain command per call so logs are easy to audit.

After changing the list, search the lock for `--allow-tool` to confirm the
generated rules. A quick local check with `copilot -p ... --no-ask-user
--allow-tool 'shell(...)'` spends a few AI credits. On Windows the CLI parses
commands as PowerShell, which needs full-script approval for a bare `--`; the
hosted runner uses bash.

The explicit test-browser installation is intentional even though the compiler
warns about it: the repository's locked Playwright test runner and gh-aw's
exploratory Playwright CLI can require different Chromium revisions. Both install
into the compiler's `PLAYWRIGHT_BROWSERS_PATH`, which is available inside the
agent sandbox. Do not remove the test runner's browser merely because the
exploratory CLI has a browser.

### Browser discrepancies and readiness

The factory first records browser versions, actual rendered fonts, and sample
text widths on the ordinary runner, then runs the unchanged view suite there.
These setup checks must succeed before the agent starts. Inside AWF, the agent
runs the same [diagnostic](../scripts/factory-browser-environment.mjs) using
`npm run factory:browser-env` and compares the report at
`/tmp/gh-aw/portfolio-browser-host.json`, then runs the view suite.
The host uses `npm run --silent factory:browser-env` to keep that report valid
JSON without npm's command banner.
The probe makes no network requests and does not print environment variables.
Font samples are diagnostic evidence, not a substitute for testing the app.

The [paired hosted retrial](https://github.com/sidagarwal-labs/portfolio/actions/runs/48179418523)
confirmed the npm diagnostic runs inside AWF. The same Playwright 1.59.1 and
Chromium 147.0.7727.15 rendered every sandbox sample as **FreeSerif**, with width
186px. The host used DejaVu Sans, Liberation Sans, Liberation Serif, and DejaVu
Sans Mono, with widths 230.9375, 204.59375, 185.75, and 260.09375px respectively.
The host passed all 56 view tests; the sandbox passed 51 and failed five Search
phone checks (57px overflow and insufficient Library-chip visibility). Worker
and script tests passed. This establishes a rendering-environment mismatch,
not a validated product defect or proof that fonts explain every failure.

Trusted setup now copies the runner's font configuration into the existing
`/tmp/gh-aw` sandbox mount, dereferencing its configuration symlinks. It runs the
probe with that copy and requires byte-identical JSON to the untouched host
report before exporting `FONTCONFIG_PATH` and `FONTCONFIG_FILE` for later steps.
The copied configuration therefore must preserve host metrics, not replace
them with a preferred font. A Linux staging check confirmed that equality.
The [next hosted validation](https://github.com/sidagarwal-labs/portfolio/actions/runs/48183966738)
confirmed identical host/sandbox fonts and widths and all 56 view tests passing
inside AWF, alongside 56 worker and 11 script tests. No CSS or assertions were
changed to accommodate the discrepancy.

Exploration polls the preview's loopback HTTP endpoint with bounded curl retries
via `npm run factory:preview-ready` before navigation. That Ubuntu-runner task
preserves the original 2-second request timeout, 20 retries, and 30-second retry
budget. The first readiness denial was a **URL permission** request. The workflow
explicitly passes `--allow-url=http://127.0.0.1:4176` through `engine.args` for the
preview. This is a separate, protocol-and-port-scoped CLI approval, not a
firewall exception. The pinned compiler rejects ports in `network.allowed`,
so the external domain allowlist stays unchanged instead of granting all ports
on the loopback host.

The next run cleared that URL check but exposed a separate **shell permission**
denial for command identifier `curl`. The npm task addresses that remaining
identifier mismatch without a broad curl grant. Its request is expressly
approved, and the task must run without appended arguments. As with other npm
scripts, subprocesses are not individually approved by Copilot: this alias is
not an argument-filtering security boundary. Keep the existing supervised-run
limitation; no external domain, wildcard URL permission, or firewall bypass is
added.

Readiness neither configures nor verifies browser proxy topology. In an earlier
preview, the CLI browser's
`Browser.getBrowserCommandLine` inspection failed because `--enable-automation`
was absent. That inspection failure does not prove a missing proxy. Keep the
framework's stop-on-unknown-topology policy; do not disable the firewall, change
proxy settings, or claim public-site exploration succeeded without evidence.

The existing validation commands remain:

```sh
npm ci --legacy-peer-deps
npx playwright install --with-deps chromium
npm run test:worker
npm run test:scripts
npm run test:e2e -- --workers=2
```

Set `ONNXRUNTIME_NODE_INSTALL=skip` before installing on a Linux runner to avoid an
unneeded CUDA download. On Windows with older Node 20 builds, the shell does not
expand the unit-test globs; the equivalent PowerShell invocation is:

```powershell
$tests = Get-ChildItem 'scripts\test\*.test.mjs', 'workers\github-proxy\test\*.test.mjs' |
  ForEach-Object FullName
node --test @tests
```

For simultaneous worktrees, choose an unused `PLAYWRIGHT_PORT`. The factory uses
4175 for tests and 4176 for exploratory browsing, on an ephemeral hosted runner.
It never runs code on your personal machine on a schedule.

Useful monitoring commands after authentication:

```sh
gh aw logs portfolio-factory
gh aw audit RUN_ID
```

## Growing toward open-source contributions

Start with several reviewed portfolio cycles. Track reproducible findings,
accepted vs rejected PRs, escaped regressions, review time, and credits per
accepted fix. Improving those signals is more useful than increasing agent count.

Next, choose **one** upstream project and read its contribution and AI policies.
Run discovery in your own fork, reproduce an existing issue, and let the factory
propose a fix to your fork first. A human should review evidence, comply with
licensing/disclosure requirements, and explicitly approve each upstream PR.
Do not automatically submit across projects or give the portfolio factory a token
with broad access to other repositories. Cross-repository work requires a
separately reviewed workflow and narrowly scoped credentials.

## References

- [GitHub Agentic Workflows quickstart](https://github.github.com/gh-aw/setup/quick-start/)
- [Copilot authentication](https://github.github.com/gh-aw/reference/auth/)
- [Copilot CLI in Actions and billing attribution](https://docs.github.com/en/copilot/concepts/agents/copilot-cli/copilot-cli-in-github-actions)
- [Organization/enterprise usage-based billing](https://docs.github.com/copilot/concepts/billing/usage-based-billing-for-organizations-and-enterprises)
- [Cost controls](https://github.github.com/gh-aw/reference/cost-management/)
- [Why bot-created PRs do not automatically start CI](https://github.github.com/gh-aw/reference/triggering-ci/)
- [Staged previews](https://github.github.com/gh-aw/reference/staged-mode/)
- [The shared video: Build a Better Software Factory with Claude Code](https://www.youtube.com/watch?v=RiaTyJ2POVo)

The video is inspiration, not a dependency or a claim that its exact tooling has
been reproduced. This implementation uses Copilot throughout.
