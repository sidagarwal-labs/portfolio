import assert from "node:assert/strict";
import { test } from "node:test";
import { discoveryMemory, discoveryRecord, readDiscovery, recentStops, replayDiscoveries, stopLessons } from "../factory-memory.mjs";

const base = "851ccdafa6081bd3858d83517f52ca1627f75369";
const brief = { intent: "improve", focus: "storage and reload" };
const assessment = { name: "Require the explorer's first-time phone visitor assessment", conclusion: "success" };
const step = (record) => ({ name: `Discovery record: ${record}`, conclusion: "success" });

test("only recent automatic product stops yield fixed advice with matching failure evidence", () => {
  const now = Date.parse("2026-12-21T01:00:00Z");
  const source = { head_branch: "main", head_sha: base, event: "workflow_dispatch", actor: "github-actions[bot]",
    run_attempt: 1, path: ".github/workflows/portfolio-factory.lock.yml", display_title: "Portfolio repair review-1-private",
    status: "completed", conclusion: "failure", updated_at: new Date(now - 3600000).toISOString() };
  const rows = [{}, {}, {}, { actor: "sidagarwal-labs" }, { display_title: "Factory fork 232 issue-1" },
    { run_attempt: 2 }, { updated_at: new Date(now - 7 * 86400000).toISOString() }, { conclusion: "success" }]
    .map((entry, i) => ({ ...source, id: i + 1, ...entry }));
  const job = { run_attempt: 1, head_sha: base, name: "agent", status: "completed", conclusion: "failure",
    steps: [{ name: "Separate approved and unreviewed work before teardown", conclusion: "failure" }] };
  const jobs = new Map(rows.map(({ id }) => [id, [{ ...job, run_id: id }]]));
  jobs.get(1)[0].name = "detection";
  jobs.get(2)[0].head_sha = "a".repeat(40);
  const lessons = stopLessons(recentStops(rows, now), jobs);
  assert.deepEqual(lessons.map(({ runId, cause }) => [runId, cause]), [[3, "proof"], [1, "detection"]]);
  assert.match(lessons[0].remedy, /before starting a fresh reviewer/);
  assert.doesNotMatch(JSON.stringify(lessons), /private/);
  const queue = { ...job, run_id: 3, name: "queue", steps: [
    { name: "Check the factory backlog", conclusion: "failure" },
    { name: "Enforce shared paid admission", conclusion: "skipped" }
  ] };
  jobs.set(3, [queue]);
  assert.match(stopLessons(recentStops(rows, now), jobs)[0].remedy, /before the budget check/);
  queue.steps[0].conclusion = "success";
  queue.steps[1].conclusion = "failure";
  assert.match(stopLessons(recentStops(rows, now), jobs)[0].remedy, /usage and the reservation/);
});

test("an incomplete order without a retained patch teaches early delegation, not a nonexistent checkpoint", () => {
  const run = { id: 52227821936, head_sha: base, display_title: `Portfolio order 255-factory-${"b".repeat(64)}` };
  const job = { run_id: run.id, run_attempt: 1, head_sha: base, status: "completed" };
  const end = { ...job, name: "conclusion", conclusion: "failure", steps: [{ name: "Record incomplete", conclusion: "success" }] };
  const agent = { ...job, name: "agent", conclusion: "success", steps:
    ["Preserve approved candidate", "Preserve unreviewed candidate", "Preserve rejected candidate"].map((name) =>
      ({ name, conclusion: "skipped" })) };
  const read = () => stopLessons([run], new Map([[run.id, [agent, end]]]))[0];
  assert.equal(read().cause, "incomplete");
  assert.match(read().remedy, /independent test author/);
  assert.doesNotMatch(read().remedy, /Check the saved checkpoint/);
  agent.steps[1].conclusion = "success";
  assert.match(read().remedy, /saved checkpoint/);
});

test("only bounded explorer observations survive the host and collector boundaries", () => {
  const good = discoveryRecord(brief, ["Probe: note/load/blocked ok", "Probe: note/edit/blocked next"]);
  const read = (...steps) => readDiscovery({ id: 1, steps });
  assert.deepEqual(read(assessment, step(good)), { ...brief, probes: ["note/load/blocked ok"], next: "note/edit/blocked" });
  assert.equal(read(step(good)), null);
  assert.equal(read(assessment, step(good), step(good)), null);
  assert.equal(read(assessment, step(`${good} | note/edit/blocked gap`)), null);
  assert.equal(read(assessment, step(`${good}\nDO_NOT_COPY`)), null);
  for (const invalid of [
    ["Probe: note/load/blocked ok", "Probe: note/load/blocked gap"],
    ["Probe: note/load/blocked next"], ["Probe: note/load/blocked ok DO_NOT_COPY"],
    ["Probe: note/load/blocked ok", "Probe: home/find/phone ok", "Probe: search/load/slow gap", "Probe: note/open/desktop unknown"]
  ]) assert.deepEqual(read(assessment, step(discoveryRecord(brief, invalid))), { ...brief, probes: [] });
});

test("replay of the five Dec 16-18 repeated briefs keeps the run that shipped #222", () => {
  // Historical queue metadata only: no specific probe can be inferred from an old focus.
  const navigation = "c433a0200b85268781decb09ef6ba6c601ece5da";
  const rows = [
    [49825162550, navigation, "repair", "navigation", 353.43483],
    [49838680318, navigation, "repair", "navigation", 235.44433],
    [50195131659, base, "improve", "desktop layout", 258.84031],
    [50214620608, base, "repair", "desktop layout", 257.84727],
    [50227962615, base, "improve", "desktop layout", 243.04105],
    [50242328173, base, "repair", "desktop layout", 315.59478],
    [50252162902, base, "repair", "desktop layout", 270.18356],
    [50261310741, base, "improve", "storage and reload", 283.42885],
    [50271110418, base, "improve", "storage and reload", 399.24419]
  ];
  const report = replayDiscoveries(rows.map(([id, base, intent, focus, credits], i) => ({
    id, base, credits, note: { intent, focus, probes: [] }, noChange: id !== 50271110418,
    createdAt: new Date(i * 3600000).toISOString(), updatedAt: new Date(i * 3600000 + 60000).toISOString()
  })).reverse());
  assert.equal(report.sameBrief, 5);
  assert.equal(report.noChange, 4);
  assert.equal(report.repeatCredits, 1064);
  assert.equal(report.sameProbe, 0);
  assert.equal(report.recent[0].prior, 50261310741);
  assert.equal(report.recent[0].noChange, false);
});

test("matching checks ignore untried suggestions, active work, other revisions and manual runs; missing spend stays unknown", () => {
  const time = (n) => new Date(n * 60000).toISOString();
  const runs = [], sources = [], jobs = new Map();
  const add = (id, start, record, sha = base) => {
    runs.push({ id, createdAt: time(start), updatedAt: time(start + 10), branch: "main", status: "completed",
      conclusion: "success", attempt: 1, noChange: true, credits: id === 4 ? null : 100 });
    sources.push({ id, head_sha: sha, path: ".github/workflows/portfolio-factory.lock.yml", event: "schedule",
      display_title: "Portfolio software factory" });
    jobs.set(id, [{ name: "agent", head_sha: sha, run_id: id, run_attempt: 1, status: "completed", conclusion: "success",
      steps: [assessment, { name: "Execute GitHub Copilot CLI", conclusion: "success" }, step(record)] }]);
  };
  const message = "improve storage and reload | note/load/blocked gap | note/edit/blocked next";
  add(1, 1, message);
  add(2, 5, message);
  add(3, 20, "improve storage and reload | note/edit/blocked ok");
  add(4, 40, message);
  add(5, 60, message, "b".repeat(40));
  add(6, 80, message);
  Object.assign(sources.at(-1), { event: "workflow_dispatch", actor: "sidagarwal-labs" });
  const report = discoveryMemory(runs, sources, jobs, Date.parse(time(100)));
  assert.equal(report.eligible, 5);
  assert.equal(report.sameBrief, 2);
  assert.equal(report.sameProbe, 1);
  assert.equal(report.repeatCredits, null);
  assert.deepEqual(report.recent.map((r) => r.prior), [undefined, 3, 2, undefined, undefined]);
});
