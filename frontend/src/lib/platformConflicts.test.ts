import { describe, expect, it } from "vitest";
import { detectPlatformConflicts } from "@/lib/platformConflicts";
import type { Platform, PlatformSetting } from "@/lib/types";

const setting = (platform: Platform, patch: Partial<PlatformSetting> = {}): PlatformSetting => ({
  platform,
  analytics_id: "demo-123",
  ...patch,
});
const ids = (settings: PlatformSetting[]) => detectPlatformConflicts(settings).map((c) => c.id);

describe("platform conflicts (warnings only, never blocking)", () => {
  it("flags the shared _paq queue for Matomo + Piwik PRO", () => {
    expect(ids([setting("matomo"), setting("piwikpro")])).toContain("paq-shared");
    expect(ids([setting("matomo")])).not.toContain("paq-shared");
  });

  it("flags GA4 loaded both directly and via GTM (double pageviews)", () => {
    const conflicts = detectPlatformConflicts([setting("ga4"), setting("gtm")]);
    const hit = conflicts.find((c) => c.id === "ga4-gtm-double-pageview");
    expect(hit).toBeDefined();
    expect(hit?.platforms).toEqual(["ga4", "gtm"]);
    expect(hit?.detail).toMatch(/page_view/);
    expect(ids([setting("ga4"), setting("googleads")])).not.toContain("ga4-gtm-double-pageview");
  });

  it("flags 3+ session-replay tools, respecting toggles and sample rate", () => {
    const three = [setting("clarity"), setting("fullstory"), setting("contentsquare")];
    expect(ids(three)).toContain("replay-overload");
    expect(ids(three.slice(0, 2))).not.toContain("replay-overload");

    const oneOff = [setting("clarity"), setting("fullstory"), setting("contentsquare", { session_replay: false })];
    expect(ids(oneOff)).not.toContain("replay-overload");

    const zeroSample = [setting("clarity"), setting("fullstory"), setting("contentsquare", { replay_sample: 0 })];
    expect(ids(zeroSample)).not.toContain("replay-overload");

    // replay-capable but default-off tools count only when switched on
    const optedIn = [
      setting("clarity"),
      setting("mixpanel", { session_replay: true, replay_sample: 25 }),
      setting("posthog", { session_replay: true, replay_sample: 100 }),
    ];
    expect(ids(optedIn)).toContain("replay-overload");
    expect(ids(optedIn.map((s) => setting(s.platform)))).not.toContain("replay-overload");
  });

  it("does not flag duplicate identify — messy overlap is expected in the sandbox demo", () => {
    const stack = [setting("mixpanel"), setting("amplitude"), setting("posthog")];
    expect(ids(stack)).not.toContain("duplicate-identify");
    expect(detectPlatformConflicts(stack)).toEqual([]);
  });

  it("flags dual experiment tools and multiple tag managers", () => {
    expect(ids([setting("abtasty"), setting("statsig")])).toContain("dual-experiment");
    expect(ids([setting("gtm"), setting("tealium")])).toContain("multiple-tag-managers");
    expect(ids([setting("gtm")])).not.toContain("multiple-tag-managers");
  });

  it("stays quiet for a clean single-platform stack", () => {
    expect(detectPlatformConflicts([setting("ga4")])).toEqual([]);
    expect(detectPlatformConflicts([])).toEqual([]);
  });
});
