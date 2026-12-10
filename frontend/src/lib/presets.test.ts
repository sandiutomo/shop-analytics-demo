import { describe, expect, it } from "vitest";
import { DEMO_CUSTOMER, DEMO_MATCH_DATA, effectiveMatchData, ensureRequiredMatchKeys, loadLastShipping, matchDataFromShipping, normalizeMatchKey, normalizeMatchRows, saveLastShipping, shippingDefaultsFromMatchData } from "@/lib/presets";

describe("matchDataFromShipping", () => {
  it("derives the demo match-data seed from the shared persona", () => {
    expect(matchDataFromShipping(DEMO_CUSTOMER)).toEqual(DEMO_MATCH_DATA);
    expect(DEMO_MATCH_DATA).toContainEqual({ key: "country", value: "ID" });
  });

  it("splits the name, ISO-converts the country, and omits blanks", () => {
    expect(
      matchDataFromShipping({
        full_name: "Sari Dewi Lestari",
        email: " sari@example.com ",
        phone: "",
        city: "Bandung",
        postal_code: "40115",
        country: "Indonesia",
      }),
    ).toEqual([
      { key: "em", value: "sari@example.com" },
      { key: "fn", value: "Sari" },
      { key: "ln", value: "Dewi Lestari" },
      { key: "ct", value: "Bandung" },
      { key: "zp", value: "40115" },
      { key: "country", value: "ID" },
    ]);
    expect(matchDataFromShipping({ full_name: "", email: "", phone: "", city: "", postal_code: "", country: "Atlantis" })).toEqual([]);
  });
});

describe("shippingDefaultsFromMatchData (Config match data → checkout defaults)", () => {
  it("round-trips the demo persona, with country shown in full", () => {
    expect(shippingDefaultsFromMatchData(DEMO_MATCH_DATA)).toEqual({ ...DEMO_CUSTOMER, shipping_tier: "Standard" });
  });

  it("reflects an edited fn in the checkout full name (legacy first_name too)", () => {
    const rows = DEMO_MATCH_DATA.map((r) => (r.key === "fn" ? { ...r, value: "Sandi" } : r));
    const defaults = shippingDefaultsFromMatchData(rows);
    expect(defaults.full_name).toBe("Sandi Santoso");
    expect(defaults.email).toBe(DEMO_CUSTOMER.email);
    expect(shippingDefaultsFromMatchData([{ key: "first_name", value: "Sandi" }]).full_name).toBe("Sandi");
  });

  it("falls back per-field to the demo persona for missing rows", () => {
    const defaults = shippingDefaultsFromMatchData([{ key: "em", value: "new@example.com" }]);
    expect(defaults.email).toBe("new@example.com");
    expect(defaults.full_name).toBe(DEMO_CUSTOMER.full_name);
    expect(defaults.country).toBe(DEMO_CUSTOMER.country);
    // legacy long-form keys still resolve
    expect(shippingDefaultsFromMatchData([{ key: "email", value: "new@example.com" }]).email).toBe("new@example.com");
  });

  it("effectiveMatchData prefers saved rows when no last shipping exists", () => {
    expect(effectiveMatchData([{ key: "fn", value: "Sandi" }])).toEqual([{ key: "fn", value: "Sandi" }]);
    // legacy long-form saved rows canonicalize to the predefined short keys
    expect(effectiveMatchData([{ key: "first_name", value: "Sandi" }])).toEqual([{ key: "fn", value: "Sandi" }]);
    expect(effectiveMatchData([])).toEqual(DEMO_MATCH_DATA);
    expect(effectiveMatchData()).toEqual(DEMO_MATCH_DATA);
  });

  it("normalizeMatchKey/rows map legacy aliases, drop unknown keys, dedupe first-wins", () => {
    expect(normalizeMatchKey("email")).toBe("em");
    expect(normalizeMatchKey("phone_number")).toBe("ph");
    expect(normalizeMatchKey("user_id")).toBe("external_id");
    expect(normalizeMatchKey("loyalty_tier")).toBeUndefined();
    expect(normalizeMatchRows([
      { key: "email", value: "a@b.co" },
      { key: "em", value: "dup@example.com" },
      { key: "postal_code", value: "12190" },
      { key: "loyalty_tier", value: "gold" },
    ])).toEqual([
      { key: "em", value: "a@b.co" },
      { key: "zp", value: "12190" },
    ]);
    expect(normalizeMatchRows(null)).toEqual([]);
    expect(normalizeMatchRows(undefined)).toEqual([]);
  });

  it("ensureRequiredMatchKeys guarantees locked em/ph rows, values preserved", () => {
    expect(ensureRequiredMatchKeys(DEMO_MATCH_DATA)).toEqual(DEMO_MATCH_DATA);
    expect(ensureRequiredMatchKeys([{ key: "fn", value: "Sandi" }])).toEqual([
      { key: "em", value: "" },
      { key: "ph", value: "" },
      { key: "fn", value: "Sandi" },
    ]);
    // ph inserted right after an existing em row; legacy city canonicalizes to ct
    expect(ensureRequiredMatchKeys([{ key: "city", value: "Jakarta" }, { key: "email", value: "a@b.co" }])).toEqual([
      { key: "ct", value: "Jakarta" },
      { key: "em", value: "a@b.co" },
      { key: "ph", value: "" },
    ]);
    // phone_number alias canonicalizes to the single ph row (no duplicate)
    expect(ensureRequiredMatchKeys([{ key: "phone_number", value: "+62812" }])).toEqual([
      { key: "em", value: "" },
      { key: "ph", value: "+62812" },
    ]);
  });
});

describe("last shipping persistence", () => {
  it("is null before first checkout", () => {
    expect(loadLastShipping()).toBeNull();
  });

  const storageWorks = (() => {
    try {
      localStorage.setItem("__aura_probe__", "1");
      localStorage.removeItem("__aura_probe__");
      return true;
    } catch {
      return false; // node stub localStorage throws on access
    }
  })();

  it.skipIf(!storageWorks)("round-trips the last placed order's shipping", () => {
    const shipping = { ...DEMO_CUSTOMER, shipping_tier: "Express" as const };
    saveLastShipping(shipping);
    expect(loadLastShipping()).toEqual(shipping);
  });
});
