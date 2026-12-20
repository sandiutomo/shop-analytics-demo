import { describe, expect, it } from "vitest";
import type { Dispatch } from "@/lib/types";

// badges.ts imports PLATFORM_META from analytics.ts, which reads `window`
// at module scope; stub it before importing (same pattern as installCode.test).
(globalThis as Record<string, unknown>).window ??= globalThis;
const { computeAmBadge, computeEcBadge } = await import("@/lib/badges");

const disp = (p: Partial<Dispatch> & Pick<Dispatch, "platform">): Dispatch => ({ code: "", status: "sent", ...p });

describe("computeEcBadge", () => {
  it("stays bare when nothing is attached or no hit was observed yet", () => {
    expect(computeEcBadge([])).toBeNull();
    expect(computeEcBadge([disp({ platform: "ga4", status: "sent" })])).toBeNull();
    expect(computeEcBadge([disp({ platform: "ga4", status: "pending", ec: { attached: true, emPresent: false, errors: [] } })])).toBeNull();
    expect(computeEcBadge([disp({ platform: "ga4", status: "not_seen", ec: { attached: true, emPresent: false, errors: [] } })])).toBeNull();
  });

  it("green full name when a sent hit carried em", () => {
    const b = computeEcBadge([disp({ platform: "ga4", ec: { attached: true, emPresent: true, errors: [] } })]);
    expect(b?.label).toBe("Enhanced Conversion");
    expect(b?.color).toBe("#30D158");
    expect(b?.title).toContain("GA4: em on hit");
  });

  it("amber full name when EC was pushed but the sent hit carried no em", () => {
    const b = computeEcBadge([disp({ platform: "googleads", ec: { attached: true, emPresent: false, errors: [] } })]);
    expect(b?.label).toBe("Enhanced Conversion no em");
    expect(b?.color).toBe("#FF9F0A");
  });

  it("red error wins over a clean em, with decoded codes in the title", () => {
    const b = computeEcBadge([
      disp({ platform: "ga4", ec: { attached: true, emPresent: true, errors: [] } }),
      disp({ platform: "googleads", ec: { attached: true, emPresent: true, errors: [{ code: "ec.e3", label: "page is served over HTTP, not HTTPS" }] } }),
    ]);
    expect(b?.label).toBe("Enhanced Conversion error");
    expect(b?.color).toBe("#FF453A");
    expect(b?.title).toContain("ec.e3: page is served over HTTP, not HTTPS");
  });

  it("any clean em across platforms aggregates to green", () => {
    const b = computeEcBadge([
      disp({ platform: "ga4", ec: { attached: true, emPresent: false, errors: [] } }),
      disp({ platform: "googleads", ec: { attached: true, emPresent: true, errors: [] } }),
    ]);
    expect(b?.label).toBe("Enhanced Conversion");
    expect(b?.title).toContain("no em on hit yet");
    expect(b?.title).toContain("em on hit");
  });
});

describe("computeAmBadge", () => {
  it("stays bare when nothing is attached or no hit was observed", () => {
    expect(computeAmBadge([])).toBeNull();
    expect(computeAmBadge([disp({ platform: "fbpixel", status: "sent" })])).toBeNull();
    expect(computeAmBadge([disp({ platform: "fbpixel", status: "pending", am: { attached: true } })])).toBeNull();
    // Failed/blocked sends stay bare even though identifiers were attached
    // (server dummy-token purchase: payload recorded, badge hidden).
    expect(computeAmBadge([disp({ platform: "fbpixel", status: "blocked", am: { attached: true, emPresent: true, externalIdPresent: true } })])).toBeNull();
  });

  it("green full name when the sent hit carried em (external_id alongside or not)", () => {
    const b = computeAmBadge([disp({ platform: "fbpixel", am: { attached: true, emPresent: true, externalIdPresent: true } })]);
    expect(b?.label).toBe("Advanced Matching");
    expect(b?.color).toBe("#30D158");
    expect(b?.title).toContain("identifier on hit");
    const emOnly = computeAmBadge([disp({ platform: "fbpixel", am: { attached: true, emPresent: true } })]);
    expect(emOnly?.label).toBe("Advanced Matching");
  });

  it("amber only-ID when external_id landed but em did not", () => {
    const b = computeAmBadge([disp({ platform: "fbpixel", am: { attached: true, emPresent: false, externalIdPresent: true } })]);
    expect(b?.label).toBe("Advanced Matching only ID");
    expect(b?.color).toBe("#FF9F0A");
    expect(b?.title).toContain("external_id on hit");
  });

  it("amber no-ID when the sent hit carried neither identifier", () => {
    const b = computeAmBadge([disp({ platform: "fbpixel", am: { attached: true, emPresent: false, externalIdPresent: false } })]);
    expect(b?.label).toBe("Advanced Matching no ID");
    expect(b?.color).toBe("#FF9F0A");
    expect(b?.title).toContain("no AM identifiers on hit yet");
  });

  it("shows for any platform with attached identifiers, including Spotify", () => {
    const b = computeAmBadge([disp({ platform: "spotify", am: { attached: true, emPresent: true, externalIdPresent: true } })]);
    expect(b?.label).toBe("Advanced Matching");
    expect(b?.color).toBe("#30D158");
    expect(b?.title).toContain("Spotify:");
  });

  it("em wins over only-ID within the same event", () => {
    const b = computeAmBadge([
      disp({ platform: "fbpixel", am: { attached: true, emPresent: false, externalIdPresent: true } }),
      disp({ platform: "fbpixel", am: { attached: true, emPresent: true, externalIdPresent: true } }),
    ]);
    expect(b?.label).toBe("Advanced Matching");
  });
});
