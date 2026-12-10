import { describe, expect, it } from "vitest";
import {
  buildUserData,
  normalizePhoneE164,
  parseEcEm,
  splitFullName,
  toIsoCountryCode,
  userDataAllowed,
  userDataSupported,
} from "@/lib/userData";
import type { Consent } from "@/lib/types";

const granted: Consent = { necessary: true, analytics: true, advertising: true, personalization: true };
const denied: Consent = { necessary: true, analytics: false, advertising: false, personalization: false };

describe("buildUserData", () => {
  it("builds a full object from demo checkout shipping", () => {
    expect(
      buildUserData({
        full_name: "Budi Santoso",
        email: "  Budi@Example.COM ",
        phone: "+62 812-3456-7890",
        address: "Jl. Jend. Sudirman Kav. 52-53",
        city: "Jakarta Selatan",
        postal_code: "12190",
        country: "Indonesia",
      }),
    ).toEqual({
      email: "budi@example.com",
      phone_number: "+6281234567890",
      address: {
        first_name: "Budi",
        last_name: "Santoso",
        street: "Jl. Jend. Sudirman Kav. 52-53",
        city: "Jakarta Selatan",
        postal_code: "12190",
        country: "ID",
      },
    });
  });

  it("email alone is a valid payload (Google's preferred identifier)", () => {
    expect(buildUserData({ email: "a@b.co" })).toEqual({ email: "a@b.co" });
  });

  it("omits blank and invalid fields instead of sending them empty", () => {
    expect(buildUserData({ email: "not-an-email", phone: "call me", full_name: "  " })).toBeUndefined();
    expect(buildUserData({})).toBeUndefined();
    expect(buildUserData({ email: "a@b.co", phone: "123", country: "Atlantis" })).toEqual({ email: "a@b.co" });
  });

  it("splits multi-word names and keeps single names first-name only", () => {
    expect(splitFullName("Budi Santoso Wijaya")).toEqual({ first_name: "Budi", last_name: "Santoso Wijaya" });
    expect(splitFullName("Cher")).toEqual({ first_name: "Cher" });
    expect(splitFullName("")).toEqual({});
  });
});

describe("normalizePhoneE164", () => {
  it("accepts +E164, 00-prefix, and bare international digits", () => {
    expect(normalizePhoneE164("+6281234567890")).toBe("+6281234567890");
    expect(normalizePhoneE164("+62 812-3456-7890")).toBe("+6281234567890");
    expect(normalizePhoneE164("006281234567890")).toBe("+6281234567890");
    expect(normalizePhoneE164("6281234567890")).toBe("+6281234567890");
  });

  it("rejects local/short/non-numeric numbers", () => {
    expect(normalizePhoneE164("081234567890")).toBeUndefined(); // leading 0 trunk, not international
    expect(normalizePhoneE164("123")).toBeUndefined();
    expect(normalizePhoneE164("+0123456789")).toBeUndefined();
    expect(normalizePhoneE164("")).toBeUndefined();
    expect(normalizePhoneE164(undefined)).toBeUndefined();
  });
});

describe("toIsoCountryCode", () => {
  it("passes 2-letter codes through and maps common names", () => {
    expect(toIsoCountryCode("id")).toBe("ID");
    expect(toIsoCountryCode("Indonesia")).toBe("ID");
    expect(toIsoCountryCode("United States")).toBe("US");
    expect(toIsoCountryCode("Atlantis")).toBeUndefined();
    expect(toIsoCountryCode("")).toBeUndefined();
  });
});

describe("userDataAllowed consent gate", () => {
  it("supports GA4, Google Ads, and the advanced-matching ad pixels only", () => {
    expect(userDataSupported("ga4")).toBe(true);
    expect(userDataSupported("googleads")).toBe(true);
    expect(userDataSupported("fbpixel")).toBe(true);
    expect(userDataSupported("tiktok")).toBe(true);
    expect(userDataSupported("openai")).toBe(true);
    expect(userDataSupported("snappixel")).toBe(true);
    expect(userDataSupported("gtm")).toBe(false);
    expect(userDataSupported("mixpanel")).toBe(false);
    expect(userDataSupported("linkedin")).toBe(false);
    expect(userDataSupported("bingads")).toBe(false);
  });

  it("GA4 needs analytics granted, Ads needs advertising (ad_user_data) granted", () => {
    expect(userDataAllowed("ga4", granted, true)).toBe(true);
    expect(userDataAllowed("googleads", granted, true)).toBe(true);
    expect(userDataAllowed("ga4", { ...granted, analytics: false }, true)).toBe(false);
    expect(userDataAllowed("ga4", { ...granted, advertising: false }, true)).toBe(true);
    expect(userDataAllowed("googleads", { ...granted, advertising: false }, true)).toBe(false);
    expect(userDataAllowed("googleads", { ...granted, personalization: false }, true)).toBe(true);
    expect(userDataAllowed("ga4", denied, true)).toBe(false);
    expect(userDataAllowed("ga4", null, true)).toBe(false);
  });

  it("ad pixels need advertising (ad_user_data) granted, not analytics/personalization", () => {
    for (const p of ["fbpixel", "tiktok", "openai", "snappixel"] as const) {
      expect(userDataAllowed(p, granted, true)).toBe(true);
      expect(userDataAllowed(p, { ...granted, advertising: false }, true)).toBe(false);
      expect(userDataAllowed(p, { ...granted, analytics: false }, true)).toBe(true);
      expect(userDataAllowed(p, { ...granted, personalization: false }, true)).toBe(true);
      expect(userDataAllowed(p, null, true)).toBe(false);
      expect(userDataAllowed(p, null, false)).toBe(true);
    }
  });

  it("attaches freely when consent is not required, never for unsupported platforms", () => {
    expect(userDataAllowed("googleads", null, false)).toBe(true);
    expect(userDataAllowed("mixpanel", granted, true)).toBe(false);
  });
});

describe("parseEcEm (Google `em` error codes)", () => {
  it("absent/empty em → not present, no errors", () => {
    expect(parseEcEm(null)).toEqual({ present: false, errors: [] });
    expect(parseEcEm(undefined)).toEqual({ present: false, errors: [] });
    expect(parseEcEm("")).toEqual({ present: false, errors: [] });
  });

  it("decodes every documented error code with its meaning", () => {
    expect(parseEcEm("tv.1").errors).toEqual([{ code: "tv.1", label: "parameter present but empty" }]);
    expect(parseEcEm("e0").errors).toEqual([{ code: "e0", label: "a field failed formatting validation" }]);
    expect(parseEcEm("e1").errors[0]?.label).toContain("legacy");
    expect(parseEcEm("e2").errors[0]?.label).toContain("SHA256");
    expect(parseEcEm("e3").errors[0]?.label).toContain("HTTP");
  });

  it("collects multiple codes once, in order, case-insensitively", () => {
    expect(parseEcEm("E1,e3,e1").errors.map((e) => e.code)).toEqual(["e1", "e3"]);
    expect(parseEcEm("e0 tv.1").errors.map((e) => e.code)).toEqual(["e0", "tv.1"]);
  });

  it("hashed values are clean even when the hash contains e0-like substrings", () => {
    const hash = "e0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f";
    expect(parseEcEm(hash)).toEqual({ present: true, errors: [] });
  });
});
