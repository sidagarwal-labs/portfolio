import type { ContributionProgress, PortfolioFlow } from "./factoryData";

export type ShippedKind = "factory" | "supervised" | "upstream";
export type ShippedItem = { repository: string; number: number; title: string; mergedAt: string; kind: ShippedKind };
/** A site change row. Live extras have kind "deployed" and may lack a title. */
export type SiteChange = { repository: string; number: number; title?: string; mergedAt?: string; kind: "factory" | "supervised" | "deployed" };

export const siteRepository = "sidagarwal-labs/portfolio";
export const shippedVerifiedAt = "2026-12-28";
export const shippedVerifiedLabel = "Dec 28, 2026";
export const mergedFactoryPullsUrl = `https://github.com/${siteRepository}/pulls?q=is%3Apr+is%3Amerged+label%3Asoftware-factory`;

export const pullUrl = (repository: string, number: number) => `https://github.com/${repository}/pull/${number}`;

const site = (number: number, mergedAt: string, kind: "factory" | "supervised", title: string): ShippedItem =>
  ({ repository: siteRepository, number, title, mergedAt, kind });

const byNewest = (left: ShippedItem, right: ShippedItem) => Date.parse(right.mergedAt) - Date.parse(left.mergedAt);

// Curated from GitHub merged pull requests labelled software-factory; verified on shippedVerifiedAt.
const curated: ShippedItem[] = [
  site(261, "2026-12-28T09:17:13Z", "supervised", "Tour the workshop with a one-tap map, room missions and animated state cues"),
  site(253, "2026-12-28T03:24:26Z", "factory", "Phone home: \"Browse projects\" shortcut keeps Retro hover opaque and contrast-safe (replaces #249)"),
  site(245, "2026-12-21T05:12:05Z", "factory", "Phone home project guide with readable Light/Modern contrast (revises #240)"),
  site(238, "2026-12-20T06:03:41Z", "factory", "Show Sid's bundled avatar when the GitHub photo fails to load"),
  site(237, "2026-12-19T22:59:12Z", "supervised", "Keep desktop icon double-clicks out of window text and controls"),
  site(228, "2026-12-19T04:22:58Z", "factory", "Keep Sid Search's search box inside its header bar on 320px phones"),
  site(222, "2026-12-18T11:11:50Z", "factory", "Report blocked storage on the welcome note before the first edit"),
  site(218, "2026-12-18T00:04:27Z", "supervised", "Preserve phone Back across app and embedded history changes"),
  site(211, "2026-12-17T05:17:51Z", "factory", "Show the LLM research worker's last report after it expires"),
  site(206, "2026-12-16T18:57:03Z", "supervised", "Keep the room grid steady when switching Details"),
  site(205, "2026-12-16T17:26:48Z", "supervised", "Finish the arXiv role statement and keep keyboard retry focus visible"),
  site(200, "2026-12-16T17:11:37Z", "factory", "Move keyboard focus to Sid Search results after pressing Enter"),
  site(204, "2026-12-16T17:11:34Z", "supervised", "Finish Sid Search keyboard submission and phone suggestions"),
  site(192, "2026-12-16T16:41:41Z", "factory", "Show the first row of apps on short phone home screens"),
  site(203, "2026-12-16T16:41:39Z", "supervised", "Validate and finish the short-phone launcher improvement"),
  site(197, "2026-12-16T12:17:39Z", "factory", "Show what Sid built on the Robot Vacuum Status tab, with a navigable heading"),
  site(189, "2026-12-16T05:21:51Z", "supervised", "Show contribution details and GitHub destinations in phone folders"),
  site(182, "2026-12-16T02:41:19Z", "supervised", "Keep in-page keyboard focus in Journal and Lab OS \u2014 revalidate on the corrected checker"),
  site(169, "2026-12-15T18:28:57Z", "factory", "Keep keyboard focus on the view switcher after choosing a view"),
  site(158, "2026-12-12T22:17:20Z", "factory", "/factory: stop claiming \"Loading\" after the initial snapshot fetch fails"),
  {
    repository: "huggingface/sentence-transformers", number: 4792, mergedAt: "2026-12-28T09:55:51Z", kind: "upstream",
    title: "[fix] Use AllNLI entailment pairs in the SPLADE training example"
  }
];
export const shippedLedger: readonly ShippedItem[] = [...curated].sort(byNewest);

export const upstreamStory = "The Sentence Transformers room staged this fix and a regression check. Sid submitted it and a maintainer merged it.";

export const upstreamMerges = (): ShippedItem[] => shippedLedger.filter((item) => item.kind === "upstream");

/**
 * Curated site changes plus, for a verified snapshot only, deployed Portfolio changes the list lacks.
 * Newest first; extras without a date sort first because they are newer than the curated verification.
 */
export function siteChanges(changes: PortfolioFlow["changes"] | undefined, verified: boolean): SiteChange[] {
  const rows: SiteChange[] = shippedLedger.flatMap((item) => item.kind === "upstream" ? [] : [item as SiteChange]);
  if (verified) {
    const known = new Set(rows.map((row) => `${row.repository}#${row.number}`));
    for (const change of changes ?? []) {
      const key = `${siteRepository}#${change.number}`;
      if (change.stage !== "deployed" || known.has(key)) continue;
      known.add(key);
      rows.push({ repository: siteRepository, number: change.number, mergedAt: change.deployedAt, kind: "deployed" });
    }
  }
  const stamp = (row: SiteChange) => row.mergedAt ? Date.parse(row.mergedAt) : Number.POSITIVE_INFINITY;
  return rows.sort((left, right) => (stamp(right) === stamp(left) ? 0 : stamp(right) > stamp(left) ? 1 : -1));
}

export const formatShippedDate = (value: string) =>
  new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * Latest merged upstream pull request for a repository. The ledger always counts; the snapshot's
 * last closed pull request counts only when it is verified (progress is omitted otherwise).
 */
export function contributionOutcome(repository: string, progress: ContributionProgress | undefined, verified: boolean) {
  const numbers = shippedLedger.filter((item) => item.kind === "upstream" && item.repository === repository).map((item) => item.number);
  const last = verified ? progress?.activity?.last : undefined;
  if (last?.merged) numbers.push(last.number);
  if (!numbers.length) return null;
  const number = Math.max(...numbers);
  return { number, url: pullUrl(repository, number), text: `Merged upstream: #${number}`, label: `${repository}#${number}` };
}
