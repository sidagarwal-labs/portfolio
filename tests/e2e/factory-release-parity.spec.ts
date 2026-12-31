import { expect, test, type BrowserContext, type FrameLocator, type Page } from "@playwright/test";
import { calibrationRepository, calibrationUpdateUrl, factorySnapshotUrl, type FactorySnapshot, type FactoryProjectSnapshot } from "../../src/features/factory/factoryData";

const live = process.env.FACTORY_LIVE_SHA;
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles: [] };
const budget = { knownCredits: 0, complete: true, state: "below-limit" as const, nextEligibleAt: null };
const project = (id: string, name: string, extra: Partial<FactoryProjectSnapshot> = {}): FactoryProjectSnapshot => ({
  id, name, repository: `sidagarwal-labs/${id}`, upstream: null, mode: "reviewed-repair",
  policy, budget, backlog: [], runs: [], ...extra
});
const finding = "The six models completed the same 34 games.";

async function fixtures(context: BrowserContext) {
  const target = test.info().project.use.baseURL;
  if (!target) throw new Error("Missing Factory parity target.");
  const { origin } = new URL(target);
  const snapshot: FactorySnapshot = {
    version: 1, generatedAt: new Date().toISOString(), repository: "sidagarwal-labs/portfolio", policy, budget,
    runs: [], backlog: [], projects: [
      project("portfolio", "Portfolio"),
      project("reticle", "Reticle", { upstream: "reticlehq/reticle", mode: "staged-repair" }),
      project("mcp-typescript-sdk", "MCP TypeScript SDK", {
        repository: "sidagarwal-labs/typescript-sdk", upstream: "modelcontextprotocol/typescript-sdk", mode: "staged-review"
      })
    ],
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true },
    contributionWatches: [
      { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
      { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "review" }
    ],
    benchmarkWatch: { id: "livebench", repository: "LiveBench/LiveBench", issue: 638, state: "review" },
    calibrationReport: calibrationRepository
  };
  await context.route(url => url.origin !== origin, route => route.abort());
  await context.route(`${factorySnapshotUrl}*`, route => route.fulfill({ json: snapshot }));
  await context.route(`${calibrationUpdateUrl}*`, route => route.fulfill({ json: {
    date: snapshot.generatedAt.slice(0, 10), experiment: "Four checks.", learning: finding, next: "Repeat."
  } }));
}

async function openFactory(page: Page, phone = false) {
  await page.goto(live ? `./?factory-revision=${live}` : "./");
  if (!phone) await page.getByRole("button", { name: "Minimize Sid Search" }).click();
  await page.getByRole("button", { name: "Factory", exact: true }).click();
  if (!phone) await page.getByRole("button", { name: "Maximize Software factory" }).click();
  return page.frameLocator('iframe[title="Software factory"]');
}

async function verifyRooms(view: Page | FrameLocator) {
  const rooms = view.locator("summary.factory-project__summary");
  await expect(rooms).toHaveCount(8);
  await expect(view.locator("#factory-room-8 summary")).toContainText("Published");
  await expect(view.getByRole("region", { name: "Factory highlights" })).toContainText(finding);
  return rooms.locator("strong").allTextContents();
}

for (const width of [1440, 390]) {
  test(`Lab OS and direct Factory show the same rooms and findings at ${width}px`, async ({ page, context }) => {
    await fixtures(context);
    await page.setViewportSize({ width, height: 900 });
    const direct = await context.newPage();
    await direct.setViewportSize({ width, height: 900 });
    await direct.goto(live ? `./factory?factory-revision=${live}` : "./factory");
    const frame = await openFactory(page, width < 640);
    if (live) {
      for (const view of [direct, frame]) {
        await expect(view.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", live);
      }
    }
    expect(await verifyRooms(frame)).toEqual(await verifyRooms(direct));
    await context.route(`${calibrationUpdateUrl}*`, route => route.fulfill({ status: 404 }));
    for (const view of [direct, frame]) {
      await view.getByRole("button", { name: "Refresh data" }).click();
      await expect(view.locator("#factory-room-8 summary")).toContainText("Unverified");
      const highlights = view.getByRole("region", { name: "Factory highlights" });
      await expect(highlights).toContainText("Published scores unavailable");
      await expect(highlights).not.toContainText(finding);
    }
  });
}

if (!live) {
  test("a retained Factory detects a deploy and can update only its own document", async ({ page, context }) => {
    await fixtures(context);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    const initial = "a".repeat(40);
    let deployed = initial;
    await page.route(url => url.pathname === "/" || url.pathname === "/factory", async route => {
      const url = new URL(route.request().url());
      // Simulate the previous release lingering in the unversioned Pages cache.
      const cached = (url.pathname === "/factory" || url.searchParams.get("p") === "/factory") &&
        !url.searchParams.has("factory-revision");
      const revision = cached ? "c".repeat(40) : deployed;
      const response = await route.fetch();
      const body = (await response.text()).replace("<head>", `<head><meta name="portfolio-revision" content="${revision}">`);
      await route.fulfill({ response, body });
    });
    const frame = await openFactory(page);
    await verifyRooms(frame);
    await expect(frame.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", initial);
    const update = frame.getByRole("button", { name: "Reload Factory" });
    await expect(update).toHaveCount(0);
    await page.getByRole("button", { name: "Minimize Software factory" }).click();
    deployed = "b".repeat(40);
    await page.clock.fastForward(61000);
    await page.getByRole("button", { name: "Factory", exact: true }).click();
    await expect(update).toBeVisible();
    await expect(frame.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", initial);
    await update.click();
    await expect(frame.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", deployed);
    await expect(page.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", initial);
    await expect(page.getByRole("button", { name: "Restore Software factory" })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Software factory navigation" }).locator(".os-address__text")).toHaveText("agarwal-labs.com/factory");
    await verifyRooms(frame);
    await expect(update).toHaveCount(0);
  });

  test("a failed release check does not hide findings, and manual reload preserves the direct URL", async ({ page, context }) => {
    await fixtures(context);
    const initial = "a".repeat(40);
    const next = "b".repeat(40);
    let published = false;
    await page.route(url => url.pathname === "/" || url.pathname === "/factory", async route => {
      if (route.request().resourceType() === "fetch" && !published) {
        return route.fulfill({ contentType: "text/html", body: '<meta name="portfolio-revision" content="invalid">' });
      }
      const response = await route.fetch();
      const body = (await response.text()).replace("<head>", `<head><meta name="portfolio-revision" content="${published ? next : initial}">`);
      await route.fulfill({ response, body });
    });
    const checked = page.waitForEvent("console", message => message.text().includes("Could not check the published Factory version."));
    await page.goto("./factory?source=one~and~two&section=results#factory-highlights");
    await checked;
    await verifyRooms(page);
    const update = page.getByRole("button", { name: "Reload Factory" });
    await expect(update).toHaveCount(0);
    published = true;
    await page.getByRole("button", { name: "Refresh data" }).click();
    await update.click();
    await expect(page.locator('meta[name="portfolio-revision"]')).toHaveAttribute("content", next);
    await verifyRooms(page);
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("source"), url.searchParams.get("section"), url.hash];
    }).toEqual(["/factory", "one~and~two", "results", "#factory-highlights"]);
  });
}
