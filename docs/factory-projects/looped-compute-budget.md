# LLM research on the owner's GPU

[Work order #177](https://github.com/sidagarwal-labs/portfolio/issues/177)
tracks [looped-compute-budget](https://github.com/sidagarwal-labs/looped-compute-budget).
The question is how to get more reliable results per GPU-hour, not how to
keep a utilization gauge at 100%.

The [catalog](../../.github/factory-projects.json) separates `localResearch`
from the list of paid gh-aw workflows. The existing collector checks the open
factory queue on each refresh. It publishes only an order ID, owned repository,
ticket number and eligibility flag. It **never** sends code or commands to the
machine, reads local logs, calls a hosted model for this project, grants merge
rights or registers a self-hosted Actions runner. The three hosted workflows
still require complete credit coverage. Desktop activity is not in that ledger.

Eligibility means the global switch is on and the exact owner-authored issue
is open and unlocked, with just `software-factory` and
`factory-project:looped-compute-budget`. It does not mean a process is running.
Close or lock the ticket, add a hold label, or disable recurring work to
hold new admissions after refresh. Leave the project label attached so the
issue stays out of the Portfolio queue. A stale or missing signal cannot start
a study. A hold does not cancel a training run already in progress.

The local side waits for the previous study, verifies evidence and resource
headroom, then runs one bounded comparison at a time. Validation pilots guide
exploration; fresh seeds and held-out scores check proposed improvements. Keep
negative outcomes and use measured speed, quality and limits to choose the
next question. The [research log](https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/log.md)
records decisions and the [results](https://github.com/sidagarwal-labs/looped-compute-budget/tree/main/results)
hold the evidence. Only the local dashboard can show live machine progress.

### Public phase (optional local reporter)

The pinned supervisors compare `localResearch` for **exact equality**. Leave
that admission record unchanged. The separate [reporter](../../scripts/factory-research.mjs)
reads `http://127.0.0.1:8050/api/activity` once a minute. Update the local
research dashboard first. This compact, read-only route supplies recent
pipeline checkpoints and idle campaign status without scanning historical
trials. A timeout or HTTP error retries on the next poll, never by fetching
the expensive full dashboard or advancing a stale observation's timestamp.
Run `node scripts/factory-research.mjs` to preview, or add `--watch` to publish
using the owner's existing `gh` login. `--once` sends one observation. Stop
the watcher before using `--stop` to explicitly withdraw activity. This and a
graceful watcher exit report `unreported`, never an experiment stop. Nothing
starts, pauses or restarts a study. No browser or hosted runner contacts the PC.

Only `phase` and `reportedAt` are sent to `factory-status:research.json`.
An unfinished validation step in a registered pipeline is `training`; a fresh
running phase without a matching training checkpoint is `experimenting`.
Use the observation time, not the poll time. On a phase change publish
immediately; otherwise `training`, `experimenting`, `waiting` and `completed`
refresh at most every two minutes, and only for a newer observation.
`waiting` needs a current campaign summary that says waiting, plus an idle
`campaign` pipeline that is waiting while every other registered pipeline is
done or ended. `completed` needs the same with a done summary and pipeline.
Their `reportedAt` is the monitor's observation time, even if the pipeline was
last updated hours ago. A held, paused or stopped summary with idle pipelines
(none active) reports `stopped` at once. Unknown statuses and contradictions
report nothing; a running pipeline still reports training/experimenting from
its own checkpoint. A summary without a status (or a non-object) uses the
legacy fallback: a waiting pipeline reports a one-shot `stopped` that is not
refreshed. Deploy the updated page before updating the local reporter, because
an older page shows a `waiting` or `completed` report as Unverified.
`waiting` and `completed` describe what was observed; they are never commands
and promise no start time. Network errors, silence or cached data cannot renew
a report: after eight minutes the room shows the last report as history with
the current state unknown. A held order or unverified snapshot overrides any
signal. Allow for GitHub caching.

### Published research notes

The page also reads [the latest research note](https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/factory-update.json)
from the research repository's `main` branch on each dashboard refresh. After
publishing results, update that file with exactly `date` (UTC evidence date,
`YYYY-MM-DD`, not in the future), `experiment`, `learning` and `next`. Use
nonempty plain text of at most 260 characters per text field. Include the
comparison, its limits and the next question. Keep private chats and local
logs out of this publication.

This is manually maintained evidence, not a live experiment identifier.
Missing or invalid notes leave the research log accessible and never change
the activity signal, enrollment or permission to run experiments.
