import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

declare global {
  interface Window {
    dumpDrawnText: string[];
  }
}

const dumpDirectory = "src/features/plan-visualizer/data/samples/plan-dumps/";
const readDump = (name: string) => readFileSync(dumpDirectory + name, "utf8");
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = [];
  errors.set(page, pageErrors);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.dumpDrawnText = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      text,
      x,
      y,
      maxWidth,
    ) {
      window.dumpDrawnText.push(text);
      if (maxWidth === undefined) original.call(this, text, x, y);
      else original.call(this, text, x, y, maxWidth);
    };
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function render(page: Page, expectedText: string) {
  await page.evaluate(() => {
    window.dumpDrawnText = [];
  });
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        (text) => window.dumpDrawnText.some((drawn) => drawn.includes(text)),
        expectedText,
      ),
    )
    .toBe(true);
  await expect(page.locator("#plan-input")).not.toHaveClass(/border-red-300/);
  await expect(page.getByRole("alert")).toHaveCount(0);
}

test("plan dumps render in normal, labels and heatmap modes", async ({
  page,
}, testInfo) => {
  await page.goto("./");
  await page.selectOption("#sample-encoded", "plan-dump-shuffle-three-tasks");
  await render(page, "NetworkShuffleExec");
  await page.screenshot({ path: testInfo.outputPath("dump-normal.png") });

  await page.getByRole("radio", { name: "Labels", exact: true }).check();
  await render(page, "elapsed_compute — ready");
  await page
    .getByRole("radio", { name: "Labels + heatmap", exact: true })
    .check();
  await page
    .getByRole("combobox", { name: "Color", exact: true })
    .selectOption("spectrum");
  await render(page, "Palette: spectrum");
  await page
    .getByRole("combobox", { name: "Metric", exact: true })
    .selectOption("output_rows");
  await render(page, "output_rows — ready");
  await page.screenshot({ path: testInfo.outputPath("dump-heatmap.png") });
});

test("plan dump heatmaps reopen from a share link", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  await page.selectOption("#sample-encoded", "plan-dump-tpcds-q78");
  await page
    .getByRole("radio", { name: "Labels + heatmap", exact: true })
    .check();
  await page
    .getByRole("combobox", { name: "Color", exact: true })
    .selectOption("spectrum");
  await render(page, "Palette: spectrum");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(
    page.getByText("Plan link copied!", { exact: true }).first(),
  ).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link.length).toBeLessThanOrEqual(32_000);
  await page.goto("./");
  await page.evaluate(() => {
    window.dumpDrawnText = [];
  });
  await page.goto("./" + new URL(link).hash);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.dumpDrawnText.some((text) => text.includes("Palette: spectrum")),
      ),
    )
    .toBe(true);
  await expect(page.locator("#plan-input")).toHaveValue(
    readDump("tpcds-q78.dump"),
  );
  console.log(`q78 heatmap share link: ${link.length} characters`);
});

test("pasted and uploaded plan dumps render", async ({ page }, testInfo) => {
  await page.goto("./");
  await page.locator("#plan-input").fill(readDump("tpcds-q78.dump"));
  await render(page, "SortPreservingMergeExec");
  await page.screenshot({ path: testInfo.outputPath("dump-q78.png") });

  await page
    .locator("#plan-file-upload")
    .setInputFiles(dumpDirectory + "single-stage.dump");
  await expect(page.locator("#plan-input")).toHaveValue(
    readDump("single-stage.dump"),
  );
  await render(page, "AggregateExec");
});

test("plan dumps visualize offline after the app is cached", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await expect(
    page.getByText("No Plan Visualized", { exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        ),
      );
    }
  });
  await context.setOffline(true);
  try {
    await page.reload();
    await page.selectOption("#sample-encoded", "plan-dump-tpcds-q78");
    await render(page, "SortPreservingMergeExec");
  } finally {
    await context.setOffline(false);
  }
});

test("a damaged plan dump reports an error instead of a diagram", async ({
  page,
}) => {
  await page.goto("./");
  const truncated = readDump("tpcds-q78.dump").trim().slice(0, 2000);
  await page.locator("#plan-input").fill(truncated);
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect(page.locator("#plan-input")).toHaveClass(/border-red-300/);
  await expect(
    page
      .getByRole("region", { name: "Execution plan input" })
      .getByRole("alert"),
  ).toContainText("Plan dump appears truncated or corrupted");
  await expect(
    page.getByText("No Plan Visualized", { exact: true }),
  ).toBeVisible();
});
