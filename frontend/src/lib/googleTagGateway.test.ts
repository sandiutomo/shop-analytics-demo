import { describe, expect, it } from "vitest";

// analytics.ts reads `window` at module scope; stub it before importing.
(globalThis as Record<string, unknown>).window ??= globalThis;
const { gatewayValidationUrls, googleTagScriptUrl, validateGoogleTagGateway, DEFAULT_GOOGLE_TAG_GATEWAY_URL } = await import("@/lib/analytics");

describe("DEFAULT_GOOGLE_TAG_GATEWAY_URL", () => {
  it("points at the prod Vercel /metrics proxy and builds fps-root script URLs", () => {
    expect(DEFAULT_GOOGLE_TAG_GATEWAY_URL).toBe("https://shop-analytics-demo.vercel.app/metrics/");
    expect(googleTagScriptUrl(DEFAULT_GOOGLE_TAG_GATEWAY_URL, "gtag/js", "G-X")).toBe("https://shop-analytics-demo.vercel.app/metrics/");
    expect(googleTagScriptUrl(DEFAULT_GOOGLE_TAG_GATEWAY_URL, "gtm.js", "GTM-X")).toBe("https://shop-analytics-demo.vercel.app/metrics/?id=GTM-X");
  });
});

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

describe("gatewayValidationUrls + validateGoogleTagGateway", () => {
  it("builds the official /healthy and ?validate_geo=healthy probes", () => {
    expect(gatewayValidationUrls("https://shop-analytics-demo.vercel.app/metrics")).toEqual({
      healthy: "https://shop-analytics-demo.vercel.app/metrics/healthy",
      geo: "https://shop-analytics-demo.vercel.app/metrics/?validate_geo=healthy",
    });
    expect(gatewayValidationUrls("https://shop.example.com/metrics/")).toEqual(gatewayValidationUrls("https://shop.example.com/metrics"));
    expect(() => gatewayValidationUrls("http://shop.example.com/metrics")).toThrow();
  });

  const fakeResponse = (status: number, body: string) =>
    ({
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
    }) as Response;

  it("reports ok when both probes return 200 ok", async () => {
    const seen: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      seen.push(String(input));
      return fakeResponse(200, "ok");
    }) as typeof fetch;
    const result = await validateGoogleTagGateway("https://shop.example.com/metrics", fetcher);
    expect(seen.sort()).toEqual(["https://shop.example.com/metrics/healthy", "https://shop.example.com/metrics/?validate_geo=healthy"].sort());
    expect(result.healthy).toMatchObject({ ok: true, status: 200, detail: "ok" });
    expect(result.geo).toMatchObject({ ok: true, status: 200, detail: "ok" });
  });

  it("fails the geo check when fps returns 500 (missing geo headers)", async () => {
    const fetcher = (async (input: RequestInfo | URL) =>
      String(input).includes("validate_geo") ? fakeResponse(500, "Error 500") : fakeResponse(200, "ok")) as typeof fetch;
    const result = await validateGoogleTagGateway("https://shop.example.com/metrics", fetcher);
    expect(result.healthy.ok).toBe(true);
    expect(result.geo).toMatchObject({ ok: false, status: 500 });
    expect(result.geo.detail).toContain("HTTP 500");
  });

  it("reports a network error when the gateway is unreachable", async () => {
    const fetcher = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const result = await validateGoogleTagGateway("https://shop.example.com/metrics", fetcher);
    expect(result.healthy).toMatchObject({ ok: false, status: null });
    expect(result.geo).toMatchObject({ ok: false, status: null });
  });
});
