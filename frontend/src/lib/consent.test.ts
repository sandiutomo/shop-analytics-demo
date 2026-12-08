import { describe, expect, it } from "vitest";
import {
  consentFromTcfData,
  consentFromTcfPurposes,
  consentToTcfPurposes,
  DEFAULT_CONSENT,
  googleConsentSignals,
  normalizeConsent,
  purposeDecision,
} from "@/lib/consent";

describe("purpose-based consent", () => {
  it("migrates saved marketing consent to advertising and personalization", () => {
    expect(normalizeConsent({ analytics: true, marketing: false })).toEqual({
      necessary: true,
      analytics: true,
      advertising: false,
      personalization: false,
    });
  });

  it("requires every vendor purpose and holds until a choice exists", () => {
    expect(purposeDecision(["analytics", "advertising"], null)).toBeNull();
    expect(purposeDecision(["analytics", "advertising"], {
      necessary: true,
      analytics: true,
      advertising: false,
      personalization: true,
    })).toBe(false);
    expect(purposeDecision(["analytics", "advertising"], {
      necessary: true,
      analytics: true,
      advertising: true,
      personalization: false,
    })).toBe(true);
  });

  it("maps TCF purpose consent to and from the demo's purpose model", () => {
    const tcf = consentToTcfPurposes({
      necessary: true,
      analytics: true,
      advertising: true,
      personalization: false,
    });
    expect(tcf).toEqual({ 1: true, 2: true, 3: false, 4: false, 7: true, 9: true });
    expect(consentFromTcfPurposes(tcf)).toEqual({
      necessary: true,
      analytics: true,
      advertising: true,
      personalization: false,
    });
    expect(consentFromTcfData({
      gdprApplies: true,
      eventStatus: "useractioncomplete",
      purpose: { consents: { 9: true, 1: true, 2: true, 7: false, 3: true, 4: true } },
    })).toEqual({
      necessary: true,
      analytics: true,
      advertising: false,
      personalization: true,
    });
  });

  it("maps purposes to Google Consent Mode v2 signals", () => {
    expect(googleConsentSignals(DEFAULT_CONSENT)).toEqual({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      personalization_storage: "denied",
      functionality_storage: "granted",
      security_storage: "granted",
    });
    expect(googleConsentSignals({
      necessary: true,
      analytics: true,
      advertising: true,
      personalization: false,
    })).toMatchObject({
      analytics_storage: "granted",
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "denied",
      personalization_storage: "denied",
    });
  });
});
