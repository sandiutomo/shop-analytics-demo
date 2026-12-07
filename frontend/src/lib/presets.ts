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
    custom: [
      { key: "store_platform", value: "shopify" },
      { key: "sales_channel", value: "online_store" },
    ],
    user: [
      { key: "user_id", value: "shp_cust_8841" },
      { key: "email", value: "budi@example.com" },
      { key: "customer_type", value: "returning" },
    ],
    requireConsent: true,
  },
  {
    id: "product-led",
    name: "Product-led growth",
    blurb: "Segment as the pipe, Mixpanel, PostHog and Heap, Fullstory replays.",
    platforms: {
      segment: { id: "demoSegmentWriteKey01" },
      mixpanel: { id: "demo_mixpanel_token", replay: true, sample: 25 },
      posthog: { id: "phc_demo_project_key", replay: true, sample: 50 },
      heap: { id: "1234567890" },
      fullstory: { id: "o-DEMO01-na1", replay: true, sample: 100 },
    },
    custom: [
      { key: "app_version", value: "2.4.0" },
      { key: "experiment", value: "checkout_v2" },
    ],
    user: [
      { key: "user_id", value: "u_10293" },
      { key: "plan", value: "pro" },
      { key: "signup_cohort", value: "2026-Q1" },
    ],
    requireConsent: false,
  },
  {
    id: "enterprise",
    name: "Enterprise retail",
    blurb: "Adobe Web SDK, Tealium iQ, GTM, Clarity heatmaps and Braze messaging.",
    platforms: {
      adobe: { id: "a1b2c3d4-demo-datastream", extra: "ABC123@AdobeOrg" },
      tealium: { id: "aura/main/dev" },
      gtm: { id: "GTM-DEMO123" },
      clarity: { id: "democlarity1", replay: true, sample: 30 },
      braze: { id: "demo-braze-api-key-0001" },
    },
    custom: [
      { key: "site_section", value: "beauty" },
      { key: "environment", value: "staging" },
    ],
    user: [
      { key: "user_id", value: "crm_55120" },
      { key: "loyalty_tier", value: "platinum" },
      { key: "city", value: "Jakarta" },
    ],
    requireConsent: true,
  },
  {
    id: "privacy-first",
    name: "Privacy-first EU",
    blurb: "Cookieless Plausible, Simple Analytics, Umami and self-hosted Matomo.",
    platforms: {
      plausible: { id: "shop.aura-demo.eu" },
      simpleanalytics: { id: "shop.aura-demo.eu" },
      umami: { id: "a1b2c3d4-0000-demo-umami" },
      matomo: { id: "1", replay: false },
    },
    custom: [{ key: "region", value: "eu" }],
    user: [{ key: "user_id", value: "anon_eu_771" }],
    requireConsent: true,
  },
  {
    id: "sea-growth",
    name: "Southeast Asia growth",
    blurb: "GTM, MoEngage push, TikTok Pixel, Amplitude replays and Piwik PRO.",
    platforms: {
      gtm: { id: "GTM-SEA1234" },
      moengage: { id: "DEMOAPP1234", extra: "DC_3" },
      tiktok: { id: "C4SEADEMO123456" },
      amplitude: { id: "demo_amplitude_key", replay: true, sample: 10 },
      piwikpro: { id: "00000000-demo-site-0000", extra: "https://aura-demo.piwik.pro/" },
    },
    custom: [
      { key: "market", value: "ID" },
      { key: "language", value: "id-ID" },
    ],
    user: [
      { key: "user_id", value: "u_10293" },
      { key: "membership_level", value: "gold" },
      { key: "phone", value: "+628123456789" },
    ],
    requireConsent: true,
  },
];
