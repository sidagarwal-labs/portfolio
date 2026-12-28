const minute = 60_000;
const day = 1440 * minute;
const phases = ["inference", "deployment", "ci", "preparation", "decision", "blocked", "review", "capacity"];
const positive = (id) => Number.isSafeInteger(id) && id > 0;
const iso = (ms) => new Date(ms).toISOString();
const percentage = (n, total) => total ? Math.round(n * 10000 / total) / 100 : null;

// This function can propose work, never approve a merge, execute a check or
// infer permission from a previous observation.
export function nextDecision(facts, now) {
  const decision = (action, actor, reason, eligibleAt = null) => ({ action, actor, reason, eligibleAt });
  const inspect = (reason) => decision("inspect", "owner", reason);
  if (facts.incident) return facts.restoredAt ? decision("done", "none", "restored") : inspect("incident");
  if (facts.deployed) return decision("done", "none", "deployed");
  if (facts.noChange) return decision("done", "none", "no-change");
  if (facts.held) return inspect("hold");
  if (facts.deadline != null && !Number.isFinite(Date.parse(facts.deadline))) return inspect("unverified");
  if (facts.deadline != null && Date.parse(facts.deadline) <= now) return inspect("expired");
  if (!facts.verified || facts.ambiguous) return inspect("unverified");
  if (facts.running) return decision("wait", "worker", "running");
  if (facts.testing) return decision("wait", "ci", "testing");
  if (facts.failed) return inspect("failed");
  if (facts.reviewFailed) return inspect("review-unavailable");
  if (facts.approval) return inspect("approval");
  if (facts.revalidate) return decision("revalidate", "controller", "ready", iso(now));
  if (facts.review) return decision("wait", "reviewer", "review");
  if (facts.spent) return inspect("spent");
  if (!facts.repair && !facts.order) return inspect("unverified");
  if (!facts.funded) return decision("wait", "controller", "budget", facts.budgetAt ?? null);
  if (facts.conflict) return decision("wait", "controller", "conflict");
  if (facts.slotAt > now) return decision("wait", "controller", "slot", iso(facts.slotAt));
  if (facts.busy) return decision("wait", "controller", "capacity");
  return decision(facts.repair ? "repair" : "build", "controller", "eligible", iso(now));
}

// One owner of each elapsed interval. Parallel CI jobs and overlapping
// attempts never add more than wall time. Gaps are not reviewer latency.
export function phaseTimes(start, end, spans) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error("Invalid case clock.");
  const measured = spans.filter(([phase, a, b]) => phases.includes(phase) && Number.isFinite(a) &&
    Number.isFinite(b) && a < b && b > start && a < end);
  const points = [...new Set([start, end, ...measured.flatMap(([, a, b]) => [Math.max(start, a), Math.min(end, b)])])]
    .sort((a, b) => a - b);
  const seconds = Object.fromEntries([...phases, "unknown"].map((phase) => [phase, 0]));
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i];
    const phase = phases.find((name) => measured.some(([p, a, b]) => p === name && a <= from && b >= to));
    seconds[phase ?? "unknown"] += Math.floor((to - start) / 1000) - Math.floor((from - start) / 1000);
  }
  return seconds;
}

export function observeCase(facts, previous, now) {
  const step = nextDecision(facts, now);
  const previousAt = Date.parse(previous?.asOf);
  const same = previous?.id === facts.id && previous.reason === step.reason && previous.run === (facts.run ?? null) &&
    previous.item === (facts.item ?? null) && previousAt <= now && Date.parse(previous.since) <= previousAt;
  const since = same ? iso(Date.parse(previous.since)) : iso(now);
  const deadline = facts.deadline ?? null;
  const urgent = step.action !== "done" && deadline !== null && Date.parse(deadline) - now <= day;
  const stalled = step.action !== "done" && now - Date.parse(since) >= 120 * minute;
  const alert = step.action === "inspect" || urgent || stalled;
  const admission = Date.parse(facts.admittedAt);
  const stop = Date.parse(facts.deployedAt ?? facts.finishedAt);
  const end = Number.isFinite(stop) ? Math.min(stop, now) : now;
  const measured = Number.isFinite(admission) && admission <= end;
  const clock = measured ? phaseTimes(admission, end, facts.spans) : null;
  const observable = same && now - previousAt <= 30 * minute;
  const delay = step.reason === "capacity" && observable ? Math.floor((now - previousAt) / 1000) : 0;
  const priorDelay = previous?.id === facts.id && previousAt <= now && positive(previous.capacitySeconds)
    ? previous.capacitySeconds : 0;
  const capacitySeconds = priorDelay + delay;
  return {
    id: facts.id, root: facts.root ?? null, item: facts.item ?? null, run: facts.run ?? null,
    attempts: facts.attempts, scope: facts.scope, asOf: iso(now), since, deadline, ...step,
    alert, urgent, capacitySeconds, clock,
    admittedAt: measured ? iso(admission) : null, deployedAt: facts.deployedAt ?? null,
    manual: facts.manual, receipts: facts.receipts, attribution: facts.attribution, rejected: facts.rejected === true,
    recovered: facts.recovered === true, incident: facts.incident === true,
    ...(facts.handoff && { handoff: facts.handoff }),
    ...(facts.incidentRuns?.length && { incidentRuns: facts.incidentRuns }),
    legacyAction: facts.legacy ?? null,
    comparison: facts.legacy == null ? "unknown" : facts.legacy === step.action ? "match" : "difference"
  };
}

export function caseMetrics(cases, now) {
  const admitted = cases.filter((row) => row.admittedAt !== null);
  const mature = admitted.filter((row) => now - Date.parse(row.admittedAt) >= day);
  const delivered = admitted.filter((row) => row.deployedAt !== null);
  const judged = mature.filter((row) => row.attribution !== "unknown");
  const unattended = judged.filter((row) => row.attribution === "service" && row.deployedAt && !row.incident &&
    Date.parse(row.deployedAt) >= Date.parse(row.admittedAt) &&
    Date.parse(row.deployedAt) - Date.parse(row.admittedAt) <= day).length;
  const rejected = cases.filter((row) => row.rejected);
  const recovered = rejected.filter((row) => row.recovered).length;
  const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
  const manual = delivered.filter((row) => row.attribution !== "unknown");
  return {
    admitted: admitted.length, mature: mature.length, unknown: mature.length - judged.length, unattended,
    unattendedPercent: percentage(unattended, mature.length),
    interventions: sum(admitted, "manual"), measuredDeliveries: manual.length,
    interventionsPerDelivery: manual.length ? Math.round(sum(manual, "manual") * 100 / manual.length) / 100 : null,
    rejected: rejected.length, recovered, recoveryPercent: percentage(recovered, rejected.length),
    expired: cases.filter((row) => row.reason === "expired").length,
    held: cases.filter((row) => row.reason === "hold").length,
    incidents: cases.filter((row) => row.incident).length,
    capacitySeconds: sum(cases, "capacitySeconds"),
    seconds: Object.fromEntries([...phases, "unknown"].map((phase) => [phase,
      admitted.reduce((sum, row) => sum + row.clock[phase], 0)]))
  };
}

export function compareDecisions(cases, previous, now) {
  const at = iso(now);
  const matched = cases.filter((c) => c.comparison === "match").length;
  const different = cases.filter((c) => c.comparison === "difference").length;
  const prior = Array.isArray(previous) ? previous : [];
  const history = [{ at, matched, different, unknown: cases.length - matched - different }];
  for (const row of prior.slice(0, 28)) {
    if (typeof row?.at !== "string" || !(Date.parse(row.at) >= now - 28 * day && Date.parse(row.at) < now) ||
        iso(Date.parse(row.at)) !== row.at || ![row.matched, row.different, row.unknown].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        history.some((item) => item.at.slice(0, 10) === row.at.slice(0, 10))) continue;
    history.push({ at: row.at, matched: row.matched, different: row.different, unknown: row.unknown });
  }
  return history.slice(0, 28);
}
