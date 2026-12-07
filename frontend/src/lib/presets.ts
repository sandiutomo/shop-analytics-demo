import type { KeyValue, Platform } from "@/lib/types";

export interface PresetPlatform {
  id: string;
  extra?: string;
  replay?: boolean;
  sample?: number;
}
export interface Preset {
  id: string;
  name: string;
  blurb: string;
  platforms: Partial<Record<Platform, PresetPlatform>>;
  custom: KeyValue[];
  user: KeyValue[];
  requireConsent: boolean;
}

export const DEMO_CUSTOM_PARAMETERS: KeyValue[] = [
  { key: "store_id", value: "aura_demo_store" },
  { key: "sales_channel", value: "online_store" },
  { key: "market", value: "ID" },
  { key: "environment", value: "demo" },
  { key: "campaign_name", value: "mid_year_sale" },
];

export const DEMO_USER_PROPERTIES: KeyValue[] = [
  { key: "user_id", value: "cust_demo_1042" },
  { key: "customer_type", value: "returning" },
  { key: "loyalty_tier", value: "gold" },
  { key: "lifetime_order_count", value: "4" },
  { key: "lifetime_spend_idr", value: "1250000" },
  { key: "preferred_category", value: "beauty" },
];

/** One-click demo stacks. IDs are placeholders — swap in real ones to see green lights. */
export const PRESETS: Preset[] = [
  {
    id: "shopify-dtc",
    name: "Shopify DTC stack",
    blurb: "Elevar data layer, Triple Whale attribution, Meta + TikTok pixels, GA4.",
    platforms: {
      elevar: { id: "elv_demo_config" },
      triplewhale: { id: "aura-demo.myshopify.com" },
      fbpixel: { id: "123456789012345" },
      tiktok: { id: "C4DEMO1234567890" },
      ga4: { id: "G-DEMO123456" },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    requireConsent: true,
  },
  {
    id: "performance-marketing",
    name: "Performance marketing",
    blurb: "Mixpanel analytics with GA4, Google Ads, Meta and TikTok tracking.",
    platforms: {
      mixpanel: { id: "demo_mixpanel_token" },
      ga4: { id: "G-DEMO123456" },
      googleads: { id: "AW-123456789", extra: "AbCdEfGhIjKLmNoP" },
      fbpixel: { id: "123456789012345" },
      tiktok: { id: "C4DEMO1234567890" },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    requireConsent: true,
  },
  {
    id: "product-analytics",
    name: "Product analytics",
    blurb: "Mixpanel and PostHog for product events and session replay.",
    platforms: {
      mixpanel: { id: "demo_mixpanel_token", replay: true, sample: 25 },
      posthog: { id: "phc_demo_project_key", replay: true, sample: 50 },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    requireConsent: false,
  },
  {
    id: "ecommerce-retention",
    name: "Ecommerce retention",
    blurb: "GA4 ecommerce analytics paired with Klaviyo lifecycle marketing.",
    platforms: {
      ga4: { id: "G-DEMO123456" },
      klaviyo: { id: "AbC123" },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    requireConsent: true,
  },
];
