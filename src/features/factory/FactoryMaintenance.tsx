import { Wrench } from "lucide-react";
import { contributionNames, factoryRepository, type ContributionWatch, type FactoryProjectSnapshot, type MaintenanceReport, type RoomHealth } from "./factoryData";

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
const evaluations = {
  running: "Investigation in progress", staged: "Proposal saved; awaiting checks", "no-proposal": "No proposal",
  checking: "Testing proposal", "sign-off": "Checks passed; supervisor review required", stopped: "Stopped; inspect evidence"
};
const run = (id: number, text: string) => <a href={`${factoryRepository}/actions/runs/${id}`}>{text}</a>;

export default function FactoryMaintenance({ report, projects, watches = [], unverified }: {
  report: MaintenanceReport; projects: FactoryProjectSnapshot[]; watches?: ContributionWatch[]; unverified: boolean;
}) {
  const name = (id: string) => projects.find((project) => project.id === id)?.name ?? "LLM research";
  const { noChange, slowest } = report;
  const attention = report.rooms.filter(({ state }) =>
    ["usage", "setup", "unreviewed", "check-failed", "overdue", "unverified", "signal"].includes(state)).length +
    watches.filter((watch) => watch.state === "unverified").length;
  return (
    <details className="factory-maintenance live-card">
      <summary>
        <span><Wrench size={17} aria-hidden="true" /> Factory maintenance</span>
        <small>{unverified ? "Unverified" : !report.enabled ? "Monitor only" :
          attention ? `${attention} to check` : "Monitoring"}</small>
      </summary>
      {unverified ? <p>Refresh factory data to verify room health.</p> : <>
        <p className="factory-muted">At the last snapshot. Normal waits do not start a repair. Automation changes need separate review.</p>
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
            <strong>{contributionNames[watch.id]}</strong> · {watch.state === "unverified" ? "Unverified" : watch.state === "paused" ? "Paused" : "Read-only"}
            <p>{watch.state === "unverified" ? "Recheck on the next refresh." : "No automatic repairs or upstream writes."}</p>
            <small><a href={`${factoryRepository}/issues/${watch.ticket}`}>Portfolio #{watch.ticket}</a></small>
          </li>)}
        </ul>
        <h3>Time and outcomes · last 7 days</h3>
        <p>Portfolio: {noChange.count} no-change runs · {noChange.minutes} min · {noChange.credits === null
          ? "cost unknown" : `${noChange.credits.toLocaleString()} estimated credits`}.
          {slowest && <> {run(slowest.runId, "Longest completed agent run")}: {slowest.minutes} min end to end.</>}
        </p>
        {report.unreviewed.length > 0 && <p className="factory-decision">Saved before review · not approved for delivery:
          {report.unreviewed.map((id) => <span key={id}> {run(id, `Run ${id}`)}</span>)}
        </p>}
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
      </>}
    </details>
  );
}
