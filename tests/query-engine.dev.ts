import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { alpha, customReview, digest, release } from "./query-mode";

const sql = "SELECT id, amount FROM orders WHERE id = 101";
const initialDraft = customReview
  ? "SELECT id, amount FROM orders"
  : /INNER JOIN users/;
const title = "Query Engine (Alpha)";
const runtime = `query-engine/${alpha ? `${digest}/` : ""}`;
const sortedSettings = (threshold: string) =>
  customReview
    ? `${threshold}\nrepartition_file_scans = false\npreserve_file_partitions = 4`
    : threshold;
const restoreLabel = customReview
  ? "Restore recommended settings"
  : "Restore sample settings";

// Exercise browser downloads instead of a native OS file picker.
function useDownloads() {
  for (const method of [
    "showSaveFilePicker",
    "showOpenFilePicker",
    "showDirectoryPicker",
  ]) {
    Reflect.deleteProperty(window, method);
  }
}

async function exportScene(page: Page) {
  await page
    .locator(".excalidraw:visible")
    .getByTestId("main-menu-trigger")
    .click();
  await page.getByText("Save to...", { exact: true }).click();
  const downloaded = page.waitForEvent("download", { timeout: 10000 });
  await page.getByRole("button", { name: "Save to file", exact: true }).click();
  const scene = readFileSync(await (await downloaded).path(), "utf8");
  await page.keyboard.press("Escape");
  return scene;
}

test("compact diagram menu can save measured plans on short laptop screens", async ({
  page,
}) => {
  await page.addInitScript(useDownloads);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("./?tool=query");
  await page.getByLabel("SQL draft").fill(sql);
  await page.getByRole("button", { name: "Explain Analyze" }).click();
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await expect(
    page.locator(".excalidraw:visible canvas").first(),
  ).toBeVisible();
  for (const height of [720, 768]) {
    await page.setViewportSize({ width: 1280, height });
    const scene = await exportScene(page);
    expect(scene).toContain("FilterExec");
    expect(scene).toContain("DataSourceExec");
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`only (Alpha) is red in ${colorScheme} Query Engine labels`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("./?tool=query");
    const link = page.getByRole("link", { name: title, exact: true });
    const heading = page.getByRole("heading", {
      level: 1,
      name: `DataFusion ${title}`,
      exact: true,
    });
    await expect(heading).toBeVisible();

    // Resolve Tailwind's red token in the browser's computed color format.
    const red = await page.evaluate(
      (shade) => {
        const probe = document.createElement("span");
        probe.style.color = `var(--color-red-${shade})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      },
      colorScheme === "light" ? 700 : 300,
    );

    async function expectLabel(label: Locator, text = title) {
      await expect(label).toHaveText(text);
      await expect(label).not.toHaveCSS("color", red);
      const suffix = label.getByText("(Alpha)", { exact: true });
      await expect(suffix).toBeInViewport();
      await expect(suffix).toHaveCSS("color", red);
    }

    await expectLabel(link);
    await expectLabel(heading, `DataFusion ${title}`);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(link).toHaveAccessibleName(title);
    await link.hover();
    await expectLabel(link.getByRole("tooltip"));
  });
}

test("the shared header follows the active tool, not the contents of the editor", async ({
  page,
}) => {
  const header = page.getByRole("banner");
  const issue = header.getByRole("link", { name: "Bugs & features" });
  async function checkHeader(tool: string, pkg: string) {
    const name = tool === "Query Engine" ? title : tool;
    await expect(header.getByRole("heading", { level: 1 })).toHaveText(
      `DataFusion ${name}`,
    );
    await expect(
      header.getByRole("link", { name: pkg, exact: true }),
    ).toHaveAttribute("href", `https://www.npmjs.com/package/${pkg}`);
    await expect(header.getByRole("link")).toHaveCount(2);
    const url = new URL((await issue.getAttribute("href"))!);
    expect(url.origin + url.pathname).toBe(
      "https://github.com/NGA-TRAN/plan-visualizer/issues/new",
    );
    expect([...url.searchParams]).toEqual([["title", `[${tool}] `]]);
  }

  await page.goto("./");
  await checkHeader("Plan Visualizer", "plan-viz");
  await page.locator("#plan-input").fill("unsaved plan");
  await page.getByRole("link", { name: "Open Query Engine" }).click();
  await expect(
    page.getByText("Apache DataFusion 56 · Runs locally in your browser"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toHaveCount(0);
  await checkHeader("Query Engine", "plan-query-engine");
  await page.getByLabel("SQL draft").fill("SELECT 42 AS answer");
  const expand = header.getByRole("button", { name: "Expand workspace" });
  await expand.click();
  await expect(header).toBeHidden();
  await expect(page.getByLabel("SQL draft")).toHaveValue("SELECT 42 AS answer");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await page.getByRole("button", { name: "Restore workspace" }).click();
  await expect(expand).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Back to query" }),
  ).toBeVisible();
  await checkHeader("Query Engine", "plan-query-engine");
  await page
    .getByRole("link", { name: "Plan Visualizer", exact: true })
    .click();
  await checkHeader("Plan Visualizer", "plan-viz");
  await expect(page.locator("#plan-input")).toHaveValue("unsaved plan");
  await page.getByRole("link", { name: title }).click();
  // With the sidebar open, the header reaches 64rem and 72rem at 1280
  // and 1408px. Check both sides of the layout and title-size changes.
  for (const width of [
    1408, 1407, 1280, 1279, 1152, 1024, 1023, 896, 768, 384, 383, 375, 320,
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(header.getByRole("heading")).toHaveAccessibleName(
      `DataFusion ${title}`,
    );
    await expect(header.getByText("(Alpha)", { exact: true })).toBeInViewport();
    await expect
      .poll(
        () =>
          header.evaluate((el) => {
            const problems = [...el.querySelectorAll("h1, a")]
              .filter(
                (item) =>
                  item.getBoundingClientRect().height >
                  parseFloat(getComputedStyle(item).lineHeight) + 1,
              )
              .map((item) => item.textContent);
            if (
              el.scrollWidth > el.clientWidth ||
              el.scrollHeight > el.clientHeight
            )
              problems.push("header overflow");
            return problems;
          }),
        { message: `Header should fit at ${width}px` },
      )
      .toEqual([]);
  }
});

test("a real query and diagram retain both drafts and the shared scene", async ({
  page,
  baseURL,
}) => {
  const plan = "DataSourceExec: partitions=1, projection=[city]";
  const hash = "#plan=v1." + gzipSync(plan).toString("base64url");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.addInitScript(useDownloads);
  await page.goto("./" + hash);
  await expect(page).toHaveTitle("Plan Visualizer");
  const input = page.locator("#plan-input");
  await expect(input).toHaveValue(plan);
  const canvas = page.locator(".excalidraw canvas").first();
  await expect(canvas).toBeVisible();
  await page
    .locator("label")
    .filter({ has: page.getByTestId("toolbar-text") })
    .click();
  await page
    .locator("canvas.interactive")
    .click({ position: { x: 320, y: 180 } });
  await page.locator(".excalidraw-wysiwyg").fill("unsaved diagram annotation");
  await page.keyboard.press("Escape");
  await input.fill("unsaved visualizer input");
  expect(requests.some((url) => url.includes("QueryPanel"))).toBe(false);
  expect(requests.filter((url) => url.includes("/query-engine/"))).toEqual([]);

  await page.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(baseURL + "?tool=query");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const draft = page.getByRole("textbox", { name: "SQL draft" });
  await expect(draft).toHaveValue(initialDraft);
  expect(page.workers()).toHaveLength(0);
  expect(requests.filter((url) => url.includes("/query-engine/"))).toHaveLength(
    1,
  );
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results).toHaveCount(0);
  await draft.fill(sql);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(results.getByRole("cell")).toHaveText(["101", "40"]);
  expect(
    requests
      .filter((url) => url.includes("/query-engine/"))
      .map((url) => url.replace(/\?import$/, "")),
  ).toEqual(
    [
      "index.js",
      "worker.js",
      "plan_query_engine.js",
      "plan_query_engine_bg.wasm",
    ].map((file) => `${baseURL}${runtime}${file}`),
  );
  await draft.fill("SELECT 42");
  await expect(page.getByText(/Previous/)).toBeVisible();
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await expect(
    page.locator(".excalidraw:visible canvas").first(),
  ).toBeVisible();
  await expect(page.locator("pre:visible")).toContainText(/FilterExec:.*101/);
  await expect(page).toHaveURL(baseURL + "?tool=query&view=plan");
  await page.getByRole("button", { name: "Back to query" }).click();
  await expect(draft).toHaveValue("SELECT 42");
  await expect(results.getByRole("cell")).toHaveText(["101", "40"]);
  await page.goForward();
  await expect(
    page.getByRole("button", { name: "Back to query" }),
  ).toBeVisible();
  await page.goBack();
  await expect(draft).toHaveValue("SELECT 42");
  await page.goBack();
  await expect(input).toHaveValue("unsaved visualizer input");
  await expect(canvas).toBeVisible();
  const scene = await exportScene(page);
  expect(scene).toContain("unsaved diagram annotation");
  expect(scene).not.toContain("FilterExec");
});

test("catalog, bounded preview, Explain and measured join diagrams use real SQL", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.planVizDrawnText = [];
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (job, options) {
      if (job?.request?.action) {
        const root = document.documentElement;
        root.dataset.queryCount = String(
          Number(root.dataset.queryCount ?? 0) + 1,
        );
      }
      send.call(
        this,
        job,
        Array.isArray(options) ? { transfer: options } : options,
      );
    };
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
      window.planVizDrawnText.push(text);
      if (width === undefined) draw.call(this, text, x, y);
      else draw.call(this, text, x, y, width);
    };
  });
  await page.goto("./?tool=query");
  const dataset = page.getByRole("combobox", { name: "Dataset" });
  await expect(dataset.getByRole("option").first()).toHaveText(
    customReview ? "Tiny shop · How operators work" : "Tiny shop",
  );
  await expect(dataset).toHaveValue("tiny-shop");
  await expect(page.getByLabel("Batch size")).toHaveValue("3");
  const schema = page.getByRole("complementary", { name: "Schema" });
  await expect(schema.getByText("8 rows · 1 partition")).toBeVisible();
  await expect(schema.getByText("4 rows · 1 partition")).toBeVisible();
  await expect(schema.locator("details[open]")).toHaveCount(0);
  const relationships = schema.getByText("Relationships (1)");
  const link = schema.getByText("orders.user_id → users.id");
  await expect(link).toBeHidden();
  await relationships.click();
  await expect(link).toBeVisible();
  await schema.getByText("orders", { exact: true }).click();
  await relationships.click();
  await expect(link).toBeHidden();
  await expect(
    schema.getByText("No sort order declared").first(),
  ).toBeVisible();
  const draft = page.getByRole("textbox", { name: "SQL draft" });
  const originalSql = await draft.inputValue();
  await expect(schema.getByRole("button", { name: /Insert/ })).toHaveCount(0);
  await schema.getByRole("list").getByText("amount", { exact: true }).click();
  await expect(draft).toHaveValue(originalSql);
  const batches = schema.getByText("3 batches · 3, 3, 2 rows");
  await expect(batches).toBeHidden();
  await schema.getByText("Partition details").first().click();
  await expect(batches).toBeVisible();
  await schema.getByText("Sample data", { exact: true }).first().click();
  await expect(schema.getByRole("cell", { name: "101" })).toBeVisible();
  await page.getByLabel("Sample query").selectOption("join-agg-sort");
  await page.getByLabel("Preview rows").fill("1");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results.getByRole("cell")).toHaveText(["pro", "5", "220"]);
  await expect(page.getByText(/2 rows · Preview truncated/)).toBeVisible();
  const summary = await page.getByText(/ms wall time/).boundingBox();
  const visualize = await page
    .getByRole("button", { name: "Visualize plan" })
    .boundingBox();
  expect(visualize!.y).toBeGreaterThan(summary!.y + summary!.height);
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Logical plan" }),
  ).toBeVisible();
  await expect(results).toHaveCount(0);
  const physical = page.locator("pre:visible").first();
  await expect(physical).toContainText("HashJoinExec");
  const topology = (text: string) =>
    text
      .trimEnd()
      .split("\n")
      .map((line) => line.split(", metrics=")[0].split(":")[0]);
  const explained = topology(await physical.innerText());
  await page.getByRole("button", { name: "Explain Analyze" }).click();
  await expect(physical).toContainText(
    /HashJoinExec.*metrics=\[.*output_rows=8\b/,
  );
  const measured = await physical.innerText();
  expect(topology(measured)).toEqual(explained);
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.planVizDrawnText.some((text) => /HashJoin/.test(text)),
      ),
    )
    .toBe(true);
  expect(await page.locator("pre:visible").innerText()).toBe(measured);
  await page
    .getByRole("radio", { name: "Labels + heatmap", exact: true })
    .check();
  await expect(page.getByRole("combobox", { name: "Metric" })).toHaveValue(
    "output_rows",
  );
  await page.getByRole("combobox", { name: "Color" }).selectOption("blue");
  await page.evaluate(() => {
    window.planVizDrawnText = [];
  });
  await page.getByRole("button", { name: "Redraw" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.planVizDrawnText.some((text) => /HashJoin/.test(text)),
      ),
    )
    .toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to query" }).click();
  expect(await physical.innerText()).toBe(measured);
  await expect(page.getByLabel("Preview rows")).toHaveValue("1");
  await expect(page.locator("html")).toHaveAttribute("data-query-count", "3");
});

test("Bike share runs separately from Tiny shop without external data", async ({
  page,
}) => {
  const assets: string[] = [];
  page.on("request", (request) => assets.push(request.url()));
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  const draft = page.getByLabel("SQL draft");
  const batch = page.getByLabel("Batch size");
  const preset = page.getByLabel("Sample query");
  await expect(dataset).toHaveValue("tiny-shop");
  await expect(preset).toHaveValue(customReview ? "scan" : "join-agg-sort");
  if (alpha) {
    // Keep the host notices distinct from the optional engine's notices.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(
      page.getByRole("link", { name: "Third-party notices", exact: true }),
    ).toHaveAttribute("href", /\/notices\.html$/);
    for (const [label, text] of [
      ["Engine license", "Version 2.0, January 2004"],
      ["Engine notices", "Third-party notices — Query Engine"],
    ]) {
      const link = page.getByRole("link", { name: label, exact: true });
      await expect(link).toBeVisible();
      const opened = page.waitForEvent("popup");
      await link.click();
      const documentPage = await opened;
      await documentPage.waitForLoadState();
      expect(await documentPage.evaluate(() => document.contentType)).toBe(
        "text/plain",
      );
      await expect(documentPage.locator("body")).toContainText(text);
      if (label === "Engine notices") {
        await expect(documentPage.locator("body")).toContainText(
          "Contributors: Nga Tran and Ben Bellick.",
        );
        await expect(documentPage.locator("body")).toContainText(
          "Apache DataFusion",
        );
      }
      await documentPage.close();
    }
  }
  await expect(batch).toHaveValue("3");
  await draft.fill(sql);
  const names = await dataset.locator("option").allTextContents();
  expect(names).toEqual(
    customReview
      ? [
          "Tiny shop · How operators work",
          "Medium shop · Parallel execution",
          "Bike share · Data layout and optimization",
        ]
      : ["Tiny shop", "Bike share"],
  );
  await dataset.selectOption("bike-share");
  await expect(batch).toHaveValue("1024");
  await expect(preset).toHaveValue("hourly-peak");
  const queries = await preset
    .locator("option:enabled")
    .evaluateAll((options) =>
      options.map((option) => option.getAttribute("value")),
    );
  expect(queries).toEqual([
    "hourly-peak",
    "hourly-peak-join",
    "neighborhood-passes",
    "station-activity",
    "long-mornings",
  ]);
  for (const id of queries) {
    await preset.selectOption(id);
    const query = await draft.inputValue();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.getByText(/Previous/)).toHaveCount(0);
    const results = page.getByRole("table", { name: "Query results" });
    await expect(results.getByRole("cell").first()).toBeVisible();
    if ((await preset.inputValue()) === "long-mornings") {
      await expect(results.getByRole("cell")).toHaveText(["1382", "118163"]);
    }
    if (/\bjoin\b/i.test(query)) {
      await page.getByRole("button", { name: "Visualize plan" }).click();
      await expect(
        page.locator(".excalidraw:visible canvas").first(),
      ).toBeVisible();
      await expect(page.locator("pre:visible")).toContainText(/JoinExec/);
      await page.getByRole("button", { name: "Back to query" }).click();
      await expect(draft).toHaveValue(query);
    }
  }
  await dataset.selectOption("tiny-shop");
  await expect(draft).toHaveValue(sql);
  await expect(batch).toHaveValue("3");
  await expect(page.getByRole("table", { name: "Query results" })).toHaveCount(
    0,
  );
  // Vite imports the Visualizer's existing sample SQL separately. The
  // teaching package must not load any benchmark or sidecar data.
  const paths = assets.map((url) => new URL(url).pathname);
  expect(
    paths.filter((path) =>
      /\/query-engine\/.*tpch|\.bin$|\.arrow$/i.test(path),
    ),
  ).toEqual([]);
});

test("changing dataset cancels a pending query and restores independent drafts", async ({
  page,
}) => {
  const gate = Promise.withResolvers<void>();
  await page.route(
    `**/${runtime}*.wasm`,
    async (route) => {
      await gate.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  const draft = page.getByLabel("SQL draft");
  const run = page.getByRole("button", { name: "Run", exact: true });
  await draft.fill(sql);
  const loading = page.waitForRequest(`**/${runtime}*.wasm`);
  await run.click();
  await loading;
  try {
    await dataset.selectOption("bike-share");
    await expect.poll(() => page.workers().length).toBe(0);
  } finally {
    gate.resolve();
  }
  await page.getByLabel("Sample query").selectOption("hourly-peak");
  await draft.fill("SELECT COUNT(*) FROM rides");
  await run.click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results.getByRole("cell")).toHaveText(["81920"]);
  await dataset.selectOption("tiny-shop");
  await expect(draft).toHaveValue(sql);
  await expect(results).toHaveCount(0);
  await expect(page.getByLabel("Target partitions")).toHaveValue("2");
  await dataset.selectOption("bike-share");
  await expect(draft).toHaveValue("SELECT COUNT(*) FROM rides");
  await expect(
    page.getByRole("radio", { name: "4 sorted station ranges" }),
  ).toBeChecked();
  await expect(page.getByLabel("Target partitions")).toHaveValue("4");
  await expect(results).toHaveCount(0);
});

test("Bike share exposes both layouts above the draft and lets users override a sample", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  const layout = page.getByRole("radiogroup", { name: "Data layout" });
  const mixed = layout.getByRole("radio", {
    name: "2 mixed-station partitions",
  });
  const ranges = layout.getByRole("radio", { name: "4 sorted station ranges" });
  const draft = page.getByLabel("SQL draft");
  const sample = page.getByLabel("Sample query");
  await expect(dataset).toHaveValue("tiny-shop");
  await expect(layout).toHaveCount(0);
  await dataset.selectOption("bike-share");
  await expect(sample).toHaveValue("hourly-peak");
  await expect(ranges).toBeChecked();
  await expect(page.getByLabel("Target partitions")).toHaveValue("4");
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(
    sortedSettings("subset_repartition_threshold = 0"),
  );
  const peakSql = await draft.inputValue();
  await mixed.check();
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(
    "subset_repartition_threshold = 0",
  );
  await expect(draft).toHaveValue(peakSql);
  await expect(sample).toHaveValue("hourly-peak");
  await expect(mixed).toBeChecked();
  await expect(layout).toHaveAccessibleDescription(
    /no declared partition key or sort order/i,
  );
  await expect(ranges).toBeInViewport();
  expect((await layout.boundingBox())!.y).toBeLessThan(
    (await draft.boundingBox())!.y,
  );
  const editor = page.getByRole("region", { name: "Query editor" });
  expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );

  await sample.selectOption("hourly-peak-join");
  await expect(ranges).toBeChecked();
  await expect(layout).toHaveAccessibleDescription(
    /sorted by station ID, then start hour/,
  );
  const sampleSql = await draft.inputValue();
  await mixed.check();
  await expect(draft).toHaveValue(sampleSql);
  await expect(sample).toHaveValue("hourly-peak-join");
  const restore = page.getByRole("button", { name: restoreLabel });
  await expect(restore).toHaveCount(customReview ? 0 : 1);
  await expect(page.getByLabel("Target partitions")).toHaveValue("4");
  await expect(
    page.getByText(/DataFusion optimizer.*1 override/),
  ).toBeVisible();
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(
    "hash_join_single_partition_threshold = 0",
  );
  await page.getByText("Supported settings", { exact: true }).click();
  await expect(
    page.getByText("hash_join_single_partition_threshold = 4194304", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );

  await draft.fill("SELECT * FROM rides");
  await expect(restore).toHaveCount(0);
  await mixed.press("ArrowRight");
  await expect(ranges).toBeChecked();
  await expect(draft).toHaveValue("SELECT * FROM rides");
  await dataset.selectOption("tiny-shop");
  await expect(layout).toHaveCount(0);
});

test("Bike share sample settings depend on the selected sample, not the previous draft", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  const sample = page.getByLabel("Sample query");
  const mixed = page.getByRole("radio", { name: "2 mixed-station partitions" });
  const ranges = page.getByRole("radio", { name: "4 sorted station ranges" });
  const target = page.getByLabel("Target partitions");
  const restore = page.getByRole("button", { name: restoreLabel });
  const settings = page.getByLabel("Optimizer settings");
  const joinOverride = sortedSettings(
    "hash_join_single_partition_threshold = 0",
  );
  const peakOverride = sortedSettings("subset_repartition_threshold = 0");
  const count = customReview ? "3 overrides" : "1 override";
  const draft = page.getByLabel("SQL draft");
  const summary = page.getByText(/DataFusion optimizer/);
  await expect(settings).toBeVisible();
  await page.getByLabel("Batch size").fill("256");
  await page.getByLabel("Preview rows").fill("12");
  await expect(restore).toHaveCount(0);
  await expect(ranges).toBeChecked();
  await target.fill("8");
  await settings.fill("subset_repartition_threshold = 7");
  await sample.selectOption("station-activity");
  await expect(mixed).toBeChecked();
  if (customReview) {
    await expect(target).toHaveValue("8");
    await expect(settings).toHaveValue("subset_repartition_threshold = 7");
    await restore.click();
  }
  await expect(target).toHaveValue("2");
  await expect(settings).toHaveValue("");
  await expect(restore).toHaveCount(0);

  await target.fill("6");
  await restore.click();
  await expect(target).toHaveValue("2");
  await sample.selectOption("hourly-peak");
  await expect(ranges).toBeChecked();
  await expect(target).toHaveValue("4");
  await expect(summary).toContainText(count);
  await expect(settings).toHaveValue(peakOverride);
  await page.getByRole("button", { name: "DataFusion defaults" }).click();
  await expect(settings).toHaveValue("");
  await restore.click();
  await expect(settings).toHaveValue(peakOverride);
  await sample.selectOption("hourly-peak-join");
  const sampleSql = await draft.inputValue();
  await expect(settings).toBeVisible();
  await expect(settings).toHaveValue(joinOverride);
  await expect(summary).toContainText(count);
  await settings.fill(`  datafusion.optimizer.${joinOverride} \n`);
  await expect(restore).toHaveCount(0);
  await settings.fill(`${joinOverride}\nsubset_repartition_threshold = 3`);
  await expect(summary).toContainText(
    customReview ? "4 overrides" : "2 overrides",
  );
  await expect(restore).toBeVisible();
  await summary.click();
  await expect(settings).toBeHidden();
  await mixed.check();
  if (customReview)
    await expect(settings).toHaveValue(
      `${joinOverride}\nsubset_repartition_threshold = 3`,
    );
  await target.fill("3");
  await restore.click();
  await expect(restore).toHaveCount(0);
  if (customReview) {
    await expect(mixed).toBeChecked();
    await expect(settings).toHaveValue(
      "hash_join_single_partition_threshold = 0",
    );
    await ranges.check();
  }
  await expect(ranges).toBeChecked();
  await expect(target).toHaveValue("4");
  await expect(settings).toBeVisible();
  await expect(settings).toHaveValue(joinOverride);
  await expect(summary).toContainText(count);
  await expect(page.getByLabel("Batch size")).toHaveValue("256");
  await expect(page.getByLabel("Preview rows")).toHaveValue("12");
  await expect(draft).toHaveValue(sampleSql);
  await settings.fill("");
  await expect(settings).toBeFocused();
  await expect(summary).toContainText("defaults");
  await draft.fill("SELECT COUNT(*) FROM rides");
  await sample.selectOption("long-mornings");
  await expect(mixed).toBeChecked();
  await expect(target).toHaveValue("2");
  await expect(page.getByText(/DataFusion optimizer.*defaults/)).toBeVisible();
});

test("optimizer text validates each line before running and preserves the draft", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  await dataset.selectOption("bike-share");
  const editor = page.getByLabel("Optimizer settings");
  const run = page.getByRole("button", { name: "Run", exact: true });
  const error = page.getByRole("alert");
  for (const [line, message] of [
    ["subset_repartition_threshold", "Expected one name = value"],
    ["unknown_flag = 2", "Unsupported setting"],
    ["datafusion.optimizer.preserve_file_partitions = 3", "Duplicate setting"],
    ["enable_round_robin_repartition = 1", "must be true or false"],
    ["subset_repartition_threshold = 1.5", "must be a whole number"],
    [
      "hash_join_single_partition_threshold_rows = -1",
      "must be a whole number",
    ],
    ["subset_repartition_threshold = 4294967296", "must be a whole number"],
  ]) {
    await editor.fill(`preserve_file_partitions = 0\n\n${line}`);
    await expect(error).toContainText("Line 3:");
    await expect(error).toContainText(message);
    await expect(editor).toHaveAttribute("aria-invalid", "true");
    await expect(run).toBeDisabled();
  }
  for (const name of ["Explain", "Explain Analyze"]) {
    await expect(
      page.getByRole("button", { name, exact: true }),
    ).toBeDisabled();
  }
  await editor.press("Control+Enter");
  await page.getByLabel("SQL draft").press("Control+Enter");
  await expect(page.getByRole("table", { name: "Query results" })).toHaveCount(
    0,
  );
  await dataset.selectOption("tiny-shop");
  await expect(run).toBeEnabled();
  await expect(editor).toBeHidden();
  await dataset.selectOption("bike-share");
  await expect(error).toContainText("Line 3:");
  await expect(editor).toHaveValue(/4294967296/);
  await page.getByRole("button", { name: "DataFusion defaults" }).click();
  await expect(editor).toHaveValue("");
  await expect(error).toHaveCount(0);
  await expect(run).toBeEnabled();
});

test("the optimizer reference and editor follow the loaded engine's catalog", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  await expect(dataset).toHaveValue("tiny-shop");
  type Setting = {
    name: string;
    key: string;
    description: string;
    type: "boolean" | "integer";
    default: number | boolean;
    constraints: { min?: number; max?: number };
  };
  const catalog: Setting[] | undefined = await page.evaluate(
    async (url) => (await import(url)).listOptimizerSettings?.(),
    new URL(`${runtime}index.js`, page.url()).href,
  );
  const editor = page.getByLabel("Optimizer settings");
  if (!catalog) {
    expect(
      release,
      "The pinned engine must export listOptimizerSettings",
    ).toBeUndefined();
    await expect(editor).toHaveCount(0);
    await dataset.selectOption("bike-share");
  } else {
    await page.getByText(/DataFusion optimizer/).click();
  }
  await page.getByText("Supported settings", { exact: true }).click();
  const list = page.getByRole("list", { name: "Supported settings" });
  await expect(list.getByRole("listitem")).toHaveCount(catalog?.length ?? 5);
  if (!catalog) {
    await editor.fill("prefer_hash_join = false");
    await expect(page.getByRole("alert")).toContainText("Unsupported setting");
    return;
  }

  expect(new Set(catalog.map((s) => s.name)).size).toBe(35);
  expect(catalog.filter((s) => s.type === "boolean")).toHaveLength(27);
  expect(catalog.filter((s) => s.type === "integer")).toHaveLength(8);
  await expect(list.locator("code")).toHaveText(
    catalog.map((s) => `${s.name} = ${s.default}`),
  );
  await expect(list.locator("p")).toHaveText(catalog.map((s) => s.description));
  await expect(list.locator("span")).toHaveText(
    catalog.map((s) =>
      s.type === "boolean"
        ? "boolean"
        : `integer · ${s.constraints.min} to ${s.constraints.max}`,
    ),
  );
  const filter = page.getByRole("searchbox", { name: /Filter settings/ });
  await filter.fill("datafusion.optimizer.prefer_hash_join");
  await expect(list.locator("code")).toHaveText(["prefer_hash_join = true"]);
  await page.getByText("Supported settings", { exact: true }).click();
  const run = page.getByRole("button", { name: "Run", exact: true });
  for (const s of catalog) {
    expect(s.key).toBe(`datafusion.optimizer.${s.name}`);
    expect(s.description.trim()).not.toBe("");
    expect(typeof s.default).toBe(s.type === "boolean" ? "boolean" : "number");
    if (s.type === "boolean") {
      expect(s.constraints).toEqual({});
    } else {
      const max =
        s.name === "max_passes"
          ? 64
          : s.name === "default_filter_selectivity"
            ? 100
            : 4294967295;
      expect(s.constraints).toEqual({ min: 0, max });
      for (const value of [0, max]) {
        await editor.fill(`${s.key} = ${value}`);
        await expect(run).toBeEnabled();
      }
    }
    for (const value of s.type === "boolean"
      ? ["1"]
      : ["-1", "0.5", String(Number(s.constraints.max) + 1)]) {
      await editor.fill(`${s.name} = ${value}`);
      await expect(page.getByRole("alert")).toContainText(s.name);
      await expect(run).toBeDisabled();
    }
  }
  expect(page.workers()).toHaveLength(0);
  // Ask DataFusion for effective values, not just the host's request echo.
  await page
    .getByLabel("SQL draft")
    .fill(
      "SELECT name, value FROM information_schema.df_settings WHERE name LIKE 'datafusion.optimizer.%'",
    );
  await page.getByLabel("Preview rows").fill("100");
  const rows = page
    .getByRole("table", { name: "Query results" })
    .locator("tbody tr");
  for (const override of [false, true]) {
    const entries = catalog.map((s) => {
      // Keep optimizer passes enabled while exercising every override together.
      const changed =
        s.type === "boolean" ? !s.default : s.default === 1 ? 2 : 1;
      return [s.key, String(override ? changed : s.default)];
    });
    await editor.fill(
      override ? entries.map((pair) => pair.join(" = ")).join("\n") : "",
    );
    await run.click();
    await expect(
      page.getByRole("heading", { name: "Results", exact: true }),
    ).toBeVisible();
    await expect(rows.first()).toBeVisible();
    const values = await rows.evaluateAll((trs) =>
      Object.fromEntries(
        trs.map((tr) => Array.from(tr.children, (td) => td.textContent)),
      ),
    );
    expect(values).toMatchObject(Object.fromEntries(entries));
  }
});

test("Tiny shop joins honor optimizer overrides across all actions and dataset switches", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  const dataset = page.getByLabel("Dataset");
  await expect(dataset).toHaveValue("tiny-shop");
  const editor = page.getByLabel("Optimizer settings");
  if (!(await editor.count())) {
    expect(
      release,
      "Tiny shop must expose the pinned optimizer catalog",
    ).toBeUndefined();
    await expect(page.getByText(/DataFusion optimizer/)).toHaveCount(0);
    return;
  }
  await page.getByLabel("Sample query").selectOption("join-agg-sort");
  await page.getByLabel("Target partitions").fill("4");
  await page.getByText(/DataFusion optimizer/).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const physical = page.locator("pre:visible").first();
  for (const join of ["HashJoinExec", "SortMergeJoinExec"]) {
    if (join === "SortMergeJoinExec") {
      await editor.fill("default_filter_selectivity = 101");
      await expect(page.getByRole("alert")).toContainText("0 to 100");
      await expect(button("Run")).toBeDisabled();
      await editor.fill("prefer_hash_join = false");
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
    await button("Run").click();
    await expect(
      page.getByRole("table", { name: "Query results" }).getByRole("cell"),
    ).toHaveText(["pro", "5", "220", "free", "3", "55"]);
    await button("Visualize plan").click();
    await expect(physical).toContainText(join);
    await expect(
      page.locator(".excalidraw:visible canvas").first(),
    ).toBeVisible();
    await button("Back to query").click();
    await expect(editor).toHaveValue(
      join === "HashJoinExec" ? "" : "prefer_hash_join = false",
    );
    await button("Explain").click();
    await expect(
      page.getByRole("heading", { name: "Logical plan" }),
    ).toBeVisible();
    await expect(physical).toContainText(join);
    await button("Explain Analyze").click();
    await expect(physical).toContainText(
      new RegExp(`${join}.*metrics=\\[.*output_rows=8\\b`),
    );
  }
  await dataset.selectOption("bike-share");
  await page.getByLabel("Sample query").selectOption("hourly-peak-join");
  await expect(editor).toHaveValue(
    sortedSettings("hash_join_single_partition_threshold = 0"),
  );
  await dataset.selectOption("tiny-shop");
  await expect(editor).toBeVisible();
  await expect(editor).toHaveValue("prefer_hash_join = false");
  await expect(page.getByLabel("Target partitions")).toHaveValue("4");
  await page.reload();
  await expect(editor).toHaveValue("");
  await expect(page.getByLabel("Target partitions")).toHaveValue("2");
  expect(page.workers()).toHaveLength(0);
});

test("results and diagrams retain submitted layout and optimizer settings until the next run", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  await page.getByLabel("Sample query").selectOption("hourly-peak-join");
  const mixed = "Data layout: 2 mixed-station partitions";
  const ranges = "Data layout: 4 sorted station ranges";
  const output = page.getByRole("status").filter({ hasText: "Data layout:" });
  const override = "hash_join_single_partition_threshold = 0";
  await expect(
    page.getByRole("button", { name: "Run", exact: true }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(output).toContainText(ranges);
  await expect(output).toContainText(override);
  await page.getByRole("radio", { name: "2 mixed-station partitions" }).check();
  await page.getByRole("button", { name: "DataFusion defaults" }).click();
  await page.getByLabel("Target partitions").fill("2");
  await expect(output).toContainText("Previous");
  await expect(output).toContainText(ranges);
  await expect(output).toContainText("Target partitions: 4");
  await expect(output).toContainText(override);
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await expect(
    page.getByText(override, { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to query" }).click();
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(output).toContainText(mixed);
  await expect(output).toContainText("Optimizer: defaults");
  await page.getByRole("button", { name: restoreLabel }).click();
  await expect(output).toContainText("Previous");
  await expect(output).toContainText(mixed);
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await expect(
    page.getByRole("heading", { name: /Previous.*Physical plan/ }),
  ).toContainText(mixed);
  await expect(
    page
      .getByText("Optimizer: defaults", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to query" }).click();
  await page.getByRole("button", { name: "Explain Analyze" }).click();
  await expect(output).toContainText(customReview ? mixed : ranges);
  await expect(output).toContainText(override);
  await expect(output).not.toContainText("Previous");
});

test("catalog shows input partitions and per-partition order independent of target partitions", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  const schema = page.getByRole("complementary", { name: "Schema" });
  const layout = page.getByRole("radiogroup", { name: "Data layout" });
  await layout
    .getByRole("radio", { name: "2 mixed-station partitions" })
    .check();
  await expect(schema.getByText("81,920 rows · 2 partitions")).toBeVisible();
  await expect(schema.locator("details[open]")).toHaveCount(0);
  await schema.getByText("Relationships (3)").click();
  await expect(
    schema.getByText("rides.station_id → stations.id"),
  ).toBeVisible();
  await schema.getByText("rides", { exact: true }).click();
  await expect(
    schema.getByText("No partition key or sort order declared"),
  ).toBeVisible();
  await layout.getByRole("radio", { name: "4 sorted station ranges" }).check();
  await page.getByLabel("Target partitions").fill("8");
  await expect(schema.getByText("81,920 rows · 4 partitions")).toBeVisible();
  await expect(schema.getByText("24 rows · 4 partitions")).toBeVisible();
  await expect(
    schema.getByText("Range partitioned by station_id"),
  ).toBeVisible();
  await expect(
    schema.getByText("Sorted within each partition").first(),
  ).toBeVisible();
  await expect(
    schema.getByText("station_id ASC, start_hour ASC"),
  ).toBeVisible();
  const details = schema.getByRole("group", {
    name: "rides partition details",
  });
  await expect(details.getByText("23,405 rows")).toBeHidden();
  await details.getByText("Partition details").click();
  await expect(details.getByText("P0 · < 3")).toBeVisible();
  await expect(details.getByText("P1 · 3 to < 9")).toBeVisible();
  await expect(details.getByText("P2 · 9 to < 16")).toBeVisible();
  await expect(details.getByText("P3 · ≥ 16")).toBeVisible();
  await expect(details.getByText("23,405 rows")).toBeVisible();
  await expect(
    details.getByText("23 batches · 22 × 1,024 + 877 rows"),
  ).toBeVisible();
  await expect(
    details.getByText("21 batches · 20 × 1,024 + 2 rows"),
  ).toBeVisible();
  await schema.getByText("stations", { exact: true }).click();
  await expect(schema.getByText("Range partitioned by id")).toBeVisible();
  await expect(schema.getByText("id ASC", { exact: true })).toBeVisible();
  await layout
    .getByRole("radio", { name: "2 mixed-station partitions" })
    .check();
  await expect(schema.getByText("81,920 rows · 2 partitions")).toBeVisible();
  await expect(schema.getByText("24 rows · 1 partition")).toBeVisible();
  await expect(
    schema.getByText(/partitioned by|Sorted within|station_id ASC/i),
  ).toHaveCount(0);
  await expect(schema.getByText("40 batches · 40 × 1,024 rows")).toHaveCount(2);
});

test("range samples use declared order; changing settings or layout changes the real plan", async ({
  page,
}) => {
  await page.addInitScript(useDownloads);
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  await page.getByText("rides", { exact: true }).click();
  const layout = page.getByRole("radiogroup", { name: "Data layout" });
  const preset = page.getByLabel("Sample query");
  await expect(preset).toHaveAccessibleDescription(
    /data layout, target partitions and optimizer options/,
  );
  const explain = page.getByRole("button", { name: "Explain", exact: true });
  const plan = page.locator("pre:visible").first();
  for (const id of ["hourly-peak", "hourly-peak-join"]) {
    await preset.selectOption(id);
    await expect(
      layout.getByRole("radio", { name: "4 sorted station ranges" }),
    ).toBeChecked();
    await expect(page.getByLabel("Target partitions")).toHaveValue("4");
    await expect(
      page.getByText("station_id ASC, start_hour ASC", { exact: true }),
    ).toBeVisible();
    await explain.click();
    await expect(page.getByText(/Previous/)).toHaveCount(0);
    await expect(plan).toContainText(
      /SinglePartitioned.*start_hour.*group_clustering_mode=Full/,
    );
    await expect(plan).not.toContainText(/RepartitionExec|SortExec/);
    if (id.endsWith("join"))
      await expect(plan).toContainText("HashJoinExec: mode=Partitioned");
    // Each non-root operator in these plans sends four streams to its parent.
    const edgeCount = (await plan.innerText()).trim().split("\n").length - 1;
    await page.getByRole("button", { name: "Visualize plan" }).click();
    await expect(
      page.locator(".excalidraw:visible canvas").first(),
    ).toBeVisible();
    if (alpha) {
      // Validate the actual exported diagram: the plan text alone can't
      // detect a renderer drawing a single arrow for an in-memory scan.
      const { elements } = JSON.parse(await exportScene(page));
      const streams = new Map<string, number>();
      const labels: string[] = [];
      for (const element of elements) {
        if (element.type === "text" && !element.isDeleted)
          labels.push(element.text);
        if (element.type !== "arrow" || element.isDeleted) continue;
        const source = element.startBinding.elementId;
        streams.set(source, (streams.get(source) ?? 0) + 1);
      }
      expect([...streams.values()]).toEqual(Array(edgeCount).fill(4));
      const fullGroups = id.endsWith("join") ? 1 : 2;
      expect(
        labels.filter((t) => t === "AggregateExec - Pipeline"),
      ).toHaveLength(fullGroups);
      expect(
        labels.filter((t) => t === "group_clustering_mode=Full"),
      ).toHaveLength(fullGroups);
      if (id.endsWith("join"))
        expect(labels).toContain("group_clustering_mode=Partial([0])");
    }
    await page.getByRole("button", { name: "Back to query" }).click();
  }
  const settings = page.getByLabel("Optimizer settings");
  await settings.fill(
    sortedSettings(
      "datafusion.optimizer.hash_join_single_partition_threshold=0",
    ),
  );
  await expect(page.getByText(/Previous/)).toHaveCount(0);
  const lines = [
    "hash_join_single_partition_threshold = 0",
    "datafusion.optimizer.enable_round_robin_repartition=false",
    "subset_repartition_threshold = 5",
  ];
  await settings.fill(lines.join("\n"));
  await expect(page.getByText(/Previous/)).toBeVisible();
  await explain.click();
  await expect(plan).toContainText("RepartitionExec");
  const output = page.getByRole("status").filter({ hasText: "Data layout:" });
  await expect(output).toContainText("enable_round_robin_repartition = false");
  await settings.fill(lines.reverse().join("\n\n"));
  await expect(output).not.toContainText("Previous");
  await settings.fill("unknown_flag = 0");
  await expect(output).toContainText("Previous");
  await expect(output).toContainText("subset_repartition_threshold = 5");
  await page.getByRole("button", { name: "DataFusion defaults" }).click();
  await expect(settings).toHaveValue("");
  await explain.click();
  await expect(plan).toContainText("CollectLeft");
  await layout
    .getByRole("radio", { name: "2 mixed-station partitions" })
    .check();
  await expect(page.getByText(/Previous/)).toBeVisible();
  await explain.click();
  await expect(page.getByText(/Previous/)).toHaveCount(0);
  await expect(plan).toContainText("DataSourceExec: partitions=1,");
  await expect(plan).toContainText("DataSourceExec: partitions=4,");
  await expect(plan).toContainText("RepartitionExec");
});

test("failed initialization, invalid SQL and cancellation recover without stale results", async ({
  page,
}) => {
  await page.route(`**/${runtime}*.wasm`, (route) => route.abort(), {
    times: 1,
  });
  await page.goto("./?tool=query");
  const run = page.getByRole("button", { name: "Run", exact: true });
  const draft = page.getByRole("textbox", { name: "SQL draft" });
  await run.click();
  await expect(page.getByRole("alert")).toContainText(/initialize DataFusion/);
  await draft.fill(sql);
  await run.click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results.getByRole("cell")).toHaveText(["101", "40"]);
  await draft.fill("SELECT * FROM missing_table");
  await run.click();
  await expect(page.getByRole("alert")).toContainText(/missing_table/);
  await expect(page.getByText(/Previous/)).toBeVisible();
  await expect.poll(() => page.workers().length).toBe(1);
  const [warm] = page.workers();
  await draft.fill("SELECT SUM(value % 97) FROM generate_series(1, 10000000)");
  await run.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Query cancelled/)).toBeVisible();
  await expect.poll(() => page.workers().length).toBe(0);
  await draft.fill("SELECT COUNT(*) FROM users");
  await run.click();
  await expect(results.getByRole("cell")).toHaveText(["4"]);
  expect(page.workers()[0]).not.toBe(warm);
});

test("a missing local module can be retried without refreshing or starting SQL", async ({
  page,
}) => {
  const imports: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith(`/${runtime}index.js`)) {
      imports.push(request.url());
    }
  });
  await page.route(`**/${runtime}index.js*`, (route) => route.abort(), {
    times: 1,
  });
  await page.goto("./?tool=query");
  await expect(page.getByRole("alert")).toContainText(
    "Query Engine is unavailable",
  );
  await expect(page.getByRole("alert")).toContainText(/connection/i);
  await expect(page.getByRole("alert")).not.toContainText(/index\.js|https?:/);
  const originalPage = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("textbox", { name: "SQL draft" })).toHaveValue(
    initialDraft,
  );
  // Browsers can remember failed module imports for the life of the page.
  expect(new Set(imports).size).toBe(2);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalPage);
  expect(page.workers()).toHaveLength(0);
});

test("direct entry and refresh never invent a result", async ({ page }) => {
  await page.goto("./?tool=query");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("button", { name: "Visualize plan" }).click();
  await page.reload();
  await expect(page.getByText(/No query plan/)).toBeVisible();
  await expect(page.getByRole("table", { name: "Query results" })).toHaveCount(
    0,
  );
  expect(page.workers()).toHaveLength(0);
  await page.getByRole("button", { name: "Back to query" }).click();
  await expect(page.getByRole("textbox", { name: "SQL draft" })).toHaveValue(
    initialDraft,
  );
});

test("mobile dark mode restores the scrolled editor", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 640 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("./");
  await page.getByRole("button", { name: "Toggle menu" }).click();
  await page.getByRole("link", { name: title }).click();
  const header = page.getByRole("banner");
  await expect(header.getByRole("heading")).toHaveText(`DataFusion ${title}`);
  await expect(
    header.getByRole("link", { name: "plan-query-engine" }),
  ).toBeInViewport();
  await expect(
    header.getByRole("link", { name: "Bugs & features" }),
  ).toBeInViewport();
  expect(
    await header.evaluate((el) => el.scrollHeight <= el.clientHeight),
  ).toBe(true);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const editor = page.getByRole("region", { name: "Query editor" });
  const show = page.getByRole("button", { name: "Visualize plan" });
  await show.scrollIntoViewIfNeeded();
  const scroll = await editor.evaluate((element) => element.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await show.click();
  await expect(
    page.locator(".excalidraw.theme--dark canvas").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to query" }).click();
  await expect(editor).toBeVisible();
  expect(await editor.evaluate((element) => element.scrollTop)).toBe(scroll);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("an unavailable query panel does not break the visualizer", async ({
  page,
  context,
}) => {
  const attempts: string[] = [];
  // The service worker can take control between retries. Its fetches are
  // visible to context routes, but not to page routes.
  await context.route(
    alpha ? "**/QueryPanel-*.js*" : "**/QueryPanel.tsx*",
    (route) => {
      attempts.push(route.request().url());
      return attempts.length < 3 ? route.abort() : route.continue();
    },
  );
  await page.goto("./");
  if (alpha)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const originalPage = await page.evaluate(() => performance.timeOrigin);
  const input = page.locator("#plan-input");
  await input.fill("DataSourceExec: partitions=1");
  await page.getByRole("link", { name: title }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(/Query Engine is unavailable.*connection/i);
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await retry.click();
  await expect.poll(() => attempts.length).toBe(2);
  await expect(alert).toBeVisible();
  await page.getByRole("link", { name: "Plan Visualizer" }).click();
  await expect(input).toHaveValue("DataSourceExec: partitions=1");
  await expect(page.getByRole("button", { name: "Refresh now" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
  await input.fill("unsaved input");
  await page.getByRole("link", { name: title }).click();
  await retry.click();
  await expect(page.getByLabel("SQL draft")).toHaveValue(initialDraft);
  expect(new Set(attempts).size).toBe(3);
  expect(page.workers()).toHaveLength(0);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalPage);
  await page.getByRole("link", { name: "Plan Visualizer" }).click();
  await expect(input).toHaveValue("unsaved input");
  await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
});
