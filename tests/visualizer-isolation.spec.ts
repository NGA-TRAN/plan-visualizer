import { expect, test } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { alpha, simulatorEnabled } from "./query-mode";

const local = process.env.LOCAL_QUERY_ENGINE === "true";
const engineAsset =
  /\/query-engine\/|\/features\/query\/|QueryPanel|plan_query_engine|plan_\w+_datafusion|tpch-0\.001|\.arrow$|\/worker\.js$/i;

test("Visualizer alone never fetches or caches optional tools", async ({
  context,
  page,
}) => {
  // Context events include requests made by Workbox, unlike page events.
  const requests: string[] = [];
  const precache: string[] = [];
  const workers: string[] = [];
  context.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    requests.push(path);
    if (request.serviceWorker()) precache.push(path);
  });
  page.on("worker", (worker) => workers.push(worker.url()));
  const cachePaths = () =>
    page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          paths.push(new URL(request.url).pathname);
        }
      }
      return paths;
    });

  await page.goto("./");
  await expect(page.locator("#plan-input")).toBeVisible();
  for (const name of ["Query Engine (Alpha)", "Open Query Engine"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(
      local || alpha ? 1 : 0,
    );
  }
  await expect(page.getByRole("link", { name: /Plan Simulator/ })).toHaveCount(
    simulatorEnabled ? 1 : 0,
  );
  if (!local) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    expect(precache.some((path) => path.endsWith("/index.html"))).toBe(true);
  }

  const plan = "DataSourceExec: partitions=1, projection=[city]";
  await page.goto("./#plan=v1." + gzipSync(plan).toString("base64url"));
  await expect(page.locator("#plan-input")).toHaveValue(plan);
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
  await page.goBack();
  await page.goForward();
  const response = await page.reload({ waitUntil: "networkidle" });
  expect(response?.fromServiceWorker()).toBe(!local);
  await expect(page.locator("#plan-input")).toHaveValue(plan);
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();

  const cached = await cachePaths();
  if (!local)
    expect(cached.some((path) => path.endsWith("/index.html"))).toBe(true);
  expect(workers).toEqual([]);
  expect(
    [...requests, ...cached].filter(
      (path) =>
        engineAsset.test(path) ||
        /SimulatorPanel-|(?:Full|Custom)PlansPanel-|\/(?:simulator|custom-plans|full-plans|datafusion)\//.test(
          path,
        ),
    ),
  ).toEqual([]);
  // Encoded plans already use the host's zstd decoder.
  expect(
    [...requests, ...cached].filter(
      (path) => path.endsWith(".wasm") && !/\/zstd[-.]/.test(path),
    ),
  ).toEqual([]);
  console.log(
    `Visualizer: ${requests.length} requests (${precache.length} SW), ${cached.length} cached URLs`,
  );
});
