import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/* Keyboard focus around the Robot Vacuum status request (issue #165).
   - Activating Refresh or Try again from the keyboard must not leave focus on <body>, neither while the new request
     is pending nor once it resolves. The exact destination is not prescribed: any control inside the Robot Vacuum
     window (for example its status panel) is fine.
   - Neither the first load nor a late response may take focus back or raise the Robot Vacuum window after the user
     deliberately moved focus, switched tabs, raised another window, or left focus on <body>.
   Network responses are held and released by the test, so every state is deterministic. */

const snapshot = JSON.parse(readFileSync(new URL("../../public/robot-vacuum/status.json", import.meta.url), "utf8"));
const statusRoute = "**/robot-vacuum/status.json";
const robotWin = '.os-win[data-app="robotvacuum"]';
const settingsWin = '.os-win[data-app="settings"]';
const loadingText = "Loading the latest snapshot…";

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-11-15T17:09:00Z"));
});

/* One planned reply per status request, in order; the last step repeats. `hold` keeps the request pending until
   release(index). `status` answers with that HTTP error; otherwise the snapshot is served, with an optional robot
   state so a test can tell which response the page has rendered. */
type Step = { hold?: boolean; status?: number; state?: string };

async function statusFixture(page: Page, steps: Step[]) {
  let requests = 0;
  const gates = new Map<number, () => void>();
  await page.route(statusRoute, async (route) => {
    const index = requests++;
    const step = steps[index] ?? steps[steps.length - 1];
    if (step.hold) await new Promise<void>((resolve) => { gates.set(index, resolve); });
    const reply = step.status
      ? { status: step.status, body: "unavailable" }
      : { json: step.state ? { ...snapshot, robot: { ...snapshot.robot, state: step.state } } : snapshot };
    /* The page may have abandoned the request (aborted); that is not what these tests are about. */
    await route.fulfill(reply).catch(() => undefined);
  });
  return {
    waitForRequests: (count: number) => expect.poll(() => requests, { message: `status requests made` }).toBe(count),
    release: (index: number) => {
      const gate = gates.get(index);
      expect(gate, `status request ${index} is pending`).toBeDefined();
      gate!();
    }
  };
}

type Mode = {
  name: string;
  open: (page: Page) => Promise<Locator>;
  /* Raises Settings above the Robot Vacuum window (on a phone: Home, then Settings). */
  openSettings: (page: Page, win: Locator) => Promise<Locator>;
  refreshKey: "Enter" | "Space";
  retryKey: "Enter" | "Space";
};

const desktop: Mode = {
  name: "desktop 1440px",
  refreshKey: "Enter",
  retryKey: "Space",
  async open(page) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("./?view=os");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    await page.locator(".os-icons").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
    const win = page.locator(robotWin);
    await expect(win).toHaveClass(/is-active/);
    return win;
  },
  async openSettings(page, win) {
    await page.getByRole("button", { name: "Open Settings" }).click();
    const settings = page.locator(settingsWin);
    await expect(settings).toHaveClass(/is-active/);
    await expect(win).not.toHaveClass(/is-active/);
    return settings;
  }
};

const phone: Mode = {
  name: "phone 390px",
  refreshKey: "Space",
  retryKey: "Enter",
  async open(page) {
    await page.addInitScript(() => localStorage.setItem("lab-os-settings-v1", JSON.stringify({ note: false })));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("./?view=os");
    await page.locator(".os-home").getByRole("button", { name: "Robot Vacuum", exact: true }).click();
    const win = page.locator(robotWin);
    await expect(win).toHaveClass(/is-active/);
    return win;
  },
  async openSettings(page, win) {
    await win.getByRole("button", { name: "Home", exact: true }).click();
    await page.locator(".os-home").getByRole("list", { name: "Apps", exact: true }).locator(".os-icon", { hasText: "Settings" }).click();
    const settings = page.locator(settingsWin);
    await expect(settings).toHaveClass(/is-active/);
    await expect(win).not.toHaveClass(/is-active/);
    return settings;
  }
};

const modes = [desktop, phone];

const tab = (win: Locator, name: string) => win.getByRole("tab", { name, exact: true });
const refreshButton = (win: Locator) => win.getByRole("button", { name: "Refresh", exact: true });
const tryAgainButton = (win: Locator) => win.getByRole("button", { name: "Try again", exact: true });
/* The State card: "Docked" in the shipped snapshot. */
const stateValue = (win: Locator) => win.locator(".rv-stat__value").nth(1);

/* Two frames plus a short wait lets React commit and run effects, so a late focus change would have happened. */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)));
}));

const readFocus = (page: Page) => page.evaluate((selector) => {
  const active = document.activeElement;
  const robot = document.querySelector(selector);
  const onBody = !active || active === document.body || active === document.documentElement;
  const description = active ? [active.tagName.toLowerCase(), active.getAttribute("role"), (active.textContent ?? "").trim().slice(0, 30)].filter(Boolean).join(" ") : "nothing";
  return { onBody, inRobot: !!active && !!robot && robot.contains(active), description };
}, robotWin);

type FocusReading = Awaited<ReturnType<typeof readFocus>>;

function expectFocusKept(focus: FocusReading, when: string) {
  expect(focus.onBody, `focus fell to <body> ${when}`).toBe(false);
  expect(focus.inRobot, `focus left the Robot Vacuum window ${when} (now on: ${focus.description})`).toBe(true);
}

const blurToBody = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
const zIndex = (win: Locator) => win.evaluate((element) => Number(getComputedStyle(element).zIndex));

/* Reaches a control the way a keyboard user does: Tab forward from the Status tab. */
async function tabTo(page: Page, win: Locator, target: Locator) {
  await tab(win, "Status").focus();
  for (let step = 0; step < 8; step++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(target, "the control is reachable with Tab").toBeFocused();
}

/* Opens the app with its first status request still pending. */
async function startLoading(page: Page, mode: Mode) {
  const fx = await statusFixture(page, [{ hold: true, state: "Cleaning" }]);
  const win = await mode.open(page);
  await fx.waitForRequests(1);
  await expect(win.getByRole("status")).toHaveText(loadingText);
  return { fx, win, pending: 0 };
}

/* Opens the app, then presses Refresh from the keyboard, leaving the second request pending. */
async function startRefreshing(page: Page, mode: Mode) {
  const fx = await statusFixture(page, [{}, { hold: true, state: "Cleaning" }]);
  const win = await mode.open(page);
  await expect(stateValue(win)).toHaveText("Docked");
  await tabTo(page, win, refreshButton(win));
  await page.keyboard.press(mode.refreshKey);
  await fx.waitForRequests(2);
  await settle(page);
  return { fx, win, pending: 1 };
}

for (const mode of modes) {
  test.describe(mode.name, () => {
    test("Refresh from the keyboard keeps focus in the app while pending and after it resolves", async ({ page }) => {
      const { fx, win, pending } = await startRefreshing(page, mode);
      expectFocusKept(await readFocus(page), "while the refresh request is pending");
      fx.release(pending);
      await expect(stateValue(win)).toHaveText("Cleaning");
      await settle(page);
      expectFocusKept(await readFocus(page), "after the refresh resolved");
    });

    test("Try again from the keyboard keeps focus in the app while pending, when it fails again, and when it succeeds", async ({ page }) => {
      const fx = await statusFixture(page, [{ status: 500 }, { hold: true, status: 503 }, { hold: true, state: "Cleaning" }]);
      const win = await mode.open(page);
      await expect(win.getByRole("alert")).toContainText("HTTP 500");

      await tabTo(page, win, tryAgainButton(win));
      await page.keyboard.press(mode.retryKey);
      await fx.waitForRequests(2);
      await settle(page);
      expectFocusKept(await readFocus(page), "while the first retry is pending");
      fx.release(1);
      await expect(win.getByRole("alert")).toContainText("HTTP 503");
      await settle(page);
      expectFocusKept(await readFocus(page), "after the retry failed again");

      await tabTo(page, win, tryAgainButton(win));
      await page.keyboard.press(mode.retryKey);
      await fx.waitForRequests(3);
      await settle(page);
      expectFocusKept(await readFocus(page), "while the second retry is pending");
      fx.release(2);
      await expect(stateValue(win)).toHaveText("Cleaning");
      await expect(win.getByRole("alert")).toHaveCount(0);
      await settle(page);
      expectFocusKept(await readFocus(page), "after the retry succeeded");
    });

    test("the first load does not undo a tab switch made while it was loading", async ({ page }) => {
      const { fx, win, pending } = await startLoading(page, mode);
      await tab(win, "Status").focus();
      await page.keyboard.press("ArrowRight");
      const log = tab(win, "Build log");
      await expect(log).toBeFocused();
      fx.release(pending);
      await expect(stateValue(win)).toHaveText("Cleaning");
      await settle(page);
      await expect(log).toBeFocused();
      await expect(log).toHaveAttribute("aria-selected", "true");
      await expect(win.getByRole("tabpanel", { name: "Build log" })).toBeVisible();
    });

    test("the first load does not take focus from <body>", async ({ page }) => {
      const { fx, win, pending } = await startLoading(page, mode);
      await blurToBody(page);
      expect((await readFocus(page)).onBody, "focus was left on <body>").toBe(true);
      fx.release(pending);
      await expect(stateValue(win)).toHaveText("Cleaning");
      await settle(page);
      const focus = await readFocus(page);
      expect(focus.onBody, `the first load moved focus to: ${focus.description}`).toBe(true);
      await expect(win).toHaveClass(/is-active/);
    });

    test("a late refresh does not undo a tab switch made while it was pending", async ({ page }) => {
      const { fx, win, pending } = await startRefreshing(page, mode);
      await tab(win, "Status").focus();
      await page.keyboard.press("ArrowRight");
      const log = tab(win, "Build log");
      await expect(log).toBeFocused();
      fx.release(pending);
      await expect(stateValue(win)).toHaveText("Cleaning");
      await settle(page);
      await expect(log).toBeFocused();
      await expect(log).toHaveAttribute("aria-selected", "true");
      await expect(win.getByRole("tabpanel", { name: "Build log" })).toBeVisible();
    });

    /* On a phone only the <body> case is meaningful after Home and Settings; on desktop focus may also stay in Settings. */
    for (const trigger of ["first load", "late refresh"] as const) {
      for (const bodyFocus of mode === desktop ? [false, true] : [true]) {
        test(`a ${trigger} does not raise the app over another window (${bodyFocus ? "focus on <body>" : "focus left in the other window"})`, async ({ page }) => {
          const { fx, win, pending } = trigger === "first load" ? await startLoading(page, mode) : await startRefreshing(page, mode);
          const settings = await mode.openSettings(page, win);
          if (bodyFocus) {
            await blurToBody(page);
            expect((await readFocus(page)).onBody, "focus was left on <body>").toBe(true);
          }
          fx.release(pending);
          await expect(stateValue(win)).toHaveText("Cleaning");
          await settle(page);

          await expect(settings, "Settings stays frontmost").toHaveClass(/is-active/);
          await expect(win, "the Robot Vacuum window was not raised").not.toHaveClass(/is-active/);
          expect(await zIndex(win), "the Robot Vacuum window stays below Settings").toBeLessThan(await zIndex(settings));
          const focus = await readFocus(page);
          expect(focus.inRobot, `the response moved focus into the Robot Vacuum window (${focus.description})`).toBe(false);
          if (bodyFocus) expect(focus.onBody, `the response moved focus to: ${focus.description}`).toBe(true);
        });
      }
    }
  });
}

test("desktop 1440px: the first load leaves focus on a control outside the window alone", async ({ page }) => {
  const { fx, win, pending } = await startLoading(page, desktop);
  const start = page.locator(".os-start");
  await start.focus();
  await expect(start).toBeFocused();
  fx.release(pending);
  await expect(stateValue(win)).toHaveText("Cleaning");
  await settle(page);
  await expect(start).toBeFocused();
  expect((await readFocus(page)).inRobot).toBe(false);
});
