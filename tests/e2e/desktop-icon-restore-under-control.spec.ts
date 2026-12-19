import { expect, test, type Locator, type Page } from "@playwright/test";

/* A double-click on a desktop icon must act like one click on that icon. When the restored window lands under the pointer,
   the second press of the same double-click must not activate the control that is now beneath it. */

test.beforeEach(async ({ page }) => {
  await page.route("https://finnhub.io/**", (route) => route.abort());
  await page.route("https://api.github.com/**", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route(/^https:\/\/(i\.scdn\.co|m\.media-amazon\.com|avatars\.githubusercontent\.com|s3\.tradingview\.com|datasets-server\.huggingface\.co)\//, (route) => route.abort());
});

const GITHUB_ICON = '.os-icons .os-icon[data-app="github"]';
const GITHUB_WIN = '.os-win[data-app="github"]';

async function openDesktop(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os&style=modern");
  await expect(page.locator('.os-win[data-app="search"]')).toBeVisible();
  await page.getByRole("button", { name: "Show desktop", exact: true }).click();
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
}

async function openGithub(page: Page) {
  await openDesktop(page);
  await page.locator(GITHUB_ICON).click();
  const win = page.locator(GITHUB_WIN);
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  await expect(page.locator(GITHUB_WIN)).toHaveCount(1);
  return win;
}

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/* Waits a few animation frames so that any deferred state change from the gesture has been rendered. */
async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    let frames = 0;
    const tick = () => (++frames >= 4 ? resolve() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  }));
}

/* Drags the window by an empty part of its title bar until the centre of `control` sits on the centre of the GitHub icon. */
async function dragControlOntoIcon(page: Page, win: Locator, control: Locator) {
  const gap = async () => {
    const [icon, ctl] = await Promise.all([center(page.locator(GITHUB_ICON)), center(control)]);
    return { dx: icon.x - ctl.x, dy: icon.y - ctl.y };
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { dx, dy } = await gap();
    if (Math.hypot(dx, dy) <= 0.5) break;
    const bar = (await win.locator("header.os-win__bar").boundingBox())!;
    const startX = bar.x + bar.width - 160;
    const startY = bar.y + bar.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + dx, startY + dy, { steps: 12 });
    await page.mouse.up();
  }
  await expect.poll(async () => {
    const { dx, dy } = await gap();
    return Math.max(Math.abs(dx), Math.abs(dy));
  }, { message: "the window control should be centred on the GitHub icon" }).toBeLessThanOrEqual(1);
}

/* Which element is topmost at the point: "control", "icon" or something else. */
const topmostAt = (page: Page, point: { x: number; y: number }, controlSelector: string) => page.evaluate(({ x, y, controlSelector, winSelector, iconSelector }) => {
  const hit = document.elementFromPoint(x, y);
  if (!hit) return "nothing";
  if (hit.closest(`${winSelector} ${controlSelector}`)) return "control";
  if (hit.closest(iconSelector)) return "icon";
  return hit.className ? String(hit.className) : hit.tagName;
}, { ...point, controlSelector, winSelector: GITHUB_WIN, iconSelector: GITHUB_ICON.replace(".os-icons ", "") });

/* Exactly two presses, 120 ms apart. mouse.click/dblclick with clickCount would send an extra press. */
async function twoPressDoubleClick(page: Page, point: { x: number; y: number }) {
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(120);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

/* Opens GitHub, parks `controlSelector` over the GitHub icon, then minimizes. Returns the shared point. */
async function minimizedWithControlUnderIcon(page: Page, controlSelector: string) {
  const win = await openGithub(page);
  const control = win.locator(controlSelector);
  await dragControlOntoIcon(page, win, control);
  const point = await center(page.locator(GITHUB_ICON));
  expect(await topmostAt(page, point, controlSelector), "the control should be topmost at the icon's position while the window is open").toBe("control");
  await win.getByRole("button", { name: "Minimize GitHub", exact: true }).click();
  await expect(win).toHaveClass(/is-minimized/);
  await expect.poll(() => topmostAt(page, point, controlSelector), { message: "the icon should be topmost once the window is minimized" }).toBe("icon");
  return { win, point };
}

test("double-clicking the icon of a minimized window restores it without activating the Maximize button now under the pointer", async ({ page }) => {
  const { win, point } = await minimizedWithControlUnderIcon(page, ".os-win__ctl--max");
  await twoPressDoubleClick(page, point);

  await expect(win).toBeVisible();
  await settle(page);
  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  await expect(win, "the second press of the icon double-click must not maximize the window under the pointer").not.toHaveClass(/is-maximized/);
  await expect(page.locator(GITHUB_WIN)).toHaveCount(1);
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(1);
});

test("double-clicking the icon of a minimized window does not close it when Close lands under the pointer", async ({ page }) => {
  const { point } = await minimizedWithControlUnderIcon(page, ".os-win__ctl--close");
  await twoPressDoubleClick(page, point);
  await settle(page);

  await expect(page.locator(GITHUB_WIN), "the second press of the icon double-click must not close the window").toHaveCount(1);
  await expect(page.locator(GITHUB_WIN)).toBeVisible();
  await expect(page.locator(GITHUB_WIN)).not.toHaveClass(/is-minimized/);
});

/* Controls: these must pass before and after the fix. */

test("control: a mouse click on Maximize maximizes and a click on Restore restores", async ({ page }) => {
  const win = await openGithub(page);
  await win.getByRole("button", { name: "Maximize GitHub", exact: true }).click();
  await expect(win).toHaveClass(/is-maximized/);
  await win.getByRole("button", { name: "Restore GitHub", exact: true }).click();
  await expect(win).not.toHaveClass(/is-maximized/);
  await expect(win).not.toHaveClass(/is-minimized/);
});

test("control: Enter on the focused maximize button maximizes and Space restores", async ({ page }) => {
  const win = await openGithub(page);
  const control = win.locator(".os-win__ctl--max");
  await expect(control).toHaveAccessibleName("Maximize GitHub");
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(win).toHaveClass(/is-maximized/);
  await expect(control).toHaveAccessibleName("Restore GitHub");
  await page.keyboard.press("Space");
  await expect(win).not.toHaveClass(/is-maximized/);
  await expect(control).toHaveAccessibleName("Maximize GitHub");
});

test("control: double-clicking an empty part of the title bar maximizes, and again restores", async ({ page }) => {
  const win = await openGithub(page);
  const dblclickBar = async () => {
    const bar = (await win.locator("header.os-win__bar").boundingBox())!;
    await page.mouse.dblclick(bar.x + bar.width - 160, bar.y + bar.height / 2);
  };
  await dblclickBar();
  await expect(win).toHaveClass(/is-maximized/);
  await dblclickBar();
  await expect(win).not.toHaveClass(/is-maximized/);
  await expect(page.locator(GITHUB_WIN)).toHaveCount(1);
});

test("control: double-clicking a word in the README window selects that word", async ({ page }) => {
  await openDesktop(page);
  await page.locator('.os-icons .os-icon[data-app="readme"]').click();
  const win = page.locator('.os-win[data-app="readme"]');
  await expect(win).toBeVisible();
  const strong = win.locator(".os-note strong").filter({ hasText: "Agarwal" });
  await expect(strong).toBeVisible();

  const point = await strong.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      const start = text.indexOf("Agarwal");
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + "Agarwal".length);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    return null;
  });
  expect(point, "the word Agarwal should be found in the README").not.toBeNull();
  expect(await topmostAt(page, point!, ".os-note")).not.toBe("icon");

  await page.mouse.dblclick(point!.x, point!.y);
  await expect.poll(() => page.evaluate(() => (window.getSelection()?.toString() ?? "").trim())).toBe("Agarwal");
  await expect(win).not.toHaveClass(/is-maximized/);
  await expect(win).not.toHaveClass(/is-minimized/);
});

test("control: a single click on the icon of a minimized window restores it without maximizing, even with Maximize under the icon", async ({ page }) => {
  const { win, point } = await minimizedWithControlUnderIcon(page, ".os-win__ctl--max");
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });

  await expect(win).toBeVisible();
  await expect(win).not.toHaveClass(/is-minimized/);
  await settle(page);
  await expect(win).not.toHaveClass(/is-maximized/);
  await expect(page.locator(GITHUB_WIN)).toHaveCount(1);
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(1);
});
