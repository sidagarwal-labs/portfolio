import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import LivePageShell from "../live/LivePageShell";
import FactoryWorkshop from "./FactoryWorkshop";
import { factoryRepository, factorySnapshotUrl, isFactorySnapshot, observedModels, type FactoryProjectSnapshot, type FactorySnapshot } from "./factoryData";
import "./factory.css";

const credits = (value: number | null) => value === null ? "Unreported" : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (value: string) => new Date(value).toLocaleString();
const actionsUrl = `${factoryRepository}/actions/workflows/portfolio-factory.lock.yml`;

function FactoryPage() {
  const [snapshot, setSnapshot] = useState<FactorySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const request = useRef<AbortController>();
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    const timeout = setTimeout(() => controller.abort(new Error("Snapshot request timed out.")), 15000);
    try {
      const response = await fetch(`${factorySnapshotUrl}?minute=${Math.floor(Date.now() / 60000)}`, {
        signal: controller.signal, credentials: "omit"
      });
      if (!response.ok) throw new Error(`Snapshot request returned HTTP ${response.status}.`);
      const result: unknown = await response.json();
      if (!isFactorySnapshot(result)) throw new Error("The snapshot has an unsupported or incomplete format.");
      if (request.current !== controller) return;
      setSnapshot(result);
      setError(null);
    } catch (reason) {
      if (request.current !== controller || (controller.signal.aborted && controller.signal.reason?.name === "AbortError")) return;
      setError(reason instanceof Error ? reason.message : "The snapshot request failed.");
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        setLoading(false);
        setClock(Date.now());
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 60000);
    return () => { clearInterval(timer); request.current?.abort(); request.current = undefined; };
  }, [refresh]);

  const stale = snapshot !== null && (clock - Date.parse(snapshot.generatedAt) > 30 * 60000 || Date.parse(snapshot.generatedAt) > clock + 60000);
  const unverified = stale || error !== null;
  const projectSnapshots: FactoryProjectSnapshot[] = snapshot
    ? snapshot.projects ?? [{
      id: "portfolio",
      name: "Portfolio",
      repository: "sidagarwal-labs/portfolio",
      upstream: null,
      mode: "reviewed-repair",
      policy: snapshot.policy,
      budget: snapshot.budget,
      backlog: snapshot.backlog,
      runs: snapshot.runs
    }]
    : [];
  const runEntries = projectSnapshots.flatMap((project) => project.runs.map((run) => ({ project, run })));
  const recentRuns = [...runEntries].sort((left, right) =>
    Number(right.run.status !== "completed") - Number(left.run.status !== "completed") ||
    Date.parse(right.run.updatedAt) - Date.parse(left.run.updatedAt));
  const activeRuns = recentRuns.filter(({ run }) => run.status !== "completed");
  const backlogEntries = projectSnapshots.flatMap((project) => project.backlog.map((item) => ({ project, item })));
  const models = observedModels(recentRuns.map(({ run }) => run));
  const budgetState = unverified ? "Recheck usage" : snapshot?.budget.state === "over-limit" ? "Admission paused"
    : snapshot?.budget.state === "below-limit" ? "Below threshold" : "Usage incomplete";

  const noSnapshotMeta = error ? "No factory snapshot is available." : "Loading public factory telemetry.";

  return (
    <LivePageShell
      section="factory"
      title="Software factory"
      documentTitle="Software factory"
      lede="Open a room for run details and agent roles."
      meta={snapshot ? `Snapshot: ${time(snapshot.generatedAt)}. Times use your local timezone.` : noSnapshotMeta}
      sources={<><a href={actionsUrl}>Factory runs</a>{" / "}<a href={`${factoryRepository}/blob/main/docs/software-factory.md`}>Operating guide</a>{" / "}<a href={factorySnapshotUrl}>Public metrics</a></>}
    >
      <section aria-labelledby="factory-projects-title">
        <div className="factory-toolbar">
          <h2 id="factory-projects-title">Your projects</h2>
          <button type="button" onClick={() => { void refresh(); }} disabled={loading}>
            <RefreshCw size={15} aria-hidden="true" /> {loading ? "Refreshing..." : "Refresh data"}
          </button>
        </div>
        {error && <p className="factory-notice" role="alert">Could not refresh factory data: {error} {snapshot ? "Showing the last snapshot; recheck Actions before making decisions." : "No usage or activity is assumed. Check Actions or try Refresh data."}</p>}
        {stale && <p className="factory-notice" role="status">This snapshot is stale or its timestamp is invalid. Activity and budget admission must be rechecked in Actions.</p>}
        {!snapshot && !error && <p className="live-empty" role="status">Loading factory activity...</p>}
        {snapshot && <div className="factory-projects">
          {projectSnapshots.map((project, index) => (
            <FactoryWorkshop project={project} roomNumber={index + 1} unverified={unverified} key={project.id}>
              <details className="factory-project__more">
                <summary>Project usage and setup</summary>
                <p>{project.repository} · {project.mode === "staged-review" ? "read-only pilot" : "reviewed repair"}</p>
                {project.upstream && <p>Upstream: <a href={`https://github.com/${project.upstream}`}>{project.upstream}</a></p>}
                {project.baseline && <p>Approved baseline: <code>{project.baseline}</code></p>}
                <p>Project usage: {credits(project.budget.knownCredits)} known / {credits(project.policy.dailyLimit)} threshold · {project.budget.complete ? "complete" : "incomplete"} coverage</p>
              </details>
            </FactoryWorkshop>
          ))}
        </div>}
      </section>

      {snapshot && <details className="factory-details">
          <summary>
            <span>Run history, usage &amp; guardrails</span>
            <span className="factory-details__hint">{budgetState} · {unverified ? "Activity unverified" : `Portfolio schedule ${snapshot.policy.recurring ? "on" : "off"}`}</span>
          </summary>
          <p className="factory-muted">Snapshots refresh on run transitions and about every 15 minutes; GitHub can delay them. This page checks every minute. Refreshing does not run an agent.</p>
          <dl className="factory-stats">
            <div><dt>Activity in snapshot</dt><dd>{unverified ? "Unverified" : activeRuns.length ? `${activeRuns.length} active run${activeRuns.length === 1 ? "" : "s"}` : "Idle"}</dd><small>Not a live agent heartbeat</small></div>
            <div><dt>Conservative 24-hour estimate</dt><dd>{credits(snapshot.budget.knownCredits)}{!snapshot.budget.complete && " + unknown"}</dd><small>Agent + detection; runs active in the window</small></div>
            <div><dt>Open factory work</dt><dd>{backlogEntries.length}</dd><small>Reviewed findings and proposed changes</small></div>
            <div><dt>Portfolio schedule</dt><dd>{unverified ? "Unverified" : snapshot.policy.recurring ? "Enabled" : "Disabled"}</dd><small>Read-only pilots require a manual run</small></div>
          </dl>

          <section className="factory-budget live-card" aria-labelledby="factory-budget-title">
            <div className="factory-section-head"><h2 id="factory-budget-title">Budget admission</h2><span className="factory-badge">{budgetState}</span></div>
            <p>{credits(snapshot.budget.knownCredits)} known / {credits(snapshot.policy.dailyLimit)} rolling admission threshold.</p>
            <p className="factory-muted">Whole-run costs stay in the window until 24 hours after the run's last update. Older active or recently rerun work cannot disappear just because it was created earlier.</p>
            <meter min={0} max={snapshot.policy.dailyLimit} value={Math.min(snapshot.budget.knownCredits, snapshot.policy.dailyLimit)} aria-label="Known usage relative to the admission threshold" aria-valuetext={`${credits(snapshot.budget.knownCredits)} estimated credits; threshold ${snapshot.policy.dailyLimit}`} />
            {!snapshot.budget.complete && <p>Coverage is incomplete: active runs, missing artifacts, unverified rerun totals, or a truncated window can hide additional usage. Missing does not mean zero.</p>}
            {snapshot.budget.nextEligibleAt && <p>Earliest projected budget opening: <strong>{time(snapshot.budget.nextEligibleAt)}</strong>, only if no additional usage occurs. This does not schedule a run.</p>}
            <p className="factory-muted">The {snapshot.policy.dailyLimit}-credit limit is an admission threshold, not a billing ceiling. Manual dispatch skips the upstream daily guard and requires an operator check. Unlike the CLI's agent-only headline, this indicator includes observed detection charges. Agent allowance: {snapshot.policy.jobLimit}; separate detection allowance: {snapshot.policy.detectionLimit}. These are stop controls, not exact invoice caps. This excludes account-wide billing; refreshing this dashboard invokes no AI.</p>
          </section>

          <div className="factory-columns">
          <section className="live-card" aria-labelledby="factory-active-title">
            <h2 className="live-card__title" id="factory-active-title">Current work</h2>
            {unverified ? <p>Check Actions for current work.</p> : activeRuns.length ? activeRuns.map(({ project, run }) => <div className="factory-work" key={`${project.id}:${run.id}`}>
              <a href={`${factoryRepository}/actions/runs/${run.id}`}>{project.name} · Run {run.id} <ExternalLink size={13} aria-hidden="true" /></a>
              <p>{run.status.replace(/_/g, " ")} / started {time(run.createdAt)}</p>
              {run.jobs.filter((job) => job.status !== "completed").map((job, index) => <p key={index}><strong>{job.name}</strong>: {job.currentSteps.length ? job.currentSteps.join(", ") : job.status.replace(/_/g, " ")}</p>)}
              <p className="factory-muted">Model usage arrives after artifact upload, not while agents are reasoning.</p>
            </div>) : <p>No active factory run in this snapshot.</p>}
          </section>
          <section className="live-card" aria-labelledby="factory-queue-title">
            <h2 className="live-card__title" id="factory-queue-title">Review queue</h2>
            {backlogEntries.length ? <ul className="factory-queue">{backlogEntries.map(({ project, item }) => <li key={`${project.id}:${item.kind}:${item.number}`}>
              <span className="factory-badge">{project.name} · {item.kind === "pull" ? "Pull request" : project.mode === "staged-review" ? "Pilot" : "Finding"}</span>
              <a href={`${factoryRepository}/${item.kind}/${item.number}`}>#{item.number} {item.title}</a>
            </li>)}</ul> : <p>No open factory-labeled work in this snapshot.</p>}
            <p className="factory-muted">Only open Portfolio work pauses automatic repair discovery. Read-only reviews do not close findings or publish patches.</p>
          </section>
        </div>

        <section className="live-section" aria-labelledby="factory-runs-title">
          <h2 className="live-section__title" id="factory-runs-title">Recent runs</h2>
          <p className="live-section__intro">Workflow outcomes are not website-quality verdicts. Failed and staged runs still consume credits. Open a run for its report, tests, and retained evidence.</p>
          <ol className="factory-runs">{recentRuns.slice(0, 20).map(({ project, run }) => <li key={`${project.id}:${run.id}`}>
            <div><a href={`${factoryRepository}/actions/runs/${run.id}`}>Run {run.id}</a><small>{project.name} / Updated {time(run.updatedAt)} / {run.branch} / attempt {run.attempt}</small></div>
            <span className="factory-badge" data-outcome={run.conclusion}>{(run.conclusion ?? run.status).replace(/_/g, " ")}</span>
            <div className="factory-run-credits"><strong>{credits(run.credits)}</strong><small>agent {credits(run.agentCredits)} + detection {credits(run.detectionCredits)}{run.attempt > 1 ? "; rerun total unverified" : ""}</small></div>
          </li>)}</ol>
          {!recentRuns.length && <p className="live-empty">No factory runs have been recorded.</p>}
        </section>

        <div className="factory-columns live-section">
          <section className="live-card" aria-labelledby="factory-models-title">
            <h2 className="live-card__title" id="factory-models-title">Observed models</h2>
            <p className="factory-muted">Actual request records in retained telemetry, not per-agent invoices or configured intentions. Missing model records are not zero usage.</p>
            {models.length ? <table className="factory-table">
              <caption className="factory-sr">Observed model requests and estimated credits</caption>
              <thead><tr><th scope="col">Model / phase</th><th scope="col">Requests</th><th scope="col">Credits</th></tr></thead>
              <tbody>{models.map((model) => <tr key={`${model.phase}:${model.model}`}><th scope="row">{model.model}<small>{model.phase}</small></th><td>{model.requests}</td><td>{credits(model.credits)}</td></tr>)}</tbody>
            </table> : <p>Model-level telemetry is not available yet.</p>}
            {runEntries.some(({ run }) => !run.modelsComplete) && <p className="factory-muted">Some run/phase model records are unavailable; this breakdown is partial.</p>}
          </section>
          <section className="live-card" aria-labelledby="factory-roles-title">
            <h2 className="live-card__title" id="factory-roles-title">Configured roles</h2>
            <p className="factory-muted">The coordinator chooses team size, order, and parallelism. This configuration is not proof that every role ran.</p>
            <dl className="factory-roles">{projectSnapshots.map((project) => <div key={project.id}>
              <dt>{project.name}</dt>
              <dd>{project.policy.roles.map((role) => `${role.role.replace(/-/g, " ")}: ${role.model}`).join("; ")}</dd>
            </div>)}</dl>
          </section>
        </div>
        </details>}
    </LivePageShell>
  );
}

export default FactoryPage;
