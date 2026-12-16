import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { isFactorySnapshot, type FactoryProjectSnapshot, type FactorySnapshot } from "../../src/features/factory/factoryData";

// Issue #201: opening a room's Details must not reflow the shared room grid.
// The tests only use roles, accessible names and the long-standing classes
// .factory-project, .factory-project__summary and .factory-project__body.

const now = new Date("2026-12-16T16:00:00Z");
const snapshotUrl = "https://raw.githubusercontent.com/sidagarwal-labs/portfolio/factory-status/status.json*";
const roles = ["coordinator", "thinker", "builder", "test-author", "reviewer", "scout", "explorer", "validator"]
  .map((role, index) => ({ role, model: `claude-model-with-a-deliberately-long-name-${index + 1}` }));
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles };
const budget = { knownCredits: 120, complete: true, state: "below-limit" as const, nextEligibleAt: null };
const run = (id: number) => ({
  id, attempt: 1, createdAt: "2026-12-16T09:00:00Z", updatedAt: "2026-12-16T09:20:00Z", status: "completed",
  conclusion: "success", branch: "main", agentCredits: 60, detectionCredits: 10, knownCredits: 70, credits: 70,
  modelsComplete: true, models: [], jobs: []
});
const items = (first: number, count: number, topic: string): FactoryProjectSnapshot["backlog"] =>
  Array.from({ length: count }, (_, index) => ({
    number: first + index, kind: "issues" as const,
    title: `${topic} regression ${index + 1}: keep the long diagnostic title readable when the surrounding room is narrow and the text must wrap`
  }));
const project = (id: string, name: string, backlog: FactoryProjectSnapshot["backlog"], runId: number): FactoryProjectSnapshot => ({
  id, name, repository: `sidagarwal-labs/${id}`, upstream: null, mode: "reviewed-repair", policy, budget, backlog, runs: [run(runId)]
});
const names = ["Atlas Tools", "Beacon Notes", "Cobalt Lab", "Delta Studio"];
const longBacklog = items(301, 14, "Focus");
const snapshot: FactorySnapshot = {
  version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: now.toISOString(), policy, budget, backlog: [], runs: [],
  projects: [
    project("atlas-tools", names[0], longBacklog, 9101),
    project("beacon-notes", names[1], items(401, 9, "Layout"), 9102),
    project("cobalt-lab", names[2], items(501, 2, "Search"), 9103),
    project("delta-studio", names[3], items(601, 1, "Docs"), 9104)
  ]
};
const lastLink = /^#314 /;

type Scope = Page | FrameLocator;
type Position = { top: number; left: number };

const summaries = (scope: Scope) => scope.locator(".factory-project__summary");
const rooms = (scope: Scope) => scope.locator(".factory-project");
const floor = (room: Locator) => room.getByRole("heading", { name: "Factory floor", exact: true });
const closeButton = (room: Locator) => room.getByRole("button", { name: /close/i });
const positions = (scope: Scope): Promise<Position[]> => summaries(scope).evaluateAll((elements) => elements.map((element) => {
  const box = element.getBoundingClientRect();
  return { top: box.top + window.scrollY, left: box.left + window.scrollX };
}));
// Reads positions until two reads 60 ms apart agree, so transitions and scroll anchoring can finish.
async function settled(page: Page, scope: Scope) {
  let previous = JSON.stringify(await positions(scope));
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await page.waitForTimeout(60);
    const current = JSON.stringify(await positions(scope));
    if (current === previous) break;
    previous = current;
  }
  return JSON.parse(previous) as Position[];
}
const shift = (before: Position[], after: Position[]) => Math.max(0, ...before.map((box, index) =>
  Math.max(Math.abs(after[index].top - box.top), Math.abs(after[index].left - box.left))));
async function expectSteady(page: Page, scope: Scope, original: Position[], when: string) {
  const current = await settled(page, scope);
  expect(current, `${when}: all rooms still present`).toHaveLength(original.length);
  expect(shift(original, current), `${when}: largest movement of any room (px)`).toBeLessThanOrEqual(2);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const isOpen = (room: Locator) => room.evaluate((element) => (element as HTMLDetailsElement).open);

test.beforeEach(async ({ page }) => {
  expect(isFactorySnapshot(snapshot)).toBe(true);
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: snapshot }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function openFactory(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("./factory");
  await expect(summaries(page)).toHaveCount(4);
  await expect(summaries(page).nth(3)).toContainText(names[3]);
}

for (const [first, second] of [[0, 1], [1, 0]]) {
  test(`opening, switching and closing room ${first + 1} then ${second + 1} keeps every room in a two-column grid in place`, async ({ page }) => {
    await openFactory(page, 1024, 900);
    const original = await settled(page, page);
    expect(Math.abs(original[1].top - original[0].top), "rooms 1 and 2 share a row").toBeLessThanOrEqual(2);
    expect(original[1].left, "room 2 is in the second column").toBeGreaterThan(original[0].left + 200);
    expect(original[2].top, "room 3 starts a second row").toBeGreaterThan(original[0].top + 100);
    expect(Math.abs(original[2].left - original[0].left)).toBeLessThanOrEqual(2);

    const a = rooms(page).nth(first);
    const b = rooms(page).nth(second);
    await summaries(page).nth(first).click();
    await expect(a).toHaveAttribute("open", "");
    await expect(floor(a)).toBeVisible();
    await expectSteady(page, page, original, `after opening room ${first + 1}`);

    await summaries(page).nth(second).click();
    await expect(b).toHaveAttribute("open", "");
    await expect(floor(b)).toBeVisible();
    await expectSteady(page, page, original, `after switching to room ${second + 1}`);

    await summaries(page).nth(second).click();
    await expect(b).not.toHaveAttribute("open", "");
    await expectSteady(page, page, original, `after closing room ${second + 1}`);
  });
}

test("an opened room is in view, names itself and its long content can be reached", async ({ page }) => {
  await openFactory(page, 1024, 900);
  const room = rooms(page).nth(0);
  await summaries(page).nth(0).click();
  await expect(room).toHaveAttribute("open", "");
  await expect(floor(room)).toBeInViewport();
  const body = room.locator(".factory-project__body");
  await expect(body).toBeVisible();
  await expect(body, "the details say which room they belong to").toContainText(names[0]);

  const last = room.getByRole("link", { name: lastLink });
  await expect(last).toHaveCount(1);
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeVisible();
  await expect(last).toBeInViewport();
  const reachable = await last.evaluate((link) => {
    const box = link.getClientRects()[0];
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && link.contains(hit);
  });
  expect(reachable, "the last queued-work link is not covered by another element").toBe(true);
});

test("a visible Close button dismisses the room, returns focus to its summary and restores the scroll position", async ({ page }) => {
  await openFactory(page, 1024, 900);
  const room = rooms(page).nth(0);
  const summary = summaries(page).nth(0);
  await summary.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await summary.click();
  await expect(room).toHaveAttribute("open", "");
  const close = closeButton(room);
  await expect(close, "an open room offers a Close button").toBeVisible();
  await room.getByRole("link", { name: lastLink }).scrollIntoViewIfNeeded();
  await close.click();
  await expect(room).not.toHaveAttribute("open", "");
  await expect(summary).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY), { message: "scroll position restored (px)" })
    .toBeGreaterThanOrEqual(scrollBefore - 2);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(scrollBefore + 2);
});

test("Escape closes the focused room and focuses its summary, while Enter still toggles natively", async ({ page }) => {
  await openFactory(page, 1024, 900);
  const room = rooms(page).nth(0);
  const summary = summaries(page).nth(0);
  await summary.click();
  await expect(room).toHaveAttribute("open", "");
  await room.locator(".factory-project__body a").first().focus();
  await expect(room.locator(".factory-project__body a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(room, "Escape closes the room").not.toHaveAttribute("open", "");
  await expect(summary).toBeFocused();

  const other = summaries(page).nth(1);
  await other.focus();
  await page.keyboard.press("Enter");
  await expect(rooms(page).nth(1)).toHaveAttribute("open", "");
  await expect(other).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rooms(page).nth(1)).not.toHaveAttribute("open", "");
  await expect(other).toBeFocused();
});

test("an open room never blocks other rooms or Refresh data and survives a refresh", async ({ page }) => {
  await openFactory(page, 1024, 900);
  await summaries(page).nth(0).click();
  await expect(rooms(page).nth(0)).toHaveAttribute("open", "");
  for (const index of [1, 2, 3]) {
    await summaries(page).nth(index).click();
    await expect(rooms(page).nth(index)).toHaveAttribute("open", "");
  }
  const selected = rooms(page).nth(3);
  const refresh = page.getByRole("button", { name: "Refresh data", exact: true });
  await refresh.click();
  await expect(refresh).toBeEnabled();
  const stillOpen = await isOpen(selected);
  if (stillOpen) {
    await expect(floor(selected)).toBeVisible();
    await expect(selected.getByRole("link", { name: /^#601 / })).toBeVisible();
  } else {
    await expect(summaries(page).nth(3), "a cleanly closed room keeps focus on its summary").toBeFocused();
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

for (const [width, height] of [[390, 844], [320, 640]]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("tapping a room shows its details with a Close button, no sideways scroll and no other room moving", async ({ page }) => {
      await page.goto("./factory");
      await expect(summaries(page)).toHaveCount(4);
      const original = await settled(page, page);
      const room = rooms(page).nth(0);
      const summary = summaries(page).nth(0);
      await summary.scrollIntoViewIfNeeded();
      await summary.tap();
      await expect(room).toHaveAttribute("open", "");
      await expect(floor(room)).toBeInViewport();
      await expect(closeButton(room)).toBeVisible();
      expect(await overflow(page), "no page-wide horizontal overflow while open").toBeLessThanOrEqual(0);
      await expectSteady(page, page, original, "after tapping room 1");
      await closeButton(room).tap();
      await expect(room).not.toHaveAttribute("open", "");
      expect(await overflow(page), "no page-wide horizontal overflow after closing").toBeLessThanOrEqual(0);
      await expectSteady(page, page, original, "after closing room 1");
    });
  });
}

test("inside the Lab OS Factory window, opening and closing a first-row room leaves the other rooms in place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.getByRole("list", { name: "Desktop" }).getByRole("button", { name: "Factory", exact: true }).click();
  const win = page.locator('.os-win[data-app="factory"]');
  const frame = win.frameLocator('iframe[title="Software factory"]');
  await expect(summaries(frame)).toHaveCount(4);
  const original = await settled(page, frame);
  expect(Math.abs(original[1].top - original[0].top), "rooms 1 and 2 share a row").toBeLessThanOrEqual(2);
  expect(original[3].top, "room 4 wraps to a later row").toBeGreaterThan(original[0].top + 100);

  for (const index of [0, 1]) {
    const room = rooms(frame).nth(index);
    await summaries(frame).nth(index).click();
    await expect(room).toHaveAttribute("open", "");
    await expect(floor(room)).toBeVisible();
    await expectSteady(page, frame, original, `after opening room ${index + 1} in the window`);
    await summaries(frame).nth(index).click();
    await expect(room).not.toHaveAttribute("open", "");
    await expectSteady(page, frame, original, `after closing room ${index + 1} in the window`);
  }
});

test("all four rooms, the run-history disclosure and the read-only contract are unchanged", async ({ page }) => {
  await openFactory(page, 1024, 900);
  for (const [index, name] of names.entries()) await expect(summaries(page).nth(index)).toContainText(name);
  await expect(page.locator(".factory-details")).not.toHaveAttribute("open", "");
  await page.locator(".factory-details > summary").click();
  await expect(page.locator(".factory-details")).toHaveAttribute("open", "");
  await expect(page.getByRole("heading", { name: "Configured roles" })).toBeVisible();
  await expect(page.getByRole("button", { name: /dispatch|merge|enable|start run|approve/i })).toHaveCount(0);
});
