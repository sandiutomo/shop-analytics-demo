import type { Platform } from "@/lib/types";

/**
 * Simplified commercial pricing model per platform, shown in the Config picker.
 * - "free": no license cost for normal use. Ad platforms are free to use; ad spend is separate.
 * - "free_limited": an ongoing free plan/tier, a free self-hosted open-source option, or a
 *   trial with usage/feature limits: a paid license is needed beyond those limits.
 * - "paid": a paid subscription/license is required; at most a time-limited trial or demo.
 * Plans change over time; this is a teaching guide, not a quote: check vendor pricing.
 */
export type PricingTier = "free" | "free_limited" | "paid";

export interface PricingTierMeta {
  label: string;
  shortLabel: string;
  description: string;
  dotClass: string;
  textClass: string;
  badgeClass: string;
  iconBgClass: string;
}

export const PRICING_TIER_ORDER: PricingTier[] = ["free", "free_limited", "paid"];

export const PRICING_TIERS: Record<PricingTier, PricingTierMeta> = {
  free: {
    label: "Free",
    shortLabel: "Free",
    description: "No license cost for normal use. Ad platforms are free to use; you only pay for ad spend.",
    dotClass: "bg-[#30D158]",
    textClass: "text-[#248A3D]",
    badgeClass: "bg-[#E8F8EE] text-[#1E7E34] ring-[#BFE8CD]",
    iconBgClass: "bg-[#E8F8EE]",
  },
  free_limited: {
    label: "Free tier / trial",
    shortLabel: "Free tier",
    description: "Free plan, trial, or free self-hosted option with limits. Paid license needed beyond the limits.",
    dotClass: "bg-[#FF9F0A]",
    textClass: "text-[#B54708]",
    badgeClass: "bg-[#FFF7E6] text-[#B54708] ring-[#F2DFB5]",
    iconBgClass: "bg-[#FFF7E6]",
  },
  paid: {
    label: "Paid license",
    shortLabel: "Paid",
    description: "Paid subscription or license required. Free trials or demos only; no ongoing free tier.",
    dotClass: "bg-[#7C5CFC]",
    textClass: "text-[#5B3DF0]",
    badgeClass: "bg-[#F1ECFF] text-[#5B3DF0] ring-[#DDD2FF]",
    iconBgClass: "bg-[#F1ECFF]",
  },
};

/** Exhaustive by construction (Record<Platform, …>): adding a platform breaks the build until priced. */
export const PLATFORM_PRICING: Record<Platform, PricingTier> = {
  // Tag management, CDP & data pipelines
  gtm: "free",
  adobelaunch: "paid",
  tealium: "paid",
  segment: "free_limited",
  treasuredata: "paid",
  snowplow: "free_limited",
  elevar: "free_limited",
  // Web analytics
  ga4: "free",
  adobe: "paid",
  adobecja: "paid",
  matomo: "free_limited",
  matomo_tag_manager: "free_limited",
  piwikpro: "paid",
  plausible: "paid",
  piano: "paid",
  fathom: "paid",
  umami: "free_limited",
  rybbit: "free_limited",
  simpleanalytics: "free_limited",
  goatcounter: "free",
  // Product analytics
  mixpanel: "free_limited",
  amplitude: "free_limited",
  posthog: "free_limited",
  heap: "free_limited",
  pug: "free_limited",
  openpanel: "free_limited",
  countly: "free_limited",
  // Session replay & heatmaps
  clarity: "free",
  fullstory: "paid",
  contentsquare: "paid",
  // Customer engagement
  adobejourneyoptimizer: "paid",
  braze: "paid",
  moengage: "paid",
  insider: "paid",
  klaviyo: "free_limited",
  clevertap: "free_limited",
  onesignal: "free_limited",
  d365: "paid",
  salesforcedatacloud: "paid",
  salesforcemc: "paid",
  // Experimentation
  abtasty: "paid",
  adobetarget: "paid",
  launchdarkly: "free_limited",
  optimizely: "paid",
  statsig: "free_limited",
  // Ad pixels & conversion tags (free to use; ad spend is separate)
  googleads: "free",
  bingads: "free",
  openai: "free",
  fbpixel: "free",
  tiktok: "free",
  xpixel: "free",
  linkedin: "free",
  snappixel: "free",
  spotify: "free",
  spotify_conversions: "free",
  pinterest: "free",
  reddit: "free",
};

export function pricingTier(platform: Platform): PricingTier {
  return PLATFORM_PRICING[platform];
}

export function pricingTierMeta(tier: PricingTier): PricingTierMeta {
  return PRICING_TIERS[tier];
}

export function pricingTierCounts(order: Platform[]): Record<PricingTier, number> {
  const counts: Record<PricingTier, number> = { free: 0, free_limited: 0, paid: 0 };
  for (const p of order) counts[PLATFORM_PRICING[p]] += 1;
  return counts;
}
