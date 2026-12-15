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

`Enrolled` means the global switch is on and the exact owner-authored issue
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
