import { describe, expect, it } from "vitest";
import { buildCookieExpiries, parseCookieNames } from "@/lib/demoReset";

describe("parseCookieNames", () => {
  it("parses and dedupes names, skipping junk", () => {
    expect(parseCookieNames("_ga=1; _fbp=2; _ga=3; ; =x; _ttp=4")).toEqual(["_ga", "_fbp", "_ttp"]);
    expect(parseCookieNames("")).toEqual([]);
  });
});

describe("buildCookieExpiries", () => {
  it("expires each cookie host-only and with Domain, at path=/", () => {
    const out = buildCookieExpiries("_ga=abc; _fbp=def", "shop.example.com");
    expect(out).toEqual([
      "_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/",
      "_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/; domain=shop.example.com",
      "_fbp=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/",
      "_fbp=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/; domain=shop.example.com",
    ]);
  });

  it("handles empty cookie jar and missing hostname", () => {
    expect(buildCookieExpiries("", "shop.example.com")).toEqual([]);
    expect(buildCookieExpiries("a=1", "")).toEqual([
      "a=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/",
    ]);
  });
});
