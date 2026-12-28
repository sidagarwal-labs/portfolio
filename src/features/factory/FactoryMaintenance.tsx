import { useState } from "react";
import { Wrench } from "lucide-react";
import { benchmarkName, benchmarkStep, contributionNames, contributionStep, factoryRepository, type BenchmarkWatch, type ContributionProgress, type ContributionWatch, type DiscoveryMemory, type FactoryProjectSnapshot, type MaintenanceReport, type RolloutProgress, type RoomHealth } from "./factoryData";

const states: Record<RoomHealth["state"], [string, string]> = {
  usage: ["Usage unknown", "Reconcile missing charges before starting another paid job."],
  setup: ["Install failed", "Copilot never started. Detection was counted once. Check the next install."],
  unreviewed: ["Review missing", "Inspect the saved work before considering a new product assignment."],
  "check-failed": ["Check failed", "Inspect the failed step and its evidence before retrying."],
  overdue: ["Long gap", "Check the schedule and budget. The heartbeat looks for a missed slot."],
  unverified: ["Unverified", "Wait for reliable controller evidence."],
  signal: ["No fresh report", "Check the local monitor. No experiment is started or stopped here."],
  active: ["In progress", "Wait for the running or queued work to finish."],
  paused: ["Paused", "Intentional pause. No repair requested."],
  assignment: ["Awaiting assignment", "A maintainer must assign the work. No automatic claim."],
  watching: ["Watching", "No intervention needed at this check."],
  held: ["Awaiting decision", "Check the room for review, delivery or hold requirements."],
  busy: ["Capacity in use", "Recheck after the other work finishes."],
  budget: ["Budget wait", "Wait for enough verified credit for a complete job."],
  scheduled: ["Work available", "The controller checks eligibility at the next slot."],
  local: ["Report observed", "See the research room for the latest local phase."]
};
const causes = { handoff: "Interrupted review", setup: "Repeated setup failures", slow: "Slow runs", "no-change": "Repeated no-change runs" };
const stopLabels = {
  admission: "Queue or budget", setup: "Setup", proof: "Review evidence", reassessment: "Fresh review",
  execution: "Worker execution", detection: "Detector", publication: "Publication", incomplete: "Incomplete result"
};
const evaluations = {
  running: "Investigation in progress", staged: "Proposal saved; awaiting checks", "no-proposal": "No proposal",
  checking: "Testing proposal", "sign-off": "Checks passed; supervisor review required", stopped: "Stopped; inspect evidence"
};
const run = (id: number, text: string) => <a href={`${factoryRepository}/actions/runs/${id}`}>{text}</a>;

function Rollout({ progress }: { progress: RolloutProgress }) {
  const [selection, setSelection] = useState("");
  const earlier = progress.daily.slice(1);
  const comparison = earlier.find((row) => row.at === selection) ?? earlier[0];
  const count = progress.deliveries.length;
  return (
    <section className="factory-rollout" aria-label="Factory 3.0 progress">
      <h3>Factory 3.0 progress</h3>
      <strong>{count} of 10 new verified Portfolio deployments</strong>
      <progress aria-label="Deployments toward the first review" max={10} value={count} />
      <p>Tracking since {progress.since.slice(0, 10)} UTC. {count === 10 ? "Review the goals now." : "Review the goals after ten."}
        {" "}An automatic source does not prove zero human intervention.{" "}
        <a href={`${factoryRepository}/blob/main/docs/factory-3.md`}>Rollout tracker and evidence</a>
      </p>
      {count > 0 && <ul className="factory-project__list">{progress.deliveries.map((entry) =>
        <li key={entry.deployment}>{run(entry.deployment, `#${entry.number} deployment`)}
          {entry.recovered && " · Controller-delivered repair"}</li>)}</ul>}
      <p className="factory-muted">Last seven-day snapshot per UTC day, kept for 28 days. Windows overlap. Missing days are not zero.</p>
      {comparison && <>
        <label>Compare with
          <select value={comparison.at} onChange={(event) => setSelection(event.target.value)}>
            {earlier.map((row) => <option key={row.at} value={row.at}>{row.at.slice(0, 10)} UTC</option>)}
          </select>
        </label>
        <p aria-live="polite">{comparison.delivered} deployments · {comparison.recovered} controller repairs ·{" "}
          {comparison.validations ? `${comparison.passed} of ${comparison.validations} first checks passed` : "No completed first checks"}.
          {" "}Median: {comparison.medianDeliveryMinutes === null ? "unknown" : `${comparison.medianDeliveryMinutes} min`}.
          {" "}Estimated credits per delivery: {comparison.creditsPerDelivery ?? "unknown"}.
          {" "}{comparison.waitingAfterCi ? `${comparison.overdueAfterCi} of ${comparison.waitingAfterCi} measured waits overdue` : "No measured waits"};
          {" "}{comparison.unmeasuredTickets} unmeasured.</p>
      </>}
    </section>
  );
}

function DiscoveryHistory({ memory }: { memory: DiscoveryMemory }) {
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const matches = memory.recent.filter((entry) =>
    [entry.id, entry.base, entry.intent, entry.focus, ...entry.probes, entry.next].join(" ").includes(query));
  return (
    <section className="factory-memory">
      <h3>Discovery memory · {memory.advisory ? "Advisory" : "Observation only"}</h3>
      <p>{memory.tagged} of {memory.eligible} completed investigations recorded specific checks.
        {memory.advisory ? " Explorers can revisit recent checks on the same revision." : " These observations do not guide workers yet."}</p>
      {memory.recorded > 0 && <>
        <p>{memory.sameBrief} revisited the same brief after a no-change result on that revision. {memory.noChange} again
          proposed no change ({memory.repeatCredits === null ? "cost unknown" : `${memory.repeatCredits.toLocaleString()} estimated credits`}).
          {" "}{memory.sameProbe} revisited a specific check.</p>
        <p className="factory-muted">Reports are not verified test results. A repeat can find a new issue. These costs are not projected savings.</p>
        <label>Search the last {memory.recent.length} records
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Topic, condition or run ID" />
        </label>
        {matches.length === 0 ? <p role="status">No matching records.</p> : <ul className="factory-project__list">
          {matches.map((entry) => <li key={entry.id}>
            {run(entry.id, `Run ${entry.id}`)} · {entry.intent === "repair" ? "Repair" : "Improve"} · {entry.focus}
            {entry.noChange && " · No change"}{entry.prior && <> · {run(entry.prior, "Prior brief")}</>}
            <p>{entry.probes.map((probe) => probe.replace(/\//g, " / ")).join(" · ") || "No specific check reported."}</p>
            {entry.next && <small>Suggested, not tested: {entry.next.replace(/\//g, " / ")}</small>}
          </li>)}
        </ul>}
      </>}
    </section>
  );
}

export default function FactoryMaintenance({ report, projects, watches = [], progress = [], benchmark, unverified }: {
  report: MaintenanceReport; projects: FactoryProjectSnapshot[]; watches?: ContributionWatch[]; progress?: ContributionProgress[];
  benchmark?: BenchmarkWatch; unverified: boolean;
}) {
  const name = (id: string) => projects.find((project) => project.id === id)?.name ?? "LLM research";
  const { noChange, slowest } = report;
  const portfolio = projects.find((project) => project.id === "portfolio");
  const performance = portfolio?.flow?.performance;
  const metrics = portfolio?.flow?.metrics;
  const deadlines = portfolio?.flow?.tickets.filter((ticket) => ticket.historyUntil !== undefined) ?? [];
  const failedReview = portfolio?.delivery?.state === "review-failed" ? portfolio.delivery : undefined;
  const upstream = new Map(progress.map((entry) => [entry.id, contributionStep(entry)]));
  const lab = benchmark && benchmarkStep(benchmark, portfolio?.runs.find((r) => r.assignment === 258));
  const attention = report.rooms.filter(({ state }) =>
    ["usage", "setup", "unreviewed", "check-failed", "overdue", "unverified", "signal"].includes(state)).length +
    watches.filter((watch) => watch.state === "unverified" || upstream.get(watch.id)?.attention).length +
    (lab?.attention ? 1 : 0) +
    (failedReview ? 1 : 0) + deadlines.length;
  return (
    <details className="factory-maintenance live-card">
      <summary>
        <span><Wrench size={17} aria-hidden="true" /> Factory maintenance</span>
        <small>{unverified ? "Unverified" : !report.enabled ? "Monitor only" :
          attention ? `${attention} to check` : "Monitoring"}</small>
      </summary>
      {unverified ? <p>Refresh factory data to verify room health.</p> : <>
        <p className="factory-muted">At the last snapshot. Normal waits do not start a repair. Automation changes need separate review.</p>
        {deadlines.length > 0 && <div className="factory-decision">
          <strong>Repair history needs attention</strong>
          {deadlines.map((ticket) => <p key={ticket.number}>
            <a href={`${factoryRepository}/pull/${ticket.number}`}>PR #{ticket.number}</a> · {ticket.historyUntil
              ? `Source leaves the seven-day lookup at ${new Date(ticket.historyUntil).toUTCString()}.`
              : "Source not verified in the seven-day lookup."}
          </p>)}
          <p>Owner: inspect the original run and any predecessors. Artifact expiry is separate. Missing evidence cannot authorize a retry.</p>
        </div>}
        {failedReview && <p className="factory-decision">
          <strong>Review unavailable</strong> · <a href={`${factoryRepository}/pull/${failedReview.number}${failedReview.receipt
            ? `#issuecomment-${failedReview.receipt.id}` : ""}`}>Inspect PR #{failedReview.number}</a>
          {failedReview.receipt && <> · Reported {new Date(failedReview.receipt.at).toLocaleString()}</>}.
          {" "}A supervisor must check the reviewer. No verdict means no automatic repair or merge.
        </p>}
        <ul className="factory-maintenance__rooms">
          {report.rooms.map((room) => <li key={room.id}>
            <strong>{name(room.id)}</strong> · {states[room.state][0]}
            <p>{states[room.state][1]}</p>
            <small>Since {new Date(room.since).toLocaleString()}
              {room.runId && <> · {run(room.runId, "Evidence")}</>}
              {room.probe && <> · {run(room.probe, "Diagnostic checks")}</>}
            </small>
          </li>)}
          {watches.map((watch) => <li key={watch.id}>
            <strong>{contributionNames[watch.id]}</strong> · {upstream.get(watch.id)?.label ??
              (watch.state === "unverified" ? "Unverified" : watch.state === "paused" ? "Paused" : "Read-only")}
            <p>{upstream.get(watch.id)?.reason ??
              (watch.state === "unverified" ? "Recheck on the next refresh." : "No automatic repairs or upstream writes.")}</p>
            <small><a href={`${factoryRepository}/issues/${watch.ticket}`}>Portfolio #{watch.ticket}</a></small>
          </li>)}
          {benchmark && lab && <li>
            <strong>{benchmarkName}</strong> · {lab.label}
            <p>{lab.reason}</p>
            <small><a href={`https://github.com/${benchmark.repository}/issues/${benchmark.issue}`}>{benchmark.repository}#{benchmark.issue}</a></small>
          </li>}
        </ul>
        <h3>Time and outcomes · last 7 days</h3>
        {performance && <>
          <p>Portfolio: {performance.delivered} verified deployments from automatic work · {performance.recovered} controller-delivered repairs.
            {" "}{performance.credits === null ? "Cost unknown." : performance.credits === 0 ? "No recorded spend." :
              `${(performance.delivered * 1000 / performance.credits).toFixed(2)} deliveries per 1,000 estimated credits.`}</p>
          <p className="factory-muted">Includes completed automatic product runs, even unsuccessful ones. Excludes maintenance and owner assignments.
            {" "}{performance.validations ? `${performance.passed} of ${performance.validations} first draft validations passed.` :
              "No completed draft validations."} Passing CI is not review approval.</p>
        </>}
        {metrics && <div className="factory-decision">
          <strong>Improvement scorecard</strong>
          <p>{metrics.waitingAfterCi ? `${metrics.overdueAfterCi} of ${metrics.waitingAfterCi} measured post-CI waits exceed 120 min; goal: zero.`
            : "No measured post-CI waits."}
            {" "}{metrics.oldestPostCiMinutes === null ? "Oldest wait unknown." : `Oldest: ${metrics.oldestPostCiMinutes} min.`}
            {" "}{metrics.unmeasuredTickets} open items have no verified post-CI interval.</p>
          <p>Median time to live: {metrics.medianDeliveryMinutes === null ? "unknown" : `${metrics.medianDeliveryMinutes} min`}
            {" "}({metrics.deliverySamples} automatic deliveries measured); initial goal: 60 min or less.
            {" "}First draft pass rate: {metrics.firstPassPercent === null ? "unknown" : `${metrics.firstPassPercent}%`}; initial goal: 90%.</p>
          <p className="factory-muted">{metrics.creditsPerDelivery === null ? "Estimated credits per delivery: unknown." :
            `${metrics.creditsPerDelivery} estimated credits per delivery, including unsuccessful automatic product work.`}
            {" "}Targets are observations, not retry grants or release deadlines. Review after 10 deliveries; small samples are not a trend.</p>
        </div>}
        {portfolio?.flow?.progress && <Rollout progress={portfolio.flow.progress} />}
        <p>Portfolio: {noChange.count} no-change runs · {noChange.minutes} min · {noChange.credits === null
          ? "cost unknown" : `${noChange.credits.toLocaleString()} estimated credits`}.
          {slowest && <> {run(slowest.runId, "Longest completed agent run")}: {slowest.minutes} min end to end.</>}
        </p>
        {report.unreviewed.length > 0 && <div className="factory-decision">
          <strong>Saved before review · not approved for delivery</strong>
          {report.unreviewed.map((id) => {
            const handoff = report.handoffs?.find((item) => item.source === id);
            return <p key={id}>{run(id, `Run ${id}`)} · {handoff ? <>
              <a href={`${factoryRepository}/commit/${handoff.base}`}>Original base {handoff.base.slice(0, 7)}</a>
              {" "}· Artifact expires {new Date(handoff.expiresAt).toLocaleString()}<br />
              Patch SHA-256: <code>{handoff.digest}</code>
            </> : "Retention unverified. Check the original evidence."}</p>;
          })}
          <a href={`${factoryRepository}/blob/main/docs/software-factory.md#inspecting-an-unreviewed-handoff`}>Supervisor inspection steps</a>
        </div>}
        {report.attempts.map((item) => <p key={item.runId}>
          {run(item.source, causes[item.kind])} · {run(item.runId, item.notStarted ? "Not started; no inference" : evaluations[item.state])}
          {item.check && <> · {run(item.check, "Test results")}</>}
        </p>)}
        {report.lessons.length > 0 && <>
          <h3>What changed after a stop</h3>
          <ol className="factory-project__list">{report.lessons.map((lesson) => <li key={`${lesson.id}-${lesson.until}`}>
            {name(lesson.id)} · {states[lesson.state][0]} → {states[lesson.next][0]}
            {" · "}{Math.round((Date.parse(lesson.until) - Date.parse(lesson.since)) / 60000)} min observed
            {lesson.probe && <> · {run(lesson.probe, "Checks")}</>}
          </li>)}</ol>
          <p className="factory-muted">A change of state is not proof of a fix. Check the linked runs.</p>
        </>}
        {!!portfolio?.memory?.stops?.length && <>
          <h3>Portfolio stop lessons</h3>
          <p className="factory-muted">Failure stage and next check, not proof of a fix. {report.enabled
            ? "The next product team gets up to three recent lessons." : "Worker feedback is paused."}</p>
          <ul className="factory-project__list">{portfolio.memory.stops.map((stop) => <li key={stop.runId}>
            {run(stop.runId, `${stopLabels[stop.cause]} · ${stop.runId}`)} · {stop.remedy}
          </li>)}</ul>
        </>}
        {portfolio?.memory && <DiscoveryHistory memory={portfolio.memory} />}
      </>}
    </details>
  );
}
