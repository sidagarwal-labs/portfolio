export const factoryRepository = "https://github.com/sidagarwal-labs/portfolio";
export const factorySnapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json";

type ModelUsage = { model: string; phase: string; requests: number; credits: number | null };
export type FactoryRun = {
  id: number;
  attempt: number;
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
  jobs: { name: string; status: string; conclusion: string | null; currentSteps: string[] }[];
};
export type FactorySnapshot = {
  version: 1;
  repository: "sidagarwal-labs/portfolio";
  generatedAt: string;
  policy: {
    recurring: boolean;
    dailyLimit: number;
    jobLimit: number;
    detectionLimit: number;
    roles: { role: string; model: string }[];
  };
  budget: {
    knownCredits: number;
    complete: boolean;
    state: "unknown" | "over-limit" | "below-limit";
    nextEligibleAt: string | null;
  };
  backlog: { number: number; title: string; kind: "pull" | "issues" }[];
  runs: FactoryRun[];
};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const id = (value: unknown) => numeric(value) && Number.isSafeInteger(value) && value > 0;
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const charge = (value: unknown) => value === null || numeric(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";

export function isFactorySnapshot(value: unknown): value is FactorySnapshot {
  if (!record(value) || value.version !== 1 || value.repository !== "sidagarwal-labs/portfolio" ||
      !date(value.generatedAt) || !record(value.policy) || !record(value.budget)) return false;
  const { policy, budget } = value;
  return typeof policy.recurring === "boolean" &&
    numeric(policy.dailyLimit) && policy.dailyLimit > 0 && numeric(policy.jobLimit) && numeric(policy.detectionLimit) &&
    Array.isArray(policy.roles) && policy.roles.every((role: unknown) => record(role) && typeof role.role === "string" && typeof role.model === "string") &&
    numeric(budget.knownCredits) && typeof budget.complete === "boolean" &&
    typeof budget.state === "string" && ["unknown", "over-limit", "below-limit"].includes(budget.state) &&
    (budget.nextEligibleAt === null || date(budget.nextEligibleAt)) &&
    Array.isArray(value.backlog) && value.backlog.every((item: unknown) =>
      record(item) && id(item.number) && typeof item.title === "string" && typeof item.kind === "string" && ["pull", "issues"].includes(item.kind)) &&
    Array.isArray(value.runs) && value.runs.every((run: unknown) => record(run) &&
      id(run.id) && id(run.attempt) && date(run.createdAt) && date(run.updatedAt) && typeof run.status === "string" &&
      nullableText(run.conclusion) && typeof run.branch === "string" && charge(run.credits) &&
      charge(run.agentCredits) && charge(run.detectionCredits) && numeric(run.knownCredits) &&
      typeof run.modelsComplete === "boolean" && Array.isArray(run.models) &&
      run.models.every((model: unknown) => record(model) && typeof model.model === "string" &&
        typeof model.phase === "string" && ["agent", "detection"].includes(model.phase) && id(model.requests) && charge(model.credits)) &&
      Array.isArray(run.jobs) && run.jobs.every((job: unknown) => record(job) &&
        typeof job.name === "string" && typeof job.status === "string" && nullableText(job.conclusion) &&
        Array.isArray(job.currentSteps) && job.currentSteps.every((step: unknown) => typeof step === "string")));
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
