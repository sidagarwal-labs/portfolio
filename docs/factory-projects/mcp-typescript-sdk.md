# MCP TypeScript SDK: supervised pilot adapter

**Paused.** The project catalog stops scouting and paid admission, and the
pilot approval label is removed from [Portfolio #146](https://github.com/sidagarwal-labs/portfolio/issues/146).
Keep the workflow registered: the reporting CLI needs its name to retrieve
historic usage for the shared budget. No old candidate or command is pending.
To resume, review the pin, clear the catalog pause and restore the ticket's
`factory-pilot-approved` label. The remaining instructions apply only then.

The allowlisted checkout is the public owned fork
[`sidagarwal-labs/typescript-sdk`](https://github.com/sidagarwal-labs/typescript-sdk),
not an upstream write destination. The initial baseline is pinned in the
[project catalog](../../.github/factory-projects.json) and workflow. Moving that
pin requires a reviewed policy change and another baseline validation.

## Contribution policy

Recheck the current [SDK contribution guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/CONTRIBUTING.md)
and [organization AI policy](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/AI_POLICY.md)
before recommending work. The initial reviewed policy allows AI assistance but
requires disclosure of its extent, human understanding, rationale, and concrete
evidence. Significant changes require discussion. Contributors should coordinate
before taking issue work; issues needing confirmation, reproduction, or design
are not implementation-ready. No upstream communication is authorized by this
pilot, including an apparently harmless issue-claim comment.

`main` contains the v2 monorepo; v1 patches belong on `v1.x`. Do not mix branches.
Code uses Apache-2.0; documentation excluding specifications uses CC-BY-4.0.
Do not automatically sign attestations or submit upstream on the user's behalf.

## Baseline checks

Use Node 24 and the repository's pinned `pnpm@10.26.1`. From the controller's
working directory, inside the agent sandbox, run each line separately:

```sh
node --version
pnpm --version
cd factory-target && git rev-parse HEAD
cd factory-target && pnpm install --frozen-lockfile
cd factory-target && pnpm run build:all
cd factory-target && pnpm run test:all
cd factory-target && pnpm run lint:all
cd factory-target && git diff --exit-code HEAD
cd factory-target && git status --short
```

Require Node 24 and pnpm 10.26.1. If either version check fails or the command
is unavailable inside the sandbox, report blocked; do not enable Corepack or
install another package manager.
Capture actual exit results and test counts. Never treat missing dependencies,
network restrictions, skipped suites, or an infrastructure timeout as a passing
baseline. Do not repair a failing upstream baseline during this read-only pilot.
Use scoped commands only for additional diagnosis; they do not replace the
required baseline commands.

Tests belong under each package's `test/` directory, not beside source files.
Package roots must remain runtime-neutral; Node-only APIs belong in subpath
exports. Future proposed changes must evaluate compatibility across consumers,
target the correct package, and include independently derived regression tests.
This pilot does not yet authorize builders or modifying either checkout.

## Candidate selection and handoff

The [factory cycle](../../.github/workflows/factory-cycle.yml) checks the
[controller ticket in Portfolio](https://github.com/sidagarwal-labs/portfolio/issues/146)
about every six hours while enabled. It updates one bot comment. **Watching**
requires no action. The scout filters public SDK metadata deterministically:
unassigned bugs with contributor/ready labels, no unresolved design, proposed
fix, v1-only, excluded issue or sensitive category. It rotates through at most
ten leads per pass, rejects linked PRs, likely claims and incomplete timelines,
and checks PR titles/bodies for the issue number. This can miss work described
without a reference. It never forwards third-party text as agent instructions.

When **Owner decision** appears, the repository owner reviews the issue and
checks for competing proposals. In a **new comment in Portfolio #146**, not
upstream, use one line from the dashboard with the exact candidate number:

- `/factory approve-sdk N` confirms human vetting of the URL and duplicate
  evidence in the scout comment. It requests **one paid read-only validation**.
- `/factory skip-sdk N` retires the suggestion and resumes scouting. The
  controller remembers these owner decisions in the ticket history.

Commands are not shell commands. Edited comments, other users, other tickets,
old events, changed leads and superseded decisions cannot authorize a run.
Approval rechecks eligibility and the published budget, then the pilot verifies
the owner comment and rebuilds shared admission before inference. The run link
returns to the bot comment; inspect the staged result even after a green run.
No automatic paid retries. After a report or blocked attempt, skip that lead
to continue scanning or close the ticket to end the pilot.

The agent independently checks that
candidate against issues and open/recently merged PRs using the existing
approved-integrity filter. If the candidate is missing or the filtered evidence
is insufficient, report blocked rather than choosing a substitute. The task
must be small, reproducible, and unassigned. Exclude authentication/security-feature changes
from this first pilot. Do not duplicate the already-covered SSE chunking issue
modelcontextprotocol/typescript-sdk#2661 or the cancellation issue
modelcontextprotocol/typescript-sdk#2165 without new, independently verified
evidence that existing proposals do not address it.

The report must distinguish observed failures, possible improvements, and tasks
needing upstream clarification. List the policy/duplicate checks and their time.
Upstream coordination still needs separate human permission and disclosure,
not automatic submission. Any future code-building adapter needs
its own immutable-test, patch-scope, and exact-head review gates first.
