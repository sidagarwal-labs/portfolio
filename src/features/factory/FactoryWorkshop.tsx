import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Clock3, Inbox, MessageSquare, MousePointerClick, Pause, Radar } from "lucide-react";
import { benchmarkName, benchmarkStep, calibrationRepository, contributionNames, contributionStep, factoryRepository, isResearchSignal, researchSignalUrl, researchUpdateUrl, skippedAgent, type BenchmarkWatch, type ContributionProgress, type ContributionWatch, type DeliveryStatus, type FactoryProjectSnapshot, type FactoryRun, type FlowStage, type PilotScout, type PortfolioFlow, type ResearchOrder, type ResearchSignal, type ResearchUpdate, type ReticleWorkOrder, type UpstreamPull } from "./factoryData";
import FactoryRoom, { BenchmarkStation, ResearchStation, type SceneCue, type SceneKind } from "./FactoryRoom";
import { useRoomReader } from "./useRoomReader";

type Props = {
  project: FactoryProjectSnapshot;
  roomNumber: number;
  unverified: boolean;
  now: number;
  children: ReactNode;
};

const roleName = (value: string) => value.split("-").map((part) =>
  part === "oss" ? "OSS" : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

function ConfiguredStations({ roles, label, shared = false }: {
  roles: FactoryProjectSnapshot["policy"]["roles"]; label: string; shared?: boolean;
}) {
  const stations = shared ? roles.filter(({ role }) =>
    ["coordinator", "test-author", "builder", "reviewer", "thinker"].includes(role)) : roles;
  if (!stations.length) return null;
  return <details className="factory-stations">
    <summary>Configured stations · {label}</summary>
    <p className="factory-muted">These roles describe the setup, not who is working. {shared && "Fork work uses the Portfolio workflow."}</p>
    <ul className="factory-workshop__stations" aria-label="Configured agent stations">
      {stations.map(({ role, model }, index) => (
        <li key={`${role}:${index}`}>
          <strong>{roleName(role)}{shared && role === "thinker" && " (optional)"}</strong>
          <span>{model}</span>
        </li>
      ))}
    </ul>
  </details>;
}

const scoutLabels = {
  watching: ["Watching", "No action needed"],
  candidate: ["Owner decision", "Review one candidate in your Portfolio repo"],
  validating: ["Requested", "Read-only validation requested"],
  report: ["Result ready", "Open the validation report"],
  blocked: ["Blocked", "Check the validation run"],
  unavailable: ["Retrying", "Scan incomplete · no action needed"]
};

const repairReasons = {
  continue: "A discovery team handed off a verified checkpoint for one more work session",
  finding: "A discovery run found work but did not finish a patch",
  ci: "CI found a failing assertion",
  checkpoint: "Independent CI found a failing assertion in the saved candidate",
  review: "GitHub review found a problem",
  revise: "Independent review requested changes",
  tests: "Candidate tests failed"
};

const flowLabels: Record<FlowStage, [string, string]> = {
  ready: ["Ready", "Waiting for an eligible slot and budget."],
  claimed: ["Claimed", "An attempt was assigned. Check its run for progress."],
  inspect: ["Needs review", "The attempt ended. Check its proposal or blocker before renewing approval."],
  conflict: ["Conflict", "Wait for overlapping work to clear."],
  supervised: ["Supervised", "A maintainer must scope or complete this work."],
  held: ["On hold", "Check approval, labels and discussion before proceeding."],
  finding: ["Finding", "Verify the source and reproduction before assigning work."],
  "awaiting-ci": ["Awaiting CI", "Waiting for independent tests and tree verification."],
  review: ["In review", "Waiting for review of the current revision."],
  "sign-off": ["Sign-off", "Checks passed. A maintainer must review and publish or merge the verified change."],
  stranded: ["Saved patch", "Check why the saved candidate has no unique validation."],
  investigate: ["Check failed", "Inspect the failing job. Only verified assertions go back to a builder."],
  incomplete: ["Incomplete", "The worker stopped without a verified result. Inspect its run."],
  "no-op": ["No change", "No change proposed. The next slot checks existing work first."],
  deployed: ["Deployed", "The accepted change is live on Pages."],
  "deploy-failed": ["Deploy failed", "The merge landed but Pages failed. Inspect deployment logs."],
  unconfirmed: ["Merged", "Waiting for proof of deployment on the exact merge."],
  working: ["In progress", "Check the run for the current job."],
  idle: ["Idle", "Waiting for the next eligible slot."],
  "not-started": ["Not started", "Check admission and budget before the next slot."]
};

function DeliveryHistory({ flow }: { flow: PortfolioFlow }) {
  const run = (id: number, label: string) => <a href={`${factoryRepository}/actions/runs/${id}`}>{label}</a>;
  const stranded = flow.checkpoints.filter((entry) => entry.stage === "stranded" || entry.stage === "sign-off").length;
  return (
    <>
      <h4>Factory delivery · last 7 days</h4>
      <p className="factory-muted">{flow.duplicateCI ?? "Unknown"} repeated same-head PR checks · {stranded} stranded candidates</p>
      {flow.checkpoints.map((entry) => <p className="factory-decision" key={entry.source}>
        {run(entry.source, "Saved candidate")} · {flowLabels[entry.stage][1]} {entry.runId && run(entry.runId, "CI evidence")}
      </p>)}
      {flow.changes.length > 0 && <ul className="factory-project__list">{flow.changes.map((change) =>
        <li key={change.number}>
          <a href={`${factoryRepository}/pull/${change.number}`}>#{change.number}</a>{" · "}
          {change.deployment ? run(change.deployment, change.smoke === "failed" ? "Live check failed" : "Deployed") : change.stage === "deploy-failed"
            ? "Deployment failed. Inspect Pages." : "Merged, deployment not verified."}
          {change.ticket && <> · <a href={`${factoryRepository}/issues/${change.ticket}`}>#{change.ticket}</a></>}
          {change.claimMinutes != null && <> · {change.claimMinutes} min to first claim</>}
          {change.deliveryMinutes != null && <> · {change.deliveryMinutes} min from {change.ticket ? "ticket" : change.source ? "run" : "PR"} to live</>}
          {change.postCiMinutes != null && <> · {change.postCiMinutes} min from both checks passing to live</>}
          {change.deployment && <> · {change.credits == null ? "Cost unknown" : `${change.credits.toLocaleString()} credits`}</>}
        </li>)}</ul>}
      <p className="factory-muted">Only tracked factory proposals, not every site update. Missing costs are unknown, not zero.</p>
    </>
  );
}
const repairStates = {
  queued: ["Repair queued", "The next eligible slot goes to this fix, subject to budget and queue checks."],
  requested: ["Repair requested", "The correction run was requested. Check Actions for progress."],
  proposed: ["Re-evaluating", "A replacement is open. Its new revision must pass all tests and reviews."],
  stopped: ["Repair stopped", "No new verified correction is available. A maintainer needs to inspect the remaining blocker."]
};

const deliveryLabels: Record<DeliveryStatus["state"], [string, string]> = {
  approval: ["CI approval", "GitHub has not started the PR checks."],
  "review-needed": ["Review needed", "No independent GitHub review yet."],
  review: ["In review", "Waiting for a completed review of this commit."],
  "review-failed": ["Review unavailable", "No verdict cleared the review gate. The proposal needs a maintainer's review."],
  checks: ["Checking", "Waiting for GitHub checks and the latest merge."],
  ready: ["Ready to test", "The next cycle will validate the current merge."],
  validating: ["Rechecking", "Testing the reviewed patch against current main."],
  findings: ["Changes needed", "Independent review found issues. Merge stopped."],
  held: ["On hold", "Delivery stopped. Inspect the PR and its checks."]
};

function DeliveryDecision({ delivery }: { delivery: DeliveryStatus }) {
  const { state, number, runId } = delivery;
  return (
    <div className="factory-decision">
      <p><strong>Delivery of <a href={`${factoryRepository}/pull/${number}`}>#{number}</a></strong> · {deliveryLabels[state][0]}</p>
      {delivery.receipt && <p><a href={`${factoryRepository}/pull/${number}#issuecomment-${delivery.receipt.id}`}>Reviewer notice</a>
        {" "}· {new Date(delivery.receipt.at).toLocaleString()}</p>}
      {state === "approval" && <p>Without delegated approval, a repository writer must select <strong>Approve workflows to run</strong> on the PR. The factory checks again automatically.</p>}
      {state === "review-needed" && <p>The controller requests review once. If the app does not respond, a maintainer can post <code>@codex review</code> on the PR.</p>}
      {runId && <p><a href={`${factoryRepository}/actions/runs/${runId}`}>Open check run</a></p>}
    </div>
  );
}

const previousIntake: [string, string] = ["Checking", "Waiting for an updated assignment check."];
const reticleStates: Record<ReticleWorkOrder["state"], [string, string]> = {
  pending: ["Enrolled", "The next cycle will check the pinned fork."],
  checking: ["Checking fork", "Building and testing the unchanged fork. No AI credits used."],
  "baseline-failed": ["Check failed", "The unchanged fork did not pass. Inspect the baseline before starting a repair."],
  "fork-changed": ["Check fork", "The fork or its approved revision changed. Review the pin."],
  "rules-changed": ["Check rules", "Reticle's contribution rules changed. Review them before continuing."],
  "feedback-changed": ["Check feedback", "The ticket, comments or assignment changed. The old work order cannot be published."],
  held: ["On hold", "The issue is no longer eligible or another contributor may be working on it."],
  incomplete: ["Retrying", "Assignment or duplicate checks were incomplete. No paid work will start."],
  unassigned: ["Unassigned", "Waiting for a Reticle maintainer to assign the issue to sidagarwal-labs."],
  assigned: ["Assigned", "Assignment verified. The repair starts automatically when the queue and budget allow."],
  claim: previousIntake,
  approval: previousIntake,
  approved: previousIntake,
  busy: ["Waiting", "Another Reticle run is active."],
  building: ["Repair run", "Preparing a staged patch for independent testing."],
  "build-failed": ["Stopped", "No verified patch. Inspect the repair run. It will not restart automatically."],
  submitted: ["Patch staged", "The next cycle will request independent tests."],
  validating: ["Testing patch", "Checking the regression, full suite, browser and conformance gates."],
  "validation-failed": ["Tests failed", "The staged patch did not pass. Do not submit it."],
  review: ["Your sign-off", "Tests passed. Review the exact patch and personally certify the DCO before any fork push."],
  "fork-ready": ["Signed off", "Waiting for the next heartbeat and a configured fork-only publisher."],
  publishing: ["Pushing to fork", "Creating a new branch on the owned fork. No upstream submission."],
  published: ["On fork", "The verified commit is on the owned fork. Review and upstream submission stay manual."],
  "publish-failed": ["Push stopped", "Inspect the fork run. The factory will not overwrite a branch or retry the push."],
  paused: ["Paused", "The Reticle work order is not active."]
};

function ReticleDecision({ order }: { order: ReticleWorkOrder }) {
  const run = (id: number, label: string) => <a href={`${factoryRepository}/actions/runs/${id}`}>{label}</a>;
  return (
    <div className="factory-decision">
      <p><strong>Live form values</strong> · <a href={`https://github.com/reticlehq/reticle/issues/${order.candidate}`}>reticlehq/reticle#{order.candidate}</a></p>
      <p>{reticleStates[order.state][1]}</p>
      {(order.state === "unassigned" || order.state === "assigned") && <p>
        <strong>No further comment needed to start.</strong> The factory checks about every 15 minutes. One repair starts automatically after assignment and budget checks, using the ticket and comments.
      </p>}
      {order.commentCount !== undefined && <p>Ticket comments in the current discussion: {order.commentCount}</p>}
      <p><a href={`${factoryRepository}/issues/${order.ticket}`}>Portfolio #{order.ticket}</a>
        {order.baselineRun && <> · {run(order.baselineRun, "Fork baseline")}</>}
        {order.runId && <> · {run(order.runId, "Repair run")}</>}
        {order.validationRun && <> · {run(order.validationRun, "Patch checks")}</>}
        {order.publicationRun && <> · {run(order.publicationRun, "Fork push")}</>}</p>
      {order.state === "review" && order.digest && <p>Reviewed SHA-256: <code>{order.digest}</code><br />
        <a href={`${factoryRepository}/blob/main/docs/factory-projects/reticle.md#personal-sign-off-and-fork-publication`}>How to sign off on Portfolio #{order.ticket}</a>
      </p>}
      {order.state === "published" && <p><a href={`https://github.com/sidagarwal-labs/reticle/tree/factory/reticle-${order.candidate}-${order.validationRun}`}>Open verified fork branch</a></p>}
      {order.discovery && <>
        <p><strong>New reports:</strong> {order.discovery.checked} screened · {order.discovery.leads.length} possible leads{!order.discovery.complete && " · incomplete coverage"}</p>
        {order.discovery.leads.map(({ number, invited }) => <p key={number}>
          <a href={`https://github.com/reticlehq/reticle/issues/${number}`}>reticlehq/reticle#{number}</a>
          {" · "}{invited ? "Contributor label" : "Needs triage"} · not approved
        </p>)}
      </>}
      <p className="factory-muted">Checked {new Date(order.checkedAt).toLocaleString()}. No automatic upstream comments, signatures or submissions.</p>
    </div>
  );
}

function PilotDecision({ scout }: { scout: PilotScout }) {
  const { candidate, issue, state } = scout;
  const ticket = <a href={`${factoryRepository}/issues/${issue}#issuecomment-${scout.commentId}`}>Portfolio #{issue}</a>;
  return (
    <div className="factory-decision">
      {state === "watching" && <p><strong>No action needed.</strong> The scout found no uncovered lead in this batch. It checks again in about six hours.</p>}
      {state === "unavailable" && <p>The duplicate search was incomplete. The scout will retry without starting a paid run.</p>}
      {state === "candidate" && <>
        <p><strong>Repository owner:</strong> review <a href={`https://github.com/modelcontextprotocol/typescript-sdk/issues/${candidate}`}>modelcontextprotocol/typescript-sdk#{candidate}</a> and check for competing fixes.</p>
        <p>Post one of these as a new comment in {ticket}, not upstream:</p>
        <p><code>/factory approve-sdk {candidate}</code> confirms your check and requests one paid, read-only validation.</p>
        <p><code>/factory skip-sdk {candidate}</code> remembers your choice and keeps looking.</p>
      </>}
      {state === "validating" && <p>Validation requested. No further input is needed while the run is pending.</p>}
      {(state === "report" || state === "blocked") && <>
        <p>{state === "report" ? "Read the staged result before proceeding." : "Validation stopped. It will not retry automatically."}
          {" "}<a href={scout.runId ? `${factoryRepository}/actions/runs/${scout.runId}` : `${factoryRepository}/actions`}>Check Actions</a></p>
        <p>To retire this lead, the repository owner can comment <code>/factory skip-sdk {candidate}</code> in {ticket}.</p>
      </>}
      <p className="factory-muted">Checked {scout.checked} issue{scout.checked === 1 ? "" : "s"} · {new Date(scout.checkedAt).toLocaleString()}{!["candidate", "report", "blocked"].includes(state) && <> · {ticket}</>}</p>
    </div>
  );
}

const researchStates = {
  unverified: ["Unverified", "Refresh to verify local activity."],
  paused: ["On hold", "No new work admitted. An existing experiment may still be finishing."],
  idle: ["Activity not reported", "No fresh report from the local worker."],
  stopped: ["Stopped", "The local worker reported that the experiment stopped."],
  waiting: ["Waiting locally", "The local monitor confirmed the campaign is waiting. Nothing is training."],
  completed: ["Completed locally", "The local monitor confirmed the campaign finished. Nothing is running."],
  training: ["Training locally", "Experimenting with a new model on a local GPU"],
  experimenting: ["Experimenting locally", "Running a local experiment outside the training phase."]
};

function RoomShell({ name, roomNumber, mode, activity, mission, state, pending, scene, plates, caption, history, discussion, run, children }: {
  name: string; roomNumber: number; mode: string; activity: string; mission: string; state: string; pending?: boolean;
  scene: ReactNode; plates: ReactNode; caption: ReactNode; history?: ReactNode; discussion?: string; run?: FactoryRun; children: ReactNode;
}) {
  const { room, open, onToggle, close, switchRoom } = useRoomReader();
  const number = String(roomNumber).padStart(2, "0");
  const steps = activity !== "unverified" && run?.status === "in_progress"
    ? run.jobs.filter((job) => job.status === "in_progress") : [];
  return (
    <details className="factory-project" id={`factory-room-${roomNumber}`} data-mode={mode} name="factory-room" ref={room} onToggle={onToggle}>
      <summary className="factory-project__summary" data-activity={activity}>
        <span className="factory-project__heading">
          <span className="factory-project__number"><span className="factory-sr">Room </span>{number}</span>{" "}
          <strong>{name}</strong>
        </span>
        <span className="factory-project__mission">{mission}</span>
        <span className="factory-workshop__state" data-pending={pending}>{state}</span>
        {history && <span className="factory-project__history">{history}</span>}
        {scene}
      </summary>
      <div className="factory-project__dock">
        <div className="factory-project__body" role="region" aria-label={`${name} details`} tabIndex={-1}>
          <div className="factory-project__reader">
            <span id={`room-reader-${number}`}>Room {number} · {name}</span>
            <button type="button" data-room-step="-1" onClick={() => switchRoom(-1)} aria-label="Previous room" aria-describedby={`room-reader-${number}`}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" data-room-step="1" onClick={() => switchRoom(1)} aria-label="Next room" aria-describedby={`room-reader-${number}`}><ChevronRight size={18} aria-hidden="true" /></button>
            <button type="button" onClick={close} aria-label={`Close ${name} details`}>Close</button>
          </div>
          <p className="factory-project__lead"><strong>{state}</strong> · {caption}</p>
          <div className="factory-project__plates">
            {discussion && <a href={discussion}><MessageSquare size={14} aria-hidden="true" />Public discussion</a>}
            {plates}
          </div>
          {run && steps.map((job, index) => <p className="factory-step" key={job.id ?? index}>
            <a href={`${factoryRepository}/actions/runs/${run.id}${job.id ? `/job/${job.id}` : ""}`}>{job.name} job</a>
            {" · "}{job.currentSteps.join(", ") || "In progress"}
          </p>)}
          {open && <div className="factory-closeup" data-activity={activity}>{scene}</div>}
          {children}
        </div>
      </div>
    </details>
  );
}

export function ResearchWorkshop({ order, roomNumber, unverified, now, update }: Pick<Props, "roomNumber" | "unverified" | "now"> & {
  order: ResearchOrder; update: ResearchUpdate | null;
}) {
  const repo = `https://github.com/${order.repository}`;
  const [report, setReport] = useState<ResearchSignal | "invalid" | null>(null);
  useEffect(() => {
    if (unverified || !order.enabled) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Local activity request timed out.")), 10000);
    let disposed = false;
    async function refresh() {
      try {
        const response = await fetch(`${researchSignalUrl}?minute=${Math.floor(now / 60000)}`, { credentials: "omit", signal: controller.signal });
        if (response.status === 404) {
          if (!disposed) setReport(null);
          return;
        }
        if (!response.ok) throw new Error(`Activity request returned HTTP ${response.status}.`);
        const signal: unknown = await response.json();
        if (!isResearchSignal(signal) || Date.parse(signal.reportedAt) > Date.now()) throw new Error("Invalid activity report.");
        if (!disposed) setReport(signal.phase === "unreported" ? null : signal);
      } catch (error) {
        if (!disposed) {
          console.warn("Could not verify local research activity.", error);
          setReport("invalid");
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    void refresh();
    return () => { disposed = true; controller.abort(); clearTimeout(timeout); };
  }, [order.enabled, unverified, now]);

  const observation = report && report !== "invalid" ? report : null;
  const expires = observation ? Date.parse(observation.reportedAt) + 8 * 60000 : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!expires || expires <= Date.now()) return;
    const timer = setTimeout(() => tick((value) => value + 1), expires - Date.now());
    return () => clearTimeout(timer);
  }, [expires]);
  const verified = !unverified && order.enabled && report !== "invalid";
  const fresh = Boolean(observation && expires && expires > Date.now());
  const history = verified && observation && !fresh ? observation : null;
  const activity = unverified ? "unverified" : !order.enabled ? "paused" : report === "invalid" ? "unverified"
    : observation && fresh && observation.phase !== "unreported" ? observation.phase : "idle";
  const [label, idleCaption] = researchStates[activity];
  const researchCue: SceneCue = activity === "training" || activity === "experimenting" ? "work" : activity === "paused" ? "paused"
    : activity === "unverified" || activity === "idle" ? "unknown" : "idle";
  const reportedDate = history ? new Date(history.reportedAt) : null;
  const sameDay = reportedDate?.toDateString() === new Date().toDateString();
  const caption = history && reportedDate ? <>Last report: {history.phase} · <time dateTime={history.reportedAt}>{sameDay
    ? reportedDate.toLocaleTimeString([], { timeStyle: "short" })
    : reportedDate.toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</time>. Current state unknown.</>
    : activity === "idle" ? "No report from the local worker." : idleCaption;
  return (
    <RoomShell name="LLM research" roomNumber={roomNumber} mode="local-research" activity={activity}
      mission="Looped Transformers" state={label} scene={<ResearchStation cue={researchCue} />}
      discussion={`${factoryRepository}/issues/${order.ticket}`} history={history ? caption : activity === "waiting" ? "Waiting between runs. Nothing is training." : null}
      caption={history && reportedDate ? <>Last worker report: {history.phase}, <time dateTime={history.reportedAt}>{reportedDate.toLocaleString()}</time>. It expired after eight minutes, so the current state is unknown.</> : caption}
      plates={<>
        <span><Radar size={14} aria-hidden="true" />Local GPU</span>
        <span><Inbox size={14} aria-hidden="true" />Order #{order.ticket}</span>
      </>}>
        <h3>Published findings</h3>
        {update ? <div className="factory-research-note">
          <a href={researchUpdateUrl}>Research update · {update.date}</a>
          <p><strong>Experiment.</strong> {update.experiment}</p>
          <p><strong>What I learned.</strong> {update.learning}</p>
          <p><strong>Next question.</strong> {update.next}</p>
        </div> : <p>Published findings unavailable. See the research log for previous experiments.</p>}
        <h3>Research cycle</h3>
        <p>How much accuracy can a looped model gain per GPU-hour? Compare models, evaluate them on fresh seeds and use the result to choose the next test.</p>
        <div className="factory-decision">
          {observation && verified && fresh && observation.phase !== "waiting" && observation.phase !== "completed" && <p>Worker report: {new Date(observation.reportedAt).toLocaleString()}</p>}
          {observation && verified && fresh && (observation.phase === "waiting" || observation.phase === "completed") && <p>
            The local monitor confirmed a {observation.phase === "waiting" ? "waiting" : "completed"} campaign at <time dateTime={observation.reportedAt}>{new Date(observation.reportedAt).toLocaleString()}</time>.
            {observation.phase === "waiting" ? " Nothing is training; no start time is promised." : " Nothing is running."}</p>}
          <p><a href={`${factoryRepository}/issues/${order.ticket}`}>Work order #{order.ticket}</a>
            {" · "}<a href={`${repo}/blob/main/docs/log.md`}>Research log</a>
            {" · "}<a href={`${repo}/tree/main/results`}>Results</a></p>
        </div>
        <p className="factory-muted">One local worker reports only its phase and time. Reports expire after eight minutes. GitHub does not run training.</p>
    </RoomShell>
  );
}

export function CalibrationWorkshop({ update }: { update: ResearchUpdate | null }) {
  const repo = `https://github.com/${calibrationRepository}`;
  return (
    <RoomShell name="Fourteen Nights" roomNumber={8} mode="calibration" mission="Test decisions"
      activity={update ? "idle" : "unverified"} state={update ? "Published" : "Unverified"}
      scene={<FactoryRoom kind="observatory" cue={update ? "idle" : "unknown"} night />}
      caption={update ? `Results from ${update.date} UTC. Not live activity.` : "Published scores unavailable. Check the repository."}
      plates={<>
        <a href={`${repo}/tree/main/results`}>Scores and charts ↗</a>
        <a href={repo}>How it works ↗</a>
      </>}>
      <h3>Four checks, eight bookings</h3>
      <p>Can a model find a telescope clock error without changing bookings that were already right?</p>
      {update && <div className="factory-research-note">
        <p>{update.experiment}</p>
        <p><strong>What I learned.</strong> {update.learning}</p>
        <p><strong>Next question.</strong> {update.next}</p>
      </div>}
      <h3>Why it matters</h3>
      <p>Think of choosing four browser tests, then predicting which other setups break. Compare against fixed tests and doing nothing before trusting a proposed change.</p>
      <p className="factory-muted">A local runner calls the OpenAI API. This room reads published measurements only. It cannot start a run or see the private transcripts.</p>
    </RoomShell>
  );
}

export function BenchmarkWorkshop({ watch, run, roomNumber, unverified }: Pick<Props, "roomNumber" | "unverified"> & { watch: BenchmarkWatch; run?: FactoryRun }) {
  const { label, reason, activity, attention } = benchmarkStep(unverified ? { ...watch, state: "unverified" } : watch, run);
  const repo = `https://github.com/${watch.repository}`;
  const cue: SceneCue = activity === "reported" ? "work" : activity === "unverified" ? "unknown" : activity === "paused" ? "paused"
    : activity === "workflow" ? (label === "Checking" ? "ci" : "queued") : attention ? "decision" : "idle";
  return (
    <RoomShell name={benchmarkName} roomNumber={roomNumber} mode="benchmark-watch" activity={activity}
      mission="LiveBench table grading" state={label} run={run} discussion={`${repo}/issues/${watch.issue}`}
      scene={activity === "reported" ? <FactoryRoom kind="grading-bench" cue="work" night /> : <BenchmarkStation cue={cue} />} caption={reason}
      plates={<>
        <span><Radar size={14} aria-hidden="true" />{run ? "Staged only" : "Read-only"}</span>
        <span><Inbox size={14} aria-hidden="true" />LiveBench #{watch.issue}</span>
      </>}>
      <h3>LiveBench · Table grading</h3>
      <p><a href={`${repo}/issues/${watch.issue}`}>{watch.repository}#{watch.issue}</a> reports that
        optimized Python gives full credit for a wrong cell or an empty table. The report concerns the public
        grader, not verified changes to leaderboard scores.</p>
      <div className="factory-decision">
        {run && <p><a href={`${factoryRepository}/issues/258`}>Order #258</a>
          {" · "}<a href={`${factoryRepository}/actions/runs/${run.id}`}>Owner assignment {run.id}</a>
          {!unverified && watch.check && <> · <a href={`${factoryRepository}/actions/runs/${watch.check.run}`}>Independent checks</a></>}
          {!unverified && run.credits !== null && <> · {run.credits.toLocaleString()} estimated credits, counted in Portfolio</>}</p>}
        <p>Related work: <a href={`${repo}/pull/624`}>{watch.repository}#624</a> covers HTML parsing, not optimization.</p>
      </div>
      <h4>{run ? "Regression check" : "Proposed regression check"}</h4>
      <p>Compare JSON and CSV tables on the <a href={`${repo}/tree/964ac1607a7f0a21505fdb385bba76880cd279ab`}>reported revision</a> with
        and without <code>python -O</code>. In both modes a correct table should score 1, a changed cell 0 and an empty table 0.</p>
      <p><a href={repo}>Upstream</a>{" · "}<a href={`${repo}/blob/main/CONTRIBUTING.md`}>Contribution guide</a></p>
      <p className="factory-muted">The watch only reads metadata. A separate owner order uses a coordinator, test author,
        builder and reviewer, then independent CPU checks. No automatic submission. LiveBench handles rescoring.</p>
    </RoomShell>
  );
}

const watchStates: Record<ContributionWatch["state"], [string, string]> = {
  discussion: ["Discuss scope", "Agree on how archived tasks count before writing code."],
  closed: ["Closed", "The upstream proposal closed. Reassess the idea."],
  overlap: ["Check overlap", "Related retrieval changes are open. Coordinate before editing the example."],
  compare: ["Compare", "Test equal and weighted rankings on the same queries."],
  review: ["Review", "Recheck the upstream discussion and related pull requests."],
  paused: ["Paused", "The contribution watch is off."],
  unverified: ["Unverified", "Wait for a fresh upstream check."]
};

const reviews: Record<UpstreamPull["review"], string> = {
  discussion: "Check the latest comment", feedback: "Inspect review feedback", conflict: "Merge conflict",
  draft: "Draft", approved: "Approved upstream", waiting: "Awaiting review", unverified: "Review unverified"
};
const checks: Record<UpstreamPull["checks"], string> = {
  inspect: "Inspect stopped or failing checks", approval: "CI approval needed", running: "CI running",
  passed: "Checks passed", unreported: "No confirmed CI result", unverified: "CI unverified"
};

export function ContributionWorkshop({ watch, run, progress, policy, roles, roomNumber, unverified }: Pick<Props, "roomNumber" | "unverified"> & {
  watch: ContributionWatch; run?: FactoryProjectSnapshot["runs"][number];
  progress?: ContributionProgress; policy: FactoryProjectSnapshot["policy"];
  roles?: FactoryProjectSnapshot["policy"]["roles"];
}) {
  const state = unverified ? "unverified" : watch.state;
  const activity = progress?.activity;
  const team = progress?.team;
  const step = progress && contributionStep(progress);
  const [label, next] = step ? [step.label, step.reason] : watchStates[state];
  const spec = watch.id === "spec-kit";
  const active = !unverified && run && run.status !== "completed";
  const typing = active && run.status === "in_progress" && run.jobs.some((job) => job.name === "agent" && job.status === "in_progress");
  const caption = active ? run.fork ? `Stage a reviewed change for ${run.fork.kind === "feedback" ? "PR" : "issue"} #${run.fork.number}.`
    : spec ? "Review the proposal without implementation." : "Prepare and review an isolated retrieval example." : next;
  const url = `https://github.com/${watch.repository}`;
  // An open PR or a merged contribution is separate from permission to start new fork work.
  const upstream = progress && activity && team?.base && !team.check && (activity.open || activity.last?.merged)
    ? contributionStep({ ...progress, team: undefined }) : undefined;
  const outcome = upstream ?? step;
  const stateLabel = typing ? "Agent active" : active ? `Workflow: ${run.status.replace(/_/g, " ")}`
    : outcome?.label === "Merged" && activity?.last?.merged ? `Merged #${activity.last.number}` : outcome?.label ?? label;
  const cue: SceneCue = typing ? "work" : active ? "queued" : state === "paused" ? "paused"
    : activity === null || state === "unverified" ? "unknown" : outcome?.label === "Fork CI" || outcome?.label === "Upstream CI" ? "ci"
    : outcome?.attention ? "decision" : "idle";
  const pull = (number: number) => <a href={`${url}/pull/${number}`}>{watch.repository}#{number}</a>;
  const thread = activity?.pulls[0] ?? activity?.last;
  const ideaTitle = spec ? "Idea: archive completed tasks" : "Idea: weighted hybrid retrieval";
  const idea = spec ? <p>
    <a href={`${url}/issues/5909`}>github/spec-kit#5909</a> proposes moving completed tasks out of the active list
    without losing requirement coverage or the files already changed. Maintainer agreement comes first.
  </p> : <p>
    Use {pull(4623)} to compare equal, dense and sparse weighting with NDCG@10 and MRR@10.
    Check document IDs in {pull(4407)} and duplicate ranks in {pull(4518)}.
  </p>;
  return (
    <RoomShell name={contributionNames[watch.id]} roomNumber={roomNumber} mode="contribution-watch"
      mission={spec ? "Task traceability" : "Hybrid retrieval"} state={stateLabel} run={run}
      discussion={thread ? `${url}/pull/${thread.number}` : `${factoryRepository}/issues/${watch.ticket}`}
      activity={typing ? "reported" : active ? "workflow" : activity === null ? "unverified" :
        state === "paused" || state === "unverified" ? state : "idle"}
      scene={<FactoryRoom kind={spec ? "blueprint-archive" : "search-library"} cue={cue} night={spec} />}
      caption={!active && upstream && upstream.label !== label ? <>
        {upstream.label !== "Merged" && `${upstream.reason} `}<strong>{label}.</strong> {next}
      </> : caption}
      plates={<>
        <span><Radar size={14} aria-hidden="true" />{unverified ? "Team unverified" : team?.enabled ? "Shared fork team" : active && !spec ? "Staged" : "Read-only"}</span>
        <span><Inbox size={14} aria-hidden="true" />Watch #{watch.ticket}</span>
      </>}>
      {team?.enabled && roles && <ConfiguredStations roles={roles} label="Shared with Portfolio" shared />}
      {activity && <>
        <h3>Upstream · {activity.open} open</h3>
        {activity.open > activity.pulls.length && <p>Showing four recent PRs.</p>}
        {activity.pulls.map((pr) => <p key={pr.number}>
          {pull(pr.number)} · <a href={`${url}/commit/${pr.head}`}>{pr.head.slice(0, 7)}</a>
          {" "}· {reviews[pr.review]} · {checks[pr.checks]}
          {!!pr.approvals && <> · {pr.approvals} {pr.approvals === 1 ? "workflow needs" : "workflows need"} maintainer approval</>}
        </p>)}
        {activity.last && <p>{pull(activity.last.number)} · {activity.last.merged ? "Merged" : "Closed without merge"}</p>}
        <h4>Leads, not assignments</h4>
        {activity.leads.length ? <ul className="factory-project__list">{activity.leads.map((lead) => <li key={lead.number}>
          <a href={`${url}/issues/${lead.number}`}>{watch.repository}#{lead.number}</a> · {lead.invited ? "Help requested" : "Unassigned"}
          {lead.comments > 0 && <> · {lead.comments} {lead.comments === 1 ? "comment" : "comments"}</>}
        </li>)}</ul> : <p>No leads in the recent sample.</p>}
      </>}
      {activity ? <details className="factory-project__more">
        <summary>{ideaTitle}</summary>
        {idea}
      </details> : <><h3>{ideaTitle}</h3>{idea}</>}
      <div className="factory-decision">
        {run && <p><a href={`${factoryRepository}/actions/runs/${run.id}`}>{run.fork ? "Fork assignment" : "Owner assignment"} {run.id}</a>
          {!unverified && <> · {run.conclusion ?? run.status.replace(/_/g, " ")}. Not an upstream submission.</>}</p>}
        {active && <p><strong>{label}.</strong> {next}</p>}
        {team?.base?.upstream && team.base.fork && team.base.pin !== team.base.upstream &&
          <p><a href={`${url}/compare/${team.base.pin}...${team.base.upstream}`}>Compare for review</a></p>}
        {team?.check && <p><a href={`${factoryRepository}/actions/runs/${team.check.source}`}>Staged proposal</a> ·
          {" "}<a href={`${factoryRepository}/actions/runs/${team.check.run}`}>Independent fork checks</a></p>}
        <p><a href={`${factoryRepository}/issues/${watch.ticket}`}>Portfolio #{watch.ticket}</a>
          {" · "}<a href={url}>Upstream</a>{" · "}<a href={`${url}/blob/main/CONTRIBUTING.md`}>Contribution guide</a></p>
      </div>
      <p className="factory-muted">{team?.enabled
        ? "No automatic submission, reply or merge."
        : unverified ? "Refresh to verify the fork team." : "The watch only reads public metadata. It does not start agents."}</p>
      {progress && <details className="factory-project__more">
        <summary>Fork usage and limits</summary>
        {team?.enabled && <p>Only an eligible invited bug or verified maintainer revision can start automatic fork work.</p>}
        {team?.base && <p>Automatic base: <a href={`${url}/commit/${team.base.pin}`}>{team.base.pin.slice(0, 8)}</a>
          {team.base.upstream && team.base.fork && <> · upstream <a href={`${url}/commit/${team.base.upstream}`}>{team.base.upstream.slice(0, 8)}</a>
            {" "}· owned fork <a href={`https://github.com/sidagarwal-labs/${watch.id}/commit/${team.base.fork}`}>{team.base.fork.slice(0, 8)}</a></>}.
          {" "}An owner assignment does not advance this grant.</p>}
        {activity && <p>{spec ? "At three open PRs, another submission requires personal permission."
          : "The default limit is two non-draft PRs until three are merged."}</p>}
        <p>Last 7 days: {progress.assignments} staged {progress.assignments === 1 ? "run" : "runs"} · {progress.credits == null
          ? "cost unknown" : `${progress.credits.toLocaleString()} estimated credits`}, counted in Portfolio.
          {" "}Watching costs no AI credits. Each staged grant uses {policy.jobLimit} agent + {policy.detectionLimit} detection limits
          {policy.runtime && <> ({policy.runtime.reservation.toLocaleString()} reserved)</>}.</p>
        {team && <p>Fork team: {team.enabled ? "enabled" : "off"} · {team.used == null ? "Unknown usage" : team.used.toLocaleString()}
          {" / "}{team.limit.toLocaleString()} credits over 24 hours, within the shared limit.</p>}
      </details>}
    </RoomShell>
  );
}

function FactoryWorkshop({ project, roomNumber, unverified, now, children }: Props) {
  const pilot = project.mode === "staged-review";
  const staged = project.mode === "staged-repair";
  const order = unverified ? undefined : project.workOrder;
  const paused = project.policy.paused || order?.state === "paused";
  const scheduled = project.mode === "reviewed-repair" && project.policy.recurring;
  const automaticDelivery = scheduled && project.policy.autoMerge === true;
  const repair = automaticDelivery && !unverified ? project.repair : undefined;
  const delivery = automaticDelivery && !unverified ? project.delivery : undefined;
  const flow = unverified ? undefined : project.flow;
  const next = flow?.checkpoints[0] ?? flow?.tickets[0] ?? flow?.last;
  const decision = next && flowLabels[next.stage];
  const queued = project.backlog.length;
  const review = project.backlog.some((item) => item.kind === "pull");
  const productRuns = project.runs.filter((run) => !run.assignment || run.assignment === 230);
  const activeRuns = unverified ? [] : productRuns.filter((run) => run.status !== "completed");
  const runningJobs = activeRuns.filter((run) => run.status === "in_progress").flatMap((run) => run.jobs
    .filter((job) => job.status === "in_progress").map((job) => ({ job, run })));
  const current = runningJobs.find(({ job }) => job.name === "agent") ?? runningJobs[0];
  const run = current?.run ?? activeRuns[0] ?? productRuns[0];
  const attempt = flow?.last;
  const attemptTime = attempt && productRuns.find((entry) => entry.id === attempt.runId)?.updatedAt;
  const job = current?.job;
  const activity = unverified ? "unverified" : job?.name === "agent" ? "reported"
    : activeRuns.length || order?.check || delivery?.check ? "workflow" : paused ? "paused" : "idle";
  const scout = activity === "idle" && !review && project.policy.recurring ? project.scout : undefined;
  const age = scout ? now - Date.parse(scout.checkedAt) : 0;
  const overdue = scout && (age < -60_000 || (scout.state === "candidate" && age >= 6 * 3_600_000) ||
    (scout.state === "watching" && age > 7 * 3_600_000));
  const [pilotLabel, pilotCaption] = overdue ? ["Check status", "Scan out of date"] : scout ? scoutLabels[scout.state] : [];
  const idleState = order ? reticleStates[order.state][0] : delivery ? deliveryLabels[delivery.state][0]
    : repair ? repairStates[repair.state][0] : decision ? decision[0] : !queued ? "Idle" : review ? "PR open" : pilot ? pilotLabel ?? "Pilot open" : "Queued";
  const state = {
    unverified: "Unverified",
    paused: "Paused",
    reported: "Agent active",
    workflow: order?.check ? reticleStates[order.state][0] : delivery?.check ? deliveryLabels[delivery.state][0]
      : activeRuns.length ? `Workflow: ${run.status.replace(/_/g, " ")}` : "Workflow",
    idle: idleState
  }[activity];
  const queueLabel = paused ? "History kept" : order ? `Issue ${order.candidate}` : repair?.reason === "finding" ? "Follow-up"
    : repair?.round ? `Round ${repair.round}` : repair ? (repair.attempt ? "Retry 1 of 1" : "1 retry left")
    : scout && !overdue && scout.state === "watching" ? `${scout.checked} checked`
    : flow && queued ? `${queued} open`
    : !queued ? "Queue empty" : pilot ? `${queued} open item${queued === 1 ? "" : "s"}` : `${queued} queued`;
  const caption = unverified ? "Check Actions for updates"
    : job ? `GitHub Actions is running the ${job.name} job.`
    : activeRuns.length ? "Waiting for job details from GitHub Actions."
    : paused ? "No new work scheduled"
    : order ? reticleStates[order.state][1]
    : delivery ? `#${delivery.number}: ${deliveryLabels[delivery.state][1]}`
    : repair ? repairReasons[repair.reason]
    : decision ? decision[1]
    : pilotCaption ? pilotCaption
    : run && skippedAgent(run) ? "The last workflow skipped the agent job."
    : run ? `Last run: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`
    : "No runs recorded";

  const waitingForWorker = !order && !delivery && (repair ? repair.state === "queued"
    : next ? next.stage === "ready" || next.stage === "claimed" : queued > 0 && !review && !pilot);
  const cue: SceneCue = activity === "unverified" ? "unknown" : activity === "reported" ? "work"
    : activity === "workflow" ? (activeRuns.length ? "queued" : "ci") : activity === "paused" ? "paused"
    : (scout?.state === "candidate" && !overdue) || order?.state === "review" ||
      (next && ["sign-off", "inspect", "supervised", "held"].includes(next.stage)) ||
      (delivery && ["approval", "review-needed", "review-failed", "findings", "held"].includes(delivery.state)) ? "decision"
    : waitingForWorker ? "queued" : "idle";
  const kind: SceneKind = project.id === "portfolio" ? "phone-bench" : project.id === "reticle" ? "inspection-jig"
    : project.id === "mcp-typescript-sdk" ? "plug-board" : "workshop";
  const mission = project.id === "portfolio" ? "Interactive web design"
    : project.id === "reticle" ? "Browser inspection" : project.id === "mcp-typescript-sdk" ? "Agent protocols"
    : pilot ? "Read-only readiness checks" : staged ? "Prepare fork fixes for owner approval" : "Ship tested fixes and redesigns";
  const ticket = project.backlog[0];
  const discussion = order ? `https://github.com/reticlehq/reticle/issues/${order.candidate}`
    : delivery ? `${factoryRepository}/pull/${delivery.number}`
    : ticket ? `${factoryRepository}/${ticket.kind}/${ticket.number}` : undefined;

  return (
    <RoomShell name={project.name} roomNumber={roomNumber} mode={project.mode} activity={activity}
      mission={mission} state={state} discussion={discussion} run={run}
      pending={activity === "idle" && (queued > 0 || !!repair) && (!pilot || review || scout?.state === "candidate")}
      scene={<FactoryRoom kind={kind} cue={cue} night={pilot || staged} />} caption={caption}
      plates={<>
        <span>
          {paused ? <Pause size={14} aria-hidden="true" /> : scheduled ? <Clock3 size={14} aria-hidden="true" /> : scout || order ? <Radar size={14} aria-hidden="true" /> : <MousePointerClick size={14} aria-hidden="true" />}
          {unverified ? "Schedule unknown" : paused ? "On pause" : scheduled ? "Hourly" : order ? "15m watch" : scout ? "Auto scout" : "Manual only"}
        </span>
        <span><Inbox size={14} aria-hidden="true" />{unverified ? "Queue unknown" : queueLabel}</span>
      </>}>
        <section className="factory-workshop" aria-labelledby={`${project.id}-workshop-title`} data-activity={activity}>
          <h3 id={`${project.id}-workshop-title`}>Factory floor</h3>
          <p role="status">
            {unverified ? "Activity is unverified. Recheck Actions before treating this project as idle."
              : activity === "reported" ? <>Agent job reported by Actions · {job?.currentSteps.join(", ") || "In progress"}</>
              : activeRuns.length ? <>{caption}. No running agent job reported.</>
              : order?.check ? "Automated fork workflow reported by Actions. No AI agent is running."
              : delivery?.check ? "Independent checks reported by Actions. No AI agent is running."
              : paused ? "Scouting and new validation runs are paused. History and usage are retained."
              : "No active workflow reported by Actions."}
          </p>
          {activity === "reported" && <p className="factory-muted">Specialist-by-specialist status is unavailable in the current telemetry.</p>}
          {run && <p>{run.event === "schedule" && "Scheduled check · "}<a href={`${factoryRepository}/actions/runs/${run.id}`}>Run {run.id}{!unverified && `: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`}</a>
            {" "}· Updated {new Date(run.updatedAt).toLocaleString()}{!unverified && skippedAgent(run) && " · Agent skipped"}</p>}
          {attempt && attempt.runId !== run?.id && <p>
            <a href={`${factoryRepository}/actions/runs/${attempt.runId}`}>Last attempt</a> · {flowLabels[attempt.stage][0]}
            {attemptTime && ` · ${new Date(attemptTime).toLocaleString()}`}
          </p>}
          {scout && !overdue && <PilotDecision scout={scout} />}
          {order && <ReticleDecision order={order} />}
          {delivery && <DeliveryDecision delivery={delivery} />}
          {repair && <div className="factory-decision">
            <p><strong>{repairReasons[repair.reason]}.</strong> {repairStates[repair.state][1]}</p>
            <p><a href={`${factoryRepository}/actions/runs/${repair.evaluation}`}>{repair.reason === "finding" ? "Discovery run" : "Failed evaluation"}</a>
              {repair.attempt && <> · <a href={`${factoryRepository}/actions/runs/${repair.attempt}`}>Correction run</a></>}</p>
          </div>}
          {pilot && activity === "idle" && (!scout || overdue) && <p>No verified scout decision is available. Check the pilot ticket for updates.</p>}
          {pilot && !paused && <p className="factory-muted">Scouting uses no AI. The pilot only checks the fork and never sends upstream comments or pull requests.</p>}
          <h4>{unverified ? "Queue at last refresh" : paused ? "Retained tickets" : pilot ? "Pilot checklist" : "Queued work"}</h4>
          {queued ? <ul className="factory-project__list">{project.backlog.map((item) => {
            const ticket = flow?.tickets.find((entry) => entry.number === item.number);
            return <li key={`${item.kind}:${item.number}`}>
              <a href={`${factoryRepository}/${item.kind}/${item.number}`}>#{item.number} {item.title}</a>
              {ticket && delivery?.number !== item.number && <> · <strong>{flowLabels[ticket.stage][0]}</strong>. {flowLabels[ticket.stage][1]}
                {ticket.runId && <> <a href={`${factoryRepository}/actions/runs/${ticket.runId}`}>Check run</a></>}
                {ticket.claimMinutes != null && <> · {ticket.claimMinutes} min to first claim</>}</>}
              {ticket?.postCiMinutes != null && <> · {ticket.postCiMinutes} min since both checks passed</>}
            </li>;
          })}</ul> : <p>{repair ? "No published ticket. See the failed evaluation above." : "No open factory work."}</p>}
          {scheduled && !unverified && <>
            {project.learning?.goal && <p className="factory-decision"><strong>Primary goal:</strong> {project.learning.goal}</p>}
            <p className="factory-muted">Each hour, repairs and approved tickets come first. The explorer looks for fixes and redesigns only after open work is finished or parked.</p>
            <p><strong>Automatic delivery {automaticDelivery ? "on" : "off"}.</strong>{" "}
              {automaticDelivery ? "Eligible changes merge and deploy after independent review and tests pass."
                : "Changes stay in draft for a maintainer to review."}</p>
          </>}
          {scheduled && activity === "idle" && !repair && !delivery && !queued && <p className="factory-muted">GitHub can delay or skip scheduled runs.</p>}
          {flow && <DeliveryHistory flow={flow} />}
          {project.learning && !unverified && !repair && !delivery && <div className="factory-decision">
            <p><strong>Suggested focus:</strong> {project.learning.focus}</p>
            {project.learning.intent && <p>{project.learning.intent === "improve" ? "Explore a new capability or redesign." : "Look for a reproducible defect."}</p>}
            <p className="factory-muted">The factory rotates areas and favors those with fewer recent decisions.</p>
            {project.learning.outcomes.length > 0 && <ul className="factory-project__list">{project.learning.outcomes.filter((item, index) => index < 4 || item.replacement).map(({ number, outcome, replacement }) =>
              <li key={number}><a href={`${factoryRepository}/issues/${number}`}>#{number}</a> · {replacement
                ? <>superseded by <a href={`${factoryRepository}/pull/${replacement}`}>#{replacement}</a></> : outcome}</li>)}</ul>}
          </div>}
          <ConfiguredStations roles={project.policy.roles} label={unverified ? "Last snapshot" : paused ? "Paused"
            : order?.state === "unassigned" ? "Awaiting assignment" : "Project workflow"} />
        </section>
        {children}
    </RoomShell>
  );
}

export default FactoryWorkshop;
