export const factoryRepository = "https://github.com/sidagarwal-labs/portfolio";
export const factorySnapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json";
export const researchSignalUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/research.json";
export const researchUpdateUrl = "https://raw.githubusercontent.com/sidagarwal-labs/looped-compute-budget/main/docs/factory-update.json";
export const calibrationRepository = "sidagarwal-labs/fourteen-nights";
export const calibrationUpdateUrl = `https://raw.githubusercontent.com/${calibrationRepository}/main/results/factory-update.json`;
export type ResearchUpdate = { date: string; experiment: string; learning: string; next: string };
export type ResearchSignal = { phase: "training" | "experimenting" | "waiting" | "completed" | "stopped" | "unreported"; reportedAt: string };

type ModelUsage = { model: string; phase: string; requests: number; credits: number | null };
type FactoryPolicy = {
  recurring: boolean;
  paused?: boolean;
  autoMerge?: boolean;
  parallel?: boolean;
  coordinated?: boolean;
  continuations?: boolean;
  secondary?: boolean;
  dailyLimit: number;
  jobLimit: number;
  detectionLimit: number;
  runtime?: { calls: number; agentMinutes: number; jobMinutes: number; reservation: number };
  roles: { role: string; model: string }[];
};
type FactoryBudget = {
  knownCredits: number;
  complete: boolean;
  state: "unknown" | "over-limit" | "below-limit";
  nextEligibleAt: string | null;
};
type FactoryBacklogItem = { number: number; title: string; kind: "pull" | "issues" };
type ActiveCheck = { id: number; status: string; createdAt: string };
const deliveryStates = ["approval", "review-needed", "review", "review-failed", "checks", "ready", "validating", "findings", "held"] as const;
export type DeliveryStatus = {
  number: number;
  state: typeof deliveryStates[number];
  runId?: number;
  check?: ActiveCheck;
  receipt?: { id: number; at: string };
};
type RepairStatus = {
  reason: "ci" | "review" | "revise" | "tests" | "finding" | "checkpoint" | "continue";
  state: "queued" | "requested" | "proposed" | "stopped";
  evaluation: number;
  round?: number;
  attempt?: number;
};
export type PilotScout = {
  issue: number;
  commentId: number;
  state: "watching" | "candidate" | "validating" | "report" | "blocked" | "unavailable";
  checkedAt: string;
  checked: number;
  candidate: number | null;
  runId?: number;
};
const reticleStates = [
  "pending", "checking", "baseline-failed", "fork-changed", "held", "incomplete", "unassigned", "assigned",
  "busy", "building", "build-failed", "submitted", "validating", "validation-failed", "review", "paused",
  "feedback-changed", "rules-changed", "fork-ready", "publishing", "published", "publish-failed",
  "claim", "approval", "approved" // Cached snapshots from before assignment-based intake.
] as const;
export type ReticleWorkOrder = {
  ticket: number;
  candidate: number;
  checkedAt: string;
  state: typeof reticleStates[number];
  baselineRun?: number;
  runId?: number;
  validationRun?: number;
  publicationRun?: number;
  commentCount?: number;
  digest?: string;
  check?: ActiveCheck;
  discovery?: { checked: number; complete: boolean; leads: { number: number; invited: boolean }[] };
};
type LearningBrief = {
  goal?: string;
  focus: string;
  intent?: "improve" | "repair";
  outcomes: { number: number; outcome: "merged" | "resolved" | "declined"; replacement?: number }[];
};
const stopCauses = ["admission", "setup", "proof", "reassessment", "execution", "detection", "publication", "incomplete"] as const;
export type DiscoveryMemory = {
  advisory: boolean;
  stops?: { runId: number; cause: typeof stopCauses[number]; remedy: string }[];
  eligible: number;
  recorded: number;
  tagged: number;
  sameBrief: number;
  sameProbe: number;
  noChange: number;
  repeatCredits: number | null;
  recent: {
    id: number;
    base: string;
    intent: "improve" | "repair";
    focus: string;
    probes: string[];
    next?: string;
    noChange: boolean;
    prior?: number;
  }[];
};
const flowStages = [
  "ready", "claimed", "inspect", "conflict", "supervised", "held", "finding", "awaiting-ci", "review",
  "sign-off", "stranded", "investigate", "incomplete", "no-op", "working", "idle", "not-started",
  "deployed", "deploy-failed", "unconfirmed"
] as const;
export type FlowStage = typeof flowStages[number];
export const casePhases = ["preparation", "inference", "ci", "review", "decision", "blocked", "capacity", "deployment", "unknown"] as const;
const caseReasons = ["incident", "restored", "deployed", "no-change", "hold", "expired", "unverified", "running", "testing",
  "failed", "review-unavailable", "approval", "ready", "review", "spent", "budget", "conflict", "slot", "capacity", "eligible"] as const;
const caseActions = ["inspect", "done", "wait", "revalidate", "repair", "build"] as const;
const caseActors = ["owner", "controller", "worker", "ci", "reviewer", "none"] as const;
const receiptKinds = ["order", "order-comment", "comment", "inline", "review", "merge", "check", "deployment"] as const;
type CaseClock = Record<typeof casePhases[number], number>;
export type FactoryCase = {
  id: string;
  root: number | null;
  item: number | null;
  run: number | null;
  attempts: number;
  handoff?: { source: number; run?: number };
  scope: string;
  asOf: string;
  since: string;
  deadline: string | null;
  action: typeof caseActions[number];
  actor: typeof caseActors[number];
  reason: typeof caseReasons[number];
  eligibleAt: string | null;
  alert: boolean;
  urgent: boolean;
  capacitySeconds: number;
  clock: CaseClock | null;
  admittedAt: string | null;
  deployedAt: string | null;
  manual: number;
  attribution: "unknown" | "human" | "service";
  receipts?: { kind: typeof receiptKinds[number]; number: number; id: number; actor: "human" | "unknown" }[];
  rejected: boolean;
  recovered: boolean;
  incident: boolean;
  incidentRuns?: number[];
  legacyAction?: typeof caseActions[number] | null;
  comparison: "match" | "difference" | "unknown";
};
export type CaseReport = {
  mode: "observe";
  at: string;
  cases: FactoryCase[];
  comparisons: { at: string; matched: number; different: number; unknown: number }[];
  metrics: {
    admitted: number; mature: number; unknown: number; unattended: number; unattendedPercent: number | null;
    interventions: number; measuredDeliveries: number; interventionsPerDelivery: number | null;
    rejected: number; recovered: number; recoveryPercent: number | null; expired: number; held: number;
    incidents: number; capacitySeconds: number; seconds: CaseClock;
  };
  ci: { completed: number; samples: { run: number; total: number; baseline: number; suite: number }[] };
  releases: { failures: number; incidents: number; recovered: number; recoverySeconds: number; rollbacks: number;
    corrections: number; incomplete: boolean };
};
export type RolloutProgress = {
  since: string;
  deliveries: { number: number; deployment: number; deployedAt: string; recovered: boolean }[];
  daily: {
    at: string;
    delivered: number;
    recovered: number;
    passed: number;
    validations: number;
    waitingAfterCi: number;
    overdueAfterCi: number;
    unmeasuredTickets: number;
    medianDeliveryMinutes: number | null;
    creditsPerDelivery: number | null;
  }[];
};
export type PortfolioFlow = {
  controller?: CaseReport;
  observationUnavailableSince?: string;
  tickets: { number: number; stage: FlowStage; runId?: number; handoffFrom?: number; claimMinutes?: number | null; postCiMinutes?: number; historyUntil?: string | null }[];
  checkpoints: { source: number; stage: FlowStage; runId?: number }[];
  progress?: RolloutProgress;
  performance?: { delivered: number; credits: number | null; recovered: number; validations: number; passed: number };
  metrics?: {
    waitingAfterCi: number;
    overdueAfterCi: number;
    unmeasuredTickets: number;
    oldestPostCiMinutes: number | null;
    deliverySamples: number;
    medianDeliveryMinutes: number | null;
    creditsPerDelivery: number | null;
    firstPassPercent: number | null;
  };
  changes: {
    number: number;
    stage: "deployed" | "deploy-failed" | "unconfirmed";
    source?: number;
    ticket?: number;
    deployment?: number;
    deploymentRun?: number;
    smoke?: "passed" | "failed";
    deployedAt?: string;
    claimMinutes?: number | null;
    deliveryMinutes?: number | null;
    postCiMinutes?: number;
    credits?: number | null;
  }[];
  duplicateCI: number | null;
  last?: { runId: number; stage: FlowStage };
};
export type FactoryRun = {
  id: number;
  attempt: number;
  event?: "schedule" | "workflow_dispatch";
  maintenance?: string;
  assignment?: 230 | 232 | 233 | 258;
  fork?: { kind: "feedback" | "issue"; number: number; staged: boolean };
  createdAt: string;
  updatedAt: string;
  status: string;
  conclusion: string | null;
  branch: string;
  agentCredits: number | null;
  detectionCredits: number | null;
  knownCredits: number;
  credits: number | null;
  models: ModelUsage[];
  modelsComplete: boolean;
  jobs: { id?: number; name: string; status: string; conclusion: string | null; currentSteps: string[] }[];
};

export function skippedAgent(run: FactoryRun) {
  return run.status === "completed" && run.jobs.some((job) =>
    job.name === "agent" && job.status === "completed" && job.conclusion === "skipped");
}

export type FactoryProjectSnapshot = {
  id: string;
  name: string;
  repository: string;
  upstream: string | null;
  mode: "reviewed-repair" | "staged-review" | "staged-repair";
  baseline?: string;
  scout?: PilotScout;
  workOrder?: ReticleWorkOrder;
  delivery?: DeliveryStatus;
  repair?: RepairStatus;
  learning?: LearningBrief;
  memory?: DiscoveryMemory;
  flow?: PortfolioFlow;
  policy: FactoryPolicy;
  budget: FactoryBudget;
  backlog: FactoryBacklogItem[];
  runs: FactoryRun[];
};
export type ResearchOrder = {
  id: "looped-compute-budget";
  repository: "sidagarwal-labs/looped-compute-budget";
  ticket: 177;
  enabled: boolean;
};
export const contributionNames = { "spec-kit": "GitHub Spec Kit", "sentence-transformers": "Sentence Transformers" };
type WatchState = "paused" | "unverified" | "review";
export type ContributionWatch =
  | { id: "spec-kit"; repository: "github/spec-kit"; ticket: 232; state: WatchState | "discussion" | "closed" }
  | { id: "sentence-transformers"; repository: "huggingface/sentence-transformers"; ticket: 233; state: WatchState | "overlap" | "compare" };
type StagedCheck = { source: number; run: number; state: "checking" | "sign-off" | "inspect" };
export type BenchmarkWatch = {
  id: "livebench";
  repository: "LiveBench/LiveBench";
  issue: 638;
  state: WatchState | "open" | "closed";
  check?: StagedCheck;
};
export const benchmarkName = "Benchmark Reliability Lab";
export const benchmarkStates: Record<BenchmarkWatch["state"], [string, string]> = {
  open: ["Open report", "Check whether Python optimization changes table scores."],
  review: ["Review overlap", "Check linked work. This is a watch, not a running reviewer."],
  closed: ["Closed", "Read the upstream resolution before revisiting the grader."],
  paused: ["Paused", "The LiveBench watch is off."],
  unverified: ["Unverified", "Wait for a fresh LiveBench check."]
};

export function benchmarkStep(watch: BenchmarkWatch, run?: FactoryRun) {
  const [label, reason] = benchmarkStates[watch.state];
  if (watch.state === "unverified" || watch.state === "paused" || !run) {
    return { label, reason, attention: watch.state === "unverified" || watch.state === "review",
      activity: watch.state === "paused" || watch.state === "unverified" ? watch.state : "idle" };
  }
  if (run.status !== "completed") {
    const typing = run.status === "in_progress" && run.jobs.some((job) => job.name === "agent" && job.status === "in_progress");
    return { label: typing ? "Agent active" : "Workflow", reason: "Investigate the public grader in isolation.",
      activity: typing ? "reported" : "workflow", attention: false };
  }
  const check = watch.check?.source === run.id ? watch.check.state : undefined;
  if (check === "checking") return { label: "Checking", reason: "Testing the baseline and proposal on separate runners.", activity: "workflow", attention: false };
  if (check === "sign-off") return { label: "Owner review", reason: "Public checks passed. Nothing submitted upstream.", activity: "idle", attention: true };
  if (check === "inspect" || run.conclusion !== "success") return { label: "Inspect", reason: "Check the stopped assignment or validation.", activity: "idle", attention: true };
  return { label: "Staged", reason: "Awaiting independent check evidence.", activity: "idle", attention: true };
}

const reviewStates = ["feedback", "discussion", "conflict", "waiting", "draft", "approved", "unverified"] as const;
const checkStates = ["inspect", "approval", "running", "passed", "unreported", "unverified"] as const;
export type UpstreamPull = {
  number: number;
  head: string;
  draft: boolean;
  review: typeof reviewStates[number];
  checks: typeof checkStates[number];
  approvals?: number;
};
export type ContributionProgress = {
  id: ContributionWatch["id"];
  assignments: number;
  credits: number | null;
  team?: {
    enabled: boolean;
    limit: number;
    used: number | null;
    base?: { state: "off" | "unknown" | "held" | "current" | "review-base" | "out-of-sync"; pin: string; upstream?: string; fork?: string };
    check?: StagedCheck;
  };
  activity: {
    open: number;
    pulls: UpstreamPull[];
    last?: { number: number; merged: boolean };
    leads: { number: number; invited: boolean; comments: number }[];
  } | null;
};

export function contributionStep(progress: ContributionProgress) {
  const activity = progress.activity;
  const check = (label: string, reason: string) => ({ label, reason, attention: true });
  const wait = (label: string, reason: string) => ({ label, reason, attention: false });
  if (!activity) return check("Unverified", "Could not verify upstream activity. Recheck the PRs.");
  const { pulls, last } = activity;
  if (progress.team?.check?.state === "sign-off") return check("Fork proposal", "Independent checks passed. Read the patch before any submission.");
  if (progress.team?.check?.state === "inspect") return check("Check failed", "Inspect the isolated fork checks. Nothing was published.");
  if (progress.team?.check?.state === "checking") return wait("Fork CI", "Separate runners are checking the baseline and candidate.");
  if (progress.team?.base?.state === "unknown") return check("Base unverified", "Recheck both repositories. Missing evidence blocks new fork work.");
  if (progress.team?.base?.state === "out-of-sync") return check("Fork out of sync", "Before new work, compare the fork and upstream main.");
  if (progress.team?.base?.state === "review-base") return check("Review base", "Owner: both branches moved. A new automatic grant requires review.");
  if (progress.team?.base?.state === "held") return check("Grant held", "Check the owner ticket and labels. No automatic work is authorized.");
  if (pulls.some((pr) => pr.review === "feedback" || pr.review === "discussion")) {
    return check("Feedback", "Read the latest discussion before deciding whether the patch needs work.");
  }
  if (pulls.some((pr) => pr.review === "conflict" || pr.checks === "inspect")) {
    return check("Check PR", "Inspect conflicts or stopped checks before proposing a revision.");
  }
  if (activity.open !== pulls.length || pulls.some((pr) => pr.checks === "unverified" || pr.review === "unverified")) {
    return check("Partial data", "Check upstream for missing review or workflow evidence.");
  }
  if (pulls.some((pr) => pr.checks === "approval")) return wait("CI approval", "An upstream maintainer must allow fork checks to run.");
  if (pulls.some((pr) => pr.checks === "running")) return wait("Upstream CI", "Checks are running upstream, not in the factory.");
  if (pulls.some((pr) => pr.draft)) return check("Draft", "Review the draft before requesting upstream review.");
  if (pulls.length) return wait("With maintainers", "Waiting for upstream review or merge.");
  if (last) return wait(last.merged ? "Merged" : "Closed", "Check the outcome and review the next issue leads.");
  return wait("Scouting", "Review possible leads. None is an assignment.");
}
const healthStates = [
  "usage", "setup", "unreviewed", "check-failed", "overdue", "unverified", "signal", "active", "paused",
  "assignment", "watching", "held", "busy", "budget", "scheduled", "local"
] as const;
const maintenanceKinds = ["handoff", "setup", "slow", "no-change"] as const;
const evaluationStates = ["running", "staged", "no-proposal", "checking", "sign-off", "stopped"] as const;
export type RoomHealth = {
  id: string;
  state: typeof healthStates[number];
  since: string;
  runId?: number;
  probe?: number;
};
export type MaintenanceReport = {
  enabled: boolean;
  rooms: RoomHealth[];
  lessons: (RoomHealth & { until: string; next: RoomHealth["state"] })[];
  unreviewed: number[];
  handoffs?: { source: number; base: string; digest: string; expiresAt: string }[];
  noChange: { count: number; minutes: number; credits: number | null };
  slowest?: { runId: number; minutes: number };
  attempts: {
    runId: number;
    source: number;
    kind: typeof maintenanceKinds[number];
    state: typeof evaluationStates[number];
    notStarted?: boolean;
    check?: number;
  }[];
};
export type FactorySnapshot = {
  version: 1;
  repository: "sidagarwal-labs/portfolio";
  generatedAt: string;
  policy: FactoryPolicy;
  budget: FactoryBudget;
  backlog: FactoryBacklogItem[];
  runs: FactoryRun[];
  projects?: FactoryProjectSnapshot[];
  localResearch?: ResearchOrder;
  calibrationReport?: typeof calibrationRepository;
  benchmarkWatch?: BenchmarkWatch;
  contributionWatches?: ContributionWatch[];
  contributionProgress?: ContributionProgress[];
  maintenance?: MaintenanceReport;
};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const count = (value: unknown): value is number => numeric(value) && Number.isSafeInteger(value);
const id = (value: unknown): value is number => count(value) && value > 0;
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const charge = (value: unknown) => value === null || numeric(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";
const repositoryName = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(value);

export function isResearchUpdate(value: unknown): value is ResearchUpdate {
  if (!record(value) || Object.keys(value).length !== 4 || typeof value.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || !date(value.date) ||
      new Date(value.date).toISOString().slice(0, 10) !== value.date || Date.parse(value.date) > Date.now()) return false;
  return [value.experiment, value.learning, value.next].every((line) =>
    typeof line === "string" && line.trim().length > 0 && line.length <= 260 && !/[\u0000-\u001f\u007f]/.test(line));
}

export function isResearchSignal(value: unknown): value is ResearchSignal {
  return record(value) && Object.keys(value).length === 2 &&
    (value.phase === "training" || value.phase === "experimenting" || value.phase === "waiting" || value.phase === "completed" || value.phase === "stopped" || value.phase === "unreported") &&
    typeof value.reportedAt === "string" && date(value.reportedAt) && new Date(value.reportedAt).toISOString() === value.reportedAt;
}

function isPolicy(value: unknown): value is FactoryPolicy {
  return record(value) && typeof value.recurring === "boolean" &&
    (value.paused === undefined || value.paused === false || (value.paused === true && !value.recurring)) &&
    (value.autoMerge === undefined || typeof value.autoMerge === "boolean") &&
    (value.parallel === undefined || typeof value.parallel === "boolean") &&
    (value.coordinated === undefined || typeof value.coordinated === "boolean") &&
    (value.continuations === undefined || typeof value.continuations === "boolean") &&
    (value.secondary === undefined || typeof value.secondary === "boolean") &&
    (value.runtime === undefined || (record(value.runtime) && id(value.runtime.calls) &&
      id(value.runtime.agentMinutes) && id(value.runtime.jobMinutes) && value.runtime.jobMinutes >= value.runtime.agentMinutes &&
      id(value.runtime.reservation))) &&
    numeric(value.dailyLimit) && value.dailyLimit > 0 && numeric(value.jobLimit) && numeric(value.detectionLimit) &&
    Array.isArray(value.roles) && value.roles.every((role: unknown) =>
      record(role) && typeof role.role === "string" && typeof role.model === "string");
}

function isBudget(value: unknown): value is FactoryBudget {
  return record(value) && numeric(value.knownCredits) && typeof value.complete === "boolean" &&
    typeof value.state === "string" && ["unknown", "over-limit", "below-limit"].includes(value.state) &&
    (value.nextEligibleAt === null || date(value.nextEligibleAt));
}

function isBacklogItem(value: unknown): value is FactoryBacklogItem {
  return record(value) && id(value.number) && typeof value.title === "string" &&
    (value.kind === "pull" || value.kind === "issues");
}

function isRun(value: unknown): value is FactoryRun {
  return record(value) && id(value.id) && id(value.attempt) && date(value.createdAt) && date(value.updatedAt) &&
    (value.event === undefined || value.event === "schedule" || value.event === "workflow_dispatch") &&
    (value.assignment === undefined || (value.event === "workflow_dispatch" && value.branch === "main" &&
      (value.assignment === 230 || value.assignment === 232 || value.assignment === 233 || value.assignment === 258))) &&
    (value.fork === undefined || (record(value.fork) && (value.assignment === 232 || value.assignment === 233) &&
      (value.fork.kind === "issue" || value.fork.kind === "feedback") && id(value.fork.number) && typeof value.fork.staged === "boolean")) &&
    (value.maintenance === undefined || (typeof value.maintenance === "string" &&
      /^(handoff|setup|slow|no-change)-[1-9]\d*$/.test(value.maintenance))) &&
    typeof value.status === "string" && nullableText(value.conclusion) && typeof value.branch === "string" &&
    charge(value.credits) && charge(value.agentCredits) && charge(value.detectionCredits) && numeric(value.knownCredits) &&
    typeof value.modelsComplete === "boolean" && Array.isArray(value.models) &&
    value.models.every((model: unknown) => record(model) && typeof model.model === "string" &&
      typeof model.phase === "string" && ["agent", "detection"].includes(model.phase) && id(model.requests) && charge(model.credits)) &&
    Array.isArray(value.jobs) && value.jobs.every((job: unknown) => record(job) && (job.id === undefined || id(job.id)) &&
      typeof job.name === "string" && typeof job.status === "string" && nullableText(job.conclusion) &&
      Array.isArray(job.currentSteps) && job.currentSteps.every((step: unknown) => typeof step === "string"));
}

function isScout(value: unknown): value is PilotScout {
  return record(value) && value.issue === 146 && id(value.commentId) && date(value.checkedAt) &&
    numeric(value.checked) && Number.isInteger(value.checked) && value.checked <= 10 &&
    typeof value.state === "string" && ["watching", "candidate", "validating", "report", "blocked", "unavailable"].includes(value.state) &&
    (["watching", "unavailable"].includes(value.state) ? value.candidate === null : id(value.candidate)) &&
    (value.runId === undefined ? value.state !== "report" : id(value.runId));
}

function isLearningBrief(value: unknown): value is LearningBrief {
  return record(value) && typeof value.focus === "string" && value.focus.length > 0 && value.focus.length <= 60 &&
    (value.goal === undefined || (typeof value.goal === "string" && value.goal.trim().length > 0 && value.goal.length <= 160)) &&
    (value.intent === undefined || value.intent === "improve" || value.intent === "repair") &&
    Array.isArray(value.outcomes) && value.outcomes.length <= 12 && value.outcomes.every((item: unknown) =>
      record(item) && id(item.number) && (item.outcome === "merged" || item.outcome === "resolved" || item.outcome === "declined") &&
      (item.replacement === undefined || (item.outcome === "resolved" && id(item.replacement))));
}

function isMemory(value: unknown): value is DiscoveryMemory {
  return record(value) && typeof value.advisory === "boolean" && count(value.eligible) && count(value.recorded) &&
    (value.stops === undefined || (Array.isArray(value.stops) && value.stops.length <= 12 &&
      value.stops.every((stop: unknown) => record(stop) && id(stop.runId) && stopCauses.some((cause) => cause === stop.cause) &&
        typeof stop.remedy === "string" && stop.remedy.length > 0 && stop.remedy.length <= 200))) &&
    value.recorded <= value.eligible && count(value.tagged) && value.tagged <= value.recorded &&
    count(value.sameBrief) && value.sameBrief <= value.recorded && count(value.sameProbe) && value.sameProbe <= value.tagged &&
    count(value.noChange) && value.noChange <= value.sameBrief && charge(value.repeatCredits) &&
    Array.isArray(value.recent) && value.recent.length === Math.min(24, value.recorded) &&
    new Set(value.recent.map((entry) => entry?.id)).size === value.recent.length &&
    value.recent.every((entry: unknown) => record(entry) && id(entry.id) && typeof entry.noChange === "boolean" &&
      typeof entry.base === "string" && /^[a-f0-9]{40}$/.test(entry.base) &&
      (entry.intent === "improve" || entry.intent === "repair") && typeof entry.focus === "string" && /^[a-z ]{1,60}$/.test(entry.focus) &&
      (entry.prior === undefined || (id(entry.prior) && entry.prior !== entry.id)) &&
      Array.isArray(entry.probes) && entry.probes.length <= 3 && entry.probes.every((p: unknown) =>
        typeof p === "string" && /^[a-z]{1,12}\/[a-z]{1,12}\/[a-z]{1,12} (ok|gap|unknown)$/.test(p)) &&
      (entry.next === undefined || (entry.probes.length > 0 && typeof entry.next === "string" &&
        /^[a-z]{1,12}\/[a-z]{1,12}\/[a-z]{1,12}$/.test(entry.next))));
}

function isProgress(value: unknown): value is RolloutProgress {
  const timestamp = (t: unknown): t is string => typeof t === "string" && date(t) && new Date(t).toISOString() === t;
  if (!record(value) || !timestamp(value.since) || !Array.isArray(value.deliveries) || value.deliveries.length > 10 ||
      !Array.isArray(value.daily) || !value.daily.length || value.daily.length > 28 || !timestamp(value.daily[0]?.at)) return false;
  const { since, deliveries, daily } = value;
  const latest = daily[0].at;
  const earliest = new Date(Date.parse(latest) - 27 * 86400000).toISOString().slice(0, 10);
  return deliveries.every((item: unknown) => record(item) && id(item.number) && id(item.deployment) &&
    timestamp(item.deployedAt) && item.deployedAt >= since && item.deployedAt <= latest && typeof item.recovered === "boolean") &&
    new Set(deliveries.map((item) => item.number)).size === deliveries.length &&
    new Set(deliveries.map((item) => item.deployment)).size === deliveries.length &&
    daily.every((row: unknown, index) => record(row) && timestamp(row.at) && row.at >= since && row.at.slice(0, 10) >= earliest &&
      (index === 0 || daily[index - 1].at.slice(0, 10) > row.at.slice(0, 10)) &&
      count(row.delivered) && count(row.recovered) && row.recovered <= row.delivered &&
      count(row.validations) && count(row.passed) && row.passed <= row.validations &&
      count(row.waitingAfterCi) && count(row.overdueAfterCi) && row.overdueAfterCi <= row.waitingAfterCi &&
      count(row.unmeasuredTickets) && charge(row.medianDeliveryMinutes) && charge(row.creditsPerDelivery));
}

function isCaseReport(value: unknown): value is CaseReport {
  const clock = (input: unknown) => record(input) && casePhases.every((key) => count(input[key]));
  const when = (input: unknown) => input === null || date(input);
  const optionalId = (input: unknown) => input === null || id(input);
  const rate = (input: unknown) => input === null || (numeric(input) && input <= 100);
  if (!record(value) || value.mode !== "observe" || typeof value.at !== "string" || !date(value.at) ||
      !Array.isArray(value.cases) || !Array.isArray(value.comparisons) || !record(value.metrics) ||
      !record(value.ci) || !record(value.releases)) return false;
  const { at, cases, metrics, comparisons, ci, releases } = value;
  return cases.every((row: unknown) => record(row) && typeof row.id === "string" && /^(run|item)-[1-9]\d*$/.test(row.id) &&
    optionalId(row.root) && optionalId(row.item) && optionalId(row.run) && count(row.attempts) && row.asOf === at &&
    (row.handoff === undefined || (record(row.handoff) && id(row.handoff.source) &&
      (row.handoff.run === undefined || (id(row.handoff.run) && row.handoff.run > row.handoff.source)))) &&
    typeof row.scope === "string" && ["portfolio", "writing", "factory", "robotics", "live"].includes(row.scope) &&
    typeof row.since === "string" && Date.parse(row.since) <= Date.parse(at) && when(row.deadline) && when(row.eligibleAt) &&
    caseActions.some((action) => action === row.action) && caseActors.some((actor) => actor === row.actor) &&
    (row.legacyAction == null || caseActions.some((action) => action === row.legacyAction)) &&
    caseReasons.some((reason) => reason === row.reason) && count(row.manual) && count(row.capacitySeconds) &&
    ["alert", "urgent", "rejected", "recovered", "incident"].every((key) => typeof row[key] === "boolean") &&
    (row.incidentRuns === undefined || (row.incident === true && Array.isArray(row.incidentRuns) && row.incidentRuns.every(id))) &&
    when(row.admittedAt) && when(row.deployedAt) && (row.admittedAt === null ? row.clock === null : clock(row.clock)) &&
    (row.attribution === "human" || row.attribution === "unknown" || (row.attribution === "service" && row.manual === 0)) &&
    (row.receipts === undefined || (Array.isArray(row.receipts) && row.receipts.length <= 12 &&
      row.receipts.every((receipt: unknown) => record(receipt) && id(receipt.number) && id(receipt.id) &&
        (receipt.actor === "human" || receipt.actor === "unknown") && typeof receipt.kind === "string" &&
        receiptKinds.some((kind) => kind === receipt.kind)))) &&
    (row.comparison === "match" || row.comparison === "difference" || row.comparison === "unknown")) &&
    new Set(cases.map((row) => row.id)).size === cases.length &&
    ["admitted", "mature", "unknown", "unattended", "interventions", "measuredDeliveries", "rejected", "recovered",
      "expired", "held", "incidents", "capacitySeconds"].every((key) => count(metrics[key])) &&
    count(metrics.admitted) && metrics.admitted <= cases.length && count(metrics.mature) && metrics.mature <= metrics.admitted &&
    count(metrics.unattended) && count(metrics.unknown) && metrics.unattended + metrics.unknown <= metrics.mature &&
    count(metrics.recovered) && count(metrics.rejected) && metrics.recovered <= metrics.rejected &&
    rate(metrics.unattendedPercent) && rate(metrics.recoveryPercent) && charge(metrics.interventionsPerDelivery) &&
    clock(metrics.seconds) && comparisons.length <= 28 && comparisons[0]?.at === at &&
    comparisons.every((row: unknown) => record(row) && date(row.at) && count(row.matched) && count(row.different) && count(row.unknown)) &&
    count(ci.completed) && Array.isArray(ci.samples) && ci.samples.length <= Math.min(20, ci.completed) &&
    ci.samples.every((s: unknown) => record(s) && id(s.run) && numeric(s.total) && numeric(s.baseline) && numeric(s.suite) &&
      s.baseline + s.suite <= s.total) &&
    ["failures", "incidents", "rollbacks", "corrections", "recovered"].every((key) => count(releases[key])) &&
    numeric(releases.recoverySeconds) && typeof releases.incomplete === "boolean";
}

function isFlow(value: unknown): value is PortfolioFlow {
  const stage = (input: unknown) => flowStages.some((name) => name === input);
  const optionalId = (input: unknown) => input === undefined || id(input);
  const duration = (input: unknown) => input === undefined || input === null || (numeric(input) && Number.isSafeInteger(input));
  return record(value) && (value.duplicateCI === null || (numeric(value.duplicateCI) && Number.isSafeInteger(value.duplicateCI))) &&
    (value.performance === undefined || (record(value.performance) && count(value.performance.delivered) &&
      charge(value.performance.credits) && count(value.performance.recovered) && value.performance.recovered <= value.performance.delivered &&
      count(value.performance.validations) && count(value.performance.passed) && value.performance.passed <= value.performance.validations)) &&
    (value.metrics === undefined || (record(value.metrics) && count(value.metrics.waitingAfterCi) &&
      count(value.metrics.overdueAfterCi) && value.metrics.overdueAfterCi <= value.metrics.waitingAfterCi &&
      count(value.metrics.unmeasuredTickets) && charge(value.metrics.oldestPostCiMinutes) &&
      count(value.metrics.deliverySamples) && charge(value.metrics.medianDeliveryMinutes) &&
      charge(value.metrics.creditsPerDelivery) && charge(value.metrics.firstPassPercent) &&
      (value.metrics.firstPassPercent === null || value.metrics.firstPassPercent <= 100))) &&
    (value.progress === undefined || (value.performance !== undefined && value.metrics !== undefined && isProgress(value.progress))) &&
    (value.observationUnavailableSince === undefined || (value.controller === undefined && date(value.observationUnavailableSince))) &&
    (value.controller === undefined || isCaseReport(value.controller)) &&
    (value.last === undefined || (record(value.last) && id(value.last.runId) && stage(value.last.stage))) &&
    Array.isArray(value.tickets) && value.tickets.every((item: unknown) => record(item) && id(item.number) && stage(item.stage) &&
      optionalId(item.runId) && duration(item.claimMinutes) && (item.postCiMinutes === undefined || count(item.postCiMinutes)) &&
      (item.handoffFrom === undefined || (item.stage === "ready" && id(item.handoffFrom) && item.handoffFrom === item.runId)) &&
      (item.historyUntil === undefined || item.historyUntil === null || date(item.historyUntil))) &&
    Array.isArray(value.checkpoints) && value.checkpoints.every((item: unknown) => record(item) && id(item.source) &&
      stage(item.stage) && optionalId(item.runId)) &&
    Array.isArray(value.changes) && value.changes.length <= 12 && value.changes.every((item: unknown) =>
      record(item) && id(item.number) && optionalId(item.source) && optionalId(item.ticket) &&
      (item.stage === "deployed" ? id(item.deployment) && charge(item.credits)
        : (item.stage === "deploy-failed" || item.stage === "unconfirmed") && item.deployment === undefined) &&
      (item.deployedAt === undefined || (item.stage === "deployed" && date(item.deployedAt))) &&
      optionalId(item.deploymentRun) && (item.smoke === undefined || item.smoke === "passed" || item.smoke === "failed") &&
      duration(item.claimMinutes) && duration(item.deliveryMinutes) &&
      (item.postCiMinutes === undefined || (item.stage === "deployed" && count(item.postCiMinutes))));
}

function isRepair(value: unknown): value is RepairStatus {
  return record(value) && id(value.evaluation) && (value.round === undefined || id(value.round)) && typeof value.reason === "string" &&
    ["ci", "review", "revise", "tests", "finding", "checkpoint", "continue"].includes(value.reason) &&
    (value.state === "queued" ? value.attempt === undefined :
      (value.state === "requested" || value.state === "proposed" || value.state === "stopped") && id(value.attempt));
}

function isActiveCheck(value: unknown, runId: unknown): value is ActiveCheck {
  return record(value) && id(value.id) && value.id === runId && date(value.createdAt) &&
    typeof value.status === "string" && ["queued", "in_progress", "waiting", "pending", "requested"].includes(value.status);
}

function isDelivery(value: unknown, backlog: FactoryBacklogItem[]): value is DeliveryStatus {
  return record(value) && deliveryStates.some((state) => state === value.state) &&
    (value.receipt === undefined || (value.state === "review-failed" && record(value.receipt) &&
      id(value.receipt.id) && date(value.receipt.at))) &&
    backlog.some((item) => item.kind === "pull" && item.number === value.number) &&
    ((value.state === "held" || value.state === "review-failed") && value.runId === undefined || id(value.runId)) &&
    (value.check === undefined ? value.state !== "validating"
      : (value.state === "validating" || value.state === "checks") && isActiveCheck(value.check, value.runId));
}

function isWorkOrder(value: unknown): value is ReticleWorkOrder {
  if (!record(value) || value.ticket !== 170 || value.candidate !== 2271 || !date(value.checkedAt) ||
      !reticleStates.some((state) => state === value.state) ||
      ![value.baselineRun, value.runId, value.validationRun, value.publicationRun].every((run) => run === undefined || id(run)) ||
      (value.commentCount !== undefined && (!numeric(value.commentCount) || !Number.isInteger(value.commentCount) || value.commentCount > 100)) ||
      (value.digest !== undefined && (typeof value.digest !== "string" || !/^[0-9a-f]{64}$/.test(value.digest)))) return false;
  const scan = value.discovery;
  if (scan !== undefined && !(record(scan) && numeric(scan.checked) && Number.isInteger(scan.checked) && scan.checked <= 5 &&
      typeof scan.complete === "boolean" && Array.isArray(scan.leads) && scan.leads.length <= scan.checked &&
      scan.leads.every((lead: unknown) => record(lead) && id(lead.number) && typeof lead.invited === "boolean"))) return false;
  if (!["pending", "fork-changed", "paused"].includes(String(value.state)) && !id(value.baselineRun)) return false;
  if (["building", "submitted", "build-failed", "validating", "validation-failed", "review"].includes(String(value.state)) &&
      !id(value.runId)) return false;
  if (value.state === "checking" || value.state === "validating") {
    return isActiveCheck(value.check, value.state === "checking" ? value.baselineRun : value.validationRun);
  }
  if (["publishing", "published", "publish-failed"].includes(String(value.state))) {
    return id(value.runId) && id(value.validationRun) && id(value.publicationRun) &&
      (value.state === "publishing" ? isActiveCheck(value.check, value.publicationRun) : value.check === undefined);
  }
  if (value.check !== undefined) return false;
  if (value.state === "fork-ready") return id(value.runId) && id(value.validationRun) && value.digest !== undefined;
  if (value.state === "review" || value.state === "validation-failed") return id(value.runId) && id(value.validationRun);
  return true;
}

function isProject(value: unknown): value is FactoryProjectSnapshot {
  return record(value) && typeof value.id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.id) &&
    typeof value.name === "string" && repositoryName(value.repository) &&
    (value.upstream === null || repositoryName(value.upstream)) &&
    (value.mode === "reviewed-repair" || value.mode === "staged-review" || (value.mode === "staged-repair" &&
      value.id === "reticle" && value.repository === "sidagarwal-labs/reticle" && value.upstream === "reticlehq/reticle")) &&
    (value.baseline === undefined || (typeof value.baseline === "string" && /^[a-f0-9]{40}$/.test(value.baseline))) &&
    isPolicy(value.policy) && isBudget(value.budget) &&
    Array.isArray(value.backlog) && value.backlog.every(isBacklogItem) &&
    (value.workOrder === undefined || (value.mode === "staged-repair" && value.policy.recurring && isWorkOrder(value.workOrder))) &&
    (value.delivery === undefined || (value.id === "portfolio" && value.mode === "reviewed-repair" &&
      value.policy.recurring && value.policy.autoMerge === true && isDelivery(value.delivery, value.backlog))) &&
    (value.scout === undefined || (!value.policy.paused && value.id === "mcp-typescript-sdk" && value.mode === "staged-review" &&
      value.upstream === "modelcontextprotocol/typescript-sdk" && isScout(value.scout) &&
      value.backlog.some((item) => item.kind === "issues" && item.number === 146))) &&
    (value.learning === undefined || (value.id === "portfolio" && isLearningBrief(value.learning))) &&
    (value.memory === undefined || (value.id === "portfolio" && isMemory(value.memory))) &&
    (value.flow === undefined || (value.id === "portfolio" && isFlow(value.flow))) &&
    (value.repair === undefined || (value.id === "portfolio" && value.mode === "reviewed-repair" &&
      value.policy.recurring && value.policy.autoMerge === true && isRepair(value.repair))) &&
    Array.isArray(value.runs) && value.runs.every(isRun);
}

function isProjectList(value: unknown): value is FactoryProjectSnapshot[] {
  return Array.isArray(value) && value.length > 0 && value.every(isProject) &&
    new Set(value.map((project) => project.id)).size === value.length;
}

function isContributionWatch(value: unknown): value is ContributionWatch {
  if (!record(value) || Object.keys(value).length !== 4) return false;
  const common = value.state === "paused" || value.state === "unverified" || value.state === "review";
  return (value.id === "spec-kit" && value.repository === "github/spec-kit" && value.ticket === 232 &&
    (common || value.state === "discussion" || value.state === "closed")) ||
    (value.id === "sentence-transformers" && value.repository === "huggingface/sentence-transformers" && value.ticket === 233 &&
      (common || value.state === "overlap" || value.state === "compare"));
}

function isStagedCheck(value: unknown): value is StagedCheck {
  return record(value) && id(value.source) && id(value.run) && value.source !== value.run &&
    (value.state === "checking" || value.state === "sign-off" || value.state === "inspect");
}

function isContributionProgress(value: unknown): value is ContributionProgress {
  if (!record(value) || !count(value.assignments) || !charge(value.credits) ||
      (value.id !== "spec-kit" && value.id !== "sentence-transformers")) return false;
  const team = value.team;
  if (record(team) && team.base !== undefined) {
    const base = team.base;
    const revision = (sha: unknown) => typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha);
    if (!record(base) || !revision(base.pin)) return false;
    if (base.state === "held" || base.state === "off" || base.state === "unknown") {
      if (base.fork !== undefined || base.upstream !== undefined) return false;
    } else if (!revision(base.fork) || !revision(base.upstream) ||
        base.state !== (base.fork !== base.upstream ? "out-of-sync" : base.fork !== base.pin ? "review-base" : "current")) return false;
  }
  if (team !== undefined && (!record(team) || typeof team.enabled !== "boolean" || !id(team.limit) || !charge(team.used) ||
      (team.check !== undefined && !isStagedCheck(team.check)))) return false;
  const data = value.activity;
  if (data === null) return true;
  return record(data) && count(data.open) && Array.isArray(data.pulls) && data.pulls.length === Math.min(4, data.open) &&
    new Set(data.pulls.map((pr) => pr?.number)).size === data.pulls.length &&
    data.pulls.every((pr: unknown) => record(pr) && id(pr.number) && typeof pr.draft === "boolean" &&
      typeof pr.head === "string" && /^[a-f0-9]{40}$/.test(pr.head) &&
      reviewStates.some((state) => state === pr.review) && checkStates.some((state) => state === pr.checks) &&
      (pr.approvals === undefined ? pr.checks !== "approval" :
        (pr.checks === "approval" ? id(pr.approvals) : pr.checks === "inspect" && count(pr.approvals)))) &&
    (data.last === undefined || (record(data.last) && id(data.last.number) && typeof data.last.merged === "boolean")) &&
    Array.isArray(data.leads) && data.leads.length <= 3 &&
    data.leads.every((lead: unknown) => record(lead) && id(lead.number) && typeof lead.invited === "boolean" && count(lead.comments));
}

function isMaintenance(value: unknown, projects: FactoryProjectSnapshot[], local: boolean): value is MaintenanceReport {
  const ids = new Set(projects.map((project) => project.id));
  if (local) ids.add("looped-compute-budget");
  const room = (entry: unknown): entry is RoomHealth => record(entry) && typeof entry.id === "string" && ids.has(entry.id) &&
    healthStates.some((state) => state === entry.state) && date(entry.since) &&
    (entry.runId === undefined || id(entry.runId)) && (entry.probe === undefined || id(entry.probe));
  const held = record(value) && Array.isArray(value.unreviewed) ? value.unreviewed : null;
  return record(value) && typeof value.enabled === "boolean" && Array.isArray(value.rooms) &&
    value.rooms.length === ids.size && value.rooms.every(room) && new Set(value.rooms.map((r) => r.id)).size === ids.size &&
    Array.isArray(value.lessons) && value.lessons.length <= 12 && value.lessons.every((entry: unknown) =>
      record(entry) && date(entry.until) && healthStates.some((state) => state === entry.next) && room(entry)) &&
    held !== null && held.length <= 5 && held.every(id) &&
    (value.handoffs === undefined || (Array.isArray(value.handoffs) && value.handoffs.length <= held.length &&
      new Set(value.handoffs.map((item) => item?.source)).size === value.handoffs.length &&
      value.handoffs.every((item: unknown) => record(item) && id(item.source) && held.includes(item.source) && date(item.expiresAt) &&
        typeof item.base === "string" && /^[a-f0-9]{40}$/.test(item.base) && typeof item.digest === "string" && /^[a-f0-9]{64}$/.test(item.digest)))) &&
    record(value.noChange) && count(value.noChange.count) && count(value.noChange.minutes) && charge(value.noChange.credits) &&
    (value.slowest === undefined || (record(value.slowest) && id(value.slowest.runId) && count(value.slowest.minutes))) &&
    Array.isArray(value.attempts) && value.attempts.length <= 7 && value.attempts.every((entry: unknown) =>
      record(entry) && id(entry.runId) && id(entry.source) && maintenanceKinds.some((kind) => kind === entry.kind) &&
      (entry.notStarted === undefined || (entry.notStarted === true && entry.state === "stopped" && entry.check === undefined)) &&
      evaluationStates.some((state) => state === entry.state) && (entry.check === undefined
        ? entry.state !== "checking" && entry.state !== "sign-off" : id(entry.check)));
}

export function isFactorySnapshot(value: unknown): value is FactorySnapshot {
  if (!record(value) || value.version !== 1 || value.repository !== "sidagarwal-labs/portfolio" ||
      !date(value.generatedAt) || !isPolicy(value.policy) || !isBudget(value.budget) ||
      !Array.isArray(value.backlog) || !value.backlog.every(isBacklogItem) ||
      !Array.isArray(value.runs) || !value.runs.every(isRun)) return false;
  if (value.calibrationReport !== undefined && value.calibrationReport !== calibrationRepository) return false;
  const local = value.localResearch;
  if (local !== undefined && (!record(local) || local.id !== "looped-compute-budget" ||
      local.repository !== "sidagarwal-labs/looped-compute-budget" || local.ticket !== 177 ||
      typeof local.enabled !== "boolean" || (local.enabled && !value.policy.recurring))) return false;
  const watches = value.contributionWatches;
  const progress = value.contributionProgress;
  const benchmark = value.benchmarkWatch;
  if (value.projects === undefined) return value.maintenance === undefined && watches === undefined && progress === undefined && benchmark === undefined;
  if (!isProjectList(value.projects)) return false;
  const projects = value.projects;
  if (benchmark !== undefined && (!record(benchmark) || Object.keys(benchmark).length !== (benchmark.check === undefined ? 4 : 5) ||
      benchmark.id !== "livebench" || benchmark.repository !== "LiveBench/LiveBench" || benchmark.issue !== 638 ||
      typeof benchmark.state !== "string" || !Object.keys(benchmarkStates).includes(benchmark.state) ||
      (!value.policy.recurring && benchmark.state !== "paused") || projects.some((p) => p.id === benchmark.id))) return false;
  if (benchmark?.check !== undefined) {
    const check = benchmark.check;
    const source = projects.find((project) => project.id === "portfolio")?.runs.find((run) => run.assignment === 258);
    if (!isStagedCheck(check) || source?.id !== check.source || source.attempt !== 1 ||
        source.status !== "completed" || source.conclusion !== "success" || ["unverified", "paused"].includes(String(benchmark.state))) return false;
  }
  if (projects.some((p) => p.flow?.progress && p.flow.progress.daily[0].at !== value.generatedAt)) return false;
  if (projects.some((p) => p.flow?.controller && p.flow.controller.at !== value.generatedAt)) return false;
  if (watches !== undefined && (!Array.isArray(watches) || !watches.every(isContributionWatch) ||
      new Set(watches.map((w) => w.id)).size !== watches.length ||
      watches.some((w) => projects.some((p) => p.id === w.id)) ||
      (!value.policy.recurring && watches.some((w) => w.state !== "paused")))) return false;
  if (progress !== undefined && (!Array.isArray(watches) || !Array.isArray(progress) || !progress.every(isContributionProgress) ||
      new Set(progress.map((p) => p.id)).size !== progress.length ||
      progress.some((p) => !watches.some((w) => w.id === p.id && w.state !== "paused" && w.state !== "unverified")))) return false;
  return value.maintenance === undefined || isMaintenance(value.maintenance, projects, local !== undefined);
}

export function observedModels(runs: FactoryRun[]): ModelUsage[] {
  const result = new Map<string, ModelUsage>();
  for (const run of runs) for (const model of run.models) {
    const key = `${model.phase}:${model.model}`;
    const previous = result.get(key);
    result.set(key, {
      ...model,
      requests: model.requests + (previous?.requests ?? 0),
      credits: model.credits === null || previous?.credits === null ? null : model.credits + (previous?.credits ?? 0)
    });
  }
  return [...result.values()].sort((a, b) => (b.credits ?? 0) - (a.credits ?? 0));
}
