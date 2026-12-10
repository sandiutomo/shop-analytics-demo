import { describe, expect, it } from "vitest";
import { absUrl, isGatewayUrl, parseAutoHitNames, setGoogleTagGatewayUrl } from "./netmon";

describe("parseAutoHitNames", () => {
  it("finds GA4 automatic events in collect URLs and bodies", () => {
    expect(parseAutoHitNames("https://www.google-analytics.com/g/collect?v=2&en=session_start&gcs=G100")).toEqual(["session_start"]);
    expect(parseAutoHitNames("en=first_visit&en=user_engagement")).toEqual(["first_visit", "user_engagement"]);
  });

  it("ignores demo-dispatched custom events", () => {
    expect(parseAutoHitNames("en=page_view&en=purchase&en=view_item_list")).toEqual([]);
  });

  it("dedupes repeats within one hit", () => {
    expect(parseAutoHitNames("en=session_start en=session_start")).toEqual(["session_start"]);
  });
});

describe("isGatewayUrl (GTG transfer detection, all Google platforms)", () => {
  it("matches fps encoded collect + loader paths under a /metrics base", () => {
    setGoogleTagGatewayUrl("https://shop.example.com/metrics");
    expect(isGatewayUrl("https://shop.example.com/metrics/ga/g/c?v=2&tid=G-X")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/metrics/ag/g/c?v=2&tid=AW-X")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/metrics/?id=GTM-X")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/metrics/gtag/js?id=G-X")).toBe(true);
    expect(isGatewayUrl("https://www.google-analytics.com/g/collect?v=2")).toBe(false);
    expect(isGatewayUrl("https://shop.example.com/shop")).toBe(false);
    expect(isGatewayUrl("https://other.example.com/metrics/ga/g/c")).toBe(false);
  });

  it("matches encoded collect paths at a domain-root base", () => {
    setGoogleTagGatewayUrl("https://shop.example.com");
    expect(isGatewayUrl("https://shop.example.com/ga/g/c?v=2&tid=G-X")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/ag/g/c?v=2&tid=AW-X")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/g/collect?v=2")).toBe(true);
    expect(isGatewayUrl("https://shop.example.com/shop")).toBe(false);
  });

  it("absolutizes relative gateway collect URLs (gtag fetch/beacon use relative paths)", () => {
    (globalThis as Record<string, unknown>).location = { href: "https://shop.example.com/shop" };
    setGoogleTagGatewayUrl("https://shop.example.com/metrics");
    expect(absUrl("/metrics/ga/g/c?v=2&tid=G-X")).toBe("https://shop.example.com/metrics/ga/g/c?v=2&tid=G-X");
    expect(isGatewayUrl("/metrics/ga/g/c?v=2&tid=G-X")).toBe(true);
    expect(isGatewayUrl("/metrics/ag/g/c?v=2&tid=AW-X")).toBe(true);
    expect(isGatewayUrl("/shop")).toBe(false);
  });

  it("is false everywhere when gateway is unset", () => {
    setGoogleTagGatewayUrl(null);
    expect(isGatewayUrl("https://shop.example.com/metrics/ga/g/c")).toBe(false);
    expect(isGatewayUrl("https://www.google-analytics.com/g/collect")).toBe(false);
  });
});
