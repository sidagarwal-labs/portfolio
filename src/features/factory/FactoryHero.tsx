import type { ReactNode } from "react";
import { Activity, Hourglass, Moon, RefreshCw, TriangleAlert } from "lucide-react";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import { shippedVerifiedLabel } from "./shippedLedger";

export type HeroState = "quiet" | "running" | "unverified" | "checking";

type Props = {
  state: HeroState;
  running: number;
  waiting: number;
  shipped: number;
  upstream: number;
  /** Room count; null before a snapshot loads, which omits the figure. */
  rooms: number | null;
  loading: boolean;
  refreshLabel: string;
  onRefresh: () => void;
};

const icons: Record<HeroState, ReactNode> = {
  quiet: <Moon size={16} aria-hidden="true" />,
  running: <Activity size={16} aria-hidden="true" />,
  unverified: <TriangleAlert size={16} aria-hidden="true" />,
  checking: <Hourglass size={16} aria-hidden="true" />
};

const details: Partial<Record<HeroState, string>> = {
  quiet: "No hosted runs are active. Local research and open pull requests are shown in the rooms. This reflects the latest snapshot, not a live heartbeat.",
  unverified: "Check GitHub Actions for what is running."
};

/** Scrolls this document to a section heading and moves focus to it. window.scrollTo keeps an embedding Lab OS page still, which scrollIntoView would not. */
function useGoTo() {
  const reduced = usePrefersReducedMotion();
  return (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - margin), behavior: reduced ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
  };
}

export default function FactoryHero({ state, running, waiting, shipped, upstream, rooms, loading, refreshLabel, onRefresh }: Props) {
  const goTo = useGoTo();
  const status = state === "quiet" ? "Quiet right now"
    : state === "running" ? [running > 0 && `${running} running`, waiting > 0 && `${waiting} waiting`].filter(Boolean).join(", ")
    : state === "unverified" ? "Status unverified" : "Checking status";
  return (
    <section className="factory-hero" aria-label="Factory status" data-state={state}>
      <div className="factory-hero__status">
        <span className="factory-hero__chip" data-state={state}>{icons[state]}<span>{status}</span></span>
        {details[state] && <p className="factory-hero__detail">{details[state]}</p>}
      </div>
      <dl className="factory-hero__figures">
        <div><dt>Merged into this site</dt><dd>{shipped}</dd></div>
        <div><dt>Merged upstream</dt><dd>{upstream}</dd></div>
        {rooms !== null && <div><dt>Rooms</dt><dd>{rooms}</dd></div>}
      </dl>
      <p className="factory-hero__note">Counts from the shipped list below. Curated entries were verified against GitHub on {shippedVerifiedLabel}.</p>
      <div className="factory-hero__actions">
        <button type="button" className="factory-hero__primary" onClick={() => goTo("factory-shipped")}>See what shipped</button>
        <button type="button" onClick={() => goTo("factory-projects-title")}>Tour the rooms</button>
        <button type="button" onClick={onRefresh} disabled={loading} aria-label={refreshLabel} title={refreshLabel}>
          <RefreshCw size={15} aria-hidden="true" /> <span>{refreshLabel}</span>
        </button>
      </div>
    </section>
  );
}
