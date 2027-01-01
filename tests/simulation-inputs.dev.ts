import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import type { Runtime } from "../src/features/query/queryApi";
import { digest } from "./query-mode";
import {
  openSubmission,
  rows,
  submissionButton,
} from "./query-plan-submission";

type Node = { operator: string; children: Node[] };
const { parsePhysicalPlanStrict } = createRequire(import.meta.url)(
  process.env.CUSTOM_TEST_PARSER!,
) as { parsePhysicalPlanStrict(text: string): { ok: boolean; root: Node } };

function paths(plan: string) {
  const parsed = parsePhysicalPlanStrict(plan);
  expect(parsed.ok).toBe(true);
  const tree: { path: number[]; operator: string }[] = [];
  function visit(node: Node, path: number[]) {
    tree.push({ path, operator: node.operator });
    node.children.forEach((child, index) => visit(child, [...path, index]));
  }
  visit(parsed.root, []);
  return tree;
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const simulate = (page: Page) => button(page, "Simulate plan");
const dataset = (page: Page) => page.getByRole("combobox", { name: "Dataset" });

test("dataset guidance follows the catalog through selection and the completed submission", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await expect(dataset(page)).toHaveValue("tiny-shop");
  const catalog = await page.evaluate(
    async (url) => {
      const api: Runtime = await import(url);
      return api.listDatasets().map(({ dataset, learning }) => ({
        id: dataset.id,
        learning: learning!,
      }));
    },
    new URL(`query-engine/${digest}/index.js`, page.url()).href,
  );
  catalog.sort((a, b) => a.learning.order - b.learning.order);
  expect(
    await dataset(page)
      .locator("option")
      .evaluateAll((options) => options.map((o) => o.getAttribute("value"))),
  ).toEqual(catalog.map((item) => item.id));
  for (const { id, learning } of catalog) {
    await dataset(page).selectOption(id);
    await expect(dataset(page)).toHaveAccessibleDescription(
      learning.description,
    );
    const goals = page.getByText("Learning goals", { exact: true });
    await goals.click();
    const editor = page.getByRole("region", { name: "Query editor" });
    await expect(editor.getByRole("listitem")).toHaveText([
      ...learning.objectives,
    ]);
    await goals.click();
    const sample = page.getByLabel("Sample query");
    const first = id === "bike-share" ? "hourly-peak" : "scan";
    await expect(sample.locator("option:enabled").first()).toHaveAttribute(
      "value",
      first,
    );
    await expect(sample).toHaveValue(first);
    await button(
      page,
      id === "medium-shop" ? "Explain Analyze" : "Explain",
    ).click();
    await expect(simulate(page)).toBeEnabled();
    await page.getByLabel("SQL draft").fill("SELECT 1");
    await simulate(page).click();
    const plan = page.getByRole("region", { name: "Custom plan", exact: true });
    const intro = plan.getByText("Simulation goal", { exact: true });
    await expect(intro).toBeVisible();
    await expect(plan).toContainText(learning.description);
    await intro.click();
    await expect(plan.getByText(learning.focus, { exact: true })).toBeVisible();
    for (const goal of learning.objectives)
      await expect(plan.getByText(goal, { exact: true })).toBeVisible();
    await expect(plan.getByRole("slider", { name: "Checkpoint" })).toHaveValue(
      "0",
    );
    await button(page, "Back to query").click();
  }
  await dataset(page).selectOption("tiny-shop");
  await expect(page.getByLabel("SQL draft")).toHaveValue("SELECT 1");
});

test("Medium shop shows source batches independently of runtime settings on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("./?tool=query");
  await dataset(page).selectOption("medium-shop");
  await page.getByLabel("Batch size").fill("7");
  await page.getByLabel("Target partitions").fill("2");
  await button(page, "Catalog").click();
  const schema = page.getByRole("complementary", { name: "Schema" });
  await schema.getByText("orders", { exact: true }).click();
  await expect(schema.getByText("600 rows · 4 partitions")).toBeVisible();
  await expect(
    schema.getByText(/21 batches · up to 32 rows per batch/),
  ).toBeVisible();
  const details = schema.getByRole("group", {
    name: "orders partition details",
  });
  await details.getByText("Partition details").click();
  for (const count of [251, 173, 109, 67]) {
    await expect(
      details.getByText(`${count} rows`, { exact: true }),
    ).toBeVisible();
  }
  const editor = page.getByRole("region", { name: "Query editor" });
  expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
});

for (const [preset, layout, count] of [
  ["region-totals", "default", 4],
  ["tier-totals", "default", 3],
  ["customer-orders", "default", 48],
  ["hourly-peak", "mixed", 22],
  ["hourly-peak", "sorted-ranges", 22],
  ["hourly-peak-join", "mixed", 22],
  ["hourly-peak-join", "sorted-ranges", 22],
] as const) {
  test(`${preset} ${layout}: playback results match WASM after seeking and rewinding`, async ({
    page,
  }) => {
    await page.goto("./?tool=query");
    await dataset(page).selectOption(
      layout === "default" ? "medium-shop" : "bike-share",
    );
    await page.getByLabel("Sample query").selectOption(preset);
    if (layout === "mixed")
      await page
        .getByRole("radio", { name: "2 mixed-station partitions" })
        .check();
    await button(page, "Run").click();
    const result = page.getByRole("table", { name: "Query results" });
    await expect(result.locator("tbody tr")).toHaveCount(count);
    const expected = await rows(result);
    if (preset === "customer-orders") {
      await expect(page.getByLabel("SQL draft")).toHaveValue(/COUNT\(o\.id\)/);
      expect(
        expected.filter((row) => row[1] === "0").map((row) => row[0]),
      ).toEqual(["45", "46", "47", "48"]);
    }
    const action = layout === "mixed" ? "Explain Analyze" : "Explain";
    await button(page, action).click();
    await simulate(page).click();
    const plan = page.getByRole("region", { name: "Custom plan", exact: true });
    const slider = page.getByRole("slider", { name: "Checkpoint" });
    await expect(slider).toHaveValue("0");
    const details = await openSubmission(page, action);
    await expect(details).toContainText(`${layout} layout`);
    await submissionButton(page, action).click();
    await slider.press("End");
    await expect(plan).toContainText(`${count} rows received · Complete`);
    await slider.press("Home");
    await expect(button(page, "Inspect results")).toBeDisabled();
    await slider.press("End");
    await button(page, "Inspect results").click();
    expect(await rows(page.getByRole("dialog"))).toEqual(expected);
    if (preset === "customer-orders") {
      await page.keyboard.press("Escape");
      const pressure = plan.getByRole("checkbox", {
        name: "Memory pressure on partial aggregates",
      });
      await expect(pressure).toHaveAccessibleDescription(
        /Changing pressure restarts playback/,
      );
      expect((await pressure.boundingBox())!.y).toBeGreaterThan(
        (await slider.boundingBox())!.y,
      );
      await pressure.check();
      await expect(slider).toHaveValue("0");
      await button(page, "Pressure flush").click();
      await expect(slider).not.toHaveValue("0");
      await slider.press("End");
      await button(page, "Inspect results").click();
      expect(await rows(page.getByRole("dialog"))).toEqual(expected);
    }
  });
}

test("Medium shop defaults, original customer counts with Analyze and edited join playback", async ({
  page,
}) => {
  await page.goto("./?tool=query");
  await dataset(page).selectOption("medium-shop");
  await expect(page.getByLabel("Target partitions")).toHaveValue("4");
  await expect(page.getByLabel("Batch size")).toHaveValue("16");
  const preset = page.getByLabel("Sample query");
  expect(
    await preset
      .locator("option:enabled")
      .evaluateAll((options) => options.map((o) => o.getAttribute("value"))),
  ).toEqual([
    "scan",
    "scan-filter",
    "scan-filter-project",
    "region-totals",
    "tier-totals",
    "customer-orders",
  ]);
  await preset.selectOption("customer-orders");
  await button(page, "Run").click();
  const results = page.getByRole("table", { name: "Query results" });
  await expect(results.locator("tbody tr")).toHaveCount(48);
  await expect(
    results.locator("tbody td:last-child").filter({ hasText: /^0$/ }),
  ).toHaveCount(4);
  await expect(simulate(page)).toBeEnabled();
  const expected = await rows(results);
  await button(page, "Explain Analyze").click();
  await simulate(page).click();
  const step = page.getByRole("slider", { name: "Checkpoint" });
  await step.press("End");
  await button(page, "Inspect results").click();
  expect(await rows(page.getByRole("dialog"))).toEqual(expected);
  await page.keyboard.press("Escape");
  await button(page, "Back to query").click();
  await expect(preset).toHaveValue("customer-orders");
  await preset.selectOption("tier-totals");
  const sql = page.getByLabel("SQL draft");
  const edited = (await sql.inputValue()).replace("AS total", "AS my_total");
  await sql.fill(edited);
  await button(page, "Explain Analyze").click();
  await expect(simulate(page)).toBeEnabled();
  const measured = page.locator("pre:visible").first();
  await expect(measured).toContainText("metrics=");
  const output = await measured.textContent();
  await sql.fill("SELECT 1");
  await page.getByLabel("Batch size").fill("5");
  await simulate(page).click();
  const inputs = await openSubmission(page, "Explain Analyze");
  await expect(inputs).toContainText("medium-shop v1 · default layout");
  await expect(inputs).toContainText("Target partitions: 4");
  await expect(inputs).toContainText("Batch size: 16");
  await expect(inputs).toContainText("HashJoinExec");
  await expect(inputs.locator("pre").first()).toHaveText(edited);
  expect(await inputs.locator("pre").nth(1).textContent()).toBe(output);
  await submissionButton(page, "Explain Analyze").click();
  await expect(step).toHaveValue("0");
  await step.fill("12");
  await page
    .getByRole("navigation", { name: "Physical operator tree" })
    .locator("[data-tree-node]")
    .filter({ hasText: "HashJoinExec" })
    .dblclick();
  await expect(page.getByLabel("Operator details")).toContainText(
    "HashJoinExec",
  );
  await button(page, "Back to query").click();
  await expect(measured).toContainText("metrics=");
  await expect(sql).toHaveValue("SELECT 1");
  await simulate(page).click();
  await expect(page.getByLabel("Operator details")).toContainText(
    "HashJoinExec",
  );
  await expect(step).toHaveValue("12");
  await step.press("End");
  await button(page, "Inspect results").click();
  const resultsDialog = page.getByRole("dialog");
  await expect(resultsDialog).toContainText("my_total");
  await expect(resultsDialog.locator("tbody tr")).toHaveCount(3);
});

test("both shop datasets retain v1 compatibility and resolved v2 data survives engine disposal", async ({
  page,
}) => {
  await page.goto("./notices.html");
  const url = new URL(`query-engine/${digest}/index.js`, page.url()).href;
  const rows = await page.evaluate(async (url) => {
    const api: Runtime = await import(url);
    const engine = api.createQueryEngine();
    const resolved = [];
    try {
      for (const { dataset, presets } of api
        .listDatasets()
        .filter((d) => d.dataset.id.endsWith("-shop"))) {
        for (const version of [1, 2] as const) {
          const run = await engine.execute({
            id: crypto.randomUUID(),
            version: 1,
            dataset,
            action: "explain",
            sql: presets.find((p) => p.id === "scan")!.sql,
            settings: { targetPartitions: 4, batchSize: 16 },
            previewRows: 0,
            simulationInputs: { version },
          });
          const input = await engine.resolveSimulationInputs!(run);
          if (input.version !== version || input.status !== "available")
            throw Error("Missing shop scan");
          resolved.push(input);
        }
      }
    } finally {
      engine.dispose();
    }
    return resolved.map(
      (input) =>
        input.tables[0].partitions.flatMap((p) => p.batches.flat()).length,
    );
  }, url);
  expect(rows).toEqual([8, 8, 600, 600]);
});

for (const [preset, count, sorted] of [
  ["long-mornings", 1, false],
  ["neighborhood-passes", 12, true],
] as const) {
  test(`${preset}: all three submission types simulate the same Bike share results`, async ({
    page,
  }) => {
    await page.goto("./?tool=query");
    await dataset(page).selectOption("bike-share");
    await page.getByLabel("Sample query").selectOption(preset);
    if (sorted)
      await page
        .getByRole("radio", { name: "4 sorted station ranges" })
        .check();
    await expect(page.getByLabel("Optimizer settings")).toHaveValue("");
    const result = page.getByRole("table", { name: "Query results" });
    let expected: (string | null)[][] = [];
    for (const action of ["Run", "Explain", "Explain Analyze"]) {
      await button(page, action).click();
      await expect(
        page.getByRole("heading", {
          name: new RegExp(
            `^${action === "Run" ? "Results" : action} Data layout:`,
          ),
        }),
      ).toBeVisible();
      if (action === "Run") {
        await expect(result.locator("tbody tr")).toHaveCount(count);
        expected = await rows(result);
        if (preset === "long-mornings")
          expect(expected).toEqual([["1382", "118163"]]);
      }
      await simulate(page).click();
      await expect(submissionButton(page, action)).toBeVisible();
      await page.getByRole("slider", { name: "Checkpoint" }).press("End");
      await button(page, "Inspect results").click();
      expect(await rows(page.getByRole("dialog"))).toEqual(expected);
      await page.keyboard.press("Escape");
      await button(page, "Back to query").click();
    }
  });
}

test("computed aggregate inputs preserve physical argument order and exact Int64 literals", async ({
  page,
}) => {
  await page.goto("./notices.html");
  const url = new URL(`query-engine/${digest}/index.js`, page.url()).href;
  const bindings = await page.evaluate(async (url) => {
    const api: Runtime = await import(url);
    const engine = api.createQueryEngine();
    try {
      const run = await engine.execute({
        id: crypto.randomUUID(),
        version: 1,
        action: "explain",
        dataset: { id: "tiny-shop", version: "1" },
        sql: "SELECT region, CORR(amount, id), SUM(amount + 9007199254740993) FROM orders GROUP BY region",
        settings: { targetPartitions: 1, batchSize: 4 },
        previewRows: 0,
        simulationInputs: { version: 2 },
      });
      const input = await engine.resolveSimulationInputs!(run);
      if (input.version !== 2 || input.status !== "available")
        throw Error("Missing v2 bindings");
      return input.nodes.find((n) => n.aggregateMode === "Single")
        ?.aggregateArguments;
    } finally {
      engine.dispose();
    }
  }, url);
  const amount = { kind: "column", inputIndex: 2 };
  expect(bindings).toMatchObject([
    [
      { kind: "cast", type: "Float64", input: amount },
      {
        kind: "cast",
        type: "Float64",
        input: { kind: "column", inputIndex: 0 },
      },
    ],
    [
      {
        kind: "expression",
        children: [
          { kind: "cast", type: "Int64", input: amount },
          { kind: "literal", type: "Int64", value: 9007199254740993n },
        ],
      },
    ],
  ]);
});

for (const id of ["tiny-shop", "medium-shop", "bike-share"]) {
  for (const action of ["run", "explain", "analyze"] as const) {
    test(`${id} ${action}: v2 schemas, scan assignments and effective properties match the physical tree`, async ({
      page,
    }) => {
      await page.goto("./notices.html");
      const url = new URL(`query-engine/${digest}/index.js`, page.url()).href;
      const runs = await page.evaluate(
        async ({ url, id, action }) => {
          const api: Runtime = await import(url);
          const { dataset, presets } = api
            .listDatasets()
            .find((d) => d.dataset.id === id)!;
          const engine = api.createQueryEngine();
          const bike = id === "bike-share";
          const selected = bike
            ? presets.filter((p) => p.id.startsWith("hourly-peak"))
            : presets.filter(
                (p) => !["generated-series", "values"].includes(p.id),
              );
          if (!bike)
            selected.push({
              id: "avg",
              label: "Edited SQL",
              sql: "SELECT region, COUNT(*) AS n, SUM(amount) AS total, AVG(amount) AS avg_amount FROM orders GROUP BY region",
            });
          const reports = [];
          try {
            for (const preset of selected)
              for (const rangeLayout of bike ? [false, true] : [false]) {
                const settings = {
                  targetPartitions: id === "tiny-shop" ? 2 : 4,
                  batchSize: bike ? 1024 : id === "tiny-shop" ? 3 : 16,
                  ...(bike && {
                    rangeLayout,
                    optimizer:
                      preset.id === "hourly-peak"
                        ? { subset_repartition_threshold: 0 }
                        : { hash_join_single_partition_threshold: 0 },
                  }),
                };
                const request = {
                  version: 1 as const,
                  action,
                  settings,
                  dataset,
                  previewRows: 0,
                  sql: preset.sql,
                };
                const run = await engine.execute({
                  ...request,
                  id: crypto.randomUUID(),
                  simulationInputs: { version: 2 },
                });
                if (
                  action === "run" &&
                  (!run.result ||
                    run.result.rows.length ||
                    !run.result.totalRows)
                )
                  throw Error(
                    `${preset.id}: expected counts without preview rows`,
                  );
                const input = await engine.resolveSimulationInputs!(run);
                if (
                  input.version !== 2 ||
                  input.status !== "available" ||
                  run.simulationInputs?.status !== "available"
                )
                  throw Error(`${preset.id}: ${input.status}`);
                if (
                  run.physicalPlan !== input.physicalPlan ||
                  run.simulationInputs.bindingId !== input.bindingId ||
                  !Object.isFrozen(input) ||
                  !Object.isFrozen(input.nodes) ||
                  "tables" in run.simulationInputs ||
                  "result" in input ||
                  input.request.action !== action ||
                  input.request.id !== run.request.id
                )
                  throw Error("Incorrect or eager binding");
                const scans = input.scans.map((scan) => {
                  const table = input.tables.find(
                    (t) => t.name === scan.table,
                  )!;
                  const seen = new Set<string>();
                  let rows = 0;
                  for (const part of scan.partitions)
                    for (const b of part.batches) {
                      const batch =
                        table.partitions[b.sourcePartition].batches[
                          b.sourceBatch
                        ];
                      if (
                        !Object.isFrozen(batch[0]) ||
                        batch.length !== b.rowCount
                      )
                        throw Error("Invalid source batch");
                      const key = `${b.sourcePartition}:${b.sourceBatch}`;
                      if (seen.has(key))
                        throw Error("Duplicate batch within a single scan");
                      seen.add(key);
                      rows += batch.length;
                    }
                  if (
                    seen.size !==
                    table.partitions.reduce((n, p) => n + p.batches.length, 0)
                  )
                    throw Error("Incomplete source");
                  return {
                    path: scan.path,
                    table: scan.table,
                    rows,
                    count: scan.partitions.length,
                    cuts: table.sourceRange?.cuts,
                    fields: scan.outputSchema.map(
                      (f) => table.fields[f.sourceIndex],
                    ),
                  };
                });
                reports.push({
                  preset: preset.id,
                  rangeLayout,
                  plan: input.physicalPlan,
                  measured: run.measuredPlan?.includes("metrics="),
                  layout: input.dataset.layout,
                  fingerprint: input.planFingerprint,
                  settings: input.effectiveSettings,
                  nodes: input.nodes,
                  scans,
                });
              }
          } finally {
            engine.dispose();
          }
          return reports;
        },
        { url, id, action },
      );
      expect(runs).toHaveLength(
        id === "bike-share" ? 4 : id === "medium-shop" ? 7 : 8,
      );
      for (const run of runs) {
        expect(run.plan).not.toContain("metrics=");
        expect(Boolean(run.measured)).toBe(action === "analyze");
        expect(run.fingerprint).toBe(
          createHash("sha256").update(run.plan).digest("hex"),
        );
        expect(
          run.nodes.map(({ path, operator }) => ({ path, operator })),
        ).toEqual(paths(run.plan));
        expect(Object.keys(run.settings.optimizer)).toHaveLength(35);
        expect(
          run.nodes.filter((n) => n.operator === "DataSourceExec"),
        ).toHaveLength(run.scans.length);
        for (const scan of run.scans) {
          const node = run.nodes.find(
            (n) => n.path.join(".") === scan.path.join("."),
          )!;
          expect(node.operator).toBe("DataSourceExec");
          expect(node.outputSchema).toEqual(scan.fields);
          expect(node.partitioning.count).toBe(scan.count);
          if (scan.table === "rides") {
            expect(scan.rows).toBe(81920);
            expect(scan.cuts).toEqual(run.rangeLayout ? [3, 9, 16] : undefined);
          }
        }
        if (run.preset === "customer-orders") {
          const partial = run.nodes.find((n) => n.aggregateMode === "Partial")!;
          const child = run.nodes.find(
            (n) => n.path.join(".") === [...partial.path, 0].join("."),
          )!;
          expect(child.operator).toBe("HashJoinExec");
          expect(child.outputSchema.map((f) => [f.name, f.nullable])).toEqual([
            ["id", false],
            ["id", true],
          ]);
          expect(partial.aggregateArguments).toEqual([
            [{ kind: "column", inputIndex: 1 }],
          ]);
          expect(partial.stateFieldIndices).toEqual([[1]]);
        }
        if (run.preset === "avg") {
          const partial = run.nodes.find((n) => n.aggregateMode === "Partial")!;
          const amount = { kind: "column", inputIndex: 1 };
          expect(partial.aggregateArguments).toEqual([
            [{ kind: "literal", type: "Int64", value: 1n }],
            [{ kind: "cast", type: "Int64", input: amount }],
            [{ kind: "cast", type: "Float64", input: amount }],
          ]);
          expect(partial.stateFieldIndices).toEqual([[1], [2], [3, 4]]);
          const final = run.nodes.find(
            (n) => n.aggregateMode === "FinalPartitioned",
          )!;
          expect(final.aggregateArguments).toEqual(
            partial.stateFieldIndices!.map((indices) =>
              indices.map((inputIndex) => ({ kind: "column", inputIndex })),
            ),
          );
          expect(partial.outputSchema.slice(3).map((f) => f.type)).toEqual([
            "UInt64",
            "Float64",
          ]);
        }
        if (id === "bike-share") {
          expect(run.layout).toBe(run.rangeLayout ? "sorted-ranges" : "mixed");
          expect(
            run.settings.optimizer[
              run.preset === "hourly-peak"
                ? "subset_repartition_threshold"
                : "hash_join_single_partition_threshold"
            ],
          ).toBe(0);
          if (run.rangeLayout) {
            const range = run.nodes.find(
              (n) => n.partitioning.kind === "range",
            )!;
            expect(range.partitioning).toMatchObject({
              count: 4,
              boundary: "equal-goes-right",
              splitPoints: [[3], [9], [16]],
            });
            expect(range.ordering).toMatchObject({
              scope: "partition",
              keys: [
                expect.objectContaining({
                  descending: false,
                  nullsFirst: expect.any(Boolean),
                }),
              ],
            });
          }
        }
        if (run.preset === "region-totals") {
          expect(
            run.nodes.find((n) => n.operator === "RepartitionExec")
              ?.partitioning,
          ).toMatchObject({
            kind: "hash",
            count: 4,
            keys: [{ outputIndex: 0 }],
          });
        }
      }
    });
  }
}
