# Software Factory 3.0: rollout tracker

**Goal:** give the factory a bounded outcome, then intervene only for a real
decision. A work item must end in a verified result, a justified no-change,
or a visible stop with an owner and a next action. A successful workflow
alone is none of those things.

This is the implementation checklist and design decision record, not a work
order. The [dashboard](https://agarwal-labs.com/factory) shows operational
evidence. The [operating limits](factory-limits.md) still govern every run.

## Milestones

Last reviewed **2026-12-27**, after the independent SPLADE check. Update a row
when the evidence changes. **Local** means implemented on the recovery branch,
not running on `main`. Attach the exact check, Pages run or observation when
marking an item verified. Keep the remaining steps open if a predecessor fails.

| ID | State | Next owner and completion evidence |
| --- | --- | --- |
| 01. Stabilize the controller revision | Verified | [#250](https://github.com/sidagarwal-labs/portfolio/pull/250) landed. [SPLADE assignment](https://github.com/sidagarwal-labs/portfolio/actions/runs/52181347557) and [independent validation](https://github.com/sidagarwal-labs/portfolio/actions/runs/52182685305) passed on `2740bb5a`. The data reproduction and default suite ran. This is not upstream submission approval. |
| 02. Recover before paid work | Local | [Feedback and attempt checks](../scripts/factory-repair.mjs) distinguish publication timestamps from edits and can defer one verified unpaid preparation stop. [Regression cases](../scripts/test/factory-delivery.test.mjs) must still reject a changed review, changed head and second preparation failure. |
| 03. Review and release separately | Pending | Maintainer: review `factory/recovery-metrics` independently of #250. Require a clean hosted suite on the exact patch, including the workspace fixture that encountered Windows `ENOTEMPTY`. Coordinate the main revision with any in-flight pinned assignment. Record PR, checks and deployment here. |
| 04. Publish the scorecard | Local | After 03, verify both a fresh [published snapshot](https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json) with `flow.progress` and the visible **Factory maintenance** panel on Pages. Check the next UTC day is selectable. A local build is not deployment. |
| 05. Prove a live return | Blocked on 03 and fresh evidence | Controller: one eligible rejection, one bounded correction, new source with all frozen tests, independent review, matching CI and attestation, current-tree revalidation, merge, verified Pages and predecessor closure. Link the entire chain. Historical #245 does not prove the new recovery path. |
| 06. Compare ten deliveries | Waiting for 04 | Operator: examine the ten distinct deployment receipts in the tracker, not the sum of weekly snapshots. Record sample size, exceptions, quality and cost before changing goals or capacity. |
| 07. Surface blocked work | Partial, local | The dashboard flags the last day of the source lookup and missing source history. Next: controller reports a reason, responsible actor, next action, earliest eligibility and earliest evidence deadline per case. Send one deduplicated notice per episode, including when telemetry itself stops. No external alerts are enabled by this patch. |
| 08. Track autonomy | Proposed | Reporting: add case IDs, intervention receipts, phase durations, recovery outcomes and expiries using the definitions below. Replay the same event twice and verify unchanged results. |
| 09. Run the new controller in observation mode | Proposed | Maintainer: compare proposed actions against the current controller for a week and the failure cases below. No dispatch or write rights. Explain every disagreement before a one-case trial. |
| 10. Verify a safer, faster release path | Proposed | Test owner: add an independent product scenario matrix and post-deploy checks. Measure CI stages before optimizing. No replacement of full release validation. |
| 11. Restore fork readiness | Needs owner review | Review the two automatic base pins below. A newer revision needs a new reviewed grant, not a moving reference. Confirm both branches, authorization and an eligible task before dispatch. |
| 12. Decide whether to scale | Deferred | After 05, 06 and 08, measure eligible work delayed solely by occupied lanes. Increase one limit at a time only if queue time falls without more escapes, interventions or spend per delivery. |

**Local verification, 2026-12-27:** 256 script tests passed on Node 24,
including the previously failing Windows cleanup case. The test-mode build
and 63 Factory Chromium tests passed. The frozen snapshot loaded with and
without the new metrics, with unchanged admission and research enrollment.
This does not establish a hosted result, a live return or unattended delivery.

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

The [catalog](../.github/factory-projects.json) describes six rooms, not six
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

## Proposed redesign: one durable case per outcome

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

### Measurements still to instrument

| Measure | Counting rule |
| --- | --- |
| Unattended delivery within 24 hours | Of authorized automatic product cases at least 24 h old, count distinct roots deployed within 24 h with complete evidence of no manual intervention after admission. Include stalled and failed roots. Report unknown attribution separately; exclude read-only work and pre-admission skips. |
| Human intervention | Count distinct manual decisions, repair edits, approvals and restarts per root and per delivery. Separate delegated service actions from people; an owner login alone is not proof. |
| Time by stage | Timestamp preparation, inference, CI, reviewer wait, decision wait, capacity wait and deployment. Attribute elapsed time once per case; concurrent job minutes are a separate cost measure. |
| Recovery and expiry | Among eligible rejected roots, count those subsequently verified live, still open, held and expired. Track time to a next action or explicit escalation and any unannounced expiry. |
| Stability | Track post-release incidents, rollbacks, unplanned corrections and recovery time. A pre-merge correction is not a production failure. |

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
