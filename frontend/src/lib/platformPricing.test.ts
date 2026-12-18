import { describe, expect, it } from "vitest";
import { PLATFORM_PRICING, PRICING_TIERS, pricingTier, pricingTierCounts } from "@/lib/platformPricing";

// analytics.ts reads `window` at module scope; stub it before importing (same pattern as installCode.test.ts).
(globalThis as Record<string, unknown>).window ??= globalThis;
const { PLATFORM_ORDER } = await import("@/lib/analytics");

describe("platform pricing tiers", () => {
  it("classifies every platform exactly once", () => {
    expect(Object.keys(PLATFORM_PRICING).sort()).toEqual([...PLATFORM_ORDER].sort());
  });

  it("tier counts are 16 free / 20 free-limited / 21 paid and sum to the platform total", () => {
    const counts = pricingTierCounts(PLATFORM_ORDER);
    expect(counts).toEqual({ free: 16, free_limited: 20, paid: 21 });
    expect(counts.free + counts.free_limited + counts.paid).toBe(PLATFORM_ORDER.length);
  });

  it("spot-checks representative platforms across all tiers", () => {
    // Free: no license cost (ad spend separate).
    expect(pricingTier("ga4")).toBe("free");
    expect(pricingTier("gtm")).toBe("free");
    expect(pricingTier("clarity")).toBe("free");
    expect(pricingTier("fbpixel")).toBe("free");
    // Free tier / trial: ongoing free plan, trial, or free self-hosted option with limits.
    expect(pricingTier("mixpanel")).toBe("free_limited");
    expect(pricingTier("posthog")).toBe("free_limited");
    expect(pricingTier("heap")).toBe("free_limited");
    expect(pricingTier("pug")).toBe("free_limited");
    expect(pricingTier("statsig")).toBe("free_limited");
    expect(pricingTier("klaviyo")).toBe("free_limited");
    // Paid license: subscription/license required, trial/demo only.
    expect(pricingTier("adobe")).toBe("paid");
    expect(pricingTier("fathom")).toBe("paid");
    expect(pricingTier("piwikpro")).toBe("paid");
    expect(pricingTier("abtasty")).toBe("paid");
    expect(pricingTier("braze")).toBe("paid");
  });

  it("every tier meta has a label, short label, description, and color classes", () => {
    for (const tier of ["free", "free_limited", "paid"] as const) {
      const meta = PRICING_TIERS[tier];
      expect(meta.label.length, tier).toBeGreaterThan(0);
      expect(meta.shortLabel.length, tier).toBeGreaterThan(0);
      expect(meta.description.length, tier).toBeGreaterThan(0);
      expect(meta.dotClass, tier).toContain("bg-");
      expect(meta.textClass, tier).toContain("text-");
      expect(meta.badgeClass, tier).toContain("bg-");
      expect(meta.iconBgClass, tier).toContain("bg-");
    }
    // Distinct dot colors per tier (the picker differentiates by color).
    const dots = Object.values(PRICING_TIERS).map((m) => m.dotClass);
    expect(new Set(dots).size).toBe(3);
  });
});
