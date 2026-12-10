import { describe, expect, it } from "vitest";
import { DEMO_CUSTOMER, DEMO_MATCH_DATA, effectiveMatchData, loadLastShipping, matchDataFromShipping, saveLastShipping, shippingDefaultsFromMatchData } from "@/lib/presets";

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
      { key: "email", value: "sari@example.com" },
      { key: "first_name", value: "Sari" },
      { key: "last_name", value: "Dewi Lestari" },
      { key: "city", value: "Bandung" },
      { key: "postal_code", value: "40115" },
      { key: "country", value: "ID" },
    ]);
    expect(matchDataFromShipping({ full_name: "", email: "", phone: "", city: "", postal_code: "", country: "Atlantis" })).toEqual([]);
  });
});

describe("shippingDefaultsFromMatchData (Config match data → checkout defaults)", () => {
  it("round-trips the demo persona, with country shown in full", () => {
    expect(shippingDefaultsFromMatchData(DEMO_MATCH_DATA)).toEqual({ ...DEMO_CUSTOMER, shipping_tier: "Standard" });
  });

  it("reflects an edited first_name in the checkout full name", () => {
    const rows = DEMO_MATCH_DATA.map((r) => (r.key === "first_name" ? { ...r, value: "Sandi" } : r));
    const defaults = shippingDefaultsFromMatchData(rows);
    expect(defaults.full_name).toBe("Sandi Santoso");
    expect(defaults.email).toBe(DEMO_CUSTOMER.email);
  });

  it("falls back per-field to the demo persona for missing rows", () => {
    const defaults = shippingDefaultsFromMatchData([{ key: "email", value: "new@example.com" }]);
    expect(defaults.email).toBe("new@example.com");
    expect(defaults.full_name).toBe(DEMO_CUSTOMER.full_name);
    expect(defaults.country).toBe(DEMO_CUSTOMER.country);
  });

  it("effectiveMatchData prefers saved rows when no last shipping exists", () => {
    const saved = [{ key: "first_name", value: "Sandi" }];
    expect(effectiveMatchData(saved)).toEqual(saved);
    expect(effectiveMatchData([])).toEqual(DEMO_MATCH_DATA);
    expect(effectiveMatchData()).toEqual(DEMO_MATCH_DATA);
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
