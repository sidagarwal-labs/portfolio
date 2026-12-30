import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSnapshot, calculateBudget, collectRunMetadata, detectorOverrun, parallelEnabled, readModels, readPolicy, repository, roomBudget, roomReservation, runMetadataQuery, teamReservation } from "./factory-dashboard.mjs";
import { pilotIssue, scoutRecord } from "./factory-pilot.mjs";
import { discoveryMemory, recentStops, stopLessons } from "./factory-memory.mjs";

const day = 86_400_000;
const notStartedJobStatuses = new Set(["queued", "pending", "requested", "waiting"]);
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const repo = /^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9._-]*$/;
const parse = (value) => JSON.parse(value.replace(/^\uFEFF/, ""));
const api = (...args) => parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }));

export function validateProjects(catalog) {
  if (catalog?.version !== 1 || !Number.isSafeInteger(catalog.dailyLimit) || catalog.dailyLimit <= 0 ||
      !Array.isArray(catalog.projects) || !catalog.projects.length) throw new Error("Invalid factory project catalog.");
  const ids = new Set();
  const workflows = new Set();
  const repositories = new Set();
  for (const project of catalog.projects) {
    if (!slug.test(project.id) || typeof project.name !== "string" || !project.name.trim() || project.name.length > 80 ||
        (project.paused !== undefined && typeof project.paused !== "boolean") ||
        !repo.test(project.repository) || !project.repository.startsWith("sidagarwal-labs/") ||
        !/^[a-z0-9-]+\.lock\.yml$/.test(project.workflow) ||
        !Array.isArray(project.roles) || !project.roles.length || project.roles.some((role) => !slug.test(role)) ||
        ids.has(project.id) || workflows.has(project.workflow) || repositories.has(project.repository)) {
      throw new Error("Factory projects require unique, explicit owned repositories and workflows.");
    }
    if (project.repository === repository) {
      if (project.id !== "portfolio" || project.upstream !== null || project.mode !== "reviewed-repair" || project.paused) {
        throw new Error("Invalid portfolio project policy.");
      }
    } else if (project.id === "reticle") {
      if (project.repository !== "sidagarwal-labs/reticle" || project.upstream !== "reticlehq/reticle" ||
          project.workflow !== "reticle-factory.lock.yml" || project.mode !== "staged-repair" ||
          !/^[a-f0-9]{40}$/.test(project.baseline) || !Number.isSafeInteger(project.ticket) || project.ticket < 1 ||
          !Number.isSafeInteger(project.candidate) || project.candidate < 1) throw new Error("Invalid Reticle fork or work order.");
    } else if (project.mode !== "staged-review" || !repo.test(project.upstream) ||
        !/^[a-f0-9]{40}$/.test(project.baseline) || project.upstream === project.repository) {
      throw new Error("External projects require a pinned baseline, explicit upstream, and staged-review policy.");
    }
    ids.add(project.id);
    workflows.add(project.workflow);
    repositories.add(project.repository);
  }
  if (!ids.has("portfolio")) throw new Error("The shared ledger must retain the portfolio.");
  if (catalog.calibrationReport !== undefined && (catalog.calibrationReport !== "sidagarwal-labs/fourteen-nights" ||
      ids.has("fourteen-nights") || repositories.has(catalog.calibrationReport))) {
    throw new Error("Invalid read-only calibration report.");
  }
  const local = catalog.localResearch;
  if (local !== undefined && (local?.id !== "looped-compute-budget" ||
      local.repository !== "sidagarwal-labs/looped-compute-budget" || local.ticket !== 177 ||
      ids.has(local.id) || repositories.has(local.repository))) {
    throw new Error("Invalid local research order.");
  }
  if (catalog.contributionWatches !== undefined) {
    if (!Array.isArray(catalog.contributionWatches)) throw new Error("Invalid contribution watches.");
    for (const watch of catalog.contributionWatches) {
      const spec = watch?.id === "spec-kit" && watch.repository === "github/spec-kit" && watch.ticket === 232;
      const retrieval = watch?.id === "sentence-transformers" && watch.repository === "huggingface/sentence-transformers" && watch.ticket === 233;
      if (!(spec || retrieval) || ids.has(watch.id) || Object.keys(watch).length !== 3) {
        throw new Error("Invalid contribution watch.");
      }
      ids.add(watch.id);
    }
  }
  const benchmark = catalog.benchmarkWatch;
  if (benchmark !== undefined && (benchmark?.id !== "livebench" || benchmark.repository !== "LiveBench/LiveBench" ||
      benchmark.issue !== 638 || typeof benchmark.paused !== "boolean" || Object.keys(benchmark).length !== 4 ||
      ids.has(benchmark.id))) throw new Error("Invalid benchmark watch.");
  return catalog;
}

export async function projectCatalog() {
  return validateProjects(parse(await readFile(new URL("../.github/factory-projects.json", import.meta.url), "utf8")));
}

export function projectItems(items, projectId) {
  return items.filter((item) => {
    const labels = (item.labels ?? []).map((label) => typeof label === "string" ? label : label.name)
      .filter((name) => name.startsWith("factory-project:"));
    return labels.length === 0 ? projectId === "portfolio" : labels.length === 1 && labels[0] === `factory-project:${projectId}`;
  });
}

export function selectPilot({ catalog, projectId, issue, items }) {
  const project = validateProjects(catalog).projects.find((entry) => entry.id === projectId);
  if (!project || !["staged-review", "staged-repair"].includes(project.mode)) throw new Error("This project is not allowlisted for a staged pilot.");
  if (project.paused) throw new Error("This project is paused.");
  if (!/^[1-9]\d*$/.test(issue) || !Number.isSafeInteger(Number(issue))) throw new Error("Select an approved pilot issue.");
  const item = projectItems(items, projectId).find((entry) => entry.number === Number(issue) && !entry.pull_request &&
    (project.mode !== "staged-repair" || (project.ticket === entry.number && entry.user?.login === "sidagarwal-labs")) &&
    entry.state === "open" && entry.labels.some((label) => (typeof label === "string" ? label : label.name) === "factory-pilot-approved"));
  if (!item) throw new Error("The pilot requires an open, project-specific, explicitly approved controller issue.");
  return project;
}

export function admissionMetadata(metadata, { currentRunId, currentJob, requireCurrent = true, jobsByRun, report, modelsByRun, partner, now = Date.now() }) {
  const current = metadata.workflow_runs.find((run) => run.id === currentRunId);
  if (requireCurrent && !current) throw new Error("The current admission run is absent from authoritative metadata.");
  if (current && (current.run_attempt !== 1 || current.status !== "in_progress")) {
    throw new Error("Admission cannot exclude a rerun or a completed run.");
  }
  if (current) {
    const currentJobs = jobsByRun.get(currentRunId);
    const queueJobs = Array.isArray(currentJobs) ? currentJobs.filter((job) => job.name === "queue") : [];
    const inferenceJobs = Array.isArray(currentJobs) ? currentJobs.filter((job) => ["agent", "detection"].includes(job.name)) : [];
    const uniqueInferenceJobs = Array.isArray(currentJobs) &&
      (inferenceJobs.length === 0 || inferenceJobs.length === 2) &&
      ["agent", "detection"].every((name) => currentJobs.filter((job) => job.name === name).length <= 1);
    const inferenceNotStarted = uniqueInferenceJobs && inferenceJobs.every((job) =>
      notStartedJobStatuses.has(job.status) || (job.status === "completed" && job.conclusion === "skipped"));
    if (currentJob !== "queue" || queueJobs.length !== 1 || queueJobs[0].status !== "in_progress" || !inferenceNotStarted) {
      const jobStatus = (jobs, name) => {
        const matches = Array.isArray(jobs) ? jobs.filter((job) => job.name === name) : [];
        return matches.length === 1 ? matches[0].status : matches.length ? `duplicate(${matches.length})` : "missing";
      };
      throw new Error(
        `Admission requires the current queue job in progress before inference starts ` +
        `(run=${current.status}, job=${currentJob || "missing"}, queue=${jobStatus(currentJobs, "queue")}, ` +
        `agent=${jobStatus(currentJobs, "agent")}, detection=${jobStatus(currentJobs, "detection")}).`
      );
    }
  }
  const assertNoInferenceCharges = (runId) => {
    const usage = report.runs.find((entry) => entry.run_id === runId);
    if ((usage && (usage.aic_coverage !== "available" || usage.aic !== 0)) ||
        (modelsByRun.get(runId)?.models.length ?? 0) > 0) {
      throw new Error("Unstarted admission work contradicts recorded inference charges.");
    }
  };
  if (partner) {
    const run = metadata.workflow_runs.find((entry) => entry.id === partner.runId);
    const jobs = jobsByRun.get(partner.runId);
    if (!current || !run || run === current || run.run_attempt !== 1 || run.status !== "in_progress" ||
        run.actor !== "github-actions[bot]" || run.event !== "workflow_dispatch" || run.head_branch !== "main" ||
        run.head_sha !== partner.base || current.head_sha !== partner.base ||
        run.display_title !== `Portfolio ${partner.companion ? "repair" : "order"} ${partner.key}` || !(partner.expiresAt > now) ||
        (partner.companion && (current.display_title !== `Portfolio order ${partner.companion} peer ${partner.runId}` ||
          !jobs?.some((job) => job.name === "queue" && job.head_sha === partner.base && job.conclusion === "success" &&
            job.steps?.some((step) => step.name === `Pair with ${partner.companion}` && step.conclusion === "success")))) ||
        !jobs?.some((job) => job.name === "agent" && job.head_sha === partner.base && job.status === "in_progress") ||
        !jobs.some((job) => job.name === "queue" && job.conclusion === "success" && job.head_sha === partner.base &&
          job.steps.some((step) => step.name === "Confirm paired reservation" && step.conclusion === "success"))) {
      throw new Error("The reserved Portfolio partner is missing, expired or no longer active.");
    }
  }
  const excluded = metadata.workflow_runs.filter((run) => {
    if (partner && run.id === partner.runId) return true;
    if (run.id === currentRunId) {
      assertNoInferenceCharges(run.id);
      return true;
    }
    const jobs = jobsByRun.get(run.id);
    const waitingStatus = ["queued", "requested", "waiting", "pending"].includes(run.status);
    const waiting = run.run_attempt === 1 && waitingStatus &&
      Array.isArray(jobs) && ["agent", "detection"].every((name) => {
        const matches = jobs.filter((job) => job.name === name);
        return matches.length === 1 &&
          (notStartedJobStatuses.has(matches[0].status) ||
            (matches[0].status === "completed" && matches[0].conclusion === "skipped"));
      });
    if (!waiting) return false;
    assertNoInferenceCharges(run.id);
    return true;
  });
  const excludedIds = new Set(excluded.map((run) => run.id));
  return {
    total_count: metadata.total_count - excluded.length,
    workflow_runs: metadata.workflow_runs.filter((run) => !excludedIds.has(run.id))
  };
}

// These owner tickets opt into observation, never paid admission.
export function observationOrder({ id, repository, ticket }, items, recurring) {
  const orders = items.filter((item) => item.number === ticket);
  const [order] = orders;
  const labels = order?.labels?.map((label) => label.name) ?? [];
  const enabled = recurring === true && orders.length === 1 && order.state === "open" &&
    !order.pull_request && order.locked === false && order.user?.login === "sidagarwal-labs" &&
    order.author_association === "OWNER" && labels.length === 2 &&
    labels.includes("software-factory") && labels.includes(`factory-project:${id}`);
  return { id, repository, ticket, enabled };
}

async function matchingPull(github, repository, terms) {
  const { data: matches } = await github.rest.search.issuesAndPullRequests({
    q: `repo:${repository} is:pr is:open in:title,body ${terms}`, per_page: 1
  });
  if (matches.incomplete_results !== false || !Number.isSafeInteger(matches.total_count) || matches.total_count < 0) {
    throw new Error("Incomplete contribution search.");
  }
  return matches.total_count > 0;
}

async function issueWatchState(github, repository, number, terms) {
  const [owner, repo] = repository.split("/");
  const issue = { owner, repo, issue_number: number };
  const { data } = await github.rest.issues.get(issue);
  if (data.html_url !== `https://github.com/${repository}/issues/${number}` || data.number !== number || data.pull_request ||
      !["open", "closed"].includes(data.state) || typeof data.locked !== "boolean" ||
      !Array.isArray(data.assignees) || !Array.isArray(data.labels) || !Number.isSafeInteger(data.comments) ||
      data.comments < 0) throw new Error("Invalid upstream issue evidence.");
  if (data.state === "closed") return "closed";
  if (data.locked || data.assignees.length || data.labels.length || data.comments) return "review";
  // A PR linked from the sidebar need not mention the issue in its text.
  const { data: events, headers } = await github.rest.issues.listEventsForTimeline({ ...issue, per_page: 100 });
  if (!Array.isArray(events) || headers.link?.includes('rel="next"')) throw new Error("Incomplete upstream timeline.");
  if (events.some((event) => event.event === "connected" || event.source?.issue?.pull_request)) return "review";
  return await matchingPull(github, repository, terms) ? "review" : "open";
}

// This is a public issue, not a Portfolio ticket or a fork team grant.
export async function benchmarkWatch(github, recurring) {
  const { benchmarkWatch: watch } = await projectCatalog();
  if (!watch) return undefined;
  const { id, repository, issue, paused } = watch;
  if (recurring !== true || paused) return { id, repository, issue, state: "paused" };
  try {
    const state = await issueWatchState(github, repository, issue, `("#${issue}" OR "PYTHONOPTIMIZE" OR "python -O")`);
    return { id, repository, issue, state };
  } catch (error) {
    console.warn(`Could not verify ${id} benchmark watch (${error.status ?? "incomplete evidence"}).`);
    return { id, repository, issue, state: "unverified" };
  }
}

async function contributionState(github, watch) {
  const { data: ticket } = await github.rest.issues.get({
    owner: "sidagarwal-labs", repo: "portfolio", issue_number: watch.ticket
  });
  if (!observationOrder(watch, [ticket], true).enabled) return "paused";
  if (watch.id === "spec-kit") {
    const state = await issueWatchState(github, watch.repository, 5909, '"#5909"');
    return state === "open" ? "discussion" : state;
  }
  // The evaluator already shipped. Only the worked comparison is a proposal.
  const [owner, repo] = watch.repository.split("/");
  const [feature, example, ranks] = await Promise.all([4623, 4407, 4518].map(async (number) => {
    const { data } = await github.rest.pulls.get({ owner, repo, pull_number: number });
    if (data.html_url !== `https://github.com/${watch.repository}/pull/${number}` || data.number !== number ||
        !["open", "closed"].includes(data.state) || typeof data.merged !== "boolean" || (data.merged && data.state !== "closed")) {
      throw new Error("Invalid Sentence Transformers PR evidence.");
    }
    return data;
  }));
  if (!feature.merged || await matchingPull(github, watch.repository, '"dense_weight"')) return "review";
  return example.state === "open" || ranks.state === "open" ? "overlap" : "compare";
}

export async function contributionWatches(github, recurring) {
  const { contributionWatches: watches = [] } = await projectCatalog();
  const checks = await Promise.allSettled(watches.map((watch) => recurring === true ? contributionState(github, watch) : "paused"));
  return checks.map((check, index) => {
    const watch = watches[index];
    if (check.status === "fulfilled") return { ...watch, state: check.value };
    // A public metadata outage must not suppress the other rooms or the usage ledger.
    console.warn(`Could not verify ${watch.id} contribution watch (${check.reason?.status ?? "incomplete evidence"}).`);
    return { ...watch, state: "unverified" };
  });
}

export function sharedSnapshot({ catalog, snapshots, items = [], now = Date.now() }) {
  validateProjects(catalog);
  if (!Array.isArray(snapshots) || snapshots.length !== catalog.projects.length ||
      snapshots.some((entry) => entry.policy.dailyLimit !== catalog.dailyLimit)) {
    throw new Error("Every allowlisted workflow must have evidence and the same shared daily policy.");
  }
  const runs = snapshots.flatMap((snapshot) => snapshot.runs);
  if (new Set(runs.map((run) => run.id)).size !== runs.length) throw new Error("Duplicate cross-project run identity.");
  const portfolio = snapshots[catalog.projects.findIndex((project) => project.id === "portfolio")];
  const budget = calculateBudget(runs, { now, limit: catalog.dailyLimit, windowComplete: snapshots.every((snapshot) => snapshot.budget.complete) });
  if (portfolio.budget.reservedRun && snapshots.every((entry) => entry === portfolio || entry.budget.complete)) {
    budget.reservedRun = portfolio.budget.reservedRun;
  }
  if (portfolio.budget.teams && snapshots.every((entry) => entry === portfolio || entry.budget.complete)) {
    budget.teams = portfolio.budget.teams;
  }
  budget.forkCredits = Object.fromEntries((catalog.contributionWatches ?? []).map(({ ticket }) => {
    const subset = portfolio.runs.filter((r) => r.assignment === ticket &&
      (r.status !== "completed" || Date.parse(r.updatedAt) > now - day));
    return [ticket, subset.every((r) => r.attempt === 1 && Number.isFinite(r.credits))
      ? subset.reduce((sum, run) => sum + run.credits, 0) : null];
  }));
  return {
    ...portfolio,
    ...(catalog.calibrationReport ? { calibrationReport: catalog.calibrationReport } : {}),
    ...(catalog.localResearch ? { localResearch: observationOrder(catalog.localResearch, items, portfolio.policy.recurring) } : {}),
    generatedAt: new Date(now).toISOString(),
    budget,
    runs: portfolio.runs.slice(0, 100),
    projects: catalog.projects.map((project, index) => ({
      id: project.id,
      name: project.name,
      repository: project.repository,
      upstream: project.upstream,
      mode: project.mode,
      ...("baseline" in project ? { baseline: project.baseline } : {}),
      policy: project.paused ? { ...snapshots[index].policy, recurring: false, paused: true } : snapshots[index].policy,
      budget: snapshots[index].budget,
      backlog: snapshots[index].backlog,
      // The publisher trims the Portfolio list only after computing the
      // seven-day delivery projection. Older usage must not become "unknown"
      // merely because it fell off the display.
      runs: snapshots[index].runs.filter((run, position) =>
        position < 100 || (project.id === "portfolio" && Date.parse(run.createdAt) >= now - 7 * day))
    }))
  };
}

export function teamAllocation(snapshot, project, requestPair = false, partnerCredits = null, extra = 0) {
  const policy = snapshot.projects.find((entry) => entry.id === project)?.policy;
  if (!policy || policy.paused || policy.dailyLimit !== snapshot.policy.dailyLimit ||
      (project !== "portfolio" && (requestPair || partnerCredits !== null))) throw new Error("Invalid team reservation.");
  const capacity = teamReservation(policy);
  const available = snapshot.policy.dailyLimit - snapshot.budget.knownCredits - extra;
  const paired = partnerCredits === null && requestPair && available >= 2 * capacity;
  const reserved = capacity + (partnerCredits !== null ? Math.max(capacity, partnerCredits) : paired ? capacity : 0);
  if (reserved > available) throw new Error(`Insufficient shared capacity for ${reserved} reserved ${project} credits.`);
  return { paired, reserved };
}

export function fundRoom(snapshot, project, controls) {
  const { room, requestPair, partnerCredits = null } = controls;
  const parallel = project === "portfolio" && snapshot.policy.recurring === true && parallelEnabled(controls);
  if ((requestPair || partnerCredits !== null) && !parallel) throw new Error("Parallel Portfolio admission denied.");
  const fork = room === "232" || room === "233";
  if (fork && (project !== "portfolio" || requestPair || partnerCredits !== null || !roomBudget(snapshot, room))) {
    throw new Error("Fork reservation exceeds its room allowance or requested a peer.");
  }
  // A Portfolio peer's primary has already been checked and removed by
  // admissionMetadata. teamAllocation charges that reservation separately.
  const extra = parallel && controls.coordinated === true && room ? roomReservation(snapshot, room) : null;
  if ((!snapshot.budget.complete || snapshot.budget.state !== "below-limit") && extra === null) {
    throw new Error(`Shared paid admission denied: ${snapshot.budget.state}; ${snapshot.budget.knownCredits} known credits.`);
  }
  return teamAllocation(snapshot, project, requestPair, partnerCredits, extra ?? 0);
}

export async function collectProjects(outputRoot, { admissionProject = null, currentRunId = null, partner } = {}) {
  const catalog = await projectCatalog();
  const selected = catalog.projects.find((project) => project.id === admissionProject);
  if (admissionProject && (!selected || selected.paused || !Number.isSafeInteger(currentRunId) || currentRunId <= 0)) {
    throw new Error("Admission requires an allowlisted project and current run identity.");
  }
  const items = api("--paginate", "--slurp", `repos/${repository}/issues?state=open&labels=software-factory&per_page=100`).flat();
  const snapshots = [];
  let memory;
  let currentFound = false;
  let observedPartner = 0;
  await mkdir(outputRoot, { recursive: true });
  for (const project of catalog.projects) {
    const directory = path.join(outputRoot, project.id);
    await mkdir(directory, { recursive: true });
    const metadata = collectRunMetadata((page) => api(
      `repos/${repository}/actions/workflows/${project.workflow}/runs?per_page=100&page=${page}`,
      "--jq", runMetadataQuery
    ));
    const current = metadata.workflow_runs.find((run) => run.id === currentRunId);
    if (current) {
      if (project.id !== admissionProject) throw new Error("Admission run belongs to a different project.");
      currentFound = true;
    }
    // An empty history is zero only after a successful authoritative metadata query.
    const deliveryWindow = !admissionProject && project.id === "portfolio";
    const stops = project.id === "portfolio" ? recentStops(metadata.workflow_runs) : [];
    const briefStops = admissionProject === "portfolio" && process.env.FACTORY_ROOM === "portfolio" ? stops.slice(0, 3) : [];
    const report = metadata.total_count === 0 ? { runs: [] } : parse(execFileSync("gh", [
      "aw", "logs", project.workflow.replace(/\.lock\.yml$/, ""), "--repo", repository,
      "--start-date=-7d", "--count", deliveryWindow ? "1000" : "100", "--artifacts", "usage", "--output", directory, "--json"
    ], { encoding: "utf8", maxBuffer: (deliveryWindow ? 64 : 16) * 1024 * 1024 }));
    await writeFile(path.join(directory, "report.json"), `${JSON.stringify(report)}\n`);
    const modelsByRun = new Map();
    const jobsByRun = new Map();
    for (const run of metadata.workflow_runs) {
      if (!Number.isSafeInteger(run.id) || run.id <= 0) throw new Error("Invalid factory run ID.");
      if (report.runs.some((entry) => entry.run_id === run.id && Number(entry.run_attempt) === run.run_attempt)) {
        modelsByRun.set(run.id, await readModels(path.join(directory, `run-${run.id}`)));
      }
      if (run.status !== "completed" || Date.parse(run.updated_at) > Date.now() - (deliveryWindow ? 7 : 1) * day ||
          briefStops.includes(run)) {
        const pages = api("--paginate", "--slurp", `repos/${repository}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
        const jobs = pages.flatMap((page) => page.jobs);
        if (pages.some((page) => !Number.isSafeInteger(page.total_count) || page.total_count !== jobs.length)) {
          throw new Error("Incomplete workflow job coverage.");
        }
        jobsByRun.set(run.id, jobs);
        const observed = modelsByRun.get(run.id);
        if (observed?.detectorFailed) {
          observed.overrun = detectorOverrun(run, jobs, (id) => execFileSync("gh", [
            "api", `repos/${repository}/actions/jobs/${id}/logs`, "--allow-escape-sequences"
          ], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }));
          if (observed.overrun === null) console.warn(`Missing detector charge for ${run.id}; coverage is incomplete.`);
        }
      }
    }
    if (partner && project.id === "portfolio") {
      const billing = report.runs.find((entry) => entry.run_id === partner.runId);
      const usage = modelsByRun.get(partner.runId)?.models ?? [];
      observedPartner = Math.max(billing?.aic ?? 0, usage.reduce((sum, model) => sum + (model.credits ?? 0), 0));
      if (!Number.isFinite(observedPartner)) throw new Error("Invalid active partner charges.");
    }
    snapshots.push(buildSnapshot({
      metadata: admissionProject ? admissionMetadata(metadata, {
        currentRunId, currentJob: process.env.GITHUB_JOB, requireCurrent: project.id === admissionProject,
        jobsByRun, report, modelsByRun, partner: project.id === "portfolio" ? partner : undefined
      }) : metadata,
      report, modelsByRun, jobsByRun, items: projectItems(items, project.id),
      policy: await readPolicy(`.github/workflows/${project.workflow.replace(/\.lock\.yml$/, ".md")}`, project.roles),
      runLimit: Infinity
    }));
    if (deliveryWindow) {
      memory = discoveryMemory(snapshots.at(-1).runs, metadata.workflow_runs, jobsByRun);
      memory.stops = stopLessons(stops, jobsByRun);
    }
    if (briefStops.length) {
      await appendFile(process.env.GITHUB_OUTPUT, `stops=${JSON.stringify(stopLessons(briefStops, jobsByRun))}\n`);
    }
  }
  if (admissionProject && !currentFound) throw new Error("The current admission run was absent from authoritative metadata.");
  const snapshot = sharedSnapshot({ catalog, snapshots, items });
  if (memory) snapshot.projects.find((project) => project.id === "portfolio").memory = memory;
  if (admissionProject) {
    const { reserved, paired } = fundRoom(snapshot, admissionProject, {
      room: process.env.FACTORY_ROOM, parallel: process.env.FACTORY_PARALLEL === "true",
      autoMerge: process.env.FACTORY_AUTO_MERGE === "true", coordinated: process.env.FACTORY_COORDINATED === "true",
      requestPair: process.env.FACTORY_RESERVE_PAIR === "true", partnerCredits: partner ? observedPartner : null
    });
    if (paired) await appendFile(process.env.GITHUB_OUTPUT, "paired=true\n");
    console.log(`Reserved ${reserved} combined credits for ${admissionProject} admission.`);
  }
  const pilot = snapshot.projects.find((project) => project.id === "mcp-typescript-sdk");
  if (!admissionProject && pilot?.policy.recurring && pilot.backlog.some((item) => item.number === pilotIssue) &&
      items.some((item) => item.number === pilotIssue && item.labels.some((label) => label.name === "factory-pilot-approved"))) {
    const comments = api("--paginate", "--slurp", `repos/${repository}/issues/${pilotIssue}/comments?per_page=100`).flat();
    const record = scoutRecord(comments);
    if (record) {
      const { state, checkedAt, checked, candidate, runId } = record.status;
      pilot.scout = { issue: pilotIssue, commentId: record.commentId, state, checkedAt, checked, candidate, runId };
    }
  }
  await writeFile(path.join(outputRoot, "status.json"), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`factory projects: ${catalog.projects.length} projects; rolling known credits ${snapshot.budget.knownCredits.toFixed(6)}; coverage ${snapshot.budget.complete ? "complete" : "incomplete"}`);
  return snapshot;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "collect" && args.length === 1) {
    await collectProjects(args[0]);
  } else if (command === "admit" && args.length === 2) {
    if (process.env.GITHUB_RUN_ATTEMPT !== "1" || process.env.GITHUB_REPOSITORY !== repository ||
        process.env.GITHUB_JOB !== "queue") {
      throw new Error("Paid admission requires the first queue job in the controller repository.");
    }
    const partner = args[0] === "portfolio" && process.env.FACTORY_PARTNER ? parse(process.env.FACTORY_PARTNER) : undefined;
    await collectProjects(args[1], { admissionProject: args[0], currentRunId: Number(process.env.GITHUB_RUN_ID), partner });
    console.log("factory projects: shared paid admission passed; this does not authorize publication.");
  } else {
    throw new Error("Usage: node scripts/factory-projects.mjs collect <output-directory> | admit <project-id> <output-directory>");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
