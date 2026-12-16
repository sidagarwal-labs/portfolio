import { expect, test, type Locator, type Page } from "@playwright/test";

/* Keyboard focus around "Try again" in the arXiv Search "Try it live" fallback.
   When the live site never reports ready, the panel (.ax-live) shows a fallback after about 6 s. Activating its
   "Try again" button from the keyboard reloads the frame, which unmounts the focused button. Focus must not fall
   back to <body>: it has to stay inside the arXiv Search window (and, while the frame is not ready, in the live
   panel rather than in the hidden iframe), so a keyboard, switch or screen-reader user keeps their place.
   Every reply from the live site is mocked; nothing here depends on a real network. */

const arxivWin = '.os-win[data-app="arxiv"]';
const liveSite = "https://arxiv.agarwal-labs.com/";
/* The panel waits 6000 ms for the ready message; leave room for it. */
const blockedTimeout = 12_000;

/* Stands in for arxiv.agarwal-labs.com. The ready variant posts only to the origin named by the frame's referrer. */
const mockSite = (ready: boolean) => `<!doctype html><html><head><title>arXiv Search</title></head><body>
<h1>Mock arXiv Search</h1>
<script>
${ready ? `try { if (parent !== window) parent.postMessage({ type: "arxiv-search:ready" }, new URL(document.referrer).origin); } catch (error) {}` : ""}
</script></body></html>`;

async function mockArxiv(page: Page, ready: boolean) {
  const state = { ready, requests: 0 };
  await page.route("https://arxiv.agarwal-labs.com/**", async (route) => {
    state.requests++;
    await route.fulfill({ contentType: "text/html", body: mockSite(state.ready) });
  });
  return state;
}

async function blockOutside(page: Page) {
  await page.context().route("https://github.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" }));
  await page.route("https://api.github.com/**", (route) => route.abort());
  await page.route("https://finnhub.io/**", (route) => route.abort());
  await page.route(/^https:\/\/(i\.scdn\.co|m\.media-amazon\.com|avatars\.githubusercontent\.com|s3\.tradingview\.com|datasets-server\.huggingface\.co)\//, (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/**", (route) => route.fulfill({ json: { results: [] } }));
}

type Mode = {
  name: string;
  /* Opens the arXiv Search app and returns its window. */
  open: (page: Page) => Promise<Locator>;
};

const phoneMode = (width: number, height: number): Mode => ({
  name: `phone ${width}x${height}`,
  async open(page) {
    await page.addInitScript(() => localStorage.setItem("lab-os-settings-v1", JSON.stringify({ note: false })));
    await page.goto("./?view=os");
    await page.locator(".os-home").getByRole("button", { name: "arXiv Search", exact: true }).click();
    const win = page.locator(arxivWin);
    await expect(win).toHaveClass(/is-active/);
    return win;
  }
});

const desktopMode: Mode = {
  name: "desktop 1440x900",
  async open(page) {
    await page.goto("./?view=os&style=modern");
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();
    await page.locator(".os-icons").getByRole("button", { name: "arXiv Search", exact: true }).click();
    const win = page.locator(arxivWin);
    await expect(win).toHaveClass(/is-active/);
    return win;
  }
};

const liveTab = (win: Locator) => win.getByRole("tab", { name: "Try it live", exact: true });
const fallbackOf = (win: Locator) => win.locator(".ax-fallback");
const tryAgain = (win: Locator) => fallbackOf(win).getByRole("button", { name: "Try again", exact: true });
const phaseOf = (win: Locator) => win.locator(".ax-live");

/* Two frames plus a short wait lets React commit and run effects, so a late focus change would have happened. */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)));
}));

const readFocus = (page: Page) => page.evaluate((selector) => {
  const active = document.activeElement;
  const win = document.querySelector(selector);
  const live = win?.querySelector(".ax-live");
  const onBody = !active || active === document.body || active === document.documentElement;
  const description = active
    ? [active.tagName.toLowerCase(), active.getAttribute("role"), (active.textContent ?? "").trim().slice(0, 30)].filter(Boolean).join(" ")
    : "nothing";
  return {
    onBody,
    onFrame: !!active && active.tagName === "IFRAME",
    inWindow: !!active && !!win && win.contains(active),
    inLive: !!active && !!live && live.contains(active),
    description
  };
}, arxivWin);

type FocusReading = Awaited<ReturnType<typeof readFocus>>;

function expectInWindow(focus: FocusReading, when: string) {
  expect(focus.onBody, `focus fell to <body> ${when}`).toBe(false);
  expect(focus.inWindow, `focus left the arXiv Search window ${when} (now on: ${focus.description})`).toBe(true);
}

function expectInLivePanel(focus: FocusReading, when: string) {
  expectInWindow(focus, when);
  expect(focus.onFrame, `focus went into the hidden, not-yet-ready frame ${when}`).toBe(false);
  expect(focus.inLive, `focus left the live panel ${when} (now on: ${focus.description})`).toBe(true);
}

/* Opens Try it live against a site that never reports ready and waits for the fallback. */
async function openBlocked(page: Page, mode: Mode) {
  await blockOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const site = await mockArxiv(page, false);
  const win = await mode.open(page);
  await liveTab(win).click();
  await expect(liveTab(win)).toHaveAttribute("aria-selected", "true");
  await expect(phaseOf(win)).toHaveAttribute("data-phase", "blocked", { timeout: blockedTimeout });
  await expect(fallbackOf(win).getByRole("heading", { name: "arXiv Search didn't load in this window" })).toBeVisible();
  return { site, win };
}

async function expectOpenInNewTabReachable(page: Page, win: Locator, when: string) {
  const link = fallbackOf(win).getByRole("link", { name: "Open arXiv Search in a new tab" });
  await expect(link, `the new-tab link is visible ${when}`).toBeVisible();
  await expect(link).toHaveAttribute("href", liveSite);
  const box = (await link.boundingBox())!;
  const viewportWidth = page.viewportSize()!.width;
  expect(box.x, `the new-tab link starts inside the viewport ${when}`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `the new-tab link ends inside the viewport ${when}`).toBeLessThanOrEqual(viewportWidth);
}

function defineTests(mode: Mode) {
  for (const key of ["Enter", "Space"] as const) {
    test(`${key} on Try again keeps focus in the live panel while the retry loads`, async ({ page }) => {
      const { win } = await openBlocked(page, mode);
      await tryAgain(win).focus();
      await expect(tryAgain(win), "Try again holds focus before it is activated").toBeFocused();

      await page.keyboard.press(key);
      await expect(phaseOf(win)).toHaveAttribute("data-phase", "loading");
      await settle(page);
      expectInLivePanel(await readFocus(page), `while the retry is loading (after ${key})`);
    });
  }

  test("when the retry fails again the visitor can still open the site in a new tab and focus is not lost", async ({ page }) => {
    const { site, win } = await openBlocked(page, mode);
    await expectOpenInNewTabReachable(page, win, "on the first block");
    const before = site.requests;

    await tryAgain(win).focus();
    await expect(tryAgain(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(phaseOf(win)).toHaveAttribute("data-phase", "loading");
    await expect.poll(() => site.requests, { message: "the retry asked the site again" }).toBeGreaterThan(before);
    expectInWindow(await readFocus(page), "while the second attempt is loading");
    await expect(phaseOf(win)).toHaveAttribute("data-phase", "blocked", { timeout: blockedTimeout });
    await expect(fallbackOf(win).getByRole("heading", { name: "arXiv Search didn't load in this window" })).toBeVisible();
    await settle(page);

    await expectOpenInNewTabReachable(page, win, "after the second block");
    expectInWindow(await readFocus(page), "after the retry failed again");
  });

  test("when the site becomes ready on retry the live site shows and focus is not lost", async ({ page }) => {
    const { site, win } = await openBlocked(page, mode);
    site.ready = true;

    await tryAgain(win).focus();
    await expect(tryAgain(win)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(phaseOf(win)).toHaveAttribute("data-phase", "ready");
    await expect(fallbackOf(win)).toHaveCount(0);
    await settle(page);
    expectInWindow(await readFocus(page), "after the site became ready");
  });

  test("opening Try it live from Overview's Try it here button still focuses the Try it live tab", async ({ page }) => {
    await blockOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockArxiv(page, false);
    const win = await mode.open(page);
    await win.getByRole("button", { name: "Try it here" }).click();
    await expect(liveTab(win)).toHaveAttribute("aria-selected", "true");
    await expect(liveTab(win)).toBeFocused();
  });
}

for (const [width, height] of [[320, 640], [390, 844]]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test.beforeEach(() => { test.setTimeout(60_000); });
    defineTests(phoneMode(width, height));
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(() => { test.setTimeout(60_000); });
  defineTests(desktopMode);
});
