import { describe, expect, it } from "vitest";
import { CircuitBreaker, signMediaPath, verifyMediaSignature, withRetry } from "../src/sdk";

describe("signMediaPath", () => {
  it("round-trips a valid signature", () => {
    const now = 1_700_000_000;
    const signed = signMediaPath("/api/stream/asset?episodeId=1", "secret", now + 60);
    const url = new URL(signed, "http://localhost");
    const unsigned = new URL(signed, "http://localhost");
    unsigned.searchParams.delete("exp");
    unsigned.searchParams.delete("sig");
    expect(
      verifyMediaSignature(
        `${unsigned.pathname}${unsigned.search}`,
        "secret",
        Number(url.searchParams.get("exp")),
        url.searchParams.get("sig")!,
        now
      )
    ).toBe(true);
    // Tampering with a query parameter must invalidate the signature.
    expect(
      verifyMediaSignature(
        "/api/stream/asset?episodeId=2",
        "secret",
        Number(url.searchParams.get("exp")),
        url.searchParams.get("sig")!,
        now
      )
    ).toBe(false);
  });

  it("rejects expired and tampered signatures", () => {
    const now = 1_700_000_000;
    const signed = signMediaPath("/api/stream/asset", "secret", now - 1);
    const url = new URL(signed, "http://localhost");
    expect(verifyMediaSignature(url.pathname, "secret", Number(url.searchParams.get("exp")), url.searchParams.get("sig")!, now)).toBe(false);
    expect(verifyMediaSignature("/api/stream/other", "secret", now + 60, url.searchParams.get("sig")!, now)).toBe(false);
    expect(verifyMediaSignature("/api/stream/asset", "wrong", now + 60, url.searchParams.get("sig")!, now)).toBe(false);
  });
});

describe("CircuitBreaker", () => {
  it("opens after the threshold and closes after reset", () => {
    let clock = 0;
    const breaker = new CircuitBreaker(2, 1000, () => clock);
    expect(breaker.canPass()).toBe(true);
    breaker.onFailure();
    expect(breaker.isOpen).toBe(false);
    breaker.onFailure();
    expect(breaker.isOpen).toBe(true);
    expect(breaker.canPass()).toBe(false);
    clock = 1000;
    expect(breaker.canPass()).toBe(true);
    clock = 0;
  });
});

describe("withRetry", () => {
  it("retries with backoff then succeeds", async () => {
    let calls = 0;
    const value = await withRetry("flaky", { retries: 2, backoffMs: 1, timeoutMs: 200 }, async () => {
      calls += 1;
      if (calls < 3) throw new Error("boom");
      return "ok";
    });
    expect(value).toBe("ok");
    expect(calls).toBe(3);
  });

  it("gives up after the retry budget", async () => {
    await expect(
      withRetry("always-bad", { retries: 1, backoffMs: 1, timeoutMs: 100 }, async () => {
        throw new Error("nope");
      })
    ).rejects.toThrow("nope");
  });
});
