import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { alpha, simulatorRevision } from "./query-mode";

const plan = "FilterExec: id@0 > 10\n  DataSourceExec: partitions=4";

// Serve the real preview and service worker at one origin. Change the asset
// directory on deploy so every lazy import has a different URL. No fallback
// files here: the old tab must work even if the network is unavailable.
async function deployment(preview: string, initial = "assets/") {
  let assets = initial;
  const base = new URL(preview).pathname;
  const server = createServer(async (req, res) => {
    const directory = assets;
    const path = new URL(req.url!, preview).pathname;
    // Before notices existed, every navigation (even notices.html) was
    // answered with the previous app shell, which had no notices route.
    if (directory === "legacy/") {
      res.setHeader("Cache-Control", "no-store");
      if (path === base + "sw.js") {
        res.setHeader("Content-Type", "application/javascript");
        res.end(`
          self.addEventListener("activate", e => e.waitUntil(clients.claim()));
          self.addEventListener("fetch", e => {
            if (e.request.mode === "navigate") e.respondWith(new Response(
              "<h1>Old app shell</h1>", {headers: {"Content-Type": "text/html"}}
            ));
          });
        `);
      } else {
        res.setHeader("Content-Type", "text/html");
        res.end(`<script>navigator.serviceWorker.register("./sw.js")</script>`);
      }
      return;
    }
    if (
      !path.startsWith(base) ||
      path.startsWith(base + "assets/broken/") ||
      (path.startsWith(base + "assets") && !path.startsWith(base + directory))
    ) {
      res.writeHead(404).end();
      return;
    }
    const source = new URL(preview);
    source.pathname = path.replace(base + directory, base + "assets/");
    const response = await fetch(source);
    const type = response.headers.get("content-type")!;
    res.writeHead(response.status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
    });
    if (/javascript|html|css/.test(type)) {
      // Change the file URLs, not the worker's assets/ scope.
      let text = (await response.text()).replace(
        /assets\/(?=[\w.-])/g,
        directory,
      );
      // A real rebuild also gives the rewritten HTML a new Workbox cache key.
      if (path === base + "sw.js" && directory !== "assets/") {
        text = text.replace(
          /("revision":")([^"]+)(","url":"index\.html")/,
          `$1${directory.split("/")[1]}-$2$3`,
        );
      }
      res.end(text);
    } else {
      res.end(Buffer.from(await response.arrayBuffer()));
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No test port");
  return {
    url: `http://127.0.0.1:${address.port}${base}`,
    publish: (dir: string) => {
      assets = dir;
    },
    close: () => server.close(),
  };
}

async function visualize(page: Page) {
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
}

async function updateWhileOpen(tab: Page) {
  await tab.evaluate(async () => {
    const previous = navigator.serviceWorker.controller;
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
    if (navigator.serviceWorker.controller === previous) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          {
            once: true,
          },
        ),
      );
    }
  });
}

test("an old offline app cannot hide the sidebar link or swallow notices in new tabs", async ({
  context,
  page,
  baseURL,
}) => {
  const site = await deployment(baseURL!, "legacy/");
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    const other = await context.newPage();
    await other.goto(site.url + "notices.html");
    await expect(other.getByRole("heading")).toHaveText("Old app shell");
    site.publish("assets/");
    await updateWhileOpen(page);
    // The previous worker already returned the wrong document. Don't
    // require a user who landed on the error page to know to reload it.
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(
      "Third-party notices",
    );
    await other.reload();
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(
      "Third-party notices",
    );
    await other.goto(site.url);
    const link = other.getByRole("link", { name: "Third-party notices" });
    await expect(link).toBeInViewport();
    const opened = context.waitForEvent("page");
    await link.click();
    await expect((await opened).getByRole("heading", { level: 1 })).toHaveText(
      "Third-party notices",
    );
  } finally {
    site.close();
  }
});

test("an open tab keeps its first lazy visualization across upgrade and rollback", async ({
  context,
  browser,
  baseURL,
}) => {
  const site = await deployment(baseURL!);
  try {
    for (const next of ["assets/next/", "assets/"]) {
      const entry = new RegExp(`${next}index-`);
      const tab = await context.newPage();
      await tab.goto(site.url);
      await tab.locator("#plan-input").fill(plan);
      await tab.waitForFunction(
        () => navigator.serviceWorker.controller?.state === "activated",
      );
      site.publish(next);
      await updateWhileOpen(tab);
      const fresh = await browser.newPage();
      try {
        await fresh.goto(site.url);
        await expect(
          fresh.locator("script[type=module]").first(),
        ).toHaveAttribute("src", entry);
        await fresh.locator("#plan-input").fill(plan);
        await visualize(fresh);
      } finally {
        await fresh.close();
      }
      await context.setOffline(true);
      const current = await context.newPage();
      await current.goto(site.url);
      await expect(
        current.locator("script[type=module]").first(),
      ).toHaveAttribute("src", entry);
      await current.close();
      await expect(tab.locator("#plan-input")).toHaveValue(plan);
      await visualize(tab);
      await context.setOffline(false);
      await tab.close();
      const reopened = await context.newPage();
      await reopened.goto(site.url);
      await expect(
        reopened.locator("script[type=module]").first(),
      ).toHaveAttribute("src", entry);
      await reopened.close();
    }
  } finally {
    site.close();
  }
});

test("a direct Query Engine visit gets the new build before the old worker updates", async ({
  context,
  page,
  baseURL,
}) => {
  test.skip(!alpha, "Requires the optional Query Engine");
  const site = await deployment(baseURL!);
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    await page.locator("#plan-input").fill(plan);
    site.publish("assets/next/");
    const fresh = await context.newPage();
    await fresh.goto(site.url + "?tool=query");
    await expect(fresh.locator("script[type=module]").first()).toHaveAttribute(
      "src",
      /assets\/next\/index-/,
    );
    await expect(fresh.getByLabel("SQL draft")).toBeVisible();
    await expect(page.locator("#plan-input")).toHaveValue(plan);
  } finally {
    site.close();
  }
});

test("a direct offline query visit can still return to the cached Visualizer", async ({
  context,
  page,
}) => {
  test.skip(!alpha, "Requires the optional Query Engine");
  await page.goto("./");
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  await context.setOffline(true);
  await page.goto("./?tool=query");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await page.getByRole("link", { name: "Plan Visualizer" }).click();
  await expect(page.locator("#plan-input")).toBeVisible();
});

test("a direct Simulator visit upgrades independently of an open Visualizer", async ({
  context,
  page,
  baseURL,
}) => {
  test.skip(!simulatorRevision, "Requires the optional Simulator");
  const site = await deployment(baseURL!);
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    await page.locator("#plan-input").fill(plan);
    site.publish("assets/next/");
    const fresh = await context.newPage();
    await fresh.goto(site.url + "?tool=simulator");
    await expect(fresh.locator("script[type=module]").first()).toHaveAttribute(
      "src",
      /assets\/next\/index-/,
    );
    await expect(
      fresh.getByRole("combobox", { name: "Basic operators" }),
    ).toHaveValue("datasource-exec");
    await expect(page.locator("#plan-input")).toHaveValue(plan);
  } finally {
    site.close();
  }
});

test("an expired query panel offers the latest build without losing the current editor", async ({
  page,
  baseURL,
}) => {
  test.skip(!alpha, "Requires the optional Query Engine");
  const site = await deployment(baseURL!);
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    await page.locator("#plan-input").fill(plan);
    const start = await page.evaluate(() => performance.timeOrigin);
    site.publish("assets/next/");
    await page.getByRole("link", { name: "Open Query Engine" }).click();
    const open = page.getByRole("link", { name: "Open latest in new tab" });
    await expect(open).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    const popup = page.waitForEvent("popup");
    await open.click();
    const latest = await popup;
    await expect(latest.getByLabel("SQL draft")).toBeVisible();
    await latest.getByRole("button", { name: "Run", exact: true }).click();
    await expect(
      latest.getByRole("table", { name: "Query results" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Plan Visualizer" }).click();
    await expect(page.locator("#plan-input")).toHaveValue(plan);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(start);
  } finally {
    site.close();
  }
});

test("retired chunks expire after their original tab closes", async ({
  context,
  page,
  baseURL,
}) => {
  const site = await deployment(baseURL!);
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    const entry = await page
      .locator("script[type=module]")
      .first()
      .getAttribute("src");
    const cached = (tab: Page) =>
      tab.evaluate(async (src) => Boolean(await caches.match(src)), entry!);
    site.publish("assets/next/");
    await updateWhileOpen(page);
    const later = await context.newPage();
    await later.goto(site.url);
    expect(await cached(later)).toBe(true);
    await page.close();
    site.publish("assets/third/");
    await updateWhileOpen(later);
    await expect.poll(() => cached(later)).toBe(false);
  } finally {
    site.close();
  }
});

test("a failed download leaves the last complete build usable offline", async ({
  context,
  page,
  baseURL,
}) => {
  const site = await deployment(baseURL!);
  try {
    await page.goto(site.url);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    site.publish("assets/broken/");
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const failed = new Promise<void>((resolve) => {
        registration.addEventListener("updatefound", () => {
          const candidate = registration.installing!;
          candidate.addEventListener("statechange", () => {
            if (candidate.state === "redundant") resolve();
          });
        });
      });
      await registration.update();
      await failed;
    });
    await context.setOffline(true);
    await page.reload();
    await page.locator("#plan-input").fill(plan);
    await visualize(page);
  } finally {
    site.close();
  }
});

test.describe("recovery without a working offline cache", () => {
  test.use({ serviceWorkers: "block" });
  test("the first route can recover before the editor mounts", async ({
    page,
  }) => {
    await page.route("**/assets/PlanVisualizerPage-*.js", (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto("./");
    const refresh = page.getByRole("button", { name: "Refresh now" });
    await expect(refresh).toBeVisible();
    await page.unrouteAll();
    await refresh.click();
    await expect(page.locator("#plan-input")).toBeVisible();
  });

  test("failed storage leaves unsaved input on screen", async ({ page }) => {
    await page.goto("./");
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Quota exceeded");
      };
    });
    await page.locator("#plan-input").fill(plan);
    await page.route("**/assets/index-*.js", (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.getByRole("button", { name: "Visualize", exact: true }).click();
    await page.getByRole("button", { name: "Refresh now" }).click();
    await expect(page.getByText(/Copy it before reloading/)).toBeVisible();
    await expect(page.locator("#plan-input")).toHaveValue(plan);
  });

  test("a missing lazy module offers a safe, opt-in refresh", async ({
    page,
  }) => {
    await page.goto("./");
    const input = page.locator("#plan-input");
    await input.fill(plan);
    await page.route("**/assets/index-*.js", (route) =>
      route.fulfill({ status: 404 }),
    );
    const labels = page.getByRole("radio", { name: "Labels", exact: true });
    await labels.click();
    const refresh = page.getByRole("button", { name: "Refresh now" });
    await expect(refresh).toBeVisible();
    await expect(
      page.getByText(/Failed to fetch dynamically imported module/),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Later", exact: true }).click();
    await expect(refresh).toBeHidden();
    const edited = plan + "\n";
    await input.fill(edited);
    await page.getByRole("button", { name: "Visualize", exact: true }).click();
    await expect(refresh).toBeVisible();
    await expect(input).toHaveValue(edited);
    await page.unrouteAll();
    await Promise.all([page.waitForEvent("load"), refresh.click()]);
    await expect(input).toHaveValue(edited);
    await expect(labels).toBeChecked();
    await visualize(page);
    await page.reload();
    await expect(input).toHaveValue("");
  });
});
