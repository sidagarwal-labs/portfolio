import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Activity, ExternalLink, Pause, Play, RefreshCw } from "lucide-react";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import LivePageShell from "../live/LivePageShell";
import FactoryUpdateNotice from "./FactoryUpdateNotice";
import FactoryMaintenance from "./FactoryMaintenance";
import FactoryCases from "./FactoryCases";
import FactoryFloorMap from "./FactoryFloorMap";
import FactoryHighlights, { useResearchUpdate } from "./FactoryHighlights";
import FactoryStory from "./FactoryStory";
import FactoryWorkshop, { BenchmarkWorkshop, CalibrationWorkshop, ContributionWorkshop, ResearchWorkshop } from "./FactoryWorkshop";
import { benchmarkName, calibrationUpdateUrl, contributionNames, factoryRepository, factorySnapshotUrl, isFactorySnapshot, observedModels, skippedAgent, type FactoryProjectSnapshot, type FactoryRun, type FactorySnapshot } from "./factoryData";
import "./factory.css";

const credits = (value: number | null) => value === null ? "Unreported" : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (value: string) => new Date(value).toLocaleString();
const actionsUrl = `${factoryRepository}/actions/workflows/portfolio-factory.lock.yml`;

type WorkRun = Pick<FactoryRun, "id" | "status" | "jobs" | "createdAt" | "event" | "maintenance" | "assignment" | "fork">;

const runLabel = (project: FactoryProjectSnapshot, run: WorkRun) => run.assignment === 232
  ? contributionNames["spec-kit"] : run.assignment === 233 ? contributionNames["sentence-transformers"]
  : run.assignment === 258 ? benchmarkName : project.name;

function ActiveRun({ project, run, check }: { project: FactoryProjectSnapshot; run: WorkRun; check?: string }) {
  const url = `${factoryRepository}/actions/runs/${run.id}`;
  const jobs = run.jobs.filter((job) => job.status !== "completed" &&
    (run.status === "in_progress" || job.status !== "in_progress"));
  const purpose = check ?? (run.fork ? `Staged fork ${run.fork.kind} #${run.fork.number}` :
    run.assignment === 230 ? "Draft reassessment" : run.assignment === 232 ? "Design review"
    : run.assignment === 258 ? "Staged grader investigation"
    : run.assignment === 233 ? "Staged example" : run.maintenance ? "Factory maintenance" : project.mode === "staged-review" ? "Read-only pilot"
    : project.mode === "staged-repair" ? "Staged repair"
    : run.event === "schedule" ? "Hourly exploration"
    : run.event === "workflow_dispatch" ? "Dispatched run" : "Factory run");

  return (
    <li className="factory-work">
      <div>
        <strong>{runLabel(project, run)}</strong> · {purpose}
        <div className="factory-muted">
          <a href={url}>Run {run.id} <ExternalLink size={12} aria-hidden="true" /></a> · {run.status.replace(/_/g, " ")} · Created {time(run.createdAt)}
        </div>
      </div>
      <div>
        {jobs.length ? jobs.map((job, index) => {
          const name = job.name.replace(/_/g, " ");
          const step = job.status === "in_progress" && job.currentSteps.length ? job.currentSteps.join(", ") : job.status.replace(/_/g, " ");
          return <p key={job.id ?? index}>
            {job.id ? <a href={`${url}/job/${job.id}`}>{name} job <ExternalLink size={12} aria-hidden="true" /></a> : <strong>{name} job</strong>}
            {" · "}{step}
          </p>;
        }) : <span className="factory-muted">{check ? (project.delivery ? "Independent CI · no AI credits" : "Automated fork checks · no AI credits") : "No job details reported yet."}</span>}
      </div>
    </li>
  );
}

function FactoryPage() {
  const [snapshot, setSnapshot] = useState<FactorySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [paused, setPaused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const [clock, setClock] = useState(Date.now);
  const request = useRef<AbortController>();
  const researchUpdate = useResearchUpdate(snapshot?.localResearch ? clock : undefined);
  const calibration = useResearchUpdate(snapshot?.calibrationReport ? clock : undefined, calibrationUpdateUrl);

  // The standalone ticker can grow a horizontal scrollbar. Embedded windows omit it.
  useLayoutEffect(() => {
    const ticker = document.querySelector(".market-bar");
    if (!ticker) return;
    const style = document.documentElement.style;
    const measure = () => style.setProperty("--factory-dock-offset", `${Math.ceil(ticker.getBoundingClientRect().height)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ticker, { box: "border-box" });
    return () => {
      observer.disconnect();
      style.removeProperty("--factory-dock-offset");
    };
  }, []);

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
  const activeRuns: { project: FactoryProjectSnapshot; run: WorkRun; check?: string }[] =
    unverified ? [] : recentRuns.filter(({ run }) => run.status !== "completed");
  for (const project of projectSnapshots) {
    const order = project.workOrder;
    if (!unverified && project.delivery?.check) {
      activeRuns.push({ project, run: { ...project.delivery.check, jobs: [] },
        check: project.delivery.state === "validating" ? "Testing current merge" : "PR checks" });
    } else if (!unverified && order?.check) {
      activeRuns.push({ project, run: { ...order.check, jobs: [] },
        check: order.state === "checking" ? "Fork baseline" : order.state === "publishing" ? "Fork push" : "Independent patch checks" });
    }
  }
  const running = activeRuns.filter(({ run }) => run.status === "in_progress").length;
  const activity = unverified ? "Unverified" : activeRuns.length
    ? `${running} running · ${activeRuns.length - running} waiting` : "No active runs in this snapshot.";
  const backlogEntries = projectSnapshots.flatMap((project) => project.backlog.map((item) => ({ project, item })));
  const autoMerge = projectSnapshots.some((project) => project.id === "portfolio" && project.policy.recurring && project.policy.autoMerge);
  const portfolio = projectSnapshots.find((project) => project.id === "portfolio");
  const controls = portfolio?.policy;
  const cases = portfolio?.flow?.controller;
  const reviewFailure = !unverified && portfolio?.delivery?.state === "review-failed" ? portfolio.delivery : undefined;
  const stoppedOrders = unverified ? [] : portfolio?.flow?.tickets.filter((ticket) => ticket.stage === "inspect") ?? [];
  const deployments = unverified ? [] : (portfolio?.flow?.changes ?? [])
    .filter((change) => change.stage === "deployed" && change.smoke !== "failed")
    .sort((a, b) => (b.deployedAt ? Date.parse(b.deployedAt) : 0) - (a.deployedAt ? Date.parse(a.deployedAt) : 0));
  const models = observedModels(recentRuns.map(({ run }) => run));
  const budgetState = unverified ? "Recheck usage" : snapshot?.budget.state === "over-limit" ? "Admission paused"
    : snapshot?.budget.state === "below-limit" ? "Below threshold" : "Usage incomplete";

  const noSnapshotMeta = error ? "No factory snapshot is available." : "Loading public factory telemetry.";
  const motionLabel = paused ? "Resume animations" : "Pause animations";
  const refreshLabel = loading ? "Refreshing..." : "Refresh data";

  const studio: ReactNode[] = [];
  const tools: ReactNode[] = [];
  const modelsFloor: ReactNode[] = [];
  // Room numbers are permanent addresses, independent of floor order and enrollment.
  let extraNumber = 9;
  for (const project of projectSnapshots) {
    const number = project.id === "portfolio" ? 1 : project.id === "reticle" ? 2 : project.id === "mcp-typescript-sdk" ? 3 : extraNumber++;
    const floor = project.upstream ? tools : studio;
    floor.push(
      <FactoryWorkshop project={project} roomNumber={number} unverified={unverified} now={clock} key={project.id}>
        <details className="factory-project__more">
          <summary>Project usage and setup</summary>
          <p><a href={`https://github.com/${project.repository}`}>{project.repository}</a> · {project.mode === "staged-review" ? "read-only pilot" : project.mode === "staged-repair" ? "fork repair with personal sign-off" : "reviewed fixes and redesigns"}</p>
          {project.upstream && <p>Upstream: <a href={`https://github.com/${project.upstream}`}>{project.upstream}</a></p>}
          {project.baseline && <p>Approved baseline: <code>{project.baseline}</code></p>}
          <p>Project usage: {credits(project.budget.knownCredits)} known / {credits(project.policy.dailyLimit)} threshold · {project.budget.complete ? "complete" : "incomplete"} coverage</p>
        </details>
      </FactoryWorkshop>
    );
  }
  if (snapshot?.localResearch) studio.push(<ResearchWorkshop key="research" order={snapshot.localResearch}
    update={researchUpdate} roomNumber={4} unverified={unverified} now={clock} />);
  if (snapshot?.calibrationReport) studio.push(<CalibrationWorkshop key="fourteen-nights" update={calibration} />);
  snapshot?.contributionWatches?.forEach((watch) => {
    const spec = watch.id === "spec-kit";
    const floor = spec ? tools : modelsFloor;
    floor.push(<ContributionWorkshop key={watch.id} watch={watch}
      run={recentRuns.find(({ run }) => run.assignment === watch.ticket)?.run}
      progress={unverified ? undefined : snapshot.contributionProgress?.find((row) => row.id === watch.id)}
      policy={snapshot.policy} roles={controls?.roles} roomNumber={spec ? 5 : 6} unverified={unverified} />);
  });
  if (snapshot?.benchmarkWatch) modelsFloor.push(<BenchmarkWorkshop key="livebench" watch={snapshot.benchmarkWatch}
    run={portfolio?.runs.find((run) => run.assignment === 258)} roomNumber={7} unverified={unverified} />);

  return (
    <LivePageShell
      section="factory"
      title="Software factory"
      documentTitle="Software factory"
      lede="I use AI agents to improve this site, test language models locally and contribute to open source."
      meta={snapshot ? `Snapshot: ${time(snapshot.generatedAt)}. Times use your local timezone.` : noSnapshotMeta}
      sources={<><a href={actionsUrl}>Factory runs</a>{" / "}<a href={`${factoryRepository}/blob/main/docs/software-factory.md`}>Operating guide</a>{" / "}<a href={factorySnapshotUrl}>Public metrics</a></>}
    >
      {(snapshot || error) && <FactoryUpdateNotice refreshedAt={clock} />}
      {error && <p className="factory-notice" role="alert">Could not refresh factory data: {/[.!?]$/.test(error) ? error : `${error}.`} {snapshot ? "Showing the last snapshot; recheck Actions before making decisions." : "No usage or activity is assumed. Check Actions or try Refresh data."}</p>}
      {stale && <p className="factory-notice" role="status">This snapshot is stale or its timestamp is invalid. Activity and budget admission must be rechecked in Actions.</p>}
      <section aria-labelledby="factory-projects-title">
        <div className={snapshot ? "factory-toolbar" : "factory-toolbar factory-toolbar--no-snapshot"}>
          <h2 id="factory-projects-title">Explore the rooms</h2>
          {snapshot && <a className="factory-jump" href="#factory-highlights">Merged work &amp; findings ↓</a>}
          {activeRuns.length > 0 && <a href="#factory-active-title">GitHub: {activity}</a>}
          {snapshot && !reducedMotion && <button type="button" className="factory-motion" aria-label={motionLabel} title={motionLabel}
            disabled={unverified} onClick={() => setPaused((value) => !value)}>
            {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            <span>{motionLabel}</span>
          </button>}
          <button type="button" aria-label={refreshLabel} title={refreshLabel} onClick={() => { void refresh(); }} disabled={loading}>
            <RefreshCw size={15} aria-hidden="true" /> <span>{refreshLabel}</span>
          </button>
        </div>
        {!snapshot && !error && <p className="live-empty" role="status">Loading factory activity...</p>}
        {snapshot && <div className="factory-tour">
          <FactoryFloorMap studio={studio} tools={tools} models={modelsFloor}
            motion={reducedMotion || unverified ? "off" : paused ? "paused" : "on"} />
          <FactoryHighlights snapshot={snapshot} deployments={deployments} unverified={unverified} update={researchUpdate} calibration={calibration} />
        </div>}
      </section>

      {snapshot && <section className="factory-active" aria-labelledby="factory-active-title">
        <div className="factory-active__head">
          <h2 id="factory-active-title"><Activity size={17} aria-hidden="true" /> Active work</h2>
          <span aria-live="polite">GitHub Actions: {activity}</span>
          <a href={`${factoryRepository}/actions`}>GitHub Actions <ExternalLink size={13} aria-hidden="true" /></a>
        </div>
        {activeRuns.length > 0 && <>
          <ul>{activeRuns.map(({ project, run, check }) =>
            <ActiveRun project={project} run={run} check={check} key={`${project.id}:${run.id}`} />)}</ul>
          <p className="factory-muted">Snapshot only. Open a run for live progress.</p>
        </>}
        {(reviewFailure || stoppedOrders.length > 0) && <p className="factory-attention">
          <strong>Portfolio needs review</strong>
          {reviewFailure && <a href={`${factoryRepository}/pull/${reviewFailure.number}`}>#{reviewFailure.number} · Review unavailable</a>}
          {stoppedOrders.map(({ number }) => <a key={number} href={`${factoryRepository}/issues/${number}`}>#{number} · Inspect attempt</a>)}
        </p>}
      </section>}

      {(snapshot || error) && <FactoryStory deployments={deployments} />}
      {!unverified && cases && <FactoryCases report={cases} />}
      {!unverified && portfolio?.flow?.observationUnavailableSince && <p className="factory-notice" role="status">
        Case evidence unavailable since {time(portfolio.flow.observationUnavailableSince)}. No comparison or unattended outcome is assumed.
      </p>}
      {snapshot?.maintenance && <FactoryMaintenance report={snapshot.maintenance} projects={projectSnapshots}
        watches={snapshot.contributionWatches} progress={snapshot.contributionProgress}
        benchmark={snapshot.benchmarkWatch} unverified={unverified} />}

      {snapshot && <details className="factory-details">
          <summary>
            <span>Run history, usage &amp; guardrails</span>
            <span className="factory-details__hint">{budgetState} · {unverified ? "Activity unverified" : `Portfolio auto-merge ${autoMerge ? "on" : "off"}`}</span>
          </summary>
          <p className="factory-muted">Snapshots refresh on run transitions and about every 15 minutes; GitHub can delay them. This page checks every minute. Refreshing does not run an agent.</p>
          <dl className="factory-stats">
            <div><dt>Activity in snapshot</dt><dd>{unverified || activeRuns.length ? activity : "Idle"}</dd><small>Not a live agent heartbeat</small></div>
            <div><dt>Conservative 24-hour estimate</dt><dd>{credits(snapshot.budget.knownCredits)}{!snapshot.budget.complete && " + unknown"}</dd><small>Agent + detection; runs active in the window</small></div>
            <div><dt>Open items</dt><dd>{backlogEntries.length}</dd><small>Findings, proposals and pilot tickets</small></div>
            <div><dt>Portfolio schedule</dt><dd>{unverified ? "Unverified" : snapshot.policy.recurring ? "Enabled" : "Disabled"}</dd><small>Open-source projects have separate approval and pause controls.</small></div>
          </dl>

          <section className="factory-budget live-card" aria-labelledby="factory-budget-title">
            <div className="factory-section-head"><h2 id="factory-budget-title">Budget admission</h2><span className="factory-badge">{budgetState}</span></div>
            <p>{credits(snapshot.budget.knownCredits)} known / {credits(snapshot.policy.dailyLimit)} rolling admission threshold.</p>
            <p className="factory-muted">Whole-run costs stay in the window until 24 hours after the run's last update. Older active or recently rerun work cannot disappear just because it was created earlier.</p>
            <meter min={0} max={snapshot.policy.dailyLimit} value={Math.min(snapshot.budget.knownCredits, snapshot.policy.dailyLimit)} aria-label="Known usage relative to the admission threshold" aria-valuetext={`${credits(snapshot.budget.knownCredits)} estimated credits; threshold ${snapshot.policy.dailyLimit}`} />
            {!snapshot.budget.complete && <p>Coverage is incomplete: active runs, missing artifacts, unverified rerun totals, or a truncated window can hide additional usage. Missing does not mean zero.</p>}
            {snapshot.budget.nextEligibleAt && <p>Earliest projected budget opening: <strong>{time(snapshot.budget.nextEligibleAt)}</strong>, only if no additional usage occurs. This does not schedule a run.</p>}
            <p className="factory-muted">The {snapshot.policy.dailyLimit}-credit limit is an admission threshold, not a billing ceiling. Manual dispatch skips the upstream daily guard and requires an operator check. The ledger counts agent and detection charges separately, including verified detection-only runs. Agent allowance: {snapshot.policy.jobLimit}; separate detection allowance: {snapshot.policy.detectionLimit}. These are stop controls, not exact invoice caps. This excludes account-wide billing; refreshing this dashboard invokes no AI.</p>
            {!unverified && projectSnapshots.some(({ policy }) => policy.runtime) && <>
              <h3>Per-team limits</h3>
              {controls?.coordinated !== undefined && <p>Shared scheduler: {controls.coordinated ? "on" : "off"} ·
                {" "}One-session continuations: {controls.continuations ? "on" : "off"} ·
                {" "}Backup review: {controls.secondary ? "Copilot" : "off"}</p>}
              <ul className="factory-project__list">{projectSnapshots.map(({ id, name, policy }) => policy.runtime && <li key={id}>
                <strong>{name}{policy.paused && " (paused)"}</strong> · {policy.jobLimit} agent + {policy.detectionLimit} detection
                {" "}· {policy.runtime.reservation.toLocaleString()} credits reserved with margin · {policy.runtime.calls} pooled model calls
                {" "}· {policy.runtime.agentMinutes} min agent / {policy.runtime.jobMinutes} min job
                {policy.parallel && <> · Two disjoint teams need {(2 * policy.runtime.reservation).toLocaleString()} credits</>}
              </li>)}</ul>
              <a href={`${factoryRepository}/blob/main/docs/factory-limits.md`}>Scheduling, review and project limits</a>
            </>}
          </section>

          <section className="live-card factory-review" aria-labelledby="factory-queue-title">
            <h2 className="live-card__title" id="factory-queue-title">Tickets and proposals</h2>
            {backlogEntries.length ? <ul className="factory-queue">{backlogEntries.map(({ project, item }) => <li key={`${project.id}:${item.kind}:${item.number}`}>
              <span className="factory-badge">{project.name} · {project.policy.paused ? "Paused" : item.kind === "pull" ? "Pull request" : project.upstream ? "Pilot" : "Finding"}</span>
              <a href={`${factoryRepository}/${item.kind}/${item.number}`}>#{item.number} {item.title}</a>
            </li>)}</ul> : <p>No open factory-labeled work in this snapshot.</p>}
            <p className="factory-muted">Only open Portfolio work pauses automatic repair discovery. Read-only reviews do not close findings or publish patches.</p>
          </section>
        <section className="live-section" aria-labelledby="factory-runs-title">
          <h2 className="live-section__title" id="factory-runs-title">Recent runs</h2>
          <p className="live-section__intro">Workflow outcomes are not website-quality verdicts. Failed and staged runs still consume credits. Open a run for its report, tests, and retained evidence.</p>
          <ol className="factory-runs">{recentRuns.slice(0, 20).map(({ project, run }) => <li key={`${project.id}:${run.id}`}>
            <div><a href={`${factoryRepository}/actions/runs/${run.id}`}>Run {run.id}</a><small>{runLabel(project, run)} / Updated {time(run.updatedAt)} / {run.branch} / attempt {run.attempt}</small></div>
            <span className="factory-badge" data-outcome={run.conclusion}>{(run.conclusion ?? run.status).replace(/_/g, " ")}{skippedAgent(run) && " · agent skipped"}</span>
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
            <p className="factory-muted">These are workflow settings, not active workers. Enabled fork teams share Portfolio roles.</p>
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
