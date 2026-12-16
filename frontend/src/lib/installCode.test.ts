import { describe, expect, it } from "vitest";
import type { Platform } from "@/lib/types";

// analytics.ts reads `window` at module scope; stub it before importing.
(globalThis as Record<string, unknown>).window ??= globalThis;
const { installCode, fbInitUser, fbCheckoutUser, PLATFORM_META, parseGroupSpec, parsePosthogExtra, experimentBucket, simulateExperimentVariant, simulatedAllocation, simulatedOn, swappedVisitorId, SIMULATED_EXPERIMENT_PRESET, EXPERIMENTATION_PLATFORMS } = await import("@/lib/analytics");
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
  ["gtm", "GTM-DEMO123", "Enhanced conversions (user-provided data; no Config toggle"],
  ["googleads", "AW-123456789", "Enhanced conversions (needs the Enhanced conversions toggle in Config)"],
  ["fbpixel", "123456789012345", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["tiktok", "C4DEMO1234567890", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["openai", "pk_demo", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["snappixel", "demo-snap", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["xpixel", "ow-demo123", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["pinterest", "2612345678901", "Advanced matching (needs the Advanced matching toggle in Config)"],
  ["reddit", "t2_demo123", "Advanced matching (needs the Advanced matching toggle in Config)"],
];

describe("installCode enhanced-conversions comments", () => {
  it.each(CASES)("%s shows its hashing/consent comment with the toggle OFF and ON", (platform, id, needle) => {
    for (const on of [false, true]) {
      const out = installCode({ platform, analytics_id: id, user_data_enabled: on }, user, false, null, match);
      expect(out).toContain(needle);
      expect(formatCode(out)).not.toContain("////");
    }
  });

  it("GTM snippet documents the persistent user_data variable mapping (no toggle, no storage)", () => {
    const out = installCode({ platform: "gtm", analytics_id: "GTM-DEMO123", user_data_enabled: false }, user, false, null, match);
    expect(out).toContain("persistent { user_data } dataLayer variable");
    expect(out).toContain("Data Layer Variable named user_data");
    expect(out).toContain("analytics + advertising consent");
    expect(out).not.toContain("sessionStorage");
  });

  it("canonical short match keys (em/ph/fn/…) map per platform, like legacy long forms", () => {
    const shortMatch = { em: "Budi@Example.com", ph: "+6281234567890", fn: "Budi", ln: "Santoso", ct: "Jakarta Selatan", zp: "12190", country: "ID", ge: "m", db: "19900101", st: "JK" };
    const fb = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: true }, user, false, null, shortMatch);
    // Meta locks its user profile at init, so the snippet inits plain (no
    // user data at all) and documents the checkout init update in a comment
    // with placeholder values, never the real match values.
    expect(fb).toContain("fbq('init', '123456789012345');");
    expect(fb).toContain("locks the user profile at init");
    expect(fb).toContain("from checkout entry on");
    expect(fb).not.toContain("cust_demo_1042");
    expect(fb).not.toContain("budi@example.com");
    expect(fb).not.toContain("jakartaselatan");
    const tt = installCode({ platform: "tiktok", analytics_id: "C4DEMO1234567890", user_data_enabled: true }, user, false, null, shortMatch);
    expect(tt).toContain('"email":"Budi@Example.com"');
    expect(tt).toContain('"phone_number":"+6281234567890"');
    const oai = installCode({ platform: "openai", analytics_id: "pk_demo", user_data_enabled: true }, user, false, null, shortMatch);
    expect(oai).toContain("email_sha256");
    expect(oai).toContain('"region":"JK"');
    const snap = installCode({ platform: "snappixel", analytics_id: "demo-snap", user_data_enabled: true }, user, false, null, shortMatch);
    expect(snap).toContain("user_email");
    const x = installCode({ platform: "xpixel", analytics_id: "ow-demo123", user_data_enabled: true }, user, false, null, shortMatch);
    expect(x).toContain("twq('config', 'ow-demo123'");
    expect(x).toContain('"email_address":"budi@example.com"');
    expect(x).toContain('"phone_number":"+6281234567890"');
    expect(x).toContain('"first_name":"Budi"');
    expect(x).toContain('"last_name":"Santoso"');
    expect(x).toContain('"external_id":"cust_demo_1042"');
    const pin = installCode({ platform: "pinterest", analytics_id: "2612345678901", user_data_enabled: true }, user, false, null, shortMatch);
    expect(pin).toContain("pintrk('load', '2612345678901'");
    expect(pin).toContain('"em":"budi@example.com"');
    expect(pin).toContain('"ph":"6281234567890"');
    expect(pin).toContain('"fn":"budi"');
    expect(pin).toContain('"ct":"jakartaselatan"');
    const rdt = installCode({ platform: "reddit", analytics_id: "t2_demo123", user_data_enabled: true }, user, false, null, shortMatch);
    expect(rdt).toContain("rdt('init', 't2_demo123'");
    expect(rdt).toContain('"email":"Budi@Example.com"');
    expect(rdt).toContain('"phoneNumber":"+6281234567890"');
    expect(rdt).toContain('"externalId":"cust_demo_1042"');
    const rdtLegacy = installCode({ platform: "reddit", analytics_id: "t2_demo123", user_data_enabled: true }, user, false, null, match);
    expect(rdtLegacy).toContain('"email":"budi@example.com"');
    expect(rdtLegacy).toContain('"phoneNumber":"+6281234567890"');
    // legacy long-form fixture (top of file): Meta init is still plain
    const fbLegacy = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: true }, user, false, null, match);
    expect(fbLegacy).toContain("fbq('init', '123456789012345');");
    expect(fbLegacy).not.toContain("cust_demo_1042");
    expect(fbLegacy).not.toContain("budi@example.com");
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

  it("Adobe family: Tags rename + CJA/Journey Optimizer pipeline notes", () => {
    expect(PLATFORM_META.adobelaunch.label).toBe("Adobe Experience Platform Tags");
    expect(PLATFORM_META.adobelaunch.short).toBe("Adobe Tags");
    const tags = installCode({ platform: "adobelaunch", analytics_id: "https://assets.adobedtm.com/demo/launch.min.js" }, user);
    expect(tags).toContain("Disclaimer: Adobe Experience Platform Tags loads only the library");
    expect(tags).toContain("in your Tags property");
    const cja = installCode({ platform: "adobecja", analytics_id: "11111111-2222-3333-4444-555555555555" }, user);
    expect(cja).toContain("Customer Journey Analytics has no tag of its own");
    expect(cja).toContain("Connection → Data View");
    const ajo = installCode({ platform: "adobejourneyoptimizer", analytics_id: "11111111-2222-3333-4444-555555555555" }, user);
    expect(ajo).toContain("Adobe Journey Optimizer triggers journeys from Experience Platform dataset events");
    expect(ajo).toContain("Configure the journey and its trigger in AJO");
  });

  it("Mixpanel Group Analytics: snippet lines only when extra parses as key:id", () => {
    expect(PLATFORM_META.mixpanel.extraLabel).toContain("Group Analytics");
    const on = installCode({ platform: "mixpanel", analytics_id: "demo-token", extra: "company:aura_demo_company" }, user);
    expect(on).toContain("mixpanel.set_group('company', 'aura_demo_company')");
    expect(on).toContain("mixpanel.get_group('company', 'aura_demo_company').set(");
    expect(on).toContain('"name":"Aura Demo Company"');
    expect(on).toContain('"company":"aura_demo_company"');
    expect(on).toContain("Group Analytics add-on");
    expect(formatCode(on)).not.toContain("////");
    for (const extra of [undefined, "", "company", ":aura", "company:", "company:  "]) {
      const out = installCode({ platform: "mixpanel", analytics_id: "demo-token", extra }, user);
      expect(out, String(extra)).not.toContain("set_group");
      expect(out, String(extra)).not.toContain("get_group");
    }
    expect(parseGroupSpec(" company : aura_demo_company ")).toEqual({ key: "company", id: "aura_demo_company" });
    expect(parseGroupSpec("company:a:b")).toEqual({ key: "company", id: "a:b" });
    expect(parseGroupSpec("my key:aura")).toBeNull();
    expect(parseGroupSpec(null)).toBeNull();
  });

  it("Amplitude Groups + PostHog group analytics + Segment Group call: snippet lines gated on extra", () => {
    expect(PLATFORM_META.amplitude.extraLabel).toContain("Group Analytics");
    expect(PLATFORM_META.segment.extraLabel).toContain("Group Analytics");
    expect(PLATFORM_META.posthog.extraLabel).toContain("API host");

    const amp = installCode({ platform: "amplitude", analytics_id: "demo-key", extra: "company:aura_demo_company" }, user);
    expect(amp).toContain("amplitude.setGroup('company', 'aura_demo_company')");
    expect(amp).toContain("amplitude.groupIdentify('company', 'aura_demo_company', groupIdentify)");
    expect(amp).toContain("groupIdentify.set('name', \"Aura Demo Company\")");
    expect(formatCode(amp)).not.toContain("////");
    for (const extra of [undefined, "", "company"]) {
      const out = installCode({ platform: "amplitude", analytics_id: "demo-key", extra }, user);
      expect(out, String(extra)).not.toContain("setGroup");
      expect(out, String(extra)).not.toContain("groupIdentify");
    }

    const seg = installCode({ platform: "segment", analytics_id: "demo-write-key", extra: "company:aura_demo_company" }, user);
    expect(seg).toContain("analytics.group('aura_demo_company'");
    expect(seg).toContain('"name":"Aura Demo Company"');
    expect(formatCode(seg)).not.toContain("////");
    const segOff = installCode({ platform: "segment", analytics_id: "demo-write-key" }, user);
    expect(segOff).not.toContain("analytics.group");

    // PostHog extra parser: host-only (existing saved configs), group-only, combined, malformed
    expect(parsePosthogExtra(null)).toEqual({ host: null, group: null, malformed: false });
    expect(parsePosthogExtra("")).toEqual({ host: null, group: null, malformed: false });
    expect(parsePosthogExtra("https://eu.i.posthog.com")).toEqual({ host: "https://eu.i.posthog.com", group: null, malformed: false });
    expect(parsePosthogExtra("company:aura_demo_company")).toEqual({ host: null, group: { key: "company", id: "aura_demo_company" }, malformed: false });
    expect(parsePosthogExtra("https://eu.i.posthog.com|company:aura_demo_company")).toEqual({ host: "https://eu.i.posthog.com", group: { key: "company", id: "aura_demo_company" }, malformed: false });
    expect(parsePosthogExtra("|company:aura_demo_company").group).toEqual({ key: "company", id: "aura_demo_company" });
    for (const bad of ["badgroup", "https://eu.i.posthog.com|badgroup", "https://eu.i.posthog.com|", "a|b|c", "company:aura|x"]) {
      expect(parsePosthogExtra(bad).malformed, bad).toBe(true);
    }

    const phHost = installCode({ platform: "posthog", analytics_id: "phc_demo", extra: "https://eu.i.posthog.com" }, user);
    expect(phHost).toContain("api_host: 'https://eu.i.posthog.com'");
    expect(phHost).not.toContain("posthog.group");
    const phGroup = installCode({ platform: "posthog", analytics_id: "phc_demo", extra: "company:aura_demo_company" }, user);
    expect(phGroup).toContain("api_host: 'https://us.i.posthog.com'");
    expect(phGroup).toContain("posthog.group('company', 'aura_demo_company'");
    expect(phGroup).toContain('"name":"Aura Demo Company"');
    expect(phGroup).toContain("paid add-on");
    expect(formatCode(phGroup)).not.toContain("////");
    const phBoth = installCode({ platform: "posthog", analytics_id: "phc_demo", extra: "https://eu.i.posthog.com|company:aura_demo_company" }, user);
    expect(phBoth).toContain("api_host: 'https://eu.i.posthog.com'");
    expect(phBoth).toContain("posthog.group('company', 'aura_demo_company'");
  });

  it("official-site links point at the current vendor URLs", () => {
    expect(PLATFORM_META.treasuredata.website).toBe("https://www.treasure.ai/");
    expect(PLATFORM_META.openai.website).toBe("https://ads.openai.com/");
    expect(PLATFORM_META.launchdarkly.website).toBe("https://launchdarkly.com/");
  });

  it("LaunchDarkly snippet carries the experimentation disclaimer", () => {
    const out = installCode({ platform: "launchdarkly", analytics_id: "demo-client-id" }, user);
    expect(out).toContain("Disclaimer: LaunchDarkly is experimentation/feature flags, like AB Tasty and Statsig");
    expect(out).toContain("does not evaluate the flag or assign variants");
    expect(formatCode(out)).not.toContain("////");
  });

  it("new platforms render install snippets with their IDs", () => {
    const cases: [Platform, string, string | undefined, string][] = [
      ["countly", "demo-app-key", "https://your.server.ly", "Countly.init"],
      ["pug", "demo-project", "pub_demo", "pug.init"],
      ["xpixel", "ow-demo123", undefined, "twq('config', 'ow-demo123'"],
      ["optimizely", "1234567890", undefined, "cdn.optimizely.com"],
      ["adobetarget", "https://assets.adobedtm.com/demo/at.js", undefined, "at.js"],
      ["adobecja", "11111111-2222-3333-4444-555555555555", undefined, "alloy('configure'"],
      ["adobejourneyoptimizer", "11111111-2222-3333-4444-555555555555", undefined, "alloy('configure'"],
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
  });

  it("still withholds the actual match identifiers when the toggle is off", () => {
    const fbOff = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: false }, user, false, null, match);
    const fbOn = installCode({ platform: "fbpixel", analytics_id: "123456789012345", user_data_enabled: true }, user, false, null, match);
    expect(fbOff).not.toContain('"em"');
    expect(fbOff).not.toContain("budi@example.com");
    expect(fbOff).not.toContain("cust_demo_1042");
    // Toggle on: init is still plain; identifiers only ever appear in the
    // built checkout dispatch (init update), never in the install snippet.
    expect(fbOn).toContain("fbq('init', '123456789012345');");
    expect(fbOn).not.toContain("cust_demo_1042");
    expect(fbOn).not.toContain("budi@example.com");
    expect(fbOn).not.toContain('"ph":"6281234567890"');
    const xOff = installCode({ platform: "xpixel", analytics_id: "ow-demo123", user_data_enabled: false }, user, false, null, match);
    const xOn = installCode({ platform: "xpixel", analytics_id: "ow-demo123", user_data_enabled: true }, user, false, null, match);
    expect(xOff).not.toContain("email_address\":");
    expect(xOff).not.toContain("budi@example.com");
    expect(xOff).toContain("twq('set', 'autoAdvancedMatching', 'false', 'ow-demo123')");
    expect(xOn).toContain('"email_address":"budi@example.com"');
    expect(xOn).not.toContain("autoAdvancedMatching");
  });
});

describe("Meta advanced matching timing", () => {
  it("external_id source carries external_id only; checkout user_data maps to Meta short keys", () => {
    expect(fbInitUser({ user_id: "cust_demo_1042", email: "budi@example.com", phone: "+6281234567890" })).toEqual({ external_id: "cust_demo_1042" });
    expect(fbInitUser({ email: "budi@example.com" })).toEqual({});
    expect(fbCheckoutUser({ email: "Budi@Example.com", phone_number: "+62 812-3456-7890", address: { first_name: "Budi", last_name: "Santoso", city: "Jakarta", postal_code: "12190", country: "ID" } })).toEqual({ em: "budi@example.com", ph: "6281234567890", fn: "budi", ln: "santoso", ct: "jakarta", zp: "12190", country: "id" });
  });
});

describe("simulated A/B test mode", () => {
  it("simulateExperimentVariant is deterministic and sticky per visitor", () => {
    const a = simulateExperimentVariant("visitor-1");
    expect(simulateExperimentVariant("visitor-1")).toBe(a);
    expect(["control", "treatment"]).toContain(a);
  });

  it("swappedVisitorId always lands on the opposite variant (Swap variant button)", () => {
    for (const id of ["visitor-1", "visitor-a", "visitor-b", "aura-swap-1", "aura-swap-2", "cust_demo_1042"]) {
      const swapped = swappedVisitorId(id);
      expect(swapped, id).not.toBe(id);
      expect(simulateExperimentVariant(swapped), id).not.toBe(simulateExperimentVariant(id));
      expect(swappedVisitorId(id), id).toBe(swapped); // deterministic
    }
  });

  it("experimentBucket is deterministic and within 0-99", () => {
    const b = experimentBucket("visitor-1");
    expect(experimentBucket("visitor-1")).toBe(b);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThanOrEqual(99);
    for (let i = 0; i < 200; i++) {
      const bucket = experimentBucket(`visitor-${i}`);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThanOrEqual(99);
    }
  });

  it("treatment allocation shifts assignment by bucket range (10/50/90)", () => {
    const at = (pct: number) => Array.from({ length: 200 }, (_, i) => simulateExperimentVariant(`visitor-${i}`, "hero_cta_v1", pct));
    const treatments = (pct: number) => at(pct).filter((v) => v === "treatment").length;
    expect(treatments(10)).toBeLessThan(treatments(50));
    expect(treatments(50)).toBeLessThan(treatments(90));
    // Monotonic: raising allocation never moves a treatment visitor back to control.
    const lo = at(30);
    const hi = at(70);
    lo.forEach((v, i) => { if (v === "treatment") expect(hi[i]).toBe("treatment"); });
    // Bucket semantics: bucket < pct → treatment.
    expect(simulateExperimentVariant("visitor-1", "hero_cta_v1", experimentBucket("visitor-1") + 1)).toBe("treatment");
    expect(simulateExperimentVariant("visitor-1", "hero_cta_v1", experimentBucket("visitor-1"))).toBe("control");
  });

  it("swappedVisitorId flips even at allocation extremes (10/90)", () => {
    for (const pct of [10, 50, 90]) {
      for (const id of ["visitor-1", "visitor-a", "cust_demo_1042"]) {
        const swapped = swappedVisitorId(id, "hero_cta_v1", pct);
        expect(simulateExperimentVariant(swapped, "hero_cta_v1", pct), `${id}@${pct}`).not.toBe(simulateExperimentVariant(id, "hero_cta_v1", pct));
      }
    }
  });

  it("simulatedAllocation defaults to 50 and clamps to 10-90", () => {
    expect(simulatedAllocation({ platform: "launchdarkly", analytics_id: "x" })).toBe(50);
    expect(simulatedAllocation({ platform: "launchdarkly", analytics_id: "x", simulated_allocation: null })).toBe(50);
    expect(simulatedAllocation({ platform: "launchdarkly", analytics_id: "x", simulated_allocation: 70 })).toBe(70);
    expect(simulatedAllocation({ platform: "launchdarkly", analytics_id: "x", simulated_allocation: 5 })).toBe(10);
    expect(simulatedAllocation({ platform: "launchdarkly", analytics_id: "x", simulated_allocation: 95 })).toBe(90);
  });

  it("simulateExperimentVariant spreads visitors across both variants", () => {
    const seen = new Set(Array.from({ length: 100 }, (_, i) => simulateExperimentVariant(`visitor-${i}`)));
    expect(seen).toEqual(new Set(["control", "treatment"]));
  });

  it("simulatedOn only applies to experimentation platforms with the flag on", () => {
    expect(simulatedOn({ platform: "launchdarkly", analytics_id: "x", simulated_mode: true })).toBe(true);
    expect(simulatedOn({ platform: "launchdarkly", analytics_id: "x" })).toBe(false);
    expect(simulatedOn({ platform: "statsig", analytics_id: "client-x", simulated_mode: false })).toBe(false);
    expect(simulatedOn({ platform: "mixpanel", analytics_id: "x", simulated_mode: true })).toBe(false);
  });

  it("fake presets satisfy the backend validators (statsig client- prefix, abtasty numeric campaign)", () => {
    expect(SIMULATED_EXPERIMENT_PRESET.statsig?.id.startsWith("client-")).toBe(true);
    expect(SIMULATED_EXPERIMENT_PRESET.abtasty?.extra).toMatch(/^\d+$/);
    expect(SIMULATED_EXPERIMENT_PRESET.optimizely?.id).toMatch(/^\d+$/);
    expect(EXPERIMENTATION_PLATFORMS).toEqual(["abtasty", "adobetarget", "launchdarkly", "optimizely", "statsig"]);
  });

  it("installCode shows a comment-only snippet in simulated mode (no vendor script)", () => {
    for (const platform of EXPERIMENTATION_PLATFORMS) {
      const preset = SIMULATED_EXPERIMENT_PRESET[platform];
      const out = installCode({ platform, analytics_id: preset?.id ?? "x", extra: preset?.extra ?? null, simulated_mode: true }, user);
      expect(out, platform).toContain("Simulated A/B test is on");
      expect(out, platform).not.toContain("<script");
    }
  });

  it("experiment keys bucket independently (same visitor can differ per experiment)", () => {
    const heroFree = ["visitor-1", "visitor-2", "visitor-a", "cust_demo_1042"].map(
      (id) => simulateExperimentVariant(id, "free_express_threshold_v1"),
    );
    expect(heroFree.every((v) => ["control", "treatment"].includes(v))).toBe(true);
    expect(experimentBucket("visitor-1", "free_express_threshold_v1")).toBe(experimentBucket("visitor-1", "free_express_threshold_v1"));
    expect(simulateExperimentVariant("visitor-1", "free_express_threshold_v1")).toBe(
      experimentBucket("visitor-1", "free_express_threshold_v1") < 50 ? "treatment" : "control",
    );
  });

  it("Statsig install snippet resolves both demo experiments", () => {
    const out = installCode({ platform: "statsig", analytics_id: "client-realkey" }, user);
    expect(out).toContain('"hero_cta_v1"');
    expect(out).toContain('"free_express_threshold_v1"');
    expect(out).toContain("getExperiment(key)");
  });

  it("installCode keeps the real script when simulated mode is off", () => {
    const out = installCode({ platform: "statsig", analytics_id: "client-realkey" }, user);
    expect(out).toContain("<script");
    expect(out).not.toContain("Simulated A/B test is on");
  });
});
