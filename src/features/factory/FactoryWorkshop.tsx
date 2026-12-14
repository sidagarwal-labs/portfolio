import type { FactoryProjectSnapshot, FactoryRun } from "./factoryData";

type Props = {
  project: FactoryProjectSnapshot;
  activeRuns: FactoryRun[];
  unverified: boolean;
};

const roleName = (value: string) => value.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function FactoryWorkshop({ project, activeRuns, unverified }: Props) {
  const activeJob = activeRuns
    .flatMap((run) => run.jobs)
    .find((job) => job.name === "agent" && job.status === "in_progress");
  const activity = unverified ? "unverified" : activeJob ? "reported" : activeRuns.length ? "workflow" : "idle";

  return (
    <section className="factory-workshop" aria-labelledby={`${project.id}-workshop-title`} aria-describedby={`${project.id}-workshop-note`} data-activity={activity}>
      <div className="factory-workshop__heading">
        <div>
          <h4 id={`${project.id}-workshop-title`}>Factory floor</h4>
          <p id={`${project.id}-workshop-note`}>Configured stations · not evidence of live agent activity.</p>
        </div>
        <span className="factory-workshop__state" data-activity={activity}>
          {activity === "reported" ? "Agent job reported" : activity === "workflow" ? "Workflow active" : activity === "unverified" ? "Activity unverified" : "At rest"}
        </span>
      </div>

      <svg className="factory-workshop__scene" viewBox="0 0 720 156" role="img" aria-label="Illustrated software workshop with a conveyor">
        <rect width="720" height="156" rx="14" fill="var(--cp-surface-soft)" />
        <path d="M0 128H720" stroke="var(--line)" strokeWidth="2" />
        <circle cx="92" cy="40" r="20" fill="var(--cp-accent)" opacity=".16" />
        <path d="M35 105V64l34-26 35 26v41M48 105V73h43v32M54 82h11v13H54zm21 0h11v13H75z" fill="none" stroke="var(--cp-accent)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" opacity=".7" />
        <path d="M165 111V60h112v51m-112-39h112m-82-12v102m54-102v102" fill="none" stroke="var(--line)" strokeWidth="3" />
        <path d="M181 89h19m16 0h18m16 0h18" stroke="var(--cp-accent)" strokeLinecap="round" strokeWidth="4" opacity=".45" />
        <path d="M320 95h350l-20 27H300z" fill="var(--cp-surface)" stroke="var(--line)" strokeWidth="3" />
        <path className="factory-workshop__belt" d="M321 108h337" fill="none" stroke="var(--cp-accent)" strokeDasharray="2 12" strokeLinecap="round" strokeWidth="5" />
        <circle cx="326" cy="121" r="7" fill="var(--cp-surface)" stroke="var(--muted)" strokeWidth="3" />
        <circle cx="642" cy="121" r="7" fill="var(--cp-surface)" stroke="var(--muted)" strokeWidth="3" />
        <path d="M356 93V76h31v17m-23-17V63h15v13m26 17V70h33v23m-23-23v-9h13v9" fill="none" stroke="var(--cp-success)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" opacity=".75" />
        <path d="M482 92V72l15-12 15 12v20m-22-9h14m-7-10v20" fill="none" stroke="var(--cp-warning)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" opacity=".75" />
      </svg>

      <p className="factory-workshop__activity" role="status" data-activity={activity}>
        {activity === "unverified"
          ? "Activity is unverified. Recheck Actions before treating this project as idle."
          : activeJob
            ? <>Agent job reported by Actions{activeJob.currentSteps.length > 0 && <> · {activeJob.currentSteps.join(", ")}</>}</>
            : activeRuns.length
              ? "An Actions run is active, but no running agent job is reported."
              : "No active workflow reported by Actions."}
      </p>
      {activity === "reported" && <p className="factory-workshop__limitation">Specialist-by-specialist status is unavailable in the current telemetry.</p>}

      <ol className="factory-workshop__stations" aria-label="Configured agent stations">
        {project.policy.roles.map((role, index) => (
          <li className="factory-workshop__station" key={`${role.role}:${index}`}>
            <span className="factory-workshop__avatar" aria-hidden="true">{roleName(role.role).split(" ").map((word) => word[0]).join("").slice(0, 2)}</span>
            <span className="factory-workshop__role">{roleName(role.role)}</span>
            <span className="factory-workshop__model">{role.model}</span>
            <span className="factory-workshop__configured">Configured role</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default FactoryWorkshop;
