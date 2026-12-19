import { expect, test, type Page } from "@playwright/test";

/*
 * Desktop users habitually double-click icons. The first click opens the app window; for some apps the window's
 * initial rectangle covers the icon, so the second press of the double-click lands inside the new window.
 * A double-click on a desktop icon must behave like a single click: one open, visible, non-maximized window,
 * no text selection, and keyboard focus left on the clicked icon button.
 */

const winOf = (app: string) => `.os-win[data-app="${app}"]`;
const iconOf = (app: string) => `.os-icons .os-icon[data-app="${app}"]`;

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function openDesktop(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os&style=modern");
  await expect(page.locator(winOf("search"))).toBeVisible();
  await page.getByRole("button", { name: "Show desktop", exact: true }).click();
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
  await expect(page.locator(iconOf("github"))).toBeVisible();
  await expect(page.locator(iconOf("robotvacuum"))).toBeVisible();
  await expect.poll(() => selection(page), { message: "no text is selected before the gesture" }).toBe("");
}

async function centre(page: Page, app: string) {
  const box = (await page.locator(iconOf(app)).boundingBox())!;
  expect(box, `${app} icon has a box`).toBeTruthy();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const selection = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

const describeFocus = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return "none";
  return `${el.tagName}${el.className && typeof el.className === "string" ? `.${el.className.split(/\s+/).join(".")}` : ""}${el.dataset?.app ? `[data-app=${el.dataset.app}]` : ""}`;
});

const singleClick = async (page: Page, app: string) => {
  const { x, y } = await centre(page, app);
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
};

/* A human double-click: the window opens after the first click, then the second press arrives ~120ms later at the same spot. */
const realisticDoubleClick = async (page: Page, app: string) => {
  const { x, y } = await centre(page, app);
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(120);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
};

/* Playwright's own double-click presses twice with no gap. */
const zeroGapDoubleClick = async (page: Page, app: string) => {
  const { x, y } = await centre(page, app);
  await page.mouse.dblclick(x, y);
};

async function expectOpenedLikeSingleClick(page: Page, app: string, { focus = true }: { focus?: boolean } = {}) {
  const win = page.locator(winOf(app));
  await expect(win, `${app}: exactly one window for the app is open`).toHaveCount(1);
  await expect(win, `${app}: the window is visible`).toBeVisible();
  await expect(win, `${app}: the window is not minimized`).not.toHaveClass(/is-minimized/);
  await page.waitForTimeout(300);
  await expect(win, `${app}: a double-click on the icon must not maximize the window`).not.toHaveClass(/is-maximized/);
  await expect.poll(() => selection(page), { message: `${app}: the gesture must not select text inside the new window` }).toBe("");
  if (focus) {
    const icon = page.locator(iconOf(app));
    await expect.poll(async () => (await icon.evaluate((el) => document.activeElement === el)) || `focus is on ${await describeFocus(page)}`,
      { message: `${app}: keyboard focus stays on the clicked icon button, as after a single click` }).toBe(true);
  }
}

/* ---------- controls: pass on the unchanged baseline ---------- */

for (const [app, label] of [["github", "GitHub"], ["robotvacuum", "Robot Vacuum"]] as const) {
  test(`control: a single click on ${label} opens one plain window, selects nothing and leaves focus on the icon`, async ({ page }) => {
    await openDesktop(page);
    await singleClick(page, app);
    await expect(page.locator(winOf(app))).toBeVisible();
    await expectOpenedLikeSingleClick(page, app);
  });
}

for (const [app, label] of [["readme", "README.txt"], ["arxiv", "arXiv Search"]] as const) {
  test(`control: double-clicking ${label}, whose window does not cover its icon, opens one window and selects nothing`, async ({ page }) => {
    await openDesktop(page);
    await realisticDoubleClick(page, app);
    await expect(page.locator(winOf(app))).toBeVisible();
    await expectOpenedLikeSingleClick(page, app, { focus: false });
  });
}

/* ---------- the defect: double-clicking an icon covered by its own new window ---------- */

for (const [app, label] of [["github", "GitHub"], ["robotvacuum", "Robot Vacuum"]] as const) {
  test(`a realistic double-click on the ${label} icon behaves like a single click`, async ({ page }) => {
    await openDesktop(page);
    await realisticDoubleClick(page, app);
    await expect(page.locator(winOf(app))).toBeVisible();
    await expectOpenedLikeSingleClick(page, app);
  });

  test(`a zero-gap double-click on the ${label} icon behaves like a single click`, async ({ page }) => {
    await openDesktop(page);
    await zeroGapDoubleClick(page, app);
    await expect(page.locator(winOf(app))).toBeVisible();
    await expectOpenedLikeSingleClick(page, app);
  });
}

/* ---------- preserved: deliberate double-clicks inside an already-open window ---------- */

test("a deliberate later double-click on a window title bar still toggles maximize and restore", async ({ page }) => {
  await openDesktop(page);
  await singleClick(page, "github");
  const win = page.locator(winOf("github"));
  await expect(win).toBeVisible();
  await page.waitForTimeout(1200);

  const bar = win.locator(".os-win__bar");
  const box = (await bar.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  /* A separate, earlier single click into the window. */
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(800);
  await expect(win).not.toHaveClass(/is-maximized/);

  await page.mouse.dblclick(point.x, point.y);
  await expect(win, "double-clicking the title bar maximizes").toHaveClass(/is-maximized/);

  await page.waitForTimeout(800);
  const maxBox = (await bar.boundingBox())!;
  await page.mouse.dblclick(maxBox.x + maxBox.width / 2, maxBox.y + maxBox.height / 2);
  await expect(win, "double-clicking the title bar again restores").not.toHaveClass(/is-maximized/);
});

test("a deliberate later double-click on a word inside an open window still selects it", async ({ page }) => {
  await openDesktop(page);
  await singleClick(page, "robotvacuum");
  const win = page.locator(winOf("robotvacuum"));
  const text = win.locator(".rv-mine__text");
  await expect(text).toBeVisible();
  await text.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);

  const wordCentre = () => text.evaluate((paragraph) => {
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode() as Text;
    const match = /\S+/.exec(node.data)!;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const rect = range.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, word: match[0] };
  });

  /* A separate, earlier single click into the same text, then a pause longer than the double-click interval. */
  const first = await wordCentre();
  await page.mouse.click(first.x, first.y);
  await page.waitForTimeout(800);
  await expect.poll(() => selection(page), { message: "a single click selects nothing" }).toBe("");

  const target = await wordCentre();
  await page.mouse.dblclick(target.x, target.y);
  await expect.poll(async () => (await selection(page)).trim(), { message: "double-clicking a word selects it" }).toBe(target.word);
});
