import type { ReactNode } from "react";
import { ChevronDown, Clock3, Inbox, MousePointerClick } from "lucide-react";
import { factoryRepository, type FactoryProjectSnapshot } from "./factoryData";
import FactoryRoom from "./FactoryRoom";

type Props = {
  project: FactoryProjectSnapshot;
  roomNumber: number;
  unverified: boolean;
  children: ReactNode;
};

const roleName = (value: string) => value.split("-").map((part) =>
  part === "oss" ? "OSS" : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

function FactoryWorkshop({ project, roomNumber, unverified, children }: Props) {
  const pilot = project.mode === "staged-review";
  const scheduled = !pilot && project.policy.recurring;
  const queued = project.backlog.length;
  const review = pilot || project.backlog.some((item) => item.kind === "pull");
  const activeRuns = unverified ? [] : project.runs.filter((run) => run.status !== "completed");
  const runningJobs = activeRuns.flatMap((run) => run.jobs
    .filter((job) => job.status === "in_progress").map((job) => ({ job, run })));
  const current = runningJobs.find(({ job }) => job.name === "agent") ?? runningJobs[0];
  const run = current?.run ?? activeRuns[0] ?? project.runs[0];
  const job = current?.job;
  const activity = unverified ? "unverified" : job?.name === "agent" ? "reported" : activeRuns.length ? "workflow" : "idle";
  const state = {
    unverified: "Unverified",
    reported: "Agent active",
    workflow: "Workflow",
    idle: queued ? (review ? "Review" : "Queued") : "Idle"
  }[activity];
  const caption = unverified ? "Check Actions for updates"
    : job ? job.currentSteps.join(", ") || `In progress: ${job.name}`
    : activeRuns.length ? `Workflow: ${run.status.replace(/_/g, " ")}`
    : run ? `Last run: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`
    : "No runs recorded";

  return (
    <details className="factory-project live-card" data-mode={project.mode}>
      <summary className="factory-project__summary" data-activity={activity}>
        <span className="factory-project__heading">
          <span className="factory-project__number" aria-hidden="true">{String(roomNumber).padStart(2, "0")}</span>
          <strong>{project.name}</strong>
          <span className="factory-workshop__state" data-state={state}>{state}</span>
        </span>
        <FactoryRoom night={pilot} />
        <span className="factory-project__plates">
          <span>
            {scheduled ? <Clock3 size={14} aria-hidden="true" /> : <MousePointerClick size={14} aria-hidden="true" />}
            {unverified ? "Schedule unknown" : scheduled ? "6h schedule" : "Manual only"}
          </span>
          <span><Inbox size={14} aria-hidden="true" />{unverified ? "Queue unknown" : queued ? `${queued} queued` : "Queue empty"}</span>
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
          {pilot && <p className="factory-muted">Read-only pilot. A person must approve and start each run.</p>}
          {scheduled && activity === "idle" && <p className="factory-muted">{queued ? "Open work pauses automatic discovery." : "GitHub can delay or skip scheduled runs."}</p>}
          {run && <p><a href={`${factoryRepository}/actions/runs/${run.id}`}>Run {run.id}{!unverified && `: ${(run.conclusion ?? run.status).replace(/_/g, " ")}`}</a> · Updated {new Date(run.updatedAt).toLocaleString()}</p>}
          <h4>{unverified ? "Queue at last refresh" : "Queued work"}</h4>
          {queued ? <ul className="factory-project__list">{project.backlog.map((item) =>
            <li key={`${item.kind}:${item.number}`}><a href={`${factoryRepository}/${item.kind}/${item.number}`}>#{item.number} {item.title}</a></li>)}</ul> : <p>No open factory work.</p>}
          <h4>Configured stations</h4>
          <p className="factory-muted">The desks illustrate the team, not who is running.</p>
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
