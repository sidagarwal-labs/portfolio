export const factoryRepository = "https://github.com/sidagarwal-labs/portfolio";
export const factorySnapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json";
export const researchSignalUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/research.json";
export type ResearchSignal = { phase: "training" | "experimenting" | "waiting" | "completed" | "stopped" | "unreported"; reportedAt: string };

type ModelUsage = { model: string; phase: string; requests: number; credits: number | null };
type FactoryPolicy = {
  recurring: boolean;
  paused?: boolean;
  autoMerge?: boolean;
  dailyLimit: number;
  jobLimit: number;
  detectionLimit: number;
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
};
type RepairStatus = {
  reason: "ci" | "review" | "revise" | "tests" | "finding" | "checkpoint";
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
const flowStages = [
  "ready", "claimed", "inspect", "conflict", "supervised", "held", "finding", "awaiting-ci", "review",
  "sign-off", "stranded", "investigate", "incomplete", "no-op", "working", "idle", "not-started",
  "deployed", "deploy-failed", "unconfirmed"
] as const;
export type FlowStage = typeof flowStages[number];
export type PortfolioFlow = {
  tickets: { number: number; stage: FlowStage; runId?: number; claimMinutes?: number | null }[];
  checkpoints: { source: number; stage: FlowStage; runId?: number }[];
  changes: {
    number: number;
    stage: "deployed" | "deploy-failed" | "unconfirmed";
    source?: number;
    ticket?: number;
    deployment?: number;
    claimMinutes?: number | null;
    deliveryMinutes?: number | null;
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
  assignment?: 230 | 232 | 233;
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
  contributionWatches?: ContributionWatch[];
  maintenance?: MaintenanceReport;
};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const id = (value: unknown) => numeric(value) && Number.isSafeInteger(value) && value > 0;
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const charge = (value: unknown) => value === null || numeric(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";
const repositoryName = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(value);

export function isResearchSignal(value: unknown): value is ResearchSignal {
  return record(value) && Object.keys(value).length === 2 &&
    (value.phase === "training" || value.phase === "experimenting" || value.phase === "waiting" || value.phase === "completed" || value.phase === "stopped" || value.phase === "unreported") &&
    typeof value.reportedAt === "string" && date(value.reportedAt) && new Date(value.reportedAt).toISOString() === value.reportedAt;
}

function isPolicy(value: unknown): value is FactoryPolicy {
  return record(value) && typeof value.recurring === "boolean" &&
    (value.paused === undefined || value.paused === false || (value.paused === true && !value.recurring)) &&
    (value.autoMerge === undefined || typeof value.autoMerge === "boolean") &&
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
      (value.assignment === 230 || value.assignment === 232 || value.assignment === 233))) &&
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

function isFlow(value: unknown): value is PortfolioFlow {
  const stage = (input: unknown) => flowStages.some((name) => name === input);
  const optionalId = (input: unknown) => input === undefined || id(input);
  const duration = (input: unknown) => input === undefined || input === null || (numeric(input) && Number.isSafeInteger(input));
  return record(value) && (value.duplicateCI === null || (numeric(value.duplicateCI) && Number.isSafeInteger(value.duplicateCI))) &&
    (value.last === undefined || (record(value.last) && id(value.last.runId) && stage(value.last.stage))) &&
    Array.isArray(value.tickets) && value.tickets.every((item: unknown) => record(item) && id(item.number) && stage(item.stage) &&
      optionalId(item.runId) && duration(item.claimMinutes)) &&
    Array.isArray(value.checkpoints) && value.checkpoints.every((item: unknown) => record(item) && id(item.source) &&
      stage(item.stage) && optionalId(item.runId)) &&
    Array.isArray(value.changes) && value.changes.length <= 12 && value.changes.every((item: unknown) =>
      record(item) && id(item.number) && optionalId(item.source) && optionalId(item.ticket) &&
      (item.stage === "deployed" ? id(item.deployment) && charge(item.credits)
        : (item.stage === "deploy-failed" || item.stage === "unconfirmed") && item.deployment === undefined) &&
      duration(item.claimMinutes) && duration(item.deliveryMinutes));
}

function isRepair(value: unknown): value is RepairStatus {
  return record(value) && id(value.evaluation) && (value.round === undefined || id(value.round)) && typeof value.reason === "string" &&
    ["ci", "review", "revise", "tests", "finding", "checkpoint"].includes(value.reason) &&
    (value.state === "queued" ? value.attempt === undefined :
      (value.state === "requested" || value.state === "proposed" || value.state === "stopped") && id(value.attempt));
}

function isActiveCheck(value: unknown, runId: unknown): value is ActiveCheck {
  return record(value) && id(value.id) && value.id === runId && date(value.createdAt) &&
    typeof value.status === "string" && ["queued", "in_progress", "waiting", "pending", "requested"].includes(value.status);
}

function isDelivery(value: unknown, backlog: FactoryBacklogItem[]): value is DeliveryStatus {
  return record(value) && deliveryStates.some((state) => state === value.state) &&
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

function isMaintenance(value: unknown, projects: FactoryProjectSnapshot[], local: boolean): value is MaintenanceReport {
  const ids = new Set(projects.map((project) => project.id));
  if (local) ids.add("looped-compute-budget");
  const count = (n: unknown) => numeric(n) && Number.isSafeInteger(n);
  const room = (entry: unknown): entry is RoomHealth => record(entry) && typeof entry.id === "string" && ids.has(entry.id) &&
    healthStates.some((state) => state === entry.state) && date(entry.since) &&
    (entry.runId === undefined || id(entry.runId)) && (entry.probe === undefined || id(entry.probe));
  return record(value) && typeof value.enabled === "boolean" && Array.isArray(value.rooms) &&
    value.rooms.length === ids.size && value.rooms.every(room) && new Set(value.rooms.map((r) => r.id)).size === ids.size &&
    Array.isArray(value.lessons) && value.lessons.length <= 12 && value.lessons.every((entry: unknown) =>
      record(entry) && date(entry.until) && healthStates.some((state) => state === entry.next) && room(entry)) &&
    Array.isArray(value.unreviewed) && value.unreviewed.length <= 5 && value.unreviewed.every(id) &&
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
  const local = value.localResearch;
  if (local !== undefined && (!record(local) || local.id !== "looped-compute-budget" ||
      local.repository !== "sidagarwal-labs/looped-compute-budget" || local.ticket !== 177 ||
      typeof local.enabled !== "boolean" || (local.enabled && !value.policy.recurring))) return false;
  const watches = value.contributionWatches;
  if (value.projects === undefined) return value.maintenance === undefined && watches === undefined;
  if (!isProjectList(value.projects)) return false;
  const projects = value.projects;
  if (watches !== undefined && (!Array.isArray(watches) || !watches.every(isContributionWatch) ||
      new Set(watches.map((w) => w.id)).size !== watches.length ||
      watches.some((w) => projects.some((p) => p.id === w.id)) ||
      (!value.policy.recurring && watches.some((w) => w.state !== "paused")))) return false;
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
