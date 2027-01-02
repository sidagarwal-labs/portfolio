# Portfolio software factory

This is a small **GitHub Copilot CLI** factory hosted in GitHub Actions, not a
Claude Code integration. You do not need an Anthropic account or a separate model
API subscription. The website itself is unchanged by installing the factory.

For the first 2.0 rollout, see the [operating limits and changes](factory-limits.md),
[discovery memory](#discovery-memory) and [supervisor handoff](#inspecting-an-unreviewed-handoff).
Follow the [3.0 rollout tracker](factory-3.md) for evidence, read-only case
observations and the separately gated writing trial. The tracker does not authorize work.

## The loop

```text
manual run / opt-in hourly schedule
  -> trusted backlog and spending checks
  -> host browser diagnostics + unchanged view tests (before AI)
  -> first visit on a phone: find relevant work, understand Sid's role, open demo or source
  -> product explorer ranks opportunities, coordinator selects ONE outcome
       thinkers / scouts / isolated builders / independent test authors
       <-> evidence, design decisions, tests, and independent reviewers
  -> integrated patch + frozen regressions + focused red/green + review
       failed check / REVISE -> builder -> changed patch -> fresh evaluation
  -> durable approved checkpoint + safe-output draft or interrupted handoff
  -> separate baseline, full-suite CI and read-only tree attestation
  -> verify origin, publication and independent review of that patch
       verified rejection -> next eligible slot -> corrected replacement draft
  -> Ready -> heartbeat requests missing review and checks
       approvals arrive later -> revalidate the actual current merge
  -> clean external review + clean CI -> regular merge
  -> verify Pages deployment -> decisions and regressions inform the next cycle
```

Only Portfolio can autonomously change its default UX, including substantial
redesigns and new capabilities. These need a testable benefit, not an invented
bug. "Nothing worth changing" is a valid result. The coding agent cannot
merge its own work. Only the trusted release job can deliver an eligible fix.
The factory does not contact upstream or run an unbounded repair loop.

### What runs without an operator

[Factory cycle](../.github/workflows/factory-cycle.yml) is explicitly dispatched by
the 15-minute heartbeat on `main`. The dashboard refresh itself never
dispatches an agent. With `SOFTWARE_FACTORY_ENABLED=true`:

- **Portfolio:** each hourly slot starts at minute 21 UTC. On the first
  eligible heartbeat, a verified return or approved order can use the slot
  without waiting for a discovery cron that cannot carry its key. Only when
  the active backlog is empty does cron get a 30-minute head start before
  the controller can recover a missed discovery. All paid work requires
  fresh budget evidence.
  The trusted queue checks the slot again before inference. An earlier attempt
  (including manual, skipped or failed) suppresses discovery recovery. Late cron events
  do not authorize duplicate work. Keep the [slot offset](../scripts/factory-cycle.mjs)
  aligned with the compiled schedule. Recovery uses dispatch, so the shared
  queue check, not gh-aw's native daily guard, is mandatory.
- **First visit:** every discovery brief carries the same [primary question](design-engineering.md#first-time-phone-visitor).
  The coordinator tries the journey on a phone before exploring other topics.
  The explorer reports `Find:`, `Contribution:` and `Destination:` with
  observations or specific gaps. The host checks for all three in one
  completed explorer's final response, even for a no-change decision. It
  checks reporting, not whether the site passed. Independent tests and review
  challenge the evidence. A hold or targeted return does not start discovery.
- **Feedback:** the controller selects up to twelve recent closed Portfolio
  factory items authored by the owner or Actions. It passes only their IDs,
  outcomes and recognized topics to the coordinator, not issue text. The brief
  alternates pairs of improvement and repair slots. The explorer compares
  up to three user journeys, including promising adjacent opportunities.
  The focus and intent are suggestions, not permission to ignore a
  serious defect or change unrelated areas in one patch. Alternate
  slots favor areas with fewer recent resolutions and penalize declined
  proposals; a full rotation prevents starvation. The agent must use prior
  regressions and avoid repeating rejected proposals. The Portfolio room
  separates the primary goal from the rotating suggestion and live assignments.
  This is feedback through GitHub history
  and tests, not model retraining or self-editing permissions.
- **Draft CI:** after successful Portfolio execution, a new same-repository
  bot draft linked to that run can trigger `Test portfolio` on trusted `main`.
  It validates the draft identity and both merge parents before running the
  existing frozen-test and baseline/candidate checks without write credentials.
  Each beat also checks successful runs from the last day in case a completion
  event was missed. Incomplete run history stops recovery; unverifiable check
  history for one draft holds only that draft until the next beat. The draft
  check runs once per head. Just before dispatching, the controller re-reads
  the draft: a hold, push or move out of draft that landed while earlier
  attempts were read waits for the next beat. Ready PRs are reconciled separately on every heartbeat,
  even after that day or outside an hourly discovery slot. Each beat hands
  off at most one PR, preferring one whose request will actually be written
  over one that is only waiting. The test job
  never gets merge credentials. A trusted first-attempt draft check can
  also wake the current handoff early. That event never requests paid work;
  duplicated events and blocked reviews still go through the existing gates.
- **GitHub Spec Kit and Hugging Face Sentence Transformers:** the
  [contribution watches](#contribution-watches) check public metadata on
  dashboard refresh. Only a separate [fork team grant](factory-projects/fork-teams.md)
  can commission staged work. Upstream publication remains manual.
- **[Benchmark Reliability Lab](#benchmark-reliability-lab):** the dashboard
  watches a public grader report. A separate owner assignment can stage
  evidence for independent validation. The watch cannot start paid work.
- **Reticle:** [Portfolio #170](factory-projects/reticle.md) controls the
  staged fork repair. Run one no-inference fork baseline per pin.
  Every heartbeat checks eligibility and the dashboard screens recent reports,
  including untriaged issues. A maintainer assigning the designated issue to
  `sidagarwal-labs` automatically triggers one staged repair per issue and
  pinned revision, subject to the shared budget. Comments do not trigger it.
  The issue and comments are pinned as evidence. A separate runner checks
  the patch. Only [personal sign-off](factory-projects/reticle.md#personal-sign-off-and-fork-publication)
  on that validation can unlock one new branch on the owned fork. No upstream writes.
- **MCP TypeScript SDK:** [paused](factory-projects/mcp-typescript-sdk.md).
  Its scout and new validation requests stop, but the ledger still counts
  previous runs. Keep the workflow registered for reporting. Manually running
  **Factory cycle** reconciles eligible project work. It does not bypass
  project-specific approval rules or start a paid Portfolio investigation.
- **LLM research:** [work order #177](factory-projects/looped-compute-budget.md)
  uses the dashboard heartbeat to signal eligibility to a local GPU worker.
  Only fresh, separately published local observations indicate activity.
  It is not an Actions runner, a Portfolio repair or a hosted agent job.
- **Fourteen Nights (Room 08):** [blind calibration](https://github.com/sidagarwal-labs/fourteen-nights)
  is an independent local benchmark. `calibrationReport` enrolls only its public,
  dated [findings](https://github.com/sidagarwal-labs/fourteen-nights/tree/main/results).
  The room reads `results/factory-update.json` using the same four-field note
  validator as Looped Transformers. A note is not a worker heartbeat or permission
  to spend. The PC owns admission, scheduling, pause, credentials and checkpoints;
  neither the browser nor Actions can issue commands. No hosted budget, GPU order,
  self-hosted runner or new paid workflow is involved.

The workflow source is
[portfolio-factory.md](../.github/workflows/portfolio-factory.md).
GitHub Agentic Workflows (`gh-aw`) compiles it into
[portfolio-factory.lock.yml](../.github/workflows/portfolio-factory.lock.yml),
which GitHub Actions executes. Commit **both** files; do not hand-edit the lock.
Keep the generated `.github/aw/actions-lock.json` action pins and `.gitattributes`
entry with them.
The framework handles the sandbox, inference authentication, threat detection,
limited publishing permissions, run artifacts, and usage reporting.

The coordinator decides the roles, team size, order, and parallelism. There is
no fixed role DAG or separate scheduling service. It can ask several thinkers
or reviewers for independent perspectives, parallelize separable source work,
or keep tightly coupled edits with one builder. More agents are not a goal:
context duplication and integration also cost time and credits.

Reviewed code, regression tests and GitHub issues/PRs remain the source of truth.

### Discovery memory

Inspired by [Agensh's worker lifecycle and peer suggestions](https://agens-harness.github.io/project/v1-5/),
the factory keeps GitHub Actions, Copilot CLI, isolated writers and the current
delivery gates. A finished worker hands off its evidence, uncertainty and next
check. An out-of-scope suggestion goes through the coordinator to the owner,
who adopts it or explains why not. It never transfers ownership. A test author
gets only requirements, reproduction and unfixed source, not a builder's
solution or another explorer's interpretation.

**Observation only is the default.** For automatic discovery the host keeps
the mandatory three-part visitor check. From that same completed explorer it
can also record up to three `Probe: surface/action/condition result` lines
and a distinct `next` suggestion using the [controlled vocabulary](../.github/agents/factory-explorer.agent.md).
For example, `note/load/blocked gap` and `note/save/offline next` distinguish
an observed problem from a question nobody has tried. Only the normalized
tags and the trusted brief's intent and focus enter a `Discovery record:`
step name and summary. Missing or malformed tags produce a warning and
brief-only coverage, not a failed product check. The host and reader both
validate the vocabulary. No extra service, raw transcript, prompt, artifact
download or model invocation is needed.

The [replay](../scripts/factory-memory.mjs) reads existing job metadata before
the display cap. Eligible runs are successful first-attempt automatic main
discoveries with a successful CLI job. Older runs without a record are not
backfilled from titles or the current focus. At each start, compare **only**
previously finished explicit no-change runs on the same Git revision. Count
same intent and topic separately from overlap on an actual reported check.
Do not count an untried suggestion as coverage. These are observations,
not proven duplication or savings. Search by topic, condition, run ID or
base in **Factory maintenance**. The Actions run remains the evidence link.

Run `node --test scripts/test/factory-memory.test.mjs` to replay the five
historical matching briefs without GitHub access. Four repeated no-change
results cost about 1,064 estimated credits. The fifth followed a storage
investigation with [the fix for the misleading save hint](https://github.com/sidagarwal-labs/portfolio/pull/222).
A topic blacklist would have lost that fix.

**Advisory trial:** after inspecting the shadow data, an owner can set
`SOFTWARE_FACTORY_MEMORY=advisory`. Only automatic discovery with maintenance
and automatic delivery enabled can receive up to three same-revision notes
from the 12-run/24-hour eligibility check. The receiving queue reads job
evidence directly, never the public dashboard. Do not skip the primary journey,
retry paid work, or change scope on a note. Unset the variable to roll back.
Compare matching tasks at equal budgets: track verified deployments per
1,000 combined credits, first validation passes, controller-delivered repairs,
post-CI minutes and any missed regressions. Do not enable automatic suppression.

**Stop lessons are separate from discovery observations.** With maintenance
enabled, the paid queue sends up to three recent automatic Portfolio stops
to the next product team in `/tmp/gh-aw/portfolio-stops.json`. The dashboard
shows up to twelve from seven days. The [collector](../scripts/factory-memory.mjs)
matches first-attempt job IDs and revisions and maps failed steps to fixed
causes and remedies, with the run as evidence. It never copies logs, model
messages or PR text into these lessons. The team checks whether the advice
applies. It cannot change a test, authorize a retry or infer that a stop
was resolved. A supervised correction can count as superseding rather than
declining a prior proposal when the owner pins the actual merge in the
closure, the replacement links back and keeps all the original regression
blobs while addressing the same source.

### Factory maintenance

Open **Factory maintenance** below the rooms on the [dashboard](https://agarwal-labs.com/factory).
The [monitor](../scripts/factory-maintenance.mjs) runs on the existing
snapshot refresh, including every heartbeat, without a model call. It
reports the last observation, when the state was first seen, the evidence
run, time spent on no-change investigations, and work saved before review.
It keeps up to 12 recent stop transitions within seven days on `factory-status`.
Elapsed times are observations, not exact incident start times. A new job
is not proof of a fix. Older snapshots still work. A stale snapshot cannot
authorize a dispatch or show a verified health assessment.

Set `SOFTWARE_FACTORY_MAINTENANCE=true` alongside recurring AI and automatic
delivery to enable intervention. Turn it off to leave monitoring in place
without new diagnostic jobs, discovery cooldowns or paid maintenance. No
new token or runner is required. The dashboard never dispatches AI.

- **Observe.** Running and queued work, checks, reviews, holds, budget waits,
  the paused SDK pilot and missing Reticle assignment are not idle failures.
  The research check uses only the separate two-field report with its eight-minute
  expiry. It never contacts the local machine or changes the enrollment.
  Unverified, missing or expired evidence cannot authorize work on another project.
- **Diagnose.** A new unexpected episode (missing usage, failed setup,
  unreviewed work, failed checks, a long gap, an unverified adapter or
  a missing local report) runs the trusted factory script tests with synthetic
  inputs in a read-only job. Repeated observations link to the same check,
  including when a queued cron temporarily obscures the same failed run.
  Use the room's existing controller for the next authorized step; a
  failed fork build, stale signal or human decision is not an invitation to
  retry a fork push, restart a GPU, or edit an external repository.
- **Recover safely.** Retry an npm install once only on `ECONNRESET`,
  `ETIMEDOUT` or `EAI_AGAIN`, before inference. The Portfolio controller
  and receiving queue can retry a 502/503/504 metadata GET once, never a write.
  Otherwise only the [bounded retries](#bounded-retries) apply: work that never
  produced a result, never a failed test, review or completed session. Three consecutive paid no-change
  discoveries of the same `main` revision defer discovery for two hours from the
  last completion, a fourth for six and any later one for 24. A discovery with
  a result, a new `main` revision or a newer owner order restarts the count;
  verified repairs and approved orders never wait for it. The Portfolio room
  reports a long gap only two hours after both the last run and the cooldown.
- **Investigate and build.** With an empty Portfolio queue, the heartbeat
  can replace one discovery with a staged GitHub Copilot CLI investigation.
  Recheck up to 12 ordinary automatic main runs from the last 24 hours.
  Prioritize a verified interruption before review after 30 Copilot minutes,
  two failed installs, two runs with at least 35 Copilot minutes each, or
  three consecutive no-change results, in that order. Pass cause, run IDs
  and timing, not transcripts or the unreviewed product patch. The serialized
  queue verifies this evidence again. One paid assignment per 24 hours, at
  most once per cause in seven days; maintenance cannot trigger itself.
  One failed backlog preflight may defer the exact case to a later slot
  only when paid admission and both inference jobs verifiably skipped.
  A second failure stops it. No budget or eligibility gate is bypassed. Use the
  usual hourly slot, primary team, full reservation, shared ledger and
  limits. No separate spending pool. Subsequent discovery briefs include
  the empty-run streak, interrupted review count and number of slow runs
  to help reserve time. A verified interrupted handoff can also be slow.
  These counts do not add an assignment or extend a deadline.
- **Evaluate, then supervise.** `mode=maintenance` is bot-only and cannot
  publish. It runs Node checks instead of installing or testing the website.
  An isolated builder may propose changes only to `factory-cycle.mjs`,
  `factory-flow.mjs` or `factory-maintenance.mjs` in `scripts/`. A separate
  author supplies new `scripts/test/factory-maintenance-*.test.mjs` files.
  The trusted post-step verifies the roles and independent review of the
  exact patch (six files / 64 KiB). For maintenance only, a `REVISE`
  requesting more coverage can be addressed by a fresh independent author
  followed by a new reviewer. Both review inputs must be retained, the only
  difference must be added tests, and every original source and test blob
  must match. Source changes still need a builder; product approvals are
  unchanged. A no-op is legitimate. An approved
  `factory-maintenance-<sha256>` proposal is retained for seven days.
  [Independent checks](../.github/workflows/factory-maintenance-checks.yml)
  recheck the source, frozen blobs, digest and current base. An isolated
  runner must observe real assertion failures per file on unfixed code,
  then green on the candidate and the full script suite. Missing evidence,
  a changed base or a failed check requires inspection. Even a passing
  proposal needs a separate maintainer PR and normal review and CI.
  Verify the next affected run after deployment. No automated rewrite of
  the controller, its permission boundaries, budgets or workflows.

### Portfolio work orders

Finish first. Each heartbeat reconciles CI, review and delivery regardless of
the paid slot. Builders get a verified correction first, then the oldest
eligible owner order, with frozen tests, focused checks, independent review,
full CI and verified delivery. If none qualifies but any non-parked Portfolio
`software-factory` issue or PR remains open, **do not discover more work**.
Both the dispatch controller and the queue immediately before inference
enforce this, including for failed, exhausted, held and supervised work.
Do not retry an unchanged failure. Finish it under supervision or mark it
`parked` to defer it. Discovery waits, but not forever. After **12 quiet
hours** with no Portfolio dispatch, active Portfolio run or controller check,
and no live handoff or pending automatic correction, the heartbeat parks each
blocker unchanged for 12 hours, then discovery resumes on the next heartbeat.
Never parked: any bot PR whose handoff will act this tick (including every PR
the delivery scan left unevaluated behind a request), a bot PR whose native
CI is queued or running (a re-run keeps its original creation time) or whose
trusted draft or delivery check for its current head is still queued or
running however long ago it was dispatched, and the
order, finding or predecessor PR that an open, unparked Factory PR was built
from, because its handoff and delivery re-verify that provenance. Parking
that PR releases them on a later heartbeat. Just before labeling, the
heartbeat re-reads the item: a hold, new activity or closure since the queue
snapshot wins.
A Ready bot PR gets a short explanatory comment. A draft, finding or owner
order gets only the label: a comment would change a finding's repair or an
order's approval evidence, and would bar a draft's read-only reassessment
once it is unparked. An
owner order is parked only after its approval expired or was spent, never
while a conflict merely delays it: a verified empty claim keeps its same-key
retry and an interrupted claim may still hand off. An owner `hold` or `factory-hold` label is
an explicit decision: it still pauses discovery and is never parked
automatically, and it outranks `parked` if both are present. A held or parked
draft gets no draft check, so its service retry stays unspent until it is
resumed. Each heartbeat looks up the source run of every unheld open draft, so
a hold that outlasts the 24-hour completion window still resumes with that
retry. A draft whose reassessment that window already contains is left to the
reassessment, so it is checked once. The draft's check history is read across
pages; if it cannot be read completely, only that draft waits for the next
tick. Remove `parked` to resume review and delivery. Parking neither
grants approval nor releases reserved files to another writer. A parked and
then unparked finding keeps its repair. GitHub moves its update time, so the
controller confirms that the body was never edited and that the timeline holds
only mentions, subscriptions and `parked`, `software-factory` or project
labels. A rename, any other label or an edit still needs supervision. Other project
controllers, ordinary ideas and deliberately requested read-only assessments
remain independent.

`software-factory` is inventory. It is **not** permission to execute issue
text, and it does not claim a worker. Controller, cross-repository, telemetry,
shared-contract and existing-test changes stay supervised. A narrowly scoped
reporter proposal can be **built** on Actions, not published by the agent.
For the bounded product pilot:

1. The owner opens an unassigned, uncommented issue with measurable acceptance
   criteria, `software-factory` and exactly one line such as `Factory scope: writing`.
   Scopes are `writing`, `robotics`, `factory` (room UI only) and `live`
   (the live data pages). Other features import some `live` helpers, so an
   order must not change their behavior without coordination.
   An optional `bug` or `enhancement` and `factory-project:portfolio` are fine.
2. Apply `factory-ready` **last**, as the owner. The controller verifies the
   GitHub label event, owner, title and body; a number, comment or PR body
   cannot claim a worker. Edits require renewed approval. A lock, assignment,
   comment, `factory-hold`, `parked` or unexpected label prevents pickup.
   Remove `factory-ready` to withdraw approval, including during validation.
3. The trusted controller chooses the oldest eligible disjoint order. The
   auto-dispatch title binds the issue, scope and approval digest to its
   immutable Actions run ID. Serialized admission uses complete seven-day
   history and the first run ID as the winner. An owner approval lasts six
   days, permits one paid first attempt, and grants a 90-minute build lease.
   A completed run whose order has closed releases its scope. Lease expiry
   releases the lane, not a free retry. An attempt whose agent never finished
   a session can earn one [bounded retry](#bounded-retries). An [interrupted order handoff](#interrupted-order-handoff)
   requires a separate switch and verified evidence of unfinished work.
   Inspect an exhausted attempt before explicitly renewing the label. Publication must finish within the
   lease; a later CI job rechecks the same order and approval.
4. Only `src/features/<scope>/` and new `tests/e2e/<scope>-*.ts` are eligible
   for a selected ticket. Use a separate `factory/` draft per job with
   `Closes #N`. Frozen tests, automatic scope, holds, collisions with other
   open proposals and rejected-parent evidence are checked per family.
   Targeted work may proceed alongside independent, non-conflicting CI.
   In `views`, reserve the exact owning directory, not every view. A phone
   test reserves its file, not all phone tests. Shared behavioral contracts
   still require coordination. A held checkpoint cannot block other families.

The [single-case trial](factory-3.md#one-writing-order-after-a-reviewed-week)
uses its own `case-writing` scope marker, fixed acceptance check, signed
approval and conditional claim. It cannot fall through to this normal route,
fund a repair or reassessment, or pair with another order, even if the trial
variable is removed. A failed trial needs an owner decision.

One paid team can run while independent CI handles a different candidate.
Only after that lane is working, `SOFTWARE_FACTORY_PARALLEL=true` permits
one additional Portfolio team. A primary order or a verified repair with
a retained patch can reserve two allowances. For a repair the queue checks
the input patch against the reserved contracts and records the exact eligible
companion key. If only one team fits, start just the primary. The controller
checks for the funded agent for up to two minutes; subsequent heartbeats can
still join it on the same revision. The second assignment must be a different
approved order with a disjoint contract. It cannot recruit another team.
The peer is not a second discovery, simultaneous repair, manual or OSS lane.
The primary keeps the shared group. Both admissions recheck capacity and
the peer must prove the successful paired reservation and live agent job.
Unknown activity elsewhere blocks admission. Disable the variable to revert
to one team. Final merge and deployment remain serialized.

### Coordinated work

`SOFTWARE_FACTORY_COORDINATED=true` routes new cross-room work through the
existing bot heartbeat. It does not create another cron or pay a model to
poll. The [scheduler](../scripts/factory-cycle.mjs) looks first for verified
maintainer revisions on enrolled forks, then eligible Portfolio corrections,
continuations and owner orders, then an assigned Reticle repair, invited
fork bugs, and finally Portfolio maintenance or exploration. One new room
is requested per beat, apart from the existing disjoint Portfolio companion.
Native Portfolio cron still has its own hourly slot and backlog guard. Fork
runs never consume that slot. Waiting for upstream permission, non-AI CI,
review and local training consume no hosted inference lane.

With automatic delivery and `SOFTWARE_FACTORY_PARALLEL=true`, up to four
independent paid teams can overlap: Portfolio primary, eligible disjoint
Portfolio peer and one per enabled Python fork. Turning off either control
returns staged fork work to the shared lane, even if the last dashboard
snapshot still shows parallel work enabled. It does not revoke a separate
fork grant or cancel running sessions. Reticle uses the shared primary lane
with no concurrent exception. The paused SDK and local GPU keep their own
authority boundaries.
An empty room is not an instruction to invent work.

The Portfolio engine serializes **admission**, not agent execution. A live
reservation requires the exact first-attempt main workflow, a successful
queue and funded-room step, and the corresponding active agent job. The
published screen and paid queue cover the greater of observed spend or the
full reservation, including any promised peer. A missing proof, expired
90-minute activity window, duplicate room, unverified foreign job or any
other missing usage blocks overlap. Actual usage remains incomplete while
agents run. The ledger counts each run only once.

The two Python rooms share this engine but have separate grants, concurrency
groups, limits and isolated validation. See the [operator and worker
contract](factory-projects/fork-teams.md). Enabling coordination does not
enable either grant, change Reticle's assignment rule or authorize publication.

### Staged research reporter orders

Use exactly `Factory scope: research-reporter` on an owner order with the
same final `factory-ready` approval. This reserves the **factory** contract,
including the room, so two teams never own the same UI. Only the bot's
matching lease may request `mode=reporter`, with publication off. The hosted
specialists use synthetic observations, not the local monitor or GPU. They
can propose changes to the Portfolio reporter, its guide, room component,
signal validator and CSS, with new `factory-research-*` Node and browser
tests. No existing tests, enrollment data, worker, permissions or workflow
edits. The normal product writer and automatic delivery scopes do not expand.

The host checks the exact patch, file roles, tests and reviewer digest and
stores `factory-supervised-<sha256>` for seven days. This is not an approved
automatic checkpoint. A supervisor verifies the order, source, receipt,
frozen files and patch against current main, reproduces red/green with
synthetic data and submits a separate ordinary PR for full CI and independent
review. Deploy the reader before updating an existing local reporter. No
Actions job connects to the machine or starts or stops research.

### Returning a supervised product draft to a hosted team

If an interrupted run left a supervisor with a reconstructed product draft
and a new counterexample, keep the draft unmerged. On an open, unlocked,
single-commit owner draft with the sole `software-factory` label and
`[factory] ` title prefix, put `## Supervisor verdict: REVISE` and the
specific counterexample in the PR body. After the manual budget check,
only the owner may dispatch `mode=supervised` on `main` with `publish=false`
and `repair=<PR number>-<head SHA>-<SHA-256 of exact PR body>`. Leave issue,
order and peer empty. One attempt per head in the seven-day history; a body
edit does not authorize a duplicate. No parallel or auto-publication lane.

For the [reassessed bot draft #230](https://github.com/sidagarwal-labs/portfolio/pull/230)
only, the original PR body remains pinned. After the detector hold was
resolved, an independent GitHub Copilot review found a reproducible second
click on a restored window control. Use the SHA-256 of the separate
[owner verdict](https://github.com/sidagarwal-labs/portfolio/pull/230#issuecomment-7873901148)
in the supervised key. The queue requires that unedited note to be last,
the sole exact-head review thread to remain open and unchanged, the original
draft identity and only `software-factory`. A failed review request is not a
finding. This grants staging only; preserve both original specs and publish
a reviewed correction as a replacement, not a push to the bot branch.

After integrating a staged correction, an unresolved GitHub app finding on
the **new head** can go back to the hosted factory on the same PR. Reproduce the
finding, convert the PR back to draft and pin the updated supervisor brief
as above. A multi-commit draft must descend from the previous assignment's
input and match that assignment's successful supervised artifact for this PR
byte-for-byte, including all carried tests. The queue verifies the app
summary and inline finding, checks for holds, and compares the entire PR
from its merge base, not just the last commit. An unrelated main update is
allowed only if the canonical patch reproduces unchanged. Missing evidence
or an expired proposal stops the return before paid admission.

The host checks the draft identity, ancestry, scope and other contracts
before shared paid admission. The worker receives the canonical proposal and
bounded feedback, freezes the tests on resume and returns a changed patch
for independent review. A `factory-supervised-<sha256>` artifact must match
the signed-off digest, input and frozen files. The supervisor must recheck
the original brief, draft and head before integrating and running fresh CI.
The staged result itself never grants publication, delivery or issue closure.

### Durable reviewed candidates

Before integrating a new browser spec, run
`npm run factory:workspace -- check author <workspace-id>`. This checks
the writer's provisional files together with the accepted specs and helpers
against clean, unfixed source. Require a real assertion failure in each
proposed spec file (exit 1 and the structured report). A previously accepted
regression cannot supply that evidence for a new file. Passing controls can
accompany its failing case. A navigation timeout, missing report or invalid
baseline leaves the writer active. Return that evidence to the same author
and repeat the preview; the builder may not edit tests. The CLI requires
the exact previewed bytes before integration freezes the files.

`npm run factory:workspace -- check baseline tests/e2e/<name>.spec.ts`
and `check candidate` build and verify actual Playwright JSON, return the
real test status (1 for a reproduced assertion, 0 for a clean pass), and
summarize at most five failures. Never pipe a test through a log filter.
The focused baseline always uses a disposable worktree at the recorded
starting commit, even after `resume` or a second builder. It brings over
only accepted new and carried tests and helpers, verifies their fingerprints
and links the sandbox's staged dependencies for that check only. It never
swaps the candidate's files or index. The candidate runs in the integrated
checkout. Repeat the combined baseline when the tests change, not for a
source-only revision. Independent CI still installs the original lockfile
in its own clean baseline.

Use file paths and short counterexamples in specialist handoffs. Initially
reserve about 250 of the pooled agent credits for closing work, not another
full suite or speculative investigation. This is planning guidance, not a
provider stop control.

The workspace writes the digest-addressed diff **before review**. The trusted
host reconstructs it as Git data, verifies the independent completions and
scope, and saves only the canonical patch and a receipt with original base,
run/order, SHA-256, tree, verdict and frozen test/helper blob IDs for seven
days. No paid terminal call is required. A normal safe-output draft goes to
the usual validation, handoff and delivery jobs. If a reviewed candidate
ends in `report_incomplete` or missing terminal output, the completion
controller or heartbeat requests one validation by source run and digest.
The test and attest runners independently restore the bytes and require
tree agreement. No privileged runner executes the candidate. An exact
assertion failure can yield one bounded return. Infrastructure errors, a
lost receipt or a changed patch require investigation. Without a confirmed
safe-output publication, green CI is evidence for supervised publication,
**not** authority to create a branch or merge.

If automatic work stops **before any review**, look for the seven-day
`factory-unreviewed-<sha256>` artifact on the source run. It requires both
writer roles to finish and a recorded `factory:workspace -- review` command
after the last writer. This command prepares a patch; it is **not** a
reviewer's verdict. The host checks scope and saves just `candidate.patch`
and `receipt.json` with `UNREVIEWED`, never a pending validation or return.
It cannot start CI, spend another attempt, or authorize publication. A
maintainer must check the original assignment, base, digest and frozen blobs,
review the contents as untrusted data, reproduce red/green on isolated
source and obtain fresh independent review and full current-tree CI before
merging a supervised PR. A no-op, issued proposal or reviewer rejection
does not use this path.

### Inspecting an unreviewed handoff

**Factory maintenance** checks only metadata for up to five retained
pre-review handoffs. A missing, expired or ambiguous artifact is unverified.
Check the original first attempt, trusted workflow revision, job steps,
assignment and hold status in Actions. Confirm the exact artifact name,
source run ID, original 40-character Git SHA and 64-character patch digest
there, not from a peer note. Download only `factory-unreviewed-<digest>`
into an empty directory outside the checkout. Use a trusted checkout with the
original Git base available. For example, from PowerShell:

```powershell
gh run download $runId --repo sidagarwal-labs/portfolio --name "factory-unreviewed-$digest" --dir $emptyDirectory
node scripts\factory-checkpoint.mjs inspect $emptyDirectory $runId $base $digest
```

The inspector checks the receipt, original Git tree reconstruction, canonical
patch, automatic file scope and every frozen test/helper blob in a temporary
index. It does not check out candidate code, run it, stage changes in your
index, contact GitHub or authorize any action. The result is **UNREVIEWED**.
Give the pinned report to a fresh reviewer rather than reconstructing a
writer's conversation. Independently verify provenance and current constraints,
reproduce the baseline, test in isolation and follow ordinary supervised PR
review and CI. An inspection is not a pending checkpoint or a retry key.

### One funded continuation

`SOFTWARE_FACTORY_CONTINUATIONS=true` permits a **deliberate** handoff
from automatic discovery, never a generic retry of a failed job or a legacy
`factory-unreviewed-*` artifact. Before any reviewer starts, both independent
writers must have finished. The coordinator prepares the exact scoped patch
and reports incomplete with its digest and a concrete next check of at most
500 characters. The trusted post-step verifies the visitor assessment and
last workspace result, and records `factory-continuation-<sha256>` separately.
The receipt says **UNREVIEWED**, not approved.

Only the same main revision and complete original agent, queue, detection,
safe-output and incomplete-result evidence can yield one `continue` key.
An upload followed by a failed agent job or missing conclusion evidence
remains available for inspection, but cannot fund a continuation.
The next eligible slot pays for a new team only after normal admission.
The queue and attester independently reconstruct original evidence, frozen
test blobs and the patch in a temporary index. A new independent test author,
meaningful source change, fresh digest-bound review, red/green checks and
all CI and release gates remain mandatory. A continuation cannot request
another continuation. A later independently rejected *changed* revision
can still use the ordinary repair process. Disable the switch to hold the
path, including any pending evidence that relies on it.

### Interrupted order handoff

`SOFTWARE_FACTORY_ORDER_HANDOFFS=true` is a separate, default-off recovery
policy for ordinary owner orders. With recurring work and auto-delivery
enabled, the next eligible heartbeat can request one
`Portfolio order <approval-key> resume <source-run>` preflight. This includes
eligible orders still in the current approval window when the switch is
enabled. No relabeling, manual dispatch, rerun or second dispatcher is needed.

- Only the original, unpaired bot dispatch on main qualifies. Require the
  same open, unedited, comment-free grant, complete history, no conflicts,
  successful admission, at least 35 minutes of successful CLI execution,
  clean detection, successful safe outputs and a confirmed incomplete stop.
  A cancellation, failure during setup, no-op, publication, retained patch,
  reviewer return, staged reporter, trial or resumed order is not eligible.
- The read-only [queue](../scripts/factory-orders.mjs) rechecks the live
  grant and source. **Before paid admission**, [the verifier](../scripts/factory-order-handoff.mjs)
  checks the original detector, output receipts, workspace ownership and
  completed writes. A writer must still have been active at the incomplete
  signal or the coordinator must explicitly mark the isolated handoff.
  Both roles must finish before shutdown. Any attempted preview, integration
  or review disqualifies these provisional inputs. Missing or ambiguous
  evidence stops before inference. Neither the issue nor a log message is
  authority to pay.
- Transfer only the scoped draft data through the existing one-day input
  artifact, with a digest. Never run recorded commands or send an old
  transcript to a new team. Restore each writer separately on the current
  unfixed checkout. New tests remain **provisional** until their independent
  author verifies real failures. When main has modified a source file, leave
  it intact; only that builder gets its previous edit suggestions as data.
  Never replace an existing test or a newly occupied path.
- One fresh primary reservation and lease, under the same limits. Start the
  independent author first. The new team must still integrate tests first,
  pass focused checks, independent review, full CI and all delivery gates.
  A second interruption requires inspection, not another paid repeat.
  Turning off the switch holds future handoffs and their delivery. Cancel
  any running work separately. Withdraw `factory-ready` to hold one order.

**Portfolio outcomes** links source and follow-up. An offer is not proof
the preflight passed. One case retains its first admission, intervening
blocked time and both charges. A handoff is not another verified delivery.

### Recovering a prematurely frozen provisional spec

An older interrupted job can have integrated a **new** spec before its
baseline timed out. Never change an accepted test, helper, published PR
or original return to work around this. Hold the affected issue. A
supervisor may recover an already-recorded correction by the same
independent test author only after verifying the original input and the
new independent REVISE, reviewing the correction for unchanged assertions
and reproducing both the proper red baseline and remaining candidate failure.

The temporary repository variable `FACTORY_PROVISIONAL_TEST` is a JSON
receipt: `source` (numeric run ID), `revision` (rejected patch SHA-256),
`file` (the new spec path) and `digest` (SHA-256 of the entire corrected
canonical patch). It contains no code, credentials or prompt. The queue
and independent attester separately reconstruct the failed baseline,
recorded author edits and unchanged source in temporary Git indexes.
Both require the original retained input and exact digests. An existing
file in that input is ineligible. Release the hold only after verifying
both paths. Accepted bytes are frozen again on resume; a builder must
still change source, pass the regressions, independent review and CI.
Remove the variable after delivery or withdrawal. If evidence is missing
or expired, stop rather than assuming the amendment was approved.

### Returning a rejected repair

**Within a run**, a candidate-only regression or `REVISE` goes back to an
isolated builder with the failed check, expected/actual behavior and reviewer
counterexample. An independent test author can extend coverage from the
unfixed baseline, never edit accepted tests. Iterate on distinct revisions
while the check is actionable and sufficient closing budget remains.
Rebuild and test the changed patch, get a fresh digest-bound review and send
it to full CI. An approval without a new builder after `REVISE` is not enough.

**Between runs**, with both recurring AI and automatic delivery enabled, the
[return selector](../scripts/factory-repair.mjs) gives a verified correction
priority over discovery. It recognizes:

- **Findings without a patch:** one unedited, unlocked and uncommented
  automatic bot issue published by the matching successful safe-output job
  can receive a fresh investigation on current `main`. Bind the attempt to
  its title and body. No previous test or fix is assumed. Reproduce it and
  require all normal tests, design review and delivery gates. A missing or
  expired rejected patch cannot become a fresh finding by this path.
- **Unpublished proposals:** an automatic finding with a `Factory return:`
  marker and matching retained candidate. `tests` requires a fresh Playwright
  assertion report; `revise` requires the independent reviewer's exact verdict.
  If the coordinator loses its terminal output after that verdict, the host
  can recover the same rejected candidate without a ticket. The post-step
  checks the canonical diff on the original base and retains only that
  in-scope patch for seven days. An explicit REVISE can retain the last
  reviewed digest, not later unreviewed edits. An `[aw]` incident alone
  is never a ticket.
- **Draft failures:** trusted baseline checks passed, but the exact-head
  candidate suite failed by assertion. The separate read-only `attest` runner
  must verify the original publication, patch and review, and classify the
  failed report. A successful classification does **not** make CI green.
- **Ready PRs:** CI and attestation passed but the installed review app
  completed its review with findings and matching inline feedback on this
  exact commit. Verified assertion failures during current-base validation
  also return with that evaluation's report. Missing reviews and workflow
  approvals are [delivery waits](#automatic-portfolio-delivery), not reasons
  to edit the code. A deployment failure never starts a repair.

The original must be automatic and unequivocally linked to its own family.
A manual origin, changed revision, human intervention, extra label,
incomplete evidence, setup failure,
blocked review or expired checkpoint is not authority to start a repair.
An unpublished checkpoint requires its unchanged original base. A numbered
rejected patch can follow unrelated main changes only with proven ancestry
and the exact canonical patch on both bases before spending and at attestation.
No SDK work is eligible. The controller uses the existing hourly slots, not
a new paid timer. The one exception for an occupied slot is a native cron
whose queue skipped paid admission and whose agent **and** detection jobs
were demonstrably skipped. The heartbeat can then dispatch the keyed repair
or approved order immediately. Both the published budget check and the
authoritative shared paid admission still apply.

The `Portfolio repair ...` run name records the failure type, original item
(zero for an interruption), source and evaluation IDs and rejected revision.
The queue verifies those against GitHub, not a requester's assertion. The
controller funds a particular rejected revision only once. Before dispatch
it checks the full reservation, not just whether the ledger is below the
threshold. The queue rechecks actual usage. A first-attempt bot run that passed
the backlog check and failed solely at budget admission can defer its key.
The first dispatch of a repair key can also defer once if only backlog
preparation failed and budget admission was skipped. Both paths need evidence
that **both** inference jobs were skipped. The original dispatch still occupies
its hourly slot. Missing evidence never grants a retry.

If another writer starts but never reaches review, the host can still
retain the exact last independently rejected digest, not the unreviewed
checkout. After a paid attempt the controller follows the verified family, not just
the latest run title. A changed patch with a fresh independent `REVISE`
or a replacement draft with a newly attested failing assertion or exact-head
review finding can start the next round. Every round requires fresh capacity
and complete seven-day evidence. Repeated revisions, missing proof, expired
artifacts, human holds or no actionable result stop the loop. Pin all
predecessor branches at merge and retire them only after deployment.

The trusted queue supplies the rejected patch and bounded feedback as data.
It transfers the verified patch through a one-day run artifact, not a large
environment variable. A finding with no candidate skips patch restoration.
After testing the unchanged baseline, `npm run factory:workspace -- resume`
loads it in the sandbox. Builders start from that candidate; the original tests
and helpers are frozen. A new draft must change source, preserve every carried
test byte and pass its own baseline, candidate, specialist and GitHub reviews.
Attestation checks those bytes independently from Git. Delivery checks the
parent again and includes its head in the atomic ref check. A finding closes
via the replacement merge. A failed PR remains available until the replacement
deploys, then the controller links and closes it as superseded.

### Recovering an out-of-order review

GitHub can publish a draft even if the worker's final evidence check fails.
An approval followed by an explorer assessment is **not** valid, even if
the diff stays unchanged. The workspace reports `requiresExplorer` on the
whole patch, including carried tests. Wait for the assessment before
starting a reviewer; if it was late, obtain a fresh verdict in the same run.

If that did not happen, with recurring AI, automatic delivery and maintenance
enabled the [controller](../scripts/factory-reassessment.mjs) can request one
bot-only `mode=reassess` in a normal Portfolio slot. It checks the specific
failed post-step, confirmed first-attempt bot publication, unheld draft,
prior repair family, budget and seven-day attempt history. Before inference,
the queue verifies the detector, original writers, exact digest, original
approval, late assessment, frozen tests and byte-identical replay on current
main. A failure elsewhere, early interruption, missing explorer, rejected
patch, changed head or missing evidence is not permission to spend.

The staged team reads the diff as data. It runs no candidate code, writes
nothing and cannot publish. A fresh explorer must finish **before** a new
reviewer starts. Only a staged no-op and exact independent approval can
request ordinary CI on the original head. Attestation replays both sessions
and both detectors. The original run stays failed; no failed check is
converted to a pass. A second attempt after a completed session, a new
objection or incomplete evidence stays held for inspection; only an attempt
verified [empty](#bounded-retries) earns one retry. Final external review, native CI, current-tree
validation and atomic branch checks still apply.

### Automatic Portfolio delivery

Set both repository Actions variables `SOFTWARE_FACTORY_ENABLED=true` and
`SOFTWARE_FACTORY_AUTO_MERGE=true` for automatic delivery. Only Portfolio
cron and bot recovery proposals are eligible. No self-approval of a PR,
repository auto-merge setting or branch-rule bypass is used.
Manual dispatches by people, ordinary PRs, SDK work and design previews are
excluded. **Test portfolio** has separate validation, handoff and release jobs:

1. **test** starts on trusted `main`, verifies the draft, checks both parents
   of the merge ref and runs the independent baseline and full candidate
   suites. This is the only job that runs candidate code.
2. **attest** uses a fresh read-only runner, including for classification of
   candidate failures with a report. It verifies successful first-attempt
   source jobs (or the two-part ordered review proof above), the publication base on current main history, the confirmed safe-output PR number and commit,
   the builder and test-author completions, and the independent reviewer's final
   `FACTORY_REVIEW APPROVE <sha256>` line. It recomputes the digest from Git
   without checking out the proposed branch. Automatic scope is TS/TSX/CSS
   under `src/` excluding content, plus new TypeScript browser tests/helpers.
   The agent evidence is read as data, never executed or republished.
3. **handoff** runs only after successful initial checks and attestation.
   It promotes the single bot draft, then exits. It does not hold a runner
   waiting for an external service or report a merge. The [heartbeat
   controller](../scripts/factory-handoff.mjs) revisits Ready proposals and
   recognizes earlier timed-out promotions with the same verified evidence.
   It requests a missing Codex review once, retries a failed one within the
   [bounded policy](#github-approval-and-review-requests), checks the separate native PR run
   and keeps checking for late results. A request is **not** a verdict.
4. With a completed finding-free app review on the exact head, successful
   native CI and a clean merge, the controller requests one fresh validation
   on `main`, pinned to the original validation and observed GitHub merge
   preview. A clean preview can still have an old first parent. If that
   parent is an ancestor of live `main`, **test** and **attest** independently
   rebuild the merge with Git, without changing the PR branch. Both jobs must
   agree on the exact tree and the parents must be the tested `main` and the
   original PR head, in order. The original commit must still directly descend
   from its publication base. The canonical patch on the current base must
   match the originally reviewed SHA-256 byte for byte. A different diff,
   conflict or failed check cannot inherit approval. If `main` moves again
   during checkout or after clean validation, one more integration on the
   new base is allowed. During checkout, the trusted guard or merge checkout
   must itself fail because the same draft now sits on another base and say so
   in **Report that main moved before validation**, and GitHub's activity log
   must show main leaving the dispatch base before the check failed. That
   includes GitHub refreshing the merge preview for the same head onto a newer
   `main` before the checkout fetched it. An
   unrelated guard or checkout failure while main advanced is not drift.
   Failed tests are never retried this way; a check or
   delivery run lost to the runner or a service gets one [bounded retry](#bounded-retries).
5. **deliver** runs only after the fresh validation and attestation. A clean
   runner uses only trusted base code and no downloaded artifacts. Requested
   changes, open threads, required reviews, failed checks, changed revisions,
   missing evidence or extra labels prevent delivery. On this unprotected
   Portfolio branch the controller builds a regular two-parent merge commit
   from the exact tested **merge tree**, not the potentially older PR tree.
   If GitHub still has the stale preview, the release job recreates the tree
   from the current base and the verified Git blob IDs supplied by **attest**.
   A different tree ID stops release, even if the preview has since refreshed.
   GitHub's PR merge endpoint pins only the head, so the
   controller uses [atomic ref comparisons](https://docs.github.com/en/graphql/reference/git#updaterefs---mutation)
   for **both** base and head, without force. If that update fails, it is
   drift only when GitHub gave its generic untyped answer to a stale comparison
   ("Something went wrong while executing your query", with no type, path or
   code), main alone moved, and GitHub's activity log shows another
   push, not this merge, replacing the validated base before GitHub answered.
   That answer is taken from [GitHub community reports](https://github.com/orgs/community/discussions/213210),
   not documented behavior; if GitHub changes it, the failure is reported
   rather than revalidated. A typed or explicit refusal, such as a permission
   or ruleset rejection, a lost response after the Factory's own update, or a
   push after an unrelated error, is reported as a failure. Protected branches stop automatic
   delivery rather than bypassing a rule. GitHub must confirm the PR as merged
   and `main` at that commit before the controller dispatches **Deploy Portfolio**
   and checks the result. `GITHUB_TOKEN` pushes do not trigger ordinary push CI.

To hold a draft, add an extra label before the merge. To stop automatic
merges while keeping discovery, set `SOFTWARE_FACTORY_AUTO_MERGE=false` and
cancel any running delivery job. A blocked proposal remains available for
inspection. A failed deploy after a confirmed merge is reported as a failure;
it is not silently retried or reported as live.

### GitHub approval and review requests

GitHub can mark the native `pull_request` run for an Actions-created PR
[approval required](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).
That run is distinct from the trusted draft validation. By default the
controller leaves one notice with the run link. A writer reviews the diff
and selects **Approve workflows to run** on the PR. If the app ignores a
bot request, a maintainer can post exactly `@codex review`. An unedited
request from the owner is not a hold or a review result. No rerun or
manual merge is needed when these signals arrive.

**Review unavailable** means the app reported a failed review on this
commit, not that the patch needs changes. For example, a quota error can
set both finding flags without producing a verdict. With green native CI,
the delegated owner retries it automatically: an exact `@codex review`
after a six-hour cooldown from the latest receipt or retry, at most twice
per head. It never retries over a human review or while a secondary request
is unanswered. A newer receipt supersedes only failures; a completed review
is never replaced. A failure neither commissions a repair nor
authorizes delivery. A completed, clean review on the same head can still
resume the normal checks. Without explicit opt-in, a separate GitHub Copilot
recommendation is for supervised review only.
The dashboard links the matching app notice, using the GitHub comment ID
and update time, not values claimed in the payload. The publisher warns
on a newly observed failure receipt; refreshing does not request a reviewer.
If the review failed while the native run still awaits approval, the
controller still leaves the approval notice; review retries and the secondary
path wait until those checks have run.

### Secondary review after an execution failure

`SOFTWARE_FACTORY_SECONDARY_REVIEW=copilot` applies to eligible bot Portfolio
PRs only. A failed Codex app receipt on the exact head can request a GitHub
Copilot review, plus one follow-up round, after trusted draft attestation and
green native checks. The delegated owner requests it or the owner uses
GitHub's reviewer picker. A missing, pending or negative primary verdict
cannot take this path. The review service has its own usage rules; it is
not an additional worker in the gh-aw ledger.

The controller verifies each owner request, the immutable
Copilot bot identity, GitHub's native Copilot review flag, unedited exact-head
review in both GitHub APIs, and the explicit affirmative overview with no
unreviewed files or threads. The first round may have been requested before
the primary review failed, because it reviewed the same exact commit; each
later round must be requested after the previous answer. A comment, zero findings by itself, "Needs a
closer look", a changed head, any human hold or contradictory evidence never
authorizes delivery. The release runner checks again before the atomic merge.
An explicit negative recommendation with up to five original, still-open,
unedited Copilot counterexamples on this head can instead fund one keyed
correction. If main advanced, the prior validation must be an ancestor and
must have succeeded or failed only in runner cleanup after promoting the
draft; the reviewed patch must replay exactly. The original PR is
not modified. A new proposal still needs independent approval and full CI.
The secondary path does not grant approval on an upstream project.

An inconclusive first answer, such as "Needs a closer look" with no inline
comments or an unrecognized format, earns exactly one follow-up round on the
same head. Copilot code review reads the diff and PR description, not PR
comments, and a literal `@copilot` mention would start the coding agent
instead. So the repository token first appends a marked **Independent review
follow-up** section to the PR description. It re-reads the description just
before writing: if anyone edited it, requested a reviewer, or the head or
eligibility changed while the evidence was gathered, nothing is written and
the next tick starts over on the new text. The section quotes the previous heading and
summary as escaped plain text and links the trusted validation and native CI
runs for that commit. The validation link is kept when that run failed only
in runner cleanup after promotion. It also states the Chromium-only browser coverage and
asks for a decisive verdict with inline comments. Only then does the delegated
owner re-request Copilot. Each round must answer its own owner request, made
after the previous round. A second inconclusive answer ends the secondary path;
Codex retries and automatic parking then apply. "Changes recommended" without
inline comments also earns the follow-up round, but it is a verdict, not an
outage: a later approval of the same commit can supersede only an
inconclusive round, and a rejected commit gets no Codex retry, even after the
secondary path is switched off or its evidence fails verification. A rejection
(or an unrecognized verdict) in either round still stands after both rounds
are spent, and a clean Codex receipt on that commit cannot clear it. The same
holds for any inline comment from an exact-head Copilot review: GitHub keeps
the comment after its thread is resolved, so it still blocks a Codex retry,
a clean Codex clear and a secondary clear on that commit, even before
GitHub's thread view shows it. It stays held
until a new commit or a person decides, then is parked. The
[review instructions](../.github/instructions/factory-review.instructions.md)
ask for the same decisive format on branches created after they merged.

### Autonomy rule review

Every rule that left work waiting for a person was reviewed against one test:
does waiting protect correctness, identity, budget or an explicit owner
decision? If not, the Factory now resolves it, or parks it so the queue moves.

| # | Rule | Decision |
| --- | --- | --- |
| 1 | Discovery waits for every non-parked Portfolio item | **Changed**: stalled items are parked after 12 quiet hours |
| 2 | An owner order gets one paid attempt per approval | **Changed**: one [bounded retry](#bounded-retries) of an empty attempt |
| 3 | Edited or commented orders need renewed approval | Kept: approval is bound to the exact text |
| 4 | "Needs a closer look" holds forever | **Changed**: one evidence-backed follow-up round |
| 5 | A failed Codex review is never re-requested | **Changed**: two owner retries with a six-hour cooldown |
| 6 | A secondary request without the delegated token waits | **Changed**: no live exemption, so it can be parked |
| 7 | A pending external request has no timeout | **Changed**: covered by automatic parking |
| 8 | A correction key gets one attempt | **Changed**: as rule 2 |
| 9 | Ambiguous repair evidence stops the whole queue | **Changed**: it holds only that item |
| 10 | Validation infrastructure failure is not retried | **Changed**: one more check after a verified service failure |
| 11 | A failed delivery run is not retried | **Changed**: one more request after a verified service failure; never after a merge |
| 12 | Base drift allows one re-integration | Kept: bounded and automatic, but only when the failing validation gate or delivery step itself reported that main alone moved and GitHub's activity log shows main left the validated base before the failure |
| 13 | A reassessment runs once per head | **Changed**: as rule 2 |
| 14–18 | Exact head, identity, provenance, atomic refs and budgets | Kept: safety rails |
| 19 | A human comment holds the item | Kept: an explicit human signal |
| 20 | Red native CI is not rerun | **Changed**: the delegated owner re-runs a failed first attempt once |
| 21 | Supervised and held work blocks discovery | **Changed**: parked after 12 quiet hours, except owner holds |
| 22 | A Copilot round counts only if requested after the primary failed | **Changed**: an owner-requested review of the same exact head counts whenever it was requested; later rounds stay ordered |

Never relaxed: no merge on red CI, no self-approval, no delivery without an
affirmative independent review, exact-head pins and atomic `updateRefs`.

### Bounded retries

A retry repeats work that never produced a result. It never re-rolls a
result: a failed assertion, guard, baseline, attestation or review, a
completed agent session (including a rejection, no-op or incomplete report)
and a cancelled run all stand, because a cancellation may be a person
stopping the work. Except for native PR CI, a retry is a new dispatch with
the same title. The title stays the idempotency key and every gate still
requires a first-attempt run.

| Work | Retry when | Bound |
| --- | --- | --- |
| Draft check | Every failed job failed only in service steps (runner setup, checkout, Node, dependency or browser install, artifact transfer), or `test` timed out with no failed non-service step | One more dispatch per PR head. The newest check decides and becomes the delivery evidence. A failed promotion or delivery step is a result. A handoff job that promoted the draft and then failed only in post-job cleanup still counts as the handoff, so it is never re-dispatched as a service failure |
| Delivery | As above; `deliver` may also time out. It rechecks every gate, and a confirmed merge closes the PR | One more request, beside the moved-base allowance. That allowance needs the delivery step to be the only failed step, its **Report that main moved before delivery** step to have run (the base comparison failed with the head and pinned branches unchanged, so no ref was updated), and GitHub's activity log to show main leaving the validated base before the job finished. Any other delivery failure, or a later or unrelated main advance, is not drift |
| Native PR CI | The first attempt failed or timed out | One `rerun-failed-jobs` by the delegated owner. A second failure stays held, then is parked |
| Order, correction or reassessment | The admitted agent job failed or timed out with its single Copilot CLI step skipped, so no session ran, and every step that failed or was cancelled is compiled gh-aw setup or an install (runner setup, checkout, sandbox images, MCP gateway, locked dependencies or browsers). A failed or cancelled Factory gate before the session, such as the view baseline, staging or an integrity check, is a result. A missing, duplicated or failed CLI step may have recorded a no-op or an incomplete report that the controller cannot read, so it stands. Threat detection did not fail, no `factory-*` artifact was retained and the run published nothing | One more paid attempt for the same key, at least one hour after the last one finished. Budget, slot, lease and approval checks apply again. An order edited after its first claim needs renewed approval. A reassessment attempt titled for an earlier head never funds one for the current head. Case trials and the staged reporter keep one attempt |

Before transferring secondary feedback, the controller matches GitHub's
global node IDs across REST and GraphQL. It freshly verifies
the actual edit marker, unresolved thread, bot identity, review ID and
head, then compares the current text/path/line with REST. REST publication
timestamps need not be identical. A changed or edited finding still stops
preparation. Complete job evidence can defer the first failed backlog
preparation for an exact repair key only when paid admission and both inference
jobs were skipped. A subsequent attempt remains consumed. The receiving queue
must revalidate the original authorization, evidence and budget; this does not
retry paid work, alter a rejected branch or waive a finding.

For unattended handoff, the owner may configure a separate repository
Actions secret `FACTORY_HANDOFF_TOKEN`: a fine-grained owner token for
**this repository only**, with Actions and Pull requests read/write and
no Contents write permission. Use an account connected to the installed
Codex review app. Never use the Copilot inference token for this. Only
the trusted main controller's handoff step receives the optional identity.
It checks the identity, PR, head and run again before approving **only**
the matching unstarted `Test portfolio` PR workflow, re-running the failed
jobs of its first failed attempt once, and requesting review.
It does not approve PRs or merge code. The separate release job uses its
normal repository token. Remove the optional secret to restore writer-only
workflow approval.

## Public dashboard

Visit [the factory dashboard](https://agarwal-labs.com/factory). **Active work**
shows running and waiting workflows before any room is opened. Each row links
to the Actions run and, when reported, its unfinished jobs and current steps.
Use those links for live progress. A scheduled Portfolio run is an exploration;
manual run inputs, a precise defect and individual assignments are not in the
public feed. An open issue is not proof that a run is working on it.

Each room separates the current state from the last outcome. Open Portfolio
for per-ticket next actions, saved candidates and seven-day delivery evidence.
An explicit successful noop is different from an incomplete result or a
failed check. Supervised PRs show matching native CI progress, failures or
the need for sign-off without giving the bot merge rights. Acceptance is
not deployment: only a matching successful Pages
job on the merge SHA counts. Times start at ticket creation, source run, or
PR opening as labeled. First claim is an assigned run, not a label. Credits
include attributable source and correction runs only with known charges.
Repeated native checks count extra completed PR workflows on the same branch
and head, not deliberate trusted integration checks. A replacement requires
an authenticated supersession link and merged matching file blobs or a verified
bot correction. A resolution alone does not imply autonomous authorship.
**Paused** preserves tickets, history and usage without new work or worker
animation. Reticle's **Checking fork**, **Testing patch** and **Pushing to fork** are non-AI
checks; only a real agent job starts typing. Its room separates recent
unapproved leads from the active work order, links to workflow evidence and
shows the next action. An open pilot ticket alone never counts as a pending
approval. The Portfolio room shows the current delivery gate (CI approval,
review, current-merge checks or a hold) and links to the PR and evidence.
A Portfolio return shows the failed evaluation, current correction round
and the correction run when available. A queued return does not mean an
agent is running. **Repair stopped** means no new verified correction can
be assigned. Otherwise an open PR is marked **PR open**.

### Improvement scorecard

The maintenance panel publishes a seven-day Portfolio scorecard from the
existing verified flow evidence. It is reporting only: targets do not authorize
dispatch, retries, weaker tests or delivery.

| Measure | Definition | Initial goal |
| --- | --- | --- |
| Overdue post-CI waits | Open PRs with a verified interval since both matching checks passed, over 120 minutes | Zero |
| Oldest post-CI wait | Maximum measured interval, not reviewer latency alone | At most 120 minutes |
| Median time to live | Median source/order-to-verified-Pages interval for measured automatic deliveries | At most 60 minutes |
| First draft pass rate | First completed draft validations passing / completed first validations | At least 90% |
| Estimated credits per delivery | All completed automatic product credits, including unsuccessful work, / verified automatic deliveries | Reduce against the pre-change baseline without reducing quality |

The December 27 baseline snapshot reported one verified delivery, one recovered
repair, three of three first validations passing and 1,778.95 estimated product
credits over seven days. Two open PRs had waited more than six days after CI.
This is a small baseline, not an invoice or a statistically established trend.
Review these initial targets after ten verified deliveries. No deliveries,
missing cost coverage or no validation samples produce **unknown**, not zero.
Open items without a verified post-CI interval are counted separately; they are
not assumed healthy. Metrics use all collected changes before the twelve-row
display limit. The separate [case report](factory-3.md#inspect-without-dispatch)
records observed interventions, uncertain attribution, phase costs, verified
24-hour completion and production stability. Staged research-reporter orders
remain in the shared usage ledger but not product costs or cases, even after
closure. Local GPU studies never count as hosted product work. A deployment
failure remains visible across retries; a verified manual correction can end
an incident but cannot earn a second automatic delivery.

**Factory 3.0 progress** keeps the latest seven-day observation per UTC date
for 28 calendar days, using the previous public snapshot. The date picker
compares overlapping windows, not daily increments. Absent days are not
filled. The first ten distinct verified Portfolio deployments completing
from the start of tracking are counted separately by PR and Pages run.
Their receipts persist beyond the chart window. If no prior series exists,
tracking starts at the new snapshot; old deployments do not fill the sample.
A controller-delivered repair is still not proof of zero intervention.

For open bot proposals the panel warns during the final 24 hours of the
source-run lookup or when the linked source is missing from history. Check
every predecessor: the earliest required run can age out before a replacement.
This is a passive warning, not an artifact expiry, retry or permission to merge.
See the [rollout tracker](factory-3.md) for next actions and review criteria.

### Dashboard operation

Idle characters blink, shift and take coffee breaks. Only a fresh snapshot
with an `agent` job `in_progress` triggers typing, the robot and conveyor.
The characters do not count or identify specialists. Queued workflows, stale
snapshots and refresh failures stay still. **Pause animations** affects only
the room artwork, not telemetry or jobs. Reduced motion disables the animation.
The page respects Light/Dark/System appearance and is read-only: no token,
dispatch, merge, or billing control is shipped to the browser.
The shared navigation keeps the active page visible inside its scroll container,
including after content changes the available width without a window resize.

[Refresh factory dashboard](../.github/workflows/factory-dashboard.yml) runs
deterministically on factory run transitions, factory issue changes, manual
refresh, and a roughly 15-minute cadence. This is metadata collection, **not an
AI run**; it remains useful while recurring AI is disabled. GitHub dropped most
of the dashboard's 15-minute cron events (about 1-2 of 96 fired per day), so
[Factory dashboard heartbeat](../.github/workflows/factory-dashboard-heartbeat.yml)
supplies the cadence: each beat waits on the `factory-heartbeat` environment's
15-minute wait timer (no runner is held), then dispatches the next beat, a
refresh and, when enabled, the controller. The explicit `workflow_dispatch`
does not rely on a bot-initiated beat emitting `workflow_run`. A beat that
starts less than 10 minutes after it was queued stops the
chain instead of looping, and a six-hour cron revives a broken chain on a best-effort basis.
Start it with `gh workflow run factory-dashboard-heartbeat.yml`; stop it with
`gh workflow disable factory-dashboard-heartbeat.yml`. The page polls the public
snapshot each minute, labels its timestamp, and warns after 30 minutes or any
refresh failure. It is not a live agent heartbeat.

The pinned gh-aw reporting CLI reads usage artifacts; the
[collector](../scripts/factory-dashboard.mjs) selects only public run and job IDs,
scheduled/dispatch triggers, outcomes, current job steps, factory issue/PR titles, configured model IDs,
scout status and counts, decision IDs, topic guidance and
observed per-model request/credit aggregates. It never publishes prompts, tool
arguments, transcripts, account-wide billing, or raw artifacts. Only sanitized
`status.json` is committed to the separate `factory-status` branch. The
collector is read-only. A separate publisher receives only the same run's
one-day snapshot artifact and never executes it. That branch
does not deploy the site or trigger factory inference. The workflow always runs
code from `main`, never a run's untrusted head revision or downloaded agent code.
Failures leave the old snapshot to become visibly stale; they do not publish
invented healthy or zero-usage states.

Before upload, the read-only job uses Node 24 to run the
[browser validator](../src/features/factory/factoryData.ts) on the serialized
snapshot. Keep that module importable without a browser or an npm install.
For new case scopes, deploy reader support **before** enabling the producer:
the data branch can update independently of Pages. The
[contract test](../tests/e2e/factory-workshop.spec.ts) exercises every allowed
order scope plus `portfolio`. The [live journey](../tests/e2e/factory-journey.spec.ts)
checks that a fresh visit to `/factory` renders the Portfolio room using the
public snapshot. A failed live check signals an incident, not a rollback.

Rolling usage counts reported agent credits **plus separately observed detection
charges** for runs **active or updated** within the preceding 24 hours, across
branches and including failures. Whole-run costs remain until 24 hours after
the last update, conservatively including some earlier calls rather than
dropping delayed work. This is not a timestamped account invoice. Admission is
unknown while recent usage is missing, a run is active, earlier rerun attempts
are not accounted for, or retrieval limits leave the window
incomplete. The next eligible time is conditional on no additional spending,
not a reservation or an automatically scheduled run. The browser does not
replace the operator check below.
Zero usage without an artifact requires trusted job metadata proving that every
job in the first attempt was skipped; cancellation or missing data alone is not
proof of zero cost.

**Seven-day outcomes** are separate from billing admission. The dashboard
counts confirmed Pages deployments linked to completed first-attempt automatic
Portfolio product runs created in that window. The cost denominator includes
those automatic investigations, orders and repairs even if unsuccessful or
empty, not maintenance, human dispatches or external work. Unknown charges
produce no rate. A controller-delivered repair also needs a bot merge and
successful dedicated delivery workflow; that does not prove zero human input.
First-pass counts use the earliest observed trusted initial draft workflow per
PR, not later revalidations or manual reassessments. Post-CI time starts at
the later successful update of the matching native and controller checks and
ends at the snapshot or verified deployment. It includes non-review delays.
No timing or productivity measure participates in authorization.

The pinned CLI's headline `aic` normally covers the agent, not detection.
If dependency installation failed **before** Copilot started, it can instead
report the detection total. Count that amount once, as detection only, when
first-attempt automatic main metadata, matching job IDs and revisions,
successful queue, failed install, skipped CLI step, successful detection and
the detection-only records agree exactly with the headline. All other missing
or conflicting coverage stays unknown. Do not add model totals to the combined
estimate again. The native daily guard is not the manual-admission check.

If the detector reports `agent_failure` with an empty proxy file, the
controller also checks the first-attempt detector job's execution and billing
steps. The over-limit message and charge summary must agree exactly and fall
inside their respective step times. Count the charge once without inventing
model attribution. Missing or ambiguous evidence blocks paid admission.
This cost check is **not** a detection verdict.

Observed model costs use per-response proxy records, not cumulative counters,
configured profiles, guessed token prices, or agent self-reports. They are
model/phase aggregates, not per-specialist invoices. Historical artifacts can
expire, and in-flight usage is generally unavailable until upload; partial
breakdowns are labeled accordingly. Metadata is paginated independently of
original creation dates (bounded to 100 pages); incomplete metadata prevents
complete admission. Admission and external projects retrieve up to 100 usage
reports. The Portfolio dashboard requests up to 1,000 over seven days and
computes checkpoint and delivery metrics **before** trimming its display.
Older reruns without retained evidence remain unknown rather than free.
The public snapshot keeps 100 records ordered by active status and last update;
the UI shows the latest 20. Detailed reports and evidence stay linked in Actions.

## Adaptive roles and model tiers

The versioned [agent profiles](../.github/agents/) define these starting choices:

| Profile | Model | Responsibility |
| --- | --- | --- |
| `factory-coordinator` | Claude Opus 5.5, high reasoning | Assess complexity/coupling, allocate work, integrate evidence, choose next actions |
| `factory-explorer` | Claude Sonnet 5.5, medium reasoning | Rank user-facing improvements, redesigns and defects using observations and prior outcomes; no edits |
| `factory-thinker` | Claude Opus 5.5, high reasoning | Bounded architecture, design, or lifecycle analysis |
| `factory-builder` | Claude Sonnet 5.5, medium reasoning | Source edits in an explicitly assigned workspace |
| `factory-test-author` | Claude Sonnet 5.5, high reasoning | Requirements-led tests on unfixed source, without a candidate patch |
| `factory-reviewer` | Claude Opus 5.5, high reasoning | Fresh-context review of the actual integrated patch |
| `factory-scout` | Claude Haiku 5.5 | Small read-only lookups and evidence triage |

These are Copilot models, not separate vendor subscriptions. Profiles require
their configured model rather than silently accepting a different tier.
The gh-aw harness resolves profiles against its live catalog; inspect both
resolution records and actual subagent usage after a run. A configured model
name is not proof that the model executed. Unavailable required models are a
blocker, not permission for an agent to invent a fallback.

The coordinator may use multiple instances of a role and adapt its plan.
For product work it chooses effort from the next unresolved question, not
a fixed team size or the duration of previous tasks. A localized change
can skip optional design passes and use one fresh whole-patch reviewer.
A coupled change can justify distinct probes, serialized writing and another
review for a new risk. Both need the same independent authorship and baseline,
candidate and delivery evidence. After reproduction, tests or review, weigh
the next check against remaining time, calls, credits and closing costs.
The 30-35 minute guidance is a progress check, not a stop. After 750 estimated
agent credits or 180 calls, protect the reserve instead of adding scope.
Stop early when done, or hand off honestly if the 45-minute step will not fit.
Its policy ceiling is eight active specialists; the Portfolio budget is
1,000 estimated credits shared by the job, not per specialist. Specialists
have no delegation tools and must not start separate CLI sessions. Their
scoped tools and explicit shared-contract instructions are in the profiles.

**Concurrency caveat:** Copilot's native `subagents.maxConcurrency` setting
cannot be set by repository settings and is ignored without usage-based plan
billing. gh-aw runs the CLI through an offline BYOK transport to its Copilot
proxy, so this setup does not claim that setting enforces the eight-agent
policy. We do not change a contributor's global CLI preferences. The outer
inference/time limits, workspace ownership checks, safe-output limits, and CI
gates remain independent controls.

### Parallel writing without shared-file races

Native subagents have separate contexts, not automatically separate checkouts.
The maintained [workspace helper](../scripts/factory-workspace.mjs) creates
detached Git worktrees under the run's temporary directory:

- Test-author workspaces start at the unfixed baseline.
- Builder workspaces receive a snapshot of the current integrated candidate.
- Each active writer owns explicit, disjoint files. Builders cannot integrate
  tests; test authors can only integrate new regression files.
- Integration checks ownership, regular text files, and unchanged destination
  fingerprints before applying/staging a patch. Conflicts are errors, never
  automatic overwrites.
- `npm run factory:workspace -- inspect <id>` validates a writer's proposed
  changed files without staging or integrating them, including in the role probe.
- Review checks accepted regression hashes and combined scope (Portfolio:
  24 files / 256 KiB; Reticle: six files / 64 KiB), then writes a patch plus
  digest for independent reviewers. Above six files or 64 KiB, Portfolio
  attestation also requires explorer completion before the reviewer starts.
- A follow-up builder gets the latest candidate. Preparation/integration are
  serial operations; the reasoning and isolated editing may run concurrently.
- The coordinator awaits writers before cleanup; a trusted post-step also
  removes registered worktrees.

Worktrees prevent accidental edit races, not hostile filesystem access. They
share the outer sandbox and are not separate security boundaries.

TypeScript's generated `*.tsbuildinfo` caches are ignored rather than versioned,
so rebuilding does not introduce unrelated tracked changes into a candidate.
The provisioned Playwright CLI output directory and its generated compatibility
skill under `.claude/skills/playwright-cli/` are also ignored. This is the
Copilot workflow's tool setup, not an invocation of Claude Code.

## Quality is more than green tests

The [design and engineering contract](design-engineering.md) is the maintained
reference for both the factory and human reviewers. It maps the active design
tokens, intentionally different views, and shared behavior to their source.
Redesigns do not need an approval ticket when they preserve accepted contracts.
They do need a measurable outcome and before/after evidence, the same red and
green gates as repairs, and independent design and codebase-impact review.

Before changing code, the agent must trace affected consumers, reuse existing
patterns, compare a direct fix with a targeted refactor, and account for debt
removed, introduced, or deferred. A small refactor is preferable when it removes
the cause and simplifies the affected code; unrelated cleanup and speculative
abstractions are not. A coherent fix that exceeds the scope becomes a proposal,
not a smaller but brittle workaround.

PRs must include design and codebase-impact sections, relevant before/after
visual evidence, compatibility checks, and independent whole-diff review.
Missing evidence or an unresolved quality concern means a finding instead.
Reviewers should reject a technically green PR that violates this contract.

The design decisions and team organization remain **agent-driven**, not a
deterministic design checker. Tests cannot be guaranteed unbiased: an incorrect
requirement or missing assertion can still pass. Separate test-author/reviewer
contexts reduce self-confirmation; they do not prove correctness.

Deterministic controls surround that reasoning. For factory-labeled or
`[factory]`-titled PRs, [CI](../.github/workflows/test-portfolio.yml) loads the
[quality guard](../scripts/factory-quality-gate.mjs) from the trusted base SHA,
not the proposed patch, and:

1. Rejects edits/deletions/renames of existing tests or test helpers, changes
   outside the permitted paths, generated/binary/link changes, and patches over
   24 files or 262,144 bytes.
2. Copies only newly added regression files/helpers onto a clean baseline
   worktree, installs that baseline's locked dependencies, builds it, and
   requires a genuine failing assertion. The guard removes terminal formatting
   from Playwright messages before checking assertions or returning feedback.
   It never edits the original report. Missing imports, navigation timeouts
   and mixed assertion/infrastructure failures do not qualify.
3. Runs the full candidate suites. The JSON-report check requires every new
   regression file to execute and every reported test to actually pass.
   Skips/fixmes, expected failures, retries/flakes, and empty reports cannot
   turn into green evidence. CI also forbids focused-only tests.

The non-AI `test` job has 20 minutes for setup, baseline reproduction when
required, the full candidate suite and artifact uploads. A job timeout is
incomplete validation, not a failed assertion or permission to retry a builder.

The existing Playwright suite contains pure TypeScript unit tests as well as
browser tests; no new test framework is installed. Node worker/script tests
continue to run independently. Fixed inputs, existing network fixtures, and
appropriate clock control are preferred over live-data assertions.

Changing an accepted test contract requires an ordinary maintainer-reviewed PR,
not an autonomous exception. Branch rules still apply. Threat detection is not
a maintainability review; separate patch and GitHub reviews are required.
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

Core controls (see the [complete limits reference](factory-limits.md)):

| Control | Setting |
| --- | --- |
| Recurring AI | Off unless `SOFTWARE_FACTORY_ENABLED=true` |
| Automatic delivery | Off unless recurring AI and `SOFTWARE_FACTORY_AUTO_MERGE=true` are both enabled |
| Schedule when enabled | Hourly at :21 UTC (up to 24 slots/day); GitHub may delay scheduled runs |
| Manual default | Preview; no issue/PR writes |
| Overlap | One primary, one disjoint approved Portfolio peer and up to two separately authorized staged forks; independent CI does not occupy a seat |
| Backlog | Verified corrections, then approved orders. Discovery waits for an empty non-parked Portfolio queue; stalled items are parked after 12 quiet hours. Other projects have separate queues |
| Agent team | Coordinator chooses roles/order/parallelism; policy ceiling of eight active specialists |
| Portfolio agent budget | 45-minute agent step (60-minute job), 250 model invocations and 1,000 estimated AI credits pooled across coordinator and specialists |
| Copilot background work | 1,800-second wait limit inside the existing agent budget. Reserve closing credits; full tests run outside inference. |
| Threat detection | Separate 100 estimated AI-credit allowance on Portfolio, including owner-staged runs |
| Shared admission | 10,000 estimated combined agent + detection credits across every allowlisted project over the preceding 24 hours; fail-closed check before any agent job |
| Output | At most one draft PR and one issue allowed by the framework; prompt requires either, not both |
| Portfolio patch | At most 24 files / 256 KiB; automatic delivery only for application TS/TSX/CSS outside `src/content/` plus new `tests/e2e` TypeScript files |

These are operational guardrails, **not an exact dollar invoice cap**. gh-aw's
estimated credits can differ from provider billing, detection is separately
metered, and a daily admission check is not an atomic billing limit. Preview runs
also use credits. Set a stop-usage budget with the billing owner before recurring
runs; inspect the first few runs in the real billing dashboard.

**Manual-dispatch limitation:** the pinned gh-aw runtime deliberately skips its
native daily guardrail for `workflow_dispatch`, including `verify-roles`. The
trusted controller queue therefore runs `scripts/factory-projects.mjs admit`
before every agent job, whether scheduled or manually dispatched. It collects
each workflow in `.github/factory-projects.json`, reconciles agent and detection
charges, checks complete run/job/attempt coverage, and blocks at 10,000 credits,
on unreserved active inference, or whenever usage is unknown. A pending run is excluded
only when both inference jobs are positively verified as queued or skipped.
This shared preflight is admission control, not an exact billing cap; a job
already admitted can consume up to its per-job controls before the next check.

The project catalog is an exact owned-repository allowlist, not a discovery
mechanism. The same `software-factory` concurrency group serializes primary
runs. Unlabelled legacy factory issues remain in the Portfolio queue; external
project work must carry its exact `factory-project:<id>` label and the
`factory-pilot-approved` label for the original pilots. The two new
[staged fork teams](factory-projects/fork-teams.md) require independent
owner switches, unchanged watch tickets and live eligibility, not a pilot
label. Unknown projects, incomplete project reports,
and ambiguous issue labels fail closed. Keep recurring AI disabled until
multiple supervised cycles and billing behavior have been reviewed.

Each paid team reserves its configured agent and detection limits plus a
70-credit margin (Portfolio 1,170, Reticle 600, paused SDK 250). Portfolio
paired admission covers both reservations;
the public total stays incomplete while usage is pending. Stop controls can
overshoot and an admitted run can still take the rolling total above 10,000.
Do not launch another run until the
window permits it. See the [upstream guardrail implementation](https://github.com/github/gh-aw/blob/v1.4.8/actions/setup/js/check_daily_aic_workflow_guardrail.cjs).

## First hosted run

1. Review and merge the factory setup into `main`. GitHub must register the
   compiled workflow on the default branch before manual dispatch works.
2. Add `COPILOT_GITHUB_TOKEN` as above. Make sure Actions and the required
   GitHub/Actions actions are allowed by repository/organization policy.
3. For publishing, enable **Settings -> Actions -> General -> Workflow
   permissions -> Allow GitHub Actions to create and approve pull requests**.
   This setting permits creation; the coding agent has no approve or merge output.
4. Create the label **`software-factory`** if it does not exist.
5. Perform the manual budget check above. Leave `SOFTWARE_FACTORY_ENABLED` unset
   or `false`. In **Actions -> Portfolio software factory ->
   Run workflow**, select `main` and leave **publish** unchecked.
6. Inspect the run summary, proposed patch/finding, test evidence, failures, and
   usage. A preview is not a PR, and a failed run is not evidence that the site
   passed. Even in preview, if the agent reports an incomplete result or the
   agent job fails, gh-aw opens an `[aw] ...` issue labeled `agentic-workflows`.
   That issue does not pause the factory; close it once the cause is fixed.
7. Once satisfied, run manually with **publish** checked. Review the draft PR or
   finding. On a manually published PR, mark **Ready for review** yourself to trigger
   [Test portfolio](../.github/workflows/test-portfolio.yml), then wait for its
   `test` check before merging. The separate draft check is dispatched by
   Factory cycle, not the Actions-token-created `pull_request` event.
8. Configure a branch rule for `main` requiring the `test` check and human review
   if available for your repository. The setup files do not install branch rules
   or prevent a maintainer from bypassing them.
9. After confirming billing and several useful runs, add the Actions repository
   variable **`SOFTWARE_FACTORY_ENABLED=true`** to enable scheduled publishing
   every hour (up to 24 daily slots, not guaranteed runs). Enable the separate automatic
   delivery variable only after configuring the independent review app.

Run summaries and retained agent artifacts are the audit trail; never rely only
on the agent saying "tests pass." The independent CI job has read-only repository permissions and no Copilot
secret. It reruns worker tests, script tests, and the test-mode build plus
browser/unit suite on the PR merge ref, with the additional factory baseline
checks described above.

### Verifying roles without product changes

Manual `mode=verify-roles` runs a bounded role/model/isolation probe. It exercises
scouts, thinkers, two concurrent isolated builders, a baseline test author, and
a reviewer, without integrating their temporary files. It emits only noop and
is forcibly staged even if publication was requested. The admission job rejects
publication or issue selection in this mode, and a host post-step checks that
the application checkout was not changed.

This mode may run from a feature branch of this repository, so a factory upgrade
can be checked before merging. It retains the sandbox and per-job limit, and
requires the same operator budget check as every manual dispatch.
It is the only mode allowed off `main`. Its fixed fixture checks verify the
agent plumbing; normal investigation remains adaptively organized.

### Previewing an approved design

Only redesigns **requiring a change to accepted test contracts** need a supervised
preview followed by an ordinary maintainer-reviewed PR, not an exception to the
autonomous repair gates. A maintainer records the approved brief in an open
`software-factory` issue and adds `factory-design-approved`. After the same fresh
budget check, manually dispatch `mode=design-preview`, that issue number, and
`publish=false` on `main`. Admission requires that approval on the selected issue;
other repair findings stay queued and are not closed or relabeled.

The `/factory` building is the room map. Personal projects and local ML share
one floor; developer tools and search/evaluation each have an open-source
floor. Only enrolled rooms appear. The original seven room numbers stay
stable; Previous and Next follow the visible floors. Use Close or Escape to
return to the selected room. Pause and reduced motion apply to the whole
building, including the enlarged room.

Highlights distinguish dated, linked merge examples from snapshot evidence:
the last updated closed upstream PR counts only if merged, and a Portfolio
deployment must be confirmed without a failed smoke check. An out-of-sync
fork can block new work without reversing an upstream merge. The room reader
keeps the fork decision, links to public discussions and displays reported
job steps, not private chats. [Research notes](factory-projects/looped-compute-budget.md#published-research-notes)
are refreshed separately from the local activity signal.

**Snapshot time is not the application version.** A minimized Lab OS window retains
its document, so it can show new telemetry using an old room layout. Lab OS opens
Factory with a release-specific Pages URL. On data refresh, deployed views check
the same-origin Pages revision independently of the snapshot. A different valid
release offers **Reload Factory**; only that view reloads, keeping its query and
hash, not the surrounding desktop. In older builds use the circular Reload
control beside the app address, not Refresh data. A failed version check does
not invalidate the dashboard.
Deployment smoke checks compare direct and embedded clients with the same
controlled eight-room snapshot. A local test simulates a deploy while minimized.

**What the factory shipped** is a curated visitor history, not a count of
autonomous deliveries. [The chapters](../src/features/factory/FactoryStory.tsx)
link to merged PRs with UTC merge dates. Check the [labeled merges](https://github.com/sidagarwal-labs/portfolio/pulls?q=is%3Apr+is%3Amerged+label%3Asoftware-factory)
and any supervised follow-ups when adding entries. Mark who opened the final
PR and group a recovered draft with its completion (for example, #192 and
#203). Keep owner-led milestones such as the building (#263) separate from
the seven-day factory delivery metric. New confirmed deployments outside the
archive appear from the fresh snapshot; they roll off unless documented.

The snapshot time, review notice, workflow update and deployment are different
events. A successful queue check with a skipped agent is not a build.
Configured stations describe available roles, not running workers. Enabled
[fork teams](factory-projects/fork-teams.md) share the Portfolio workflow;
their base and assignment gates remain independent. Case history, maintenance
and usage are optional disclosures. Urgent cases and unresolved incidents
remain visible without opening the history.

Future design previews use a query-gated route named in the approved issue. They preserve the
default UI and all accepted tests while independently testing and reviewing the
opt-in proposal. Source/new-test ownership, 24-file/256 KiB limits, and full
validation still apply. Existing telemetry is the only activity source:
unreported task/agent state is unknown, never simulated progress.

Safe outputs are always staged: no product issue/PR publication or merge.
Incomplete execution may still create a framework operational-failure issue.
The maintainer reviews the retained patch and evidence, migrates intentionally
changed UX assertions without dropping their behavioral coverage, removes the
temporary opt-in, and validates CI and deployment in the ordinary PR. This does
not permit an autonomous repair to evade its trusted-base guards by relabeling.

Portfolio has room for broader exploration, implementation and feedback:
1,000 estimated agent credits plus the separate 100-credit detection control.
`max-turns` compiles to one pooled 250-invocation allowance, not 250 per
specialist. Reserve most of it for implementation, independent review, focused
validation and handoff. Reticle stays at 500 agent credits and 150 calls;
the paused SDK stays at 150 agent credits. The shared 10,000-credit admission
threshold may stop work well before 24 hourly slots. The nominal controls
can be exceeded, especially for detection; use actual combined charges.

### Reviewing the website without changing it

After the manual budget check, dispatch `mode=review` on `main`, with `publish`
unchecked and `issue` empty. The coordinator chooses read-only scouts, thinkers,
and reviewers to assess the live portfolio and, where useful, the local preview.
It produces at most five ranked defects/improvement proposals with reproduction,
evidence, test gaps, design implications, and untested areas. Verified defects,
subjective improvements, local-only evidence, and hypotheses must be separate.

This mode is always staged. It cannot publish a product PR/finding, dispatch writers,
change the checkout, or advance/close existing repairs. The trusted post-step
checks HEAD and tracked/untracked changes. Existing findings are cited rather
than duplicated, so a report-only review is permitted while repair discovery
remains paused. Its report is retained with the run; it does not certify the
website or automatically promote proposals into the backlog. The 1,000-credit
agent allowance and manual 10,000-credit admission policy also apply.
As with other previews, the framework can still open an `[aw]` operational
failure issue when execution is incomplete; that is not a product finding.

### Review queue and stop switch

- A verified return or authenticated finding without a patch is handled
  [automatically](#returning-a-rejected-repair). Follow the [order policy](#portfolio-work-orders)
  for product tickets. Manual ticket inspection is staged only. Inspect held
  work rather than accumulating replacements. An unrelated PR allows assigned
  repairs, not discovery, while checks run. Native tests run on open, sync and
  reopen; label changes and promotion alone no longer start duplicate suites.
  Include `[factory]` in the title from opening for supervised factory replays.
- Disable recurring runs and scouting by deleting `SOFTWARE_FACTORY_ENABLED`
  or setting it to `false`. Manual Portfolio dispatch still works. Close an
  external project's ticket or remove its approval label to stop new work.
  To retain a project as paused, set `paused: true` in the project catalog.
  Disabling its registered Actions workflow breaks gh-aw historical accounting.
  To stop
  everything, disable **Factory cycle** and the paid workflows in Actions
  and cancel running jobs. Disabling a workflow does not cancel an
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
- Put the package subcommand before path options. For example,
  `pnpm --dir factory-target install` is identified as `pnpm --dir`, not
  `pnpm install`; use `cd factory-target && pnpm install` with the separate
  `cd:*` and `pnpm install:*` rules. Similarly,
  `git -C factory-target rev-parse` is identified as `git -C`; use
  `cd factory-target && git rev-parse` with the read-only `git rev-parse:*`
  rule. Do not solve these mismatches by allowing every `git` or `pnpm` command.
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

Strict custom-agent profiles must list the read-only MCP tools they need by
server and tool name (for example, `github/search_issues`); configuring the
server in the workflow alone does not grant those tools to every profile. Keep
write tools out of the OSS pilot profiles and verify tool discovery during a
supervised run.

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

## Contribution watches

The [catalog](../.github/factory-projects.json) keeps `contributionWatches`
separate from `projects`, the owned repositories and workflows that participate
in paid admission. On each dashboard refresh (normally about 15 minutes), the
watch checks the matching open, unlocked Portfolio owner ticket with exactly
`software-factory` and its `factory-project:<id>` label. Close the ticket to
pause the watch; reopen it with those labels to resume. Disabling recurring
work also stops the reads. No approval label, new secret or extra timer is needed.

- **GitHub Spec Kit** ([Portfolio #232](https://github.com/sidagarwal-labs/portfolio/issues/232)):
  [github/spec-kit#5909](https://github.com/github/spec-kit/issues/5909) is a feature proposal.
  Discuss scope under the [contribution rules](https://github.com/github/spec-kit/blob/main/CONTRIBUTING.md)
  before coding. Compare a single task list with archived completed tasks:
  analysis should retain coverage and convergence should not recreate completed work.
  A closed issue, a discussion, a label, an assignment or a matching open PR
  changes the next step. None is automatic permission to start.
- **Sentence Transformers** ([Portfolio #233](https://github.com/sidagarwal-labs/portfolio/issues/233)):
  [huggingface/sentence-transformers#4623](https://github.com/huggingface/sentence-transformers/pull/4623)
  already added weighted rank fusion. The proposal is a reproducible comparison
  of equal, dense-heavy and sparse-heavy weights on the same labeled queries.
  Check the [example change](https://github.com/huggingface/sentence-transformers/pull/4407)
  and [duplicate-rank work](https://github.com/huggingface/sentence-transformers/pull/4518)
  before extending the tutorial. Follow the [project's contribution rules](https://github.com/huggingface/sentence-transformers/blob/main/CONTRIBUTING.md).

The original watches still check the Spec Kit issue number and `dense_weight`.
On the same refresh the [read-only observer](../scripts/factory-contributions.mjs)
checks the contributor's open PRs against the registered upstream, owned fork
and current head. It shows the four most recently updated open PRs and the
latest closed or merged PR. It distinguishes review feedback, unanswered
human discussion, conflicts, CI failure and maintainer approval. A successful
license check is not evidence that fork workflows have run. Only the newest
matching invocation per workflow counts when a PR reopens on the same SHA.
A later approval supersedes old discussion, not unresolved threads. Missing or partial
evidence is not clearance. A comment is not an instruction to change code.

The observer checks the latest 45 open issues even while waiting for review
or after a merge. Up to three unassigned, unlocked issue numbers are shown,
favoring invitations and excluding known linked PRs, incomplete link evidence,
holds, stale labels and catalog submissions. This is not a full duplicate or
claim check. Read the issue, discussion and recently closed PRs before acting.
The public snapshot uses an optional separate `contributionProgress` array so
existing readers still recognize the four-field watch entries. It contains
only IDs, head SHAs, counts, estimated seven-day assignment costs and status
flags. No titles, comments or code are forwarded. Costs are included in
Portfolio, never added twice. No new paid team, workflow, credential or timer.

Upstream rules still apply: [Spec Kit](https://github.com/github/spec-kit/blob/main/CONTRIBUTING.md#ai-contributions-in-spec-kit)
requires ongoing disclosure, including every agent commit and AI reply, and
explicit permission before another PR when three are already open.
[Sentence Transformers](https://github.com/huggingface/sentence-transformers/blob/main/CONTRIBUTING.md#contribution-guidelines)
requires personal review of changes and AI-written messages, relevant testing,
and normally at most two open non-draft PRs until three are merged. Neither
watch can execute a patch, reply, claim work or merge upstream. Recheck the
current rules and fork revision, including any maintainer edits, before
authorizing further work.

## Benchmark Reliability Lab

The [catalog](../.github/factory-projects.json) pins `benchmarkWatch` to
[LiveBench/LiveBench#638](https://github.com/LiveBench/LiveBench/issues/638).
This number identifies an upstream report, **not** a Portfolio ticket. The
watch is separate from the paid projects and ticket-based fork teams. Set
`benchmarkWatch.paused` to `true` or turn off recurring work to stop the reads.

On dashboard refresh, a closed issue is **Closed**, not proof of a fix.
Locks, assignments, labels, comments, linked PRs or matching open PRs prompt
**Review**. **Open report** does not rule out competing work. Incomplete
checks or stale snapshots show **Unverified**. Only the fixed identity,
issue number and state reach the dashboard. No agent, benchmark run, claim
or upstream message is triggered.

The proposed check compares the [reported revision](https://github.com/LiveBench/LiveBench/tree/964ac1607a7f0a21505fdb385bba76880cd279ab)
under normal and optimized Python (`python -O`). For both JSON and CSV,
expect a correct table to score 1, a changed cell 0 and a table with no
rows 0. Check [LiveBench/LiveBench#624](https://github.com/LiveBench/LiveBench/pull/624)
and current work before proposing tests. Require independent review and owner
approval before sharing anything. Follow the [contribution guide](https://github.com/LiveBench/LiveBench/blob/main/CONTRIBUTING.md):
only maintainers can measure the effect on the private leaderboard and
release a scoring change with rescoring.

For a one-time investigation the owner can use [#258](https://github.com/sidagarwal-labs/portfolio/issues/258)
and the [Room 07 brief](factory-projects/assignments.md#258-room-07-public-table-grading-only).
This borrows Portfolio's primary team, not its publication rights. No
permanent worker or new parallel lane. Keep `software-factory` and
`factory-project:livebench` on the controller issue. Once the work,
overlap and budget have been reviewed, the owner adds `factory-pilot-approved`
last. Match that label's immutable event ID to the unedited issue's final
timeline entry. GitHub's issue and event timestamps can differ; do not
relabel to force a match. A changed grant, new discussion, assignment, moved baseline or
competing PR holds the work. The two reviewed cross-references are the
unchanged HTML dependency proposal and the original Room 07 display.

The coordinator assigns one new independent unittest and one isolated
builder on the public grader, integrates tests first and obtains a fresh
digest-bound review. A staged patch is not a passing test. The controller
requests [two independent runners](../.github/workflows/factory-fork-checks.yml)
on the same trusted main. They verify the grant, detector, source, exact
review and patch before running Python 3.12 without model or repository
credentials. Both normal runs must pass all six cases. Optimized Python
must reproduce exactly four false acceptances on the original, and none
on the proposal. Setup errors and skipped tests do not count.

Keep the grant through both checks, then remove `factory-pilot-approved`.
Close or hold the issue to withdraw it earlier. Cancel in-flight work
separately. Only staged evidence is retained, for seven days. The dashboard
separates overlap, actual worker activity, CPU checks and owner review.
No fork creation, submission, private evaluation or release is authorized.

## Owner-staged assignments

The watches alone cannot start a job. After the manual budget check, an
owner may explicitly dispatch the existing Portfolio workflow on `main` with
`mode=assignment`, `publish=false`, `issue` set to the exact Portfolio
number and `assignment` set to the reviewed pin (for a rejected RRF
correction only, use the rejection digest instead). Leave all
other inputs empty. The same shared reservation and ledger apply. One
first-attempt dispatch per ticket and pin in seven days; no automatic retries.
Do not use the parallel lane. Each assignment is a staged preview. The
[worker briefs](factory-projects/assignments.md) define the allowed work.

- **#258**: [Room 07](#benchmark-reliability-lab) at
  `964ac1607a7f0a21505fdb385bba76880cd279ab`. One staged assignment during
  the first seven days of this ticket. No automatic paid retry.
- **#232**: Spec Kit at `ef49c03881f773da55019f50bc41156a6334ec43`.
  A thinker and independent reviewer assess the upstream proposal and
  current commands. No code changes or automatic comments. The supervisor
  must recheck discussion, disclose all AI involvement and obtain upstream
  design agreement before any implementation.
- **#233, SPLADE NLI**: with the coordinated Sentence Transformers team
  enabled, use `127d1dea0ffe09097fcb08c57f71541c637e4e76` on both public
  mains after checking open PR files for overlaps. This separate owner
  assignment reserves the #233 allowance without changing automatic grants.
  Dispatch **Check retrieval example** with its `source`, reviewed `digest`
  and `splade=true` on the same controller revision. CI runs the same
  independent check against both recipes on pinned [AllNLI](https://huggingface.co/datasets/sentence-transformers/all-nli/tree/d482672c8e74ce18da116f430137434ba2e52fab)
  data and runs the default CPU suite. Only the script and README belong
  in `splade-nli-<source>`; the check stays in the reviewed evidence.
- **#233, weighted RRF**: `sidagarwal-labs/sentence-transformers` at
  `4144e499e9225d5b81a8c9033ce7301bba554f95`. The fork must still match
  the public upstream. An isolated builder and separate test author own
  one new example and one new test. A fresh reviewer decides whether the
  digest may go to CI. The owner dispatches **Check retrieval example**
  with `source` (assignment run) and `digest` (reviewed SHA-256) on the same
  controller revision. It verifies origin, actual specialist approval and
  a clean detector receipt before restoring the two files. It runs the
  example, focused tests, Ruff checks and upstream's complete default pytest
  selection on Linux/Python 3.11 CPU. This is not the full multi-OS CI matrix.
  No Hub credential or local research worker is used. Report unavailable
  fixtures, network failures or gated models; never silently skip them.

The [first #233 run](https://github.com/sidagarwal-labs/portfolio/actions/runs/50526133458)
received an independent REVISE before approval. Its provisional test
incorrectly required a strict MAP ordering where two scores are equal.
The original pin is retired. Only the rejected SHA-256
`5c91fc783c295e6790a5bb37cf44e2f4403646de982ce0d1b8b70296d25357ab`
can request one correction while the failed run remains in the seven-day
history. The queue checks the exact original agent artifact and
review, reconstructs the two files from completed tool operations and
checks each against its independently verified hash. Each new writer
starts with only their own file. A new test author may correct only the
disputed test body; all other bytes stay pinned. Staging and independent
validation enforce the restriction. The example stays on the original
fork commit and must receive a new independent digest approval. No
automatic replay and no change to any existing upstream tests.

Both external tickets must be open owner issues with exactly their two watch
labels **plus** `factory-pilot-approved` for dispatch. This pauses ordinary
scouting until that temporary label is removed. Removing approval or closing
the ticket blocks new work. No run has fork or upstream write permission.
The owner must review results before any contribution is offered.

**#230** is a single pinned reassessment, not permission to ignore a warning.
Its original detector timed out on credits after one 37.6458-credit request
against a 30-credit allowance. The exact held draft, body and original
reviewed diff are pinned. No writer may change it. The staged PR tool
reassesses the patch without publishing. An owner may then run Test portfolio
with `factory_pr=230`, the exact `factory_head` and `factory_recheck` set to
the successful reassessment run. The detector must explicitly clear all
three checks. Independent CI must recover the same patch from the detector
input and the current integration, reproduce regressions, and pass the full
suite. There is no automatic promotion or delivery through this path. Keep
the original hold until all evidence, the current tree and independent review
have been verified. Do not remove an actual finding.

## Growing toward open-source contributions

Start with several reviewed portfolio cycles. Track reproducible findings,
accepted vs rejected PRs, escaped regressions, review time, and credits per
accepted fix. Improving those signals is more useful than increasing agent count.

The first pilot, now paused, uses `modelcontextprotocol/typescript-sdk`, the owned
fork `sidagarwal-labs/typescript-sdk` and a pinned public baseline. Its pilot
workflow is intentionally read-only: it verifies contribution policy and
baseline commands, searches for duplicate/eligible work, and stages a report.
It does not build a code patch, modify the fork, comment upstream, or submit an
upstream PR. Its AI policy requires disclosure and human understanding; obtain
human approval before any upstream coordination. The hosted agent has no
fork-write credential. Any later implementation workflow needs its own
immutable-test, patch-scope, and review gates.

Do not automatically submit across projects or give the portfolio factory a
token with broad access to other repositories. The shared admission action uses
the catalog's exact workflows and repositories and applies one combined daily
budget; adding a project does not multiply the allowance. Read-only cross-repo
access and staged outputs still require their own runtime validation before
claiming the OSS pilot is operational.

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
