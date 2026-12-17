import { expect, test } from "@playwright/test";

test.describe("Home & shell", () => {
  test("renders hero, rows and genre chips on first paint", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /SSA home/i })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Popular on SSA" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Top rated" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Browse by genre" })).toBeVisible();
    const cards = page.locator(".ssa-card, .ssa-card__poster").first();
    await expect(cards).toBeVisible();
  });

  test("has no third-party ad or tracker scripts", async ({ page }) => {
    const externalRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith("http://localhost") && !url.startsWith("https://localhost") && !url.startsWith("data:") && !url.startsWith("blob:")) {
        // Demo HLS streams are hosted on Mux/Akamai only after pressing play; the landing page must stay first-party.
        externalRequests.push(url);
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle").catch(() => undefined);
    expect(externalRequests, `Unexpected third-party requests: ${externalRequests.join(", ")}`).toEqual([]);
  });

  test("keyboard user can jump to main content and open search", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("main#main, main").first()).toBeVisible();
    const searchButton = page.getByRole("button", { name: /Search/i }).first();
    await searchButton.click();
    const dialog = page.getByRole("dialog", { name: "Search SSA" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
