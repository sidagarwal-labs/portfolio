import { expect, test, type Page } from "@playwright/test";

/* README: welcome note edits are saved in this browser only (`lab-os-note-v1`) and "Storage failures are reported on
   the note". When browser storage is unavailable the note must never claim it is saved, even before the first edit. */

const defaultText = "Welcome!\n\nThis site represents my interests and passions.\n\nHappy exploring!\n— Sid";
const savedHint = "Edit me. Saved in this browser.";
const unsavedHint = "Edits last until this page closes.";
const claimsSaved = /Saved in this browser/;

test.beforeEach(async ({ page }) => {
  await page.route("https://finnhub.io/**", (route) => route.abort());
  await page.route("https://api.github.com/**", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route(/^https:\/\/(i\.scdn\.co|m\.media-amazon\.com|avatars\.githubusercontent\.com|s3\.tradingview\.com|datasets-server\.huggingface\.co)\//, (route) => route.abort());
});

async function blockStorage(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      }
    });
  });
}

async function openDesktop(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=os");
  await expect(page.locator('.os-win[data-app="search"]')).toBeVisible();
  return page.getByRole("region", { name: "Welcome note" });
}

async function openPhone(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const note = page.locator(".os-home").getByRole("region", { name: "Welcome note" });
  await expect(note.getByRole("textbox", { name: "Welcome note text" })).toBeVisible();
  return note;
}

async function expectNeverClaimsSaved(note: ReturnType<Page["getByRole"]>) {
  const text = note.getByRole("textbox", { name: "Welcome note text" });
  const hint = note.getByRole("status").filter({ hasText: /Edit|Saved|last/ });
  await expect(text).toHaveValue(defaultText);
  await expect(text).toBeEditable();
  await expect(hint, "hint must not claim the note is saved when storage is blocked").not.toContainText(claimsSaved);
  await expect(text, "description must not claim the note is saved when storage is blocked").not.toHaveAccessibleDescription(claimsSaved);
  await expect(hint, "hint tells the visitor edits only last until the page closes").toContainText(unsavedHint);
  await expect(text, "textarea description tells the visitor edits only last until the page closes").toHaveAccessibleDescription(/Edits last until this page closes\./);
}

async function expectEditStaysUnsaved(note: ReturnType<Page["getByRole"]>) {
  const text = note.getByRole("textbox", { name: "Welcome note text" });
  await text.fill("Reminder for later");
  await expect(text).toHaveValue("Reminder for later");
  await expect(note.getByRole("status").filter({ hasText: /Edits last/ })).toContainText(unsavedHint);
  await expect(text).toHaveAccessibleDescription(/Edits last until this page closes\./);
}

test.describe("desktop 1440x900", () => {
  test("blocked storage: the note does not claim to be saved before any edit", async ({ page }) => {
    await blockStorage(page);
    await expectNeverClaimsSaved(await openDesktop(page));
  });

  test("blocked storage: after an edit the note says edits last until the page closes", async ({ page }) => {
    await blockStorage(page);
    await expectEditStaysUnsaved(await openDesktop(page));
  });

  test("normal storage: the note says it is saved in this browser", async ({ page }) => {
    const note = await openDesktop(page);
    await expect(note.getByRole("textbox", { name: "Welcome note text" })).toHaveAccessibleDescription(savedHint);
  });
});

for (const [width, height] of [[390, 844], [320, 640]]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("blocked storage: the home note does not claim to be saved before any edit", async ({ page }) => {
      await blockStorage(page);
      await expectNeverClaimsSaved(await openPhone(page));
    });

    test("blocked storage: after an edit the home note says edits last until the page closes", async ({ page }) => {
      await blockStorage(page);
      await expectEditStaysUnsaved(await openPhone(page));
    });

    test("normal storage: the home note says it is saved in this browser", async ({ page }) => {
      const note = await openPhone(page);
      await expect(note.getByRole("textbox", { name: "Welcome note text" })).toHaveAccessibleDescription(savedHint);
    });
  });
}
