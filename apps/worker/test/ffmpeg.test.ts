import { describe, expect, it } from "vitest";
import { buildMasterPlaylist, renditionLadder } from "../src/ffmpeg";

describe("renditionLadder", () => {
  it("caps at the source height", () => {
    const ladder = renditionLadder(720, 1080);
    expect(ladder.map((entry) => entry.quality)).toEqual(["720p", "480p", "360p"]);
  });

  it("caps at the configured maximum", () => {
    const ladder = renditionLadder(2160, 1080);
    expect(ladder[0]!.quality).toBe("1080p");
    expect(ladder.at(-1)!.quality).toBe("360p");
  });

  it("always returns at least one rendition", () => {
    expect(renditionLadder(240, 1080)).toHaveLength(1);
    expect(renditionLadder(0, 1080)[0]!.quality).toBe("360p");
  });
});

describe("buildMasterPlaylist", () => {
  it("writes stream entries in order", () => {
    const playlist = buildMasterPlaylist([
      { quality: "720p", height: 720, bandwidth: 2_800_000, audioBitrate: 128_000 },
      { quality: "360p", height: 360, bandwidth: 800_000, audioBitrate: 96_000 }
    ]);
    expect(playlist.startsWith("#EXTM3U")).toBe(true);
    expect(playlist).toContain("RESOLUTION=1280x720");
    expect(playlist).toContain("720p/index.m3u8");
    expect(playlist.trim().split("\n").at(-1)).toBe("360p/index.m3u8");
  });
});
