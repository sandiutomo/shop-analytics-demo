import { describe, expect, it } from "vitest";
import { DEBUG_DEFAULT, DEBUG_HINT, debugOn, debugSupported } from "@/lib/platformDebug";
import type { Platform, PlatformSetting } from "@/lib/types";

const setting = (platform: Platform, debug_mode?: boolean | null): PlatformSetting => ({
  platform,
  analytics_id: "demo-123",
  debug_mode,
});

describe("platform debug mode", () => {
  it("only advertises vendors with a documented client-side debug flag", () => {
    expect(debugSupported("ga4")).toBe(true);
    expect(debugSupported("posthog")).toBe(true);
    expect(debugSupported("tiktok")).toBe(true);
    expect(debugSupported("onesignal")).toBe(true);
    expect(debugSupported("contentsquare")).toBe(true);
    expect(debugSupported("gtm")).toBe(false);
    expect(debugSupported("fbpixel")).toBe(false);
    expect(debugSupported("matomo")).toBe(false);
    expect(debugSupported("clarity")).toBe(false);
    expect(Object.keys(DEBUG_HINT).sort()).toEqual(Object.keys(DEBUG_DEFAULT).sort());
  });

  it("defaults debug ON for every supported platform; saved value still wins", () => {
    for (const platform of Object.keys(DEBUG_DEFAULT) as Platform[]) {
      expect(DEBUG_DEFAULT[platform], platform).toBe(true);
      expect(debugOn(setting(platform)), platform).toBe(true);
    }
    expect(debugOn(setting("ga4", false))).toBe(false);
    expect(debugOn(setting("contentsquare", false))).toBe(false);
    expect(debugOn(setting("gtm"))).toBe(false);
  });
});
