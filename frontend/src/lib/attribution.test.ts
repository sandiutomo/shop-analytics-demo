import { describe, expect, it } from "vitest";
import {
  attributionEventParams,
  EMPTY_ATTRIBUTION,
  normalizeAttributionTouch,
  parseUtmParams,
  recordAttributionTouch,
} from "@/lib/attribution";

describe("UTM attribution", () => {
  it("reads supported UTM values and trims blanks", () => {
    expect(parseUtmParams(new URLSearchParams("utm_source=%20newsletter%20&utm_medium=email&utm_id=ignored"))).toEqual({
      utm_source: "newsletter",
      utm_medium: "email",
    });
    expect(parseUtmParams(new URLSearchParams("utm_campaign=%20%20"))).toBeNull();
  });

  it("keeps the first campaign and replaces the last campaign", () => {
    const first = normalizeAttributionTouch({ utm_source: "search", utm_medium: "cpc", utm_campaign: "spring" })!;
    const later = normalizeAttributionTouch({ utm_source: "email", utm_medium: "newsletter", utm_campaign: "retention" })!;
    const initial = recordAttributionTouch(EMPTY_ATTRIBUTION, first);
    const updated = recordAttributionTouch(initial, later);

    expect(updated).toEqual({ firstTouch: first, lastTouch: later });
  });

  it("adds last-touch UTM values and separate first/last touch fields to event payloads", () => {
    const state = recordAttributionTouch(
      { firstTouch: { utm_source: "search" }, lastTouch: { utm_source: "email", utm_campaign: "retention" } },
      { utm_source: "email", utm_campaign: "retention" },
    );

    expect(attributionEventParams(state)).toEqual({
      utm_source: "email",
      last_touch_utm_source: "email",
      first_touch_utm_source: "search",
      utm_campaign: "retention",
      last_touch_utm_campaign: "retention",
    });
  });
});
