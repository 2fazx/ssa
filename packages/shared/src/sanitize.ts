// HLS manifest ad-marker scrubber.
// SSA never injects ads, but third-party manifests sometimes carry SCTE-35 cue
// ranges or ad-break segments. sanitizeAds() removes those markers and the
// media segments that sit inside an ad break so the player only sees content.

const CUE_START = /^#EXT-X-(CUE-OUT|CUE-OUT-CONT|SCTE35-OUT|SCTE35-CMD)(:|$)/i;
const CUE_END = /^#EXT-X-(CUE-IN|SCTE35-IN)(:|$)/i;
const AD_MARKER_TAG =
  /^#EXT-X-(CUE-OUT|CUE-OUT-CONT|CUE-IN|SCTE35-OUT|SCTE35-IN|SCTE35-CMD|ASSET|ASSET-LIST|LEGACY-AD|AD-MARKER)(:|$)/i;
const DATERANGE = /^#EXT-X-DATERANGE:/i;
const AD_CLASS = /(^|[,="\s])(com\.apple\.hls\.interstitial|ad|ads|advert|advertisement|preroll|midroll|postroll|sponsor|promo)([,="\s]|$)/i;
const DISCONTINUITY = /^#EXT-X-DISCONTINUITY$/i;

/**
 * Removes ad markers and ad-break media segments from an HLS playlist string.
 * Content outside cue ranges, including legitimate discontinuities, is kept
 * byte-for-byte. Line endings are preserved as found.
 */
export function sanitizeAds(manifest: string): string {
  if (!manifest) return manifest;
  const eol = manifest.includes("\r\n") ? "\r\n" : "\n";
  const lines = manifest.split(/\r?\n/);
  const out: string[] = [];

  let inAdBreak = false;
  // Pending discontinuity: dropped only if the ad break it precedes is stripped.
  let pendingDiscontinuity: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (CUE_START.test(trimmed)) {
      inAdBreak = true;
      pendingDiscontinuity = null;
      continue;
    }
    if (CUE_END.test(trimmed)) {
      inAdBreak = false;
      pendingDiscontinuity = null;
      continue;
    }
    if (DATERANGE.test(trimmed)) {
      const isInterstitial = /CLASS="com\.apple\.hls\.interstitial"/i.test(trimmed);
      const isAd = isInterstitial || AD_CLASS.test(trimmed);
      if (isAd) continue;
      if (pendingDiscontinuity !== null) {
        out.push(pendingDiscontinuity);
        pendingDiscontinuity = null;
      }
      out.push(line);
      continue;
    }
    if (AD_MARKER_TAG.test(trimmed)) continue;

    if (DISCONTINUITY.test(trimmed)) {
      if (inAdBreak) {
        pendingDiscontinuity = null;
      } else {
        // Hold it: it is dropped only when the next meaningful line is an ad cue.
        if (pendingDiscontinuity !== null) out.push(pendingDiscontinuity);
        pendingDiscontinuity = line;
      }
      continue;
    }

    if (inAdBreak) {
      // Swallow every segment/byte-range/tag belonging to the ad break.
      continue;
    }

    if (trimmed.startsWith("#")) {
      if (pendingDiscontinuity !== null) {
        out.push(pendingDiscontinuity);
        pendingDiscontinuity = null;
      }
      // EXT-X-DISCONTINUITY-SEQUENCE is a counter; leaving it untouched is safest.
      out.push(line);
      continue;
    }

    // Segment URI line: flush any held discontinuity before it.
    if (pendingDiscontinuity !== null) {
      out.push(pendingDiscontinuity);
      pendingDiscontinuity = null;
    }
    out.push(line);
  }

  // Trailing discontinuity with nothing after it is dropped.
  let result = out.join(eol);
  if (manifest.endsWith("\n") && !result.endsWith(eol)) result += eol;
  return result;
}

/** True when the manifest still carries any ad marker after scrubbing. */
export function hasAdMarkers(manifest: string): boolean {
  return manifest.split(/\r?\n/).some((rawLine) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith("#")) return false;
    if (AD_MARKER_TAG.test(line)) return true;
    if (DATERANGE.test(line)) return AD_CLASS.test(line);
    return false;
  });
}
