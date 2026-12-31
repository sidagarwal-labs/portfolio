import { defineConfig } from "@playwright/test";

if (!/^[a-f0-9]{40}$/.test(process.env.FACTORY_LIVE_SHA ?? "")) {
  throw new Error("The live check requires the exact deployment SHA.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["factory-journey.spec.ts", "factory-release-parity.spec.ts"],
  forbidOnly: true,
  workers: 1,
  retries: 0,
  timeout: 100_000,
  reporter: "list",
  use: { baseURL: "https://agarwal-labs.com/", serviceWorkers: "block" }
});
