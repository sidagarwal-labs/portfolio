import { expect, test, type Locator, type Page } from "@playwright/test";

/* Sid Search: tapping a "Try searching" suggestion sets the query and puts the matches ABOVE the profile card.
   On a phone the card (and so the chip) sits far down the page, so the visitor must be taken to the results:
   the "Results for “RAG”" heading has to land inside the viewport and below the pinned tab row.
   - Phones 390x844 and 320x640 (touch): standalone `?view=search`, and Sid Search opened from the Lab OS home
     screen (an iframe, measured in the frame's own viewport).
   - Reduced motion: the heading is in view right after the tap, without waiting for a smooth scroll.
   - Typing keeps updating results as you type; Enter still brings them into view.
   - Desktop 1440x900: the heading stays in view after clicking the chip.
   Third-party requests are refused; the boot intro is marked as already played. */

const bootKey = "search-view-booted-v1";
const searchWin = '.os-win[data-app="search"]';
const headingText = "Results for “RAG”";
const phones = [{ width: 390, height: 844 }, { width: 320, height: 640 }];

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.addInitScript((key) => {
    try { sessionStorage.setItem(key, "1"); } catch { /* storage unavailable: the intro is skipped another way */ }
  }, bootKey);
});

/* Each opener returns `root`: the page body, or the body of the Lab OS iframe, where the search UI lives. */
async function openStandalone(page: Page) {
  await page.goto("./?view=search");
  await expect(page.locator("#se-query")).toBeVisible();
  return page.locator("body");
}

/* A first phone visit from `/`: no saved layout, Sid Search opened by tapping its home-screen icon. */
async function openEmbedded(page: Page) {
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  await home.locator(".os-home__grid .os-icon", { hasText: "Sid Search" }).tap();
  await expect(page.locator(searchWin)).toBeVisible();
  const frame = page.frameLocator(`${searchWin} iframe`);
  await expect(frame.locator("#se-query")).toBeVisible();
  return frame.locator("body");
}

async function measure(target: Locator) {
  return target.evaluate((el) => {
    const win = el.ownerDocument.defaultView!;
    const nav = el.ownerDocument.querySelector('.se-header nav[aria-label="Primary"]');
    const box = el.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, navBottom: nav ? nav.getBoundingClientRect().bottom : Number.NaN, innerHeight: win.innerHeight };
  });
}

/* >= 0 when the heading is fully below the pinned tab row (1px tolerance) and inside the viewport. */
async function headingSlack(heading: Locator) {
  const m = await measure(heading);
  return Math.min(m.top - (m.navBottom - 1), m.innerHeight - m.bottom);
}

/* >= 0 when the element starts below the pinned tab row and inside the viewport. */
async function startSlack(el: Locator) {
  const m = await measure(el);
  return Math.min(m.top - (m.navBottom - 1), m.innerHeight - m.top - 1);
}

/* A visitor scrolls to the chip, then uses it. Returns the heading and first result title. */
async function tapSuggestion(root: Locator, tap: boolean) {
  const chip = root.locator(".se-hero__try").getByRole("button", { name: "RAG", exact: true });
  await chip.scrollIntoViewIfNeeded();
  await expect(chip, "the chip is on screen before it is used").toBeInViewport();
  const heading = root.locator("#se-matches-heading");
  await expect(heading, "no results before the chip is used").toHaveCount(0);
  if (tap) await chip.tap();
  else await chip.click();
  await expect(heading, "the matches section exists after the chip is used").toHaveCount(1);
  await expect(heading).toHaveText(headingText);
  await expect(root.locator(".se-matches .se-result h3")).toHaveText(["NVDocs RAG", "arXiv Search"]);
  return { heading, firstTitle: root.locator(".se-matches .se-result h3").first() };
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("standalone: tapping the RAG suggestion shows its results under the pinned tabs", async ({ page }) => {
      const root = await openStandalone(page);
      const { heading, firstTitle } = await tapSuggestion(root, true);

      await expect.poll(() => headingSlack(heading), { timeout: 2000, message: "results heading is inside the viewport, below the tab row" }).toBeGreaterThanOrEqual(0);
      await expect.poll(() => startSlack(firstTitle), { timeout: 2000, message: "first result title is on screen" }).toBeGreaterThanOrEqual(0);
    });

    test("inside Lab OS: tapping the RAG suggestion shows its results in the app's own viewport", async ({ page }) => {
      const root = await openEmbedded(page);
      const { heading, firstTitle } = await tapSuggestion(root, true);

      await expect.poll(() => headingSlack(heading), { timeout: 2000, message: "results heading is inside the frame's viewport, below the tab row" }).toBeGreaterThanOrEqual(0);
      await expect.poll(() => startSlack(firstTitle), { timeout: 2000, message: "first result title is on screen in the frame" }).toBeGreaterThanOrEqual(0);
    });

    test("reduced motion: the results are on screen right after the tap", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const root = await openStandalone(page);
      const { heading } = await tapSuggestion(root, true);

      await expect.poll(() => headingSlack(heading), { timeout: 1000, message: "no smooth scroll to wait for" }).toBeGreaterThanOrEqual(0);
    });
  });
}

test.describe("phone 390x844 typing", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("typing updates the results as you type and Enter brings them into view", async ({ page }) => {
    const root = await openStandalone(page);
    const query = page.getByLabel("Search Sid's work");
    const heading = root.locator("#se-matches-heading");
    const titles = root.locator(".se-matches .se-result h3");

    await query.fill("RA");
    await expect(heading).toHaveText("Results for “RA”");
    await query.pressSequentially("G");
    await expect(heading).toHaveText(headingText);
    await expect(titles).toHaveText(["NVDocs RAG", "arXiv Search"]);

    await query.press("Enter");
    await expect.poll(() => headingSlack(heading), { timeout: 2000, message: "Enter shows the results" }).toBeGreaterThanOrEqual(0);
  });
});

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("clicking the RAG suggestion leaves the results heading in view", async ({ page }) => {
    const root = await openStandalone(page);
    const { heading } = await tapSuggestion(root, false);

    await expect.poll(() => headingSlack(heading), { timeout: 2000, message: "results heading is inside the viewport" }).toBeGreaterThanOrEqual(0);
  });
});
