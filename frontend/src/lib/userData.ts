import { googleConsentSignals } from "@/lib/consent";
import type { Consent, Platform } from "@/lib/types";

/**
 * Google user-provided data (UPD) for enhanced conversions / Customer Match.
 * Implements the gtag.js "code snippet" method from Google's UPD docs:
 * a `user_data` object with plain keys (`email`, `phone_number`,
 * `address.first_name`, …). The Google tag normalizes and SHA-256-hashes
 * them in the browser (the collect hit's `em` parameter carries the hashes),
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
// Google Ads, advanced matching for the ad pixels (Meta/TikTok/OpenAI/Snap/X/Pinterest/Reddit).
// GTM is deliberately NOT here: it has no toggle: checkout user_data is
// always stashed in sessionStorage (consent-gated via userDataAllowed below)
// for the container to read via a Custom JS variable.
export const USER_DATA_PLATFORMS: Platform[] = ["ga4", "googleads", "fbpixel", "tiktok", "openai", "snappixel", "xpixel", "pinterest", "reddit", "spotify", "spotify_conversions"];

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
  else if (/^\d+$/.test(trimmed)) {
    // Common local formats (e.g. 0812… / 08xx) are not E.164. Heuristic:
    // leading 0 -> treat as Indonesia (+62) for this demo dataset.
    if (trimmed.startsWith("0")) candidate = `+62${trimmed.replace(/^0+/, "")}`;
    else candidate = `+${trimmed}`;
  } else return undefined;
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
 * Google Ads conversions and the ad pixels (Meta/TikTok/OpenAI/Snap/X/Pinterest/Reddit) attach
 * under ad_user_data (the advertising purpose). GTM has no destination of
 * its own: its container may fire GA4 and/or Ads tags: so GTM requires
 * BOTH analytics_storage and ad_user_data granted. Without a consent
 * requirement everything attaches. GA4 debug mode does not change
 * consent, so this simply reads the raw visitor choice.
 */
export function userDataAllowed(platform: Platform, consent: Consent | null, requireConsent: boolean): boolean {
  // GTM is toggle-less (always stashed under consent), so it bypasses the
  // supported-set check and is gated by consent alone below.
  if (platform !== "gtm" && !userDataSupported(platform)) return false;
  if (!requireConsent) return true;
  const signals = googleConsentSignals(consent);
  if (platform === "ga4") return signals.analytics_storage === "granted";
  if (platform === "gtm") return signals.analytics_storage === "granted" && signals.ad_user_data === "granted";
  return signals.ad_user_data === "granted";
}

/**
 * Google reports enhanced-conversions problems in the `em` parameter of the
 * outgoing hit (conversion ping / GA4 collect). Verified against gtag.js
 * source: every `em` value starts with the version marker `tv.1` (always
 * present, never an error: likewise `tvd.1` in the `emd` metadata param),
 * followed by `~`-joined `<field>.<value>` tokens. A field that fails
 * carries an `eN` code instead of its hashed value (`em.e0`, `pn.e2`, …),
 * and a page-level failure is a single global token (`ec.e3`):
 *   e0: formatting validation failed (invalid format or non-string value)
 *   e1: SHA-256 hashing unavailable (no crypto.subtle, legacy browser)
 *   e2: SHA-256 hashing failed
 *   e3: page served over HTTP, not HTTPS (global `ec.e3` token)
 * A clean `em` (tv.1 + hashed/plain field values) means EC data was accepted.
 */
export const EC_EM_ERRORS: Record<string, string> = {
  e0: "failed formatting validation",
  e1: "SHA-256 hashing unavailable (no crypto.subtle: legacy browser)",
  e2: "SHA-256 hashing failed",
  e3: "page is served over HTTP, not HTTPS",
};

/** `em` field abbreviations → user-data field names, for labelling per-field errors. */
export const EC_EM_FIELDS: Record<string, string> = {
  em: "email",
  pn: "phone_number",
  fn: "first_name",
  ln: "last_name",
  sa: "street",
  ct: "city",
  rg: "region",
  pc: "postal_code",
  co: "country",
  rem: "raw_email",
  rpn: "raw_phone_number",
  rfn: "raw_first_name",
  rln: "raw_last_name",
  rsa: "raw_street",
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

/**
 * Parse an `em` value (may list several codes) into known EC errors. Only a
 * whole token value of exactly `e0`–`e3` counts: so the `tv.1` version
 * marker, 43-char hashes containing "e0"-like substrings, and plain values
 * (city/postal_code/country are sent unhashed) never false-positive.
 */
export function parseEcEm(raw: string | null | undefined): EcEmParse {
  const value = (raw ?? "").trim();
  if (!value) return { present: false, errors: [] };
  const errors: EcEmError[] = [];
  for (const rawToken of value.split(/[~,\s;]+/)) {
    const token = rawToken.toLowerCase().replace(/^\.+|\.+$/g, "");
    const fieldMatch = token.match(/^([a-z]{2,3})(\d*)\.(e[0-3])$/);
    const bareMatch = fieldMatch ? null : token.match(/^e[0-3]$/);
    if (!fieldMatch && !bareMatch) continue;
    const code = token;
    if (errors.some((e) => e.code === code)) continue;
    const errCode = fieldMatch ? fieldMatch[3] : token;
    const fieldName = fieldMatch ? EC_EM_FIELDS[fieldMatch[1]] : undefined;
    errors.push({ code, label: fieldName ? `${fieldName}: ${EC_EM_ERRORS[errCode]}` : EC_EM_ERRORS[errCode] });
  }
  return { present: true, errors };
}
