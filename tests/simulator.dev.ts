import { expect, test, type Page } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { simulatorRevision, simulatorReview } from "./query-mode";

const simulator = "Plan Simulator (Alpha)";
const query = "Query Engine (Alpha)";
const picker = (page: Page) =>
  page.getByRole("combobox", { name: "Basic operators", exact: true });
const time = (page: Page) =>
  page.getByRole("slider", { name: "Simulation time" });

// Alpha 1 requires Apply. Alpha 2 changes settings immediately.
async function applySettings(page: Page) {
  const apply = page.getByRole("button", { name: "Apply", exact: true });
  if (
    simulatorRevision &&
    simulatorRevision !== "3f431a80a50b5236be4bcd6c4cdabdc256f222be"
  )
    await expect(apply).toHaveCount(0);
  else await apply.click();
}

async function finishLesson(page: Page) {
  const slider = time(page);
  await slider.fill((await slider.getAttribute("max"))!);
}

test("the shared shell identifies the simulator and follows the host theme", async ({
  page,
}) => {
  await page.goto("./?tool=simulator");
  const nav = page
    .getByRole("navigation")
    .filter({ has: page.getByRole("link", { name: simulator }) });
  const header = page.getByRole("banner");
  const link = nav.getByRole("link", { name: simulator });
  await expect(nav.getByRole("link")).toHaveText([
    "Plan Visualizer",
    query,
    simulator,
    "Third-party notices",
  ]);
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(header.getByRole("heading")).toHaveText(
    `DataFusion ${simulator}`,
  );
  await expect(header).toContainText("Powered by plan-simulator");
  await expect(
    header.getByRole("link", { name: "plan-simulator", exact: true }),
  ).toHaveAttribute("href", "https://github.com/NGA-TRAN/plan-simulator");
  await expect(
    header.getByRole("link", { name: "Bugs & features" }),
  ).toHaveAttribute(
    "href",
    "https://github.com/NGA-TRAN/plan-visualizer/issues/new?title=%5BPlan%20Simulator%5D%20",
  );
  if (simulatorRevision) {
    await expect(
      page.getByText(`Build ${simulatorRevision.slice(0, 7)}`, {
        exact: false,
      }),
    ).toBeVisible();
    for (const name of ["Simulator license", "Simulator notices"]) {
      const link = page.getByRole("link", { name });
      if (simulatorReview === "without-notices")
        await expect(link).toHaveCount(0);
      else {
        await expect(link).toBeVisible();
        const response = await page.request.get(
          (await link.getAttribute("href"))!,
        );
        expect(response.ok()).toBe(true);
        expect(response.headers()["content-type"]).toContain("text/plain");
        const text = await response.text();
        if (name === "Simulator license") {
          expect(text).toMatch(/Apache License\s+Version 2\.0/);
        } else {
          expect(text).toContain("Apache DataFusion");
          expect(text).toContain(
            `NGA-TRAN/plan-simulator/tree/${simulatorRevision}`,
          );
        }
      }
    }
  } else await expect(page.getByText(/Local build [a-f0-9]+/)).toBeVisible();
  await expect(picker(page)).toHaveValue("datasource-exec");
  await expect(
    page.getByRole("heading", { name: "Parallel file scans" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Plans" })).toHaveCount(0);
  for (const theme of ["light", "dark"]) {
    if (theme === "dark")
      await header.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(
      page.locator(`[data-theme="${theme}"] .operator-lesson`),
    ).toBeVisible();
    const red = await page.evaluate(
      (shade) => {
        const probe = document.createElement("span");
        probe.style.color = `var(--color-red-${shade})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      },
      theme === "light" ? 700 : 300,
    );
    for (const label of [header.getByRole("heading"), link]) {
      await expect(label).not.toHaveCSS("color", red);
      await expect(label.getByText("(Alpha)")).toHaveCSS("color", red);
    }
  }
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await nav.getByRole("link", { name: query }).press("Tab");
  await expect(link).toBeFocused();
  await expect(link.getByRole("tooltip")).toHaveText(simulator);
  await expect(link.getByRole("tooltip")).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`all basic operators step and finish on mobile in ${colorScheme} mode`, async ({
    page,
  }) => {
    const width = colorScheme === "light" ? 390 : 375;
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 844 });
    await page.goto("./");
    await page.getByRole("button", { name: "Toggle menu" }).click();
    await page.getByRole("link", { name: simulator }).click();
    await expect(
      page.getByRole("button", { name: "Close menu" }),
    ).not.toBeInViewport();
    const select = picker(page);
    await expect(select).toBeVisible();
    const ids = await select
      .locator("option")
      .evaluateAll((options) =>
        options.map((o) => (o as HTMLOptionElement).value),
      );
    // Verify the release catalog, including the removal of the two generic
    // extensions. The picker itself always uses the upstream catalog.
    expect(ids).toEqual([
      "datasource-exec",
      "filter-exec",
      "repartition-exec",
      "aggregate-exec",
      "projection-exec",
      "buffer-exec",
      "hash-join-exec",
      "sort-exec",
      "sort-preserving-merge-exec",
      "coalesce-partitions-exec",
      "local-limit-exec",
      "global-limit-exec",
    ]);
    for (const id of ids) {
      await select.selectOption(id);
      await expect(time(page)).toHaveValue("0");
      await expect(
        page.locator(`[data-theme="${colorScheme}"] .operator-lesson`),
        id,
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "How to read this" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Play", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Next event" }).click();
      await expect(time(page)).not.toHaveValue("0");
      await finishLesson(page);
      await expect(time(page), id).toHaveValue(
        (await time(page).getAttribute("max"))!,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        id,
      ).toBeLessThanOrEqual(width);
    }
    await page.reload();
    await expect(select).toHaveValue("datasource-exec");
    await expect(time(page)).toHaveValue("0");
  });
}

// Inspection marks first shipped with the Alpha 3 candidate.
if (simulatorRevision === "2ad8efbcdd586d43cc981c592f29f1ccd6b6a18a") {
  test("keyboard inspection returns to the batch and filter cues follow the playhead", async ({
    page,
  }) => {
    await page.goto("./?tool=simulator&view=basic");
    await picker(page).selectOption("local-limit-exec");
    const batch = page.locator("[data-flow-input]").first();
    await expect(batch.locator("[data-inspect-mark]")).toBeVisible();
    await batch.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(batch).toBeFocused();
    await picker(page).selectOption("filter-exec");
    const buffer = page.getByRole("button", {
      name: "Inspect P0 output buffer",
    });
    await expect(buffer).toHaveCount(0);
    await time(page).fill("5");
    await buffer.locator("[data-inspect-mark]").click();
    await expect(page.getByRole("dialog")).toContainText(
      "Filter output buffer",
    );
    await page.keyboard.press("Escape");
    await time(page).fill("7");
    await expect(buffer).toContainText("Ready to return");
    await time(page).press("Home");
    await expect(buffer).toHaveCount(0);
  });

  test.describe("touch inspection", () => {
    test.use({
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    test("in-memory scan exposes the filter buffer without hover", async ({
      page,
    }) => {
      await page.goto("./?tool=simulator&view=basic");
      await page.getByRole("button", { name: "In-memory scans" }).tap();
      await page.getByLabel("Filter after scan").check();
      await expect(page.locator(".inspect-hint")).toBeVisible();
      await time(page).fill("4.7");
      const buffer = page.getByRole("button", {
        name: "Inspect P0 filter buffer",
      });
      await expect(buffer.locator("[data-inspect-mark]")).toBeVisible();
      await buffer.tap();
      await expect(page.getByRole("dialog")).toContainText("921 rows");
    });
  });
}

test("Filter keeps the predicate, inspector and paused position across tool changes", async ({
  page,
}) => {
  await page.goto("./?tool=simulator");
  await picker(page).selectOption("filter-exec");
  await page.getByLabel("Compare amount").selectOption("IS NULL");
  await applySettings(page);
  await time(page).fill("2");
  await page
    .getByRole("link", { name: "Plan Visualizer", exact: true })
    .click();
  await page.getByRole("link", { name: simulator }).click();
  await expect(time(page)).toHaveValue("2");
  await expect(page.getByLabel("Compare amount")).toHaveValue("IS NULL");
  await page.getByRole("button", { name: "Inspect data" }).click();
  await expect(page.getByRole("dialog")).toContainText("IS NULL");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the lesson runtime supports partitioned TopK and ordered OFFSET", async ({
  page,
}) => {
  await page.goto("./?tool=simulator");
  const fetch = page.getByLabel("Fetch", { exact: true });
  await picker(page).selectOption("sort-exec");
  await page.getByLabel("Partitions", { exact: true }).selectOption("2");
  await fetch.selectOption("3");
  await applySettings(page);
  await expect(page.getByTestId("sort-buffer")).toHaveCount(2);
  await expect(page.getByTestId("sort-lesson")).toContainText("TopK");
  await finishLesson(page);
  await expect(page.getByTestId("sort-row-count")).toHaveText("5");

  await picker(page).selectOption("sort-preserving-merge-exec");
  await page.getByLabel("Skip", { exact: true }).selectOption("2");
  await fetch.selectOption("3");
  await applySettings(page);
  await expect(page.getByTestId("flow-operator")).toHaveCount(3);
  await finishLesson(page);
  await expect(page.getByTestId("merge-row-count")).toHaveText("5");
  await expect(page.getByTestId("limit-row-count")).toHaveText("3");
  await page.getByRole("button", { name: "Result rows" }).click();
  await expect(
    page.getByRole("dialog").locator("tbody td:first-child"),
  ).toHaveText(["3", "3", "4"]);
});

test("switching between Projection, Coalesce and Limits resets playback and results", async ({
  page,
}) => {
  await page.goto("./?tool=simulator");
  for (const [id, counter, rows] of [
    ["projection-exec", "projection-row-count", "8"],
    ["coalesce-partitions-exec", "coalesce-row-count", "11"],
    ["local-limit-exec", "limit-row-count", "6"],
    ["global-limit-exec", "limit-row-count", "3"],
  ]) {
    await picker(page).selectOption(id);
    await expect(time(page)).toHaveValue("0");
    await finishLesson(page);
    await expect(page.getByTestId(counter), id).toHaveText(rows);
  }
});

test("expansion, dialogs and Escape preserve the lesson and sidebar preference", async ({
  page,
}) => {
  await page.goto("./?tool=simulator");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.getByRole("button", { name: "Next event" }).click();
  const position = await time(page).inputValue();
  expect(position).not.toBe("0");
  const expand = page.getByRole("button", { name: "Expand workspace" });
  await expand.click();
  await expect(page.getByRole("banner")).toHaveCount(0);
  await expect(page.getByRole("link", { name: simulator })).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Scan examples" }),
  ).toBeVisible();
  await expect(time(page)).toHaveValue(position);
  await page.getByRole("button", { name: "How to read this" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Restore workspace" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Expand sidebar" }),
  ).toBeVisible();
  await expect(time(page)).toHaveValue(position);
});

test("shared plan priority, query results and paused lessons survive navigation", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/SimulatorPanel-|\/simulator\/|\/datafusion\//.test(r.url()))
      requests.push(r.url());
  });
  const plan = "DataSourceExec: partitions=1";
  await page.goto(
    "./?tool=simulator#plan=v1." + gzipSync(plan).toString("base64url"),
  );
  const input = page.locator("#plan-input");
  await expect(input).toHaveValue(plan);
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
  await input.fill("Unsaved visualizer edits");
  await page.getByRole("link", { name: query }).click();
  const sql = page.getByLabel("SQL draft");
  await sql.fill("SELECT 42 AS answer");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results).toContainText("42");
  expect(requests).toEqual([]);
  await page.getByRole("link", { name: simulator }).click();
  await picker(page).selectOption("hash-join-exec");
  await page
    .getByRole("combobox", { name: "Playback speed" })
    .selectOption("2");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(time(page)).not.toHaveValue("0");
  await page.goBack();
  await expect(sql).toHaveValue("SELECT 42 AS answer");
  await expect(results).toContainText("42");
  const position = await page.getByLabel("Simulation time").inputValue();
  await page.goBack();
  await expect(input).toHaveValue("Unsaved visualizer edits");
  await page.goForward();
  await page.goForward();
  await expect(picker(page)).toHaveValue("hash-join-exec");
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await expect(time(page)).toHaveValue(position);
  await expect(
    page.getByRole("combobox", { name: "Playback speed" }),
  ).toHaveValue("2");
});

test("retrying a failed adapter doesn't reload the host or lose edits", async ({
  page,
  context,
}) => {
  const failedAsset = simulatorRevision
    ? "**/assets/SimulatorPanel-*.js*"
    : "**/build/simulator/lessons.js*";
  await context.route(failedAsset, (route) => route.abort(), {
    times: 1,
  });
  await page.goto("./");
  if (simulatorRevision)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const input = page.locator("#plan-input");
  await input.fill("Keep me");
  await page.getByRole("link", { name: simulator }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Plan Simulator is unavailable",
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(picker(page)).toBeVisible();
  await page
    .getByRole("link", { name: "Plan Visualizer", exact: true })
    .click();
  await expect(input).toHaveValue("Keep me");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

for (const file of ["plan_sim_datafusion.js", "plan_sim_datafusion_bg.wasm"]) {
  test(`retry recovers a failed ${file} without reloading the lesson or host`, async ({
    page,
  }) => {
    const attempts: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith(`/datafusion/${file}`)) attempts.push(url.href);
    });
    await page.route(`**/datafusion/${file}`, (route) => route.abort(), {
      times: 1,
    });
    await page.goto("./?tool=simulator");
    const start = await page.evaluate(() => performance.timeOrigin);
    await picker(page).selectOption("hash-join-exec");
    await expect(
      page.getByText("Could not load DataFusion.", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(picker(page)).toHaveValue("hash-join-exec");
    await page.getByRole("button", { name: "Next event" }).click();
    await expect(time(page)).not.toHaveValue("0");
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).not.toBe(attempts[0]);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(start);
  });
}

test("Scan needs no engine and Hash Join loads only the lesson runtime", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  const bindings: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/datafusion/"))
      bindings.push(response.headers()["content-type"] ?? "");
  });
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/query-engine\/|QueryPanel-|\/datafusion\//.test(path))
      requests.push(path);
  });
  await page.goto("./?tool=simulator");
  await expect(time(page)).toHaveValue("0");
  expect(requests).toEqual([]);
  await picker(page).selectOption("hash-join-exec");
  await page.getByRole("button", { name: "Next event" }).click();
  await expect(time(page)).not.toHaveValue("0");
  // Already loaded lessons can share the initialized runtime in this tab.
  await context.setOffline(true);
  await picker(page).selectOption("sort-exec");
  await expect(time(page)).toHaveValue("0");
  await page.getByRole("button", { name: "Next event" }).click();
  await expect(time(page)).not.toHaveValue("0");
  expect(requests.map((path) => path.split("/").pop())).toEqual([
    "plan_sim_datafusion.js",
    "plan_sim_datafusion_bg.wasm",
  ]);
  if (simulatorRevision) {
    if (!simulatorReview) {
      const digest = process.env.SIMULATOR_TEST_DIGEST;
      expect(digest).toMatch(/^[a-f0-9]{64}$/);
      for (const path of requests)
        expect(path).toContain(`/simulator/${digest}/datafusion/`);
      expect(bindings).toEqual([
        expect.stringMatching(/javascript/),
        expect.stringMatching(/^application\/wasm/),
      ]);
    }
    for (const path of requests)
      expect(path).toMatch(
        /^\/plan-visualizer\/simulator\/[0-9a-f]{64}\/datafusion\//,
      );
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const req of await cache.keys()) urls.push(req.url);
      }
      return urls.filter((url) =>
        /SimulatorPanel-|\/simulator\/|\/datafusion\//.test(url),
      );
    });
    expect(cached).toEqual([]);
  }
});

test("offline Simulator entry can return to the cached Visualizer", async ({
  page,
  context,
}) => {
  test.skip(!simulatorRevision, "Requires the Pages service worker");
  await page.goto("./");
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  await context.setOffline(true);
  await page.goto("./?tool=simulator");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await page
    .getByRole("link", { name: "Plan Visualizer", exact: true })
    .click();
  await expect(page.locator("#plan-input")).toBeVisible();
});
