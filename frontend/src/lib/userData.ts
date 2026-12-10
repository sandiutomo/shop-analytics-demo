import { googleConsentSignals } from "@/lib/consent";
import type { Consent, Platform } from "@/lib/types";

/**
 * Google user-provided data (UPD) for enhanced conversions / Customer Match.
 * Implements the gtag.js "code snippet" method from Google's UPD docs:
 * a `user_data` object with plain keys (`email`, `phone_number`,
 * `address.first_name`, …). Google normalizes and SHA-256-hashes server-side,
 * so values are sent unhashed; blank/invalid fields are omitted entirely
 * (never sent empty), per the docs.
 */
export interface UserDataAddress {
  first_name?: string;
  last_name?: string;
  street?: string;
  city?: string;
  postal_code?: string;
  country?: string;
}

export interface UserDataObject {
  email?: string;
  phone_number?: string;
  address?: UserDataAddress;
}

/** Checkout shipping shape the builder reads (all fields optional/tolerant). */
export interface UserDataSource {
  full_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  postal_code?: string;
  country?: string;
}

// Platforms whose per-platform Config toggle (`user_data_enabled`) gates
// sending customer match data: Google UPD/enhanced conversions for GA4 +
// Google Ads, advanced matching for the ad pixels (Meta/TikTok/OpenAI/Snap).
export const USER_DATA_PLATFORMS: Platform[] = ["ga4", "googleads", "fbpixel", "tiktok", "openai", "snappixel"];

export function userDataSupported(platform: Platform): boolean {
  return USER_DATA_PLATFORMS.includes(platform);
}

const clean = (value: string | undefined): string => (value ?? "").trim().replace(/\s+/g, " ");

/** E.164: leading +, country code, 7–15 digits, no separators. Returns undefined when not normalizable. */
export function normalizePhoneE164(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? "").trim().replace(/[\s().-]/g, "");
  if (!trimmed) return undefined;
  let candidate: string;
  if (trimmed.startsWith("+")) candidate = trimmed;
  else if (trimmed.startsWith("00")) candidate = `+${trimmed.slice(2)}`;
  else if (/^\d+$/.test(trimmed)) candidate = `+${trimmed}`;
  else return undefined;
  return /^\+[1-9]\d{7,14}$/.test(candidate) ? candidate : undefined;
}

const COUNTRY_NAME_TO_ISO: Record<string, string> = {
  australia: "AU",
  france: "FR",
  germany: "DE",
  india: "IN",
  indonesia: "ID",
  japan: "JP",
  malaysia: "MY",
  netherlands: "NL",
  philippines: "PH",
  singapore: "SG",
  thailand: "TH",
  "united kingdom": "GB",
  uk: "GB",
  "united states": "US",
  usa: "US",
  vietnam: "VN",
};

/** ISO 3166-1 alpha-2 from a 2-letter code or a common country name; undefined when unknown (field omitted). */
export function toIsoCountryCode(raw: string | undefined): string | undefined {
  const value = clean(raw);
  if (!value) return undefined;
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  return COUNTRY_NAME_TO_ISO[value.toLowerCase()];
}

export function splitFullName(raw: string | undefined): { first_name?: string; last_name?: string } {
  const parts = clean(raw).split(" ").filter(Boolean);
  if (!parts.length) return {};
  return {
    first_name: parts[0],
    ...(parts.length > 1 ? { last_name: parts.slice(1).join(" ") } : {}),
  };
}

/**
 * Build the `user_data` object from checkout shipping data. At least one
 * field must survive for anything to be sent; email alone suffices (Google's
 * preferred identifier), address fields are best-effort match keys.
 */
export function buildUserData(source: UserDataSource): UserDataObject | undefined {
  const emailRaw = clean(source.email).toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : undefined;
  const phone_number = normalizePhoneE164(source.phone);

  const name = splitFullName(source.full_name);
  const address: UserDataAddress = {
    ...(name.first_name ? { first_name: name.first_name } : {}),
    ...(name.last_name ? { last_name: name.last_name } : {}),
    ...(clean(source.address) ? { street: clean(source.address) } : {}),
    ...(clean(source.city) ? { city: clean(source.city) } : {}),
    ...(clean(source.postal_code) ? { postal_code: clean(source.postal_code) } : {}),
    ...(toIsoCountryCode(source.country) ? { country: toIsoCountryCode(source.country) } : {}),
  };

  const out: UserDataObject = {
    ...(email ? { email } : {}),
    ...(phone_number ? { phone_number } : {}),
    ...(Object.keys(address).length ? { address } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Consent gate for attaching user_data / advanced-matching identifiers.
 * UPD is consented first-party data: GA4 attaches under analytics_storage;
 * Google Ads conversions and the ad pixels (Meta/TikTok/OpenAI/Snap) attach
 * under ad_user_data (the advertising purpose). Without a consent
 * requirement everything attaches. The GA4 debug-mode override (which
 * grants analytics_storage for DebugView) must NOT unlock user data, so
 * this reads the raw visitor choice.
 */
export function userDataAllowed(platform: Platform, consent: Consent | null, requireConsent: boolean): boolean {
  if (!userDataSupported(platform)) return false;
  if (!requireConsent) return true;
  const signals = googleConsentSignals(consent);
  return platform === "ga4" ? signals.analytics_storage === "granted" : signals.ad_user_data === "granted";
}

/**
 * Google reports enhanced-conversions problems in the `em` parameter of the
 * outgoing hit (conversion ping / GA4 collect). When a field fails, `em`
 * carries an error code instead of the hashed value:
 *   tv.1 — parameter present but empty
 *   e0   — a field failed formatting validation
 *   e1   — unsupported (legacy) browser
 *   e2   — SHA256 hashing failed
 *   e3   — page served over HTTP, not HTTPS
 * A clean `em` (hashed values, no error tokens) means EC data was accepted.
 */
export const EC_EM_ERRORS: Record<string, string> = {
  "tv.1": "parameter present but empty",
  e0: "a field failed formatting validation",
  e1: "unsupported (legacy) browser",
  e2: "SHA256 hashing failed",
  e3: "page is served over HTTP, not HTTPS",
};

export interface EcEmError {
  code: string;
  label: string;
}

export interface EcEmParse {
  /** an `em` parameter was present on the hit at all */
  present: boolean;
  errors: EcEmError[];
}

/** Parse an `em` value (may list several codes) into known EC error codes. Whole-token match, so 64-char hashes containing "e0" never false-positive. */
export function parseEcEm(raw: string | null | undefined): EcEmParse {
  const value = (raw ?? "").trim();
  if (!value) return { present: false, errors: [] };
  const errors: EcEmError[] = [];
  for (const token of value.match(/[a-z0-9]+(?:\.[0-9]+)?/gi) ?? []) {
    const code = token.toLowerCase().replace(/^\.+|\.+$/g, "");
    if (EC_EM_ERRORS[code] && !errors.some((e) => e.code === code)) {
      errors.push({ code, label: EC_EM_ERRORS[code] });
    }
  }
  return { present: true, errors };
}
