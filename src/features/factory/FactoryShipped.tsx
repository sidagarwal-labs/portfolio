import { ExternalLink, GitMerge } from "lucide-react";
import { formatShippedDate, mergedFactoryPullsUrl, pullUrl, shippedVerifiedLabel, upstreamMerges, upstreamStory, type SiteChange } from "./shippedLedger";

const badges: Record<SiteChange["kind"], string> = {
  factory: "Opened by the factory",
  supervised: "Finished with Sid",
  deployed: "Deployed"
};
const VISIBLE = 6;

function Row({ change }: { change: SiteChange }) {
  return (
    <li className="factory-shipped__row">
      {change.mergedAt ? <time dateTime={change.mergedAt}>{formatShippedDate(change.mergedAt)}</time> : <span aria-hidden="true" />}
      <a href={pullUrl(change.repository, change.number)}>{change.title ? `#${change.number} ${change.title}` : `Pull request #${change.number}`}</a>
      <span className="factory-shipped__badge" data-kind={change.kind}>{badges[change.kind]}</span>
    </li>
  );
}

export default function FactoryShipped({ changes }: { changes: SiteChange[] }) {
  const recent = changes.slice(0, VISIBLE);
  const earlier = changes.slice(VISIBLE);
  return (
    <section className="factory-shipped" aria-labelledby="factory-shipped">
      <h2 id="factory-shipped" tabIndex={-1}>Shipped work</h2>
      <p className="factory-shipped__intro">Every entry is a merged pull request. The factory opened some; others were finished with Sid.</p>
      {upstreamMerges().map((item) => (
        <article className="factory-shipped__feature" key={`${item.repository}#${item.number}`}>
          <p className="factory-shipped__kicker"><GitMerge size={15} aria-hidden="true" /> Merged upstream</p>
          <p className="factory-shipped__title">{item.title}</p>
          <p className="factory-shipped__meta">
            <a href={pullUrl(item.repository, item.number)}>{item.repository}#{item.number} <ExternalLink size={12} aria-hidden="true" /></a>
            {" · "}<time dateTime={item.mergedAt}>{formatShippedDate(item.mergedAt)}</time>
          </p>
          <p>{upstreamStory}</p>
        </article>
      ))}
      <ul className="factory-shipped__list">{recent.map((change) => <Row change={change} key={`${change.repository}#${change.number}`} />)}</ul>
      {earlier.length > 0 && <details className="factory-shipped__earlier">
        <summary>Earlier merged changes ({earlier.length})</summary>
        <ul className="factory-shipped__list">{earlier.map((change) => <Row change={change} key={`${change.repository}#${change.number}`} />)}</ul>
      </details>}
      <p className="factory-shipped__foot">
        Curated list, verified against GitHub on {shippedVerifiedLabel}.{" "}
        <a href={mergedFactoryPullsUrl}>All merged factory pull requests</a>
      </p>
    </section>
  );
}
