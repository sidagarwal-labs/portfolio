import type { ReactNode } from "react";
import { ChevronDown, Clock3, Inbox, MousePointerClick, Radar } from "lucide-react";
import { factoryRepository, type FactoryProjectSnapshot, type PilotScout } from "./factoryData";
import FactoryRoom from "./FactoryRoom";

type Props = {
  project: FactoryProjectSnapshot;
  roomNumber: number;
  unverified: boolean;
  now: number;
  children: ReactNode;
};

const roleName = (value: string) => value.split("-").map((part) =>
  part === "oss" ? "OSS" : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

const scoutLabels = {
  watching: ["Watching", "No action needed"],
  candidate: ["Owner decision", "Review one candidate in your Portfolio repo"],
  validating: ["Requested", "Read-only validation requested"],
  report: ["Result ready", "Open the validation report"],
  blocked: ["Blocked", "Check the validation run"],
  unavailable: ["Retrying", "Scan incomplete · no action needed"]
};

const repairReasons = {
  ci: "CI found a failing assertion",
  review: "GitHub review found a problem",
  revise: "Independent review requested changes",
  tests: "Candidate tests failed"
};
const repairStates = {
  queued: ["Repair queued", "The next eligible slot goes to this fix, subject to budget and queue checks."],
  requested: ["Repair requested", "The correction run was requested. Check Actions for progress."],
  proposed: ["Re-evaluating", "A replacement is open. Its new revision must pass all tests and reviews."],
  stopped: ["Repair stopped", "The automatic return was used. A maintainer needs to inspect the remaining blocker."]
};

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

function FactoryWorkshop({ project, roomNumber, unverified, now, children }: Props) {
  const pilot = project.mode === "staged-review";
  const scheduled = !pilot && project.policy.recurring;
  const automaticDelivery = scheduled && project.policy.autoMerge === true;
  const repair = automaticDelivery && !unverified ? project.repair : undefined;
  const queued = project.backlog.length;
  const review = project.backlog.some((item) => item.kind === "pull");
  const activeRuns = unverified ? [] : project.runs.filter((run) => run.status !== "completed");
  const runningJobs = activeRuns.filter((run) => run.status === "in_progress").flatMap((run) => run.jobs
    .filter((job) => job.status === "in_progress").map((job) => ({ job, run })));
  const current = runningJobs.find(({ job }) => job.name === "agent") ?? runningJobs[0];
  const run = current?.run ?? activeRuns[0] ?? project.runs[0];
  const job = current?.job;
  const activity = unverified ? "unverified" : job?.name === "agent" ? "reported" : activeRuns.length ? "workflow" : "idle";
  const scout = activity === "idle" && !review && project.policy.recurring ? project.scout : undefined;
  const age = scout ? now - Date.parse(scout.checkedAt) : 0;
  const overdue = scout && (age < -60_000 || (scout.state === "candidate" && age >= 6 * 3_600_000) ||
    (scout.state === "watching" && age > 7 * 3_600_000));
  const [pilotLabel, pilotCaption] = overdue ? ["Check status", "Scan out of date"] : scout ? scoutLabels[scout.state] : [];
  const idleState = repair ? repairStates[repair.state][0] : !queued ? "Idle" : review ? "PR open" : pilot ? pilotLabel ?? "Pilot open" : "Queued";
  const state = {
    unverified: "Unverified",
    reported: "Agent active",
    workflow: "Workflow",
    idle: idleState
  }[activity];
  const queueLabel = repair ? (repair.attempt ? "Retry 1 of 1" : "1 retry left")
    : scout && !overdue && scout.state === "watching" ? `${scout.checked} checked`
    : !queued ? "Queue empty" : pilot ? `${queued} open item${queued === 1 ? "" : "s"}` : `${queued} queued`;
  const caption = unverified ? "Check Actions for updates"
    : job ? job.currentSteps.join(", ") || `In progress: ${job.name}`
    : activeRuns.length ? `Workflow: ${run.status.replace(/_/g, " ")}`
    : repair ? repairReasons[repair.reason]
    : pilotCaption ? pilotCaption
    : run ? `Last run: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`
    : "No runs recorded";

  return (
    <details className="factory-project live-card" data-mode={project.mode}>
      <summary className="factory-project__summary" data-activity={activity}>
        <span className="factory-project__heading">
          <span className="factory-project__number" aria-hidden="true">{String(roomNumber).padStart(2, "0")}</span>
          <strong>{project.name}</strong>
          <span className="factory-workshop__state" data-pending={activity === "idle" && (queued > 0 || !!repair) && (!pilot || review || scout?.state === "candidate")}>{state}</span>
        </span>
        <FactoryRoom night={pilot} />
        <span className="factory-project__plates">
          <span>
            {scheduled ? <Clock3 size={14} aria-hidden="true" /> : scout ? <Radar size={14} aria-hidden="true" /> : <MousePointerClick size={14} aria-hidden="true" />}
            {unverified ? "Schedule unknown" : scheduled ? "6h schedule" : scout ? "Auto scout" : "Manual only"}
          </span>
          <span><Inbox size={14} aria-hidden="true" />{unverified ? "Queue unknown" : queueLabel}</span>
        </span>
        <span className="factory-project__caption">
          <span>{caption}</span>
          <span>Details <ChevronDown className="factory-project__chevron" size={16} aria-hidden="true" /></span>
        </span>
      </summary>
      <div className="factory-project__body">
        <section className="factory-workshop" aria-labelledby={`${project.id}-workshop-title`} data-activity={activity}>
          <h3 id={`${project.id}-workshop-title`}>Factory floor</h3>
          <p role="status">
            {unverified ? "Activity is unverified. Recheck Actions before treating this project as idle."
              : activity === "reported" ? <>Agent job reported by Actions · {caption}</>
              : activeRuns.length ? <>{caption}. No running agent job reported.</>
              : "No active workflow reported by Actions."}
          </p>
          {activity === "reported" && <p className="factory-muted">Specialist-by-specialist status is unavailable in the current telemetry.</p>}
          {scout && !overdue && <PilotDecision scout={scout} />}
          {repair && <div className="factory-decision">
            <p><strong>{repairReasons[repair.reason]}.</strong> {repairStates[repair.state][1]}</p>
            <p><a href={`${factoryRepository}/actions/runs/${repair.evaluation}`}>Failed evaluation</a>
              {repair.attempt && <> · <a href={`${factoryRepository}/actions/runs/${repair.attempt}`}>Correction run</a></>}</p>
          </div>}
          {pilot && activity === "idle" && (!scout || overdue) && <p>No verified scout decision is available. Check the pilot ticket for updates.</p>}
          {pilot && <p className="factory-muted">Scouting uses no AI. The pilot only checks the fork and never sends upstream comments or pull requests.</p>}
          {scheduled && !unverified && <>
            <p className="factory-muted">Up to four times a day, the factory checks the queue and budget before looking for one reproducible bug.</p>
            <p><strong>Automatic delivery {automaticDelivery ? "on" : "off"}.</strong>{" "}
              {automaticDelivery ? "Eligible fixes merge and deploy after independent review and tests pass. A verified rejection goes back to the builder, with one follow-up run if needed."
                : "Fixes stay in draft for a maintainer to review."}</p>
          </>}
          {scheduled && activity === "idle" && !repair && <p className="factory-muted">{queued ? "Open work pauses automatic discovery." : "GitHub can delay or skip scheduled runs."}</p>}
          {project.learning && !unverified && !repair && <div className="factory-decision">
            <p><strong>Suggested focus:</strong> {project.learning.focus}</p>
            <p className="factory-muted">The factory rotates areas and favors those with fewer recent decisions.</p>
            {project.learning.outcomes.length > 0 && <ul className="factory-project__list">{project.learning.outcomes.slice(0, 4).map(({ number, outcome }) =>
              <li key={number}><a href={`${factoryRepository}/issues/${number}`}>#{number}</a> · {outcome}</li>)}</ul>}
          </div>}
          {run && <p><a href={`${factoryRepository}/actions/runs/${run.id}`}>Run {run.id}{!unverified && `: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`}</a> · Updated {new Date(run.updatedAt).toLocaleString()}</p>}
          <h4>{unverified ? "Queue at last refresh" : pilot ? "Pilot checklist" : "Queued work"}</h4>
          {queued ? <ul className="factory-project__list">{project.backlog.map((item) =>
            <li key={`${item.kind}:${item.number}`}><a href={`${factoryRepository}/${item.kind}/${item.number}`}>#{item.number} {item.title}</a></li>)}</ul> : <p>{repair ? "No published ticket. See the failed evaluation above." : "No open factory work."}</p>}
          <h4>Configured stations</h4>
          <p className="factory-muted">Typing represents an active agent job, not individual assignments. Coffee breaks are just decoration.</p>
          <ul className="factory-workshop__stations" aria-label="Configured agent stations">
            {project.policy.roles.map((role, index) => (
              <li key={`${role.role}:${index}`}>
                <strong>{roleName(role.role)}</strong>
                <span>{role.model}</span>
              </li>
            ))}
          </ul>
        </section>
        {children}
      </div>
    </details>
  );
}

export default FactoryWorkshop;
