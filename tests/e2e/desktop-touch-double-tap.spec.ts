import { expect, test, type Locator, type Page } from "@playwright/test";

/*
 * Lab OS desktop layout (wider than 760px and taller than 500px): a deliberate double-tap or double-click on a desktop
 * icon should behave like a single activation. The first press opens or restores the app's window, which can land
 * right on top of the icon, so the second press must not select text in it or maximize it.
 * A deliberate double-tap or double-click on a window's own title bar still maximizes it.
 */

const winSelector = (app: string) => `.os-win[data-app="${app}"]`;
const iconSelector = (app: string) => `.os-icons .os-icon[data-app="${app}"]`;
const showDesktop = (page: Page) => page.getByRole("button", { name: "Show desktop", exact: true });

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin;
  await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
});

async function openDesktop(page: Page) {
  await page.goto("./?view=os&style=modern");
  await expect(page.locator(winSelector("search"))).toBeVisible();
  await showDesktop(page).click();
  await expect(page.locator(".os-win:not(.is-minimized)")).toHaveCount(0);
}

async function centre(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected the element to have a bounding box.");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const selectedText = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

async function touchDoubleTap(page: Page, point: { x: number; y: number }) {
  await page.touchscreen.tap(point.x, point.y);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(point.x, point.y);
}

/* Down, up, a short pause, down, up: the way a person double-clicks, with click counts the browser would report. */
async function realisticDoubleClick(page: Page, point: { x: number; y: number }) {
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(120);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

/* The window for the app must be the only one, shown, un-maximized, and with nothing selected on the page. */
async function expectSingleActivation(page: Page, app: string, label: string) {
  const windows = page.locator(winSelector(app));
  await expect.soft(windows, `${label}: exactly one window exists`).toHaveCount(1);
  await expect.soft(page.locator(`${winSelector(app)}:not(.is-minimized)`), `${label}: exactly one window is shown`).toHaveCount(1);
  await expect.soft(windows, `${label}: the second press must not maximize the window`).not.toHaveClass(/is-maximized/);
  expect.soft(await selectedText(page), `${label}: the second press must not select text`).toBe("");
}

test.describe("touch on the desktop layout", () => {
  test.use({ hasTouch: true });

  test("a deliberate double-tap on a window title bar still maximizes it", async ({ page }) => {
    await page.goto("./?view=os&style=modern");
    const win = page.locator(winSelector("search"));
    await expect(win).toBeVisible();
    await expect(win, "the window starts un-maximized").not.toHaveClass(/is-maximized/);
    await page.waitForTimeout(1500);

    const point = await centre(win.locator(".os-win__title"));
    await touchDoubleTap(page, point);

    await expect(win, "double-tapping the title bar maximizes the window").toHaveClass(/is-maximized/);
  });

  test("a single tap on the GitHub icon opens one un-maximized window", async ({ page }) => {
    await openDesktop(page);
    await page.waitForTimeout(500);
    const point = await centre(page.locator(iconSelector("github")));
    await page.touchscreen.tap(point.x, point.y);

    await expect(page.locator(`${winSelector("github")}:not(.is-minimized)`)).toHaveCount(1);
    await page.waitForTimeout(300);
    await expectSingleActivation(page, "github", "single tap on GitHub");
  });

  for (const [app, name] of [["github", "GitHub"], ["robotvacuum", "Robot Vacuum"]] as const) {
    test(`a double-tap on the ${name} icon behaves like a single tap`, async ({ page }) => {
      await openDesktop(page);
      await page.waitForTimeout(500);
      const point = await centre(page.locator(iconSelector(app)));
      await touchDoubleTap(page, point);

      await expect(page.locator(`${winSelector(app)}:not(.is-minimized)`)).toHaveCount(1);
      await page.waitForTimeout(300);
      await expectSingleActivation(page, app, `double-tap on the ${name} icon`);
    });
  }
});

test.describe("mouse on the desktop layout", () => {
  async function minimizedGitHub(page: Page) {
    await openDesktop(page);
    await page.locator(iconSelector("github")).click();
    const win = page.locator(winSelector("github"));
    await expect(win).toHaveClass(/is-active/);
    await expect(win.getByRole("heading", { level: 3 }).first()).toBeVisible();
    await win.getByRole("heading", { level: 3 }).first().click();
    await win.getByRole("button", { name: "Minimize GitHub", exact: true }).click();
    await expect(win).toHaveClass(/is-minimized/);
    return centre(page.locator(iconSelector("github")));
  }

  test("a realistic double-click on the icon of a minimized GitHub window restores it without maximizing or selecting text", async ({ page }) => {
    const point = await minimizedGitHub(page);
    await realisticDoubleClick(page, point);

    await expect(page.locator(`${winSelector("github")}:not(.is-minimized)`)).toHaveCount(1);
    await page.waitForTimeout(300);
    await expectSingleActivation(page, "github", "realistic double-click restoring GitHub");
  });

  test("a zero-gap double-click on the icon of a minimized GitHub window restores it without maximizing or selecting text", async ({ page }) => {
    const point = await minimizedGitHub(page);
    await page.mouse.dblclick(point.x, point.y);

    await expect(page.locator(`${winSelector("github")}:not(.is-minimized)`)).toHaveCount(1);
    await page.waitForTimeout(300);
    await expectSingleActivation(page, "github", "zero-gap double-click restoring GitHub");
  });

  test("a deliberate double-click on a window title bar still maximizes it", async ({ page }) => {
    await openDesktop(page);
    await page.locator(iconSelector("github")).click();
    const win = page.locator(winSelector("github"));
    await expect(win).toHaveClass(/is-active/);
    await expect(win).not.toHaveClass(/is-maximized/);
    await page.waitForTimeout(500);

    const point = await centre(win.locator(".os-win__title"));
    await realisticDoubleClick(page, point);

    await expect(win, "double-clicking the title bar maximizes the window").toHaveClass(/is-maximized/);
  });
});
