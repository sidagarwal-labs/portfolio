# Software Factory 3.0: rollout tracker

**Goal:** give the factory a bounded outcome, then intervene only for a real
decision. A work item must end in a verified result, a justified no-change,
or a visible stop with an owner and a next action. A successful workflow
alone is none of those things.

This is the implementation checklist and design decision record, not a work
order. The [dashboard](https://agarwal-labs.com/factory) shows operational
evidence. The [operating limits](factory-limits.md) still govern every run.

## Milestones

Last reviewed **2026-12-28 UTC**. Update a row
when the evidence changes. **Implemented** is not a claim that code is live.
Attach the exact check, Pages run or observation when
marking an item verified. Keep the remaining steps open if a predecessor fails.

| ID | State | Next owner and completion evidence |
| --- | --- | --- |
| 01. Stabilize the controller revision | Verified | [#250](https://github.com/sidagarwal-labs/portfolio/pull/250) landed. [SPLADE assignment](https://github.com/sidagarwal-labs/portfolio/actions/runs/52181347557) and [independent validation](https://github.com/sidagarwal-labs/portfolio/actions/runs/52182685305) passed on `2740bb5a`. The data reproduction and default suite ran. This is not upstream submission approval. |
| 02. Recover before paid work | Verified in CI | [Feedback and attempt checks](../scripts/factory-repair.mjs) distinguish publication timestamps from edits and can defer one verified unpaid preparation stop. The [regressions](../scripts/test/factory-delivery.test.mjs) cover edits, changed heads, repeated stops and reassessment expiry. |
| 03. Review and release separately | Released | [#251](https://github.com/sidagarwal-labs/portfolio/pull/251) shipped after [exact-tree and family verification](https://github.com/sidagarwal-labs/portfolio/pull/251#issuecomment-8133436965). [#252](https://github.com/sidagarwal-labs/portfolio/pull/252) followed on the tested tree. |
| 04. Publish the scorecard | Live; multi-day sample pending | [Published snapshot](https://github.com/sidagarwal-labs/portfolio/blob/339e817056063ea3f63bdb4e3b718c4fe9cbd93e/status.json) and the **Factory maintenance** panel on Pages. Check the next UTC day is selectable. |
| 05. Prove a live return | Verified | [#248](https://github.com/sidagarwal-labs/portfolio/pull/248) and [#249](https://github.com/sidagarwal-labs/portfolio/pull/249) were closed after [one automatic return](https://github.com/sidagarwal-labs/portfolio/actions/runs/52205578757) produced [#253](https://github.com/sidagarwal-labs/portfolio/pull/253). [Verified live](https://github.com/sidagarwal-labs/portfolio/actions/runs/52216626877) in 91 minutes from the final dispatch, not from the first attempt. |
| 06. Compare ten deliveries | 1/10 at 06:13 UTC | Operator: examine the ten distinct deployment receipts in the tracker, not the sum of weekly snapshots. Record sample size, exceptions, quality and cost before changing goals or capacity. |
| 07. Surface blocked work | Implemented; alerts opt-in | [Exceptions](../src/features/factory/FactoryCases.tsx) include actor, action, earliest known eligibility and deadline. [Watchdog](../scripts/factory-watchdog.mjs) deduplicates case and missing-telemetry notices. Operator: provision the separate thread below and verify the first real episode. |
| 08. Track autonomy | Implemented; needs live samples | [Observation](../scripts/factory-case-observer.mjs) groups attempts and publishes intervention receipts, non-overlapping phase durations, CI timings, incident and recovery counts. [Replays](../scripts/test/factory-cases.test.mjs) test duplicate and missing evidence. |
| 09. Compare before trial | Implemented; week pending | [Read-only comparison](../.github/workflows/factory-dashboard.yml) runs on refresh. Examine differences for a week before considering the disabled [one-order trial](../scripts/factory-trial.mjs). No second dispatcher for eligible production orders. |
| 10. Verify release behavior | Verified | [Independent matrix](../tests/e2e/factory-journey.spec.ts) and [revision-bound production check](../.github/workflows/deploy.yml). [First live verification](https://github.com/sidagarwal-labs/portfolio/actions/runs/52205022520) on `bdccef1c`. Never replace full CI or automatically retry failed deployment. |
| 11. Restore fork readiness | Diagnostics implemented; grants held | [Fork readiness](../scripts/factory-forks.mjs) reports both tips independently of the automatic pin. Owner: review the differences below, synchronize only the owned fork if appropriate and submit a separate reviewed pin change. |
| 12. Decide whether to scale | Deferred | After 05, 06 and 08, measure eligible work delayed solely by occupied lanes. Increase one limit at a time only if queue time falls without more escapes, interventions or spend per delivery. |

**Bridge verification:** 56 proxy, 257 script and 845 browser tests passed on
the hosted merge preview, including the Windows fixture's Linux counterpart.
The failed-source deadline regression was observed failing before its fix.
Read-only replay with actual GitHub evidence connected #248 and #249 as one
outcome with three attempts and the original deadline. Reconstructed both
patch digests and all carried test blobs on the current and proposed trees.
The public seven-day window later dropped the source of the #245 reassessment;
that assessment no longer appears as a new independent case.

**Controller verification:** [#252](https://github.com/sidagarwal-labs/portfolio/pull/252)
followed #251. The [initial hosted check](https://github.com/sidagarwal-labs/portfolio/actions/runs/52191242908)
passed 56 proxy, 270 script and 856 browser tests. The [independent review](https://github.com/sidagarwal-labs/portfolio/pull/252#pullrequestreview-6524574121)
still found five gaps. All five were reproduced before fixing trial re-entry,
uncertain review attribution, deferred admissions, open incidents and timing
for owner-delivered corrections. [CI on 7d23de81](https://github.com/sidagarwal-labs/portfolio/actions/runs/52193776025)
passed 56 proxy, 276 script and 856 browser tests. The [second review](https://github.com/sidagarwal-labs/portfolio/pull/252#pullrequestreview-6524680580)
led to four more regressions: unavailable slot evidence, a closed reporter,
a failed deployment obscured by a later green run, and a recovery outside
the learning brief. The rejected-trial replay now also exercises the actual
heartbeat with the trial variable absent. [CI on 13f4f9ef](https://github.com/sidagarwal-labs/portfolio/actions/runs/52196500707)
passed 56 proxy, 280 script and 856 browser tests. The [next review](https://github.com/sidagarwal-labs/portfolio/pull/252#discussion_r5069368300)
identified an owner re-grant that could look unattended; a paid failure and
renewed order now reproduce that case. [CI on f2858c3a](https://github.com/sidagarwal-labs/portfolio/actions/runs/52198631849)
passed 56 proxy, 281 script and 856 browser tests. The [follow-up](https://github.com/sidagarwal-labs/portfolio/pull/252#pullrequestreview-6524857310)
also identified false product alerts before reporter pickup. The regression
keeps five held or supervised reporters out of product cases while retaining
the genuine product hold and all discovery blockers. [CI on a93321ce](https://github.com/sidagarwal-labs/portfolio/actions/runs/52200584179)
passed 56 proxy, 282 script and 856 browser tests. The [review](https://github.com/sidagarwal-labs/portfolio/pull/252#pullrequestreview-6524933981)
requested human assessment of incomplete PR history and discussion timing.
Both were reproduced and covered in the [case replays](../scripts/test/factory-cases.test.mjs).
[Final CI on c0e19b1d](https://github.com/sidagarwal-labs/portfolio/actions/runs/52202751818)
passed 56 proxy, 284 script and 856 browser tests before release.

The new pixel-based check was also run against the
digest-verified [retained #249 browser build](https://github.com/sidagarwal-labs/portfolio/actions/runs/50753401253/artifacts/17418355822).
It rejected Retro + Light hover on Tiles at **2.818:1** on both 320 and 390 px
phones; eight controls passed. The same suite passed on the current product
without the shortcut. A local release rehearsal accepted the matching HTML
revision and rejected the stale revision. These are not live Pages results.

## Baseline and the first live trial

The [frozen snapshot](https://github.com/sidagarwal-labs/portfolio/blob/4146a2f6d27f520eb09369b58926e6b17a781548/status.json)
was generated at **2026-12-27 22:40:27 UTC**. Over the preceding seven days,
GitHub reported 704 controller and 870 dashboard runs on `main`. Of 32
Portfolio workflow runs, 26 scheduled runs skipped the agent, one repair
failed before inference, four used inference on product work (including
reassessment) and one was the separate SPLADE assignment. These are workflow
counts, not billable hours. The [scorecard definitions](software-factory.md#improvement-scorecard)
exclude the assignment from product cost.

To reproduce the run counts, use the [Actions runs API](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)
for `factory-cycle.yml`, `factory-dashboard.yml` and `portfolio-factory.lock.yml`
with `branch=main` and `created=2026-12-20T22:40:28Z..2026-12-27T22:40:27Z`.
Check the agent job, not just the overall conclusion, in the frozen snapshot.

| Portfolio measure | Baseline | First review target |
| --- | ---: | --- |
| Verified deployments / controller-delivered repairs | 1 / 1 | Collect 10 new deployments; count a repair as a subset, not an extra delivery |
| Both checks green, still open over 120 minutes | 2 of 2 PRs | 0 overdue; show missing coverage separately |
| Median time to live | 327 min (one sample) | At most 60 min |
| First draft validations passing | 3 of 3 | At least 90%; also measure missed defects |
| Estimated automatic product credits per deployment | 1,778.95 | Improve without relaxing quality; not the marginal cost of #245 |

Two overdue PRs represent **one unfinished outcome**, not two independent
requests. [#248](https://github.com/sidagarwal-labs/portfolio/pull/248) added a
shortcut; [#249](https://github.com/sidagarwal-labs/portfolio/pull/249) fixed
one contrast problem. After a [review quota failure](https://github.com/sidagarwal-labs/portfolio/pull/249#issuecomment-7905550148),
the [secondary reviewer](https://github.com/sidagarwal-labs/portfolio/pull/249#discussion_r4998526713)
found another: Retro, Light, Tiles, hover. The label measured 2.85-3.63:1
against a 4.5:1 requirement. Both CI runs being green was not sufficient.
The [builder run](https://github.com/sidagarwal-labs/portfolio/actions/runs/50749108430)
took 23 minutes and [trusted validation](https://github.com/sidagarwal-labs/portfolio/actions/runs/50753401253)
took 14. At the snapshot, #249 alone had waited 9,512 minutes after CI.
Speeding up the builder cannot recover that time.

At **2026-12-28 00:09 UTC** the read-only case replay measured 159 h 41 min
blocked after the unpaid queue failure, versus 31 min of inference and
50 min of CI for the whole family. The source and both reviews were linked,
but secondary review requests remained unattributed. This single replay
cannot establish a capacity trend or an unattended delivery.

The [next queue job](https://github.com/sidagarwal-labs/portfolio/actions/runs/50760235852/job/156637791693)
rejected feedback before the budget check. The REST timestamps differed by a
second. Match [global node IDs](https://docs.github.com/en/graphql/guides/using-global-node-ids)
across APIs and verify actual edits, revision, bot, review, location and text.
Do not simply allow a time tolerance. Both numeric IDs exceed the range of
GitHub's [deprecated GraphQL Int fields](https://docs.github.com/en/graphql/reference/pulls#pullrequestreviewcomment).

**Time-sensitive:** the [root source](https://github.com/sidagarwal-labs/portfolio/actions/runs/50738921290)
leaves the controller's seven-day history at **2026-12-28 05:55:42 UTC**
(00:55:42 Eastern). Its approved artifact has a different expiry, 06:16:35 UTC.
An attempt starting before the cutoff does not guarantee that later verification
can still see the family. If evidence is incomplete, keep the stop, ask the
owner to disposition the family and use a fresh eligible case for 05. Do not
rerun the old job, discard tests, silently park work or extend an approval.

### Room readiness

The [catalog](../.github/factory-projects.json) describes seven rooms, not seven
always-on agents. The [coordinator](software-factory.md#coordinated-work)
shares funded capacity, not permissions. At this review:

- **Portfolio** can deliver owned product work. The open family prevents
  discovery; that is not a general ban on disjoint approved orders.
- **Spec Kit:** the [automatic pin](../scripts/factory-assignment.mjs) and
  owned fork were `ef49c038`, while [upstream](https://github.com/github/spec-kit/commit/571736d35db0f0611f2faf90bc0703f2eb632670)
  had advanced to `571736d3`.
- **Sentence Transformers:** [upstream](https://github.com/huggingface/sentence-transformers/commit/127d1dea0ffe09097fcb08c57f71541c637e4e76)
  and fork were `127d1dea`, not the automatic pin `4144e499`. The SPLADE
  exception applies to the owner assignment only. Neither fork passes the
  [automatic enrollment comparison](../scripts/factory-forks.mjs) on these
  revisions. Even matching pins would not make a lead a work order.
- **Reticle** waits for a maintainer assignment; **MCP SDK** is intentionally
  paused. Neither is a failed Portfolio worker.
- **Local research** runs under its own GPU controls. Compare held-out quality,
  reproducibility and GPU-hours locally. Keep the [two-field public signal](factory-projects/looped-compute-budget.md)
  separate. Never count training as a hosted deployment.
- **[Benchmark Reliability Lab](software-factory.md#benchmark-reliability-lab)**
  watches the public report. [#258](https://github.com/sidagarwal-labs/portfolio/issues/258)
  is a separate, one-time staging order, not a recurring team. Measure four
  incorrect acceptances under optimization on the unfixed public JSON/CSV
  matrix, zero on the candidate, and no change to normal results. Only
  independent checks count. This is not a deployment or leaderboard score.

## Case design: one durable case per outcome

Today the [cycle](../scripts/factory-cycle.mjs) asks the
[repair selector](../scripts/factory-repair.mjs) to reconstruct a family from
PR receipts and recent Actions titles. The [handoff](../scripts/factory-handoff.mjs)
checks delivery separately. [Flow reporting](../scripts/factory-flow.mjs)
sees two PRs waiting for review while [maintenance](../scripts/factory-maintenance.mjs)
sees a failed check. All three observations can be true. No single record tells
the owner which decision is due. The [delivery job](../scripts/factory-delivery.mjs)
already has the right separation of authority; keep it.

An example of the **proposed** handoff, using the baseline, not live instructions:

| Outcome | Last verified result | Next action | Stop condition |
| --- | --- | --- | --- |
| Phone shortcut, root #248, revision #249 | CI passed; review found a failing hover state; correction preparation failed before inference | Controller rechecks eligibility after the fix. Owner inspects if evidence is missing. | No replay after paid work, no new attempt on incomplete evidence, no release without a fresh verdict |

The journal must distinguish a **case** (one outcome), an **attempt** (one
bounded run) and an **effect** (one external change, such as requesting review).
The tracking dashboard is a read-only summary, never that journal.

Keep Actions, the existing Copilot workers, independent testing and the trusted
release job. Change what persists: a work order should survive a lost event,
expired runner, changed PR number or interrupted model session. A deterministic
controller owns the case. A model owns a bounded task, never the queue or the
authority to pay, approve or merge.

```mermaid
flowchart LR
  Q[Authorized outcome] --> C[Case and verified evidence]
  E[Events and periodic reconciliation] --> C
  C --> P{Next permitted action}
  P -->|Build or revise| W[Isolated worker]
  W --> V[Independent tests and review]
  V -->|New evidence| C
  P -->|All gates verified| R[Trusted release]
  R --> D[Verify deployed revision and behavior]
  D -->|Result| C
  P -->|Wait or stop| H[Next check or owner decision]
  H -->|New evidence| C
  C --> S[Read-only progress and exceptions]
```

1. **Intake.** Turn discovery into a proposed, testable outcome. Store the
   room, owner authorization, boundaries, dependencies, acceptance scenario,
   budget, stop rule and release class. Resolve verification by a trusted
   check ID, never execute commands supplied by an issue. A human decision
   belongs to a specific revision and scope, not all future work.
2. **State.** Record root ID, revision, base, policy version, effect key,
   attempt, actor class, evidence references and deadlines in a trusted
   controller journal. Store the result, not private conversations. Rebuild
   decisions from current GitHub evidence; history helps explain them, not
   renew them. Keep this separate from public reporting.
3. **Scheduling.** Events wake the controller; the heartbeat repairs missed
   events. Claim one effect conditionally before dispatch. Save the run ID
   when the [versioned dispatch API](https://docs.github.com/en/rest/actions/workflows?apiVersion=2026-03-10#create-a-workflow-dispatch-event)
   returns it. On an ambiguous response, reconcile by key before acting.
   A missing receipt is not permission to repeat a paid call. Recheck
   authorization, holds, freshness and capacity at the receiving queue.
4. **Review and recovery.** Split waiting on a service from a negative
   verdict, a failed setup, an unpaid stop and a real product regression.
   Keep a human hold distinct from a timeout. Renew work only on an eligible
   transition; retain frozen tests, full CI, exact review and atomic ref checks.
   Give the operator one list of exceptions, not a transcript for each worker.
5. **Delivery.** Only eligible Portfolio work can progress to automatic
   delivery. Keep fork outcomes at independently verified staging. After
   deployment, exercise critical journeys against the correct revision. A
   deployment failure or escaped defect is an incident, not a free retry.

### How far to rebuild

| Option | Benefit | Cost and decision |
| --- | --- | --- |
| Patch the existing selectors | Fastest way to recover this specific failure | Still reconstructs state on each read. Ship as a bridge, not the whole design. |
| GitHub-native case controller | One decision per outcome, reusable across worker types, no new model service | **Recommended first.** Start with a read-only projection. Later use a dedicated, access-controlled journal with conditional updates and one trusted writer, not the metrics branch. |
| Move orchestration to a durable workflow service | Persistent timers and signals across long waits and many repositories | Consider only if reconciliation is still missing deadlines or rebuilding history is consuming the controller budget. Keep Actions for isolated builds, CI and release. Never delegate release authority to the service. |

### Experiments and rollback

- **First experiment:** replay #245 and the #248 family against a read-only
  decision function. Include duplicate and out-of-order events, lost dispatch
  responses, edited feedback, reviewer outage, incomplete spend, changed
  base, human hold, expired evidence and failed deployment. Expect zero
  duplicate paid actions and zero releases without proof. A repeated input
  must not advance twice. Compare with live decisions before enabling writes.
- **One-case trial:** after review, switch exactly one owned class of work to
  the new controller. Never leave two dispatchers responsible for it. If an
  effect is duplicated, authority is ambiguous or a check is bypassed, stop
  new work, reconcile outstanding claims, then restore the old controller.
- **Quality:** test the shortcut across style, appearance, wallpaper and input
  states, including the missed hover case. Keep the scenario independent of
  the builder. Compare one policy or model change at a time on identical
  frozen tasks. Record failures and no-ops; do not pick the best of three
  attempts and report it as first-pass reliability.
- **Scale only on evidence:** first measure minutes when a fully authorized,
  non-conflicting item with budget waited solely for a lane. Review throughput,
  cost and escape rate together. A permanent runner cannot fix a stale pin.

### Measurement contract

| Measure | Counting rule |
| --- | --- |
| Unattended delivery within 24 hours | Of authorized automatic product cases at least 24 h old, count distinct roots deployed within 24 h with complete evidence of no manual intervention after admission. Include stalled and failed roots. Report unknown attribution separately; exclude read-only work and pre-admission skips. |
| Human intervention | Count distinct manual decisions, repair edits, approvals and restarts per root and per delivery. Separate delegated service actions from people; an owner login alone is not proof. |
| Time by stage | Timestamp preparation, inference, CI, reviewer wait, decision wait, capacity wait and deployment. Attribute elapsed time once per case; concurrent job minutes are a separate cost measure. |
| Recovery and expiry | Among eligible rejected roots, count those subsequently verified live, still open, held and expired. Track time to a next action or explicit escalation and any unannounced expiry. |
| Stability | Track post-release incidents, rollbacks, unplanned corrections and recovery time. A pre-merge correction is not a production failure. |

## Operations

### Order interruption: #255

On [run 52227821936](https://github.com/sidagarwal-labs/portfolio/actions/runs/52227821936)
the 45-minute agent step began at 05:01:38 UTC on December 28. The test
workspace was ready at 05:06:15, but the author started at 05:29:54:
**23m39s prepared but idle**, including one 12m58s coordinator turn.
Both builders finished by 05:35:35. The author finished at 05:44:17,
63 seconds after the incomplete signal. No candidate was assembled,
previewed or reviewed. The agent used 823.87 estimated credits plus 68.97
for detection. This was not a failing browser assertion or an admission cap.

The order had consumed its grant. Discovery-only continuation needed a
prepared patch; there was none. The [order handoff](software-factory.md#interrupted-order-handoff)
instead verified 35 edits across two isolated builders and an independent
author, reconstructing seven source drafts and two provisional specs as
data. This is not approval. Measure time to author launch (aim for five
minutes), time left for integration and review (reserve 15 minutes), the
number of funded handoffs (at most one per grant), both charges and the
actual deployment. Stop advice must not direct a user to a nonexistent patch.

### Inspect without dispatch

The [collector](../.github/workflows/factory-dashboard.yml) has read-only
repository access. It joins trusted run IDs and PR receipts before trimming
the display, not by title similarity. An isolated writer publishes only that
run's JSON to `factory-status`. The case projection and comparisons are
advisory; they cannot admit work. A failure to obtain supplemental evidence,
including slot or incident history, withdraws the comparison instead of
inventing zero spend or blocking the independent usage ledger. The outage
start persists across refreshes. A failed refresh withdraws current claims.

- **Portfolio outcomes** shows one row per case. The clock starts at the first
  verified paid admission, even after an unpaid attempt. Phase overlap is
  counted once; uncovered time stays unknown.
  A capacity wait requires consecutive observations at most 30 minutes apart,
  not simply an empty room. Timings cover at most the newest 20 completed
  first-attempt draft checks. Missing stage data is not a zero-duration CI run.
- A staged research reporter and a product UI order both use the Factory
  file boundary. A held or supervised reporter still blocks discovery unless
  parked, but is not a product exception. The [historical lookup](../scripts/factory-orders.mjs)
  matches the original label event and content digest even after closure.
  An edited or unavailable contract leaves product cost unknown. Both kinds
  of order remain in shared usage; history cannot authorize new work.
- Compare the proposed next action with the current controller's case-level
  route. This is not proof a dispatch happened. The latest comparison for up to
  28 UTC days is shown. Use the individual refresh logs and `factory-status`
  history when investigating intermediate differences. Do not add overlapping
  weekly totals. An older source may be read again for display only.
- The unattended percentage is a **verified lower bound**. Missing actor
  evidence, an owner request indistinguishable from delegated handoff, or a
  secondary reviewer with unknown requester cannot increase the numerator.
  For owner orders, check the original issue timeline even after closure.
  The initial grant is intake. Label changes, assignments, holds, reopens,
  title changes and comments between admission and completion are decisions.
  Bind each order key to its label event. Missing, truncated or edited
  evidence leaves attribution unknown; a re-grant does not start a new clock.
  Require the rejected PR and exact evaluation for each CI or review return.
  Only PR comments and reviews in the case interval count; later discussion
  neither adds an intervention nor fills a gap in the original evidence.
  Up to 12 intervention/uncertain references per case are linked; no comment
  text, raw job logs or identity credentials are stored in the dashboard.
- To report a production incident, the owner uses a separate `factory-incident`
  issue, **not** a product ticket. Use one line `Factory incident: rollback
  123` with the affected deployment run ID; supported types are `incident`,
  `rollback`, `correction`. Close it with `Factory incident: rollback 123
  recovered by 456` only after checking a later successful, revision-verified
  deployment. Both deployments must be observable in the window. The
  [release reader](../scripts/factory-releases.mjs) checks all owned main
  deployment runs, not just the PR summaries. It counts a failed deployment
  ID once, including earlier attempts, and links each affected run to its
  matching case. A later green run alone is not proof of recovery.
  Timing starts at the affected deployment's completion, not an inferred detection time.
  An open incident overrides a successful deploy. A verified owner-delivered
  correction can end the incident, but does not earn automatic delivery credit
  or retroactively make the original case unattended.

### Enable notices separately

Create one owner-authored, open, unlocked issue titled exactly
`Factory 3.0: operations` with only the `factory-alerts` label. Subscribe to it.
Set `SOFTWARE_FACTORY_ALERT_ISSUE` to its number, with recurring work and
maintenance enabled. [The watchdog](../.github/workflows/factory-watchdog.yml)
checks completed refreshes and has an independent best-effort cron at :13/:43.
It posts at most five new episode markers per pass, never to a product PR or
an upstream repository. It flags explicit stops, evidence due within 24 hours,
two-hour waits, or missing/stale telemetry. GitHub outages can delay both
paths. Unset the variable to stop notices. This does not turn off the factory.

### One writing order, after a reviewed week

This is **off by default**. Keep the normal hourly scheduler, credit ledger
and CI/release checks. A separate `case-writing` contract cannot use a normal
order, peer or manual publishing path. No permission comes from the public
snapshot. Do not start a trial to generate measurements.

1. First complete the replay cases and examine a week of observations. Choose
   eight successful, first-attempt `main` dashboard dispatches by Actions in
   ascending time order. The comparison step must have run. Cover at least
   seven days, at most 36 hours between observations, with the latest no more
   than a day old. Account for every discrepancy before signing.
2. Prepare a **new** open owner issue, unassigned and without comments, covering
   only the writing product boundary. Use the usual `software-factory` label
   and apply `factory-ready` **last**. Add these four separate lines to the
   body, with the actual measurable outcome. Dependencies are `none` or up to
   three comma-space separated owned PRs, such as `#20, #21`, merged to main.

   ```text
   Factory scope: case-writing
   Factory outcome: Readers can reach the notes archive by keyboard.
   Factory check: writing-journey
   Factory depends: none
   ```

3. With an authorized GitHub CLI, `node scripts/factory-trial.mjs 201` prints a
   **non-authorizing** template for issue 201. Substitute the actual issue.
   Review its order digest and `main` SHA. In a separately protected
   `factory-journal` branch, restrict updates to the owner for approvals and
   the trusted controller for claims; disallow deletion and force updates.
   If the repository cannot enforce these controls, **do not enable**.
   The owner makes a single signed, GitHub-verified commit to
   `cases/201/approval.json` with the eight run IDs in `observations` and
   `reviewedDifferences: true`. Never edit or recycle a previous receipt.
4. Only after that sign-off, set `SOFTWARE_FACTORY_CASE_TRIAL` to the issue
   number. Recurring, auto-delivery and maintenance must also be enabled.
   The serialized controller rechecks eligibility, base, dependencies,
   competing work, slot and budget. It conditionally creates
   `cases/201/dispatch.json` **before** making the versioned request and
   records its run ID with the expected blob SHA. The paid queue verifies the
   grant, both signed Actions commits (claim and receipt), unchanged claim
   data and exact recorded run again. One primary, no peer, paid reassessment
   or follow-on repair, even after a red draft or review. The original
   90-minute lease applies. `writing-journey` is a fixed test, not a command.
5. A missing response leaves a claim, not permission to retry. Reconciliation
   requires exactly one matching first-attempt bot dispatch. A missing or
   conflicting receipt, failed test, changed head or human hold stops work.
   Unset the trial variable to stop new selection. Withdraw `factory-ready`
   or hold the ticket and cancel running work separately if necessary.
   Inspect all claims before returning to normal routing. Never delete a
   claim to obtain another funded attempt.

### Verification and release

Run `node --test scripts/test/factory-cases.test.mjs` for the deterministic
replays and `npm run test:e2e -- factory-` for the browser flows. The phone
matrix covers 320 and 390 px, both styles and appearances, Tiles, Daylight
and a solid wallpaper, tap and keyboard. It verifies the guide before the
shortcut ships and requires the shortcut when its frozen spec is present.
The negative control measures rendered pixels, including the missed hover.

The release build embeds the exact SHA in the HTML. After Pages deployment a
separate read-only job waits for that revision, then checks phone navigation,
project links and the writing archive once. It does not follow external links,
merge code or redeploy. A wrong revision or failed behavior fails the workflow.

## Research behind the choice

| Reference | Use here | Do not assume |
| --- | --- | --- |
| [Movez on X](https://x.com/0xMovez/status/2133566261262995619) and [third-party course copy](https://onlinestool.com/blog/how-to-build-a-software-factory-with-gpt-6-3-astra-and-agent37-overnight) | A constrained queue and a handoff listing outcomes, evidence, spend and decisions needed | Overnight anecdotes or model rankings predict our results. [Persistent reasoning](https://developers.openai.com/api/docs/guides/persistent-reasoning) is per task, not a durable queue. [Agent37](https://www.agent37.com/docs/agents-api/concepts) adds separate hosting, metering and capacity. |
| [Agently OpenFactory](https://openfactory.agently.dev/#does) | Version roles, workflows, checks, limits, standards and metrics together. Preserve a handoff on every stop. | Its [runner](https://github.com/AgentlyLabs/OpenFactory/blob/4bee32e19295a50c182a924d5b2e9419e9fc2b69/docs/run.md) does not merge. Its [small trials](https://github.com/AgentlyLabs/OpenFactory/blob/4bee32e19295a50c182a924d5b2e9419e9fc2b69/docs/measurements.md) did not test PRs, CI or merging. |
| [Cursor pstack](https://github.com/cursor/plugins/tree/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack) and [poteto/how](https://github.com/poteto/how/tree/b1ef42969ea7a2bb50aa26c2480274828a0385e7) | Separate investigation, reproduction, measured optimization and release. Explain the flow and boundaries before critiquing them. Use blinded comparisons for consequential changes. | Every ticket needs a model panel, or a playbook can override our branch and retry rules. |
| [OpenAI Symphony](https://github.com/openai/symphony/blob/main/SPEC.md) and [controller pattern](https://kubernetes.io/docs/concepts/architecture/controller/) | Isolated work per outcome and reconciliation toward a desired state | A session finishing means its product shipped, or every open issue authorizes work. |
| [Stripe Minions](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2), [Spotify Honk](https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3) and [GitHub Agentic Workflows](https://github.github.com/gh-aw/introduction/how-they-work/) | Use code for predictable steps and independent verifiers for outcomes. Reserve agents for ambiguity. | A generated PR, green CI or an agent's own approval is sufficient. |
| [GitHub triggers](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) and [AWS idempotency](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) | Keep reconciliation and durable effect IDs. Scheduled runs can be dropped and pending jobs can be replaced. | Scheduling or retrying a request ensures exactly one effect. |
| [Temporal](https://docs.temporal.io/encyclopedia/retry-policies) or [Cloudflare Workflows](https://developers.cloudflare.com/workflows/build/events-and-parameters/) | Consider external durable timers only if long waits and cross-repo coordination still dominate after the trial | Default retries are safe for paid work. An external controller adds hosting, credentials, operations and migration costs. |
| [DORA](https://dora.dev/guides/dora-metrics/) and [agent evaluations](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) | Track throughput and stability together; evaluate trajectories as well as end results | The custom time-to-live metric is DORA commit-to-production lead time, or ten samples prove a trend. |
