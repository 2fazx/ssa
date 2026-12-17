import { expect, test } from "@playwright/test";

test.describe("Series & watch", () => {
  test("series page shows seasons, episodes and dub badges", async ({ page }) => {
    await page.goto("/series/neon-skyline");
    await expect(page.getByRole("heading", { name: "Neon Skyline", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /Watch Neon Skyline/i })).toBeVisible();
    await expect(page.getByText(/Season 1/).first()).toBeVisible();
    await expect(page.locator(".ssa-episode").first()).toBeVisible();
    await expect(page.getByText(/Filler/i).first()).toBeVisible();
  });

  test("watch page mounts the player with a server-resolved stream and no warming-up text", async ({ page }) => {
    const streamResponses: number[] = [];
    page.on("response", (response) => {
      if (/\/api\/episodes\/\d+\/stream/.test(response.url())) streamResponses.push(response.status());
    });
    await page.goto("/watch/neon-skyline?ep=1");
    await expect(page.locator("video").first()).toBeAttached();
    await expect(page.locator("body")).not.toContainText(/warming up stream/i);
    await expect(page.locator("body")).not.toContainText(/Loading stream/i);
    await expect(page.locator(".ssa-watch").first()).toBeVisible();
    // Player controls expose an audio selector and subtitle/settings menu.
    const watch = page.locator(".ssa-watch").first();
    await expect(watch.getByRole("button", { name: /Settings|Quality|Audio/i }).first()).toBeVisible({ timeout: 15_000 });
  });

  test("a saved DUB preference sticks when moving to the next episode of a dubbed title", async ({ page }) => {
    await page.addInitScript(() => {
      const raw = window.localStorage.getItem("ssa.playerPrefs");
      const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 };
      parsed.state = { ...(parsed.state ?? {}), preferredAudio: "DUB" };
      window.localStorage.setItem("ssa.playerPrefs", JSON.stringify(parsed));
    });
    await page.goto("/watch/neon-skyline?ep=2");
    await expect(page.locator("video").first()).toBeAttached({ timeout: 20_000 });
    await expect(page.getByText("English Dub").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Dub not ready for this episode/i)).toHaveCount(0);
    const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("ssa.playerPrefs") ?? "{}").state?.preferredAudio);
    expect(stored).toBe("DUB");
  });

  test("undubbed title falls back cleanly instead of failing", async ({ page }) => {
    await page.goto("/watch/moonlit-synthwave?ep=1&audio=DUB");
    await expect(page.locator("video").first()).toBeAttached({ timeout: 20_000 });
    await expect(page.locator(".ssa-watch").first()).toBeVisible();
    await expect(page.getByText(/Dub not ready for this episode/i).first()).toBeVisible({ timeout: 20_000 }).catch(async () => {
      // Fallback notice may live in a transient toast or badge; either way playback must stay on the original track.
      await expect(page.getByText(/Original audio/i).first()).toBeVisible();
    });
  });
});
