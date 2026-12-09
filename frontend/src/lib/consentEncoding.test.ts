import { describe, expect, it } from "vitest";
import {
  CONSENT_TYPE_ORDER,
  DECODER_EXAMPLES,
  GCD_EXAMPLES,
  gcdStateChar,
  decodeConsentParam,
  decodeGcd,
  decodeGcs,
  encodeGcs,
  consentCodesForUpdate,
  encodeGcd,
} from "@/lib/consentEncoding";

describe("gcs decoding", () => {
  it("decodes the four granted/denied combinations (G + constant 1 + ad + analytics)", () => {
    expect(decodeGcs("G100")).toMatchObject({ versionChar: "1", adStorage: { state: "denied" }, analyticsStorage: { state: "denied" } });
    expect(decodeGcs("G101")).toMatchObject({ adStorage: { state: "denied" }, analyticsStorage: { state: "granted" } });
    expect(decodeGcs("G110")).toMatchObject({ adStorage: { state: "granted" }, analyticsStorage: { state: "denied" } });
    expect(decodeGcs("G111")).toMatchObject({ adStorage: { state: "granted" }, analyticsStorage: { state: "granted" } });
  });

  it("treats '-' as not explicitly set and rejects malformed values", () => {
    expect(decodeGcs("G1--")?.adStorage.state).toBe("unset");
    expect(decodeGcs("G11")).toBeNull();
    expect(decodeGcs("1111")).toBeNull();
  });

  it("encodeGcs round-trips through decodeGcs", () => {
    for (const ad of [true, false]) {
      for (const analytics of [true, false]) {
        const decoded = decodeGcs(encodeGcs(ad, analytics));
        expect(decoded?.adStorage.state).toBe(ad ? "granted" : "denied");
        expect(decoded?.analyticsStorage.state).toBe(analytics ? "granted" : "denied");
      }
    }
  });
});

describe("consent update codes (gcs + gcd diagnostics)", () => {
  const denied = { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" } as const;
  const granted = { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" } as const;

  it("encodes allow-all after a denied default as the canonical r-string", () => {
    expect(consentCodesForUpdate(granted, denied)).toEqual({ gcs: "G111", gcd: "13r3r3r3r5l1" });
  });

  it("encodes analytics-only after a denied default (ads confirmed denied q, analytics r)", () => {
    const analyticsOnly = { ...denied, analytics_storage: "granted" } as const;
    expect(consentCodesForUpdate(analyticsOnly, denied)).toEqual({ gcs: "G101", gcd: "13q3r3q3q5l1" });
  });

  it("encodes deny-all confirmed by update, and advertising-only", () => {
    expect(consentCodesForUpdate(denied, denied)).toEqual({ gcs: "G100", gcd: "13q3q3q3q5l1" });
    const adsOnly = { ad_storage: "granted", analytics_storage: "denied", ad_user_data: "granted", ad_personalization: "denied" } as const;
    expect(consentCodesForUpdate(adsOnly, denied)).toEqual({ gcs: "G110", gcd: "13r3q3r3q5l1" });
  });

  it("encodes update-only (no consent default set) with the 1l1 trailer", () => {
    expect(encodeGcd(granted, null)).toBe("13n3n3n3n1l1");
    expect(encodeGcd(denied, null)).toBe("13m3m3m3m1l1");
    // every encoded gcd must round-trip through the decoder
    for (const code of [encodeGcd(granted, denied), encodeGcd(denied, null)])
      expect(decodeGcd(code)?.raw).toBe(code);
  });

  it("encodes granted-by-default then denied-by-update revocation (u pairs)", () => {
    expect(encodeGcd(denied, granted)).toBe("13u3u3u3u5l1");
  });
});

describe("gcd state characters", () => {
  it("matches the letters observed in live gtag.js hits (declare unset)", () => {
    // index = declare*16 + default*4 + update, each 1 unset / 2 denied / 3 granted
    expect(gcdStateChar("unset", "unset", "unset")).toBe("l");
    expect(gcdStateChar("unset", "denied", "unset")).toBe("p");
    expect(gcdStateChar("unset", "granted", "unset")).toBe("t");
    expect(gcdStateChar("unset", "denied", "denied")).toBe("q");
    expect(gcdStateChar("unset", "denied", "granted")).toBe("r");
    expect(gcdStateChar("unset", "granted", "denied")).toBe("u");
    expect(gcdStateChar("unset", "granted", "granted")).toBe("v");
  });
});

describe("gcd decoding", () => {
  it("decodes the all-denied plain-gtag.js string (pairs in ad, analytics, ad_user_data, ad_personalization order)", () => {
    const decoded = decodeGcd("13p3p3p3p5l1");
    expect(decoded?.prefixChar).toBe("1");
    expect(decoded?.types.map((t) => t.signal)).toEqual(CONSENT_TYPE_ORDER.map((t) => t.signal));
    expect(decoded?.types.every((t) => t.summary === "denied by default")).toBe(true);
    expect(decoded?.types.every((t) => t.delegatedBase === 0 && t.implicit === "granted")).toBe(true);
    expect(decoded?.trailer).toMatchObject({ consentDefaultActive: true, gpc: false, allowAdPersonalizationSignals: "unset", usedContainerScopedDefaults: false });
    expect(decoded?.trailer.containerDefaults).toEqual({ ad_storage: "unset", analytics_storage: "unset", ad_user_data: "unset" });
  });

  it("decodes granted-by-default and the unset state", () => {
    expect(decodeGcd("13t3t3t3t5l1")?.types.every((t) => t.summary === "granted by default")).toBe(true);
    const unset = decodeGcd("13l3l3l3l1l1");
    expect(unset?.types.every((t) => t.summary.startsWith("not set"))).toBe(true);
    expect(unset?.trailer.consentDefaultActive).toBe(false);
  });

  it("pinpoints the updated type in r/u pairs", () => {
    const granted = decodeGcd("13p3r3p3p5l1");
    expect(granted?.types[1]).toMatchObject({ signal: "analytics_storage", summary: "denied by default → granted by update", effective: "granted" });
    expect(granted?.types[0].summary).toBe("denied by default");
    const revoked = decodeGcd("13t3u3t3t5l1");
    expect(revoked?.types[1]).toMatchObject({ signal: "analytics_storage", summary: "granted by default → denied by update", effective: "denied" });
  });

  it("decodes q/v confirmed-by-update pairs", () => {
    expect(decodeGcd("13q3q3q3q5l1")?.types[0].summary).toBe("denied by default, confirmed by update");
    expect(decodeGcd("13v3v3v3v5l1")?.types[0].summary).toBe("granted by default, confirmed by update");
  });

  it("decodes the GTM-style 1p1p1p1p pattern (char 1 = no delegation, implicit unset)", () => {
    const decoded = decodeGcd("11p1p1p1p5l1");
    expect(decoded?.types.every((t) => t.pair === "1p" && t.implicit === "unset" && t.delegatedBase === 0)).toBe(true);
    expect(decoded?.types.every((t) => t.summary === "denied by default")).toBe(true);
  });

  it("decodes a delegated/implicit char (base 14 = delegated to ad_user_data, implicit unset -> 'V')", () => {
    const decoded = decodeGcd("1Vp3p3p3p5l1");
    expect(decoded?.types[0]).toMatchObject({ delegatedChar: "V", delegatedBase: 14, delegatedLabel: "delegated → ad_user_data", implicit: "unset" });
  });

  it("rejects wrong lengths and non-charset characters", () => {
    expect(decodeGcd("13p3p3p")).toBeNull();
    expect(decodeGcd("13p3p3p3p5l!")).toBeNull();
  });
});

describe("decodeConsentParam (paste-anything decoder)", () => {
  it("auto-detects gcs and gcd values and extracts them from hit URLs", () => {
    expect(decodeConsentParam("G111")).toMatchObject({ kind: "gcs" });
    expect(decodeConsentParam("13p3p3p3p5l1")).toMatchObject({ kind: "gcd" });
    const fromUrl = decodeConsentParam("https://www.google-analytics.com/g/collect?v=2&en=page_view&gcs=G101&gcd=13p3r3p3p5l1&gcu=1");
    expect(fromUrl).toMatchObject({ kind: "gcd" });
    expect(decodeConsentParam("gcs=G110")).toMatchObject({ kind: "gcs", adStorage: { state: "granted" } });
  });

  it("returns a helpful error for garbage", () => {
    const result = decodeConsentParam("hello world");
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect(result.message).toMatch(/doesn't look like/);
  });

  it("ships only examples that decode cleanly", () => {
    for (const value of DECODER_EXAMPLES) {
      expect(decodeConsentParam(value).kind, value).not.toBe("error");
    }
    for (const example of GCD_EXAMPLES) {
      expect(decodeGcd(example.value), example.value).not.toBeNull();
    }
  });
});
