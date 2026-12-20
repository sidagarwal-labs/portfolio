import { execFileSync } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { repository } from "./factory-dashboard.mjs";

const minute = 60_000;
const branch = "factory-status";
const endpoint = `repos/${repository}/contents`;
const pipelines = new Set(["exp12", "exp13", "campaign"]);

// The local dashboard uses machine-local wall times. Publish the time of the
// observation, never a fresh timestamp for an old training checkpoint.
export function researchSignal(state, now = Date.now()) {
  const recent = (stamp, age) => typeof stamp === "string" && Date.parse(stamp) <= now && now - Date.parse(stamp) < age;
  if (!recent(state?.now, 2 * minute) || !Array.isArray(state.pipelines)) throw new Error("Invalid or stale local dashboard.");
  const known = state.pipelines.filter((p) => pipelines.has(p.name));
  if (!known.length) return null;
  const running = known.filter((p) => p.status === "running");
  if (!running.length) {
    if (state.campaign?.status !== undefined) {
      // A current campaign summary must agree with exactly one idle campaign pipeline and finished others.
      if (["held", "paused", "stopped"].includes(state.campaign.status)) {
        // An explicit hold with every pipeline idle is a stop, observed now.
        return known.every((p) => ["done", "ended", "waiting"].includes(p.status) && (p.active ?? []).length === 0)
          ? { phase: "stopped", reportedAt: new Date(state.now).toISOString() } : null;
      }
      const phase = { waiting: "waiting", done: "completed" }[state.campaign.status];
      const mine = known.filter((p) => p.name === "campaign");
      const agrees = phase && mine.length === 1 && mine[0].status === state.campaign.status &&
        Array.isArray(mine[0].active) && !mine[0].active.length &&
        known.every((p) => p === mine[0] || ["done", "ended"].includes(p.status));
      return agrees ? { phase, reportedAt: new Date(state.now).toISOString() } : null;
    }
    return known.every((p) => ["done", "ended", "waiting"].includes(p.status))
      ? { phase: "stopped", reportedAt: new Date(now).toISOString() } : null;
  }
  if (running.length !== 1) throw new Error("Ambiguous local dashboard activity.");
  const [current] = running;
  if (!recent(current.updated, 8 * minute) || !Array.isArray(current.active)) return null;
  const training = current.active.some((run) => {
    const point = run.history?.at(-1);
    return run.starting === false && point?.step > 0 && point.step === run.validation_step &&
      point.step < run.steps && Date.parse(point.time) === Date.parse(current.updated);
  });
  return { phase: training ? "training" : "experimenting", reportedAt: new Date(current.updated).toISOString() };
}

// Publish phase changes; refresh repeated phases only on a newer observation (legacy "stopped" is one-shot).
export function shouldPublish(previous, signal) {
  if (!previous || previous.phase !== signal.phase) return true;
  return signal.phase !== "stopped" && Date.parse(signal.reportedAt) - Date.parse(previous.reportedAt) >= 2 * minute;
}

const api = (route, body) => JSON.parse(execFileSync("gh", ["api", route, ...(body ? ["-X", "PUT", "--input", "-"] : [])], {
  encoding: "utf8", timeout: 20_000, input: body && JSON.stringify(body)
}));

function publish(signal) {
  const status = api(`${endpoint}/status.json?ref=${branch}`);
  const snapshot = JSON.parse(Buffer.from(status.content, "base64"));
  const order = snapshot.localResearch;
  const age = Date.now() - Date.parse(snapshot.generatedAt);
  if (signal.phase !== "unreported" && !(snapshot.repository === repository && snapshot.policy?.recurring === true &&
      order?.ticket === 177 && order.repository === "sidagarwal-labs/looped-compute-budget" &&
      order.enabled === true && age >= 0 && age < 30 * minute)) {
    console.warn("Local activity withheld: no fresh enabled order.");
    return false;
  }
  const file = api(`${endpoint}?ref=${branch}`).find((entry) => entry.name === "research.json");
  const content = Buffer.from(`${JSON.stringify(signal)}\n`).toString("base64");
  const result = api(`${endpoint}/research.json`, {
    branch, content, sha: file?.sha,
    message: "Report local research phase\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
  });
  if (!result.commit?.sha) throw new Error("Research activity update was not confirmed.");
  console.log(`Published ${signal.phase} at ${signal.reportedAt}`);
  return true;
}

export async function observe() {
  const response = await fetch("http://127.0.0.1:8050/api/activity", { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Local dashboard returned HTTP ${response.status}.`);
  return researchSignal(await response.json());
}

async function main(mode) {
  if (!mode) return console.log(JSON.stringify(await observe()));
  if (!["--once", "--watch", "--stop"].includes(mode)) throw new Error("Use --once, --watch or --stop.");
  if (api("user").login !== "sidagarwal-labs") throw new Error("Unexpected research reporter identity.");
  const withdraw = () => publish({ phase: "unreported", reportedAt: new Date().toISOString() });
  if (mode === "--stop") return withdraw();
  let previous;
  let stopping = false;
  const interrupt = () => { stopping = true; };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  do {
    try {
      const signal = await observe();
      if (!signal) console.warn("No fresh local observation. Previous signals will expire.");
      else if (shouldPublish(previous, signal) && publish(signal)) previous = signal;
    } catch (error) {
      if (mode !== "--watch") throw error;
      console.error(`Research report failed: ${error.message}. Retrying in one minute.`);
    }
    if (mode === "--once") return;
    if (!stopping) await sleep(minute);
  } while (!stopping);
  withdraw();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);
