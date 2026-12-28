import { expect, test, type Locator, type Page } from "@playwright/test";

/* First-time phone visitor: the project guide ("Start with a project") sits below the 17+ app icons, out of sight on the
   first screen. The phone home must offer ONE visible control, named for projects and outside the Apps and Project guide
   lists, fully on the first screen without scrolling, which takes the visitor to the guide in a single tap or Enter
   press, with no route change. The rest of the journey (first icon row, overflow, guide order, arXiv Search) must hold. */

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];
const styles: Array<{ name: string; style?: "retro" }> = [{ name: "Modern" }, { name: "Retro", style: "retro" }];

/* Every third-party request is answered locally: GitHub with a stub page, everything else refused. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    if (new URL(route.request().url()).hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    return route.abort();
  });
}

/* A first visit from "/" with nothing saved; Retro is chosen the way other phone tests do, through its saved style. */
async function firstVisit(page: Page, style?: "retro") {
  await stubOutside(page);
  if (style) await page.addInitScript((value) => localStorage.setItem("lab-os-style-v1", value), style);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (style) await expect(page.locator(".os.os--retro")).toBeVisible();
  return home;
}

/* Visible buttons or links named for projects that are not entries of the Apps icons or the Project guide. */
async function shortcutsOf(home: Locator) {
  const candidates = await home.getByRole("button", { name: /projects/i }).or(home.getByRole("link", { name: /projects/i })).all();
  const found: Locator[] = [];
  for (const candidate of candidates) {
    if (!(await candidate.isVisible())) continue;
    const inList = await candidate.evaluate((el) => Boolean(el.closest('ul[aria-label="Apps"], ul[aria-label="Project guide"]')));
    if (!inList) found.push(candidate);
  }
  return found;
}

/* Measured first, so a missing shortcut fails on data rather than on a locator wait. */
async function requireShortcut(page: Page, home: Locator) {
  const scrolled = await page.evaluate(() => ({ home: document.querySelector<HTMLElement>(".os-home")!.scrollTop, window: window.scrollY }));
  expect(scrolled, "the first screen is measured unscrolled").toEqual({ home: 0, window: 0 });
  const found = await shortcutsOf(home);
  expect(found.length, "exactly one first-screen projects shortcut (visible button/link named /projects/i outside the Apps and Project guide lists)").toBe(1);
  return found[0];
}

/* The guide heading's position against the viewport, wherever the home has scrolled to. */
const headingRect = (page: Page) =>
  page.evaluate(() => {
    const heading = [...document.querySelectorAll<HTMLElement>(".os-home h2")].find((el) => el.textContent?.trim() === "Start with a project");
    if (!heading) return null;
    const box = heading.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, innerHeight: window.innerHeight, visible: box.height > 0 };
  });

/* Focus is on the heading, or on a section that holds the Project guide list but not the Apps list. */
const focusIsOnGuide = (page: Page) =>
  page.evaluate(() => {
    const home = document.querySelector<HTMLElement>(".os-home")!;
    const heading = [...home.querySelectorAll<HTMLElement>("h2")].find((el) => el.textContent?.trim() === "Start with a project");
    const active = document.activeElement;
    if (!heading || !active) return false;
    if (active === heading) return true;
    return active !== home && active.contains(heading) && Boolean(active.querySelector('ul[aria-label="Project guide"]')) && !active.querySelector('ul[aria-label="Apps"]');
  });

async function expectGuideReached(page: Page, label: string) {
  await expect
    .poll(async () => {
      const rect = await headingRect(page);
      return Boolean(rect && rect.visible && rect.top >= 0 && rect.bottom <= rect.innerHeight);
    }, { message: `${label}: "Start with a project" heading is fully inside the viewport` })
    .toBe(true);
  await expect.poll(() => focusIsOnGuide(page), { message: `${label}: keyboard focus moved to the guide heading or its section` }).toBe(true);
}

/* Before any interaction the guide is off screen: the control must really move the visitor, not just sit by it. */
async function expectGuideOffscreen(page: Page, label: string) {
  const rect = await headingRect(page);
  expect(rect, `${label}: the guide heading exists`).not.toBeNull();
  expect(rect!.top, `${label}: the guide starts below the first screen (top ${Math.round(rect!.top)}, viewport ${rect!.innerHeight})`).toBeGreaterThanOrEqual(rect!.innerHeight);
}

async function firstRow(page: Page) {
  return page.evaluate(() => {
    const home = document.querySelector<HTMLElement>(".os-home")!;
    const items = [...home.querySelectorAll<HTMLElement>('ul[aria-label="Apps"] > li')].map((li) => {
      const box = (li.querySelector("button.os-icon") ?? li).getBoundingClientRect();
      return { name: li.textContent?.trim() ?? "", top: box.top, bottom: box.bottom };
    });
    const row = items.filter((item) => Math.abs(item.top - items[0].top) <= 1);
    return { homeScroll: home.scrollTop, windowScroll: window.scrollY, innerHeight: window.innerHeight, row, count: items.length };
  });
}

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const routeOf = (page: Page) => page.evaluate(() => ({ path: location.pathname, search: location.search }));

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height} projects shortcut`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const { name, style } of styles) {
      const label = `${width}x${height} ${name}`;

      test(`${name}: a projects shortcut is fully on the first screen without scrolling and is at least 24x24`, async ({ page }) => {
        const home = await firstVisit(page, style);
        const control = await requireShortcut(page, home);
        const box = (await control.boundingBox())!;
        const inner = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
        expect(box.x, `${label}: starts inside the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.y, `${label}: starts inside the viewport (top ${Math.round(box.y)})`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${label}: fits the width`).toBeLessThanOrEqual(inner.w);
        expect(box.y + box.height, `${label}: ends within the ${inner.h}px first screen (bottom ${Math.round(box.y + box.height)})`).toBeLessThanOrEqual(inner.h);
        expect(box.width, `${label}: control width`).toBeGreaterThanOrEqual(24);
        expect(box.height, `${label}: control height`).toBeGreaterThanOrEqual(24);
      });

      test(`${name}: tapping the shortcut brings the guide into view, moves focus and keeps the route`, async ({ page }) => {
        const home = await firstVisit(page, style);
        const control = await requireShortcut(page, home);
        expect(await home.getByRole("heading", { name: "Start with a project", exact: true }).count(), `${label}: one guide heading`).toBe(1);
        await expectGuideOffscreen(page, label);
        const before = await routeOf(page);
        expect(before, `${label}: starts at the root with no query`).toEqual({ path: "/", search: "" });
        await control.tap();
        await expectGuideReached(page, label);
        expect(await routeOf(page), `${label}: no route change`).toEqual(before);
      });

      /* Controls: these hold before and after a shortcut exists. */
      test(`control: ${name} keeps the first icon row on the first screen, no overflow, and the guide below the Apps`, async ({ page }) => {
        const home = await firstVisit(page, style);
        const { homeScroll, windowScroll, innerHeight, row, count } = await firstRow(page);
        expect(count, `${label}: the Apps list has icons`).toBeGreaterThan(0);
        expect(homeScroll, `${label}: home is not scrolled`).toBe(0);
        expect(windowScroll, `${label}: window is not scrolled`).toBe(0);
        for (const item of row) {
          expect(item.top, `${label}: "${item.name}" starts on screen`).toBeGreaterThanOrEqual(0);
          expect(item.bottom, `${label}: first-row icon "${item.name}" ends within the ${innerHeight}px viewport`).toBeLessThanOrEqual(innerHeight);
        }
        expect(await horizontalOverflow(page), `${label}: no horizontal overflow`).toBeLessThanOrEqual(0);
        const apps = (await home.getByRole("list", { name: "Apps", exact: true }).boundingBox())!;
        const guide = (await home.getByRole("list", { name: "Project guide", exact: true }).boundingBox())!;
        expect(guide.y, `${label}: the guide stays below the Apps list`).toBeGreaterThanOrEqual(apps.y + apps.height - 1);
      });
    }

    test("after the jump, tapping arXiv Search shows Sid's role and the source link", async ({ page }) => {
      const home = await firstVisit(page);
      const control = await requireShortcut(page, home);
      await control.tap();
      await expectGuideReached(page, `${width}x${height}`);
      const entry = home.getByRole("list", { name: "Project guide", exact: true }).getByRole("button", { name: /^arXiv Search\b/ });
      expect(await entry.count(), "one arXiv Search guide entry").toBe(1);
      await entry.tap();
      const win = page.getByRole("region", { name: "arXiv Search", exact: true });
      await expect(win).toBeVisible();
      await expect.poll(() => win.innerText(), { message: "arXiv Search window shows Sid's role" }).toMatch(/sid['’]s role/i);
      await expect(win.getByRole("link", { name: "Code on GitHub" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/arxiv-search");
    });
  });
}

test.describe("phone 390x844 keyboard", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("pressing Enter on the focused projects shortcut reaches the guide and moves focus", async ({ page }) => {
    const home = await firstVisit(page);
    const control = await requireShortcut(page, home);
    await expectGuideOffscreen(page, "390x844 keyboard");
    await control.focus();
    await expect(control, "the shortcut takes keyboard focus").toBeFocused();
    const before = await routeOf(page);
    await page.keyboard.press("Enter");
    await expectGuideReached(page, "390x844 keyboard");
    expect(await routeOf(page), "no route change").toEqual(before);
  });
});
