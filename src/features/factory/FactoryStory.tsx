import { useLayoutEffect } from "react";
import { factoryRepository, type PortfolioFlow } from "./factoryData";

type Change = {
  date: string;
  title: string;
  pr: number;
  origin: "Factory" | "Supervised";
  original?: number;
};

// Group a recovered draft and its supervised completion as one visitor outcome.
const chapters: { title: string; story: string; changes: Change[] }[] = [
  {
    title: "Finding a project",
    story: "Phone folders now explain my contribution and link to the source.",
    changes: [
      { date: "2026-12-28", pr: 253, origin: "Factory", title: "Keep Browse projects readable on hover" },
      { date: "2026-12-21", pr: 245, origin: "Factory", title: "Make the phone project guide readable in light mode" },
      { date: "2026-12-19", pr: 228, origin: "Factory", title: "Fit the search field on 320px screens" },
      { date: "2026-12-16", pr: 203, original: 192, origin: "Supervised", title: "Bring the first row of apps into view" },
      { date: "2026-12-16", pr: 197, origin: "Factory", title: "Explain what I built in Robot Vacuum" },
      { date: "2026-12-16", pr: 189, origin: "Supervised", title: "Show my contributions and GitHub links in phone folders" }
    ]
  },
  {
    title: "Keeping your place",
    story: "Press Enter in Sid Search and focus moves to the results.",
    changes: [
      { date: "2026-12-19", pr: 237, origin: "Supervised", title: "Stop desktop double-clicks reaching window controls" },
      { date: "2026-12-18", pr: 218, origin: "Supervised", title: "Preserve phone Back across embedded apps" },
      { date: "2026-12-16", pr: 205, origin: "Supervised", title: "Explain my arXiv role and keep retry focus visible" },
      { date: "2026-12-16", pr: 204, original: 200, origin: "Supervised", title: "Focus search results on Enter and improve phone suggestions" },
      { date: "2026-12-16", pr: 182, origin: "Supervised", title: "Move focus to in-page destinations" },
      { date: "2026-12-15", pr: 169, origin: "Factory", title: "Keep focus on the view switcher" },
      { date: "2026-12-14", pr: 167, origin: "Supervised", title: "Keep Robot Vacuum focus on refresh and retry" }
    ]
  },
  {
    title: "Showing what happened",
    story: "If the dashboard request fails, an explanation replaces the loading message.",
    changes: [
      { date: "2026-12-28", pr: 261, origin: "Supervised", title: "One-tap room navigation" },
      { date: "2026-12-20", pr: 238, origin: "Factory", title: "Use a local portrait when GitHub is unavailable" },
      { date: "2026-12-18", pr: 222, origin: "Factory", title: "Warn about blocked storage before editing a note" },
      { date: "2026-12-17", pr: 211, origin: "Factory", title: "Keep expired GPU reports visible as history" },
      { date: "2026-12-16", pr: 206, origin: "Supervised", title: "Keep rooms still while switching details" },
      { date: "2026-12-12", pr: 158, origin: "Factory", title: "Replace the loading message when the first request fails" }
    ]
  }
];

const improvements = chapters.flatMap(({ changes }) => changes);
const archived = new Set([131, 162, 166, 256, 263, ...improvements.flatMap(({ pr, original }) => original ? [pr, original] : [pr])]);
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function PortfolioHighlight({ deployments }: { deployments: PortfolioFlow["changes"] }) {
  const recent = deployments.find(({ number }) => number !== 263);
  const entry = improvements.find(({ pr }) => pr === recent?.number);
  return <div>
    <span className="live-label">Portfolio</span>
    <a href={`${factoryRepository}/pull/263`}>The three-floor building · #263</a>
    <p>Supervised · Merged Dec 30, 2026</p>
    {recent && <a href={`${factoryRepository}/pull/${recent.number}`}>
      {entry && `${entry.title} · `}Deployed · #{recent.number}{recent.deployedAt && ` · ${new Date(recent.deployedAt).toLocaleDateString()}`}
    </a>}
    <a href="#factory-story">Portfolio story · {improvements.length} improvements ↓</a>
  </div>;
}

export default function FactoryStory({ deployments }: { deployments: PortfolioFlow["changes"] }) {
  // Direct links can arrive before the first snapshot finishes loading the building.
  useLayoutEffect(() => {
    if (window.location.hash === "#factory-story") document.getElementById("factory-story")?.scrollIntoView();
  }, []);

  const additional = deployments.filter(({ number }) => !archived.has(number));
  return (
    <section className="factory-story" id="factory-story" aria-labelledby="factory-story-title">
      <h2 id="factory-story-title">What the factory shipped</h2>
      <p>From <a href={`${factoryRepository}/pull/131`}>supervised fixes</a> to <a href={`${factoryRepository}/pull/162`}>animated workers</a>,
        {" "}<a href={`${factoryRepository}/pull/166`}>automated delivery</a>, a <a href={`${factoryRepository}/pull/256`}>benchmark lab</a> and <a href={`${factoryRepository}/pull/263`}>this building</a>.</p>
      <div className="factory-chapters">
        {chapters.map(({ title, story, changes }) => (
          <article key={title}>
            <h3>{title}</h3>
            <p>{story}</p>
            <details>
              <summary aria-label={`${title}: ${changes.length} improvements`}>{changes.length} improvements</summary>
              <ul>
                {changes.map(({ date, pr, title, origin, original }) => (
                  <li key={pr}>
                    <a href={`${factoryRepository}/pull/${pr}`}>{title} · #{pr}</a>
                    <small><time dateTime={date}>{day.format(new Date(date))}</time> · {origin === "Factory" ? "Opened by the factory bot" : "Supervised"}
                      {original && <> · <a href={`${factoryRepository}/pull/${original}`}>Original #{original}</a></>}</small>
                  </li>
                ))}
              </ul>
            </details>
          </article>
        ))}
      </div>
      <a href={`${factoryRepository}/pulls?q=is%3Apr+is%3Amerged+label%3Asoftware-factory`}>Factory merges on GitHub ↗</a>
      {additional.length > 0 && <p>Other confirmed deployments in the last seven days: {additional.map(({ number, deployedAt }) =>
        <a key={number} href={`${factoryRepository}/pull/${number}`}>#{number}{deployedAt && ` · ${day.format(new Date(deployedAt))}`} </a>)}</p>}
    </section>
  );
}
