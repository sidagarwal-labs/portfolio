import { expect, test, type Page } from "@playwright/test";

/* Sid Search on a phone: the rounded search box must sit inside its header bar (left edges aligned, right edge not
   past the bar's right edge), both as the full page and inside Lab OS's "Sid Search" window. At 320px the box used to
   overhang the bar on the right; 390px already fit. Measured in CSS pixels with a 1px rounding allowance. */

const tolerance = 1;
const query = "retrieval";

test.beforeEach(async ({ page }) => {
  /* Only the local preview server is reachable; every third-party request is answered locally. */
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** Rounded left/right edges of the header bar and the search box, measured in the document that contains `scope`. */
async function measure(scope: Page | ReturnType<Page["frameLocator"]>) {
  const bar = scope.locator(".se-header__bar");
  const box = scope.locator("form.se-box");
  await expect(bar).toBeVisible();
  await expect(box).toBeVisible();
  const [barRect, boxRect] = await Promise.all([
    bar.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; }),
    box.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; })
  ]);
  return { barLeft: barRect.left, barRight: barRect.right, boxLeft: boxRect.left, boxRight: boxRect.right };
}

function expectBoxInsideBar(m: Awaited<ReturnType<typeof measure>>, label: string) {
  const summary = `${label}: bar ${m.barLeft}..${m.barRight}, box ${m.boxLeft}..${m.boxRight}`;
  expect(m.boxRight, `box right ${m.boxRight} vs bar right ${m.barRight} (overhang ${(m.boxRight - m.barRight).toFixed(2)}px) - ${summary}`)
    .toBeLessThanOrEqual(m.barRight + tolerance);
  expect(Math.abs(m.boxLeft - m.barLeft), `box left ${m.boxLeft} vs bar left ${m.barLeft} - ${summary}`).toBeLessThanOrEqual(tolerance);
}

async function openFullPage(page: Page) {
  await page.goto("./?view=search");
  await expect(page.locator("#se-query")).toBeVisible();
  await expect(page.locator(".se-boot")).toHaveCount(0);
}

async function openInLabOs(page: Page) {
  await page.goto("./");
  await expect(page.locator(".os-home")).toBeVisible();
  await page.locator(".os-home__grid").getByRole("button", { name: "Sid Search", exact: true }).tap();
  const win = page.locator('.os-win[data-app="search"]');
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  const frame = page.frameLocator('.os-win[data-app="search"] iframe');
  await expect(frame.locator("#se-query")).toBeVisible();
  return frame;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, clientWidth } = await page.locator("html").evaluate((html) => ({ scrollWidth: html.scrollWidth, clientWidth: html.clientWidth }));
  expect(scrollWidth, `${label}: scrollWidth ${scrollWidth} vs clientWidth ${clientWidth}`).toBeLessThanOrEqual(clientWidth);
}

test.describe("phone 320x640", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("full-page Sid Search: the search box fits inside its header bar", async ({ page }) => {
    await openFullPage(page);
    expectBoxInsideBar(await measure(page), "full page at 320x640");
  });

  test("Lab OS Sid Search window: the search box fits inside its header bar", async ({ page }) => {
    const frame = await openInLabOs(page);
    expectBoxInsideBar(await measure(frame), "Lab OS frame at 320x640");
  });

  test("full-page Sid Search has no horizontal document overflow", async ({ page }) => {
    await openFullPage(page);
    await expectNoHorizontalOverflow(page, "full page at 320x640");
  });

  test("typing a query updates the results and the clear button empties the box", async ({ page }) => {
    await openFullPage(page);
    const input = page.locator("#se-query");
    await input.fill(query);
    await expect(input).toHaveValue(query);
    await expect(page.locator(".se-matches")).toBeVisible();
    await expect(page.locator(".se-matches h2")).toContainText(query);
    await expect(page.locator(".se-matches .se-result").first()).toBeVisible();

    const clear = page.getByRole("button", { name: "Clear search" });
    await expect(clear).toBeVisible();
    await clear.click();
    await expect(input).toHaveValue("");
    await expect(clear).toHaveCount(0);
  });
});

test.describe("phone 390x844 (control)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("full-page Sid Search: the search box fits inside its header bar", async ({ page }) => {
    await openFullPage(page);
    expectBoxInsideBar(await measure(page), "full page at 390x844");
  });
});
