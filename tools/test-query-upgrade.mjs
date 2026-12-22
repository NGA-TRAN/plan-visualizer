// volta run --node 24.21.0 node tools/test-query-upgrade.mjs <baseline-dist> <alpha-dist>
// Both directories must be Pages builds with sw.js. Alpha needs Tiny shop
// and Bike share. No builds, dist edits, public navigations or clipboard writes.
import { chromium, expect as playwrightExpect } from "@playwright/test";
import { once } from "node:events";
import { access, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";

const [baseline, alpha] = process.argv.slice(2);
if (process.argv.length !== 4) {
  throw new Error(
    "Usage: node tools/test-query-upgrade.mjs <baseline-dist> <alpha-dist>",
  );
}
for (const root of [baseline, alpha]) {
  await access(join(root, "index.html"));
  await access(join(root, "sw.js"));
}

const expect = playwrightExpect.configure({ timeout: 30_000 });
const base = "/plan-visualizer/";
const panel = /\/QueryPanel[-.]/i;
// The Visualizer already precaches its own zstd decoder for encoded plans.
const engineWasm = (path) => path.endsWith(".wasm") && !/\/zstd[-.]/.test(path);
const optional = (path) =>
  panel.test(path) ||
  engineWasm(path) ||
  /\/query-engine[/-]|plan_query_engine|plan_\w+_datafusion|\/worker\.js$|\.arrow$/i.test(path);
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// Change deployments in place. Withhold optional assets at the origin (page
// routes alone can't simulate missing files for a service worker install).
let dist = baseline;
let missing = false;
await using server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://127.0.0.1");
  res.setHeader("Cache-Control", "no-cache");
  if (!pathname.startsWith(base) || (missing && optional(pathname))) {
    return res.writeHead(404).end();
  }
  const file = pathname.slice(base.length) || "index.html";
  try {
    const body = await readFile(join(dist, file));
    res.setHeader(
      "Content-Type",
      types[extname(file)] ?? "application/octet-stream",
    );
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}${base}`;
await using browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const plan = "DataSourceExec: partitions=1, projection=[city]";
const requests = [];
const precache = [];
const workers = [];
context.on("request", (request) => {
  const path = new URL(request.url()).pathname;
  requests.push(path);
  if (request.serviceWorker()) precache.push(path);
});
async function newTab() {
  const page = await context.newPage();
  page.on("worker", (worker) => workers.push(worker.url()));
  return {
    page,
    input: page.locator("#plan-input"),
    query: page.getByRole("link", { name: "Query Engine (Alpha)" }),
    canvas: page.locator(".excalidraw canvas").first(),
  };
}
let { page, input, query, canvas } = await newTab();

async function checkIsolation(phase) {
  const cached = await page.evaluate(async () => {
    const paths = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const item of await cache.keys())
        paths.push(new URL(item.url).pathname);
    }
    return paths;
  });
  expect(cached).toContain(base + "index.html");
  expect(cached.filter(optional), `${phase}: optional cache entries`).toEqual(
    [],
  );
  expect(requests.filter(optional), `${phase}: optional requests`).toEqual([]);
  expect(workers).toEqual([]);
  console.log(
    `${phase}: ${requests.length} requests (${precache.length} SW), ${cached.length} cached, no query assets`,
  );
}

async function install(root, phase, verifyOpenTab) {
  console.log(`${phase}: ${url}`);
  requests.length = precache.length = workers.length = 0;
  dist = root;
  const target = phase === "baseline" ? url : page.url();
  if (phase === "baseline") {
    expect((await page.goto(url)).fromServiceWorker()).toBe(false);
    await expect(input).toBeVisible();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
  } else {
    // The deployed worker waits until the last client closes. No forced
    // activation: both the shared scene and the SQL editor must survive.
    const [incoming] = await Promise.all([
      context.waitForEvent("serviceworker"),
      page.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      }),
    ]);
    await page.waitForFunction(async () =>
      Boolean((await navigator.serviceWorker.ready).waiting),
    );
    await expect(page).toHaveURL(target);
    await verifyOpenTab();
    // Observe activation of this particular worker. The previous worker
    // also reports "activated" while a replacement is being installed.
    await incoming.evaluate(() => {
      self.addEventListener(
        "activate",
        () => {
          self.didActivate = true;
        },
        { once: true },
      );
    });
    await page.close();
    await expect
      .poll(() =>
        incoming.evaluate(
          () =>
            self.didActivate && self.registration.active?.state === "activated",
        ),
      )
      .toBe(true);
    ({ page, input, query, canvas } = await newTab());
  }
  expect(precache).toContain(base + "index.html");
  await context.setOffline(true);
  const reload =
    phase === "baseline" ? await page.reload() : await page.goto(target);
  expect(reload.fromServiceWorker()).toBe(true);
  await page.waitForFunction(async (url) => {
    const reg = await navigator.serviceWorker.getRegistration();
    const current = navigator.serviceWorker.controller;
    return (
      current &&
      current.state === "activated" &&
      current.scriptURL === url + "sw.js" &&
      reg?.scope === url &&
      reg.active === current
    );
  }, url);
  const entry = (await readFile(join(root, "index.html"), "utf8")).match(
    /src="([^"]+\/assets\/index-[^"]+\.js)"/,
  )?.[1];
  expect(entry).toBeTruthy();
  expect(
    await page.locator("script[type=module]").first().getAttribute("src"),
  ).toBe(entry);
  await expect(input).toBeVisible();
  await expect(query).toHaveCount(root === alpha ? 1 : 0);
}

async function sharedDiagram(hash) {
  await page.goto(url + hash);
  await expect(input).toHaveValue(plan);
  await expect(canvas).toBeVisible();
}

await install(baseline, "baseline");
await sharedDiagram("#plan=v1." + gzipSync(plan).toString("base64url"));
// Capture the real Share output locally; replay just its fragment on localhost.
await page.evaluate(() => {
  navigator.clipboard.writeText = async (link) => {
    window.sharedLink = link;
  };
});
await page.getByRole("button", { name: "Share", exact: true }).click();
const link = await page.evaluate(() => window.sharedLink);
expect(link).toMatch(
  /^https:\/\/nga-tran\.github\.io\/plan-visualizer\/#plan=v2\./,
);
const hash = new URL(link).hash;
await checkIsolation("baseline offline share");
await context.setOffline(false);

missing = true;
await install(alpha, "upgrade", async () => {
  await expect(input).toHaveValue(plan);
  await expect(canvas).toBeVisible();
  await expect(query).toHaveCount(0);
});
await expect(input).toHaveValue(plan);
await expect(canvas).toBeVisible();
await checkIsolation("upgrade offline share");
await context.setOffline(false);

const [unavailable] = await Promise.all([
  page.waitForResponse((response) =>
    panel.test(new URL(response.url()).pathname),
  ),
  query.click(),
]);
expect(unavailable.status()).toBe(404);
await expect(page.getByRole("alert")).toContainText(
  "Query Engine is unavailable",
);
await page.getByRole("link", { name: "Plan Visualizer" }).click();
await expect(input).toHaveValue(plan);
await expect(canvas).toBeVisible();
await expect(page.getByRole("button", { name: "Refresh now" })).toHaveCount(0);
console.log("Missing QueryPanel: sidebar returned to the shared diagram");

missing = false;
requests.length = precache.length = 0;
// A new document forgets the failed dynamic import, not the SW or its caches.
await sharedDiagram("?tool=query" + hash);
await checkIsolation("enabled share takes precedence over query route");
await query.click();
const dataset = page.getByLabel("Dataset");
const run = page.getByRole("button", { name: "Run", exact: true });
const cells = page
  .getByRole("table", { name: "Query results" })
  .getByRole("cell");
await expect(dataset).toHaveValue("tiny-shop");
expect(requests.some((path) => panel.test(path))).toBe(true);
expect(requests.some((path) => /\/query-engine[/-]/.test(path))).toBe(true);
expect(requests.filter(engineWasm)).toEqual([]);
expect(workers).toEqual([]);
await page
  .getByLabel("SQL draft")
  .fill("SELECT id, amount FROM orders WHERE id = 101");
await run.click();
await expect(cells).toHaveText(["101", "40"]);
expect(requests.some(engineWasm)).toBe(true);
expect(workers.length).toBeGreaterThan(0);
await dataset.selectOption({ label: "Bike share" });
await page.getByLabel("Sample query").selectOption("long-mornings");
await run.click();
await expect(cells).toHaveText(["277", "23686"]);
console.log("Tiny shop and Bike share returned expected results");

await expect(page).toHaveURL(url + "?tool=query");
const sqlBeforeRollback = await page.getByLabel("SQL draft").inputValue();
await install(baseline, "rollback", async () => {
  await expect(page.getByLabel("SQL draft")).toHaveValue(sqlBeforeRollback);
  await expect(cells).toHaveText(["277", "23686"]);
});
await sharedDiagram(hash);
await checkIsolation("rollback offline query URL and v2 share");
