import assert from "node:assert/strict";
import { test } from "node:test";
import * as reporter from "../factory-research.mjs";

test("the reporter reads the compact local endpoint and preserves checkpoint time", async (t) => {
  const now = new Date().toISOString();
  const time = new Date(Date.now() - 60_000).toISOString();
  const trial = { starting: false, steps: 40, validation_step: 20, history: [{ step: 20, time }] };
  const pipeline = { name: "campaign", updated: time, status: "running", active: [trial] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "http://127.0.0.1:8050/api/activity");
    assert.equal(options.redirect, "error");
    return Response.json({ now, pipelines: [pipeline] });
  });
  assert.deepEqual(await reporter.observe(), { phase: "training", reportedAt: time });
});

test("activity errors do not fall back to a full history request or invent a phase", async (t) => {
  const read = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(reporter.observe(), /HTTP 503/);
  assert.equal(read.mock.callCount(), 1);
});
