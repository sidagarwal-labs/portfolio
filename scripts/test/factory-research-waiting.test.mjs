import assert from "node:assert/strict";
import { test } from "node:test";
import * as research from "../factory-research.mjs";

const minute = 60_000;
const hour = 60 * minute;
const poll = Date.parse("2026-12-16T01:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const observed = iso(poll - 30_000);
const longAgo = iso(poll - 6 * hour);

const trial = (time) => ({ starting: false, validation_step: 100, steps: 500, history: [{ time, step: 100 }] });
const pipeline = (name, status, extra = {}) => ({ name, status, updated: longAgo, active: [], ...extra });
const idle = [pipeline("exp12", "done"), pipeline("exp13", "ended")];

// A synthetic local monitor snapshot. `campaign` is the optional campaign summary.
function state(pipelines, campaign, over = {}) {
  return {
    now: observed, pipelines, ...(campaign ? { campaign } : {}),
    gpu: "private-gpu", root: "/private/path", log: "private log line", ...over
  };
}
const signal = (s, at = poll) => research.researchSignal(s, at);
// Any of null, another phase, or a thrown error is acceptable for a negative case.
const phaseOf = (s, at = poll) => {
  try { return signal(s, at)?.phase ?? null; } catch { return "threw"; }
};

test("a healthy confirmed wait publishes a minimal waiting signal stamped with the observation time", () => {
  const waiting = pipeline("campaign", "waiting");
  const sample = state([...idle, waiting], { status: "waiting", reason: "private reason", device: "gpu0" });
  // Exactly two keys; reportedAt is the monitor observation, not the hours-old pipeline update or the poll time.
  assert.deepEqual(signal(sample), { phase: "waiting", reportedAt: observed });
  assert.deepEqual(Object.keys(signal(sample)).sort(), ["phase", "reportedAt"]);
  // A campaign pipeline on its own is still a confirmed wait; non-UTC offsets are normalized to ISO.
  const offset = "2026-12-15T20:59:30-04:00";
  assert.deepEqual(signal(state([waiting], { status: "waiting" }, { now: offset })), { phase: "waiting", reportedAt: observed });
  // Snapshot freshness boundary: just under two minutes old is accepted.
  const nearlyStale = poll - 119_000;
  assert.deepEqual(signal(state([...idle, waiting], { status: "waiting" }, { now: iso(nearlyStale) })),
    { phase: "waiting", reportedAt: iso(nearlyStale) });
});

test("a finished campaign publishes completed with the observation time", () => {
  const done = pipeline("campaign", "done");
  const sample = state([...idle, done], { status: "done", reason: "private", device: "gpu0" });
  assert.deepEqual(signal(sample), { phase: "completed", reportedAt: observed });
  assert.deepEqual(Object.keys(signal(sample)).sort(), ["phase", "reportedAt"]);
});

test("unconfirmed, contradictory or stale monitor evidence never yields waiting or completed", () => {
  const waiting = pipeline("campaign", "waiting");
  const done = pipeline("campaign", "done");
  const busy = trial(iso(poll - minute));
  const cases = {
    "legacy waiting pipeline without a campaign summary": state([...idle, waiting]),
    "campaign paused": state([...idle, waiting], { status: "paused" }),
    "campaign held": state([...idle, waiting], { status: "held" }),
    "campaign unknown status": state([...idle, waiting], { status: "mystery" }),
    "campaign summary waiting but pipeline running": state([...idle, pipeline("campaign", "running", { updated: iso(poll - minute) })], { status: "waiting" }),
    "campaign summary waiting but pipeline has active work": state([...idle, pipeline("campaign", "waiting", { active: [busy] })], { status: "waiting" }),
    "campaign summary waiting but another pipeline running": state([pipeline("exp12", "running", { updated: iso(poll - minute) }), pipeline("exp13", "done"), waiting], { status: "waiting" }),
    "campaign summary waiting but another pipeline also waiting": state([pipeline("exp12", "waiting"), pipeline("exp13", "done"), waiting], { status: "waiting" }),
    "campaign summary waiting but pipeline done": state([...idle, done], { status: "waiting" }),
    "campaign summary done but pipeline still waiting": state([...idle, waiting], { status: "done" }),
    "campaign summary done but pipeline has active work": state([...idle, pipeline("campaign", "done", { active: [busy] })], { status: "done" }),
    "campaign summary done but another pipeline running": state([pipeline("exp12", "running", { updated: iso(poll - minute) }), pipeline("exp13", "done"), done], { status: "done" }),
    "snapshot from the future": state([...idle, waiting], { status: "waiting" }, { now: iso(poll + minute) })
  };
  for (const [name, sample] of Object.entries(cases)) {
    assert.ok(!["waiting", "completed"].includes(phaseOf(sample)), `${name} must not publish waiting or completed`);
  }
  // Stale snapshots must still be rejected, including exactly two minutes old.
  for (const age of [3 * minute, 2 * minute]) {
    assert.throws(() => signal(state([...idle, waiting], { status: "waiting" }, { now: iso(poll - age) })), /stale|local dashboard/i,
      `snapshot ${age / minute} minutes old must be rejected`);
    assert.throws(() => signal(state([...idle, done], { status: "done" }, { now: iso(poll - age) })), /stale|local dashboard/i,
      `completed snapshot ${age / minute} minutes old must be rejected`);
  }
});

test("legacy stopped fallback and training timestamps are preserved", () => {
  const waiting = pipeline("campaign", "waiting");
  assert.deepEqual(signal(state([...idle, waiting])), { phase: "stopped", reportedAt: iso(poll) });
  const checkpoint = iso(poll - 90_000);
  const running = pipeline("exp12", "running", { updated: checkpoint, active: [trial(checkpoint)] });
  assert.deepEqual(signal(state([waiting, running])), { phase: "training", reportedAt: checkpoint });
  assert.deepEqual(signal(state([waiting, running]), poll + minute), { phase: "training", reportedAt: checkpoint });
});

test("publishing cadence: phase changes publish; live phases republish only after two newer minutes", () => {
  assert.equal(typeof research.shouldPublish, "function", "shouldPublish must be exported");
  const publish = research.shouldPublish;
  const base = poll - hour;
  const at = (phase, offset) => ({ phase, reportedAt: iso(base + offset) });
  assert.equal(publish(undefined, at("waiting", 0)), true);
  assert.equal(publish(at("training", 0), at("waiting", 0)), true);
  assert.equal(publish(at("waiting", 0), at("completed", 0)), true);
  assert.equal(publish(at("waiting", 0), at("stopped", 0)), true);
  for (const phase of ["waiting", "completed", "training", "experimenting"]) {
    assert.equal(publish(at(phase, 0), at(phase, 0)), false, `${phase}: same observation`);
    assert.equal(publish(at(phase, 0), at(phase, 119_000)), false, `${phase}: under two minutes`);
    assert.equal(publish(at(phase, 0), at(phase, 2 * minute)), true, `${phase}: exactly two minutes`);
    assert.equal(publish(at(phase, 0), at(phase, 10 * minute)), true, `${phase}: well over two minutes`);
    assert.equal(publish(at(phase, 10 * minute), at(phase, 0)), false, `${phase}: older observation`);
  }
  assert.equal(publish(at("stopped", 0), at("stopped", 0)), false);
  assert.equal(publish(at("stopped", 0), at("stopped", 10 * minute)), false, "stopped stays one-shot");
});
