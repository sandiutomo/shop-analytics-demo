import { describe, expect, it } from "vitest";

// analytics.ts reads `window` at module scope; stub it before importing.
(globalThis as Record<string, unknown>).window ??= globalThis;
const { googleTagScriptUrl } = await import("@/lib/analytics");

describe("googleTagScriptUrl (official fps.goog GTG shape)", () => {
  it("serves gtag.js at the measurement-path root, no suffix or query", () => {
    expect(googleTagScriptUrl("https://shop.example.com/metrics", "gtag/js", "G-D2CGQ5FX1Y")).toBe("https://shop.example.com/metrics/");
    expect(googleTagScriptUrl("https://shop.example.com/metrics/", "gtag/js", "G-D2CGQ5FX1Y")).toBe("https://shop.example.com/metrics/");
  });

  it("normalizes legacy /gtag/js-suffixed bases to the root", () => {
    expect(googleTagScriptUrl("https://shop.example.com/metrics/gtag/js", "gtag/js", "G-D2CGQ5FX1Y")).toBe("https://shop.example.com/metrics/");
    expect(googleTagScriptUrl("https://shop.example.com/metrics/gtm.js", "gtm.js", "GTM-ABC123")).toBe("https://shop.example.com/metrics/?id=GTM-ABC123");
  });

  it("passes the GTM container id as ?id= on the root", () => {
    expect(googleTagScriptUrl("https://shop.example.com/metrics", "gtm.js", "GTM-ABC123")).toBe("https://shop.example.com/metrics/?id=GTM-ABC123");
  });

  it("keeps a domain-root base at /", () => {
    expect(googleTagScriptUrl("https://shop.example.com", "gtag/js", "G-D2CGQ5FX1Y")).toBe("https://shop.example.com/");
  });

  it("rejects non-HTTPS and query-bearing bases", () => {
    expect(() => googleTagScriptUrl("http://shop.example.com/metrics", "gtag/js", "G-X")).toThrow();
    expect(() => googleTagScriptUrl("https://shop.example.com/metrics?id=G-X", "gtag/js", "G-X")).toThrow();
  });
});
