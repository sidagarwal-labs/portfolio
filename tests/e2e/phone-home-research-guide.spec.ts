import { expect, test, type Locator, type Page } from "@playwright/test";

/* First-time phone visitor interested in Sid's LLM-benchmark / training-efficiency work opens "/" with nothing saved.
   The phone home's "Project guide" (below the Apps icons, reached with "Browse projects") must list Sid's two research
   experiments, Fourteen Nights and Looped Transformers, as real links to their GitHub repositories that open in a new
   tab, with their existing authored descriptions visible. The seven existing entries stay buttons. */

type Research = { title: string; snippet: string; href: string };

const research: Research[] = [
  { title: "Fourteen Nights", snippet: "scheduling errors", href: "https://github.com/sidagarwal-labs/fourteen-nights" },
  { title: "Looped Transformers", snippet: "reusing layers", href: "https://github.com/sidagarwal-labs/looped-compute-budget" }
];

/* The seven accepted guide entries, in their accepted order; they remain buttons. */
const buttonTitles = ["arXiv Search", "Robot Vacuum", "Factory", "NVDocs RAG", "HireMe.AI", "Financial models", "Reader"];

const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
];

/* Every third-party request is answered locally: GitHub with a stub page, everything else refused. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    if (new URL(route.request().url()).hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    return route.abort();
  });
}

/* A first visit from "/" with nothing saved. */
async function firstVisit(page: Page) {
  await stubOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return home;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const startsWith = (title: string) => new RegExp(`^${escape(title)}\\b`);
const guideOf = (home: Locator) => home.getByRole("list", { name: "Project guide", exact: true });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/* Measured first, so a missing entry fails on data rather than on a locator wait. */
async function requireLink(home: Locator, title: string) {
  const guide = guideOf(home);
  expect(await guide.count(), "the phone home has one Project guide list").toBe(1);
  const link = guide.getByRole("link", { name: startsWith(title) });
  expect(await link.count(), `${title}: exactly one Project guide LINK whose accessible name begins with the title`).toBe(1);
  return link;
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height} research projects in the guide`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const { title, snippet, href } of research) {
      test(`${title}: a link to its repository with its authored description and host`, async ({ page }) => {
        const home = await firstVisit(page);
        const link = await requireLink(home, title);
        expect(await link.getAttribute("href"), `${title}: href is exactly the repository URL`).toBe(href);
        expect(await link.getAttribute("target"), `${title}: opens in a new tab`).toBe("_blank");
        expect(await link.getAttribute("rel"), `${title}: rel protects the opener`).toContain("noopener");
        const text = await link.innerText();
        expect(text, `${title}: visible authored description`).toContain(snippet);
        expect(text, `${title}: visible destination host`).toContain("github.com");
        expect(text, `${title}: visible title`).toContain(title);
      });

      test(`${title}: the entry is readable, touch-sized and inside the viewport`, async ({ page }) => {
        const home = await firstVisit(page);
        const link = await requireLink(home, title);
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeVisible();
        const box = (await link.boundingBox())!;
        expect(box.height, `${title}: tap target height`).toBeGreaterThanOrEqual(44);
        expect(box.x, `${title}: starts inside the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${title}: ends inside the viewport`).toBeLessThanOrEqual(width + 0.5);
        for (const [what, needle] of [["description", snippet], ["host", "github.com"]] as const) {
          const part = link.getByText(needle).first();
          await expect(part, `${title}: ${what} is visible`).toBeVisible();
          const partBox = (await part.boundingBox())!;
          expect(partBox.x, `${title}: ${what} starts inside the viewport`).toBeGreaterThanOrEqual(0);
          expect(partBox.x + partBox.width, `${title}: ${what} ends inside the viewport`).toBeLessThanOrEqual(width + 0.5);
          expect(partBox.x + partBox.width, `${title}: ${what} stays inside its entry`).toBeLessThanOrEqual(box.x + box.width + 1);
          expect(partBox.y + partBox.height, `${title}: ${what} stays inside its entry`).toBeLessThanOrEqual(box.y + box.height + 1);
          const size = await part.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          expect(size, `${title}: ${what} font size`).toBeGreaterThanOrEqual(12);
        }
      });
    }

    test("both entries fit the width with no horizontal overflow", async ({ page }) => {
      const home = await firstVisit(page);
      for (const { title } of research) await requireLink(home, title);
      expect(await horizontalOverflow(page), "no horizontal overflow").toBeLessThanOrEqual(0);
    });

    test("keyboard Tab from the first guide entry reaches both links", async ({ page }) => {
      const home = await firstVisit(page);
      const links = [];
      for (const { title } of research) links.push(await requireLink(home, title));
      const first = guideOf(home).getByRole("button", { name: startsWith("arXiv Search") });
      expect(await first.count(), "arXiv Search guide button").toBe(1);
      await first.focus();
      await expect(first, "the first entry takes keyboard focus").toBeFocused();
      const reached = research.map(() => false);
      for (let press = 0; press < 12; press++) {
        await page.keyboard.press("Tab");
        for (let i = 0; i < links.length; i++) if (await links[i].evaluate((el) => el === document.activeElement)) reached[i] = true;
      }
      research.forEach(({ title }, i) => expect(reached[i], `${title}: reached by Tab within 12 presses from the first entry`).toBe(true));
    });

    test("tapping a research link opens its repository in a new page", async ({ page, context }) => {
      const home = await firstVisit(page);
      for (const { title, href } of research) {
        const link = await requireLink(home, title);
        await link.scrollIntoViewIfNeeded();
        const opened = context.waitForEvent("page");
        await link.tap();
        const tab = await opened;
        await expect(tab).toHaveURL(href);
        await tab.close();
      }
    });

    /* Controls: these hold before and after the new entries exist. */
    test("control: the seven existing entries stay buttons in their accepted order and the Apps keep 17 icons", async ({ page }) => {
      const home = await firstVisit(page);
      const guide = guideOf(home);
      expect(await guide.count(), "the phone home has one Project guide list").toBe(1);
      const buttons = guide.getByRole("button");
      expect(await buttons.count(), "the guide has exactly the seven existing buttons").toBe(buttonTitles.length);
      const names = await buttons.evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ""));
      buttonTitles.forEach((title, i) => expect(names[i], `button ${i + 1} starts with ${title}`).toMatch(startsWith(title)));
      expect(await page.locator('.os-home ul[aria-label="Apps"] > li').count(), "Apps icon count").toBe(17);
      expect(await guide.getByRole("link", { name: /^Fourteen Nights\b|^Looped Transformers\b/ }).getByRole("button").count(), "new entries contain no nested buttons").toBe(0);
    });

    test("control: the Browse projects shortcut is still on the first screen and the guide sits below the Apps", async ({ page }) => {
      const home = await firstVisit(page);
      const shortcut = home.getByRole("button", { name: /browse projects/i });
      expect(await shortcut.count(), "one Browse projects button").toBe(1);
      const box = (await shortcut.boundingBox())!;
      expect(box.y + box.height, "the shortcut is on the first screen").toBeLessThanOrEqual(height);
      const apps = (await home.getByRole("list", { name: "Apps", exact: true }).boundingBox())!;
      const guide = (await guideOf(home).boundingBox())!;
      expect(guide.y, "guide is below the Apps list").toBeGreaterThanOrEqual(apps.y + apps.height - 1);
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("control: the desktop Lab OS has no Project guide list", async ({ page }) => {
    await stubOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./?view=os");
    await expect(page.locator(".os").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("list", { name: "Project guide", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Fourteen Nights\b/ })).toHaveCount(0);
  });
});
