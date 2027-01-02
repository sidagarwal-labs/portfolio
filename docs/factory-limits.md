# Software Factory 2.0: operating limits

This is the operator reference for the [GitHub-native factory](software-factory.md).
It distinguishes enforced limits, coordination guidance and external constraints.
The [dashboard](https://agarwal-labs.com/factory) reads the deployed workflow
allowances; this guide explains the other gates. Neither is an account invoice.

## What changed and why

| Decision | Before 2.0 | First 2.0 rollout |
| --- | --- | --- |
| Paid admission | Only Portfolio checked that a whole job fit | Every paid project needs its own agent + detection + 70-credit margin at dispatch and again in the paid queue. No higher spending limit. |
| Team size | Up to eight active specialists | The coordinator decides from risk, uncertainty and independent work. No minimum or fixed role count. Eight remains the maximum. |
| Closing time | Credit and call guidance only | Reassess progress and remaining capacity around 30-35 minutes. Finish early or continue within scope if verification still fits. Never extend the 45-minute agent step. |
| Learning | Closed issues/PRs, empty streak and interruptions | Count slow runs too. Record actual reported checks separately from broad topics. **Observation only** by default. No duplicate veto. |
| Interrupted work | Saved candidate linked from a run | Show the original revision, digest and expiry when known. A local data-only inspector checks the exact bytes and frozen tests. Still unreviewed. |
| Failed external review | Block delivery | Flag the receipt. An explicitly enabled, verified secondary review can return a finding or satisfy this one gate. No blind retry or automatic approval on failure. |

### Current switches

At the December 20, 2026 audit the four existing repository switches below were
on. These are observations, not hardcoded defaults. Unset is off for each.
The new memory switch was unset. Check **Settings > Secrets and variables >
Actions > Variables** before changing policy.

| Repository variable | Effect |
| --- | --- |
| `SOFTWARE_FACTORY_ENABLED=true` | Recurring AI and project controllers. Does not cancel in-flight work or forbid every manual preview. |
| `SOFTWARE_FACTORY_AUTO_MERGE=true` | Also requires enabled. Only eligible automatic Portfolio products can ship. |
| `SOFTWARE_FACTORY_PARALLEL=true` | Also requires automatic delivery. Permits one funded, disjoint Portfolio peer, not two discoveries. |
| `SOFTWARE_FACTORY_MAINTENANCE=true` | Enables diagnostics and transient-read handling. A paid maintenance investigation also requires automatic delivery. |
| `SOFTWARE_FACTORY_MEMORY=advisory` | Opt in to filtered prior observations in eligible discovery briefs only. Also requires upkeep and automatic delivery. Unset to return to observation only. No extra lane. |
| `SOFTWARE_FACTORY_COORDINATED=true` | Prioritize eligible cross-room work each heartbeat. One new room at a time, no extra paid polling. |
| `SOFTWARE_FACTORY_SPEC_KIT=true` / `SOFTWARE_FACTORY_SENTENCE_TRANSFORMERS=true` | Independent staged fork grants, requiring coordination and the exact open owner ticket. No submission rights. |
| `SOFTWARE_FACTORY_CONTINUATIONS=true` | One exact, deliberate pre-review checkpoint continuation on the same main, with fresh budget and all original gates. |
| `SOFTWARE_FACTORY_ORDER_HANDOFFS=true` | Separately opt into [one interrupted order handoff](software-factory.md#interrupted-order-handoff). Only an unpaired primary product order with verified isolated drafts, before test preview or integration. No trial, reporter, review or failed-test replay. |
| `SOFTWARE_FACTORY_SECONDARY_REVIEW=copilot` | [Secondary Portfolio review](software-factory.md#secondary-review-after-an-execution-failure) only after a verified primary execution failure. |
| `SOFTWARE_FACTORY_ALERT_ISSUE` | Optional [owner operations thread](factory-3.md#enable-notices-separately). At most five new notices per check. Not a worker or work order. |
| `SOFTWARE_FACTORY_CASE_TRIAL` | Optional [single writing order](factory-3.md#one-writing-order-after-a-reviewed-week) by issue number after a verified observation week and explicit signed grant. No extra paid lane or retry. |
| `FACTORY_PROVISIONAL_TEST` | Normally absent. One [supervisor-verified provisional test correction](software-factory.md#recovering-a-prematurely-frozen-provisional-spec), bound to the original source and exact digests. Not permission to change accepted tests. |

Stopping new work is not cancellation. For a full stop follow the
[stop switch procedure](software-factory.md#review-queue-and-stop-switch).

## Compute, concurrency and cost

The [catalog](../.github/factory-projects.json) and the three workflow sources
share **10,000 estimated credits in the preceding 24 hours**, not a daily
midnight reset or three separate budgets. All times here are minutes.

| Hosted lane | Agent credits | Detector credits | Reserved | Maximum prior spend for one team | Agent calls | Agent step / job |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Portfolio](../.github/workflows/portfolio-factory.md), including staged assignments and maintenance | 1,000 | 100 | 1,170 | 8,830 | 250 | 45 / 60 |
| [Spec Kit and Sentence Transformers](factory-projects/fork-teams.md), **each** via Portfolio | 1,000 | 100 | 1,170 | 8,830 | 250 | 45 / 60 |
| [Reticle](../.github/workflows/reticle-factory.md), assignment required | 500 | 30 | 600 | 9,400 | 150 | 45 / 60 |
| [MCP TypeScript SDK](../.github/workflows/mcp-sdk-factory.md), **paused** | 150 | 30 | 250 | 9,750 | 35 | 35 / 50 |

- Agent limits pool the coordinator and all specialists. Not per person, token
  counts or guaranteed spend. The separate detector has its own 10-minute job,
  500-call proxy default and much lower credit control. Both generated proxies
  set a five-cache-miss control. Safe-output job timeouts: Portfolio 45, fork
  workflows 15. No new model provider, model change or separate API key.
- One shared primary paid lane. A Portfolio pair reserves **2,340** (prior spend
  at most **7,660**); use the larger of the partner's reservation or observed
  charges if it overshoots. Fall back to a single primary if only one fits.
  A peer never gets that discount. Independent non-AI CI can overlap.
- [Coordinated dispatch](software-factory.md#coordinated-work) can also fund
  one staged Spec Kit and one staged Sentence Transformers team. Four full
  allowances reserve **4,680** from the shared 10,000, not four separate
  budgets. Each Python room's rolling allowance is **2,340**, including prior
  owner assignments. Up to two automatic starts (one new issue) in 24 hours,
  never the same issue/base or PR/head twice. Isolated baseline and candidate
  validation have 60 minutes each on Linux CPU.
- The [ledger](../scripts/factory-dashboard.mjs) counts whole runs active or
  updated within 24 hours across branches, including failures, previews and
  detection. Use per-response usage, not cumulative counters. Missing,
  ambiguous, rerun or incomplete coverage and unreserved active work block
  admission. Queued/skipped inference needs affirmative evidence. A reservation
  is not a second charge. The final response can overshoot a stop.
- The published dispatch screen accepts snapshots aged 0-30 minutes. The
  [paid queue](../scripts/factory-projects.mjs) independently rebuilds usage;
  manual dispatch skips gh-aw's native daily guard, not this check. Check
  combined usage before manual work. Copilot plan limits, organization policy,
  upstream reviewer quotas and Actions compute are separate. There is no
  repository-managed monthly invoice cap.
- [Role models](software-factory.md#adaptive-roles-and-model-tiers) are
  required, not fallback choices. No nested delegation or separate CLI runs.
  Eight active specialists is guidance; **eight active writer workspaces**,
  disjoint file ownership, serial integration and IDs of 1-40 lowercase slug
  characters are [enforced](../scripts/factory-workspace.mjs).
- Portfolio planning: at most a quarter of the agent budget on alternatives,
  reserve about 250 credits for closing. At **750 estimated agent credits
  or 180 pooled calls**, stop adding scope. The 30-35 minute time check
  is not a cutoff. A slow prior run is not a reason to stop an unrelated one.
  The 1,800-second background-task wait watchdog is separate. Full suites run
  outside paid inference. No artificial target for keeping workers busy.

## Scheduling, assignment and retry

| Control | Effective limit |
| --- | --- |
| [Heartbeat](../.github/workflows/factory-dashboard-heartbeat.yml) | 15-minute environment wait; stop if queued for under 10 minutes. One running and one pending beat. Up to three dispatch attempts with 15-second incremental backoff. Best-effort revival at minute 41 every six hours. Beat and each controller job: five minutes. |
| [Portfolio slot](../scripts/factory-cycle.mjs) | Hourly at :21 UTC, up to 24 primary slots/day, **not** 24 guaranteed paid jobs. Cron has 30 minutes before missed discovery recovery. Keyed work need not wait. An earlier attempt consumes the slot; reclaim a single cron for keyed work only on verified pre-inference skip. |
| Queue order | Verified returns, then an eligible read-only reassessment, owner orders, then maintenance or discovery. Any non-parked Portfolio factory item stops discovery. Unknown evidence stops scheduling. Unrelated CI does not reserve a product contract. |
| [Ordered reassessment](software-factory.md#recovering-an-out-of-order-review) | Recurring AI + automatic delivery + maintenance. One staged bot assignment per published source and PR, bound to its head. Requires a verified late assessment before inference. Uses one normal slot and 1,170-credit reservation. No writers, republishing or waiver of release checks. |
| [Owner order](../scripts/factory-orders.mjs) | One scope: `factory`, `robotics`, `writing`, or staged `research-reporter` sharing the factory contract. Owner-authored, open, unlocked, no assignees/comments/holds. Owner adds `factory-ready` last. Claim before six days; one keyed first attempt, 90-minute lease. History: seven days. A lease expiring is not a retry grant. An attempt verified [empty](software-factory.md#bounded-retries) earns one same-key retry at least an hour later, not for case trials or the reporter. |
| [Order handoff](../scripts/factory-order-handoff.mjs) | Optional, after at least 35 minutes of successful CLI execution and a verified incomplete stop. One new primary lease keyed to the same approval and original run. A separate 1,170-credit reservation inside the existing rolling limit. No peer, extra lane, second continuation or automatic approval. |
| Pairing | One eligible disjoint order beside a funded primary order or compatible repair. Check the new primary up to eight times at 15 seconds, then wait for the heartbeat. Same revision, live job, reserved companion and non-conflicting scopes must still agree. |
| Repair | One funded attempt per verified rejected revision, not one forever per ticket. A distinct, independently rejected digest with complete history may earn another. No unchanged retries, edits to the rejected branch or weakening frozen tests. A proven admission-only failure can defer that key. The first backlog-preparation failure for a repair key can also defer once, only with complete evidence that admission and both inference jobs were skipped; subsequent attempts stay consumed. An admitted attempt verified [empty](software-factory.md#bounded-retries) earns one same-key retry at least an hour later. |
| [Maintenance](../scripts/factory-maintenance.mjs) | Only with an empty Portfolio queue, in place of a normal slot. Inspect up to 12 ordinary automatic runs from 24 hours. Priorities: one saved pre-review interruption after at least 30 CLI minutes, two install failures, two runs of at least 35 CLI minutes, three consecutive explicit no-change results. Up to five evidence references. |
| Cooldown | Consecutive no-change results on one `main` revision defer discovery after the last completion: three for two hours, four for six, five or more for 24. Another result, a new `main` revision or a newer owner order restarts the count. The count reads the seven-day history with at most 12 extra job reads, skipping older runs that finished within five minutes of creation. No per-topic veto. A gap over two hours beyond the cooldown is investigated only without a higher-priority explanation. Orders and repairs retain priority. |
| Maintenance cost | At most one paid investigation in 24 hours and once per cause in seven days. It cannot commission itself. One verified unpaid backlog-preflight failure can defer that exact case once. Synthetic diagnostics cost no inference; one probe per observed episode. |
| Transient errors | One pre-inference dependency retry after five seconds for `ECONNRESET`, `ETIMEDOUT` or `EAI_AGAIN`; one metadata GET retry after two seconds on 502/503/504 with upkeep. No generic write or failed-test retry. Draft checks and delivery get one more run after a verified runner or service failure; native PR CI gets one failed-job re-run by the delegated owner; paid work is retried only under [bounded retries](software-factory.md#bounded-retries). A data-branch race allows one conditional retry only when the snapshot blob is unchanged. |

## What agents can change

- Discovery starts at `/` with a clean first-time visitor at **390x844 and
  320x640**, then at most two adjacent journeys. Desktop reference: 1440px.
  Require one completed explorer's Find, Contribution and Destination report.
  Rank up to three opportunities, choose one coherent outcome. Read-only
  website review can rank five findings. Preview and role-check modes cannot
  publish. Design previews require an explicitly approved issue.
- The [sandbox](../.github/workflows/portfolio-factory.md) uses repository-scoped
  GitHub reads, approved-integrity filtering, a shell allowlist and restricted
  network. Host/sandbox browser and font parity are required. Exploration uses
  loopback port 4176; readiness uses up to 20 retries, one-second spacing,
  two seconds per request and a 30-second retry window. Tests use port 4175.
- [Portfolio patch](../scripts/factory-quality-gate.mjs): **24 files / 256 KiB**
  total including tests. Above six files or 64 KiB requires explorer assessment.
  Automatic delivery requires source TS/TSX/CSS outside content plus new
  TypeScript regression files/helpers. No generated content, binary/link edits,
  existing test/helper changes, workflows or dependency updates in that lane.
- Maximum one draft PR and one issue at the framework level; agent must choose
  **one** draft, finding or no-op, not both writes. No stacking, no fallback
  issue for a failed PR, title deduplication, one screenshot upload request.
  Verified replacement drafts must change source and carry all frozen tests.
- Maintenance, reporter and Reticle use **six files / 64 KiB** each with
  narrower path lists. Maintenance can propose edits only to the cycle, flow
  and maintenance scripts plus new Node regression files. No self-publication.
  Reporter changes require the reporter, a new script test and browser coverage.
  [Allowed paths](../scripts/factory-quality-gate.mjs) are not general write grants.
- Check provisional test inputs, expected values and controls before freezing.
  Each new spec needs a real failing assertion on clean unfixed source. No
  import/setup errors, timeout substitutes, skipped cases, expected failures,
  flakes or focused-only CI. [Playwright defaults](../playwright.config.ts):
  zero retries, two CI workers, 30 seconds/test, five seconds/assertion,
  120 seconds for server startup.

## Review, delivery and recovery

| Gate | Limit |
| --- | --- |
| [Test portfolio](../.github/workflows/test-portfolio.yml) | 20 minutes for test, five for read-only attestation, five for handoff, 30 for delivery. Separate trusted jobs. One validation per draft head; reconcile missed completions over 24 hours and ready PRs on each beat. |
| Independent review | Fresh reviewer approval bound to the exact SHA-256; separate detector, native CI and completed finding-free Codex app receipt on the exact head, or the explicitly enabled secondary review after failure. Request once. Extra labels, unresolved threads, requested changes or human holds block delivery. |
| Revalidation | One fresh integration after review. One more only for verified base movement, never for failed tests. Rebuild stale previews only from ancestors. Test, attest and delivery trees must agree. |
| [Delivery](../scripts/factory-delivery.mjs) | Single-commit bot proposal on owned `main`. Regular two-parent merge, atomic comparisons of base, head and predecessor refs. Never force, bypass branch protection or squash. Poll merge confirmation 12 times at five seconds, Pages 40 times at 15 seconds. No automatic redeploy after failure. |
| Evidence | Seven days for candidates, screenshots, baseline/failure proofs and proposals; one day for return transfer. The repository default for ordinary Actions logs/artifacts was 90 days at audit, **not** a longer repair window. Evidence JSONL/failed assertion reports: 32 MiB each; checkpoint receipt: 64 KiB. |
| Feedback | At most five failing assertions (160-character title, 800-character message) or five inline findings (1,200 characters each); supervisor/revision feedback excerpts up to 4,000 characters. A digest is not proof a test passed. |
| Interrupted work | Pending independently approved patches get one read-only validation per run/digest. Green without a publication receipt still needs supervision. Ordinary unreviewed patches are for [inspection only](software-factory.md#inspecting-an-unreviewed-handoff); [deliberate continuations](software-factory.md#one-funded-continuation) use a separate verified receipt. |

## Memory, reporting and data bounds

- The [learning brief](../scripts/factory-cycle.mjs) uses up to 12 recent
  eligible decisions from the latest 50 closed items. Six rotating topics,
  two improvement then two repair slots; alternate coverage gaps and a full
  rotation. A declined item weighs three instead of one in focus selection.
- Portfolio stop lessons: up to 12 failed, cancelled or timed-out first
  attempts from seven days. Up to three job-backed causes, recovery checks
  and run IDs go to an automatic product team with maintenance enabled.
  These are not permission to retry or a substitute for original evidence.
- [Discovery memory](../scripts/factory-memory.mjs): up to three reported
  checks and one distinct next suggestion; allowlisted vocabulary, 220-character
  payload. Seven-day replay, latest 24 records searchable. Advisory mode passes
  at most three prior same-base no-change reports from the existing 12-run,
  24-hour sample. No raw logs, model reasoning, test-author context or patch
  content. Not a new authority for assignment, spending or release.
- [Refresh](../.github/workflows/factory-dashboard.yml): on transitions and
  heartbeat, plus best-effort cron at :07/:22/:37/:52. Ten-minute snapshot,
  five-minute diagnostics. Browser refresh every minute, 15-second timeout;
  unverified after 30 minutes, over one minute in the future or failed refresh.
  No typing without a fresh in-progress run **and** agent job.
- Seven-day reporting before trimming. At most 100 runs retained per project
  in the display snapshot; 20 shown in history. Up to 12 delivery rows, 12
  recent stop transitions, five unreviewed references and seven maintenance
  attempts. Credits are unknown on missing evidence, not zero.
- [Rollout progress](factory-3.md): last snapshot per UTC day for 28 calendar
  days plus ten distinct post-start deployment receipts. A source lookup
  warning in its last 24 hours does not extend the seven-day repair history.
  The historical series is never used for admission or release.
- The advisory case reader measures up to 20 recent draft checks and links
  up to 12 intervention receipts per case. Unknown attribution does not count
  as unattended. The isolated publisher rejects stale data and JSON over
  1,000,000 bytes. The separate live check has a six-minute job timeout.
- Usage metadata: up to 100 pages of 100, usage reports up to 100 for
  admission/forks or 1,000 for Portfolio reporting. Controller history:
  10 pages of 100. Single-page job/artifact and reconciliation checks require
  complete evidence where used. Automatic release checks up to 100 review
  threads, checks and statuses and two closing references; pagination or an
  unrelated closing issue blocks release. PR contract lookup rejects 3,000
  or more files. These bounds do not permit sampling to approve work.

## Other rooms

| Room | Authority and limits |
| --- | --- |
| [Reticle](factory-projects/reticle.md) | One pinned fork baseline, one staged repair per issue and pin. Sole assignment by another human, not a claim, app or self-assignment. Screen up to five additional reports from the latest 100; one complete 100-event timeline and 24 KiB assigned brief. Check jobs: five minutes authorization, 55 verification, ten publication. One new fork branch only after personal post-validation sign-off at most 24 hours old. No upstream writes. |
| [MCP TypeScript SDK](factory-projects/mcp-typescript-sdk.md) | Paused; workflow remains registered for accounting. When enrolled, scout every six hours, at most ten eligible bugs per pass, complete 100-event timeline, no competing claims. Owner decision at most 15 minutes old on a candidate at most six hours old; queue approval under 30 minutes. A missing run after 30 minutes blocks. One read-only staged validation, no implementation. |
| [GitHub Spec Kit and Sentence Transformers](software-factory.md#owner-staged-assignments) | Read-only watches plus separate [staged fork grants](factory-projects/fork-teams.md). One owner assignment per ticket/pin in seven days. Spec Kit: design only. Original retrieval pin retired; one rejected-digest correction. Separate SPLADE NLI pin: two example files plus a CI-only check. No upstream writes or bypass of maintainer approvals. |
| [Benchmark Reliability Lab](software-factory.md#benchmark-reliability-lab) | Watch only on refresh. Separate #258: one owner-only staged assignment in the first seven days of the ticket, within the shared Portfolio primary allowance (1,170 reserved). One public grader and one new test file, 64 KiB combined. Independent baseline/candidate CPU checks. No parallel grant, private data, fork or upstream writes. |
| [Local LLM research](factory-projects/looped-compute-budget.md) | Not a hosted Copilot job. Separate exact enrollment and two-field public signal. Poll local state once/minute; local state under two minutes old; phase changes immediate, repeated active/idle reports at most every two minutes; eight-minute expiry. Browser signal timeout ten seconds. No GPU control from the site. |

The [contribution observer](software-factory.md#contribution-watches) checks up to
four open PRs per watch, the last updated closed PR and 45 recent issues, even
while a PR waits. It shows at most three unassigned leads. This is independent
of the **two paid Portfolio teams**: monitoring and external CI need no paid
team. Spec Kit requires explicit permission to submit again with three PRs
open. Sentence Transformers normally allows two open non-drafts until three
are merged. Always recheck the current upstream rules before submission.

The separate [registered GPU campaign](https://github.com/sidagarwal-labs/looped-compute-budget/blob/de23ec818b3b8ef35f4b4c19811f6e0853129050/docs/scaling-campaign.md)
has one worker, 42 starts total, at most 18 trials and four hours per round.
A full four-hour window must fit before January 5, 2027, 17:00 Eastern.
Continuous admission requires the campaign's own activation; otherwise
12-hour slots apply. No automatic retries of partial trials. Its
[resource guard](https://github.com/sidagarwal-labs/looped-compute-budget/blob/de23ec818b3b8ef35f4b4c19811f6e0853129050/loopbudget/factory.py)
polls at five-minute intervals, needs a fresh order, 10 GiB free disk,
temperature below 78 C, at least 3,072 MiB free GPU memory and utilization
at most 30% before starting. Training thresholds: below 86 C and at least
1,024 MiB free. These are the registered limits, not live measurements;
the factory rollout does not change them.
