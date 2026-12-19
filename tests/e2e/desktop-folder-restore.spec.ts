import { expect, test, type Locator } from "@playwright/test";

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error("Expected a visible desktop element");
  return bounds;
}

for (const target of ["background", "item"] as const) {
  test(`restoring a folder over its desktop icon preserves selection and focus under the ${target}`, async ({ page, baseURL }) => {
    const site = new URL(baseURL!).origin;
    await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== site, (route) => route.abort());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("./?view=os&style=modern");
    await expect(page.locator('.os-win[data-app="search"]')).toBeVisible();
    await page.getByRole("button", { name: "Show desktop", exact: true }).click();

    const icon = page.locator('.os-icons [data-entry-id="games"]');
    const win = page.locator('.os-win[data-folder-id="games"]');
    const folder = win.locator(".os-folder-window");
    const item = folder.locator('[data-entry-id="snake"]');
    const shortcut = await box(icon);
    const x = shortcut.x + shortcut.width / 2;
    const y = shortcut.y + shortcut.height / 2;
    await icon.click();
    await item.click({ modifiers: ["Control"] });
    await expect(item).toHaveAttribute("aria-pressed", "true");

    const underneath = target === "item" ? item : folder;
    const area = await box(underneath);
    const title = await box(win.locator(".os-win__title"));
    const fromX = title.x + title.width / 2;
    const fromY = title.y + title.height / 2;
    const dx = x - (area.x + area.width / 2);
    const dy = y - (area.y + (target === "item" ? area.height / 2 : area.height - 24));
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move(fromX + dx, fromY + dy, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => underneath.evaluate((element, point) => {
      const hit = document.elementFromPoint(point.x, point.y);
      return point.target === "item" ? element.contains(hit) : element === hit;
    }, { x, y, target })).toBe(true);
    await win.getByRole("button", { name: "Minimize Games", exact: true }).click();
    await expect(win).toHaveClass(/is-minimized/);

    await page.mouse.move(x, y);
    await page.mouse.down({ clickCount: 1 });
    await page.mouse.up({ clickCount: 1 });
    await expect(folder).toBeFocused();
    await expect(item).toHaveAttribute("aria-pressed", "true");
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect(folder).toBeFocused();
    await expect(item).toHaveAttribute("aria-pressed", "true");

    if (target === "item") {
      await item.click({ modifiers: ["Control"] });
      await expect(item).toBeFocused();
    } else {
      await page.mouse.click(x, y);
      await expect(folder).toBeFocused();
    }
    await expect(item).toHaveAttribute("aria-pressed", "false");
  });
}
