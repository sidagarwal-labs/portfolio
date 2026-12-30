import { useEffect, useState } from "react";
import { PortfolioHighlight } from "./FactoryStory";
import {
  contributionNames, isResearchUpdate, researchUpdateUrl,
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

export default function FactoryHighlights({ snapshot, deployments, unverified, update, calibration }: {
  snapshot: FactorySnapshot; deployments: PortfolioFlow["changes"]; unverified: boolean;
  update: ResearchUpdate | null; calibration: ResearchUpdate | null;
}) {
  const contributions = unverified ? [] : snapshot.contributionWatches?.flatMap((watch) => {
    const last = snapshot.contributionProgress?.find((entry) => entry.id === watch.id)?.activity?.last;
    if (!last?.merged || (watch.id === "sentence-transformers" && last.number === 4792)) return [];
    return [<a key={watch.id} href={`https://github.com/${watch.repository}/pull/${last.number}`}>
      {contributionNames[watch.id]} #{last.number} · Merged
    </a>];
  });
  return (
    <section className="factory-highlights" id="factory-highlights" aria-label="Factory highlights">
      <span className="live-label">Merged upstream · Dec 28, 2026</span>
      <h3>Better training pairs for search</h3>
      <p>I stopped the SPLADE example from treating contradictions as positive training pairs.</p>
      <a href="https://github.com/huggingface/sentence-transformers/pull/4792">Sentence Transformers #4792 ↗</a>
      {contributions}
      <PortfolioHighlight deployments={deployments} />
      {snapshot.localResearch && <div>
        <span className="live-label">Looped Transformers{update && ` · ${update.date}`}</span>
        <p>{update?.learning ?? "Published findings unavailable."}</p>
        {update && <details><summary>Experiment setup</summary><p>{update.experiment}</p></details>}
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
