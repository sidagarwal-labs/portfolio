import { factoryRepository } from "./factoryData";

const steps: [string, string][] = [
  ["Explore", "An agent reads the site or project and looks for something worth improving."],
  ["Write tests first", "When the coordinator assigns one, a separate agent writes the checks the fix must pass."],
  ["Build", "A builder makes the smallest change that passes those checks."],
  ["Independent review", "A reviewer who did not write the change checks it against the plan."],
  ["Checks and delivery", "Automated checks run, and only a passing change moves toward a merge."]
];

export default function FactoryHowItWorks({ roles }: { roles: string[] }) {
  return (
    <section className="factory-how" aria-labelledby="factory-how-title">
      <h2 id="factory-how-title">How the factory works</h2>
      <ol className="factory-how__steps">
        {steps.map(([name, text]) => <li key={name}><strong>{name}</strong><span>{text}</span></li>)}
      </ol>
      <p>The coordinator decides which roles each change needs, so not every change uses every step.</p>
      {roles.length > 0 && <p>Roles configured in the snapshot: {roles.join(", ")}.</p>}
      <p>Open-source rooms are staged: the factory prepares work for Sid and never submits upstream automatically.</p>
      <p><a href={`${factoryRepository}/blob/main/docs/software-factory.md`}>Operating guide</a></p>
    </section>
  );
}
