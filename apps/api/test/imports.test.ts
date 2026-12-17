import { describe, expect, it } from "vitest";
import { normalizeTitle, parseMalExport } from "../src/services/imports";

const MAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<myanimelist>
  <myinfo><user_name>demo</user_name></myinfo>
  <anime>
    <series_animedb_id>21</series_animedb_id>
    <series_title><![CDATA[One Piece]]></series_title>
    <my_watched_episodes>1040</my_watched_episodes>
    <my_status>1</my_status>
  </anime>
  <anime>
    <series_animedb_id>52991</series_animedb_id>
    <series_title><![CDATA[Frieren: Beyond Journey's End]]></series_title>
    <my_watched_episodes>28</my_watched_episodes>
    <my_status>2</my_status>
  </anime>
  <anime>
    <series_title>Unknown &amp; Missing</series_title>
    <my_status>6</my_status>
  </anime>
</myanimelist>`;

describe("parseMalExport", () => {
  it("parses entries with statuses and progress", () => {
    const entries = parseMalExport(MAL_XML);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ malId: 21, title: "One Piece", watched: 1040, status: "WATCHING" });
    expect(entries[1]).toMatchObject({ title: "Frieren: Beyond Journey's End", watched: 28, status: "COMPLETED" });
    expect(entries[2]).toMatchObject({ malId: null, title: "Unknown & Missing", watched: 0, status: "PLANNED" });
  });

  it("returns an empty list for junk input", () => {
    expect(parseMalExport("<html>not a list</html>")).toEqual([]);
  });
});

describe("normalizeTitle", () => {
  it("folds case, punctuation and accents", () => {
    expect(normalizeTitle("Frieren: Beyond Journey's End")).toBe("frieren beyond journey s end");
    expect(normalizeTitle("Pokémon")).toBe("pokemon");
    expect(normalizeTitle("  ONE   PIECE ")).toBe("one piece");
  });
});
