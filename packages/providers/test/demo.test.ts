import { describe, expect, it } from "vitest";
import { DEMO_EPISODES_PER_SEASON, DEMO_SEASONS, DemoProvider, demoRef, streamForSlug } from "../src/demo";
import { ExternalProvider, buildRegistry, PROVIDER_SEEDS } from "../src/index";

describe("DemoProvider", () => {
  const provider = new DemoProvider();

  it("is deterministic per slug", () => {
    expect(streamForSlug("crimson-orbit")).toBe(streamForSlug("crimson-orbit"));
  });

  it("lists two seasons of twelve episodes", async () => {
    const episodes = await provider.getEpisodes("demo:sintel:sintel");
    expect(episodes).toHaveLength(DEMO_SEASONS * DEMO_EPISODES_PER_SEASON);
    expect(episodes.filter((episode) => episode.seasonNumber === 2)).toHaveLength(12);
    expect(episodes[0]!.ref).toBe(demoRef("sintel", 1, 1, "sintel"));
  });

  it("resolves a stream for an episode ref", async () => {
    const ref = demoRef("crimson-orbit", 1, 1);
    const stream = await provider.resolveStream(ref);
    expect(stream.external).toBe(false);
    expect(stream.variants.length).toBeGreaterThan(0);
    expect(stream.variants[0]!.hlsPath).toMatch(/^https:\/\//);
    expect(stream.subtitles.length).toBeGreaterThan(0);
  });

  it("rejects unknown stream keys", async () => {
    await expect(provider.resolveStream("demo:nope:slug:s1:e1")).rejects.toThrow(/Unknown demo stream/);
  });
});

describe("registry", () => {
  it("builds resilient providers from seed rows", () => {
    const registry = buildRegistry(PROVIDER_SEEDS, {
      S3_ENDPOINT: "http://localhost:9000",
      S3_ACCESS_KEY: "a",
      S3_SECRET_KEY: "b",
      S3_BUCKET: "bucket",
      S3_PUBLIC_URL: "http://localhost:9000/bucket"
    });
    expect(registry.get("demo")?.kind).toBe("DEMO");
    expect(registry.get("owned-media")?.kind).toBe("OWNED_MEDIA");
  });

  it("external provider only accepts https templates with an episode slot", async () => {
    const provider = new ExternalProvider("ext", "External", "https://embed.example/watch/{episode}");
    const stream = await provider.resolveStream("ep-1");
    expect(stream.external).toBe(true);
    expect(stream.embedUrl).toBe("https://embed.example/watch/ep-1");
    expect(await provider.healthCheck()).toBe(true);
    const broken = new ExternalProvider("ext", "External", "javascript:alert(1)");
    expect(await broken.healthCheck()).toBe(false);
  });
});
