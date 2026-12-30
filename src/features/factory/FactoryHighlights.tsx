import { useEffect, useState } from "react";
import {
  contributionNames, factoryRepository, isResearchUpdate, researchUpdateUrl,
  type FactorySnapshot, type PortfolioFlow, type ResearchUpdate
} from "./factoryData";

export function useResearchUpdate(refreshAt: number | undefined, url = researchUpdateUrl) {
  const [update, setUpdate] = useState<ResearchUpdate | null>(null);
  useEffect(() => {
    if (refreshAt === undefined) {
      setUpdate(null);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Research update timed out.")), 10000);
    let disposed = false;
    async function load() {
      try {
        const response = await fetch(`${url}?minute=${Math.floor(Date.now() / 60000)}`, {
          credentials: "omit", signal: controller.signal
        });
        if (!response.ok) throw new Error(`Research update returned HTTP ${response.status}.`);
        const result: unknown = await response.json();
        if (!isResearchUpdate(result)) throw new Error("Invalid research update.");
        if (!disposed) setUpdate(result);
      } catch (error) {
        if (!disposed) {
          console.warn("Could not verify published research findings.", error);
          setUpdate(null);
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { disposed = true; controller.abort(); clearTimeout(timeout); };
  }, [refreshAt, url]);
  return update;
}

export default function FactoryHighlights({ snapshot, flow, unverified, update, calibration }: {
  snapshot: FactorySnapshot; flow?: PortfolioFlow; unverified: boolean; update: ResearchUpdate | null; calibration: ResearchUpdate | null;
}) {
  const contributions = unverified ? [] : snapshot.contributionWatches?.flatMap((watch) => {
    const last = snapshot.contributionProgress?.find((entry) => entry.id === watch.id)?.activity?.last;
    if (!last?.merged || (watch.id === "sentence-transformers" && last.number === 4792)) return [];
    return [<a key={watch.id} href={`https://github.com/${watch.repository}/pull/${last.number}`}>
      {contributionNames[watch.id]} #{last.number} · Merged
    </a>];
  });
  const deployed = unverified ? [] : flow?.changes.filter((change) => change.stage === "deployed" && change.smoke !== "failed") ?? [];
  return (
    <section className="factory-highlights" id="factory-highlights" aria-label="Factory highlights">
      <span className="live-label">Merged upstream · Dec 28, 2026</span>
      <h3>Better training pairs for search</h3>
      <p>My fix to the Sentence Transformers example keeps contradictions out of the positive training pairs.</p>
      <a href="https://github.com/huggingface/sentence-transformers/pull/4792">Sentence Transformers #4792 ↗</a>
      {contributions}
      <div>
        <span className="live-label">Portfolio</span>
        <a href={`${factoryRepository}/pull/253`}>Better contrast on the phone launcher · #253</a>
        <p>Factory-built · Merged Dec 28, 2026{deployed.some(({ number }) => number === 253) && " · Deployed"}</p>
        {deployed.filter(({ number }) => number !== 253).map(({ number }) =>
          <a key={number} href={`${factoryRepository}/pull/${number}`}>{number === 261 && "Room navigation · "}Deployed · #{number}</a>)}
        <a href={`${factoryRepository}/pulls?q=is%3Apr+is%3Amerged+label%3Asoftware-factory`}>All merged factory PRs ↗</a>
      </div>
      {snapshot.localResearch && <div>
        <span className="live-label">Looped Transformers{update && ` · ${update.date}`}</span>
        {update && <p>{update.experiment}</p>}
        <p>{update?.learning ?? "Published findings unavailable."}</p>
        <a href={`https://github.com/${snapshot.localResearch.repository}/blob/main/docs/log.md`}>Experiment log ↗</a>
      </div>}
      {snapshot.calibrationReport && <div>
        <span className="live-label">Fourteen Nights{calibration && ` · ${calibration.date} UTC`}</span>
        <p>{calibration?.learning ?? "Published scores unavailable."}</p>
        <a href={`https://github.com/${snapshot.calibrationReport}/tree/main/results`}>Matched games and charts ↗</a>
      </div>}
    </section>
  );
}
