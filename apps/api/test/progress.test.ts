import { describe, expect, it } from "vitest";
import { computeProgress, progressPercent, resumePosition, sanitizePosition, timeLeft } from "@ssa/shared";

describe("progress math", () => {
  it("clamps positions", () => {
    expect(sanitizePosition(-5, 1440)).toBe(0);
    expect(sanitizePosition(2000, 1440)).toBe(1440);
    expect(sanitizePosition(Number.NaN, 1440)).toBe(0);
    expect(sanitizePosition(100, 0)).toBe(100);
  });

  it("marks complete at 92%", () => {
    expect(computeProgress(1325, 1440).completed).toBe(true);
    expect(computeProgress(1324, 1440).completed).toBe(false);
    expect(computeProgress(100, 0).completed).toBe(false);
  });

  it("resumes only past the minimum and below completion", () => {
    expect(resumePosition(3, 1440, false)).toBe(0);
    expect(resumePosition(300, 1440, false)).toBe(300);
    expect(resumePosition(300, 1440, true)).toBe(0);
    expect(resumePosition(1400, 1440, false)).toBe(0);
  });

  it("computes time left and percent", () => {
    expect(timeLeft(300, 1440)).toBe(1140);
    expect(progressPercent(720, 1440)).toBe(50);
    expect(progressPercent(100, 0)).toBe(0);
  });
});
