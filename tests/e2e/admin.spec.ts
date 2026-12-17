import { expect, test } from "@playwright/test";

test.describe("Admin console", () => {
  test("anonymous visit to /admin shows the admin sign-in form", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Admin sign in")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#admin-email")).toBeVisible();
    await expect(page.locator("#admin-password")).toBeVisible();
  });

  test("admin signs in and can open catalog, providers and flags", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(page.locator("#admin-email")).toBeVisible({ timeout: 15_000 });
    const adminEmail = process.env.E2E_ADMIN_EMAIL ?? process.env.SEED_ADMIN_EMAIL;
    const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD;
    test.skip(!adminEmail || !adminPassword, "Set E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD (or SEED_ADMIN_*) to run");
    await page.locator("#admin-email").fill(adminEmail!);
    await page.locator("#admin-password").fill(adminPassword!);
    await page.locator('button[type="submit"]').click();

    await expect(page.getByRole("heading", { name: /Overview|Dashboard|Good/i }).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/admin/anime");
    await expect(page.getByRole("heading", { name: /Anime catalog|Catalog/i }).first()).toBeVisible();
    await expect(page.getByText("Neon Skyline").first()).toBeVisible();

    await page.goto("/admin/providers");
    await expect(page.getByText("SSA Demo Library").first()).toBeVisible();

    await page.goto("/admin/flags");
    await expect(page.getByText("watch_party").first()).toBeVisible();

    await page.goto("/admin/audit");
    await expect(page.getByRole("heading", { name: /Audit log/i })).toBeVisible();
  });

  test("viewer account is rejected from the admin console", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(page.locator("#admin-email")).toBeVisible({ timeout: 15_000 });
    const demoEmail = process.env.E2E_DEMO_EMAIL ?? process.env.SEED_DEMO_EMAIL;
    const demoPassword = process.env.E2E_DEMO_PASSWORD ?? process.env.SEED_DEMO_PASSWORD;
    test.skip(!demoEmail || !demoPassword, "Set E2E_DEMO_EMAIL/E2E_DEMO_PASSWORD (or SEED_DEMO_*) to run");
    await page.locator("#admin-email").fill(demoEmail!);
    await page.locator("#admin-password").fill(demoPassword!);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("alert").or(page.locator(".adm-login__error")).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#admin-email")).toBeVisible();
  });
});
