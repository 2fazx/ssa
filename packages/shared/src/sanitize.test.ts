import { describe, expect, it } from "vitest";
import { hasAdMarkers, sanitizeAds } from "./sanitize";

const AD_MANIFEST = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:6",
  "#EXTINF:6.0,",
  "content-1.ts",
  "#EXT-X-DISCONTINUITY",
  "#EXT-X-CUE-OUT:30",
  "#EXTINF:6.0,",
  "ad-1.ts",
  "#EXTINF:6.0,",
  "ad-2.ts",
  "#EXT-X-CUE-IN",
  "#EXTINF:6.0,",
  "content-2.ts",
  "#EXT-X-DATERANGE:ID=\"ad-1\",CLASS=\"com.apple.hls.interstitial\",START-DATE=\"2026-01-01T00:00:00Z\"",
  "#EXTINF:6.0,",
  "content-3.ts",
  "#EXT-X-DATERANGE:ID=\"chapter\",CLASS=\"chapter\",START-DATE=\"2026-01-01T00:00:00Z\"",
  "#EXT-X-ENDLIST"
].join("\n");

describe("sanitizeAds", () => {
  it("drops cue-wrapped ad segments and the discontinuity before them", () => {
    const cleaned = sanitizeAds(AD_MANIFEST);
    expect(cleaned).toContain("content-1.ts");
    expect(cleaned).toContain("content-2.ts");
    expect(cleaned).toContain("content-3.ts");
    expect(cleaned).not.toContain("ad-1.ts");
    expect(cleaned).not.toContain("ad-2.ts");
    expect(cleaned).not.toContain("#EXT-X-CUE-OUT");
    expect(cleaned).not.toContain("#EXT-X-CUE-IN");
    expect(cleaned).not.toContain("#EXT-X-DISCONTINUITY");
    expect(cleaned).not.toContain("com.apple.hls.interstitial");
  });

  it("keeps legitimate chapter date ranges and segment counts", () => {
    const cleaned = sanitizeAds(AD_MANIFEST);
    expect(cleaned).toContain('CLASS="chapter"');
    expect(cleaned.match(/#EXTINF/g)?.length).toBe(3);
    expect(hasAdMarkers(cleaned)).toBe(false);
  });

  it("leaves an already-clean manifest unchanged", () => {
    const clean = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXTINF:4.0,", "a.ts", "#EXT-X-ENDLIST"].join("\n");
    expect(sanitizeAds(clean)).toBe(clean);
    expect(sanitizeAds("")).toBe("");
  });

  it("preserves CRLF endings", () => {
    const crlf = AD_MANIFEST.replace(/\n/g, "\r\n");
    const cleaned = sanitizeAds(crlf);
    expect(cleaned.includes("\r\n")).toBe(true);
    expect(cleaned.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
