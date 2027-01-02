import { expect, test, type FrameLocator, type Page } from "@playwright/test";

/* Sid Search must find the three projects the README highlights (Looped Transformers, Fourteen Nights and the
   software factory), by name and by the topic a visitor would type, and keep its existing behavior for other queries.
   - Phones 390x844 and 320x640 (touch): standalone `?view=search` for every case, and Sid Search opened from the
     Lab OS home screen (an iframe) from a fresh `/` for the same cases.
   - Controls that hold today: "RAG" lists exactly NVDocs RAG and arXiv Search; "xyzzy" shows "No results".
   Third-party requests are refused; the boot intro is marked as already played. */

const bootKey = "search-view-booted-v1";
const searchWin = '.os-win[data-app="search"]';
const phones = [{ width: 390, height: 844 }, { width: 320, height: 640 }];
const loopedHref = "https://github.com/sidagarwal-labs/looped-compute-budget";
const nightsHref = "https://github.com/sidagarwal-labs/fourteen-nights";

type Scope = Page | FrameLocator;

type Case = { name: string; query: string; check: (scope: Scope) => Promise<void> };

const titleLinks = (scope: Scope) => scope.locator(".se-matches .se-result h3 .se-result__title");

/* Some result title contains `text` (case-insensitive) and links to exactly `href`. */
async function expectTitleLink(scope: Scope, text: string, href: string) {
  const link = titleLinks(scope).filter({ hasText: new RegExp(text, "i") });
  await expect(link, `a result titled "${text}"`).not.toHaveCount(0);
  await expect(link.first(), `"${text}" links to its repository`).toHaveAttribute("href", href);
}

const cases: Case[] = [
  {
    name: "control: RAG lists NVDocs RAG then arXiv Search",
    query: "RAG",
    check: (scope) => expect(scope.locator(".se-matches .se-result h3")).toHaveText(["NVDocs RAG", "arXiv Search"]),
  },
  {
    name: "control: a nonsense query shows No results",
    query: "xyzzy",
    check: async (scope) => {
      await expect(scope.locator(".se-matches .se-stats")).toContainText("No results");
      await expect(scope.locator(".se-matches .se-result")).toHaveCount(0);
    },
  },
  {
    name: "Looped Transformers opens its repository",
    query: "Looped Transformers",
    check: (scope) => expectTitleLink(scope, "Looped Transformers", loopedHref),
  },
  {
    name: "Fourteen Nights opens its repository",
    query: "Fourteen Nights",
    check: (scope) => expectTitleLink(scope, "Fourteen Nights", nightsHref),
  },
  {
    name: "software factory ranks the in-site /factory route first",
    query: "software factory",
    check: async (scope) => {
      const first = titleLinks(scope).first();
      await expect(first, "the first result is the factory page").toHaveText(/factory/i);
      await expect(first).toHaveAttribute("href", /\/factory$/);
      const sameOrigin = await first.evaluate((el) => {
        const anchor = el as HTMLAnchorElement;
        return anchor.origin === anchor.ownerDocument.location.origin && anchor.pathname.endsWith("/factory");
      });
      expect(sameOrigin, "the link stays on this site").toBe(true);
    },
  },
  {
    name: "topic LLM benchmark finds Fourteen Nights",
    query: "LLM benchmark",
    check: (scope) => expectTitleLink(scope, "Fourteen Nights", nightsHref),
  },
  {
    name: "topic training efficiency finds Looped Transformers",
    query: "training efficiency",
    check: (scope) => expectTitleLink(scope, "Looped Transformers", loopedHref),
  },
];

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.addInitScript((key) => {
    try { sessionStorage.setItem(key, "1"); } catch { /* storage unavailable: the intro is skipped another way */ }
  }, bootKey);
});

async function openStandalone(page: Page): Promise<Scope> {
  await page.goto("./?view=search");
  await expect(page.locator("#se-query")).toBeVisible();
  return page;
}

/* A first phone visit from `/`: Sid Search opened by tapping its home-screen icon. */
async function openEmbedded(page: Page): Promise<Scope> {
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  await home.locator(".os-home__grid .os-icon", { hasText: "Sid Search" }).tap();
  await expect(page.locator(searchWin)).toBeVisible();
  const frame = page.frameLocator(`${searchWin} iframe`);
  await expect(frame.locator("#se-query")).toBeVisible();
  return frame;
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    for (const { name, query, check } of cases) {
      test(`standalone: ${name}`, async ({ page }) => {
        const scope = await openStandalone(page);
        await scope.getByLabel("Search Sid's work").fill(query);
        await expect(scope.locator(".se-matches")).toBeVisible();
        await check(scope);
      });
    }

    test("inside Lab OS: the same queries find the same results in the app's frame", async ({ page }) => {
      const scope = await openEmbedded(page);
      const input = scope.getByLabel("Search Sid's work");
      for (const { name, query, check } of cases) {
        await test.step(`${name} (${query})`, async () => {
          await input.fill(query);
          await expect(scope.locator("#se-matches-heading")).toHaveText(`Results for “${query}”`);
          await check(scope);
        });
      }
    });
  });
}
