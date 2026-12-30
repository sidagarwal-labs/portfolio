import assert from "node:assert/strict";
import { test } from "node:test";
import { projectCatalog, projectItems, selectPilot, sharedSnapshot, validateProjects } from "../factory-projects.mjs";
import { researchSignal } from "../factory-research.mjs";

const catalog = await projectCatalog();
const owner = "sidagarwal-labs";
const item = {
  number: 177, state: "open", locked: false, user: { login: owner }, author_association: "OWNER",
  labels: [{ name: "software-factory" }, { name: "factory-project:looped-compute-budget" }]
};

function snapshot(items, recurring = true) {
  const snapshots = catalog.projects.map(() => ({
    policy: { recurring, dailyLimit: catalog.dailyLimit }, budget: { complete: true }, runs: [], backlog: []
  }));
  return sharedSnapshot({ catalog, snapshots, items });
}

test("the local GPU order is distinct from paid workflows, repairs and fork pilots", () => {
  const enabled = snapshot([{ ...item, body: "never export text", title: "not a command" }]);
  assert.deepEqual(enabled.localResearch, {
    id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true
  });
  assert.deepEqual(enabled.budget, snapshot([]).budget);
  assert.deepEqual(enabled.projects.map((p) => p.id), ["portfolio", "reticle", "mcp-typescript-sdk"]);
  assert.deepEqual(projectItems([item], "portfolio"), []);
  assert.throws(() => selectPilot({ catalog, projectId: "looped-compute-budget", issue: "177", items: [item] }), /not allowlisted/);
  for (const change of [{ repository: "someone/other" }, { id: "portfolio" }, { ticket: 170 }]) {
    assert.throws(() => validateProjects({ ...catalog, localResearch: { ...catalog.localResearch, ...change } }), /local research/);
  }
});

test("the calibration report is a fixed public source, never a worker or GPU order", () => {
  const before = snapshot([item]);
  assert.equal(before.calibrationReport, "sidagarwal-labs/fourteen-nights");
  assert.equal(snapshot([], false).calibrationReport, before.calibrationReport);
  assert.equal(before.projects.some((p) => p.repository === before.calibrationReport), false);
  assert.throws(() => validateProjects({ ...catalog, calibrationReport: "someone/other" }), /calibration report/);
  assert.throws(() => selectPilot({ catalog, projectId: "fourteen-nights", issue: "177", items: [item] }), /not allowlisted/);
});

test("local work is held on disable, closure, untrusted ownership, PRs or ambiguous labels", () => {
  assert.equal(snapshot([item], false).localResearch.enabled, false);
  assert.equal(snapshot([]).localResearch.enabled, false);
  for (const change of [
    { state: "closed" }, { locked: true }, { number: 176 }, { pull_request: {} },
    { user: { login: "other" } }, { author_association: "NONE" },
    { labels: item.labels.slice(1) }, { labels: [...item.labels, { name: "hold" }] },
    { labels: [...item.labels, { name: "factory-project:portfolio" }] }
  ]) assert.equal(snapshot([{ ...item, ...change }]).localResearch.enabled, false);
});

test("registered local pipelines report only a recent observed phase and timestamp, never a waiting supervisor or device data", () => {
  const now = Date.parse("2026-12-16T01:00:00Z");
  const stamp = new Date(now - 60_000).toISOString();
  const trial = { starting: false, validation_step: 100, steps: 500, history: [{ time: stamp, step: 100 }] };
  const pipeline = { name: "exp12", status: "running", updated: stamp, active: [trial] };
  const sample = (...pipelines) => researchSignal({ now: new Date(now).toISOString(), pipelines, gpu: "private", root: "private" }, now);
  const waiting = { ...pipeline, name: "campaign", status: "waiting", active: [] };
  assert.deepEqual(sample(waiting, pipeline), { phase: "training", reportedAt: stamp });
  assert.deepEqual(sample({ ...pipeline, active: [] }), { phase: "experimenting", reportedAt: stamp });
  assert.equal(sample(waiting, { ...pipeline, status: "done" }).phase, "stopped");
  assert.equal(sample({ ...pipeline, updated: new Date(now - 9 * 60_000).toISOString() }), null);
  assert.equal(sample({ ...pipeline, name: "other" }), null);
  assert.equal(sample({ ...pipeline, updated: new Date(now + 60_000).toISOString() }), null);
  assert.throws(() => researchSignal({ now: stamp, pipelines: null }, now), /local dashboard/);
});
