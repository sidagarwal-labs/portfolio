export const topics = [
  ["keyboard and focus", /\b(keyboard|focus|tab|escape)\b/i],
  ["navigation", /\b(nav|navigation|link|back|history|route)\b/i],
  ["mobile layout", /\b(mobile|phone|narrow|overflow|touch)\b/i],
  ["desktop layout", /\b(desktop|window|resize|layout)\b/i],
  ["storage and reload", /\b(storage|persist|reload|restore|settings)\b/i],
  ["loading and error states", /\b(load\w*|failure|error|unavailable|offline)\b/i]
];

const remedies = {
  admission: "Recheck complete usage and the reservation. Do not replay paid work.",
  setup: "Reproduce the install or browser failure on the unchanged baseline before editing the product.",
  proof: "Count carried files. Finish the required impact assessment before starting a fresh reviewer on the final digest.",
  reassessment: "Inspect the independent verdict. Do not retry the same reassessment or treat it as approval.",
  execution: "Check the last completed step and retained work. Reserve time for review and a terminal result.",
  detection: "Inspect the detector verdict separately from product CI. Missing evidence is not approval.",
  publication: "Verify the exact publication receipt and revision before proposing any replacement.",
  incomplete: "Check the saved checkpoint and remaining verification. An unfinished run is not a no-change result."
};

export function recentStops(metadata, now = Date.now()) {
  return metadata.filter((run) => run.head_branch === "main" && run.run_attempt === 1 && run.status === "completed" &&
    ["failure", "cancelled", "timed_out"].includes(run.conclusion) && /^[a-f0-9]{40}$/.test(run.head_sha) &&
    run.path === ".github/workflows/portfolio-factory.lock.yml" && Number.isSafeInteger(run.id) && run.id > 0 &&
    (run.event === "schedule" || (run.event === "workflow_dispatch" && run.actor === "github-actions[bot]")) &&
    (run.display_title === "Portfolio software factory" || /^Portfolio (repair|order|reassess) /.test(run.display_title)) &&
    Date.parse(run.updated_at) <= now && Date.parse(run.updated_at) > now - 7 * 86400000)
    .sort((a, b) => b.id - a.id).slice(0, 12);
}

// Job/step names select fixed advice. Neither logs nor the public dashboard
// supply instructions, verdicts or permission to retry a failed assignment.
export function stopLessons(stops, jobsByRun) {
  const lessons = [];
  for (const run of stops) {
    const jobs = (jobsByRun.get(run.id) ?? []).filter((job) => job.run_id === run.id && job.head_sha === run.head_sha &&
      job.run_attempt === 1 && job.status === "completed");
    const failed = (name) => jobs.find((job) => job.name === name && ["failure", "cancelled", "timed_out"].includes(job.conclusion));
    const agent = failed("agent");
    const at = (name) => agent?.steps?.some((step) => step.name === name && step.conclusion === "failure");
    const queue = failed("queue");
    const cause = queue ? "admission" : failed("detection") ? "detection"
      : at("Separate approved and unreviewed work before teardown") ? "proof"
      : at("Verify ordered read-only review") ? "reassessment"
      : at("Install locked dependencies") || at("Install the test suite's Chromium") ? "setup"
      : agent ? "execution" : failed("safe_outputs") ? "publication" : failed("conclusion") ? "incomplete" : null;
    if (!cause) continue;
    const preparation = queue?.steps?.some((s) => s.name === "Check the factory backlog" && s.conclusion === "failure") &&
      queue.steps.some((s) => s.name === "Enforce shared paid admission" && s.conclusion === "skipped");
    const writer = jobs.find((job) => job.name === "agent" && job.conclusion === "success");
    const noPatch = cause === "incomplete" && run.display_title.startsWith("Portfolio order ") &&
      failed("conclusion").steps?.some((s) => s.name === "Record incomplete" && s.conclusion === "success") &&
      ["Preserve approved candidate", "Preserve unreviewed candidate", "Preserve rejected candidate"]
        .every((name) => writer?.steps?.some((s) => s.name === name && s.conclusion === "skipped"));
    let remedy = remedies[cause];
    if (preparation) remedy = "Backlog preparation failed before the budget check. Inspect the queue evidence and original assignment. Do not replay paid work.";
    if (noPatch) remedy = "No integrated checkpoint. Start the independent test author immediately after workspace setup. Reserve time for red/green checks and review. Only the queue can authorize a handoff.";
    lessons.push({ runId: run.id, cause, remedy });
  }
  return lessons;
}

// A successful host step is an index into the run, not proof of the explorer's claim.
const prefix = "Discovery record: ";
const surface = "home|projects|project|window|folder|note|search|article|factory|settings|menu|image|profile";
const action = "find|read|open|close|back|focus|edit|save|restore|resize|follow|select|drag|load|reload";
const condition = "phone|narrow|desktop|keyboard|touch|blocked|offline|slow|empty|error|overlap|repeat";
const probe = new RegExp(`^(${surface})/(${action})/(${condition}) (ok|gap|unknown|next)$`);

function parseRecord(text) {
  if (typeof text !== "string" || text.length > 220 || /[\r\n]/.test(text)) return null;
  const [brief, ...probes] = text.split(" | ");
  const [, intent, focus] = /^(improve|repair) (.+)$/.exec(brief) ?? [];
  if (!topics.some(([name]) => name === focus) || probes.length > 4 || probes.some((p) => !probe.test(p))) return null;
  const next = probes.filter((p) => p.endsWith(" next"));
  const observed = probes.filter((p) => !p.endsWith(" next"));
  if (next.length > 1 || observed.length > 3 || (next.length && !observed.length) ||
      new Set(probes.map((p) => p.split(" ")[0])).size !== probes.length) return null;
  return { intent, focus, probes: observed, ...(next.length && { next: next[0].split(" ")[0] }) };
}

export function discoveryRecord({ intent, focus }, lines) {
  const brief = `${intent} ${focus}`;
  if (!topics.some(([name]) => name === focus) || !["improve", "repair"].includes(intent)) {
    console.warn("::warning::Unknown discovery brief. Skipping the observation.");
    return null;
  }
  const text = [brief, ...lines.map((line) => line.slice("Probe:".length).trim())].join(" | ");
  if (lines.length && parseRecord(text)) return text;
  console.warn("::warning::Missing or invalid explorer probes. Recording brief coverage only.");
  return brief;
}

export function readDiscovery(agent) {
  const steps = agent?.steps ?? [];
  const records = steps.filter((step) => step.name.startsWith(prefix) && step.conclusion === "success");
  if (!records.length) return null;
  const result = records.length === 1 && steps.some((step) =>
    step.name === "Require the explorer's first-time phone visitor assessment" && step.conclusion === "success") &&
    parseRecord(records[0].name.slice(prefix.length));
  if (!result) console.warn(`Ignoring invalid discovery evidence for job ${agent.id}.`);
  return result || null;
}

// Replay decisions using only no-change results already finished when a run began.
// A second look at the same brief can ship a real fix, so this never filters work.
export function replayDiscoveries(samples) {
  const previous = [];
  const recent = [];
  let tagged = 0, sameBrief = 0, sameProbe = 0, noChange = 0, repeatCredits = 0;
  for (const sample of [...samples].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    const { id, base, note, credits } = sample;
    if (!note) continue;
    const { intent, focus, probes, next } = note;
    const prior = previous.filter((p) => p.base === base && Date.parse(p.updatedAt) < Date.parse(sample.createdAt));
    const match = prior.findLast((p) => p.note.intent === intent && p.note.focus === focus);
    if (probes.length) tagged++;
    if (prior.some((p) => p.note.probes.some((old) =>
      probes.some((current) => current.split(" ")[0] === old.split(" ")[0])))) sameProbe++;
    if (match) {
      sameBrief++;
      if (sample.noChange) {
        noChange++;
        repeatCredits = Number.isFinite(credits) && Number.isFinite(repeatCredits) ? repeatCredits + credits : null;
      }
    }
    recent.push({ id, base, intent, focus, probes, ...(next && { next }), noChange: !!sample.noChange,
      ...(match && { prior: match.id }) });
    if (sample.noChange) previous.push(sample);
  }
  return { eligible: samples.length, recorded: recent.length, tagged, sameBrief, sameProbe, noChange,
    repeatCredits: repeatCredits === null ? null : Math.round(repeatCredits), recent: recent.slice(-24).reverse() };
}

export function discoveryMemory(runs, metadata, jobsByRun, now = Date.now()) {
  const sources = new Map(metadata.map((run) => [run.id, run]));
  const samples = [];
  for (const run of runs) {
    const source = sources.get(run.id);
    if (run.branch !== "main" || run.status !== "completed" || run.conclusion !== "success" || run.attempt !== 1 ||
        Date.parse(run.createdAt) < now - 7 * 86400000 || source?.display_title !== "Portfolio software factory" ||
        source.path !== ".github/workflows/portfolio-factory.lock.yml" || !/^[a-f0-9]{40}$/.test(source.head_sha) ||
        !(source.event === "schedule" || (source.event === "workflow_dispatch" && source.actor === "github-actions[bot]"))) continue;
    const agents = jobsByRun.get(run.id)?.filter((job) => job.name === "agent") ?? [];
    const [agent] = agents;
    if (agents.length !== 1 || agent.run_id !== run.id || agent.run_attempt !== 1 || agent.head_sha !== source.head_sha ||
        agent.status !== "completed" || agent.conclusion !== "success" ||
        !agent.steps.some((step) => step.name === "Execute GitHub Copilot CLI" && step.conclusion === "success")) continue;
    samples.push({ ...run, base: source.head_sha, note: readDiscovery(agent) });
  }
  return replayDiscoveries(samples);
}
