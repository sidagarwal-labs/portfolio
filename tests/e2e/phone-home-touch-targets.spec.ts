import { expect, test, type Page } from "@playwright/test";

/* Lab OS phone home: touch access (WCAG 2.2 AA 2.5.8 target size) and Retro identity on short phones. */

type Control = { name: string; x: number; y: number; w: number; h: number; visibility: string; display: string; opacity: number; text: string; scrollWidth: number; clientWidth: number };
type Style = "modern" | "retro";
const phones: { width: number; height: number; style: Style }[] = [
  { width: 320, height: 640, style: "modern" }, { width: 320, height: 640, style: "retro" },
  { width: 360, height: 640, style: "modern" }, { width: 360, height: 640, style: "retro" },
  { width: 375, height: 667, style: "modern" }, { width: 375, height: 667, style: "retro" },
  { width: 390, height: 844, style: "modern" }
];
const MIN = 24;
const EPS = 0.01;

/* Every third-party request is answered locally: GitHub with a stub page, everything else refused. */
async function stubOutside(page: Page) {
  await page.context().route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
    if (new URL(route.request().url()).hostname === "github.com") return route.fulfill({ contentType: "text/html", body: "<p>Repository</p>" });
    return route.abort();
  });
}

async function openHome(page: Page, style: Style) {
  await stubOutside(page);
  if (style === "retro") await page.addInitScript((value) => localStorage.setItem("lab-os-style-v1", value), "retro");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const home = page.locator(".os-home");
  await expect(home).toBeVisible();
  await expect(home.getByRole("list", { name: "Apps", exact: true })).toBeVisible();
  await expect(page.locator(style === "retro" ? ".os.os--retro" : ".os:not(.os--retro)")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/* The controls the requirements name: About Sid links, note buttons, status group, toolbar and the first row of app icons. */
async function measureControls(page: Page): Promise<Control[]> {
  return page.evaluate(() => {
    const home = document.querySelector(".os-home")!;
    const all = (selector: string) => [...home.querySelectorAll<HTMLElement>(selector)];
    const icons = all(".os-home__grid > li > button.os-icon");
    const firstTop = icons.length ? icons[0].getBoundingClientRect().top : 0;
    const firstRow = icons.filter((el) => Math.abs(el.getBoundingClientRect().top - firstTop) <= 4);
    const elements = [...all(".os-widget a"), ...all(".os-welcome .os-welcome__ctl"), ...all(".os-signals button"), ...all(".os-home__organize button"), ...firstRow];
    return elements.map((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const text = (el.innerText || "").trim();
      return {
        name: el.getAttribute("aria-label") || text || el.className, x: box.x, y: box.y, w: box.width, h: box.height,
        visibility: style.visibility, display: style.display, opacity: Number(style.opacity), text, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth
      };
    });
  });
}

const small = (c: Control) => c.w < MIN - EPS || c.h < MIN - EPS;
const describe = (c: Control) => `"${c.name}" (${c.w.toFixed(1)}x${c.h.toFixed(1)} at ${c.x.toFixed(1)},${c.y.toFixed(1)})`;

/* Distance from the 24px-diameter circle centred on `a` to the box of `b` (0 when they overlap). */
function circleToBox(a: Control, b: Control) {
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
  const dx = Math.max(b.x - cx, 0, cx - (b.x + b.w)), dy = Math.max(b.y - cy, 0, cy - (b.y + b.h));
  return Math.hypot(dx, dy);
}
function circleToCircle(a: Control, b: Control) {
  return Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2));
}

for (const { width, height, style } of phones) {
  test.describe(`phone ${width}x${height} ${style}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("every home control is 24x24 or has the 24px spacing exception", async ({ page }) => {
      await openHome(page, style);
      const controls = await measureControls(page);
      const names = controls.map((c) => c.name);
      for (const required of ["Resume", "Email", "LinkedIn", "GitHub", "Hide welcome note", "Restore the original note", "Open Markets", "Open Launch Tracker", "Open AI Leaderboards", "New folder", "Arrange apps"])
        expect(names, `control "${required}" is on the home screen`).toContain(required);
      const failures: string[] = [];
      for (const control of controls.filter(small)) {
        for (const other of controls) {
          if (other === control) continue;
          const gap = circleToBox(control, other);
          if (gap < MIN / 2 - EPS) failures.push(`${describe(control)} is under ${MIN}px and its 24px circle comes within ${gap.toFixed(1)}px of the box of ${describe(other)} (needs 12px)`);
          if (small(other)) {
            const apart = circleToCircle(control, other);
            if (apart < MIN - EPS) failures.push(`${describe(control)} and under-sized ${describe(other)} have 24px circles whose centres are ${apart.toFixed(1)}px apart (needs 24px)`);
          }
        }
      }
      expect(failures, `${width}x${height} ${style}: targets that fail WCAG 2.5.8 (no 24x24 box and no spacing exception)`).toEqual([]);
    });
  });
}

for (const style of ["modern", "retro"] as const) {
  test.describe(`phone 320x640 ${style} nothing hidden`, () => {
    test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

    test("every home control is rendered with an unclipped label", async ({ page }) => {
      await openHome(page, style);
      const controls = await measureControls(page);
      expect(controls.length, "controls were measured").toBeGreaterThanOrEqual(10);
      const problems: string[] = [];
      for (const c of controls) {
        if (c.visibility === "hidden" || c.display === "none" || c.opacity === 0) problems.push(`${describe(c)} is hidden (visibility ${c.visibility}, display ${c.display}, opacity ${c.opacity})`);
        if (c.w <= 0 || c.h <= 0) problems.push(`${describe(c)} has no size`);
        if (c.text && c.scrollWidth > c.clientWidth + 1) problems.push(`${describe(c)} clips its text "${c.text}" (scrollWidth ${c.scrollWidth} > clientWidth ${c.clientWidth})`);
      }
      expect(problems, "hidden, collapsed or clipped controls").toEqual([]);
    });
  });
}

test.describe("phone 320x640 retro identity", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("the welcome note keeps its Retro hint, textbox font and title bar", async ({ page }) => {
    await openHome(page, "retro");
    const note = page.getByRole("region", { name: "Welcome note", exact: true });
    const hint = note.locator(".os-welcome__hint");
    await expect(hint).toHaveText("Edit me. Saved in this browser.");
    const hintStyle = await hint.evaluate((el) => {
      const s = getComputedStyle(el);
      return { top: s.paddingTop, bottom: s.paddingBottom, left: s.paddingLeft, right: s.paddingRight, shadow: s.boxShadow };
    });
    expect([hintStyle.top, hintStyle.right, hintStyle.bottom, hintStyle.left], "hint padding top/right/bottom/left is Retro's 2px 6px").toEqual(["2px", "6px", "2px", "6px"]);
    expect(hintStyle.shadow, "hint keeps an inset bevel box-shadow").toContain("inset");
    expect(hintStyle.shadow, "hint bevel has its white and grey 1px edges").toMatch(/-1px -1px[\s\S]*1px 1px|1px 1px[\s\S]*-1px -1px/);
    const font = await note.getByRole("textbox", { name: "Welcome note text" }).evaluate((el) => getComputedStyle(el).fontFamily);
    expect(font, "textbox keeps the Courier New font").toContain("Courier New");
    const bar = await note.locator(".os-welcome__bar").evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bar, "title bar keeps its linear-gradient").toContain("linear-gradient");
  });
});
