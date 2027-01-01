import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import type { Runtime } from "../src/features/query/queryApi";
import { customPreview, customReview, digest } from "./query-mode";

const files: Record<string, string> = JSON.parse(
  process.env.FULL_PLANS_TEST_DATA!,
);
const evidence = (file: string) => files[file];
const { lessons } = JSON.parse(evidence("full-plans.manifest.json"));
const [lesson, joinLesson] = lessons;
const picker = (page: Page) =>
  page.getByRole("combobox", { name: "Lesson", exact: true });
const plans = "./?tool=simulator&view=plans";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const lessonsLabel = customReview ? "Plan Lessons" : "Query Plans";
const simulate = (page: Page) =>
  button(page, customReview ? "Open plan lesson" : "Simulate sample plan");
const heading = (page: Page) =>
  page.getByRole("heading", { name: "Peak hour counts", exact: true });
const mixed = "2 mixed-station partitions";
const ranges = "4 sorted station ranges";
const peakOverride = "subset_repartition_threshold = 0";
const joinOverride = "hash_join_single_partition_threshold = 0";
const sortedScans = customReview
  ? "\nrepartition_file_scans = false\npreserve_file_partitions = 4"
  : "";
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

for (const lesson of lessons) {
  test(`${customPreview ? "experimental" : "published"} WASM reproduces ${lesson.presetId} SQL fingerprint, both plans and complete results`, async ({
    page,
  }) => {
    expect(customReview ?? digest).toBe(lesson.provenance.packageSha256);
    // A static same-origin page lets the published module start its own worker.
    // Use the engine's catalog SQL, not the lesson's SQL or a host draft.
    await page.goto("./notices.html");
    const url = new URL(`query-engine/${digest}/index.js`, page.url()).href;
    const { bike, runs, sql } = await page.evaluate(
      async ({ url, presetId, profile, verifySorted }) => {
        const api: Runtime = await import(url);
        const bike = api
          .listDatasets()
          .find((item) => item.dataset.id === "bike-share")!;
        const preset = bike.presets.find((item) => item.id === presetId)!;
        const engine = api.createQueryEngine();
        const runs = [];
        try {
          const layouts = [
            { rangeLayout: false, optimizer: profile.optimizer },
            { rangeLayout: true, optimizer: profile.optimizer },
          ];
          // The personal editor also offers the shortcut for this one
          // alternative profile. Verify it against the same native evidence.
          if (verifySorted)
            layouts.push({
              rangeLayout: true,
              optimizer: {
                ...profile.optimizer,
                repartition_file_scans: false,
                preserve_file_partitions: 4,
              },
            });
          for (const [index, layout] of layouts.entries()) {
            runs.push(
              await engine.execute({
                id: `peak-${index}`,
                version: 1,
                action: "run",
                dataset: bike.dataset,
                sql: preset.sql,
                previewRows: profile.previewRows,
                settings: {
                  ...layout,
                  targetPartitions: profile.targetPartitions,
                  batchSize: profile.batchSize,
                },
              }),
            );
          }
        } finally {
          engine.dispose();
        }
        return { bike, runs, sql: preset.sql };
      },
      {
        url,
        presetId: lesson.presetId,
        profile: lesson.settingsProfile,
        verifySorted: !!customReview,
      },
    );
    expect(createHash("sha256").update(sql).digest("hex")).toBe(
      lesson.sql.sha256,
    );
    expect(Buffer.byteLength(sql)).toBe(lesson.sql.bytes);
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
          batchRows
            .slice(0, -1)
            .every((size) => size === layout.sourceBatchRows),
        ).toBe(true);
      }
      expect(rides.range?.cuts).toEqual(layout.cuts);
      expect(rides.range?.key).toBe(layout.rangeKey);
      expect(rides.ordering?.scope).toEqual(layout.ordering?.scope);
      if (layout.stations) {
        const stations = (ranged ? bike.rangeTables! : bike.tables).find(
          (table) => table.name === "stations",
        )!;
        expect(stations.partitions.map((p) => p.batchRows)).toEqual(
          layout.stations.batchRows.map((n: number) => [n]),
        );
        expect(stations.range?.key).toBe(layout.stations.rangeKey);
        expect(stations.range?.cuts).toEqual(layout.stations.cuts);
        expect(stations.ordering?.scope).toEqual(
          layout.stations.ordering?.scope,
        );
        expect(
          stations.ordering?.keys.map((k) =>
            k.descending ? `-${k.name}` : k.name,
          ),
        ).toEqual(layout.stations.ordering?.ascending);
      }
      expect(
        rides.ordering?.keys.map((key) =>
          key.descending ? `-${key.name}` : key.name,
        ),
      ).toEqual(layout.ordering?.ascending);
      expect(run.physicalPlan).toContain(
        `partition_sizes=[${layout.scanBatches.join(", ")}]`,
      );
      const native = run.physicalPlan!.replace(/\n?$/, "\n");
      expect(native).toBe(evidence(layout.physicalPlan));
      expect(createHash("sha256").update(native).digest("hex")).toBe(
        layout.physicalPlanSha256,
      );
      expect(run.result?.truncated).toBe(false);
      expect(run.result?.totalRows).toBe(22);
      expect(run.result?.fields).toEqual(expected.fields);
      expect(
        run.result?.rows.sort((a, b) => Number(a[0]) - Number(b[0])),
      ).toEqual(expected.rows);
    }
  });
}

test("Simulator mode headings stay together and reflect keyboard and history navigation", async ({
  page,
}) => {
  await page.goto(plans);
  const modes = page.getByRole("group", { name: "Simulator mode" });
  const basic = modes.getByRole("button", { name: "Basic Operators" });
  const query = modes.getByRole("button", { name: lessonsLabel });
  await expect(modes.getByRole("button")).toHaveText([
    "Basic Operators",
    ...(customReview ? ["Query Plans"] : []),
    lessonsLabel,
  ]);
  await expect(query).toHaveAttribute("aria-pressed", "true");
  await expect(basic).toHaveAttribute("aria-pressed", "false");
  await expect(query).toHaveCSS("font-size", "20px");
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const bounds = await modes.getByRole("button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const { top, right, height } = button.getBoundingClientRect();
        return { top, right, height };
      }),
    );
    expect(bounds).toHaveLength(customReview ? 3 : 2);
    for (const { top, right, height } of bounds) {
      expect(top).toBe(bounds[0].top);
      expect(right).toBeLessThanOrEqual(width);
      expect(height).toBeGreaterThanOrEqual(44);
    }
  }
  await basic.press("Enter");
  await expect(basic).toHaveAttribute("aria-pressed", "true");
  await expect(query).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(query).toHaveAttribute("aria-pressed", "true");
  await expect(basic).toHaveAttribute("aria-pressed", "false");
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
  if (lessons.length > 1) {
    await expect(picker(page).locator("option")).toHaveText(
      lessons.map((item: { label: string }) => item.label),
    );
    await expect(picker(page)).toHaveValue(lesson.id);
  } else await expect(picker(page)).toHaveCount(0);
  await expect(button(page, lessonsLabel)).toHaveAttribute(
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
    [`${lessonsLabel} license`, "LICENSE.txt", "LICENSE"],
    [`${lessonsLabel} notices`, "NOTICE.txt", "NOTICE"],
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
  await button(page, lessonsLabel).click();
  await page.goBack();
  await expect(time).toHaveValue(position);
  await page.goForward();
  await expect(button(page, "Single plan")).toBeVisible();
  await button(page, "Basic Operators").click();
  await expect(time).toHaveValue(position);
  await button(page, lessonsLabel).click();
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

test("in-memory scan and immediate aggregate settings use the same host as Query Plans", async ({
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
  await expect(fn).toBeVisible();
  // Alpha 3 starts with the station example, which is intentionally COUNT-only.
  if (await fn.isDisabled()) {
    const grouping = page.getByLabel("Group by", { exact: true });
    await expect(grouping).toHaveValue("stations");
    await expect(fn).toHaveValue("COUNT");
    await grouping.selectOption("letters");
    await expect(fn).toBeEnabled();
  }
  for (const name of ["COUNT", "MAX"]) {
    await button(page, "Next event").click();
    await fn.selectOption(name);
    await expect(page.getByLabel("Simulation time")).toHaveValue("0");
    await expect(page.getByTestId("aggregate-unordered")).toContainText(name);
  }
  await button(page, lessonsLabel).click();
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
  // Published Alpha 1 starts collapsed. Alpha 2 opens both desktop trees.
  if (!joinLesson)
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
  if (!joinLesson) await button(page, "Plan tree").click();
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
    await expect(button(page, "Plan tree")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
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
  await expect(simulate(page)).toHaveCount(joinLesson ? 1 : 0);
  if (joinLesson) {
    const settings = page.getByLabel("Optimizer settings");
    await expect(settings).toHaveValue(joinOverride + sortedScans);
    if (customReview) {
      await settings.fill(`${joinOverride}\nrepartition_file_scans = false`);
      await expect(simulate(page)).toHaveCount(0);
    }
    await settings.fill(peakOverride);
    await expect(simulate(page)).toHaveCount(0);
    await settings.fill(`${joinOverride}\n${peakOverride}`);
    await expect(simulate(page)).toHaveCount(0);
    if (customReview)
      await button(page, "Restore recommended settings").click();
  }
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
  await expect(page.getByLabel("Optimizer settings")).toHaveValue(
    peakOverride + sortedScans,
  );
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
  await button(page, lessonsLabel).click();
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

if (joinLesson) {
  const joinPane = (page: Page, name: string) =>
    page
      .locator(".fp-pane")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });

  for (const [item, operator] of [
    [lesson, "max"],
    [joinLesson, "join"],
  ] as const) {
    test(`${item.presetId}: operator zoom is independent of the overview and other pane across navigation`, async ({
      page,
    }) => {
      await page.goto(
        `${plans}&lesson=${item.id}&layout=ranges&sampleVersion=1`,
      );
      await compare(page).click();
      const panes = page.locator(".fp-pane:visible");
      await expect(panes).toHaveCount(2);
      const left = panes.first();
      const right = panes.last();
      const leftZoom = left.locator(".fp-zoom output");
      const rightZoom = right.locator(".fp-zoom output");
      await left.getByRole("slider").fill("10");
      await left.getByLabel("Zoom in").click();
      const overview = await leftZoom.innerText();
      const row = `[data-tree-node="${operator}"]`;
      await left.locator(row).dblclick();
      await right.locator(row).press("Enter");
      await expect(button(page, "Fit operator")).toHaveCount(2);
      const other = await rightZoom.innerText();
      const initial = parseInt(await leftZoom.innerText(), 10);
      await left.getByLabel("Zoom in").click();
      await expect(leftZoom).toHaveText(`${initial + 25}%`);
      await expect(rightZoom).toHaveText(other);
      await left.getByRole("button", { name: "Open in Query Engine" }).click();
      await button(page, "Back to Simulator").click();
      await expect(button(page, "Play both")).toBeVisible();
      await expect(leftZoom).toHaveText(`${initial + 25}%`);
      await expect(rightZoom).toHaveText(other);
      await left.getByRole("button", { name: "Back to plan" }).click();
      await expect(leftZoom).toHaveText(overview);
      await expect(left.getByRole("slider")).toHaveValue("10");
      await expect(
        right.getByRole("button", { name: "Fit operator" }),
      ).toBeVisible();
    });
  }

  test.describe("narrow touch workspace", () => {
    test.use({
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    test("both lessons start collapsed and a tap opens the join inspector without seeking", async ({
      page,
    }) => {
      await page.goto(plans);
      for (const item of lessons) {
        await picker(page).selectOption(item.id);
        await expect(button(page, "Plan tree")).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        await compare(page).tap();
        await expect(button(page, "Plan tree")).toHaveCount(2);
        await expect(
          page.getByRole("navigation", { name: "Physical operator tree" }),
        ).toHaveCount(0);
        await button(page, "Single plan").tap();
      }
      await button(page, "First match").tap();
      const position = await step(page).inputValue();
      await button(page, "Inspect operator").tap();
      await expect(page.getByTestId("join-flow-scroll")).toBeVisible();
      await button(page, "Compact view").tap();
      await button(page, "Zoom in").tap();
      await button(page, "Fit operator").tap();
      const diagram = page.getByTestId("join-flow-scroll");
      await expect
        .poll(() => diagram.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      await button(page, "Back to plan").tap();
      await expect(step(page)).toHaveValue(position);
    });
  });

  test("lesson picker preserves separate primary layouts, comparison, focus, zoom and paused playheads", async ({
    page,
  }) => {
    await page.goto(plans);
    await selectLayout(page, mixed);
    await expect(button(page, "Plan tree")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await compare(page).click();
    const left = pane(page, mixed);
    const right = pane(page, ranges);
    const leftTree = left.getByRole("button", { name: "Plan tree" });
    await leftTree.click();
    await left.getByRole("slider").fill("6");
    await right.getByRole("slider").fill("12");
    await left.locator('[data-plan-node="partial-count"]').press("Enter");
    await right.getByLabel("Zoom in").click();
    await picker(page).selectOption(joinLesson.id);
    await expect(layout(page, ranges)).toBeChecked();
    await expect(step(page)).toHaveValue("0");
    await expect(button(page, "Plan tree")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await compare(page).click();
    const build = joinPane(page, mixed);
    const sorted = joinPane(page, ranges);
    await build.getByRole("slider").fill("10");
    await sorted.getByRole("slider").fill("14");
    await build.getByLabel("Zoom out").click();
    const zoom = await build.locator(".fp-zoom output").innerText();
    await sorted.locator('[data-tree-node="join"]').press("Enter");
    await expect(sorted.getByTestId("join-flow-scroll")).toBeVisible();
    await picker(page).selectOption(lesson.id);
    await expect(left.getByRole("slider")).toHaveValue("6");
    await expect(right.getByRole("slider")).toHaveValue("12");
    await expect(left.getByLabel("Operator details")).toContainText(
      "AggregateExec",
    );
    await left.getByRole("button", { name: "Back to plan" }).click();
    await expect(leftTree).toHaveAttribute("aria-expanded", "false");
    await expect(right.getByText("125%")).toBeVisible();
    await button(page, "Single plan").click();
    await expect(layout(page, mixed)).toBeChecked();
    await button(page, "Play").click();
    await expect(button(page, "Pause")).toBeVisible();
    await picker(page).selectOption(joinLesson.id);
    await expect(build.getByRole("slider")).toHaveValue("10");
    await expect(sorted.getByRole("slider")).toHaveValue("14");
    await expect(build.locator(".fp-zoom output")).toHaveText(zoom);
    await expect(sorted.getByTestId("join-flow-scroll")).toBeVisible();
    await button(page, "Play both").click();
    await expect(button(page, "Pause both")).toBeVisible();
    await build.getByRole("button", { name: "Open in Query Engine" }).click();
    await expect(layout(page, mixed)).toBeChecked();
    await expect(results(page)).toHaveCount(0);
    await button(page, "Back to Simulator").click();
    await expect(button(page, "Play both")).toBeVisible();
    await expect(button(page, "Play")).toHaveCount(2);
    await expect(build.locator(".fp-zoom output")).toHaveText(zoom);
    await expect(sorted.getByTestId("join-flow-scroll")).toBeVisible();
    await button(page, "Single plan").click();
    await expect(layout(page, ranges)).toBeChecked();
    await button(page, "Back to plan").click();
    await expect(button(page, "Plan tree")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await button(page, "Play").click();
    await picker(page).selectOption(lesson.id);
    await expect(button(page, "Play")).toBeVisible();
    await expect(layout(page, mixed)).toBeChecked();
    await picker(page).selectOption(joinLesson.id);
    await expect(button(page, "Play")).toBeVisible();
    await expect(layout(page, ranges)).toBeChecked();
  });

  test("sorted join buffers 22 matches, then returns one inspectable P1 batch before rewind", async ({
    page,
  }) => {
    await page.goto(
      `${plans}&lesson=${joinLesson.id}&layout=ranges&sampleVersion=1`,
    );
    const progress = page.getByLabel("Join progress");
    await button(page, "First match").click();
    await expect(progress).toContainText(
      "22 matched · 22 buffered · 0 returned",
    );
    const join = page.locator('[data-plan-node="join"]');
    await join.locator(":scope > [data-inspect-mark]").click();
    await expect(page.getByTestId("join-flow-scroll")).toBeVisible();
    await button(page, "Back to plan").click();
    await button(page, "First batch to MAX").click();
    await expect(progress).toContainText("132 returned to MAX");
    const batch = page.locator('[data-streams="join"] [data-batch-id]');
    await expect(batch).toHaveCount(1);
    await expect(batch).toHaveAttribute("data-batch-id", /P1/);
    const position = await step(page).inputValue();
    await batch.locator("[data-inspect-mark]").click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("columnheader", { name: "trips", exact: true }),
    ).toBeVisible();
    await expect(dialog.locator("tbody tr")).toHaveCount(132);
    await page.keyboard.press("Escape");
    await expect(batch).toBeFocused();
    await expect(step(page)).toHaveValue(position);
    await step(page).press("End");
    await expect(progress).toContainText("22 stations ready");
    await step(page).press("Home");
    await expect(step(page)).toHaveValue("0");
    await expect(progress).toContainText("0 matched");
    await expect(batch).toHaveCount(0);
  });

  test("join milestones distinguish buffered matches and return all 22 named stations in both layouts", async ({
    page,
  }) => {
    await page.goto(
      `${plans}&lesson=${joinLesson.id}&layout=ranges&sampleVersion=1`,
    );
    await expect(picker(page)).toHaveValue(joinLesson.id);
    await compare(page).click();
    await button(page, "75% of input rows").click();
    for (const side of [mixed, ranges]) {
      const progress = joinPane(page, side).getByLabel("Join progress");
      await expect(progress).toContainText("61,440");
      await expect(progress).toContainText(
        side === mixed ? "0 hourly counts" : "289 hourly counts",
      );
      await expect(progress).toContainText(
        side === mixed ? "0 matched" : "167 buffered",
      );
      await expect(progress).toContainText("0 returned to MAX");
    }
    const jump = page.getByLabel("Jump both to milestone");
    await jump.selectOption({ label: "First batch to MAX" });
    for (const side of [mixed, ranges]) {
      await expect(
        joinPane(page, side).locator('[data-plan-node="join"]'),
      ).toContainText("returned");
    }
    await jump.selectOption({ label: "All results" });
    for (const item of joinLesson.layouts) {
      const side = joinPane(page, item.label);
      await expect(side).toContainText("22 stations ready");
      await side.getByRole("button", { name: "View results" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator("tbody tr")).toHaveCount(22);
      await expect(dialog).toContainText("Dock 1");
      await expect(dialog).toContainText("1,366");
      await page.keyboard.press("Escape");
      await side.getByRole("button", { name: "View SQL & plan" }).click();
      await expect(dialog).toContainText(joinOverride);
      await expect(dialog).toContainText("HashJoinExec: mode=Partitioned");
      await page.keyboard.press("Escape");
      const expected = evidence(item.physicalPlan)
        .trim()
        .split("\n")
        .map((line) => line.trim().split(":")[0]);
      // The two HashJoin inputs are explicitly labelled in the teaching tree.
      const nodes = side.locator("[data-tree-node] strong");
      await expect(nodes).toHaveCount(expected.length);
      const labels = await nodes.allTextContents();
      expect(labels.filter((label) => /^(Build|Probe) · /.test(label))).toEqual(
        [
          `Build · ${expected[3]}`,
          `Probe · ${expected[item.rangeLayout ? 4 : 5]}`,
        ],
      );
      expect(
        labels.map((label) => label.replace(/^(Build|Probe) · /, "")),
      ).toEqual(expected);
    }
    const left = joinPane(page, mixed);
    const right = joinPane(page, ranges);
    const sortedPosition = await right.getByRole("slider").inputValue();
    await left.getByText("What if?", { exact: true }).click();
    await left
      .getByRole("checkbox", { name: "Simulate memory pressure" })
      .check();
    await expect(left.getByRole("slider")).toHaveValue("0");
    await left.getByRole("button", { name: "First flush" }).click();
    await expect(left.getByRole("slider")).not.toHaveValue("0");
    await expect(right.getByRole("slider")).toHaveValue(sortedPosition);
  });

  test("all four Compare callbacks open independent examples; fresh requests return to the exact single plan", async ({
    page,
  }) => {
    await page.goto(plans);
    for (const item of lessons) {
      await picker(page).selectOption(item.id);
      const override = item.id === joinLesson.id ? joinOverride : peakOverride;
      for (const choice of item.layouts) {
        await compare(page).click();
        const side =
          item.id === joinLesson.id
            ? joinPane(page, choice.label)
            : pane(page, choice.label);
        await side.getByRole("slider").fill("8");
        await side
          .getByRole("button", { name: "Open in Query Engine" })
          .click();
        await expect(sql(page)).toHaveValue(item.sql.text);
        await expect(page.getByLabel("Sample query")).toHaveValue(
          item.presetId,
        );
        await expect(page.getByLabel("Optimizer settings")).toHaveValue(
          override,
        );
        await expect(layout(page, choice.label)).toBeChecked();
        await expect(results(page)).toHaveCount(0);
        await button(page, "Run").click();
        await expect(results(page).locator("tbody tr")).toHaveCount(22);
        await simulate(page).click();
        await expect(picker(page)).toHaveValue(item.id);
        await expect(layout(page, choice.label)).toBeChecked();
        await expect(step(page)).toHaveValue("8");
        await button(page, "Back to query").click();
        await expect(results(page).locator("tbody tr")).toHaveCount(22);
        await sql(page).fill(
          `SELECT 1 AS ${choice.id}_${item.presetId.replaceAll("-", "_")}`,
        );
        await button(page, "Back to Simulator").click();
        await expect(picker(page)).toHaveValue(item.id);
      }
    }
    for (const item of lessons) {
      await picker(page).selectOption(item.id);
      for (const choice of item.layouts) {
        await layout(page, choice.label).click();
        await expect(layout(page, choice.label)).toBeChecked();
        await button(page, "Open in Query Engine").click();
        await expect(sql(page)).toHaveValue(
          `SELECT 1 AS ${choice.id}_${item.presetId.replaceAll("-", "_")}`,
        );
        await expect(results(page).locator("tbody tr")).toHaveCount(22);
        await button(page, "Restore lesson settings").click();
        await expect(sql(page)).toHaveValue(item.sql.text);
        await button(page, "Back to Simulator").click();
      }
    }
  });

  test("mobile join sample enters the selected layout and Back survives lesson changes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("./?tool=query");
    await page.getByLabel("Dataset").selectOption("bike-share");
    await page.getByLabel("Sample query").selectOption(joinLesson.presetId);
    await layout(page, mixed).check();
    await simulate(page).click();
    await expect(picker(page)).toHaveValue(joinLesson.id);
    await expect(layout(page, mixed)).toBeChecked();
    await expect(page.locator('[data-plan-node="join"]')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    await picker(page).selectOption(lesson.id);
    await expect(layout(page, ranges)).toBeChecked();
    await button(page, "Back to query").click();
    await expect(sql(page)).toHaveValue(joinLesson.sql.text);
    await expect(page.getByLabel("Optimizer settings")).toHaveValue(
      joinOverride,
    );
    await expect(results(page)).toHaveCount(0);
  });
}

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
    await button(page, lessonsLabel).click();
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
    `Could not load ${lessonsLabel}`,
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
