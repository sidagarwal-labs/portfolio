import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";

/* Issue #175: in-page section links must move the keyboard's sequential focus position to their target,
   like a native same-document `<a href="#id">`. After Enter on such a link, the next Tab lands inside or after
   the target section, and the page does not jump back to the top. */

const searchWin = '.os-win[data-app="search"]';
const journalWin = '.os-win[data-app="journal"]';

test.beforeEach(async ({ page }) => {
  await page.route("https://finnhub.io/api/v1/quote?*", (route) => route.fulfill({ json: { c: 230.36, dp: 0.84, t: 1788552000 } }));
  await page.route("https://api.github.com/repos/sidagarwal-labs/models/commits?*", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/upcoming/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/previous/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://s3.tradingview.com/**", (route) => route.abort());
  await page.route("https://docs.google.com/spreadsheets/**", (route) => route.abort());
  await page.route("https://datasets-server.huggingface.co/**", (route) => route.abort());
  await page.route(/^https:\/\/(i\.ytimg\.com|www\.pittpiratesrobotics\.com)\//, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** Where the sequential focus position is in `frame`, relative to the element `#id`. */
async function focusRelativeTo(frame: Frame, id: string) {
  return frame.evaluate((targetId) => {
    const target = document.getElementById(targetId);
    const active = document.activeElement;
    const usable = !!target && !!active && active !== document.body && active !== document.documentElement;
    const inOrAfter = (element: Element, other: Element) =>
      element.contains(other) || !!(element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      inOrAfter: usable && inOrAfter(target!, active!),
      active: active ? `${active.tagName.toLowerCase()}${active.id ? `#${active.id}` : ""} "${(active.textContent ?? "").trim().slice(0, 40)}"` : "none"
    };
  }, id);
}

function osFrame(page: Page, view: string) {
  const frame = page.frame({ name: `labos:${view}` });
  if (!frame) throw new Error(`No Lab OS frame named labos:${view}`);
  return frame;
}

const primaryLink = (scope: Page | ReturnType<Page["frameLocator"]>, name: string) =>
  scope.getByRole("navigation", { name: "Primary" }).getByRole("link", { name, exact: true });

async function focusAndPress(page: Page, target: Locator, key: string) {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

test.describe("full-page Journal", () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    test(`masthead section links hand keyboard focus to their section at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [label, id] of [["Projects", "lab"], ["Writing", "writing"], ["About", "impact"]]) {
        const at = `${label} at ${width}px`;
        await page.goto("./?view=journal");
        await expect(page.locator(".journal")).toBeVisible();
        await focusAndPress(page, primaryLink(page, label), "Enter");
        await expect(page).toHaveURL(new RegExp(`#${id}$`));
        await expect(page.locator(`#${id}`), at).toBeInViewport();
        await page.keyboard.press("Tab");

        await expect.poll(() => focusRelativeTo(page.mainFrame(), id), { message: `focus after Tab from ${at}` }).toMatchObject({ inOrAfter: true });
        await expect(page.locator(`#${id}`), `${at} stays in view`).toBeInViewport();
        expect(await page.evaluate(() => window.scrollY), `${at} must not jump back to the top`).toBeGreaterThan(0);
        await expect(page.getByRole("heading", { name: "Sid Agarwal", level: 1 }), `${at} keeps the Journal masthead`).toBeVisible();
        await expect(page.locator("html")).not.toHaveAttribute("data-view", /.+/);
      }
    });
  }
});

test.describe("Lab OS windows", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("Sid Search: Writing tab then Tab lands in or after #writing without adding tab history", async ({ page }) => {
    await page.goto("./");
    const frame = page.frameLocator(`${searchWin} iframe`);
    await expect(frame.locator("#se-query")).toHaveValue("Sid Agarwal");
    const address = page.locator(`${searchWin} .os-address__text`);
    const historyLength = await page.evaluate(() => history.length);

    await focusAndPress(page, primaryLink(frame, "Writing"), "Enter");
    await expect(address).toHaveText(/#writing$/);
    await expect(frame.locator("#writing")).toBeInViewport();
    await page.keyboard.press("Tab");

    await expect.poll(() => focusRelativeTo(osFrame(page, "search"), "writing"), { message: "focus after Tab from Writing" }).toMatchObject({ inOrAfter: true });
    await expect(frame.locator("#writing")).toBeInViewport();
    await expect(address).toHaveText(/#writing$/);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  test("Sid Search: the skip link moves focus to the main content", async ({ page }) => {
    await page.goto("./");
    const frame = page.frameLocator(`${searchWin} iframe`);
    await expect(frame.locator("#se-query")).toHaveValue("Sid Agarwal");
    const historyLength = await page.evaluate(() => history.length);

    await focusAndPress(page, frame.getByRole("link", { name: "Skip to content" }), "Enter");

    await expect.poll(() => osFrame(page, "search").evaluate(() => {
      const main = document.getElementById("main");
      const active = document.activeElement;
      return { inMain: !!main && !!active && main.contains(active), active: active ? `${active.tagName.toLowerCase()}${active.id ? `#${active.id}` : ""}` : "none" };
    }), { message: "focus after activating Skip to content" }).toMatchObject({ inMain: true });
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  test("Journal window: Writing then Tab lands in or after #writing without adding tab history", async ({ page }) => {
    await page.goto("./");
    await expect(page.locator(searchWin)).toBeVisible();
    await page.locator(".os-start").click();
    const menu = page.getByRole("dialog", { name: "Start menu" });
    await menu.getByRole("button", { name: "Other designs", exact: true }).click();
    await menu.getByRole("list", { name: "Other designs", exact: true }).getByRole("button", { name: "Journal", exact: true }).click();
    await expect(page.locator(journalWin)).toHaveClass(/is-active/);
    const frame = page.frameLocator(`${journalWin} iframe`);
    await expect(frame.getByRole("heading", { name: "Sid Agarwal", exact: true })).toBeVisible();
    const address = page.locator(`${journalWin} .os-address__text`);
    const historyLength = await page.evaluate(() => history.length);

    await focusAndPress(page, primaryLink(frame, "Writing"), "Enter");
    await expect(address).toHaveText(/#writing$/);
    await expect(frame.locator("#writing")).toBeInViewport();
    await page.keyboard.press("Tab");

    await expect.poll(() => focusRelativeTo(osFrame(page, "journal"), "writing"), { message: "focus after Tab from Writing" }).toMatchObject({ inOrAfter: true });
    await expect(frame.locator("#writing")).toBeInViewport();
    await expect(address).toHaveText(/#writing$/);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  test("a deep link to #writing scrolls Sid Search there without moving keyboard focus into the frame", async ({ page }) => {
    await page.goto("./#writing");
    await expect(page.locator(`${searchWin} .os-address__text`)).toHaveText(/#writing$/);
    await expect(page.frameLocator(`${searchWin} iframe`).locator("#writing")).toBeInViewport();
    /* Absence of a focus change can only be observed after giving a late focus call time to happen. */
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("IFRAME");
    expect(await osFrame(page, "search").evaluate(() => document.activeElement === document.body)).toBe(true);
  });
});

test.describe("guards: behavior that already works", () => {
  test("full-page Sid Search: the skip link focuses #main", async ({ page }) => {
    await page.goto("./?view=search");
    await expect(page.locator("#se-query")).toBeVisible();
    await focusAndPress(page, page.getByRole("link", { name: "Skip to content" }), "Enter");
    await expect(page.locator("#main")).toBeFocused();
  });

  test("full-page Sid Search: the Writing tab then Tab lands in or after #writing", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("./?view=search");
    await expect(page.locator("#se-query")).toBeVisible();
    await focusAndPress(page, primaryLink(page, "Writing"), "Enter");
    await expect(page).toHaveURL(/#writing$/);
    await expect(page.locator("#writing")).toBeInViewport();
    await page.keyboard.press("Tab");
    await expect.poll(() => focusRelativeTo(page.mainFrame(), "writing")).toMatchObject({ inOrAfter: true });
  });

  test("a masthead link from another page still opens the home page at #writing", async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("site-view-v1", "journal");
      } catch {
        return;
      }
    });
    await page.goto("./robotics");
    await primaryLink(page, "Writing").click();
    await expect(page).toHaveURL(`${baseURL}#writing`);
    await expect(page.locator("#writing")).toBeInViewport();
  });
});
