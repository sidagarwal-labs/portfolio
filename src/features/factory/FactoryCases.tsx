import { casePhases, factoryRepository, type CaseReport, type FactoryCase } from "./factoryData";

const reasons: Record<FactoryCase["reason"], string> = {
  incident: "Check the deployment and live verification. Do not redeploy automatically.",
  restored: "Recovery confirmed on a later, live-verified deployment.",
  deployed: "Deployment confirmed.", "no-change": "Investigation completed without a change.",
  hold: "Check the hold and authorization.", expired: "Evidence expired. A new decision is required.",
  unverified: "Verify the publication, assignment and missing evidence.",
  running: "Work is in progress.", testing: "Wait for independent checks.",
  failed: "Inspect the failed step before deciding whether to continue.",
  "review-unavailable": "Check reviewer availability. No verdict was received.",
  approval: "Approve the pending CI run only after inspecting the proposal.",
  ready: "Revalidate the proposed merge against current main.", review: "Wait for an independent verdict.",
  spent: "The attempt was consumed. Inspect the stopped repair.",
  budget: "Verify usage and the full reservation.", conflict: "Wait for the conflicting scope to clear.",
  slot: "Await an eligible scheduling slot.", capacity: "Await an available funded lane.",
  eligible: "Recheck authorization and budget at admission."
};
const phaseNames = { preparation: "Preparation", inference: "Inference", ci: "CI", review: "After CI",
  decision: "Decision", blocked: "Blocked", capacity: "Capacity", deployment: "Deployment", unknown: "Unclassified" };
const duration = (seconds: number) => seconds < 60 ? `${seconds}s` : seconds < 3600
  ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`;
const time = (value: string) => new Date(value).toLocaleString();
const percent = (value: number | null) => value === null ? "Unknown" : `${value}%`;

function Outcome({ row }: { row: FactoryCase }) {
  return <li data-attention={row.alert}>
    <div>
      <strong>{row.root ? <a href={`${factoryRepository}/issues/${row.root}`}>#{row.root}</a> : row.id}</strong>
      {row.item && row.item !== row.root && <> → <a href={`${factoryRepository}/issues/${row.item}`}>#{row.item}</a></>}
      {" "}· {row.scope} · {row.attempts} {row.attempts === 1 ? "attempt" : "attempts"}
      {row.run && <> · <a href={`${factoryRepository}/actions/runs/${row.run}`}>Latest run</a></>}
    </div>
    <p><strong>{row.action === "done" ? "Complete" : `${row.actor === "ci" ? "CI" : row.actor} · ${row.action}`}</strong>
      {" — "}{reasons[row.reason]}</p>
    {row.handoff && <p>
      <a href={`${factoryRepository}/actions/runs/${row.handoff.source}`}>Interrupted order</a>
      {row.handoff.run ? <> · <a href={`${factoryRepository}/actions/runs/${row.handoff.run}`}>Automatic handoff</a></>
        : " · Eligible for draft verification before a worker can continue."}
    </p>}
    {row.incidentRuns?.map((id) => <p key={id}>
      <a href={`${factoryRepository}/actions/runs/${id}`}>Affected deployment {id}</a>
    </p>)}
    {row.action !== "done" && <p>Since {time(row.since)} · Earliest eligibility: {row.eligibleAt ? time(row.eligibleAt) : "unknown"}.
      {" "}Evidence deadline: {row.deadline ? time(row.deadline) : "unknown"}.</p>}
    <small>{row.manual} observed interventions · Attribution: {row.attribution} · Comparison: {row.comparison}
      {row.comparison === "difference" && row.legacyAction && ` (current route: ${row.legacyAction})`}</small>
    {row.receipts?.map((r) => {
      const target = r.kind === "deployment" || r.kind === "check" ? `actions/runs/${r.id}` :
        r.kind === "order" ? `issues/${r.number}#event-${r.id}` :
        r.kind === "order-comment" ? `issues/${r.number}#issuecomment-${r.id}` :
        `pull/${r.number}` + (r.kind === "comment" ? `#issuecomment-${r.id}` :
          r.kind === "inline" ? `#discussion_r${r.id}` : r.kind === "review" ? `#pullrequestreview-${r.id}` : "");
      return <small key={`${r.kind}-${r.id}`}> · <a href={`${factoryRepository}/${target}`}>{r.kind.replace("-", " ")} ({r.actor})</a></small>;
    })}
  </li>;
}

export default function FactoryCases({ report }: { report: CaseReport }) {
  const { cases, metrics, comparisons, ci, releases } = report;
  const exceptions = cases.filter((row) => row.alert);
  const others = cases.filter((row) => !row.alert);
  const latest = comparisons[0];
  return <section className="factory-cases live-card" aria-labelledby="factory-cases-title">
    <div className="factory-section-head">
      <h2 id="factory-cases-title">Portfolio outcomes</h2>
      <span className="factory-badge">Observation only</span>
    </div>
    <p>One outcome can span several proposals. Recommendations do not schedule work or approve release.</p>
    <dl className="factory-stats">
      <div><dt>Needs attention</dt><dd>{exceptions.length}</dd><small>of {cases.length} observed cases</small></div>
      <div><dt>Verified unattended in 24 h</dt><dd>{percent(metrics.unattendedPercent)}</dd>
        <small>{metrics.unattended} of {metrics.mature} mature · {metrics.unknown} with uncertain attribution</small></div>
      <div><dt>Recovery</dt><dd>{percent(metrics.recoveryPercent)}</dd>
        <small>{metrics.recovered} of {metrics.rejected} rejected outcomes delivered</small></div>
      <div><dt>Capacity wait</dt><dd>{duration(metrics.capacitySeconds)}</dd><small>Measured between consecutive observations</small></div>
    </dl>
    {exceptions.length > 0 && <ul className="factory-outcomes">{exceptions.map((row) => <Outcome key={row.id} row={row} />)}</ul>}
    <details>
      <summary>Case history and measurement details</summary>
      {others.length > 0 && <ul className="factory-outcomes">{others.map((row) => <Outcome key={row.id} row={row} />)}</ul>}
      <h3>Last seven days</h3>
      <p>{metrics.admitted} admitted · {metrics.held} held · {metrics.expired} expired · {metrics.interventions} observed interventions.
        {" "}Interventions per delivery: {metrics.interventionsPerDelivery ?? "unknown"} ({metrics.measuredDeliveries} attributable).</p>
      <p className="factory-muted">The 24-hour rate includes failed and stalled cases. Unknown attribution never counts as unattended.
        {" "}Overlapping steps are counted once per case. After CI can include waits other than review.</p>
      <dl className="factory-phases">{casePhases.map((phase) =>
        <div key={phase}><dt>{phaseNames[phase]}</dt><dd>{duration(metrics.seconds[phase])}</dd></div>)}</dl>
      <p>CI timing: {ci.samples.length} of {ci.completed} completed first-attempt draft checks measured.</p>
      {ci.samples.length > 0 && <table className="factory-table">
        <thead><tr><th>Check</th><th>Baseline</th><th>Suite</th><th>Total</th></tr></thead>
        <tbody>{ci.samples.map((sample) => <tr key={sample.run}>
          <th scope="row"><a href={`${factoryRepository}/actions/runs/${sample.run}`}>{sample.run}</a></th>
          <td>{duration(sample.baseline)}</td><td>{duration(sample.suite)}</td><td>{duration(sample.total)}</td>
        </tr>)}</tbody>
      </table>}
      <h3>Release stability</h3>
      <p>{releases.incidents} incident deployments · {releases.failures} failed deployments · {releases.rollbacks} rollbacks ·{" "}
        {releases.corrections} unplanned corrections. Mean recovery: {releases.recovered
          ? duration(Math.round(releases.recoverySeconds / releases.recovered)) : "unknown"} ({releases.recovered} verified).
        {releases.incomplete && " Incident coverage incomplete."}</p>
      <h3>Controller comparison</h3>
      <p>Latest: {latest.matched} matched · {latest.different} differed · {latest.unknown} unknown.
        {" "}Review disagreements before any trial. {comparisons.length} UTC days observed.</p>
      <ul className="factory-project__list">{comparisons.map((entry) =>
        <li key={entry.at}>{entry.at.slice(0, 10)} · {entry.matched} matched · {entry.different} differed · {entry.unknown} unknown</li>)}</ul>
    </details>
  </section>;
}
