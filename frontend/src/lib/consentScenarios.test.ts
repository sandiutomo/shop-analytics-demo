import { describe, expect, it } from "vitest";
import { isConsentExpired, normalizeScenarioId, scenarioById } from "./consentScenarios";

describe("consent scenarios", () => {
  it("EU defaults deny everything optional (opt-in)", () => {
    const s = scenarioById("eu");
    expect(s.mode).toBe("opt-in");
    expect(s.defaultConsent).toEqual({ necessary: true, analytics: false, advertising: false, personalization: false });
  });

  it("US-CA defaults run analytics but not sale/share (opt-out)", () => {
    const s = scenarioById("us-ca");
    expect(s.mode).toBe("opt-out");
    expect(s.defaultConsent.analytics).toBe(true);
    expect(s.defaultConsent.advertising).toBe(false);
    expect(s.defaultConsent.personalization).toBe(false);
  });

  it("global defaults grant everything with no banner", () => {
    const s = scenarioById("global");
    expect(s.bannerVariant).toBe("none");
    expect(s.defaultConsent.advertising).toBe(true);
  });

  it("normalizes unknown ids to eu", () => {
    expect(normalizeScenarioId("us-ca")).toBe("us-ca");
    expect(normalizeScenarioId("mars")).toBe("eu");
    expect(normalizeScenarioId(null)).toBe("eu");
  });

  it("expiry only after the configured days", () => {
    const saved = "2026-01-01T00:00:00.000Z";
    const day = 24 * 60 * 60 * 1000;
    const t0 = Date.parse(saved);
    expect(isConsentExpired(saved, 0, t0 + 365 * day)).toBe(false);
    expect(isConsentExpired(saved, 30, t0 + 29 * day)).toBe(false);
    expect(isConsentExpired(saved, 30, t0 + 31 * day)).toBe(true);
    expect(isConsentExpired(null, 30, t0 + 31 * day)).toBe(false);
  });
});
