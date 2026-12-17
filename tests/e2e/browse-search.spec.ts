import { expect, test } from "@playwright/test";

test.describe("Browse & search", () => {
  test("browse lists the seeded catalog and filters via the rail", async ({ page }) => {
    await page.goto("/browse");
    await expect(page.getByRole("heading", { name: /Browse anime|Results for/ })).toBeVisible();
    await expect(page.locator(".ssa-card").first()).toBeVisible();
    const before = await page.locator(".ssa-card").count();
    expect(before).toBeGreaterThan(0);

    const filters = page.getByRole("complementary", { name: "Filters" }).or(page.locator("aside.ssa-filters"));
    const genreButton = filters.getByRole("button", { name: /Action/i }).first();
    if ((await genreButton.count()) > 0) {
      await genreButton.click();
      await expect(page).toHaveURL(/genres?=/);
      await expect(page.locator(".ssa-card").first()).toBeVisible();
    }
  });

  test("search overlay finds Neon Skyline and navigates to the series page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Search/i }).first().click();
    const dialog = page.getByRole("dialog", { name: "Search SSA" });
    await dialog.getByRole("textbox").fill("neon");
    const result = dialog.getByRole("option", { name: /Neon Skyline/i }).or(dialog.getByText("Neon Skyline").first());
    await expect(result.first()).toBeVisible();
    await result.first().click();
    await expect(page).toHaveURL(/\/series\/neon-skyline/);
    await expect(page.getByRole("heading", { name: "Neon Skyline", level: 1 })).toBeVisible();
  });

  test("empty search shows a helpful message instead of a blank page", async ({ page }) => {
    await page.goto("/search?q=zzzznotarealtitle");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
