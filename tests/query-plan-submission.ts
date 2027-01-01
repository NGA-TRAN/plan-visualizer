import { expect, type Locator, type Page } from "@playwright/test";

// Ignore interpartition order, but keep duplicates and column positions.
export const rows = (table: Locator) =>
  table
    .locator("tbody tr")
    .evaluateAll((items) =>
      items
        .map((row) =>
          Array.from(row.querySelectorAll("td"), (cell) => cell.textContent),
        )
        .sort(),
    );

export const submissionButton = (page: Page, action = "Explain") =>
  page.getByRole("button", { name: `SQL & settings · ${action}`, exact: true });

export async function openSubmission(page: Page, action = "Explain") {
  const toggle = submissionButton(page, action);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const content = page.locator(
    `[id="${await toggle.getAttribute("aria-controls")}"]`,
  );
  await expect(
    content.getByRole("heading", { name: "Submitted SQL" }),
  ).toBeVisible();
  return content;
}
