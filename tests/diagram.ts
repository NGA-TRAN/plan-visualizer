import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Exercise the real editor export, without opening a native file picker.
export function useDownloads() {
  for (const method of [
    "showSaveFilePicker",
    "showOpenFilePicker",
    "showDirectoryPicker",
  ]) {
    Reflect.deleteProperty(window, method);
  }
}

export async function exportScene(page: Page) {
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

type Element = {
  id: string;
  type: string;
  isDeleted?: boolean;
  text?: string;
  startBinding?: { elementId: string };
  endBinding?: { elementId: string };
};

// Compare operator occurrences, not just unique names. A diagram that drops
// one side of a self-join could otherwise pass by drawing a single scan.
export async function inspectDiagram(page: Page) {
  const { elements } = JSON.parse(await exportScene(page)) as {
    elements: Element[];
  };
  const live = elements.filter((e) => !e.isDeleted);
  const ids = new Set(live.map((e) => e.id));
  const arrows = live.filter((e) => e.type === "arrow");
  const dangling = arrows.filter(
    (arrow) =>
      !ids.has(arrow.startBinding?.elementId ?? "") ||
      !ids.has(arrow.endBinding?.elementId ?? ""),
  );
  expect(dangling).toEqual([]);
  const labels = live.flatMap((e) =>
    e.type === "text" && e.text ? [e.text] : [],
  );
  const operators = labels.flatMap((text) => text.match(/^\w+Exec\b/) ?? []);
  expect(operators.length).toBeGreaterThan(0);
  expect(arrows.length).toBeGreaterThanOrEqual(operators.length - 1);
  return { labels, operators };
}
