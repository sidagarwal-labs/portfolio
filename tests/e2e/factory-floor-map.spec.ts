import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { calibrationRepository, calibrationUpdateUrl, isFactorySnapshot, type FactoryProjectSnapshot, type FactorySnapshot } from "../../src/features/factory/factoryData";

// #255: reach any room in one tap. The native disclosures now form the building itself.

const now = new Date("2026-12-28T06:00:00Z");
const snapshotUrl = "**/factory-status/status.json*";
const researchUrl = "**/factory-status/research.json*";
const policy = { recurring: true, dailyLimit: 10000, jobLimit: 500, detectionLimit: 30, roles: [{ role: "builder", model: "claude-sonnet-5.5" }] };
const budget = { knownCredits: 100, complete: true, state: "below-limit" as const, nextEligibleAt: null };

const project = (id: string, name: string, extra: Partial<FactoryProjectSnapshot> = {}): FactoryProjectSnapshot => ({
  id, name, repository: `sidagarwal-labs/${id}`, upstream: null, mode: "reviewed-repair", policy, budget, backlog: [], runs: [], ...extra
});
const names = ["Portfolio", "LLM research", "Reticle", "MCP TypeScript SDK", "GitHub Spec Kit", "Sentence Transformers"];
const fixture: FactorySnapshot = {
  version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: now.toISOString(), policy, budget, backlog: [], runs: [],
  projects: [
    project("portfolio", names[0]),
    project("reticle", names[2], { repository: "sidagarwal-labs/reticle", upstream: "reticlehq/reticle", mode: "staged-repair" }),
    project("mcp-typescript-sdk", names[3], {
      repository: "sidagarwal-labs/typescript-sdk", upstream: "modelcontextprotocol/typescript-sdk", mode: "staged-review"
    })
  ],
  localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: false },
  contributionWatches: [
    { id: "spec-kit", repository: "github/spec-kit", ticket: 232, state: "review" },
    { id: "sentence-transformers", repository: "huggingface/sentence-transformers", ticket: 233, state: "review" }
  ]
};
const lastIndex = names.length - 1;
const lastName = names[lastIndex];

// Room 07 on current main: the LiveBench benchmark watch is numbered after the contribution watches.
const benchmarkRoom = "Benchmark Reliability Lab";
const withBenchmark: FactorySnapshot = {
  ...fixture, benchmarkWatch: { id: "livebench", repository: "LiveBench/LiveBench", issue: 638, state: "review" }
};
// Rooms are rendered only when supplied: two projects, no research room, no watches.
const small: FactorySnapshot = {
  version: 1, repository: "sidagarwal-labs/portfolio", generatedAt: now.toISOString(), policy, budget, backlog: [], runs: [],
  projects: [project("portfolio", "Portfolio"), project("atlas", "Atlas")]
};

type Scope = Page | FrameLocator;
const rooms = (scope: Scope) => scope.locator(".factory-project");
const mapOf = (scope: Scope) => scope.getByRole("region", { name: "Explore the rooms" }).getByRole("navigation", { name: "Factory floor map", exact: true });
const readScroll = (scope: Scope) => scope.locator("html").evaluate(() => window.scrollY);
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const onlyAt = (index: number) => names.map((_, i) => (i === index ? "true" : "false"));
const expandedStates = (buttons: Locator) => buttons.evaluateAll((items) => items.map((item) => String(item.closest("details")?.open)));

async function expectHeld(scope: Scope, before: number, message: string) {
  // Several round trips rather than a timer: a late scroll jump is caught without waiting for a fixed time.
  for (let read = 0; read < 5; read += 1) expect(Math.abs((await readScroll(scope)) - before), message).toBeLessThanOrEqual(2);
}
// Opening from the map must not carry the visitor past the room cards: scrollY stays above the first card.
async function expectNotPast(scope: Scope, limit: number, message: string) {
  for (let read = 0; read < 5; read += 1) expect(await readScroll(scope), message).toBeLessThanOrEqual(limit + 2);
}

async function routes(page: Page, data: FactorySnapshot = fixture) {
  expect(isFactorySnapshot(data), "the fixture is a valid snapshot").toBe(true);
  await page.clock.install({ time: now });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.route(snapshotUrl, (route) => route.fulfill({ json: data }));
  await page.route(researchUrl, (route) => route.fulfill({ status: 404 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function load(page: Page, data: FactorySnapshot = fixture, count = names.length) {
  await routes(page, data);
  await page.goto("./factory");
  await expect(rooms(page)).toHaveCount(count);
}

// Asserts the map exists first so an old page fails with a clear expectation instead of an action timeout.
async function mapButtons(scope: Scope, count = names.length) {
  const nav = mapOf(scope);
  expect(await nav.count(), "the floor map is the project navigation landmark").toBe(1);
  const buttons = nav.locator("summary.factory-project__summary");
  expect(await buttons.count(), "the floor map has one button per room supplied").toBe(count);
  return buttons;
}

test("control: the six room cards render in order with their names and nothing is open", async ({ page }) => {
  await load(page);
  for (const [index, name] of names.entries()) await expect(rooms(page).nth(index).locator("summary").first()).toContainText(name);
  await expect(page.locator(".factory-project[open]")).toHaveCount(0);
  expect(await overflow(page), "no horizontal overflow on the unchanged page").toBeLessThanOrEqual(0);
});

test("three themed floors are the only map, with one named disclosure per room", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page);
  const buttons = await mapButtons(page);
  for (const [index, name] of names.entries()) {
    await expect(buttons.nth(index), `map button ${index + 1} names its room`).toHaveAccessibleName(new RegExp(name));
  }
  const map = mapOf(page);
  await expect(map.getByRole("region", { name: /My projects & local ML/ }).locator("summary.factory-project__summary strong")).toHaveText(names.slice(0, 2));
  await expect(map.getByRole("region", { name: /Developer tools/ }).locator("summary.factory-project__summary strong")).toHaveText(names.slice(2, 5));
  await expect(map.getByRole("region", { name: /Search & evaluation/ }).locator("summary.factory-project__summary strong")).toHaveText(names.slice(5));
  await expect(map.locator(".factory-workshop__scene")).toHaveCount(names.length);
  await expect(map.getByRole("button")).toHaveCount(0);
  await expect(map.locator(".factory-project__number")).toHaveText(["Room 01", "Room 04", "Room 02", "Room 03", "Room 05", "Room 06"]);
  // Comfortable touch targets: the existing reader buttons are 40 px, so the map is held to the same size.
  for (const [index, name] of names.entries()) {
    const box = await buttons.nth(index).boundingBox();
    expect(box?.width ?? 0, `${name}: map button width (px)`).toBeGreaterThanOrEqual(40);
    expect(box?.height ?? 0, `${name}: map button height (px)`).toBeGreaterThanOrEqual(40);
  }
});

test("control: the benchmark watch is the seventh room card when its snapshot field is supplied", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page, withBenchmark, names.length + 1);
  await expect(rooms(page).last().locator("summary").first()).toContainText(benchmarkRoom);
  await expect(rooms(page).last()).toHaveAttribute("data-mode", "benchmark-watch");
});

test("the occupied floors fit above the ticker and the side reader stays usable on a short laptop", async ({ page }) => {
  await load(page, {
    ...withBenchmark, calibrationReport: calibrationRepository,
    localResearch: { id: "looped-compute-budget", repository: "sidagarwal-labs/looped-compute-budget", ticket: 177, enabled: true }
  }, 8);
  await expect(page.locator("#factory-room-4 summary")).toContainText("Activity not reported");
  const last = rooms(page).last().locator(".factory-project__summary");
  const tickerTop = () => page.locator(".market-bar").evaluate((el) => el.getBoundingClientRect().top);
  for (const [width, height] of [[1440, 900], [390, 844], [390, 800], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await last.evaluate((el) => el.getBoundingClientRect().bottom), `${width}x${height}: last scene clears ticker`).toBeLessThanOrEqual(await tickerTop());
  }
  await page.setViewportSize({ width: 960, height: 640 });
  for (const trigger of [rooms(page).first().locator(".factory-project__summary"), last]) {
    await trigger.click();
    const reader = page.locator(".factory-project[open] .factory-project__body");
    await expect(reader.getByRole("button", { name: /Close/ })).toBeInViewport({ ratio: 1 });
    await expect.poll(() => reader.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
      await page.locator(".live-top").evaluate((el) => el.getBoundingClientRect().bottom)
    );
    expect(await reader.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(await tickerTop() + 1);
    await page.keyboard.press("Escape");
  }
});

test("Room 08 shows only a dated score report beside the independent GPU room", async ({ page }) => {
  const enrolled = { ...withBenchmark, calibrationReport: calibrationRepository };
  expect(isFactorySnapshot({ ...enrolled, calibrationReport: "other/repo" })).toBe(false);
  await routes(page, enrolled);
  const note = { date: "2026-12-27", experiment: "235 completed games.", learning: "Compare against no change.", next: "Try fresh pairs." };
  let data: unknown = note;
  await page.route(`${calibrationUpdateUrl}*`, (route) => route.fulfill({ json: data }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./factory");
  const studio = mapOf(page).getByRole("region", { name: /My projects/ });
  await expect(studio.locator("summary strong")).toHaveText(["Portfolio", "LLM research", "Fourteen Nights"]);
  const room = studio.locator("#factory-room-8");
  const summary = room.locator("summary");
  await expect(summary).toContainText("Published");
  await expect(summary.locator("svg")).toHaveAttribute("data-kind", "observatory");
  await expect(summary.locator("svg")).toHaveAttribute("data-cue", "idle");
  await summary.click();
  const reader = room.getByRole("region", { name: "Fourteen Nights details" });
  for (const value of Object.values(note)) await expect(reader).toContainText(value);
  await expect(reader.getByRole("link", { name: /Scores and charts/ })).toHaveAttribute("href", `https://github.com/${calibrationRepository}/tree/main/results`);
  await expect(reader).toContainText("Not live activity");
  await expect(studio.locator("#factory-room-4 summary")).toHaveAttribute("data-activity", "paused");
  await page.keyboard.press("Escape");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  data = { ...note, phase: "training" };
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(summary).toContainText("Unverified");
  await expect(room).not.toContainText(note.learning);
  await expect(summary.locator("svg")).toHaveAttribute("data-cue", "unknown");
});

test.describe("touch navigation across different room sets", () => {
  test.use({ hasTouch: true });

  test("the floor map lists the benchmark room when benchmarkWatch is present, and only rooms actually supplied otherwise", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page, withBenchmark, names.length + 1);
    const buttons = await mapButtons(page, names.length + 1);
    const all = [...names, benchmarkRoom];
    for (const [index, name] of all.entries()) {
      await expect(buttons.nth(index), `map button ${index + 1} names its room`).toHaveAccessibleName(new RegExp(name));
    }
    await buttons.last().tap();
    await expect(rooms(page).last()).toHaveAttribute("open", "");
    await expect(page.getByRole("region", { name: `${benchmarkRoom} details` })).toBeVisible();
    await expect.poll(() => expandedStates(buttons), { message: "only the benchmark room's map button is expanded" })
      .toEqual(all.map((_, i) => (i === all.length - 1 ? "true" : "false")));

    // Not six rooms and not seven: a snapshot with two projects and no research or watches maps exactly two rooms.
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 390, height: 844 });
    await load(other, small, 2);
    const mini = await mapButtons(other, 2);
    await expect(mini.nth(0)).toHaveAccessibleName(/Portfolio/);
    await expect(mini.nth(1)).toHaveAccessibleName(/Atlas/);
  });
});

test("a keyboard user sees a visible focus indicator on the floor map buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page);
  const buttons = await mapButtons(page);
  const idle = await buttons.first().evaluate((button) => {
    const style = getComputedStyle(button);
    return { outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`, shadow: style.boxShadow };
  });
  await page.keyboard.press("Tab"); // establish keyboard modality so :focus-visible applies to scripted focus
  await buttons.first().focus();
  await expect(buttons.first()).toBeFocused();
  const ring = await buttons.first().evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
      now: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`, shadow: style.boxShadow
    };
  });
  expect(ring.outline || ring.shadow !== idle.shadow || ring.now !== idle.outline,
    "the focused map button shows an outline or ring that the unfocused button lacks").toBe(true);
});

for (const [width, height] of [[390, 844], [320, 640]]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("one tap on the last room's map button opens its reader without scrolling past the other rooms", async ({ page }) => {
      await load(page);
      expect(await readScroll(page), "the visit starts at the top of the page").toBe(0);
      const buttons = await mapButtons(page);
      const firstTop = await rooms(page).first().evaluate((room) => room.getBoundingClientRect().top + window.scrollY);
      const last = buttons.last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeVisible();
      await last.tap();
      await expect(rooms(page).nth(lastIndex)).toHaveAttribute("open", "");
      await expect(page.getByRole("region", { name: `${lastName} details` })).toBeVisible();
      await expectNotPast(page, firstTop, "scroll px after activating the map button");
      // Measured outcome: 1 activation; scroll distance never exceeds the first room's top edge.
      // Old page: no map, so the last room's card (and its tap target) is ~2,270 px down at 390x844.
      const opened = await readScroll(page);
      test.info().annotations.push({ type: "metric", description: `activations: 1; scroll px to open the last room's reader: ${opened}` });
      expect(opened, `scroll px to open the last room's reader (first room starts at ${Math.round(firstTop)} px)`).toBeLessThanOrEqual(firstTop + 2);
      await expect(page.locator(".factory-project[open]")).toHaveCount(1);
      await expect.poll(() => expandedStates(buttons), { message: "only the open room's map button is expanded" }).toEqual(onlyAt(lastIndex));
    });
  });
}

test.describe("phone 390x844 selection state", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the expanded map button follows Next/Previous, Escape and card taps", async ({ page }) => {
    await load(page);
    const buttons = await mapButtons(page);
    expect(await expandedStates(buttons), "nothing is expanded before a room is opened").toEqual(names.map(() => "false"));

    await buttons.nth(1).tap();
    await expect(rooms(page).nth(1)).toHaveAttribute("open", "");
    await expect.poll(() => expandedStates(buttons), { message: "opening local research from the map" }).toEqual(onlyAt(1));

    await page.getByRole("region", { name: `${names[1]} details` }).getByRole("button", { name: "Next room" }).tap();
    await expect(rooms(page).nth(2)).toHaveAttribute("open", "");
    await expect.poll(() => expandedStates(buttons), { message: "after Next room" }).toEqual(onlyAt(2));

    await page.getByRole("region", { name: `${names[2]} details` }).getByRole("button", { name: "Previous room" }).tap();
    await expect(rooms(page).nth(1)).toHaveAttribute("open", "");
    await expect.poll(() => expandedStates(buttons), { message: "after Previous room" }).toEqual(onlyAt(1));

    await page.getByRole("region", { name: `${names[1]} details` }).getByRole("button", { name: "Previous room" }).tap();
    await expect(rooms(page).nth(0)).toHaveAttribute("open", "");
    await expect.poll(() => expandedStates(buttons), { message: "after a second Previous room" }).toEqual(onlyAt(0));

    await page.keyboard.press("Escape");
    await expect(page.locator(".factory-project[open]"), "Escape dismisses the room").toHaveCount(0);
    await expect.poll(() => expandedStates(buttons), { message: "after dismissing with Escape" }).toEqual(names.map(() => "false"));
    await expect(buttons.first(), "focus returns to the selected room on the map").toBeFocused();

    await rooms(page).nth(3).locator("summary").first().tap();
    await expect(rooms(page).nth(3)).toHaveAttribute("open", "");
    await expect.poll(() => expandedStates(buttons), { message: "opening a room by tapping its card" }).toEqual(onlyAt(3));
  });
});

test.describe("phone 320x640 dismissal", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("Escape and Close return focus to the room's map button and leave the scroll position alone", async ({ page }) => {
    await load(page);
    const buttons = await mapButtons(page);
    async function openFromMap(index: number, how: "tap" | "keyboard") {
      const button = buttons.nth(index);
      await button.scrollIntoViewIfNeeded();
      // Scroll restoration is measured against the position just before the room opens.
      const before = await readScroll(page);
      if (how === "keyboard") {
        await button.focus();
        await page.keyboard.press("Enter");
      } else await button.tap();
      await expect(rooms(page).nth(index)).toHaveAttribute("open", "");
      const region = page.getByRole("region", { name: `${names[index]} details` });
      await expect(region).toBeVisible();
      return { button, region, before };
    }
    async function expectDismissed(index: number, button: Locator, before: number, how: string) {
      await expect(rooms(page).nth(index), `${how}: the room closes`).not.toHaveAttribute("open", "");
      await expect(page.locator(".factory-project[open]")).toHaveCount(0);
      await expect(button).toBeFocused();
      await expectHeld(page, before, `${how}: scroll px after dismissing`);
    }

    const escaped = await openFromMap(2, "tap");
    await page.keyboard.press("Escape");
    await expectDismissed(2, escaped.button, escaped.before, "Escape after a tap");

    const closed = await openFromMap(4, "tap");
    await closed.region.getByRole("button", { name: /^Close/ }).tap();
    await expectDismissed(4, closed.button, closed.before, "the Close button");

    const keyboard = await openFromMap(lastIndex, "keyboard");
    await page.keyboard.press("Escape");
    await expectDismissed(lastIndex, keyboard.button, keyboard.before, "Escape after Enter on the map button");
  });
});

test("inside the Lab OS Factory window the map opens the last room and Escape returns to its button", async ({ page }) => {
  await routes(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.getByRole("list", { name: "Desktop" }).getByRole("button", { name: "Factory", exact: true }).click();
  const frame = page.locator('.os-win[data-app="factory"]').frameLocator('iframe[title="Software factory"]');
  await expect(rooms(frame)).toHaveCount(names.length);
  const buttons = await mapButtons(frame);
  const last = buttons.last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(rooms(frame).nth(lastIndex)).toHaveAttribute("open", "");
  await expect(frame.getByRole("region", { name: `${lastName} details` })).toBeVisible();
  await expect.poll(() => expandedStates(buttons)).toEqual(onlyAt(lastIndex));
  expect(await frame.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth), "window overflow (px)").toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(rooms(frame).nth(lastIndex)).not.toHaveAttribute("open", "");
  await expect.poll(() => expandedStates(buttons), { message: "after Escape no map button is expanded" }).toEqual(names.map(() => "false"));
  const focus = await last.evaluate((button, position) => {
    const active = button.ownerDocument.activeElement;
    const summary = button.ownerDocument.querySelectorAll(".factory-project")[position]?.querySelector(":scope > summary");
    return active === button || active === summary;
  }, lastIndex);
  expect(focus, "focus returns to the room's map button or summary, not <body>").toBe(true);
});

test("the map never causes horizontal overflow at 320, 390 and 1440, closed or with a room open", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await load(page);
  const buttons = await mapButtons(page);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width > 600 ? 900 : 700 });
    await expect(mapOf(page)).toBeVisible();
    expect(await overflow(page), `${width}px: overflow with the map and no room open`).toBeLessThanOrEqual(0);
    await buttons.last().click();
    await expect(rooms(page).nth(lastIndex)).toHaveAttribute("open", "");
    await expect(page.getByRole("region", { name: `${lastName} details` })).toBeVisible();
    expect(await overflow(page), `${width}px: overflow with the last room open`).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".factory-project[open]")).toHaveCount(0);
  }
});
