import { expect, test, type Page } from "@playwright/test";

/* Phone visitor, browser without the Navigation API: Back from the arXiv Search live demo (a cross-origin frame that
   has posted its ready message) must return to a usable home screen without any page error, on every visit, and the
   visitor can then open another app and leave it with one Back. The live site is a local stand-in served by a route
   after a short delay; nothing leaves the machine. */

const arxivOrigin = "https://arxiv.agarwal-labs.com";
const arxivWin = '.os-win[data-app="arxiv"]';
const robotWin = '.os-win[data-app="robotvacuum"]';
const foreground = ".os-win:not(.is-minimized)";

/* The stand-in arXiv Search is served by a route, so Chromium counts it as a public site and blocks its link back to
   the local test server (same arrangement as the stray-frame test). */
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
  launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks"] }
});

let errors: string[] = [];

test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const site = new URL(baseURL!).origin;
  /* Before any page script, in every frame: the site sees a browser without the Navigation API. */
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined, configurable: true }));
  /* Every other third-party request is refused (later routes win, so the live-site route below is tried first). */
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.route(`${arxivOrigin}/**`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><meta charset="utf-8"><title>arXiv Search</title></head><body>
<h1>Mock arXiv Search</h1>
<script>try { parent.postMessage({ type: "arxiv-search:ready" }, new URL(document.referrer).origin); } catch (error) {}</script>
</body></html>`
    });
  });
});

/* Asserts with the error text in the message so a failure shows what was thrown. */
function expectNoPageErrors(label: string) {
  expect(errors, `${label}: page errors were thrown: ${errors.join(" | ")}`).toEqual([]);
}

/* Starts from about:blank so leaving the site is observable. */
async function visitHome(page: Page) {
  await page.goto("about:blank");
  await page.goto("./");
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await expect(page.locator(foreground), "no window is open on the first screen").toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { navigation?: unknown }).navigation), "precondition: the Navigation API is absent").toBeUndefined();
  return page.url();
}

const appButton = (page: Page, name: string) => page.locator(".os-home__grid").getByRole("button", { name, exact: true });
/* The page may be navigating away (a Back that leaves the site), so a destroyed context reads as "unknown", not a crash. */
const homeInert = (page: Page) => page.evaluate(() => (document.querySelector(".os-home") as HTMLElement | null)?.inert).catch(() => undefined);
/* One Back, scheduled so the call returns before any navigation it causes can destroy the page's context. */
const pressBack = (page: Page) => page.evaluate(() => { setTimeout(() => history.back(), 0); });

/* arXiv Search from the home grid, then its live demo, until the stand-in's content is showing. */
async function openLiveDemo(page: Page) {
  await appButton(page, "arXiv Search").tap();
  const win = page.locator(arxivWin);
  await expect(win).toBeVisible();
  await expect.poll(() => homeInert(page), { message: "the home screen is inert while arXiv Search covers it" }).toBe(true);
  await win.getByRole("tab", { name: "Try it live" }).tap();
  const live = page.frameLocator(`${arxivWin} iframe.ax-live__frame`);
  await expect(live.getByRole("heading", { name: "Mock arXiv Search" })).toBeVisible();
  await expect(win.locator(".ax-live__cover"), "the live demo has announced it is ready").toBeHidden();
}

async function expectUsableHome(page: Page, homeUrl: string, label: string) {
  /* First, before anything evaluates in the page: one Back must keep the visitor on the site's home URL. */
  await expect(page, `${label}: still on the site at the original URL`).toHaveURL(homeUrl);
  await expect(page.locator(arxivWin).filter({ visible: true }), `${label}: arXiv Search no longer covers the home screen`).toHaveCount(0);
  await expect(page.locator(foreground), `${label}: no app window is in front`).toHaveCount(0);
  await expect(page.locator(".os-home"), `${label}: the home screen is visible`).toBeVisible();
  await expect.poll(() => homeInert(page), { message: `${label}: the home screen is not inert`, timeout: 5000 }).toBe(false);
  await expect(appButton(page, "Robot Vacuum"), `${label}: the launcher is usable`).toBeEnabled();
}

/* Another app opens by touch, one Back closes it, and the visitor is still on the site. */
async function expectAnotherAppOpensAndCloses(page: Page, homeUrl: string, label: string) {
  const lengthBefore = await page.evaluate(() => history.length);
  await appButton(page, "Robot Vacuum").tap();
  await expect(page.locator(robotWin), `${label}: Robot Vacuum opens`).toBeVisible();
  await expect.poll(() => homeInert(page), { message: `${label}: the home screen is inert behind Robot Vacuum` }).toBe(true);
  await pressBack(page);
  await expectUsableHome(page, homeUrl, `${label}: after closing Robot Vacuum`);
  expect(new URL(page.url()).origin, `${label}: still on the site's origin`).toBe(new URL(homeUrl).origin);
  expect(await page.evaluate(() => history.length), `${label}: opening one app added at most one entry`).toBeLessThanOrEqual(lengthBefore + 1);
}

test("control: Back from the arXiv Search overview (no live frame) returns to a usable home screen", async ({ page }) => {
  const homeUrl = await visitHome(page);
  await appButton(page, "arXiv Search").tap();
  await expect(page.locator(arxivWin)).toBeVisible();
  await pressBack(page);
  await expectUsableHome(page, homeUrl, "control Back");
  expectNoPageErrors("control");
});

test("Back from the live arXiv demo throws no page error and leaves a usable home screen", async ({ page }) => {
  const homeUrl = await visitHome(page);
  await openLiveDemo(page);
  expectNoPageErrors("before Back");

  await pressBack(page);
  await expectUsableHome(page, homeUrl, "Back from the live demo");
  expectNoPageErrors("after Back from the live demo");

  await expectAnotherAppOpensAndCloses(page, homeUrl, "after the live demo");
  expectNoPageErrors("after opening and closing another app");
});

test("after a reload, opening the live demo and pressing Back again throws no page error", async ({ page }) => {
  const homeUrl = await visitHome(page);
  await openLiveDemo(page);
  await pressBack(page);
  await expectUsableHome(page, homeUrl, "first visit");
  expectNoPageErrors("first visit");

  await page.reload();
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await expect(page.locator(foreground), "reload shows the home screen with no window").toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { navigation?: unknown }).navigation), "the Navigation API is still absent").toBeUndefined();

  await openLiveDemo(page);
  await pressBack(page);
  await expectUsableHome(page, homeUrl, "second visit after reload");
  expectNoPageErrors("second visit after reload");

  await expectAnotherAppOpensAndCloses(page, homeUrl, "second visit");
  expectNoPageErrors("end of second visit");
});

test("opening the live demo three times in one page session, each ended by one Back, throws no page error", async ({ page }) => {
  const homeUrl = await visitHome(page);
  for (const visit of ["first", "second", "third"]) {
    await openLiveDemo(page);
    await pressBack(page);
    await expectUsableHome(page, homeUrl, `${visit} live visit`);
    expectNoPageErrors(`${visit} live visit`);
  }
});
