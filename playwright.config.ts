import { defineConfig, devices } from "@playwright/test";
import {
  alpha,
  customPreview,
  customReview,
  fullPlansEnabled,
  simulatorEnabled,
  simulatorRevision,
  testSite,
} from "./tests/query-mode";

const base = process.env.GITHUB_PAGES === "true" ? "/plan-visualizer/" : "/";
const port = customPreview ? 4178 : 4177;
const baseURL = `http://127.0.0.1:${port}${base}`;
const query = process.env.LOCAL_QUERY_ENGINE === "true";
if (simulatorEnabled && !query && !simulatorRevision)
  throw new Error("The local Simulator needs LOCAL_QUERY_ENGINE=true.");
if (alpha && query)
  throw new Error("Choose either a development server or an alpha build.");

export default defineConfig({
  testDir: "./tests",
  ...(customPreview && { outputDir: "build/custom-plans-review/test-results" }),
  ...(query
    ? {
        testMatch: [
          "visualizer-isolation.spec.ts",
          "query-engine.dev.ts",
          ...(simulatorEnabled ? ["simulator.dev.ts"] : []),
        ],
      }
    : {
        globalSetup: "./tests/verify-test-build.ts",
        testMatch: [
          "**/*.spec.ts",
          ...(alpha ? ["query-engine.dev.ts"] : []),
          ...(simulatorRevision ? ["simulator.dev.ts"] : []),
          ...(fullPlansEnabled ? ["full-plans.dev.ts"] : []),
          ...(customReview
            ? [
                "custom-plans.dev.ts",
                "simulation-inputs.dev.ts",
                "query-samples.dev.ts",
              ]
            : []),
        ],
      }),
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.PLAYWRIGHT_CHANNEL,
    baseURL,
    viewport: { width: 1440, height: 1000 },
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js ${query ? "" : `preview --outDir ${testSite}`} --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
