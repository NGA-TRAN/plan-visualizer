import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";

const plan = "FilterExec: id@0 > 10\n  DataSourceExec: partitions=4";

// Serve the real preview and service worker at one origin. Change the asset
// directory on deploy so every lazy import has a different URL. No fallback
// files here: the old tab must work even if the network is unavailable.
async function deployment(preview: string) {
  let assets = "assets/";
  const base = new URL(preview).pathname;
  const server = createServer(async (req, res) => {
    const directory = assets;
    const path = new URL(req.url!, preview).pathname;
    if (
      !path.startsWith(base) ||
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
      let text = (await response.text()).replaceAll("assets/", directory);
      // A real rebuild also gives the rewritten HTML a new Workbox cache key.
      if (path === base + "sw.js" && directory !== "assets/") {
        text = text.replace(
          /(index\.html["'],\s*["']?revision["']?:\s*["'])/,
          "$1next-",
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

test("an open tab keeps its first lazy visualization across upgrade and rollback", async ({
  context,
  browser,
  baseURL,
}) => {
  const site = await deployment(baseURL!);
  try {
    for (const next of ["assets-next/", "assets/"]) {
      const tab = await context.newPage();
      await tab.goto(site.url);
      await tab.locator("#plan-input").fill(plan);
      await tab.waitForFunction(
        () => navigator.serviceWorker.controller?.state === "activated",
      );
      site.publish(next);
      await tab.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
      await expect
        .poll(() =>
          tab.evaluate(async () =>
            Boolean((await navigator.serviceWorker.ready).waiting),
          ),
        )
        .toBe(true);
      const fresh = await browser.newPage();
      try {
        await fresh.goto(site.url);
        await expect(
          fresh.locator("script[type=module]").first(),
        ).toHaveAttribute("src", new RegExp(next));
        await fresh.locator("#plan-input").fill(plan);
        await visualize(fresh);
      } finally {
        await fresh.close();
      }
      await context.setOffline(true);
      await expect(tab.locator("#plan-input")).toHaveValue(plan);
      await visualize(tab);
      await context.setOffline(false);
      await tab.close();
      const reopened = await context.newPage();
      await reopened.goto(site.url);
      await expect(
        reopened.locator("script[type=module]").first(),
      ).toHaveAttribute("src", new RegExp(next));
      await reopened.close();
    }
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
