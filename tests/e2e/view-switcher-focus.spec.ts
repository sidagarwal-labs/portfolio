import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://finnhub.io/api/v1/quote?*", (route) => route.fulfill({ json: { c: 230.36, dp: 0.84, t: 1788552000 } }));
  await page.route("https://api.github.com/repos/sidagarwal-labs/models/commits?*", (route) => route.abort());
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/upcoming/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://ll.thespacedevs.com/2.3.0/launches/previous/**", (route) => route.fulfill({ json: { results: [] } }));
  await page.route("https://s3.tradingview.com/**", (route) => route.abort());
  await page.route("https://docs.google.com/spreadsheets/**", (route) => route.abort());
  await page.route("https://datasets-server.huggingface.co/**", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** Opens the switcher panel with the keyboard and returns the panel's option for `label`. */
async function openPanelWithKeyboard(page: Page, currentLabel: string, optionLabel: string) {
  const toggle = page.getByRole("button", { name: `View: ${currentLabel}` });
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const panel = page.getByRole("group", { name: "Choose a site view" });
  await expect(panel).toBeVisible();
  const option = panel.getByRole("button", { name: new RegExp(`^${optionLabel}`) });
  await expect(option).toBeVisible();
  await option.focus();
  await expect(option).toBeFocused();
  return option;
}

test("choosing Forward pass with Enter on desktop leaves focus on the updated view toggle", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=journal");

  await openPanelWithKeyboard(page, "Journal", "Forward pass");
  await page.keyboard.press("Enter");

  // The view really changed, and the panel closed.
  await expect(page).toHaveURL(/\?view=forward$/);
  await expect(page.locator("html")).toHaveAttribute("data-view", "forward");
  await expect(page.locator("#view-switcher-panel")).toHaveCount(0);

  const toggle = page.getByRole("button", { name: "View: Forward pass" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

test("choosing Training run with Space on a phone leaves focus on the updated view toggle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./?view=journal");

  await openPanelWithKeyboard(page, "Journal", "Training run");
  await page.keyboard.press("Space");

  await expect(page).toHaveURL(/\?view=training$/);
  await expect(page.locator("html")).toHaveAttribute("data-view", "training");
  await expect(page.locator("#view-switcher-panel")).toHaveCount(0);

  const toggle = page.getByRole("button", { name: "View: Training run" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

test("re-choosing the current view closes the panel and returns focus to the toggle", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./?view=journal");

  const option = await openPanelWithKeyboard(page, "Journal", "Journal");
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");

  await expect(page.locator("#view-switcher-panel")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-view", /.+/);

  const toggle = page.getByRole("button", { name: "View: Journal" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});
