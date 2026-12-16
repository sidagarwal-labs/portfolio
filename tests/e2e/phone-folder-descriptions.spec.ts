import { expect, test, type Locator, type Page } from "@playwright/test";

/* First-time phone visitor: the Projects folder on the Lab OS phone home screen must show what each project is
   (visible text, not just a title / aria-description) and where a repository entry goes. */

const entries = [
  { name: "NVDocs RAG", snippet: /BM25/i, repo: true },
  { name: "HireMe.AI", snippet: /Built with @jeffsengsy/i, repo: true },
  { name: "Financial models", snippet: /earnings-model library/i, repo: true },
  { name: "Reader", snippet: /Microsoft 365 Copilot/i, repo: false }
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

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/* A first visit from `/`: scroll the Projects icon into view, then tap it. */
async function openPhoneProjects(page: Page, style?: "retro") {
  await stubOutside(page);
  if (style) await page.addInitScript((value) => localStorage.setItem("lab-os-style-v1", value), style);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  const icon = home.locator(".os-home__grid").getByRole("button", { name: "Projects", exact: true });
  await icon.scrollIntoViewIfNeeded();
  await icon.tap();
  const list = page.getByRole("list", { name: "Projects apps", exact: true });
  await expect(list).toBeVisible();
  return list;
}

function entryOf(page: Page, list: Locator, name: string) {
  return list.getByRole("listitem").filter({ has: page.getByRole("button", { name, exact: true }) });
}

/* The description is real, readable text in the list item: not hidden, not clipped, not off-screen. */
async function expectReadableText(entry: Locator, pattern: RegExp, viewportWidth: number, name: string) {
  expect(await entry.innerText(), `${name}: visible text in the list item`).toMatch(pattern);
  const text = entry.getByText(pattern).first();
  await expect(text, `${name}: description element`).toBeVisible();
  const box = (await text.boundingBox())!;
  expect(box.height, `${name}: description is not collapsed`).toBeGreaterThanOrEqual(12);
  expect(box.width, `${name}: description has width`).toBeGreaterThan(20);
  expect(box.x, `${name}: description starts inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${name}: description ends inside the viewport`).toBeLessThanOrEqual(viewportWidth + 0.5);
  const clip = await text.evaluate((el) => {
    const item = el.closest("li")!;
    let vertical = el.clientHeight > 0 ? el.scrollHeight - el.clientHeight : 0;
    let horizontal = el.clientWidth > 0 ? el.scrollWidth - el.clientWidth : 0;
    for (let node: Element | null = el.parentElement; node && node !== item.parentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowY !== "visible" && node.clientHeight > 0) vertical = Math.max(vertical, node.scrollHeight - node.clientHeight);
      if (style.overflowX !== "visible" && node.clientWidth > 0) horizontal = Math.max(horizontal, node.scrollWidth - node.clientWidth);
    }
    const textBox = el.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    return { vertical, horizontal, below: textBox.bottom - itemBox.bottom };
  });
  expect(clip.vertical, `${name}: text is not truncated vertically`).toBeLessThanOrEqual(4);
  expect(clip.horizontal, `${name}: text is not truncated horizontally`).toBeLessThanOrEqual(4);
  expect(clip.below, `${name}: text stays inside its list item`).toBeLessThanOrEqual(2);
}

for (const { width, height } of phones) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("every Projects entry shows its description as visible text without overflowing", async ({ page }) => {
      const list = await openPhoneProjects(page);
      await expect(list.getByRole("listitem")).toHaveCount(entries.length);
      for (const { name, snippet } of entries) {
        const entry = entryOf(page, list, name);
        await expect(entry, `${name}: list item exists`).toHaveCount(1);
        await entry.scrollIntoViewIfNeeded();
        await expectReadableText(entry, snippet, width, name);
      }
      expect(await horizontalOverflow(page), "page has no horizontal overflow").toBeLessThanOrEqual(0);
    });

    test("repository entries visibly say they go to github.com and Reader does not", async ({ page }) => {
      const list = await openPhoneProjects(page);
      for (const { name, repo } of entries) {
        const entry = entryOf(page, list, name);
        await expect(entry, `${name}: list item exists`).toHaveCount(1);
        const text = await entry.innerText();
        if (repo) expect(text, `${name} shows its destination`).toMatch(/github\.com/i);
        else expect(text, `${name} is in-site`).not.toMatch(/github\.com/i);
      }
    });

    test("entries keep their accessible names and are at least 44px tall to tap", async ({ page }) => {
      const list = await openPhoneProjects(page);
      for (const { name } of entries) {
        const button = list.getByRole("button", { name, exact: true });
        await expect(button, `${name}: one button by its unchanged name`).toHaveCount(1);
        await button.scrollIntoViewIfNeeded();
        const box = (await button.boundingBox())!;
        expect(box.height, `${name}: tap target height`).toBeGreaterThanOrEqual(44);
        expect(box.x, `${name}: tap target inside the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${name}: tap target inside the viewport`).toBeLessThanOrEqual(width + 0.5);
      }
    });
  });
}

test.describe("phone 390x844 destinations and styles", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("tapping NVDocs RAG still opens its repository in a new tab", async ({ page, context }) => {
    const list = await openPhoneProjects(page);
    const button = list.getByRole("button", { name: "NVDocs RAG", exact: true });
    await button.scrollIntoViewIfNeeded();
    const opened = context.waitForEvent("page");
    await button.tap();
    const tab = await opened;
    await expect(tab).toHaveURL("https://github.com/sidagarwal-labs/NVDocs_RAG");
    await tab.close();
    await expect(list, "the folder stays open behind the new tab").toBeVisible();
  });

  test("Retro style shows the same visible descriptions", async ({ page }) => {
    const list = await openPhoneProjects(page, "retro");
    await expect(page.locator(".os.os--retro")).toBeVisible();
    for (const { name, snippet } of entries) {
      const entry = entryOf(page, list, name);
      await expect(entry, `${name}: list item exists`).toHaveCount(1);
      await entry.scrollIntoViewIfNeeded();
      await expectReadableText(entry, snippet, 390, name);
    }
    expect(await horizontalOverflow(page), "retro page has no horizontal overflow").toBeLessThanOrEqual(0);
  });
});

test("the desktop Projects folder window keeps its icon grid", async ({ page }) => {
  await stubOutside(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os");
  await page.getByRole("button", { name: "Show desktop", exact: true }).click();
  await page.locator(".os-icons .os-icon", { hasText: "Projects" }).click();
  const list = page.getByRole("list", { name: "Projects apps", exact: true });
  await expect(list).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(entries.length);
  const tops: number[] = [];
  for (const { name } of entries) tops.push((await list.getByRole("button", { name, exact: true }).boundingBox())!.y);
  const sharedRow = tops.filter((top, index) => tops.some((other, otherIndex) => otherIndex !== index && Math.abs(other - top) <= 4));
  expect(sharedRow.length, "at least two entries share a row").toBeGreaterThanOrEqual(2);
});
