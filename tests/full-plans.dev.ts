import { expect, test, type Page } from "@playwright/test";
import type { Runtime } from "../src/features/query/queryApi";
import { digest } from "./query-mode";

const files: Record<string, string> = JSON.parse(
  process.env.FULL_PLANS_TEST_DATA!,
);
const evidence = (file: string) => files[file];
const lesson = JSON.parse(evidence("full-plans.manifest.json")).lessons[0];
const plans = "./?tool=simulator&view=plans";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const simulate = (page: Page) => button(page, "Simulate sample plan");
const heading = (page: Page) =>
  page.getByRole("heading", { name: "Peak hour counts", exact: true });
const mixed = "2 mixed-station partitions";
const ranges = "4 sorted station ranges";
const peakOverride = "subset_repartition_threshold = 0";
const compare = (page: Page) => button(page, "Compare plans by layout");
const pane = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const layout = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const step = (page: Page) =>
  page.getByRole("slider", { name: "Teaching step" });
const sql = (page: Page) => page.getByLabel("SQL draft");
const results = (page: Page) =>
  page.getByRole("table", { name: "Query results" });

// Both apps have identically labelled radio buttons. Wait for the selected
// lesson pane after React Router applies the controlled layout change.
async function selectLayout(page: Page, name: string) {
  await expect(heading(page)).toBeVisible();
  await layout(page, name).click();
  await expect(pane(page, name)).toBeVisible();
  await expect(layout(page, name)).toBeChecked();
}

test("published WASM reproduces both lesson plans and complete results without the Simulator or host editor", async ({
  page,
}) => {
  expect(digest).toBe(lesson.provenance.packageSha256);
  // A static same-origin page lets the published module start its own worker.
  // Use the engine's catalog SQL, not the lesson's SQL or a host draft.
  await page.goto("./notices.html");
  const url = new URL(`query-engine/${digest}/index.js`, page.url()).href;
  const { bike, runs } = await page.evaluate(async (url) => {
    const api: Runtime = await import(url);
    const bike = api
      .listDatasets()
      .find((item) => item.dataset.id === "bike-share")!;
    const preset = bike.presets.find((item) => item.id === "hourly-peak")!;
    const engine = api.createQueryEngine();
    const runs = [];
    try {
      for (const rangeLayout of [false, true]) {
        runs.push(
          await engine.execute({
            id: `peak-${rangeLayout}`,
            version: 1,
            action: "run",
            dataset: bike.dataset,
            sql: preset.sql,
            previewRows: 50,
            settings: {
              rangeLayout,
              targetPartitions: 4,
              batchSize: 1024,
              optimizer: { subset_repartition_threshold: 0 },
            },
          }),
        );
      }
    } finally {
      engine.dispose();
    }
    return { bike, runs };
  }, url);
  expect(bike.dataset).toEqual(lesson.dataset);
  const expected = JSON.parse(evidence(lesson.result));
  for (const run of runs) {
    expect(run.status, run.diagnostics.join("\n")).toBe("ok");
    expect(run.engineVersion).toBe(lesson.provenance.dataFusionVersion);
    expect(run.request.sql).toBe(lesson.sql.text);
    const ranged = run.request.settings.rangeLayout;
    const layout = lesson.layouts.find(
      (item: { rangeLayout: boolean }) => item.rangeLayout === ranged,
    );
    const rides = (ranged ? bike.rangeTables! : bike.tables).find(
      (table) => table.name === "rides",
    )!;
    expect(rides.rowCount).toBe(lesson.rideCount);
    expect(rides.partitions).toHaveLength(layout.sourcePartitions);
    for (const [i, { batchRows }] of rides.partitions.entries()) {
      expect(batchRows).toHaveLength(layout.sourceBatches[i]);
      expect(batchRows.at(-1)).toBe(layout.lastBatchRows[i]);
      expect(
        batchRows.slice(0, -1).every((size) => size === layout.sourceBatchRows),
      ).toBe(true);
    }
    expect(rides.range?.cuts).toEqual(layout.cuts);
    expect(rides.range?.key).toBe(layout.rangeKey);
    expect(rides.ordering?.scope).toEqual(layout.ordering?.scope);
    expect(
      rides.ordering?.keys.map((key) =>
        key.descending ? `-${key.name}` : key.name,
      ),
    ).toEqual(layout.ordering?.ascending);
    expect(run.physicalPlan).toContain(
      `partition_sizes=[${layout.scanBatches.join(", ")}]`,
    );
    expect(run.physicalPlan!.replace(/\n?$/, "\n")).toBe(
      evidence(layout.physicalPlan),
    );
    expect(run.result?.truncated).toBe(false);
    expect(run.result?.totalRows).toBe(22);
    expect(run.result?.fields).toEqual(expected.fields);
    expect(
      run.result?.rows.sort((a, b) => Number(a[0]) - Number(b[0])),
    ).toEqual(expected.rows);
  }
});

test("Query Plans only loads its own panel; routing never starts an engine", async ({
  page,
  context,
}) => {
  const paths: string[] = [];
  context.on("request", (request) =>
    paths.push(new URL(request.url()).pathname),
  );
  await page.goto(plans);
  await expect(heading(page)).toBeVisible();
  await expect(button(page, "Query Plans")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Back to query")).toHaveCount(0);
  await expect(layout(page, ranges)).toBeChecked();
  const revision = evidence("REVISION").trim();
  await expect(page.getByText(`Build ${revision.slice(0, 7)}`)).toBeVisible();
  await expect(page.getByLabel("Progress")).toContainText("81,920");
  await expect(page.getByLabel("Plan summary")).toContainText(
    "Streaming COUNT",
  );
  await button(page, "View SQL & plan").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(peakOverride);
  await expect(dialog).toContainText("SinglePartitioned");
  await page.keyboard.press("Escape");
  for (const [label, file, source] of [
    ["Query Plans license", "LICENSE.txt", "LICENSE"],
    ["Query Plans notices", "NOTICE.txt", "NOTICE"],
    ["Sample attribution", "SAMPLE_NOTICE.txt", "SAMPLE_NOTICE.txt"],
  ]) {
    const href = await page
      .getByRole("link", { name: label })
      .getAttribute("href");
    expect(href).toContain(`/full-plans/${revision}/${file}`);
    const response = await page.request.get(href!);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("text/plain");
    expect(await response.body()).toEqual(Buffer.from(evidence(source)));
  }
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  expect(
    paths.filter((p) =>
      /QueryPanel-|SimulatorPanel-|\/query-engine\/|\/simulator\//.test(p),
    ),
  ).toEqual([]);
  await button(page, "Switch to dark mode").click();
  await expect(page.locator(".fp-page")).toHaveCSS("color-scheme", "dark");
  await compare(page).click();
  await button(page, "Basic Operators").click();
  await expect(heading(page)).not.toBeVisible();
  await button(page, "Next event").click();
  const time = page.getByRole("slider", { name: "Simulation time" });
  const position = await time.inputValue();
  await button(page, "Query Plans").click();
  await page.goBack();
  await expect(time).toHaveValue(position);
  await page.goForward();
  await expect(button(page, "Single plan")).toBeVisible();
  await button(page, "Basic Operators").click();
  await expect(time).toHaveValue(position);
  await button(page, "Query Plans").click();
  await pane(page, mixed)
    .getByRole("button", { name: "Open in Query Engine" })
    .click();
  await expect(sql(page)).toHaveValue(lesson.sql.text);
  await expect(
    page.getByRole("radio", { name: "2 mixed-station partitions" }),
  ).toBeChecked();
  await expect(heading(page)).not.toBeVisible();
  await button(page, "Back to Simulator").click();
  await button(page, "Single plan").click();
  await expect(layout(page, ranges)).toBeChecked();
  expect(
    paths.filter((p) =>
      /\/worker\.js|\/datafusion\/|plan_query_engine_bg/.test(p),
    ),
  ).toEqual([]);
});

test("Alpha 2 in-memory scan and immediate aggregate settings use the same host as Query Plans", async ({
  page,
}) => {
  await page.goto("./?tool=simulator&view=basic");
  await button(page, "In-memory scans").click();
  const scan = page.getByTestId("memory-scan");
  await expect(scan).toContainText("partition_sizes=[4, 4, 4, 4]");
  await expect(
    scan.getByRole("region", { name: "Input data" }).locator("strong"),
  ).toHaveCount(2);
  await expect(
    scan.getByRole("region", { name: "Physical plan" }).locator("strong"),
  ).toHaveCount(4);
  await button(page, "Next event").click();
  await button(page, "Next event").click();
  await expect(scan.locator('[data-stage="output"]')).toHaveCount(4);
  await page
    .getByRole("combobox", { name: "Basic operators" })
    .selectOption("aggregate-exec");
  const fn = page.getByLabel("Function", { exact: true });
  for (const name of ["COUNT", "MAX"]) {
    await button(page, "Next event").click();
    await fn.selectOption(name);
    await expect(page.getByLabel("Simulation time")).toHaveValue("0");
    await expect(page.getByTestId("aggregate-unordered")).toContainText(name);
  }
  await button(page, "Query Plans").click();
  await expect(button(page, "Plan tree")).toBeVisible();
  await button(page, "Basic Operators").click();
  await expect(fn).toHaveValue("MAX");
});

test("both live plan trees keep independent selections across a layout-specific Query Engine trip", async ({
  page,
}) => {
  await page.goto(plans);
  await compare(page).click();
  const left = pane(page, mixed);
  const right = pane(page, ranges);
  const trees = page.getByRole("navigation", {
    name: "Physical operator tree",
  });
  for (const side of [left, right])
    await side.getByRole("button", { name: "Plan tree" }).click();
  await expect(trees).toHaveCount(2);
  for (const [i, side] of [left, right].entries()) {
    const tree = side.getByRole("navigation", {
      name: "Physical operator tree",
    });
    const expected = evidence(
      lesson.layouts.find(
        (item: { rangeLayout: boolean }) => item.rangeLayout === (i === 1),
      ).physicalPlan,
    )
      .trim()
      .split("\n")
      .map((line) => line.trim().split(":")[0]);
    expect(expected).toHaveLength(i === 0 ? 9 : 5);
    await expect(tree.locator("strong")).toHaveText(expected);
  }
  const exchange = left.locator('[data-tree-node="hash-count"]');
  const count = right.locator('[data-tree-node="count"]');
  await left.getByRole("slider").fill("8");
  await expect(left.locator('[data-tree-node="scan"]')).toContainText("Active");
  await exchange.click();
  await count.click();
  await expect(left.getByRole("slider")).toHaveValue("8");
  await button(page, "Switch to dark mode").click();
  await expect(page.locator(".fp-page")).toHaveCSS("color-scheme", "dark");
  await left.getByRole("button", { name: "Open in Query Engine" }).click();
  await expect(sql(page)).toHaveValue(lesson.sql.text);
  await expect(layout(page, mixed)).toBeChecked();
  await button(page, "Back to Simulator").click();
  await expect(trees).toHaveCount(2);
  await expect(exchange).toHaveAttribute("aria-pressed", "true");
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await left.getByRole("button", { name: "Plan tree" }).click();
  await expect(trees).toHaveCount(1);
  await expect(count).toBeVisible();
  await count.press("Enter");
  await expect(right.getByLabel("Operator details")).toContainText(
    "AggregateExec",
  );
  await page.keyboard.press("Escape");
  await expect(count).toBeFocused();
  await count.press("Escape");
  await expect(trees).toHaveCount(0);
});

test("single plan tree stays live during inspection and offline playback", async ({
  page,
  context,
}) => {
  await page.goto(plans);
  await selectLayout(page, mixed);
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  await context.setOffline(true);
  await button(page, "Plan tree").click();
  const tree = page.getByRole("navigation", { name: "Physical operator tree" });
  await expect(tree.getByText("Waiting", { exact: true })).toHaveCount(9);
  await button(page, "Play").click();
  const node = tree.locator('[data-tree-node="partial-count"]');
  await expect(node).toContainText("Active");
  await node.dblclick();
  await expect(page.getByLabel("Operator details")).toContainText(
    "AggregateExec",
  );
  await expect(button(page, "Pause")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(node).toBeFocused();
  await button(page, "Pause").click();
  await step(page).press("End");
  await expect(tree.getByText("Done", { exact: true })).toHaveCount(9);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const key of await caches.keys()) {
      for (const req of await (await caches.open(key)).keys())
        urls.push(req.url);
    }
    return urls.filter((url) =>
      /FullPlansPanel-|fullPlans-|\/full-plans\//.test(url),
    );
  });
  expect(cached).toEqual([]);
});

test.describe("touch navigation", () => {
  test.use({
    hasTouch: true,
    viewport: { width: 375, height: 812 },
    colorScheme: "dark",
  });
  test("tap focuses an operator and returns to its selected tree row without seeking", async ({
    page,
  }) => {
    await page.goto(plans);
    await step(page).fill("20");
    await button(page, "Plan tree").tap();
    const row = page.locator('[data-tree-node="max"]');
    await row.tap();
    await expect(page.getByLabel("Operator details")).toContainText(
      "AggregateExec",
    );
    await button(page, "Back to plan").tap();
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await expect(step(page)).toHaveValue("20");
    await compare(page).tap();
    await pane(page, mixed).getByRole("button", { name: "Plan tree" }).tap();
    await expect(
      page.getByRole("navigation", { name: "Physical operator tree" }),
    ).toHaveCount(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
  });
});

test("comparison preserves both playheads, operator focus and the other viewport across Query Engine", async ({
  page,
}) => {
  await page.goto(plans);
  await compare(page).click();
  const left = pane(page, mixed);
  const right = pane(page, ranges);
  await expect(left.locator("[data-plan-node]")).toHaveCount(9);
  await expect(right.locator("[data-plan-node]")).toHaveCount(5);
  await page
    .getByLabel("Jump both to milestone")
    .selectOption({ label: "First hourly counts" });
  await expect(left.getByLabel("Progress")).toContainText(
    "486 completed hourly counts",
  );
  await expect(right.getByLabel("Progress")).toContainText("0 stations ready");
  await left.locator('[data-plan-node="partial-count"]').dblclick();
  await right.getByLabel("Zoom in").click();
  const viewport = right.getByLabel("Scrollable plan");
  await viewport.evaluate((el) => el.scrollTo(73, 97));
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(97);
  const scroll = await viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  const leftStep = await left.getByRole("slider").inputValue();
  const rightStep = await right.getByRole("slider").inputValue();
  expect(leftStep).not.toEqual(rightStep);
  await right.getByRole("button", { name: "Open in Query Engine" }).click();
  await expect(layout(page, ranges)).toBeChecked();
  await button(page, "Back to Simulator").click();
  await expect(left.getByLabel("Operator details")).toContainText(
    "AggregateExec",
  );
  await expect(left.getByRole("slider")).toHaveValue(leftStep);
  await expect(right.getByRole("slider")).toHaveValue(rightStep);
  await expect(right.getByText("125%")).toBeVisible();
  await expect
    .poll(() => viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]))
    .toEqual(scroll);
  await button(page, "Play both").click();
  await expect(button(page, "Pause both")).toBeVisible();
  await page
    .getByRole("link", { name: "Plan Visualizer", exact: true })
    .click();
  await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
  await expect(button(page, "Play")).toHaveCount(2);
  await expect(button(page, "Play both")).toBeVisible();
  await expect(button(page, "Single plan")).toBeVisible();
});

test("simulated pressure stays in the mixed lesson, not in SQL settings", async ({
  page,
}) => {
  await page.goto(plans);
  await step(page).fill("6");
  await selectLayout(page, mixed);
  await page.getByText("What if?", { exact: true }).click();
  const pressure = page.getByRole("checkbox", {
    name: "Simulate memory pressure",
  });
  await pressure.check();
  await button(page, "First flush").click();
  await expect(page.locator('[data-plan-node="partial-count"]')).toContainText(
    "Flushed",
  );
  await button(page, "First full batch").click();
  const position = await step(page).inputValue();
  await button(page, "Open in Query Engine").click();
  await expect(layout(page, mixed)).toBeChecked();
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(peakOverride);
  await expect(page.getByLabel("Batch size")).toHaveValue("1024");
  await expect(results(page)).toHaveCount(0);
  await button(page, "Back to Simulator").click();
  await expect(pressure).toBeChecked();
  await expect(step(page)).toHaveValue(position);
  await selectLayout(page, ranges);
  await expect(step(page)).toHaveValue("6");
  await expect(pressure).toHaveCount(0);
});

test("only compatible drafts enter Single plan; Back and Forward are not new requests", async ({
  page,
}) => {
  const panels: string[] = [];
  page.on("request", (r) => {
    if (/FullPlansPanel-|SimulatorPanel-/.test(r.url())) panels.push(r.url());
  });
  await page.goto("./?tool=query");
  await expect(simulate(page)).toHaveCount(0);
  await page.getByLabel("Dataset").selectOption("bike-share");
  await expect(simulate(page)).toBeVisible();
  await expect(simulate(page)).toHaveAccessibleDescription(
    "Simulate the predefined physical plan for this sample and data layout. No query execution is required.",
  );
  await page.getByLabel("Sample query").selectOption("hourly-peak-join");
  await expect(simulate(page)).toHaveCount(0);
  await page.getByLabel("Sample query").selectOption("hourly-peak");
  await sql(page).fill(lesson.sql.text + " ");
  await expect(simulate(page)).toHaveCount(0);
  await sql(page).fill(lesson.sql.text);
  for (const [label, value] of [
    ["Target partitions", "4"],
    ["Batch size", "1024"],
  ]) {
    await page.getByLabel(label).fill("2");
    await expect(simulate(page)).toHaveCount(0);
    await page.getByLabel(label).fill(value);
  }
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(peakOverride);
  for (const text of [
    "",
    "subset_repartition_threshold = 4",
    "unknown_key = 0",
    `${peakOverride}\nhash_join_single_partition_threshold = 0`,
  ]) {
    await page.getByLabel("Optimizer settings").fill(text);
    await expect(simulate(page)).toHaveCount(0);
  }
  await page
    .getByLabel("Optimizer settings")
    .fill(
      `datafusion.optimizer.${peakOverride}\nhash_join_single_partition_threshold = 4194304`,
    );
  await page.getByLabel("Preview rows").fill("1");
  await page.getByRole("radio", { name: "2 mixed-station partitions" }).check();
  expect(panels).toEqual([]);
  await simulate(page).click();
  await expect(heading(page)).toBeVisible();
  await expect(layout(page, mixed)).toBeChecked();
  expect(panels).toHaveLength(1);
  await step(page).fill("5");
  await compare(page).click();
  await page.goBack();
  await page.goForward();
  await expect(button(page, "Single plan")).toBeVisible();
  await expect(step(page)).toHaveCount(2);
  await page.goBack();
  await simulate(page).click();
  await expect(heading(page)).toBeVisible();
  await expect(layout(page, mixed)).toBeChecked();
  await expect(step(page)).toHaveValue("5");
  await expect(compare(page)).toBeVisible();
  expect(page.url()).not.toMatch(/SELECT|optimizer|4194304|queryId/);
});

test("Back to query restores the originating draft and results after a layout change", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  await layout(page, mixed).check();
  await page.getByLabel("Preview rows").fill("3");
  await button(page, "Run").click();
  await expect(results(page).locator("tbody tr")).toHaveCount(3);
  const output = await results(page).innerText();
  await simulate(page).click();
  await expect(pane(page, mixed)).toBeVisible();
  await selectLayout(page, ranges);
  await button(page, "Back to query").click();
  await expect(sql(page)).toHaveValue(lesson.sql.text);
  await expect(layout(page, mixed)).toBeChecked();
  await expect(page.getByLabel("Preview rows")).toHaveValue("3");
  await expect(results(page)).toHaveText(output, { useInnerText: true });
  await expect(button(page, "My query")).toHaveCount(0);
  await page.goForward();
  await expect(pane(page, ranges)).toBeVisible();
  await button(page, "Open in Query Engine").click();
  await expect(button(page, "My query")).toBeVisible();
  await expect(results(page)).toHaveCount(0);
  await simulate(page).click();
  await expect(heading(page)).toBeVisible();
  await button(page, "Back to query").click();
  await expect(button(page, "My query")).toBeVisible();
  await expect(layout(page, ranges)).toBeChecked();
});

test("personal and per-layout examples keep separate drafts, results and plan routes", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  await sql(page).fill("SELECT 123 AS personal");
  await page.getByLabel("Preview rows").fill("3");
  await button(page, "Run").click();
  await expect(results(page)).toContainText("123");
  await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
  await button(page, "Query Plans").click();
  for (const layout of lesson.layouts) {
    await selectLayout(page, layout.label);
    await button(page, "Open in Query Engine").click();
    await expect(sql(page)).toHaveValue(lesson.sql.text);
    await expect(page.getByLabel("Sample query")).toHaveValue("hourly-peak");
    await expect(page.getByRole("radio", { name: layout.label })).toBeChecked();
    await expect(page.getByLabel("Batch size")).toHaveValue("1024");
    await expect(page.getByLabel("Target partitions")).toHaveValue("4");
    await expect(page.getByLabel("Preview rows")).toHaveValue("50");
    await expect(page.getByLabel("Optimizer settings")).toHaveValue(
      peakOverride,
    );
    await expect(results(page)).toHaveCount(0);
    await button(page, "Run").click();
    const rows = results(page).locator("tbody tr");
    await expect(rows).toHaveCount(22);
    const values = await rows.evaluateAll((rs) =>
      rs.map((r) =>
        Array.from(r.querySelectorAll("td"), (td) => td.textContent),
      ),
    );
    expect(values.sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual(
      JSON.parse(evidence(lesson.result)).rows,
    );
    await button(page, "Visualize plan").click();
    const plan = await page.locator("pre:visible").first().innerText();
    expect(`${plan.trimEnd()}\n`).toBe(evidence(layout.physicalPlan));
    await button(page, "Back to query").click();
    await sql(page).fill(`SELECT 1 AS ${layout.id}`);
    await button(page, "Back to Simulator").click();
  }
  for (const layout of lesson.layouts) {
    await selectLayout(page, layout.label);
    await button(page, "Open in Query Engine").click();
    await expect(sql(page)).toHaveValue(`SELECT 1 AS ${layout.id}`);
    await expect(page.getByText(/Previous ·/)).toBeVisible();
    await button(page, "Restore lesson settings").click();
    await expect(sql(page)).toHaveValue(lesson.sql.text);
    await expect(results(page).locator("tbody tr")).toHaveCount(22);
    await button(page, "Back to Simulator").click();
  }
  await button(page, "Open in Query Engine").click();
  await button(page, "My query").click();
  await expect(sql(page)).toHaveValue("SELECT 123 AS personal");
  await expect(page.getByLabel("Preview rows")).toHaveValue("3");
  await expect(results(page)).toContainText("123");
});

test("a delayed personal run cannot overwrite or block the example after completion", async ({
  page,
  context,
}) => {
  const gate = Promise.withResolvers<void>();
  await context.route(
    "**/plan_query_engine_bg.wasm",
    async (route) => {
      await gate.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto("./?tool=query");
  await sql(page).fill("SELECT 77 AS personal");
  const loading = context.waitForEvent("request", (request) =>
    request.url().endsWith("plan_query_engine_bg.wasm"),
  );
  await button(page, "Run").click();
  await loading;
  try {
    await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
    await button(page, "Query Plans").click();
    await button(page, "Open in Query Engine").click();
    await expect(button(page, "Run")).toBeDisabled();
    await expect(
      page.getByText("A query is running in another workspace."),
    ).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect(button(page, "Run")).toBeEnabled();
  await expect(results(page)).toHaveCount(0);
  await button(page, "My query").click();
  await expect(results(page)).toContainText("77");
});

test("a failed Query Plans import retries independently without losing the draft", async ({
  page,
  context,
}) => {
  await context.route(
    "**/assets/FullPlansPanel-*.js*",
    (route) => route.abort(),
    { times: 1 },
  );
  await page.goto("./?tool=query");
  await page.getByLabel("Dataset").selectOption("bike-share");
  await page.getByLabel("Preview rows").fill("7");
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  await simulate(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "Could not load Query Plans",
  );
  await button(page, "Retry").click();
  await expect(heading(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Preview rows")).toHaveValue("7");
});

test("invalid examples fail closed; direct mobile entry is non-running", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const url =
    "./?tool=query&example=bike-share-hourly-peak&sampleVersion=1&layout=ranges";
  await page.goto(url + "&layout=original");
  await expect(page.getByRole("alert")).toContainText("not available");
  await page.goto(
    plans + "&lesson=bike-share-hourly-peak&sampleVersion=2&layout=ranges",
  );
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.goto(url + "&sql=SELECT+99&run=true");
  await expect(sql(page)).toHaveValue(lesson.sql.text);
  await expect(results(page)).toHaveCount(0);
  await button(page, "Back to Simulator").click();
  await expect(layout(page, ranges)).toBeChecked();
  await compare(page).click();
  const left = await pane(page, mixed).boundingBox();
  const right = await pane(page, ranges).boundingBox();
  expect(right!.y).toBeGreaterThanOrEqual(left!.y + left!.height);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});
