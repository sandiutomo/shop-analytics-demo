import { describe, expect, it } from "vitest";
import type { Platform } from "@/lib/types";

// analytics.ts reads `window` at module scope; stub it before importing.
(globalThis as Record<string, unknown>).window ??= globalThis;
const { installCode } = await import("@/lib/analytics");
const { formatCode } = await import("@/lib/formatCode");

const user = { user_id: "cust_demo_1042", loyalty_tier: "gold" };
const match = {
  email: "budi@example.com",
  phone: "+6281234567890",
  first_name: "Budi",
  last_name: "Santoso",
  city: "Jakarta Selatan",
  postal_code: "12190",
  country: "ID",
};

const CASES: [Platform, string, string][] = [
  ["ga4", "G-DEMO123456", "Enhanced conversions (user-provided data; needs the Enhanced conversions toggle in Config)"],
  ["googleads", "AW-123456789", "Enhanced conversions (needs the Enhanced conversions toggle in Config)"],
  ["fbpixel", "123456789012345", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["tiktok", "C4DEMO1234567890", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["openai", "pk_demo", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["snappixel", "demo-snap", "Advanced matching (needs the Advanced matching toggle in Config)"],
];

describe("installCode enhanced-conversions comments", () => {
  it.each(CASES)("%s shows its hashing/consent comment with the toggle OFF and ON", (platform, id, needle) => {
    for (const on of [false, true]) {
      const out = installCode({ platform, analytics_id: id, user_data_enabled: on }, user, false, null, match);
      expect(out).toContain(needle);
      expect(formatCode(out)).not.toContain("////");
    }
  });

  it("all tag-management snippets carry a configuration disclaimer", () => {
    const cases: [Platform, string][] = [
      ["gtm", "GTM-DEMO123"],
      ["adobelaunch", "https://assets.adobedtm.com/demo/launch.min.js"],
      ["tealium", "acme/main/dev"],
      ["segment", "demo-write-key"],
      ["treasuredata", "1234/demo"],
      ["snowplow", "collector.example.com"],
      ["elevar", "demo-config-id"],
    ];
    for (const [platform, id] of cases) {
      const out = installCode({ platform, analytics_id: id }, user);
      expect(out, platform).toContain("Disclaimer:");
      expect(out, platform).toContain("fully working");
      expect(formatCode(out), platform).not.toContain("////");
    }
    const out = installCode({ platform: "gtm", analytics_id: "GTM-DEMO123" }, user);
    expect(out).toContain("Disclaimer: GTM loads only the container");
    expect(out).toContain("must be configured in GTM");
  });

  it("new platforms render install snippets with their IDs", () => {
    const cases: [Platform, string, string | undefined, string][] = [
      ["countly", "demo-app-key", "https://your.server.ly", "Countly.init"],
      ["pug", "demo-project", "pub_demo", "pug.init"],
      ["trafficsource", "demo-site", "https://traffic.example.com", "/t.js"],
      ["launchdarkly", "demo-client-id", undefined, "LDClient.initialize"],
    ];
    for (const [platform, id, extra, needle] of cases) {
      const out = installCode({ platform, analytics_id: id, extra }, user);
      expect(out, platform).toContain(needle);
      expect(out, platform).toContain(id);
      expect(formatCode(out), platform).not.toContain("////");
    }
    expect(installCode({ platform: "countly", analytics_id: "k", extra: "https://your.server.ly" }, user)).toContain("app_key: 'k'");
    expect(installCode({ platform: "pug", analytics_id: "p", extra: "pub_demo" }, user)).toContain("apiKey: 'pub_demo'");
    expect(installCode({ platform: "trafficsource", analytics_id: "s", extra: "https://traffic.example.com" }, user)).toContain('data-site="s"');
  });

  it("still withholds the actual match identifiers when the toggle is off", () => {
    const fbOff = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: false }, user, false, null, match);
    const fbOn = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: true }, user, false, null, match);
    expect(fbOff).not.toContain('"em"');
    expect(fbOff).not.toContain("budi@example.com");
    expect(fbOn).toContain('"em"');
    expect(fbOn).toContain("6281234567890"); // Meta phone: digits only
  });
});
