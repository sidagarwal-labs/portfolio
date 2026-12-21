import { expect, test, type Locator, type Page } from "@playwright/test";

/* First-time phone visitor: from "/" on the Lab OS phone home, find a relevant project, understand Sid's contribution
   and reach its demo or source. The home screen must show, below the Apps icons, a "Start with a project" section whose
   "Project guide" list gives each project a tappable entry with its authored description as visible text. */

type Guide = { title: string; snippet: string; repo: boolean };

const guideEntries: Guide[] = [
  { title: "arXiv Search", snippet: "nDCG@10 from 0.51 to 0.84", repo: false },
  { title: "Robot Vacuum", snippet: "MOVA L600", repo: false },
  { title: "Factory", snippet: "software factory is building", repo: false },
  { title: "NVDocs RAG", snippet: "BM25", repo: true },
  { title: "HireMe.AI", snippet: "Built with @jeffsengsy", repo: true },
  { title: "Financial models", snippet: "earnings-model library", repo: true },
  { title: "Reader", snippet: "Microsoft 365 Copilot", repo: false }
];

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

/* A first visit from "/" with nothing saved; Retro is chosen the way other phone tests do, through its saved style. */
async function firstVisit(page: Page, style?: "retro") {
  await stubOutside(page);
  if (style) await page.addInitScript((value) => localStorage.setItem("lab-os-style-v1", value), style);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return home;
}

const guideOf = (home: Locator) => home.getByRole("list", { name: "Project guide", exact: true });
const entryOf = (guide: Locator, title: string) => guide.getByRole("button", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`) });

/* Measured first, so a missing guide fails on data rather than on a locator wait. */
async function requireGuide(home: Locator) {
  const guide = guideOf(home);
  expect(await guide.count(), "the phone home has one Project guide list").toBe(1);
  return guide;
}

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/* The home icons' first row, measured where it is with no scrolling. */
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

/* A guide entry's description is real, readable text: visible, at least 12px, inside the entry, not clipped. */
async function expectReadableDescription(page: Page, entry: Locator, snippet: string, name: string, viewportWidth: number) {
  expect(await entry.innerText(), `${name}: description is visible text in the entry`).toContain(snippet);
  const text = entry.getByText(snippet).first();
  await expect(text, `${name}: description element`).toBeVisible();
  const box = (await text.boundingBox())!;
  expect(box.width, `${name}: description has width`).toBeGreaterThan(20);
  expect(box.x, `${name}: description starts inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${name}: description ends inside the viewport`).toBeLessThanOrEqual(viewportWidth + 0.5);
  const measured = await text.evaluate((el, button) => {
    const owner = button as HTMLElement;
    let horizontal = el.scrollWidth - el.clientWidth;
    let vertical = el.scrollHeight - el.clientHeight;
    for (let node: Element | null = el.parentElement; node; node = node.parentElement) {
      if (node.clientWidth > 0) horizontal = Math.max(horizontal, node.scrollWidth - node.clientWidth);
      if (node.clientHeight > 0) vertical = Math.max(vertical, node.scrollHeight - node.clientHeight);
      if (node === owner) break;
    }
    const textBox = el.getBoundingClientRect();
    const ownerBox = owner.getBoundingClientRect();
    return {
      horizontal,
      vertical,
      below: textBox.bottom - ownerBox.bottom,
      right: textBox.right - ownerBox.right,
      fontSize: parseFloat(getComputedStyle(el).fontSize)
    };
  }, await entry.elementHandle());
  expect(measured.horizontal, `${name}: description is not clipped horizontally`).toBeLessThanOrEqual(1);
  expect(measured.vertical, `${name}: description is not clipped vertically`).toBeLessThanOrEqual(1);
  expect(measured.below, `${name}: description stays inside its entry`).toBeLessThanOrEqual(1);
  expect(measured.right, `${name}: description stays inside its entry`).toBeLessThanOrEqual(1);
  expect(measured.fontSize, `${name}: description font size`).toBeGreaterThanOrEqual(12);
  void page;
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height} project guide`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("shows a Start with a project section with a Project guide list below the Apps icons", async ({ page }) => {
      const home = await firstVisit(page);
      expect(await home.innerText(), "home shows the guide heading").toContain("Start with a project");
      const guide = await requireGuide(home);
      await expect(home.getByText("Start with a project", { exact: true }).first(), "guide heading is visible").toBeVisible();
      const placed = await page.evaluate(() => {
        const home = document.querySelector<HTMLElement>(".os-home")!;
        const apps = home.querySelector<HTMLElement>('ul[aria-label="Apps"]')!;
        const guide = home.querySelector<HTMLElement>('[aria-label="Project guide"]')!;
        const heading = [...home.querySelectorAll<HTMLElement>("*")].find((el) => el.children.length === 0 && el.textContent?.trim() === "Start with a project");
        return {
          appsBottom: apps.getBoundingClientRect().bottom,
          guideTop: guide.getBoundingClientRect().top,
          headingTop: heading ? heading.getBoundingClientRect().top : -1,
          headingBottom: heading ? heading.getBoundingClientRect().bottom : -1,
          inside: apps.contains(guide)
        };
      });
      expect(placed.inside, "the guide is not inside the Apps icon list").toBe(false);
      expect(placed.headingTop, "heading is below the Apps list").toBeGreaterThanOrEqual(placed.appsBottom - 1);
      expect(placed.guideTop, "guide list is below the Apps list").toBeGreaterThanOrEqual(placed.appsBottom - 1);
      expect(placed.guideTop, "guide list follows its heading").toBeGreaterThanOrEqual(placed.headingBottom - 1);
      expect(await guide.count()).toBe(1);
    });

    test("lists the seven projects in order as buttons whose names start with the title and carry the description", async ({ page }) => {
      const home = await firstVisit(page);
      const guide = await requireGuide(home);
      expect(await guide.getByRole("button").count(), "guide has exactly the seven entries").toBe(guideEntries.length);
      const handles = [];
      for (const { title } of guideEntries) {
        const entry = entryOf(guide, title);
        expect(await entry.count(), `${title}: one guide button whose name begins with the title`).toBe(1);
        await expect(entry, `${title}: name is more than the bare title`).not.toHaveAccessibleName(title);
        handles.push((await entry.elementHandle())!);
      }
      const inOrder = await page.evaluate((nodes) => nodes.every((node, i) => i === 0 || Boolean(nodes[i - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)), handles);
      expect(inOrder, "entries are in the authored order").toBe(true);
    });

    test("every entry shows its authored description as readable text, and repositories show github.com", async ({ page }) => {
      const home = await firstVisit(page);
      const homeText = await home.innerText();
      for (const { title, snippet } of guideEntries) expect(homeText, `${title}: home shows "${snippet}" without a tap`).toContain(snippet);
      const guide = await requireGuide(home);
      for (const { title, snippet, repo } of guideEntries) {
        const entry = entryOf(guide, title);
        expect(await entry.count(), `${title}: guide entry`).toBe(1);
        await entry.scrollIntoViewIfNeeded();
        await expectReadableDescription(page, entry, snippet, title, width);
        if (repo) expect(await entry.innerText(), `${title}: visible destination host`).toContain("github.com");
      }
    });

    test("entries are touch-sized, fit the width and cause no horizontal overflow", async ({ page }) => {
      const home = await firstVisit(page);
      const guide = await requireGuide(home);
      for (const { title } of guideEntries) {
        const entry = entryOf(guide, title);
        expect(await entry.count(), `${title}: guide entry`).toBe(1);
        await entry.scrollIntoViewIfNeeded();
        const box = (await entry.boundingBox())!;
        expect(box.height, `${title}: tap target height`).toBeGreaterThanOrEqual(44);
        expect(box.x, `${title}: starts inside the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${title}: ends inside the viewport`).toBeLessThanOrEqual(width + 0.5);
      }
      expect(await horizontalOverflow(page), "no horizontal overflow").toBeLessThanOrEqual(0);
    });

    test("tapping arXiv Search opens its window with the demo and source links", async ({ page }) => {
      const home = await firstVisit(page);
      expect(await home.innerText(), "home shows the arXiv description without a tap").toContain("nDCG@10 from 0.51 to 0.84");
      const guide = await requireGuide(home);
      const entry = entryOf(guide, "arXiv Search");
      expect(await entry.count(), "arXiv guide entry").toBe(1);
      await entry.scrollIntoViewIfNeeded();
      await entry.tap();
      const win = page.locator('.os-win[data-app="arxiv"]');
      await expect(win).toBeVisible();
      await expect(win.getByRole("link", { name: "Open live site" })).toBeVisible();
      await expect(win.getByRole("link", { name: "Open live site" })).toHaveAttribute("href", "https://arxiv.agarwal-labs.com/");
      await expect(win.getByRole("link", { name: "Code on GitHub" })).toBeVisible();
      await expect(win.getByRole("link", { name: "Code on GitHub" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/arxiv-search");
    });

    test("tapping Robot Vacuum opens its window", async ({ page }) => {
      const home = await firstVisit(page);
      expect(await home.innerText(), "home shows the Robot Vacuum description without a tap").toContain("MOVA L600");
      const guide = await requireGuide(home);
      const entry = entryOf(guide, "Robot Vacuum");
      expect(await entry.count(), "Robot Vacuum guide entry").toBe(1);
      await entry.scrollIntoViewIfNeeded();
      await entry.tap();
      await expect(page.locator('.os-win[data-app="robotvacuum"]')).toBeVisible();
    });

    test("tapping HireMe.AI opens its repository in a new page", async ({ page, context }) => {
      const home = await firstVisit(page);
      expect(await home.innerText(), "home shows the collaborator credit without a tap").toContain("Built with @jeffsengsy");
      const guide = await requireGuide(home);
      const entry = entryOf(guide, "HireMe.AI");
      expect(await entry.count(), "HireMe.AI guide entry").toBe(1);
      await entry.scrollIntoViewIfNeeded();
      const opened = context.waitForEvent("page");
      await entry.tap();
      const tab = await opened;
      await expect(tab).toHaveURL("https://github.com/sidagarwal-labs/HireMe-AI");
      await tab.close();
    });

    test("pressing Enter on the focused arXiv Search entry opens its window", async ({ page }) => {
      const home = await firstVisit(page);
      expect(await home.innerText(), "home shows the arXiv description without a tap").toContain("nDCG@10 from 0.51 to 0.84");
      const guide = await requireGuide(home);
      const entry = entryOf(guide, "arXiv Search");
      expect(await entry.count(), "arXiv guide entry").toBe(1);
      await entry.focus();
      await expect(entry, "entry takes keyboard focus").toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator('.os-win[data-app="arxiv"]')).toBeVisible();
    });

    /* Controls: these hold before and after the guide exists. */
    test("control: the Apps list keeps its 17 icons and does not contain the guide", async ({ page }) => {
      const home = await firstVisit(page);
      const apps = home.getByRole("list", { name: "Apps", exact: true });
      expect(await page.locator('.os-home ul[aria-label="Apps"] > li').count(), "Apps icon count").toBe(17);
      expect(await apps.locator('[aria-label="Project guide"]').count(), "guide is not inside the Apps list").toBe(0);
    });

    test("control: the first row of app icons still ends within the viewport without scrolling", async ({ page }) => {
      await firstVisit(page);
      const { homeScroll, windowScroll, innerHeight, row, count } = await firstRow(page);
      expect(count, "the Apps list has icons").toBeGreaterThan(0);
      expect(homeScroll, "home is not scrolled").toBe(0);
      expect(windowScroll, "window is not scrolled").toBe(0);
      for (const item of row) {
        expect(item.top, `"${item.name}" starts on screen`).toBeGreaterThanOrEqual(0);
        expect(item.bottom, `first-row icon "${item.name}" ends within the ${innerHeight}px viewport`).toBeLessThanOrEqual(innerHeight);
      }
    });
  });
}

test.describe("phone 320x640 Retro project guide", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("Retro style shows the same visible descriptions without overflow", async ({ page }) => {
    const home = await firstVisit(page, "retro");
    await expect(page.locator(".os.os--retro")).toBeVisible();
    const homeText = await home.innerText();
    for (const { title, snippet } of guideEntries) expect(homeText, `${title}: Retro home shows "${snippet}" without a tap`).toContain(snippet);
    const guide = await requireGuide(home);
    for (const { title, snippet, repo } of guideEntries) {
      const entry = entryOf(guide, title);
      expect(await entry.count(), `${title}: guide entry`).toBe(1);
      await entry.scrollIntoViewIfNeeded();
      await expectReadableDescription(page, entry, snippet, title, 320);
      if (repo) expect(await entry.innerText(), `${title}: visible destination host`).toContain("github.com");
    }
    expect(await horizontalOverflow(page), "Retro page has no horizontal overflow").toBeLessThanOrEqual(0);
  });
});

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("control: the desktop Lab OS has no Project guide list", async ({ page }) => {
    await stubOutside(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./?view=os");
    await expect(page.locator(".os").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("list", { name: "Project guide", exact: true })).toHaveCount(0);
    await expect(page.getByText("Start with a project", { exact: true })).toHaveCount(0);
  });
});
