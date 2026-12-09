import { describe, expect, it } from "vitest";
import {
  amplitudeAutocaptureValue,
  autocaptureEnabled,
  autocaptureSupported,
  autocaptureValues,
  heapAutocaptureConfig,
  mixpanelAutocaptureValue,
} from "@/lib/platformAutocapture";
import type { Platform, PlatformSetting } from "@/lib/types";

const setting = (platform: Platform, autocapture_options?: Record<string, boolean> | null): PlatformSetting => ({
  platform,
  analytics_id: "demo-123",
  autocapture_options,
});

describe("platform autocapture", () => {
  it("only advertises vendors with per-type client switches", () => {
    expect(autocaptureSupported("mixpanel")).toBe(true);
    expect(autocaptureSupported("amplitude")).toBe(true);
    expect(autocaptureSupported("posthog")).toBe(true);
    expect(autocaptureSupported("heap")).toBe(true);
    expect(autocaptureSupported("ga4")).toBe(false);
    expect(autocaptureSupported("matomo")).toBe(false);
    expect(autocaptureSupported("clarity")).toBe(false);
  });

  it("resolves saved per-type values over defaults (all autocapture types off by default)", () => {
    expect(autocaptureEnabled(setting("posthog"), "autocapture")).toBe(false);
    expect(autocaptureEnabled(setting("posthog"), "capture_dead_clicks")).toBe(false);
    expect(autocaptureEnabled(setting("posthog", { autocapture: true }), "autocapture")).toBe(true);
    expect(autocaptureEnabled(setting("mixpanel"), "click")).toBe(false);
    expect(autocaptureEnabled(setting("mixpanel", { click: true }), "click")).toBe(true);
    expect(autocaptureEnabled(setting("heap"), "submit")).toBe(false);
    expect(autocaptureValues(setting("contentsquare"))).toEqual({});
    expect(autocaptureValues(setting("ga4"))).toEqual({});
  });

  it("builds each SDK's init value from the per-type choices", () => {
    expect(mixpanelAutocaptureValue(setting("mixpanel"))).toBe(false);
    expect(mixpanelAutocaptureValue(setting("mixpanel", { click: true, pageview: true }))).toEqual({
      pageview: "full-url",
      click: true,
      input: false,
      rage_click: false,
      dead_click: false,
      scroll: false,
      submit: false,
      page_leave: false,
    });
    expect(amplitudeAutocaptureValue(setting("amplitude"))).toBe(false);
    expect(amplitudeAutocaptureValue(setting("amplitude", { elementInteractions: true }))).toEqual({
      elementInteractions: true,
      pageViews: false,
      sessions: false,
      formInteractions: false,
      fileDownloads: false,
      attribution: false,
    });
    expect(heapAutocaptureConfig(setting("heap"))).toEqual({
      disablePageviewAutocapture: true,
      disableInteractionEvents: ["click", "change", "submit"],
    });
    expect(heapAutocaptureConfig(setting("heap", { pageview: false, change: false }))).toEqual({
      disablePageviewAutocapture: true,
      disableInteractionEvents: ["click", "change", "submit"],
    });
    expect(heapAutocaptureConfig(setting("heap", { click: true, change: true, submit: true }))).toEqual({
      disablePageviewAutocapture: true,
      disableInteractionEvents: [],
    });
  });
});
