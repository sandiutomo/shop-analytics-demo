import { describe, expect, it } from "vitest";
import type { PlatformSetting } from "@/lib/types";

// analytics.ts reads `window` at module scope; stub it before importing.
(globalThis as Record<string, unknown>).window ??= globalThis;
const { installCode, serverMode, serverEndpointPreview, SERVER_PLATFORMS } = await import("@/lib/analytics");

const user = { user_id: "cust_demo_1042" };

describe("serverMode", () => {
  it("is on only for the supported platforms with server_mode set", () => {
    expect(SERVER_PLATFORMS).toEqual(["fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe", "heap", "rybbit", "spotify_conversions", "spotify"]);
    for (const platform of SERVER_PLATFORMS) {
      expect(serverMode({ platform, analytics_id: "x", server_mode: true })).toBe(true);
      expect(serverMode({ platform, analytics_id: "x", server_mode: false })).toBe(false);
      expect(serverMode({ platform, analytics_id: "x" })).toBe(false);
    }
    expect(serverMode({ platform: "pinterest", analytics_id: "2612345678901", server_mode: true })).toBe(false);
  });
});

describe("server installCode", () => {
  it("shows server code with a token placeholder and never the saved token", () => {
    const meta: PlatformSetting = { platform: "fbpixel", analytics_id: "123456789012345", server_mode: true, server_token: "tok-secret-123" };
    const out = installCode(meta, user);
    expect(out).toContain("graph.facebook.com/v21.0/123456789012345/events");
    expect(out).toContain("<META_ACCESS_TOKEN>");
    expect(out).not.toContain("tok-secret-123");
    expect(out).not.toContain("fbq('init'");
    expect(out).toContain("no Meta tag loads");
    expect(out).toContain('"s2s_event": true');
    expect(out).not.toContain("test_event_code");
  });

  it("adds the top-level test_event_code to the Meta snippet only when saved", () => {
    const withCode = installCode({ platform: "fbpixel", analytics_id: "123456789012345", server_mode: true, test_event_code: "TEST12345" }, user);
    expect(withCode).toContain('"test_event_code": "TEST12345"');
    expect(withCode).toContain("Test Events");
    // The token still stays a placeholder beside it.
    expect(withCode).toContain("<META_ACCESS_TOKEN>");
  });

  it("shows each vendor API endpoint in Server mode", () => {
    expect(installCode({ platform: "tiktok", analytics_id: "C4DEMO", server_mode: true }, user)).toContain("business-api.tiktok.com/openapi/v1.3/event/track/");
    expect(installCode({ platform: "ga4", analytics_id: "G-DEMO123", server_mode: true }, user)).toContain("google-analytics.com/mp/collect");
    expect(installCode({ platform: "mixpanel", analytics_id: "proj-token", server_mode: true }, user)).toContain("api.mixpanel.com/track");
    expect(installCode({ platform: "mixpanel", analytics_id: "proj-token", server_mode: true }, user)).toContain("base64");
    expect(installCode({ platform: "amplitude", analytics_id: "amp-key", server_mode: true }, user)).toContain("api2.amplitude.com/2/httpapi");
    expect(installCode({ platform: "amplitude", analytics_id: "amp-key", server_mode: true }, user)).toContain('"api_key": "amp-key"');
    expect(installCode({ platform: "posthog", analytics_id: "phc_demo", server_mode: true }, user)).toContain("us.i.posthog.com/capture/");
    expect(installCode({ platform: "posthog", analytics_id: "phc_demo", server_mode: true, extra: "https://eu.posthog.com|company:acme" }, user)).toContain("eu.posthog.com/capture/");
    expect(installCode({ platform: "umami", analytics_id: "web-123", server_mode: true }, user)).toContain("cloud.umami.is/api/send");
    expect(installCode({ platform: "umami", analytics_id: "web-123", server_mode: true, extra: "https://umami.example.com/script.js" }, user)).toContain("umami.example.com/api/send");
    expect(installCode({ platform: "adobe", analytics_id: "ds-123", server_mode: true }, user)).toContain("edge.adobedc.net/v2/interact");
    expect(installCode({ platform: "adobe", analytics_id: "ds-123", server_mode: true }, user)).toContain('"x-adobe-edge-configuration-id": "ds-123"');
  });

  it("shows the Braze REST snippet with a token placeholder, never the saved key", () => {
    const out = installCode({ platform: "braze", analytics_id: "app-key", server_mode: true, server_token: "braze-secret-123", extra: "sdk.iad-01.braze.com" }, user);
    expect(out).toContain("rest.iad-01.braze.com/users/track");
    expect(out).toContain('"Authorization": "Bearer <BRAZE_REST_API_KEY>"');
    expect(out).not.toContain("braze-secret-123");
    expect(out).not.toContain("braze.initialize");
    expect(serverEndpointPreview({ platform: "braze", analytics_id: "app-key", server_mode: true, extra: "sdk.eu01.braze.com" })).toContain("rest.eu01.braze.com/users/track");
  });

  it("endpoint previews redact credentials", () => {
    expect(serverEndpointPreview({ platform: "fbpixel", analytics_id: "123", server_mode: true, server_token: "tok-secret-123" })).toContain("access_token=***");
    expect(serverEndpointPreview({ platform: "ga4", analytics_id: "G-1", server_mode: true, server_token: "tok-secret-123" })).toContain("api_secret=***");
    // Debug still posts to the regular collection endpoint; debug_mode rides in the params.
    expect(serverEndpointPreview({ platform: "ga4", analytics_id: "G-1", server_mode: true, debug_mode: true })).toContain("/mp/collect");
    expect(serverEndpointPreview({ platform: "ga4", analytics_id: "G-1", server_mode: true, debug_mode: true })).not.toContain("/debug/mp/collect");
    expect(installCode({ platform: "ga4", analytics_id: "G-DEMO123", server_mode: true, debug_mode: true }, user)).toContain('"debug_mode": true');
    expect(serverEndpointPreview({ platform: "fbpixel", analytics_id: "123", server_mode: true, server_token: "tok-secret-123" })).not.toContain("tok-secret-123");
  });

  it("browser mode still installs the tag", () => {
    expect(installCode({ platform: "fbpixel", analytics_id: "123456789012345" }, user)).toContain("fbq('init'");
    expect(installCode({ platform: "ga4", analytics_id: "G-DEMO123" }, user)).toContain("gtag('config'");
  });

  it("opts out of autoConfig before init in the browser snippet (no automatic events)", () => {
    const out = installCode({ platform: "fbpixel", analytics_id: "123456789012345" }, user);
    const setAt = out.indexOf("fbq('set', 'autoConfig', false, '123456789012345')");
    const initAt = out.indexOf("fbq('init'");
    expect(setAt).toBeGreaterThan(-1);
    expect(initAt).toBeGreaterThan(setAt);
  });

  it("adds test_event_code to the browser PageView track only when saved", () => {
    const plain = installCode({ platform: "fbpixel", analytics_id: "123456789012345" }, user);
    expect(plain).toContain("fbq('track', 'PageView');");
    expect(plain).not.toContain("test_event_code");
    const withCode = installCode({ platform: "fbpixel", analytics_id: "123456789012345", test_event_code: "TEST12345" }, user);
    expect(withCode).toContain("fbq('track', 'PageView', {\"test_event_code\":\"TEST12345\"});");
  });

  it("adds the top-level test_event_code to the TikTok server snippet only when saved", () => {
    const plain = installCode({ platform: "tiktok", analytics_id: "C4DEMO1234567890", server_mode: true }, user);
    expect(plain).not.toContain("test_event_code");
    const withCode = installCode({ platform: "tiktok", analytics_id: "C4DEMO1234567890", server_mode: true, server_token: "tok-secret-123", test_event_code: "TEST12345" }, user);
    expect(withCode).toContain('"test_event_code": "TEST12345"');
    expect(withCode).toContain("Test Events");
    // The token still stays a placeholder beside it.
    expect(withCode).toContain("<TIKTOK_ACCESS_TOKEN>");
    expect(withCode).not.toContain("tok-secret-123");
  });

  it("adds test_event_code to the TikTok browser page call only when saved", () => {
    const plain = installCode({ platform: "tiktok", analytics_id: "C4DEMO1234567890" }, user);
    expect(plain).toContain("ttq.page();");
    expect(plain).not.toContain("test_event_code");
    const withCode = installCode({ platform: "tiktok", analytics_id: "C4DEMO1234567890", test_event_code: "TEST12345" }, user);
    expect(withCode).toContain('ttq.page({"test_event_code":"TEST12345"});');
  });
});
