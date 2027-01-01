import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectDiagram, useDownloads } from "./diagram";
import { alpha } from "./query-mode";

declare global {
  interface Window {
    planVizDrawnText: string[];
  }
}

const sampleDirectory = "src/features/plan-visualizer/data/samples/";
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = [];
  errors.set(page, pageErrors);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // Observe actual canvas text drawing, not merely the presence of a canvas.
  await page.addInitScript(() => {
    window.planVizDrawnText = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      text,
      x,
      y,
      maxWidth,
    ) {
      window.planVizDrawnText.push(text);
      if (maxWidth === undefined) {
        fillText.call(this, text, x, y);
      } else {
        fillText.call(this, text, x, y, maxWidth);
      }
    };
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function visualize(page: Page) {
  await page.evaluate(() => {
    window.planVizDrawnText = [];
  });
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.planVizDrawnText.some((text) => /Exec/.test(text)),
      ),
    )
    .toBe(true);
  await expect(
    page.getByText("Visualization Error", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("#plan-input")).not.toHaveClass(/border-red-300/);
}

test.describe("startup budget", () => {
  // Measure foreground loading separately from the offline cache download.
  test.use({ serviceWorkers: "block" });

  test("query URLs respect the build flag and cannot restore a missing result", async ({
    page,
  }) => {
    await page.goto("./?tool=query&view=plan");
    if (alpha) {
      await expect(page.getByText(/No query plan is available/)).toBeVisible();
      expect(page.workers()).toHaveLength(0);
      return;
    }
    await expect(page).toHaveTitle("Plan Visualizer");
    await expect(page.locator("#plan-input")).toBeVisible();
    await expect(page.getByText(/Query Engine/)).toHaveCount(0);
  });

  test("loads the input UI without loading the editor", async ({ page }) => {
    await page.goto("./", { waitUntil: "networkidle" });
    await expect(page.getByRole("combobox")).toHaveCount(5);
    for (const name of [
      "Single-node plans",
      "Custom plans",
      "Distributed plans",
      "Plans with metrics",
      "Encoded plans (beta)",
    ]) {
      await expect(
        page.getByRole("combobox", { name, exact: true }),
      ).toBeVisible();
    }
    await expect(page.locator('select[id^="sample-"] option')).toHaveCount(29);
    await expect(
      page.getByText("No Plan Visualized", { exact: true }),
    ).toBeVisible();
    const scripts = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((entry) => /\.js(?:$|\?)/.test(entry.name))
        .map((entry) => ({
          name: entry.name,
          bytes: (entry as PerformanceResourceTiming).decodedBodySize,
        })),
    );
    expect(scripts.length).toBeGreaterThan(0);
    expect(
      scripts.some((script) => script.name.includes("ExcalidrawEditor")),
    ).toBe(false);
    expect(
      scripts.reduce((total, script) => total + script.bytes, 0),
    ).toBeLessThan(600_000);
  });
});

test("tall plans get more space without overriding a manual zoom", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("./");
  const input = page.getByRole("region", { name: "Execution plan input" });
  const height = () => input.evaluate((el) => el.clientHeight);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.selectOption("#sample-single-node", "simple-filter");
  await visualize(page);
  const initial = await height();
  await expect(button("Auto size")).toBeDisabled();

  await page.selectOption("#sample-single-node", "tpch-q3");
  const source = await page.locator("#plan-input").inputValue();
  await visualize(page);
  await expect(button("Edit input")).toBeVisible();
  expect(await height()).toBeLessThan(initial - 100);
  const zoom = async () => parseInt(await button("Reset zoom").innerText());
  await expect.poll(zoom).toBeLessThan(30);
  const fitted = await zoom();
  expect(fitted).toBeGreaterThan(10);
  await button("Hide input").click();
  await expect(input).toBeHidden();
  await expect.poll(zoom).toBeGreaterThan(fitted);
  await button("Expand workspace").click();
  await expect(button("Restore workspace")).toBeFocused();
  await expect(page.getByRole("banner")).toBeHidden();
  await page.locator(".excalidraw .main-menu-trigger").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".excalidraw .dropdown-menu")).toBeHidden();
  await expect(button("Restore workspace")).toBeVisible();
  await button("Zoom in").click();
  await expect.poll(zoom).toBeGreaterThan(25);
  const manualZoom = await zoom();
  await page.keyboard.press("Escape");
  await expect(button("Expand workspace")).toBeFocused();
  await button("Show input").click();
  await button("Edit input").click();
  await expect.poll(height).toBe(initial);
  await expect(page.locator("#plan-input")).toHaveValue(source);
  // Excalidraw hides its zoom toolbar when the full editor makes the
  // canvas short. Read the zoom after returning to the larger canvas.
  await button("Auto size").click();
  await expect(button("Edit input")).toBeVisible();
  await expect(button("Reset zoom")).toHaveText(`${manualZoom}%`);
});

test("the divider remembers manual sizing until auto size is restored", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("./");
  const divider = page.getByRole("separator", { name: "Resize panels" });
  const height = async () =>
    Number(await divider.getAttribute("aria-valuenow"));
  await page.selectOption("#sample-single-node", "tpch-q3");
  const initial = await height();
  const box = (await divider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 64, {
    steps: 4,
  });
  await page.mouse.up();
  await expect.poll(height).toBe(initial - 64);
  await divider.press("ArrowDown");
  await expect.poll(height).toBe(initial - 40);
  await visualize(page);
  expect(await height()).toBe(initial - 40);
  await page.reload();
  await expect.poll(height).toBe(initial - 40);
  await divider.dblclick();
  await expect.poll(height).toBe(initial);
  await expect(page.getByRole("button", { name: "Auto size" })).toBeDisabled();
});

test("every built-in sample exports its expected operators and connected arrows", async ({
  page,
}) => {
  await page.addInitScript(useDownloads);
  await page.goto("./");
  const sampleOptions = page.locator('select[id^="sample-"] option');
  await expect(sampleOptions).toHaveCount(29);
  const samples = await sampleOptions.evaluateAll((options) =>
    options
      .map((option) => ({
        id: (option as HTMLOptionElement).value,
        menu: option.closest("select")!.id,
      }))
      .filter((option) => option.id),
  );
  expect(samples).toHaveLength(24);
  // Dumps are encoded, so the input text cannot be used as the reference.
  const dumps: Record<string, [number, string]> = {
    "plan-dump-single-stage": [3, "AggregateExec"],
    "plan-dump-shuffle-three-tasks": [14, "NetworkShuffleExec"],
    "plan-dump-tpcds-q78": [91, "NetworkBroadcastExec"],
  };
  for (const sample of samples) {
    await test.step(sample.id, async () => {
      await page.selectOption(`#${sample.menu}`, sample.id);
      const source = await page.locator("#plan-input").inputValue();
      await visualize(page);
      const { operators, labels } = await inspectDiagram(page);
      if (sample.menu === "sample-encoded") {
        const [count, marker] = dumps[sample.id];
        expect(operators).toHaveLength(count);
        expect(operators).toContain(marker);
        return;
      }
      const expected: string[] = source.match(/\b\w+Exec\b/g) ?? [];
      if (expected.includes("DistributedExec")) {
        // Stage and leaf wrappers are not drawn as operators. A stage may
        // draw the same physical operator once per task.
        const nodes = expected.filter(
          (name) => !["DistributedExec", "DistributedLeafExec"].includes(name),
        );
        expect(new Set(operators)).toEqual(new Set(nodes));
      } else {
        expect(operators.sort()).toEqual(expected.sort());
      }
      if (sample.id === "custom-unknown-operators") {
        expect(labels).toEqual(
          expect.arrayContaining([
            "MysteryMerge",
            "MysteryUnary",
            "MysteryLeaf",
            "MysteryBranch",
          ]),
        );
      }
    });
  }
});

test("renders uploaded files, dropped files and pasted text", async ({
  page,
}) => {
  await page.goto("./");
  const text = readFileSync(sampleDirectory + "simple-filter.sql", "utf8");
  await page
    .locator("#plan-file-upload")
    .setInputFiles(sampleDirectory + "simple-filter.sql");
  await expect(page.locator("#plan-input")).toHaveValue(text);
  await visualize(page);

  const dropped = readFileSync(sampleDirectory + "hash-join.sql", "utf8");
  const dataTransfer = await page.evaluateHandle((contents) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([contents], "dropped.sql", { type: "text/plain" }),
    );
    return transfer;
  }, dropped);
  await page.locator("#plan-input").dispatchEvent("drop", { dataTransfer });
  await expect(page.locator("#plan-input")).toHaveValue(dropped);
  await visualize(page);

  await page.locator("#plan-input").fill(text);
  await visualize(page);
});

test("summarizes declared range partitioning on distributed sources", async ({
  page,
}) => {
  await page.goto("./");
  await page.selectOption(
    "#sample-distributed",
    "distributed-dynamic-filter-range-join",
  );
  await visualize(page);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.planVizDrawnText.includes("output: Range, 2 partitions"),
      ),
    )
    .toBe(true);
});

test("applies light and dark theme styles to the app and editor", async ({
  page,
}) => {
  await page.goto("./");
  await page.selectOption("#sample-single-node", "simple-filter");
  await visualize(page);
  const themeBackground = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--color-background")
        .trim(),
    );
  await expect.poll(themeBackground).toBe("249 250 251");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect.poll(themeBackground).toBe("17 24 39");
  await expect(page.locator(".excalidraw")).toHaveClass(/theme--dark/);
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect.poll(themeBackground).toBe("249 250 251");
  await expect(page.locator(".excalidraw")).not.toHaveClass(/theme--dark/);
});

test("first visualization works offline after the app is cached", async ({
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
    await page.selectOption("#sample-single-node", "hash-join");
    await visualize(page);
    await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test("exports valid PNG, SVG and editable scene files", async ({ page }) => {
  await page.addInitScript(useDownloads);
  await page.goto("./");
  await page.selectOption("#sample-single-node", "simple-filter");
  await visualize(page);
  await page.getByTestId("main-menu-trigger").click();
  await page.getByText("Export image...", { exact: true }).click();

  for (const format of ["PNG", "SVG"]) {
    const downloaded = page.waitForEvent("download", { timeout: 15_000 });
    await page
      .getByRole("button", { name: `Export to ${format}`, exact: true })
      .click();
    const download = await downloaded;
    expect(await download.failure()).toBeNull();
    const path = await download.path();
    expect(path).not.toBeNull();
    const contents = readFileSync(path!);
    if (format === "PNG") {
      expect(contents.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    } else {
      expect(contents.toString()).toContain("<svg");
      expect(contents.toString()).toContain("FilterExec");
    }
  }

  await page.locator(".Modal__background").click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByTestId("main-menu-trigger").click();
  await page.getByText("Save to...", { exact: true }).click();
  const downloaded = page.waitForEvent("download", { timeout: 15_000 });
  await page.getByRole("button", { name: "Save to file", exact: true }).click();
  const download = await downloaded;
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  expect(path).not.toBeNull();
  const scene = JSON.parse(readFileSync(path!, "utf8"));
  expect(scene.type).toBe("excalidraw");
  expect(scene.elements.length).toBeGreaterThan(0);
});

test("standalone installation state settles without repeated updates", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = matchMedia(query);
      if (query === "(display-mode: standalone)") {
        Object.defineProperty(result, "matches", { value: true });
      }
      return result;
    };
  });
  await page.goto("./");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem("plan-visualizer-installation-state") ?? "{}",
          ).isInstalled,
      ),
    )
    .toBe(true);
  await page.selectOption("#sample-single-node", "simple-filter");
  await visualize(page);
});

test("keeps mobile navigation and visualization usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "Upload file", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Plan Visualizer", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close menu", exact: true }).click();
  await page.selectOption("#sample-single-node", "simple-filter");
  await page.getByRole("button", { name: "Visualize", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Scroll back to content" }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.planVizDrawnText.some((text) => /Exec/.test(text)),
      ),
    )
    .toBe(true);
});

test("sample menus keep one active choice and clear it after edits or uploads", async ({
  page,
}) => {
  await page.goto("./");
  await page.selectOption("#sample-single-node", "simple-filter");
  await page.selectOption("#sample-custom", "custom-wrapped-join");
  await expect(page.locator("#sample-single-node")).toHaveValue("");
  await expect(page.locator("#plan-input")).toHaveValue(
    readFileSync(sampleDirectory + "custom/inferred_collect_left.sql", "utf8"),
  );
  await page.selectOption(
    "#sample-distributed",
    "distributed-count-distinct-union-time-ranges",
  );
  await expect(page.locator("#sample-custom")).toHaveValue("");
  await expect(page.locator("#plan-input")).toHaveValue(
    readFileSync(
      sampleDirectory + "distributed/count_distinct_union_time_ranges.sql",
      "utf8",
    ),
  );
  await page.locator("#plan-input").fill("FilterExec: id@0 > 10");
  await expect(page.locator("#sample-distributed")).toHaveValue("");
  await page.selectOption("#sample-custom", "custom-unknown-operators");
  await page
    .locator("#plan-file-upload")
    .setInputFiles(sampleDirectory + "simple-filter.sql");
  await expect(page.locator("#sample-custom")).toHaveValue("");
  await expect(page.locator("#plan-input")).toHaveValue(
    readFileSync(sampleDirectory + "simple-filter.sql", "utf8"),
  );
});

test("all five sample menus and fitted diagrams work on narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  for (const [category, id] of [
    ["single-node", "hash-join"],
    ["custom", "custom-wrapped-join"],
    ["distributed", "distributed-shuffle-partial-reduce"],
    ["encoded", "plan-dump-single-stage"],
    ["metrics", "single-node-metrics"],
  ]) {
    await expect(page.locator(`#sample-${category}`)).toBeVisible();
    await page.selectOption(`#sample-${category}`, id);
    await visualize(page);
    await expect(
      page.getByRole("button", { name: "Scroll back to content" }),
    ).toHaveCount(0);
    const actions = await page
      .getByRole("button", { name: "Share", exact: true })
      .boundingBox();
    const canvas = await page.locator(".planviz-excalidraw").boundingBox();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    expect(actions).not.toBeNull();
    expect(canvas).not.toBeNull();
    expect(actions!.y + actions!.height).toBeLessThanOrEqual(canvas!.y);
  }
});
