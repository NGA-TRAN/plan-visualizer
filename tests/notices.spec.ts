import { expect, test } from "@playwright/test";
import { customPreview } from "./query-mode";
import { createRequire } from "node:module";
const { dependencies } = createRequire(import.meta.url)("../package.json");

test("host notices open separately, including offline, without losing the plan", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("./");
  await page.locator("#plan-input").fill("DataSourceExec: partitions=2");
  const link = page.getByRole("link", { name: "Third-party notices" });
  await expect(link).toHaveAttribute(
    "href",
    new URL("notices.html", baseURL).pathname,
  );
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  await context.setOffline(true);
  const tab = context.waitForEvent("page");
  await link.click();
  const notices = await tab;
  await expect(notices.getByRole("heading", { level: 1 })).toHaveText(
    "Third-party notices",
  );
  const content = await notices.locator("main").innerText();
  expect(content.match(/plan-viz@[\w.-]+/g)).toEqual([
    customPreview
      ? "plan-viz@0.1.36-parser.0"
      : `plan-viz@${dependencies["plan-viz"]}`,
  ]);
  for (const credit of [
    "Copyright (c) 2025 Plan Visualizer",
    "@excalidraw/excalidraw@0.18.1",
    "elkjs@0.9.3",
    "Copyright 2020 Google LLC",
    "Eclipse Public License - v 1.0",
    "emf-ecore-2.12.4-sources.jar",
    "org.eclipse.xtext.xbase.lib-2.28.0-sources.jar",
    "guava-gwt-31.1-jre-sources.jar",
    "gwt-user-2.10.0-sources.jar",
    "Assistant",
    "Zstandard",
  ]) {
    expect(content.includes(credit), `Missing credit: ${credit}`).toBe(true);
  }
  await expect(notices.locator("script")).toHaveCount(0);
  await notices.setViewportSize({ width: 360, height: 720 });
  expect(
    await notices.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await expect(page.locator("#plan-input")).toHaveValue(
    "DataSourceExec: partitions=2",
  );
});

test("a direct visit serves the static notices page without a service worker", async ({
  page,
}) => {
  const response = await page.goto("notices.html");
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Third-party notices",
  );
  await expect(page.getByRole("navigation")).toHaveAccessibleName(
    "Notice sections",
  );
  await page.getByRole("link", { name: "Fonts", exact: true }).click();
  await expect(page).toHaveURL(/notices\.html#fonts$/);
  await expect(
    page.getByRole("heading", { name: "Fonts", exact: true }),
  ).toBeInViewport();
  await expect(page.locator("main")).not.toContainText(
    /\/Users\/|\/home\/runner\//i,
  );
});
