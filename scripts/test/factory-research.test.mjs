import assert from "node:assert/strict";
import { test } from "node:test";
import { projectCatalog, projectItems, selectPilot, sharedSnapshot, validateProjects } from "../factory-projects.mjs";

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
