import { describe, expect, it } from "vitest";
import { PLATFORM_ID_FORMATS, idFormatHint } from "@/lib/platformIdFormats";
import type { Platform } from "@/lib/types";

describe("platform ID format hints", () => {
  it("accepts each documented example", () => {
    for (const [platform, format] of Object.entries(PLATFORM_ID_FORMATS) as [Platform, NonNullable<(typeof PLATFORM_ID_FORMATS)[Platform]>][]) {
      expect(format.pattern.test(format.example), `${platform}: ${format.example}`).toBe(true);
    }
  });

  it("flags malformed values for well-known formats", () => {
    expect(idFormatHint("ga4", "UA-123456")).toBe("G-XXXXXXXXXX");
    expect(idFormatHint("gtm", "GTM_123")).toBe("GTM-XXXXXXX");
    expect(idFormatHint("mixpanel", "demo_mixpanel_token")).not.toBeNull();
    expect(idFormatHint("posthog", "my-project-key")).toBe("phc_XXXXXXXXXXXX");
    expect(idFormatHint("fbpixel", "pixel123")).toBe("123456789012345");
    expect(idFormatHint("spotify", "123456")).toBe("d0d9d414ee7043c990dae70d80c7694f");
    expect(idFormatHint("spotify_conversions", "123456")).toBe("d0d9d414ee7043c990dae70d80c7694f");
  });

  it("stays silent for valid, empty, or unlisted values", () => {
    expect(idFormatHint("ga4", "G-DEMO123456")).toBeNull();
    expect(idFormatHint("ga4", "  g-demo123456  ")).toBeNull();
    expect(idFormatHint("ga4", "")).toBeNull();
    expect(idFormatHint("ga4", "   ")).toBeNull();
    // Platforms without a confident public format never nag.
    expect(idFormatHint("simpleanalytics", "anything-goes")).toBeNull();
  });

  it("never overlaps the hard-validated fields (hints stay non-blocking)", () => {
    const hardValidated: Platform[] = [
      "statsig", "bingads", "abtasty", "piano", "googleads",
      "d365", "salesforcedatacloud", "salesforcemc", "adobelaunch", "fathom",
    ];
    for (const p of hardValidated) {
      if (p === "fathom") continue; // fathom ID itself is only a soft hint; its extra URL stays hard-validated
      expect(PLATFORM_ID_FORMATS[p], p).toBeUndefined();
    }
  });
});
