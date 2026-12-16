import { expect, test, type Frame, type Page } from "@playwright/test";

/* Sid Search: submitting a query (Enter) must hand keyboard focus to the results, so a keyboard or screen-reader
   visitor does not have to Tab through Clear search and the whole Primary nav, and a phone's virtual keyboard
   (which stays up while the input keeps focus) does not cover the results. */

const searchWin = '.os-win[data-app="search"]';
const withResults = "RAG";
const noResults = "xyzzy";

test.beforeEach(async ({ page }) => {
  await page.route("https://finnhub.io/api/v1/quote?*", (route) => route.fulfill({ json: { c: 230.36, dp: 0.84, t: 1788552000 } }));
  await page.route("https://api.github.com/repos/sidagarwal-labs/models/commits?*", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/upcoming/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/previous/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://s3.tradingview.com/**", (route) => route.abort());
  await page.route("https://docs.google.com/spreadsheets/**", (route) => route.abort());
  await page.route("https://datasets-server.huggingface.co/**", (route) => route.abort());
  await page.route(/^https:\/\/(i\.ytimg\.com|www\.pittpiratesrobotics\.com)\//, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

interface FocusState {
  inInput: boolean;
  inMatches: boolean;
  inPrimaryNav: boolean;
  onClear: boolean;
  onFirstTitle: boolean;
  onSuggestion: boolean;
  active: string;
}

/** Where keyboard focus is in `frame`, described in terms a visitor would recognise. */
function focusState(frame: Frame): Promise<FocusState> {
  return frame.evaluate(() => {
    const active = document.activeElement;
    const matches = document.querySelector(".se-matches");
    const nav = document.querySelector('nav[aria-label="Primary"]');
    const firstTitle = document.querySelector(".se-matches .se-result__title");
    const usable = !!active && active !== document.body && active !== document.documentElement;
    return {
      inInput: usable && active!.id === "se-query",
      inMatches: usable && !!matches && matches.contains(active),
      inPrimaryNav: usable && !!nav && nav.contains(active),
      onClear: usable && active!.getAttribute("aria-label") === "Clear search",
      onFirstTitle: usable && !!firstTitle && active === firstTitle,
      onSuggestion: usable && !!active!.closest(".se-matches .se-suggestions") && active!.tagName === "BUTTON",
      active: active ? `${active.tagName.toLowerCase()}${active.id ? `#${active.id}` : ""} "${(active.textContent ?? "").trim().slice(0, 40)}"` : "none"
    };
  });
}

function osFrame(page: Page, view: string) {
  const frame = page.frame({ name: `labos:${view}` });
  if (!frame) throw new Error(`No Lab OS frame named labos:${view}`);
  return frame;
}

/** Tab up to `max` times (checking before each press as well) until `done` is true; fails with the focus path. */
async function tabUntil(page: Page, frame: Frame, max: number, done: (state: FocusState) => boolean) {
  const path: string[] = [];
  for (let presses = 0; presses <= max; presses++) {
    const state = await focusState(frame);
    path.push(state.active);
    if (done(state)) return { reached: true, presses, path };
    if (presses < max) {
      await page.keyboard.press("Tab");
      /* Every Tab after submitting must stay among the results; never fall back to Clear search or the nav. */
      const next = await focusState(frame);
      const trail = [...path, next.active].join(" -> ");
      expect(next.inPrimaryNav, `Tab ${presses + 1} must not land in the Primary nav (path: ${trail})`).toBe(false);
      expect(next.onClear, `Tab ${presses + 1} must not land on Clear search (path: ${trail})`).toBe(false);
      expect(next.inMatches, `Tab ${presses + 1} must stay inside the results (path: ${trail})`).toBe(true);
    }
  }
  return { reached: false, presses: max, path };
}

test.describe("full-page Sid Search: Enter moves focus to the results", () => {
  for (const [width, height] of [[390, 844], [320, 640], [1440, 900]]) {
    test(`at ${width}x${height} Enter on "${withResults}" focuses the results, and the first result is within two Tabs`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("./?view=search");
      const input = page.locator("#se-query");
      await expect(input).toHaveValue("Sid Agarwal");

      await input.fill(withResults);
      await expect(page.locator(".se-matches .se-result").first()).toBeVisible();
      await expect(input).toBeFocused();
      await page.keyboard.press("Enter");

      await expect.poll(async () => {
        const state = await focusState(page.mainFrame());
        return { inInput: state.inInput, inMatches: state.inMatches };
      }, { message: "after Enter, focus leaves the input and lands in the results section" }).toEqual({ inInput: false, inMatches: true });
      await expect(input).not.toBeFocused();
      await expect(page.locator(".se-matches")).toBeInViewport();

      /* Focus may already sit on the first result, or be one or two Tabs away (e.g. past Explain ranking). */
      const outcome = await tabUntil(page, page.mainFrame(), 2, (state) => state.onFirstTitle);
      expect(outcome.reached, `first result title reached within 2 Tabs (path: ${outcome.path.join(" -> ")})`).toBe(true);
      await expect(page.locator(".se-matches")).toBeInViewport();
    });

    test(`at ${width}x${height} the next Tab after Enter stays inside the results, not Clear search or the Primary nav`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("./?view=search");
      const input = page.locator("#se-query");
      await expect(input).toHaveValue("Sid Agarwal");

      await input.fill(withResults);
      await expect(page.locator(".se-matches .se-result").first()).toBeVisible();
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await focusState(page.mainFrame())).inMatches, { message: "focus is in the results after Enter" }).toBe(true);

      await page.keyboard.press("Tab");
      const state = await focusState(page.mainFrame());
      expect(state.inMatches, `Tab after Enter lands inside the results (landed on ${state.active})`).toBe(true);
      expect(state.onClear, "Tab must not land on Clear search").toBe(false);
      expect(state.inPrimaryNav, "Tab must not land in the Primary nav").toBe(false);
    });
  }
});

test.describe("Lab OS embedded Sid Search", () => {
  test("Enter moves focus into the frame's results without opening a tab or adding history", async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("./");
    const frame = page.frameLocator(`${searchWin} iframe`);
    const input = frame.locator("#se-query");
    await expect(input).toHaveValue("Sid Agarwal");

    await input.fill(withResults);
    await expect(frame.locator(".se-matches .se-result").first()).toBeVisible();
    const historyLength = await page.evaluate(() => history.length);
    await page.keyboard.press("Enter");

    const search = osFrame(page, "search");
    await expect.poll(async () => {
      const state = await focusState(search);
      return { inInput: state.inInput, inMatches: state.inMatches };
    }, { message: "after Enter, focus in the embedded frame leaves the input and lands in the results" }).toEqual({ inInput: false, inMatches: true });
    await expect(frame.locator(".se-matches")).toBeInViewport();

    const outcome = await tabUntil(page, search, 2, (state) => state.onFirstTitle);
    expect(outcome.reached, `first result title reached within 2 Tabs (path: ${outcome.path.join(" ")})`).toBe(true);

    expect(context.pages(), "no new browser tab").toHaveLength(1);
    await expect(page.locator(searchWin)).toBeVisible();
    expect(await page.evaluate(() => history.length), "history length unchanged").toBe(historyLength);
  });
});

test.describe("zero results", () => {
  test(`Enter on "${noResults}" focuses the results and a suggestion is reachable within two Tabs, not the nav`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("./?view=search");
    const input = page.locator("#se-query");
    await expect(input).toHaveValue("Sid Agarwal");

    await input.fill(noResults);
    await expect(page.locator(".se-matches")).toContainText("No results");
    await page.keyboard.press("Enter");

    await expect.poll(async () => {
      const state = await focusState(page.mainFrame());
      return { inInput: state.inInput, inMatches: state.inMatches };
    }, { message: "after Enter, focus leaves the input and lands in the results section" }).toEqual({ inInput: false, inMatches: true });
    await expect(page.locator(".se-matches")).toBeInViewport();

    const outcome = await tabUntil(page, page.mainFrame(), 2, (state) => state.onSuggestion);
    expect(outcome.reached, `a suggestion button is reached within 2 Tabs (path: ${outcome.path.join(" ")})`).toBe(true);
  });
});

test.describe("guards: behavior that already works", () => {
  test("typing a query without pressing Enter keeps focus in the search input", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("./?view=search");
    const input = page.locator("#se-query");
    await expect(input).toHaveValue("Sid Agarwal");

    await input.fill(withResults);
    await expect(page.locator(".se-matches .se-result").first()).toBeVisible();
    await expect(input).toBeFocused();

    await input.pressSequentially("x");
    await expect(input).toHaveValue(`${withResults}x`);
    await expect(input).toBeFocused();
  });

  test("Clear search empties the query and keeps focus on the input", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("./?view=search");
    const input = page.locator("#se-query");
    await expect(input).toHaveValue("Sid Agarwal");

    await input.fill(withResults);
    await expect(page.locator(".se-matches")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();

    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(page.locator(".se-matches")).toHaveCount(0);
  });
});
