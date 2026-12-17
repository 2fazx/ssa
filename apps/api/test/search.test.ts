import { describe, expect, it } from "vitest";
import { ageRatingRank, buildSearchFilters, mapMeiliHit, normalizeSearchQuery, parseEpisodeRanges, sqlOrderForSort } from "@ssa/shared";

describe("search helpers", () => {
  it("normalizes queries and rejects blanks", () => {
    expect(normalizeSearchQuery("  one   piece ")).toBe("one piece");
    expect(normalizeSearchQuery("   ")).toBeNull();
    expect(normalizeSearchQuery(undefined)).toBeNull();
  });

  it("builds Meilisearch filters", () => {
    const filters = buildSearchFilters({
      genres: ["Action", "Adventure"],
      season: "FALL",
      year: 2024,
      status: "AIRING",
      audio: "DUB",
      maxAgeRating: 13
    });
    expect(filters).toContain('(genres = "Action" OR genres = "Adventure")');
    expect(filters).toContain('season = "FALL"');
    expect(filters).toContain("year = 2024");
    expect(filters).toContain("ageRatingRank <= 13");
  });

  it("maps hits to cards", () => {
    const card = mapMeiliHit({
      id: 1,
      slug: "crimson-orbit",
      title: "Crimson Orbit",
      poster: "/art/p.webp",
      banner: "/art/b.webp",
      year: 2026,
      season: "WINTER",
      status: "AIRING",
      ratingAvg: 8.7,
      ageRating: "PG-13",
      episodeCount: 24,
      audioModes: ["SUB", "DUB"],
      genres: ["Action"],
      popularity: 100
    });
    expect(card.audioModes).toEqual(["SUB", "DUB"]);
    expect(card.genres).toEqual(["Action"]);
  });

  it("ranks age labels and orders sorts", () => {
    expect(ageRatingRank("G")).toBeLessThan(ageRatingRank("PG-13"));
    expect(ageRatingRank("R")).toBeGreaterThan(ageRatingRank("PG-13"));
    expect(sqlOrderForSort("az")).toEqual({ field: "title", direction: "asc" });
    expect(sqlOrderForSort("newest")).toEqual({ field: "year", direction: "desc" });
  });

  it("parses episode ranges", () => {
    expect(parseEpisodeRanges("1,2,5-8, 12")).toEqual([1, 2, 5, 6, 7, 8, 12]);
    expect(parseEpisodeRanges("8-5,bad")).toEqual([]);
  });
});
