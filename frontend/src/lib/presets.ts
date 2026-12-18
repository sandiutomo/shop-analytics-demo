import type { KeyValue, Platform, ShippingInfo } from "@/lib/types";
import { splitFullName, toIsoCountryCode } from "@/lib/userData";

export interface PresetPlatform {
  id: string;
  extra?: string;
  replay?: boolean;
  sample?: number;
  userData?: boolean; // per-platform advanced-matching / enhanced-conversions toggle
  server_mode?: boolean;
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

/** Built-in demo group profile sent via each platform's group-properties call when Group Analytics is configured (extra = "key:id"). */
export const DEMO_GROUP_PROPERTIES: KeyValue[] = [
  { key: "name", value: "Aura Demo Company" },
  { key: "industry", value: "Retail" },
  { key: "plan", value: "Gold" },
];

/**
 * Single demo persona shared by the checkout shipping defaults and the
 * Config "Customer match data" seed, so init-time advanced matching
 * (Meta/TikTok/OpenAI/Snap/X) and purchase-time Google user_data describe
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

/**
 * Predefined advanced-matching keys (Meta's parameter set: ad platforms only
 * accept these, so Config offers a dropdown instead of free-text keys).
 * Canonical stored keys are the short forms; `format` states the value shape
 * each platform expects (builders normalize plain values to it at send time).
 */
export interface MatchKeyDef {
  key: string;
  label: string;
  format: string;
  placeholder: string;
}

export const MATCH_KEY_DEFS: MatchKeyDef[] = [
  { key: "em", label: "Email", format: "Lowercase string or SHA-256 hash", placeholder: "budi@example.com" },
  { key: "ph", label: "Phone", format: "Digits only, including country code and area code", placeholder: "6281234567890" },
  { key: "fn", label: "First Name", format: "Lowercase letters", placeholder: "budi" },
  { key: "ln", label: "Last Name", format: "Lowercase letters", placeholder: "santoso" },
  { key: "external_id", label: "External ID", format: "Unique advertiser ID (user ID, loyalty ID, or order ID)", placeholder: "cust_demo_1042" },
  { key: "ge", label: "Gender", format: "Single lowercase letter (f or m)", placeholder: "f or m" },
  { key: "db", label: "Birthdate", format: "Digits in YYYYMMDD format", placeholder: "19900101" },
  { key: "ct", label: "City", format: "Lowercase with spaces removed", placeholder: "jakartaselatan" },
  { key: "st", label: "State/Province", format: "Lowercase two-letter code", placeholder: "jk" },
  { key: "zp", label: "Zip/Postal Code", format: "String value", placeholder: "12190" },
  { key: "country", label: "Country", format: "Lowercase two-letter country code", placeholder: "id" },
];

export const MATCH_KEYS: string[] = MATCH_KEY_DEFS.map((d) => d.key);

/** Legacy long-form / alias keys → canonical predefined key. */
const MATCH_KEY_ALIASES: Record<string, string> = {
  email: "em",
  em: "em",
  phone: "ph",
  phone_number: "ph",
  ph: "ph",
  first_name: "fn",
  fn: "fn",
  last_name: "ln",
  ln: "ln",
  user_id: "external_id",
  external_id: "external_id",
  gender: "ge",
  ge: "ge",
  birthday: "db",
  birthdate: "db",
  db: "db",
  city: "ct",
  ct: "ct",
  state: "st",
  region: "st",
  st: "st",
  zip: "zp",
  postal_code: "zp",
  zp: "zp",
  country: "country",
};

/** Canonical predefined key for a stored/legacy key, or undefined if not a match key. */
export function normalizeMatchKey(key: string): string | undefined {
  return MATCH_KEY_ALIASES[key.trim().toLowerCase()];
}

/**
 * Canonicalize match rows to the predefined key set: legacy long-form keys
 * map to short forms, unknown free-text keys are dropped (platforms ignore
 * them anyway), and duplicates keep the first row per key.
 */
export function normalizeMatchRows(rows: KeyValue[] | null | undefined): KeyValue[] {
  if (!rows?.length) return [];
  const seen = new Set<string>();
  const out: KeyValue[] = [];
  for (const r of rows) {
    const ck = normalizeMatchKey(r.key);
    if (!ck || seen.has(ck)) continue;
    seen.add(ck);
    out.push({ key: ck, value: r.value });
  }
  return out;
}

/**
 * Customer match data derived from checkout shipping info (same mapping the
 * Config group edits by hand): split name, ISO alpha-2 country, blank fields
 * omitted. Init-time advanced matching (Meta/TikTok/OpenAI/Snap/X) reads this
 * shape, so it stays in sync with what the customer actually typed at checkout.
 */
export function matchDataFromShipping(s: Pick<ShippingInfo, "full_name" | "email" | "phone" | "city" | "postal_code" | "country">): KeyValue[] {
  const name = splitFullName(s.full_name);
  const rows: [string, string | undefined][] = [
    ["em", s.email?.trim()],
    ["ph", s.phone?.trim()],
    ["fn", name.first_name],
    ["ln", name.last_name],
    ["ct", s.city?.trim()],
    ["zp", s.postal_code?.trim()],
    ["country", toIsoCountryCode(s.country)],
  ];
  return rows.filter(([, v]) => !!v).map(([key, value]) => ({ key, value: value as string }));
}

/** Advanced-matching seed (Config "Customer match data" before first checkout). */
export const DEMO_MATCH_DATA: KeyValue[] = matchDataFromShipping(DEMO_CUSTOMER);

const LAST_SHIPPING_KEY = "aura.lastShipping.v1";

/** Persist the shipping details from the last placed order (per browser). */
export function saveLastShipping(shipping: ShippingInfo): void {
  try {
    localStorage.setItem(LAST_SHIPPING_KEY, JSON.stringify(shipping));
  } catch {
    // storage unavailable (private mode quota etc.): demo continues without it
  }
}

/** Last placed order's shipping details, or null before first checkout. */
export function loadLastShipping(): ShippingInfo | null {
  try {
    const raw = localStorage.getItem(LAST_SHIPPING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShippingInfo>;
    if (typeof parsed?.full_name !== "string" || typeof parsed?.email !== "string") return null;
    return parsed as ShippingInfo;
  } catch {
    return null;
  }
}

/** Forget the last checkout's shipping (explicit Config save wins over it). */
export function clearLastShipping(): void {
  try {
    localStorage.removeItem(LAST_SHIPPING_KEY);
  } catch {
    // storage unavailable: nothing to clear
  }
}

/**
 * The one effective Customer match data source, last writer wins: the last
 * order's shipping (itself populated from locked Config match data at
 * checkout) beats saved Config rows (edited in Config; saving there clears
 * the shipping copy) beats the demo persona.
 */
export function effectiveMatchData(savedRows?: KeyValue[] | null): KeyValue[] {
  const last = loadLastShipping();
  if (last) return matchDataFromShipping(last);
  const normalized = normalizeMatchRows(savedRows);
  return normalized.length ? normalized : DEMO_MATCH_DATA;
}

/**
 * Email (`em`) and phone (`ph`) are the required Customer match identifiers,
 * so Config always shows their rows with locked keys (values stay editable).
 * Rows are canonicalized to the predefined key set first (legacy long-form
 * keys map over, unknown keys drop); sets missing either identifier get a
 * blank row (em first, ph right after it).
 */
export function ensureRequiredMatchKeys(rows: KeyValue[]): KeyValue[] {
  const out = normalizeMatchRows(rows);
  const emailIdx = out.findIndex((r) => r.key === "em");
  const hasPhone = out.some((r) => r.key === "ph");
  if (!hasPhone) out.splice(emailIdx >= 0 ? emailIdx + 1 : 0, 0, { key: "ph", value: "" });
  if (emailIdx < 0) out.unshift({ key: "em", value: "" });
  return out;
}

const ISO_TO_COUNTRY_NAME: Record<string, string> = {
  ID: "Indonesia",
  US: "United States",
  GB: "United Kingdom",
  SG: "Singapore",
  MY: "Malaysia",
  AU: "Australia",
  JP: "Japan",
  IN: "India",
  TH: "Thailand",
  PH: "Philippines",
  VN: "Vietnam",
  NL: "Netherlands",
  DE: "Germany",
  FR: "France",
};

/**
 * Checkout shipping defaults derived from Customer match data rows, so edits
 * made in Config (e.g. fn) show up as the prefilled checkout customer.
 * Accepts the canonical short keys (`em`, `ph`, …) and legacy long forms.
 * Missing fields fall back to the demo persona; country shows the full name.
 */
export function shippingDefaultsFromMatchData(rows: KeyValue[]): ShippingInfo {
  const byKey = new Map<string, string>();
  for (const r of rows) {
    const raw = r.key.trim().toLowerCase();
    const k = normalizeMatchKey(raw) ?? raw;
    if (k && r.value.trim() && !byKey.has(k)) byKey.set(k, r.value.trim());
  }
  const name = [byKey.get("fn"), byKey.get("ln")].filter(Boolean).join(" ");
  const countryCode = byKey.get("country");
  return {
    full_name: name || DEMO_CUSTOMER.full_name,
    email: byKey.get("em") ?? DEMO_CUSTOMER.email,
    phone: byKey.get("ph") ?? DEMO_CUSTOMER.phone,
    address: byKey.get("address") ?? byKey.get("street") ?? byKey.get("street_address") ?? DEMO_CUSTOMER.address,
    city: byKey.get("ct") ?? DEMO_CUSTOMER.city,
    postal_code: byKey.get("zp") ?? DEMO_CUSTOMER.postal_code,
    country: (countryCode && ISO_TO_COUNTRY_NAME[countryCode.toUpperCase()]) || countryCode || DEMO_CUSTOMER.country,
    shipping_tier: "Standard",
  };
}

/** One-click demo stacks. IDs are placeholders: swap in real ones to see green lights. */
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
      amplitude: { id: "demo_amplitude_api_key", extra: "company:aura_demo_company", replay: true, sample: 25 },
      mixpanel: { id: "demo_mixpanel_token", extra: "company:aura_demo_company", replay: true, sample: 25 },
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
  {
    id: "spotify-tracking",
    name: "Spotify tracking",
    blurb: "Spotify pixel and Spotify Conversions API for music streaming analytics.",
    platforms: {
      spotify: { id: "d0d9d414ee7043c990dae70d80c7694f" },
      spotify_conversions: { id: "d0d9d414ee7043c990dae70d80c7694f", server_mode: true },
    },
    custom: DEMO_CUSTOM_PARAMETERS,
    user: DEMO_USER_PROPERTIES,
    userId: DEMO_USER_ID,
    requireConsent: true,
  },
];
