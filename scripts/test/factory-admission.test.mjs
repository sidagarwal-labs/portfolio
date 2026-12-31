import assert from "node:assert/strict";
import { test } from "node:test";
import { decideFactoryAdmission, portfolioConflicts, portfolioRoute, verifyContract } from "../factory-quality-gate.mjs";
import { withContracts } from "../factory-orders.mjs";

const request = (overrides = {}) => ({ mode: "investigate", issue: "", publish: false, items: [], ...overrides });

test("incomplete queue evidence fails closed", () => {
  assert.equal(decideFactoryAdmission(request()).allow, true);
  const decision = decideFactoryAdmission(request({ items: [{ number: 138 }, { number: 140, pull_request: {} }] }));
  assert.equal(decision.allow, false);
  assert.deepEqual(decision.blockers, [138, 140]);
});

test("a ticket number is not approval and cannot select a PR", () => {
  assert.equal(decideFactoryAdmission(request({ issue: "138", items: [{ number: 138 }] })).allow, false);
  assert.equal(decideFactoryAdmission(request({ issue: "138", items: [{ number: 138 }, { number: 140 }] })).allow, false);
  assert.throws(() => decideFactoryAdmission(request({ issue: "138" })), /open software-factory issue/);
  assert.throws(() => decideFactoryAdmission(request({ issue: "138", items: [{ number: 138, pull_request: {} }] })), /open software-factory issue/);
  for (const issue of ["0", "-1", "138; echo unsafe", "9007199254740993"]) {
    assert.throws(() => decideFactoryAdmission(request({ issue })), /positive integer/);
  }
});

test("open product work stops discovery, not targeted work on unrelated contracts", () => {
  const issue = { number: 138, author_association: "OWNER", state: "open", user: { login: "sidagarwal-labs" },
    title: "Phone navigation", body: "Factory scope: writing", locked: false, comments: 0, assignees: [],
    labels: ["software-factory", "factory-ready", "enhancement"] };
  const held = { ...issue, number: 150, labels: [...issue.labels, "parked"], body: "Factory scope: robotics" };
  const supervised = { ...issue, number: 186, labels: ["software-factory", "enhancement"], body: "Migrate local telemetry" };
  assert.equal(portfolioRoute(supervised).state, "supervised");
  assert.equal(portfolioRoute(held).state, "held");
  assert.equal(portfolioRoute(issue).state, "ready");
  for (const change of [{ user: { login: "other" } }, { comments: 1 }, { locked: true },
    { body: "Factory scope: ../workflows" }, { body: "Factory scope: writing\nFactory scope: robotics" },
    { labels: [...issue.labels, "factory-design-approved"] }]) {
    assert.notEqual(portfolioRoute({ ...issue, ...change }).state, "ready");
  }
  const pr = { number: 155, state: "open", labels: ["software-factory"], pull_request: {}, contracts: ["robotics"] };
  const items = [supervised, held, pr, issue];
  assert.deepEqual(decideFactoryAdmission(request({ items })).blockers, [186, 155, 138]);
  assert.equal(decideFactoryAdmission(request({ items: [held] })).allow, true, "explicitly parked work is not an active backlog");
  assert.equal(decideFactoryAdmission(request({ items, issue: "138" })).allow, true);
  pr.contracts = ["writing"];
  assert.deepEqual(decideFactoryAdmission(request({ items, issue: "138" })).blockers, [155]);
  assert.throws(() => verifyContract(["src/features/robotics/a.tsx"], { scope: "writing" }), /contract/);
  assert.throws(() => verifyContract(["tests/e2e/robotics-a.spec.ts"], { scope: "writing" }), /contract/);
  assert.throws(() => verifyContract(["src/features/robotics/index.ts"], { exclude: ["robotics"] }), /contract/);
  verifyContract(["src/features/writing/a.tsx", "tests/e2e/writing-a.spec.ts"], { scope: "writing" });
});

test("a live-page order owns only the live feature and its new tests", () => {
  const order = { number: 270, author_association: "OWNER", state: "open", user: { login: "sidagarwal-labs" },
    title: "Launch customers", body: "Factory scope: live", locked: false, comments: 0, assignees: [],
    labels: ["software-factory", "factory-project:portfolio", "factory-ready", "enhancement"] };
  assert.deepEqual(portfolioRoute(order), { state: "ready", scope: "live" });
  verifyContract(["src/features/live/LaunchesPage.tsx", "tests/e2e/live-launch-customers.spec.ts"], { scope: "live" });
  assert.throws(() => verifyContract(["src/hooks/useSpaceXLaunch.ts"], { scope: "live" }), /contract/);
  assert.throws(() => verifyContract(["src/features/views/os/Signals.tsx"], { scope: "live" }), /contract/);
});

test("a pending phone folder change protects its Lab OS contract, not every view and phone test", async () => {
  const files = ["src/features/views/os/AppBody.tsx", "src/features/views/os/folder-manager.css",
    "tests/e2e/phone-folder-descriptions.spec.ts"];
  const github = { rest: { pulls: { listFiles() {} } }, paginate: () => files.map((filename) => ({ filename })) };
  const queue = await withContracts(github, [{ number: 189, pull_request: {}, state: "open", labels: ["software-factory"] }]);
  const bounds = portfolioConflicts(queue);
  verifyContract(["src/features/views/search/Search.tsx", "tests/e2e/phone-search.spec.ts"], bounds);
  verifyContract(["src/features/views/os/arxiv/Overview.tsx"], bounds);
  assert.throws(() => verifyContract(["src/features/views/os/FolderContents.tsx"], bounds), /contract/);
  assert.throws(() => verifyContract([files[2]], bounds), /contract/);
});

test("explicit role verification is backlog-independent but cannot publish or select product work", () => {
  assert.equal(decideFactoryAdmission(request({ mode: "verify-roles", items: [{ number: 138 }] })).allow, true);
  assert.throws(() => decideFactoryAdmission(request({ mode: "verify-roles", publish: true })), /cannot publish/);
  assert.throws(() => decideFactoryAdmission(request({ mode: "verify-roles", issue: "138" })), /cannot publish/);
  assert.throws(() => decideFactoryAdmission(request({ mode: "unknown" })), /Invalid/);
});

test("read-only website review preserves the repair backlog and cannot publish or target a fix", () => {
  const items = [{ number: 138 }, { number: 140, pull_request: {} }];
  assert.deepEqual(decideFactoryAdmission(request({ mode: "review", items })), { allow: true, mode: "review", issue: null, blockers: [] });
  assert.throws(() => decideFactoryAdmission(request({ mode: "review", publish: true, items })), /cannot publish/);
  assert.throws(() => decideFactoryAdmission(request({ mode: "review", issue: "138", items })), /cannot publish/);
  assert.equal(decideFactoryAdmission(request({ items })).allow, false);
});

test("approved design previews preserve the repair queue and cannot publish", () => {
  const items = [{ number: 138 }, { number: 142, labels: [{ name: "factory-design-approved" }] }];
  const preview = request({ mode: "design-preview", issue: "142", items });
  assert.deepEqual(decideFactoryAdmission(preview), { allow: true, mode: "design-preview", issue: 142, blockers: [] });
  assert.throws(() => decideFactoryAdmission({ ...preview, publish: true }), /cannot publish/);
  assert.equal(decideFactoryAdmission({ ...preview, mode: "investigate" }).allow, false);
  assert.equal(decideFactoryAdmission({ ...preview, items: [{ number: 142, labels: ["factory-design-approved"] }] }).allow, true);
});

test("design preview approval must belong to the selected open issue", () => {
  const mode = "design-preview";
  assert.throws(() => decideFactoryAdmission(request({ mode })), /explicit factory-design-approved/);
  assert.throws(() => decideFactoryAdmission(request({ mode, issue: "142", items: [{ number: 142 }] })), /explicit factory-design-approved/);
  assert.throws(() => decideFactoryAdmission(request({ mode, issue: "138", items: [{ number: 138 }, { number: 142, labels: ["factory-design-approved"] }] })), /explicit factory-design-approved/);
  assert.throws(() => decideFactoryAdmission(request({ mode, issue: "142" })), /open software-factory issue/);
  assert.throws(() => decideFactoryAdmission(request({ mode, issue: "142", items: [{ number: 142, pull_request: {}, labels: ["factory-design-approved"] }] })), /open software-factory issue/);
});
