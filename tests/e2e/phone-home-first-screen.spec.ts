import { expect, test, type Page } from "@playwright/test";

/* First-time phone visitor: the Lab OS phone home screen (default route "/") must show at least one full row of
   app icons on the first screen, without scrolling, on short phones; tall phones keep their spacing. */

const defaultText = "Welcome!\n\nThis site represents my interests and passions.\n\nHappy exploring!\n— Sid";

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
  await expect(page.locator(".os-home").getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return page.locator(".os-home");
}

/* Items sharing the first icon's top, measured where they are, with no scrolling. */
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

async function expectFirstRowOnFirstScreen(page: Page, label: string) {
  const { homeScroll, windowScroll, innerHeight, row, count } = await firstRow(page);
  expect(count, `${label}: the Apps list has icons`).toBeGreaterThan(0);
  expect(homeScroll, `${label}: home is not scrolled`).toBe(0);
  expect(windowScroll, `${label}: window is not scrolled`).toBe(0);
  for (const item of row) {
    expect(item.top, `${label}: "${item.name}" starts on screen`).toBeGreaterThanOrEqual(0);
    expect(item.bottom, `${label}: first-row icon "${item.name}" (top ${Math.round(item.top)}, bottom ${Math.round(item.bottom)}) must end within the ${innerHeight}px viewport without scrolling`).toBeLessThanOrEqual(innerHeight);
  }
}

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const shortPhones = [
  { width: 320, height: 640 },
  { width: 360, height: 640 },
  { width: 375, height: 667 }
];

for (const { width, height } of shortPhones) {
  test.describe(`short phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("Modern style shows a full row of app icons on the first screen", async ({ page }) => {
      await firstVisit(page);
      await expectFirstRowOnFirstScreen(page, `${width}x${height} Modern`);
    });

    if (width === 320) {
      test("Retro style shows a full row of app icons on the first screen", async ({ page }) => {
        await firstVisit(page, "retro");
        await expect(page.locator(".os.os--retro")).toBeVisible();
        await expectFirstRowOnFirstScreen(page, `${width}x${height} Retro`);
      });
    }

    if (width !== 360) {
      test("About Sid, the note, status and contact links stay on the first screen", async ({ page }) => {
        const home = await firstVisit(page);
        const inner = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
        const about = home.getByRole("region", { name: "About Sid" });
        const note = home.getByRole("region", { name: "Welcome note" });
        const aboutBox = (await about.boundingBox())!;
        const noteBox = (await note.boundingBox())!;
        for (const [name, box] of [["About Sid", aboutBox], ["Welcome note", noteBox]] as const) {
          expect(box.x, `${name} starts inside the viewport`).toBeGreaterThanOrEqual(0);
          expect(box.y, `${name} starts inside the viewport`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${name} fits the width`).toBeLessThanOrEqual(inner.w);
          expect(box.y + box.height, `${name} is fully on the first screen`).toBeLessThanOrEqual(inner.h);
        }
        expect(noteBox.y, "note is below About Sid").toBeGreaterThanOrEqual(aboutBox.y + aboutBox.height);
        expect(noteBox.width, "note is as wide as About Sid").toBe(aboutBox.width);

        await expect(home.getByRole("group", { name: "Market, space and AI status" })).toBeVisible();
        await expect(note.getByRole("button", { name: "Hide welcome note" })).toBeVisible();
        await expect(note.getByRole("button", { name: "Restore the original note" })).toBeVisible();
        await expect(note.getByText("Edit me. Saved in this browser.")).toBeVisible();
        for (const name of ["Resume", "Email", "LinkedIn", "GitHub"]) {
          await expect(about.getByRole("link", { name, exact: true }), `${name} link`).toBeVisible();
        }
        expect(await horizontalOverflow(page), "no horizontal overflow").toBeLessThanOrEqual(0);
      });

      test("the note shows its whole greeting and stays editable", async ({ page }) => {
        const home = await firstVisit(page);
        const text = home.getByRole("region", { name: "Welcome note" }).getByRole("textbox");
        await expect(text).toHaveValue(defaultText);
        const room = await text.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
        expect(room.scroll, `greeting fits without internal scrolling (scrollHeight ${room.scroll}, clientHeight ${room.client})`).toBeLessThanOrEqual(room.client + 1);
        await text.fill("Phone note");
        await page.reload();
        await expect(text).toHaveValue("Phone note");
      });
    }
  });
}

test.describe("tall phone 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("keeps its first row and does not compress the home blocks", async ({ page }) => {
    const home = await firstVisit(page);
    await expectFirstRowOnFirstScreen(page, "390x844");
    const blocks = [
      home.getByRole("region", { name: "About Sid" }),
      home.getByRole("region", { name: "Welcome note" }),
      home.locator(".os-home__date"),
      home.getByRole("group", { name: "Market, space and AI status" }),
      home.locator(".os-home__apps")
    ];
    const boxes = [];
    for (const block of blocks) boxes.push((await block.boundingBox())!);
    const names = ["About Sid", "Welcome note", "date", "status", "Apps area"];
    for (let i = 1; i < boxes.length; i++) {
      const gap = boxes[i].y - (boxes[i - 1].y + boxes[i - 1].height);
      expect(gap, `gap between ${names[i - 1]} and ${names[i]}`).toBeGreaterThanOrEqual(20);
    }
    const text = home.getByRole("region", { name: "Welcome note" }).getByRole("textbox");
    expect(await text.evaluate((el) => el.clientHeight), "note textarea keeps its height").toBeGreaterThanOrEqual(150);
  });
});

test.describe("320x640 journey", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("scrolling to arXiv Search and tapping it reaches its demo and source links", async ({ page }) => {
    const home = await firstVisit(page);
    const icon = home.getByRole("list", { name: "Apps", exact: true }).getByRole("button", { name: "arXiv Search", exact: true });
    await icon.scrollIntoViewIfNeeded();
    await icon.tap();
    const win = page.locator('.os-win[data-app="arxiv"]');
    await expect(win).toBeVisible();
    await expect(win.getByRole("link", { name: "Open live site" })).toHaveAttribute("href", "https://arxiv.agarwal-labs.com/");
    await expect(win.getByRole("link", { name: "Code on GitHub" })).toHaveAttribute("href", "https://github.com/sidagarwal-labs/arxiv-search");
  });
});
