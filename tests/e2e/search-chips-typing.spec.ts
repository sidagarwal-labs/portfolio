import { expect, test, type Page } from "@playwright/test";

/* Issue #199, Sid Search on a phone (390x844, touch, reduced motion, boot already seen). A suggestion offered after a query
   with no results must show its results below the sticky navigation, and ordinary keystrokes must not move the page. */

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.addInitScript(() => sessionStorage.setItem("search-view-booted-v1", "1"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./?view=search");
  await expect(page.locator("#se-query")).toBeVisible();
});

const geometry = (page: Page) => page.evaluate(() => {
  const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? null;
  const input = document.getElementById("se-query")!.getBoundingClientRect();
  return {
    scrollY: window.scrollY, innerHeight: window.innerHeight, inputTop: input.top, inputBottom: input.bottom,
    navBottom: document.querySelector(".se-header")!.getBoundingClientRect().bottom,
    heading: top("#se-matches-heading"), result: top(".se-matches .se-result")
  };
});

/* Waits until two reads agree, so reflow and any scrolling have finished. */
async function settled(page: Page) {
  let last = "";
  await expect.poll(async () => {
    const now = JSON.stringify(await geometry(page));
    const same = now === last;
    last = now;
    return same;
  }, { message: "layout settled" }).toBe(true);
}

test("typing from a slightly scrolled page keeps the page, focus and query steady while results stay live", async ({ page }) => {
  const input = page.locator("#se-query");
  await input.tap();
  await input.fill("");
  await page.keyboard.press("r");
  await expect(page.locator("#se-matches-heading")).toHaveText("Results for “r”");
  /* Only isolates ordinary reflow from scrolling. */
  await page.addStyleTag({ content: "html, html * { overflow-anchor: none !important; }" });
  await page.evaluate(() => window.scrollTo(0, 16));
  await settled(page);
  const start = await geometry(page);
  expect(start.scrollY, "the page is slightly scrolled").toBe(16);
  expect(start.inputTop, "the search box is comfortably inside the viewport").toBeGreaterThanOrEqual(40);
  expect(start.inputBottom, "the search box is comfortably inside the viewport").toBeLessThanOrEqual(start.innerHeight - 40);

  let typed = "r";
  for (const key of ["o", "b", "o", "t"]) {
    await page.keyboard.press(key);
    typed += key;
    await expect(page.locator("#se-matches-heading")).toHaveText(`Results for “${typed}”`);
    await settled(page);
    await expect(input, `after "${typed}" focus stays in the search box`).toBeFocused();
    await expect(input).toHaveValue(typed);
    expect((await geometry(page)).scrollY, `after "${typed}" the page has not scrolled`).toBe(16);
  }
});

test("a suggestion offered for a query with no results shows its results below the sticky navigation", async ({ page }) => {
  const input = page.locator("#se-query");
  await input.tap();
  await input.fill("");
  await page.keyboard.type("zzqx");
  await expect(page.locator(".se-matches .se-stats")).toContainText("No results");

  /* Scroll until the results heading is under the pinned tabs row while the suggestion is still tappable. */
  await page.evaluate(() => {
    const heading = document.getElementById("se-matches-heading")!.getBoundingClientRect();
    const pinned = document.querySelector(".se-header")!.getBoundingClientRect().height - document.querySelector(".se-header__bar")!.getBoundingClientRect().height;
    window.scrollTo(0, Math.round(heading.top + window.scrollY - pinned + 16));
  });
  await settled(page);
  const before = await geometry(page);
  expect(before.heading, "precondition: the no-results heading is under the navigation").toBeLessThan(before.navBottom);
  const suggestion = page.locator(".se-suggestions").getByRole("button", { name: "RAG", exact: true });
  await expect(suggestion).toBeVisible();

  await suggestion.tap();
  await expect(input).toHaveValue("RAG");
  await expect(page.locator("#se-matches-heading")).toHaveText("Results for “RAG”");
  await expect(page.locator(".se-matches .se-result").first()).toBeAttached();
  await settled(page);
  const after = await geometry(page);
  expect(after.heading!, "results heading is not hidden behind the sticky navigation").toBeGreaterThanOrEqual(after.navBottom - 1);
  expect(after.heading!, "results heading is on screen").toBeLessThan(after.innerHeight);
  expect(after.result!, "the first result is below the navigation").toBeGreaterThanOrEqual(after.navBottom - 1);
  expect(after.result!, "the first result starts on screen").toBeLessThan(after.innerHeight);
});
