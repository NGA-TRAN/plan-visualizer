import { expect, test, type Locator, type Page } from "@playwright/test";
import { inspectDiagram, useDownloads } from "./diagram";
import { openSubmission, submissionButton } from "./query-plan-submission";

const starters = ["scan", "scan-filter", "scan-filter-project"];
const noSource = ["generated-series", "values"];
const bike = [
  "hourly-peak",
  "hourly-peak-join",
  "neighborhood-passes",
  "station-activity",
  "long-mornings",
];
const catalogs: { dataset: string; samples: string[]; layout?: string }[] = [
  {
    dataset: "tiny-shop",
    samples: [
      ...starters,
      "join-agg-sort",
      "filter-agg-sort",
      "join-project",
      "join-misses",
      ...noSource,
    ],
  },
  {
    dataset: "medium-shop",
    samples: [...starters, "region-totals", "tier-totals", "customer-orders"],
  },
  ...["2 mixed-station partitions", "4 sorted station ranges"].map(
    (layout) => ({
      dataset: "bike-share",
      layout,
      samples: bike,
    }),
  ),
];

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

// Query Engine paginates one table. Simulator paginates each partition
// independently. Keep duplicates, column order, nulls and 64-bit integers.
async function readPages(container: Locator, types: string[]) {
  const next = container.getByRole("button", { name: "Next", exact: true });
  const rows: string[] = [];
  for (;;) {
    const batch = await container.locator("tbody tr").evaluateAll(
      (items, types) =>
        items.map((row) =>
          JSON.stringify(
            Array.from(row.querySelectorAll("td"), (cell, i) => {
              if (cell.querySelector("i, em")) return null;
              const text = cell.textContent!;
              // Arrow prints whole floats as 40.0; the player prints 40.
              return types[i] === "Float64" ? text.replace(/\.0+$/, "") : text;
            }),
          ),
        ),
      types,
    );
    rows.push(...batch);
    if (!(await next.count()) || !(await next.isEnabled())) return rows;
    await next.click();
  }
}

async function readQueryResult(page: Page) {
  const table = page.getByRole("table", { name: "Query results" });
  await expect(table).toBeVisible();
  await expect(page.getByText(/Preview truncated/)).toHaveCount(0);
  const headers = await table.locator("th").allInnerTexts();
  const fields = headers.map((header) => {
    const [name, detail] = header.split("\n");
    return { name, type: detail.split(" · ")[0] };
  });
  const rows = await readPages(
    table.locator("../.."),
    fields.map((f) => f.type),
  );
  expect(rows.length).toBeGreaterThan(0);
  return { fields, rows: rows.sort() };
}

async function comparePlayback(
  page: Page,
  expected: Awaited<ReturnType<typeof readQueryResult>>,
) {
  const slider = page.getByRole("slider", { name: "Checkpoint" });
  await expect(slider).toHaveValue("0");
  await slider.press("End");
  const count = expected.rows.length;
  await expect(
    page.getByText(
      `${count} ${count === 1 ? "row" : "rows"} received · Complete`,
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  await button(page, "Inspect results").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const partitions = await dialog
    .locator("section")
    .filter({ has: page.locator("table") })
    .all();
  const actual: string[] = [];
  const headers = expected.fields.map(
    ({ name, type }, i) => `${name}@${i} ${type}`,
  );
  for (const part of partitions) {
    await expect(part.locator("th")).toHaveText(headers);
    actual.push(
      ...(await readPages(
        part,
        expected.fields.map((f) => f.type),
      )),
    );
  }
  expect(actual.sort()).toEqual(expected.rows);
  await page.keyboard.press("Escape");
}

async function checkDiagram(page: Page, action: string) {
  const pre = page.locator("pre:visible").first();
  const original = action === "Run" ? null : await pre.textContent();
  await button(page, "Visualize plan").click();
  await expect(
    page.locator(".excalidraw:visible canvas").first(),
  ).toBeVisible();
  const plan = await pre.innerText();
  if (original !== null) expect(plan).toBe(original);
  if (action === "Explain Analyze") {
    expect(plan).toContain("metrics=");
    await expect(
      page.getByRole("radio", { name: "Labels", exact: true }),
    ).toBeChecked();
    await page.getByRole("radio", { name: "Labels + heatmap" }).check();
    await button(page, "Redraw").click();
    await expect(button(page, "Redraw")).toBeDisabled();
  }
  const { operators, labels } = await inspectDiagram(page);
  const expected = plan
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/[:, ]/)[0]);
  expect(operators.sort()).toEqual(expected.sort());
  if (action === "Explain Analyze" && plan.includes("output_rows="))
    expect(labels.some((label) => label.includes("output_rows"))).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await button(page, "Back to query").click();
  return plan;
}

for (const { dataset, layout, samples } of catalogs) {
  for (const id of samples) {
    test(`${layout ?? dataset} / ${id}: visualize and simulate each submission`, async ({
      page,
    }) => {
      await page.addInitScript(useDownloads);
      await page.goto("./?tool=query");
      await page.getByLabel("Dataset").selectOption(dataset);
      const picker = page.getByLabel("Sample query");
      // A catalog addition must not silently miss this matrix.
      const options = await picker
        .locator("option:enabled")
        .evaluateAll((items) =>
          items.map((option) => (option as HTMLOptionElement).value),
        );
      expect(options.sort()).toEqual([...samples].sort());
      await picker.selectOption(id);
      if (layout) await page.getByRole("radio", { name: layout }).check();
      await page.getByLabel("Preview rows").fill("10000");
      const sql = await page.getByLabel("SQL draft").inputValue();
      await button(page, "Run").click();
      const expected = await readQueryResult(page);
      for (const action of ["Run", "Explain", "Explain Analyze"]) {
        await test.step(action, async () => {
          if (action !== "Run") await button(page, action).click();
          await expect(
            page.getByRole("heading", {
              name: new RegExp(
                `^${action === "Run" ? "Results" : action}( Data layout:|$)`,
              ),
            }),
          ).toBeVisible();
          const output =
            action === "Run"
              ? page.getByRole("table", { name: "Query results" })
              : page.locator("pre:visible").first();
          const original = await output.innerText();
          const plan = await checkDiagram(page, action);
          const simulate = button(page, "Simulate plan");
          const unsupported = dataset === "tiny-shop" && noSource.includes(id);
          if (unsupported)
            await expect(simulate).toHaveAccessibleDescription(
              /Playback needs a supported data source/,
            );
          await simulate.click();
          await expect(submissionButton(page, action)).toBeVisible();
          if (unsupported) {
            await expect(
              page.getByRole("heading", { name: "Simulation unavailable" }),
            ).toBeVisible();
            await expect(page.getByRole("alert")).toContainText(
              "UNSUPPORTED_SOURCE",
            );
            await expect(
              page.getByRole("slider", { name: "Checkpoint" }),
            ).toHaveCount(0);
          } else {
            const inputs = await openSubmission(page, action);
            expect(await inputs.locator("pre").nth(1).textContent()).toBe(plan);
            await submissionButton(page, action).click();
            await comparePlayback(page, expected);
          }
          await button(page, "Back to query").click();
          await expect(page.getByLabel("SQL draft")).toHaveValue(sql);
          await expect(picker).toHaveValue(id);
          if (layout)
            await expect(
              page.getByRole("radio", { name: layout }),
            ).toBeChecked();
          expect(await output.innerText()).toBe(original);
        });
      }
    });
  }
}
