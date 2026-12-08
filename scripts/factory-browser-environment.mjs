import { createRequire } from "node:module";
import { chromium, devices } from "@playwright/test";

const require = createRequire(import.meta.url);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    ...devices["Desktop Chrome"],
    viewport: { width: 320, height: 800 },
    reducedMotion: "reduce"
  });
  await page.route("**/*", (route) => route.abort());
  await page.setContent('<span id="sample" style="font-size:16px">Portfolio search 0123456789</span>');
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#sample" });
  const samples = [];
  for (const family of [
    '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
    "sans-serif", "serif", "monospace"
  ]) {
    const width = await page.locator("#sample").evaluate((element, fontFamily) => {
      element.style.fontFamily = fontFamily;
      return element.getBoundingClientRect().width;
    }, family);
    const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });
    if (!fonts.some((font) => font.glyphCount > 0)) throw new Error(`No rendered font for ${family}`);
    samples.push({ family, width, fonts });
  }
  console.log(JSON.stringify({
    platform: process.platform,
    playwright: require("@playwright/test/package.json").version,
    browser: browser.version(),
    viewport: page.viewportSize(),
    samples
  }, null, 2));
} finally {
  await browser.close();
}
