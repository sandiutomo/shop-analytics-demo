import type { KeyValue, Platform } from "@/lib/types";

export interface PresetPlatform {
  id: string;
  extra?: string;
  replay?: boolean;
  sample?: number;
  userData?: boolean; // per-platform advanced-matching / enhanced-conversions toggle
}
export interface Preset {
  id: string;
  name: string;
  blurb: string;
  platforms: Partial<Record<Platform, PresetPlatform>>;
  custom: KeyValue[];
  userId: string;
  user: KeyValue[];
  requireConsent: boolean;
}

export const DEMO_CUSTOM_PARAMETERS: KeyValue[] = [
  { key: "store_id", value: "sandbox_demo_store" },
  { key: "sales_channel", value: "online_store" },
  { key: "market", value: "ID" },
  { key: "environment", value: "demo" },
];

export const DEMO_USER_ID = "cust_demo_1042";

export const DEMO_USER_PROPERTIES: KeyValue[] = [
  { key: "loyalty_tier", value: "gold" },
  { key: "lifetime_order_count", value: "4" },
  { key: "lifetime_spend_idr", value: "1250000" },
  { key: "preferred_category", value: "beauty" },
];

/**
 * Single demo persona shared by the checkout shipping defaults and the
 * Config "Customer match data" seed, so init-time advanced matching
 * (Meta/TikTok/OpenAI/Snap) and purchase-time Google user_data describe
 * the same customer by default.
 */
export const DEMO_CUSTOMER = {
  full_name: "Budi Santoso",
  email: "budi@example.com",
  phone: "+6281234567890",
  address: "Jl. Jend. Sudirman Kav. 52-53",
  city: "Jakarta Selatan",
  postal_code: "12190",
  country: "Indonesia",
} as const;

/** Advanced-matching seed (Config "Customer match data"); `country` uses ISO alpha-2 for the pixel params. */
export const DEMO_MATCH_DATA: KeyValue[] = [
  { key: "email", value: DEMO_CUSTOMER.email },
  { key: "phone", value: DEMO_CUSTOMER.phone },
  { key: "first_name", value: "Budi" },
  { key: "last_name", value: "Santoso" },
  { key: "city", value: DEMO_CUSTOMER.city },
  { key: "postal_code", value: DEMO_CUSTOMER.postal_code },
  { key: "country", value: "ID" },
];

/** One-click demo stacks. IDs are placeholders — swap in real ones to see green lights. */
export const PRESETS: Preset[] = [
  {
    id: "commerce-measurement",
    name: "Commerce measurement",
    blurb: "GA4 commerce events with Google Ads and Meta conversion tracking.",
    platforms: {
      ga4: { id: "G-DEMO123456" },
      googleads: { id: "AW-123456789", extra: "AbCdEfGhIjKLmNoP" },
      fbpixel: { id: "123456789012345", userData: true },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    userId: DEMO_USER_ID,
    requireConsent: true,
  },
  {
    id: "product-analytics",
    name: "Product analytics",
    blurb: "Amplitude and Mixpanel events with session replay sampled at 25%.",
    platforms: {
      amplitude: { id: "demo_amplitude_api_key", replay: true, sample: 25 },
      mixpanel: { id: "demo_mixpanel_token", replay: true, sample: 25 },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    userId: DEMO_USER_ID,
    requireConsent: true,
  },
  {
    id: "lifecycle-retention",
    name: "Lifecycle retention",
    blurb: "Klaviyo onsite events for customer messaging and repeat purchases.",
    platforms: {
      klaviyo: { id: "AbC123" },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    userId: DEMO_USER_ID,
    requireConsent: true,
  },
  {
    id: "ads-pixel-tracking",
    name: "Ads pixel tracking",
    blurb: "Meta, TikTok, and LinkedIn pixels plus Google Ads conversions.",
    platforms: {
      fbpixel: { id: "123456789012345", userData: true },
      tiktok: { id: "C4DEMO1234567890", userData: true },
      linkedin: { id: "1234567", extra: "9876543" },
      googleads: { id: "AW-123456789", extra: "AbCdEfGhIjKLmNoP" },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    userId: DEMO_USER_ID,
    requireConsent: true,
  },
];
