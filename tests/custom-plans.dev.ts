import { expect, test, type Page } from "@playwright/test";
import { customPreview, customRevision } from "./query-mode";
import {
  openSubmission,
  rows as readRows,
  submissionButton,
} from "./query-plan-submission";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const step = (page: Page) => page.getByRole("slider", { name: "Checkpoint" });
const draft = (page: Page) => page.getByLabel("SQL draft");
const simulation = (page: Page) =>
  page.getByRole("region", { name: "Custom plan", exact: true });
const custom = "./?tool=simulator&view=custom";
const sample = "SELECT id AS order_id, amount FROM orders WHERE amount >= 30";

// Observe the actual engine without replacing its worker, runs or bindings.
// The extra module query string avoids recursively intercepting this import.
async function observe(page: Page) {
  await page.route("**/query-engine/*/index.js", async (route) => {
    const url = JSON.stringify(route.request().url() + "?real");
    await route.fulfill({
      contentType: "text/javascript",
      body: `
      import * as api from ${url};
      export * from ${url};
      export function createQueryEngine() {
        const engine = api.createQueryEngine();
        const completed = new WeakSet();
        const stats = document.documentElement.dataset;
        stats.calls = "";
        stats.resolutions = "0";
        return {
          ...engine,
          async execute(request) {
            stats.calls += request.action + (request.simulationInputs?.version === 2 ? "+" : "-");
            const run = await engine.execute(request);
            if (request.action === "run") stats.binding = run.simulationInputs?.status;
            if (run.simulationInputs?.nodes)
              stats.partitions = run.simulationInputs.nodes.map(n => n.partitioning.count).join();
            completed.add(run);
            return run;
          },
          async resolveSimulationInputs(run) {
            if (!completed.has(run)) throw Error("Not the original completion");
            stats.resolutions = String(Number(stats.resolutions) + 1);
            if (stats.fail) throw Error("Temporary resolver error");
            const result = await engine.resolveSimulationInputs(run);
            if (stats.delay) await new Promise(resolve => { window.releasePlan = resolve });
            if (result.status === "available") {
              stats.frozen = String(Object.isFrozen(result) && Object.isFrozen(result.tables));
              stats.columns = result.scans[0].outputSchema.map(f => f.sourceIndex).join();
            }
            stats.finished = stats.resolutions;
            return result;
          }
        };
      }`,
    });
  });
}

async function start(page: Page, sql = sample, action = "Explain") {
  await page.goto("./?tool=query");
  await draft(page).fill(sql);
  await page.getByLabel("Batch size").fill("2");
  await button(page, action).click();
  await expect(button(page, "Simulate plan")).toBeEnabled();
}

test("edited SQL, original submitted inputs, lazy resolution and inspectable results", async ({
  page,
}) => {
  const paths: string[] = [];
  page.on("request", (r) => paths.push(new URL(r.url()).pathname));
  await observe(page);
  const sql = sample.replace("order_id", "my_order");
  await start(page, sql);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-resolutions", "0");
  expect(paths.some((p) => p.includes("CustomPlansPanel-"))).toBe(false);
  const plan = await page.locator("pre:visible").first().textContent();
  const logical = await page.locator("pre:visible").nth(1).textContent();
  await draft(page).fill("SELECT not_finished");
  await page.getByLabel("Batch size").fill("0");
  await expect(page.getByText(/Uses the previous submission/)).toBeVisible();
  await button(page, "Simulate plan").press("Enter");
  await expect(simulation(page)).toBeVisible();
  expect(new URL(page.url()).search).toBe("?tool=simulator&view=custom");
  expect(await page.evaluate(() => Object.keys(history.state.usr))).toEqual([
    "customNavigation",
  ]);
  await expect(html).toHaveAttribute("data-frozen", "true");
  await expect(html).toHaveAttribute("data-calls", "explain+");
  await expect(html).toHaveAttribute("data-resolutions", "1");
  await expect(page.getByText(/Submitted SQL/)).toHaveCount(0);
  await expect(button(page, "View plan & settings")).toHaveCount(0);
  const inputs = await openSubmission(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(inputs.locator("pre").first()).toHaveText(sql);
  expect(await inputs.locator("pre").nth(1).textContent()).toBe(plan);
  await inputs.getByText("Logical plan", { exact: true }).click();
  expect(await inputs.locator("pre").nth(2).textContent()).toBe(logical);
  for (const name of ["Source layout", "Planned scans", "Effective settings"])
    await expect(inputs.getByRole("heading", { name })).toBeVisible();
  await expect(inputs).toContainText("Target partitions: 2");
  await expect(inputs).toContainText("Batch size: 2");
  await submissionButton(page).click();
  await step(page).press("End");
  await expect(simulation(page)).toContainText("5 rows received · Complete");
  await button(page, "Inspect results").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("my_order");
  const rows = await dialog
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs
        .map((tr) =>
          Array.from(tr.querySelectorAll("td"), (td) => td.textContent).join(
            ":",
          ),
        )
        .sort(),
    );
  expect(rows).toEqual(["101:40", "104:60", "105:30", "107:45", "108:50"]);
  await page.keyboard.press("Escape");
  await button(page, "Back to query").click();
  await expect(draft(page)).toHaveValue("SELECT not_finished");
  await expect(page.getByLabel("Batch size")).toHaveValue("0");
  await expect(html).toHaveAttribute("data-calls", "explain+");
});

test("Analyze simulates unannotated text while Visualize retains the measured plan", async ({
  page,
}) => {
  await observe(page);
  await start(page, sample, "Explain Analyze");
  const measured = await page.locator("pre:visible").first().textContent();
  expect(measured).toContain("metrics=");
  await button(page, "Simulate plan").click();
  const inputs = await openSubmission(page, "Explain Analyze");
  await expect(inputs).toContainText(
    "Execution metrics are not used for playback",
  );
  expect(await inputs.locator("pre").nth(1).textContent()).toBe(measured);
  await expect(simulation(page)).not.toContainText("metrics=");
  await button(page, "Back to query").click();
  await button(page, "Visualize plan").click();
  await expect(
    page.getByRole("heading", { name: "Physical plan with metrics" }),
  ).toBeVisible();
  expect(await page.locator("pre:visible").first().textContent()).toBe(
    measured,
  );
  await expect(page.locator("html")).toHaveAttribute("data-calls", "analyze+");
});

test("same printed scan, distinct bindings and new submission reset", async ({
  page,
}) => {
  await observe(page);
  await start(page, "SELECT id FROM orders");
  const plan = await page.locator("pre:visible").first().textContent();
  for (const [column, index] of [
    ["id", "0"],
    ["amount", "3"],
  ]) {
    if (column === "amount") {
      await button(page, "Back to query").click();
      await draft(page).fill("SELECT amount FROM orders");
      await button(page, "Explain").click();
      await expect(
        page.getByRole("heading", { name: "Explain", exact: true }),
      ).toBeVisible();
      expect(await page.locator("pre:visible").first().textContent()).toBe(
        plan,
      );
    }
    await button(page, "Simulate plan").click();
    await expect(step(page)).toHaveValue("0");
    const inputs = await openSubmission(page);
    await expect(inputs.locator("pre").first()).toHaveText(
      `SELECT ${column} FROM orders`,
    );
    await expect(page.locator("html")).toHaveAttribute("data-columns", index);
    await step(page).press("End");
    await button(page, "Inspect results").click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("columnheader", { name: `${column}@0` })
        .first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("pause, restore operator focus, theme, playhead and zoom across tools and re-entry", async ({
  page,
}) => {
  await start(page);
  await button(page, "Simulate plan").click();
  await step(page).fill("3");
  await page.getByLabel("Zoom in").click();
  const zoom = page
    .locator(".fp-page:visible")
    .getByText(/^\d+%$/)
    .first();
  const initialZoom = await zoom.textContent();
  const tree = page.getByRole("navigation", { name: "Physical operator tree" });
  await tree
    .locator("[data-tree-node]")
    .filter({ hasText: "FilterExec" })
    .dblclick();
  await expect(page.getByLabel("Operator details")).toContainText("FilterExec");
  const firstId = await page.evaluate(() => history.state.usr.customNavigation);
  await button(page, "Back to query").click();
  await button(page, "Simulate plan").click();
  await expect(page.getByLabel("Operator details")).toContainText("FilterExec");
  expect(
    await page.evaluate(() => history.state.usr.customNavigation),
  ).not.toBe(firstId);
  await button(page, "Switch to dark mode").click();
  await expect(page.locator(".fp-page:visible")).toHaveCSS(
    "color-scheme",
    "dark",
  );
  await button(page, "New plan in Query Engine").click();
  await expect(draft(page)).toHaveValue(sample);
  await page.goBack();
  await expect(page.getByLabel("Operator details")).toContainText("FilterExec");
  await expect(button(page, "Play")).toBeVisible();
  await expect(step(page)).toHaveValue("3");
  await button(page, "Back to plan").click();
  await expect(zoom).toHaveText(initialZoom!);
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "Basic Operators").click();
  await expect(button(page, "Next event")).toBeVisible();
  await button(page, "Plan Lessons").click();
  await expect(button(page, "Compare plans by layout")).toBeVisible();
  await button(page, "Query Plans").click();
  await expect(button(page, "Play")).toBeVisible();
  await expect(step(page)).not.toHaveValue("0");
  await expect(zoom).toHaveText(initialZoom!);
});

test("Back returns to the lesson result; New plan opens the independent personal draft", async ({
  page,
}) => {
  await observe(page);
  await page.goto("./?tool=query");
  await draft(page).fill("SELECT 77 AS personal");
  await button(page, "Run").click();
  const result = page.getByRole("table", { name: "Query results" });
  await expect(result).toContainText("77");
  await expect(page.locator("html")).toHaveAttribute(
    "data-binding",
    "unavailable",
  );
  await expect(button(page, "Visualize plan")).toBeEnabled();
  await expect(button(page, "Simulate plan")).toBeEnabled();
  await draft(page).fill("SELECT unfinished");
  await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
  await button(page, "Plan Lessons").click();
  await button(page, "Open in Query Engine").click();
  const original = await draft(page).inputValue();
  await button(page, "Explain").click();
  await expect(button(page, "Simulate plan")).toBeEnabled();
  const physical = page.locator("pre:visible").first();
  const submittedPlan = await physical.textContent();
  await draft(page).fill(`${original}\n-- my experiment`);
  await button(page, "Simulate plan").click();
  await step(page).fill("4");
  await button(page, "Back to query").click();
  await expect(button(page, "My query")).toBeVisible();
  await expect(draft(page)).toHaveValue(`${original}\n-- my experiment`);
  await expect(
    page.getByRole("heading", { name: /Previous · Explain/ }),
  ).toBeVisible();
  expect(await physical.textContent()).toBe(submittedPlan);
  await button(page, "Simulate plan").click();
  await expect(step(page)).toHaveValue("4");
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "New plan in Query Engine").click();
  expect(new URL(page.url()).search).toBe("?tool=query");
  await expect(draft(page)).toHaveValue("SELECT unfinished");
  await expect(result).toContainText("77");
  await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
  await expect(button(page, "Play")).toBeVisible();
  await expect(step(page)).not.toHaveValue("0");
  await expect(button(page, "Back to query")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute(
    "data-calls",
    "run+explain+",
  );
  await expect(page.locator("html")).toHaveAttribute("data-resolutions", "2");
});

test("old handoffs and ordinary mode history never display a replacement submission", async ({
  page,
}) => {
  await start(page);
  await button(page, "Simulate plan").click();
  await step(page).fill("3");
  await openSubmission(page);
  await button(page, "Basic Operators").click();
  await button(page, "Query Plans").click();
  await expect(submissionButton(page)).toHaveAttribute("aria-expanded", "true");
  await button(page, "New plan in Query Engine").click();
  await draft(page).fill("SELECT amount FROM orders");
  await button(page, "Explain").click();
  await expect(page.locator("pre:visible").first()).not.toContainText(
    "FilterExec",
  );
  await button(page, "Simulate plan").click();
  await expect(step(page)).toHaveValue("0");
  await expect(submissionButton(page)).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await step(page).fill("2");
  for (const intermediate of ["query", "basic"]) {
    await page.goBack();
    await expect(
      intermediate === "query" ? draft(page) : button(page, "Next event"),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByText("This simulation is no longer available in this tab."),
    ).toBeVisible();
    await expect(simulation(page)).toHaveCount(0);
    await expect(button(page, "Back to query")).toHaveCount(0);
  }
  await button(page, "Return to current simulation").click();
  await expect(step(page)).toHaveValue("2");
  const inputs = await openSubmission(page);
  await expect(inputs.locator("pre").first()).toHaveText(
    "SELECT amount FROM orders",
  );
});

for (const action of ["Explain", "Explain Analyze"]) {
  test(`${action}: introductory presets each add one physical operator`, async ({
    page,
  }) => {
    const ids = ["scan", "scan-filter", "scan-filter-project"];
    const operators = ["DataSourceExec", "FilterExec", "ProjectionExec"];
    await page.goto("./?tool=query");
    const samples = page.getByLabel("Sample query");
    await expect(samples).toBeVisible();
    expect(
      await samples
        .locator("option:not([disabled])")
        .evaluateAll((items) =>
          items.slice(0, 3).map((item) => item.getAttribute("value")),
        ),
    ).toEqual(ids);
    for (const [i, id] of ids.entries()) {
      await samples.selectOption(id);
      await button(page, action).click();
      await expect(
        page.getByRole("heading", { name: action, exact: true }),
      ).toBeVisible();
      const plan = await page.locator("pre:visible").first().textContent();
      expect(
        plan
          ?.trim()
          .split("\n")
          .map((line) => line.trim().split(":")[0]),
      ).toEqual(operators.slice(0, i + 1).reverse());
      await button(page, "Simulate plan").click();
      await expect(simulation(page)).toBeVisible();
      await expect(step(page)).toHaveValue("0");
      await step(page).press("End");
      await expect(simulation(page)).toContainText(
        `${i ? 5 : 8} rows received · Complete`,
      );
      await button(page, "Back to query").click();
      await expect(samples).toHaveValue(id);
    }
  });
}

test("Run simulates the original submission, not its truncated preview or edited draft", async ({
  page,
}) => {
  await observe(page);
  await page.goto("./?tool=query");
  const samples = page.getByLabel("Sample query");
  for (const id of ["scan", "scan-filter", "scan-filter-project"])
    await samples.selectOption(id);
  await expect(draft(page)).toHaveValue(sample);
  await page.getByLabel("Preview rows").fill("1");
  await button(page, "Run").click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results.getByRole("cell")).toHaveCount(2);
  await expect(page.getByText(/5 rows · Preview truncated/)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-binding",
    "available",
  );
  await expect(button(page, "Simulate plan")).toBeEnabled();
  await button(page, "Visualize plan").click();
  const plan = await page.locator("pre:visible").first().textContent();
  expect(plan).toContain("FilterExec");
  await button(page, "Back to query").click();
  await draft(page).fill("SELECT unfinished");
  await expect(page.locator("html")).toHaveAttribute("data-resolutions", "0");
  await button(page, "Simulate plan").click();
  const inputs = await openSubmission(page, "Run");
  await expect(inputs.locator("pre").first()).toHaveText(sample);
  expect(await inputs.locator("pre").nth(1).textContent()).toBe(plan);
  await step(page).press("End");
  await expect(simulation(page)).toContainText("5 rows received · Complete");
  await button(page, "Back to query").click();
  await expect(draft(page)).toHaveValue("SELECT unfinished");
  await expect(results).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-calls", "run+");
  await page
    .getByRole("combobox", { name: "Dataset" })
    .selectOption("bike-share");
  await expect(button(page, "Open plan lesson")).toBeVisible();
  await button(page, "Explain").click();
  await expect(button(page, "Visualize plan")).toBeEnabled();
  await expect(button(page, "Simulate plan")).toBeEnabled();
  await button(page, "Open plan lesson").click();
  await expect(button(page, "Plan Lessons")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-calls",
    "run+explain+",
  );
  await expect(page.locator("html")).toHaveAttribute("data-resolutions", "1");
});

for (const [preset, operators] of [
  ["hourly-peak", 5],
  ["hourly-peak-join", 7],
] as const) {
  test(`${preset}: preserve four sorted ranges at targets 6 and 8 without capping wider plans`, async ({
    page,
  }) => {
    await observe(page);
    await page.goto("./?tool=query");
    await page.getByLabel("Dataset").selectOption("bike-share");
    await page.getByLabel("Sample query").selectOption(preset);
    const target = page.getByLabel("Target partitions");
    await expect(target).toHaveAttribute("max", "64");
    const optimizer = page.getByLabel("Optimizer settings");
    const threshold =
      preset === "hourly-peak"
        ? "subset_repartition_threshold = 0"
        : "hash_join_single_partition_threshold = 0";
    await expect(optimizer).toHaveValue(
      `${threshold}\nrepartition_file_scans = false\npreserve_file_partitions = 4`,
    );
    const result = page.getByRole("table", { name: "Query results" });
    let expected: (string | null)[][] = [];
    for (const n of ["6", "8"]) {
      await target.fill(n);
      await button(page, "Explain").click();
      await expect(
        page.getByRole("heading", { name: /^Explain Data layout:/ }),
      ).toBeVisible();
      const plan = await page.locator("pre:visible").first().innerText();
      expect(plan.trim().split("\n")).toHaveLength(operators);
      expect(plan).not.toContain("RepartitionExec");
      if (preset === "hourly-peak-join")
        expect(plan).toContain("HashJoinExec: mode=Partitioned");
      await expect(page.locator("html")).toHaveAttribute(
        "data-partitions",
        Array(operators).fill("4").join(),
      );
      await button(page, "Run").click();
      await expect(result.locator("tbody tr")).toHaveCount(22);
      if (n === "6") expected = await readRows(result);
      else expect(await readRows(result)).toEqual(expected);
      await button(page, "Simulate plan").click();
      await step(page).press("End");
      await button(page, "Inspect results").click();
      expect(await readRows(page.getByRole("dialog"))).toEqual(expected);
      await page.keyboard.press("Escape");
      await button(page, "Back to query").click();
      await expect(target).toHaveValue(n);
    }
    if (preset !== "hourly-peak-join") return;
    await optimizer.fill(threshold);
    await target.fill("6");
    await button(page, "Run").click();
    await expect(
      page.getByRole("heading", { name: /^Results Data layout:/ }),
    ).toBeVisible();
    expect(await readRows(result)).toEqual(expected);
    await button(page, "Simulate plan").click();
    const details = await openSubmission(page, "Run");
    const wider = await details.locator("pre").nth(1).innerText();
    expect(wider.trim().split("\n")).toHaveLength(11);
    expect(wider).toContain("RepartitionExec");
    await step(page).press("End");
    await button(page, "Inspect results").click();
    expect(await readRows(page.getByRole("dialog"))).toEqual(expected);
  });
}

for (const [dataset, count, layout] of [
  ["tiny-shop", 9, null],
  ["medium-shop", 6, null],
  ["bike-share", 5, "2 mixed-station partitions"],
  ["bike-share", 5, "4 sorted station ranges"],
] as const) {
  for (const action of ["Run", "Explain", "Explain Analyze"]) {
    test(`${layout ?? dataset}: every ${action} sample opens playback or an explicit unsupported plan`, async ({
      page,
    }) => {
      await page.goto("./?tool=query");
      await page.getByLabel("Dataset").selectOption(dataset);
      const samples = page.getByLabel("Sample query");
      const ids = await samples
        .locator("option:enabled")
        .evaluateAll((options) =>
          options.map((option) => (option as HTMLOptionElement).value),
        );
      expect(ids).toHaveLength(count);
      for (const id of ids) {
        await samples.selectOption(id);
        if (layout) await page.getByRole("radio", { name: layout }).check();
        await button(page, action).click();
        await expect(button(page, "Simulate plan")).toBeEnabled();
        const output =
          action === "Run"
            ? page.getByRole("table", { name: "Query results" })
            : page.locator("pre:visible").first();
        const original = await output.innerText();
        expect(original.length).toBeGreaterThan(0);
        await button(page, "Simulate plan").click();
        await expect(submissionButton(page, action)).toBeVisible();
        if (["generated-series", "values"].includes(id)) {
          await expect(
            page.getByRole("heading", { name: "Simulation unavailable" }),
          ).toBeVisible();
          await expect(step(page)).toHaveCount(0);
        } else {
          await expect(step(page), id).toHaveValue("0");
          await step(page).press("End");
          await expect(simulation(page)).toContainText("Complete");
        }
        await button(page, "Back to query").click();
        await expect(samples).toHaveValue(id);
        if (layout)
          await expect(page.getByRole("radio", { name: layout })).toBeChecked();
        expect(await output.innerText()).toBe(original);
      }
    });
  }
}

test("Join → Project: all three actions reproduce Int64 arithmetic and rewind the computed column", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Sample query").selectOption("join-project");
  await expect(draft(page)).toHaveValue(/o\.amount \* 2 AS doubled/);
  await button(page, "Run").click();
  const result = page.getByRole("table", { name: "Query results" });
  await expect(result.locator("tbody tr")).toHaveCount(8);
  await expect(result.locator("th").nth(3)).toContainText(/doubled.*Int64/);
  const expected = await readRows(result);
  for (const [, , amount, doubled] of expected)
    expect(BigInt(doubled!)).toBe(BigInt(amount!) * 2n);

  for (const action of ["Run", "Explain", "Explain Analyze"]) {
    if (action !== "Run") await button(page, action).click();
    await button(page, "Simulate plan").click();
    await expect(submissionButton(page, action)).toBeVisible();
    await expect(step(page)).toHaveValue("0");
    await step(page).press("End");
    await button(page, "Inspect results").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("th").nth(3)).toContainText(/doubled.*Int64/);
    expect(await readRows(dialog)).toEqual(expected);
    await page.keyboard.press("Escape");

    await page
      .getByRole("navigation", { name: "Physical operator tree" })
      .locator("[data-tree-node]")
      .filter({ hasText: "ProjectionExec" })
      .first()
      .dblclick();
    const inspector = page.getByLabel("Operator details");
    await expect(
      inspector.locator('[data-inline-expression="doubled@3"]').first(),
    ).toContainText("Computed");
    const values = inspector.locator(
      '[data-inline-output="doubled@3"] [data-vector-value]',
    );
    await expect(values.first()).toBeVisible();
    const before = await values.allTextContents();
    for (const value of before)
      expect(expected.map((row) => row[3])).toContain(value);
    await step(page).press("Home");
    await expect(values).toHaveCount(0);
    await step(page).press("End");
    await expect(values).toHaveText(before);
    await button(page, "Back to plan").click();
    await button(page, "Back to query").click();
  }
});

test("unsupported cross joins and unavailable scan inputs preserve the original output", async ({
  page,
}) => {
  await observe(page);
  await start(page, "SELECT o.id, u.id FROM orders o CROSS JOIN users u");
  await button(page, "Simulate plan").click();
  await expect(
    page.getByRole("heading", { name: "Simulation unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByText("CrossJoinExec", { exact: true }).first(),
  ).toBeVisible();
  await button(page, "Back to query").click();
  await draft(page).fill("SELECT 1");
  await button(page, "Explain").click();
  await expect(page.locator("pre:visible").first()).not.toContainText(
    "CrossJoinExec",
  );
  await button(page, "Simulate plan").click();
  await expect(page.getByRole("alert")).toContainText(/scan|source/i);
  await button(page, "Back to query").click();
  await expect(draft(page)).toHaveValue("SELECT 1");
  await expect(page.locator("html")).toHaveAttribute("data-resolutions", "2");
});

test("failed resolution can be retried; late completion cannot replace another route", async ({
  page,
}) => {
  await observe(page);
  await start(page);
  await page.evaluate(() => {
    document.documentElement.dataset.fail = "1";
  });
  await button(page, "Simulate plan").click();
  await expect(page.getByRole("alert")).toContainText("retry");
  await page.evaluate(() => {
    delete document.documentElement.dataset.fail;
    document.documentElement.dataset.delay = "1";
  });
  await button(page, "Simulate plan").click();
  await expect(button(page, "Preparing…")).toBeDisabled();
  await button(page, "Visualize plan").click();
  await button(page, "Back to query").click();
  await page.evaluate(() => {
    delete document.documentElement.dataset.delay;
    (window as Window & { releasePlan?: () => void }).releasePlan!();
  });
  await expect(page.locator("html")).toHaveAttribute("data-finished", "2");
  await expect(button(page, "Simulate plan")).toBeEnabled();
  await button(page, "Simulate plan").click();
  await expect(simulation(page)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-calls", "explain+");
});

test("new submissions invalidate pending handoffs without replacing the active simulation", async ({
  page,
}) => {
  await observe(page);
  await start(page);
  await button(page, "Simulate plan").click();
  await step(page).fill("4");
  await button(page, "Back to query").click();
  await draft(page).fill("SELECT amount FROM orders");
  await button(page, "Explain").click();
  await expect(
    page.getByRole("heading", { name: "Explain", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.delay = "1";
  });
  await button(page, "Simulate plan").click();
  await page.waitForFunction(() => "releasePlan" in window);
  await button(page, "Run").click();
  await expect(
    page.getByRole("heading", { name: "Results", exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    (window as Window & { releasePlan?: () => void }).releasePlan!(),
  );
  await expect(page.locator("html")).toHaveAttribute("data-finished", "2");
  await expect(button(page, "Visualize plan")).toBeVisible();
  await page.getByRole("link", { name: "Plan Simulator (Alpha)" }).click();
  await expect(step(page)).toHaveValue("4");
  const inputs = await openSubmission(page);
  await expect(inputs.locator("pre").first()).toHaveText(sample);
  await button(page, "New plan in Query Engine").click();
  await expect(draft(page)).toHaveValue("SELECT amount FROM orders");
  await expect(
    page.getByRole("table", { name: "Query results" }),
  ).toBeVisible();
});

test("an engine without a resolver keeps Explain and Visualize unchanged", async ({
  page,
}) => {
  await page.route("**/query-engine/*/index.js", async (route) => {
    const url = JSON.stringify(route.request().url() + "?real");
    await route.fulfill({
      contentType: "text/javascript",
      body: `
      import * as api from ${url};
      export * from ${url};
      export function createQueryEngine() {
        const engine = api.createQueryEngine();
        return { ...engine, resolveSimulationInputs: undefined, execute(request) {
          if ("simulationInputs" in request) throw Error("Unsupported request option");
          return engine.execute(request);
        }};
      }`,
    });
  });
  await page.goto("./?tool=query");
  await button(page, "Explain").click();
  await expect(button(page, "Visualize plan")).toBeEnabled();
  await expect(button(page, "Simulate plan")).toHaveCount(0);
});

test("direct mobile entry stays lazy, private and empty after reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const paths: string[] = [];
  page.on("request", (r) => paths.push(new URL(r.url()).pathname));
  await page.goto(custom);
  await expect(button(page, "Open Query Engine")).toBeVisible();
  await expect(page.getByText(/choose a dataset and write SQL/)).toBeVisible();
  await expect(page.getByText(/Medium shop/)).toHaveCount(0);
  await expect(
    page.getByText(
      `${customPreview ? "Local preview" : "Build"} · ${customRevision!.slice(0, 7)}`,
    ),
  ).toBeVisible();
  for (const name of ["LICENSE", "NOTICE"]) {
    const path = `custom-plans/${customRevision}/${name}.txt`;
    await expect(page.locator(`a[href$="${path}"]`)).toBeVisible();
    expect((await page.request.get(`./${path}`)).ok()).toBe(true);
  }
  await expect(
    page.getByText(/Select Run, Explain or Explain Analyze/),
  ).toBeVisible();
  expect(
    paths.filter((p) =>
      /CustomPlansPanel-|QueryPanel-|SimulatorPanel-|FullPlansPanel-|\/query-engine\//.test(
        p,
      ),
    ),
  ).toEqual([]);
  await button(page, "Open Query Engine").click();
  await page.getByLabel("Sample query").selectOption("scan-filter");
  await button(page, "Explain").click();
  await button(page, "Simulate plan").click();
  await expect(simulation(page)).toBeVisible();
  const inputs = await openSubmission(page);
  await inputs.getByText("Optimizer settings", { exact: true }).click();
  await expect(button(page, "New plan in Query Engine")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  expect(
    await page.evaluate(async () => {
      const requests = await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await caches.open(key)).keys(),
        ),
      );
      return requests
        .flat()
        .some((r) => /CustomPlansPanel-|\/query-engine\//.test(r.url));
    }),
  ).toBe(false);
  await page.reload();
  await expect(button(page, "Open Query Engine")).toBeVisible();
  await expect(button(page, "Back to query")).toHaveCount(0);
  await expect(simulation(page)).toHaveCount(0);
});

test("one partition and four-row batches use the submitted optimizer settings and final flush", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await page.getByLabel("Sample query").selectOption("scan-filter-project");
  await page.getByLabel("Target partitions").fill("1");
  await page.getByLabel("Batch size").fill("4");
  await page.getByText(/DataFusion optimizer/).click();
  const settings = page.getByLabel("Optimizer settings");
  await settings.fill("prefer_hash_join = false");
  await button(page, "Explain").click();
  await expect(button(page, "Simulate plan")).toBeEnabled();
  await settings.fill("prefer_hash_join = true");
  await button(page, "Simulate plan").click();
  const inputs = await openSubmission(page);
  await expect(inputs).toContainText("Target partitions: 1");
  await expect(inputs).toContainText("Batch size: 4");
  await expect(inputs).toContainText("orders · P0: 3 batches");
  await inputs.getByText("Optimizer settings").click();
  await expect(inputs).toContainText("prefer_hash_join = false");
  await submissionButton(page).click();
  const jump = page.getByLabel("Jump to milestone");
  await jump.selectOption({ label: "Final Filter flush" });
  await expect(step(page)).not.toHaveValue("0");
  await jump.selectOption({ label: "All results" });
  await expect(simulation(page)).toContainText("5 rows received · Complete");
  await button(page, "Back to query").click();
  await expect(settings).toHaveValue("prefer_hash_join = true");
});
