import { expect, test, type Locator, type Page } from "@playwright/test";
import { selectedProjects } from "../../src/content/journalContent";

/* First-time visitor: the arXiv Search app's Overview must say, as visible text near the top, what Sid personally did.
   The authored role statement is the first sentence of the arXiv Search entry in selectedProjects. */

const arxivWin = '.os-win[data-app="arxiv"]';
const liveSite = "https://arxiv.agarwal-labs.com/";
const repo = "https://github.com/sidagarwal-labs/arxiv-search";
const heroName = "An AI research assistant for arXiv papers";

const description = selectedProjects.find((project) => project.title === "arXiv Search")?.description ?? "";
const roleStatement = description.slice(0, description.indexOf(". ") + 1);

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

/* Every third-party request is answered locally: GitHub with a stub page, launches with an empty list, the rest refused. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    if (hostname === "ll.thespacedevs.com") return route.fulfill({ json: { results: [] } });
    return route.abort();
  });
}

/* The hero and its three actions must resolve on any version of the page; only the statement is under test. */
async function heroOf(win: Locator) {
  const overview = win.getByRole("tabpanel", { name: "Overview" });
  await expect(overview).toBeVisible();
  const hero = overview.getByRole("region", { name: heroName, exact: true });
  await expect(hero).toBeVisible();
  const liveLink = hero.getByRole("link", { name: "Open live site" });
  const tryButton = hero.getByRole("button", { name: "Try it here" });
  const codeLink = hero.getByRole("link", { name: "Code on GitHub" });
  for (const action of [liveLink, tryButton, codeLink]) await expect(action).toBeVisible();
  return { overview, hero, liveLink, codeLink };
}

async function expectStatementVisible(hero: Locator) {
  expect(roleStatement.length, "the authored role statement exists in selectedProjects").toBeGreaterThan(20);
  const statement = hero.getByText(roleStatement).first();
  await expect(statement, "the role statement is visible text inside the Overview hero").toBeVisible();
  return statement;
}

/* A box lies inside the viewport and inside the Overview panel that scrolls it, so nothing here needs a scroll. */
async function expectInView(page: Page, panel: Locator, target: Locator, label: string) {
  const viewport = page.viewportSize()!;
  const panelBox = (await panel.boundingBox())!;
  const box = (await target.boundingBox())!;
  expect(box, `${label}: has a box`).toBeTruthy();
  expect(box.y, `${label}: top inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${label}: bottom inside the viewport`).toBeLessThanOrEqual(viewport.height + 0.5);
  expect(box.x, `${label}: left inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label}: right inside the viewport`).toBeLessThanOrEqual(viewport.width + 0.5);
  expect(box.y, `${label}: top inside the Overview panel`).toBeGreaterThanOrEqual(panelBox.y - 0.5);
  expect(box.y + box.height, `${label}: bottom inside the Overview panel`).toBeLessThanOrEqual(panelBox.y + panelBox.height + 0.5);
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("the arXiv Search Overview states what Sid built above the fold, beside the demo and source actions", async ({ page }) => {
      await stubOutside(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("./");
      const home = page.locator(".os-home");
      await expect(home).toBeVisible();
      const icon = home.getByRole("button", { name: "arXiv Search", exact: true });
      await icon.scrollIntoViewIfNeeded();
      await icon.tap();
      const win = page.locator(arxivWin);
      await expect(win).toHaveClass(/is-active/);
      await expect(win.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");

      const { overview, hero, liveLink, codeLink } = await heroOf(win);
      const statement = await expectStatementVisible(hero);

      /* Nothing below scrolls: the statement and the actions are all on the first screen. */
      expect(await overview.evaluate((el) => el.scrollTop), "Overview panel is not scrolled").toBe(0);
      expect(await page.evaluate(() => window.scrollY), "page is not scrolled").toBe(0);
      await expectInView(page, overview, statement, "role statement");
      await expectInView(page, overview, liveLink, "Open live site");
      await expectInView(page, overview, codeLink, "Code on GitHub");

      await expect(liveLink).toHaveAttribute("href", liveSite);
      await expect(codeLink).toHaveAttribute("href", repo);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no horizontal overflow").toBeLessThanOrEqual(0);
    });
  });
}

test("the arXiv Search Overview states what Sid built when opened from the desktop icon", async ({ page }) => {
  await stubOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os");
  await page.getByRole("button", { name: "Show desktop", exact: true }).click();
  await page.locator(".os-icons").getByRole("button", { name: "arXiv Search", exact: true }).click();
  const win = page.locator(arxivWin);
  await expect(win).toHaveClass(/is-active/);
  await expect(win.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");

  const { overview, hero, liveLink, codeLink } = await heroOf(win);
  const statement = await expectStatementVisible(hero);
  await expectInView(page, overview, statement, "role statement");
  await expect(liveLink).toHaveAttribute("href", liveSite);
  await expect(codeLink).toHaveAttribute("href", repo);
});
