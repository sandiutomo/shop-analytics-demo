import { describe, expect, it } from "vitest";
import { readAdobeVisitorId, readHeapVisitorId, readMoEngageDeviceId, readPiwikVisitorId } from "./analyticsIdentity";

describe("readPiwikVisitorId", () => {
  it("extracts the visitor ID from the matching Piwik cookie", () => {
    expect(readPiwikVisitorId("_pk_id.site-a.hash=visitor-a.123.456; _pk_id.site-b.hash=visitor-b.789.012", "site-b"))
      .toBe("visitor-b");
  });

  it("uses the only Piwik ID cookie when its site suffix differs", () => {
    expect(readPiwikVisitorId("_pk_id.other-site.hash=visitor-id.123.456", "configured-site"))
      .toBe("visitor-id");
  });

  it("supports the unsuffixed Piwik cookie name", () => {
    expect(readPiwikVisitorId("_pk_id=visitor-id.123.456", "configured-site"))
      .toBe("visitor-id");
  });

  it("does not attribute a visitor ID from another site when multiple Piwik cookies exist", () => {
    expect(readPiwikVisitorId("_pk_id.site-a.hash=visitor-a.123; _pk_id.site-b.hash=visitor-b.456", "site-c"))
      .toBeNull();
  });
});

describe("readHeapVisitorId", () => {
  it("extracts the Heap visitor userId from the matching v5 metadata cookie", () => {
    expect(readHeapVisitorId(
      "_hp5_meta.app-a=%7B%22userId%22%3A%221234%22%2C%22identity%22%3A%22customer-1%22%7D; _hp5_meta.app-b=%7B%22userId%22%3A%225678%22%7D",
      "app-b",
    )).toBe("5678");
  });

  it("supports the legacy Heap cookie and an unsuffixed single cookie", () => {
    expect(readHeapVisitorId("_hp2_id.app-a=%7B%22userId%22%3A9876%7D", "app-a")).toBe("9876");
    expect(readHeapVisitorId("_hp5_meta=%7B%22userId%22%3A%221234%22%7D", "unknown-app")).toBe("1234");
  });

  it("does not use a different Heap app cookie when multiple apps are present", () => {
    expect(readHeapVisitorId(
      "_hp5_meta.app-a=%7B%22userId%22%3A%221234%22%7D; _hp2_id.app-b=%7B%22userId%22%3A%225678%22%7D",
      "app-c",
    )).toBeNull();
  });
});

describe("readMoEngageDeviceId", () => {
  it("prefers the device ID cookie and falls back to the cross-subdomain device ID", () => {
    expect(readMoEngageDeviceId("moe_uuid=device-a; moe_d_d=device-b")).toBe("device-a");
    expect(readMoEngageDeviceId("moe_d_d=device-b")).toBe("device-b");
    expect(readMoEngageDeviceId("other=value")).toBeNull();
  });
});

describe("readAdobeVisitorId", () => {
  it("prefers the persistent ECID cookie then falls back to Analytics visitor cookies", () => {
    expect(readAdobeVisitorId("s_ecid=ecid-1; s_vi=visitor-1")).toEqual({ name: "s_ecid", value: "ecid-1" });
    expect(readAdobeVisitorId("s_vi=visitor-1; s_fid=fallback-1")).toEqual({ name: "s_vi", value: "visitor-1" });
    expect(readAdobeVisitorId("s_fid=fallback-1")).toEqual({ name: "s_fid", value: "fallback-1" });
    expect(readAdobeVisitorId("s_cc=true")).toBeNull();
  });
});
