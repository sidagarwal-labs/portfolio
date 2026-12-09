import assert from "node:assert/strict";
import { test } from "node:test";
import { decideFactoryAdmission } from "../factory-quality-gate.mjs";

const request = (overrides = {}) => ({ mode: "investigate", issue: "", publish: false, items: [], ...overrides });

test("discovery pauses for any open factory work, including pull requests", () => {
  assert.equal(decideFactoryAdmission(request()).allow, true);
  const decision = decideFactoryAdmission(request({ items: [{ number: 138 }, { number: 140, pull_request: {} }] }));
  assert.equal(decision.allow, false);
  assert.deepEqual(decision.blockers, [138, 140]);
});

test("targeting one existing issue does not bypass other backlog items or accept a PR as an issue", () => {
  assert.equal(decideFactoryAdmission(request({ issue: "138", items: [{ number: 138 }] })).allow, true);
  assert.equal(decideFactoryAdmission(request({ issue: "138", items: [{ number: 138 }, { number: 140 }] })).allow, false);
  assert.throws(() => decideFactoryAdmission(request({ issue: "138" })), /open software-factory issue/);
  assert.throws(() => decideFactoryAdmission(request({ issue: "138", items: [{ number: 138, pull_request: {} }] })), /open software-factory issue/);
  for (const issue of ["0", "-1", "138; echo unsafe", "9007199254740993"]) {
    assert.throws(() => decideFactoryAdmission(request({ issue })), /positive integer/);
  }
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
