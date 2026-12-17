import { expect, test } from "@playwright/test";

test.describe("Auth, profiles & watchlist", () => {
  test("demo viewer signs in, picks a profile and sees a populated watchlist", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /Welcome back|Sign in/i }).first()).toBeVisible();
    const demoEmail = process.env.E2E_DEMO_EMAIL ?? process.env.SEED_DEMO_EMAIL;
    const demoPassword = process.env.E2E_DEMO_PASSWORD ?? process.env.SEED_DEMO_PASSWORD;
    test.skip(!demoEmail || !demoPassword, "Set E2E_DEMO_EMAIL/E2E_DEMO_PASSWORD (or SEED_DEMO_*) to run");
    await page.getByPlaceholder("you@example.com").fill(demoEmail!);
    await page.getByPlaceholder("Your password").fill(demoPassword!);
    await page.locator('button[type="submit"]').first().click();

    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });

    const gate = page.getByRole("dialog", { name: "Choose a profile" });
    if (await gate.isVisible().catch(() => false)) {
      await gate.getByText("Rin", { exact: true }).click();
      await expect(gate).toBeHidden({ timeout: 15_000 });
    }

    await page.goto("/watchlist");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Neon Skyline").first()).toBeVisible({ timeout: 20_000 });
  });

  test("protected pages redirect anonymous visitors to login", async ({ page }) => {
    await page.goto("/watchlist");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
  });

  test("signup validates a weak password", async ({ page }) => {
    await page.goto("/signup");
    await page.getByPlaceholder("What should we call you?").fill("Test Viewer");
    await page.getByPlaceholder("you@example.com").fill(`viewer-${Date.now()}@example.com`);
    await page.getByPlaceholder("At least 8 characters").fill("short");
    await page.locator("#auth-terms").check();
    const submit = page.locator('button[type="submit"]').first();
    if (await submit.isEnabled()) {
      await submit.click();
      await expect(page.getByRole("alert").first()).toBeVisible();
    }
  });
});
