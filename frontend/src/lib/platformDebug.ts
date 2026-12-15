import type { Platform, PlatformSetting } from "@/lib/types";

/**
 * Platforms whose browser SDK exposes a documented debug/logging switch.
 * Anything not listed here has no client-side debug flag (test-events panels,
 * extensions, or dashboard-side debugging only), so Config hides the toggle.
 */
// Debug defaults ON for every platform with a documented client-side debug flag.
export const DEBUG_DEFAULT: Partial<Record<Platform, boolean>> = {
  ga4: true,
  googleads: true,
  mixpanel: true,
  amplitude: true,
  posthog: true,
  adobe: true,
  adobelaunch: true,
  adobecja: true,
  adobejourneyoptimizer: true,
  braze: true,
  moengage: true,
  segment: true,
  tiktok: true,
  onesignal: true,
  contentsquare: true,
};

export const DEBUG_HINT: Partial<Record<Platform, string>> = {
  ga4: "Shows GA4 events in DebugView by adding debug_mode to the GA4 config and to every event (ep.debug_mode=true on /g/collect; Google Ads hits also carry _dbg=1). Debug mode never overrides consent: while Analytics consent is denied, Google sends only cookieless pings and hides debug events, so DebugView stays empty until consent is granted.",
  googleads: "Adds debug_mode to the Google tag config and purchase conversion (Ads hits then carry _dbg=1) for conversion diagnostics.",
  mixpanel: "Enables Mixpanel SDK debug logging in the browser console.",
  amplitude: "Sets the Amplitude SDK log level to debug.",
  posthog: "Enables PostHog's verbose debug logging.",
  adobe: "Turns on Adobe Web SDK (Alloy) debug output.",
  adobelaunch: "Calls _satellite.setDebug(true) to log Tags rule activity in the console.",
  adobecja: "Turns on Adobe Web SDK (Alloy) debug output.",
  adobejourneyoptimizer: "Turns on Adobe Web SDK (Alloy) debug output.",
  braze: "Enables Braze Web SDK logging.",
  moengage: "Enables MoEngage debug logs.",
  segment: "Calls analytics.debug() to log destination activity.",
  tiktok: "Calls ttq.debug(true) for TikTok pixel diagnostics.",
  onesignal: "Sets the OneSignal SDK log level to debug.",
  contentsquare: "Sets the _cs_debug=compressionDisabled cookie (session) so tag payloads are sent uncompressed for inspection. Sessions collected this way are filtered out of Session Replay.",
};

export const debugSupported = (platform: Platform): boolean => platform in DEBUG_HINT;

/** Saved value wins; null/undefined falls back to the platform default. */
export const debugOn = (setting: PlatformSetting): boolean =>
  setting.debug_mode ?? DEBUG_DEFAULT[setting.platform] ?? false;
