import { expect, test } from "@playwright/test";

test("a suggester can save, edit and clear menu highlights in the open detail modal", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  const restaurant = page.getByRole("button", { name: "View details for E2E Chophouse" });
  await restaurant.click();
  const heading = page.getByRole("heading", { name: "Menu highlights" });
  await expect(heading).toHaveCount(0);
  await page.getByRole("button", { name: "Add menu highlights" }).click();
  const editor = page.getByLabel("Menu highlights", { exact: true });
  const save = page.getByRole("button", { name: "Save highlights" });
  const text = "Dry-aged ribeye, creamed spinach and a warm skillet cookie to share.";
  await editor.fill(text);
  await page.screenshot({ path: testInfo.outputPath("menu-editor.png") });
  await save.click();
  await expect(heading).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("menu-detail.png") });

  await page.reload();
  await restaurant.click();
  await expect(page.getByText(text)).toBeVisible();
  const edit = page.getByRole("button", { name: "Edit menu highlights" });
  await edit.click();
  await expect(editor).toHaveValue(text);
  await editor.fill("Soup of the day");
  await save.click();
  await expect(page.getByText("Soup of the day")).toBeVisible();
  await edit.click();
  await editor.clear();
  await save.click();
  await expect(page.getByRole("button", { name: "Add menu highlights" })).toBeVisible();
  await expect(heading).toHaveCount(0);
});
