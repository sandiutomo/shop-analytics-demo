import { sha256Hex } from "@/lib/sha256";
import type { UserDataObject } from "@/lib/userData";

/**
 * Pre-hashed advanced-matching payloads for pixels that expect SHA-256 hex
 * digests instead of plain values (OpenAI Ads `oaiq` init `user` object,
 * Snap Pixel init). Normalization follows OpenAI's Measurement Pixel docs:
 * email trimmed + lowercased; phone reduced to 8–15 digits with the country
 * calling code (no `+`, no leading zeroes); names lowercased with whitespace
 * and ASCII punctuation removed (non-ASCII preserved); external IDs only
 * trimmed. Meta/TikTok hash plain values in-browser, so they don't use this.
 */

type MatchParams = Record<string, unknown>;

const str = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t : undefined;
};

export const normalizeMatchEmail = (v: unknown): string | undefined => str(v)?.toLowerCase();

/** Digits with country code, leading `+`/zeroes stripped; undefined unless 8–15 digits. */
export function normalizeMatchPhone(v: unknown): string | undefined {
  const raw = str(v);
  if (!raw) return undefined;
  let digits = raw.replace(/\D/g, "");
  digits = digits.replace(/^0+/, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : undefined;
}

export const normalizeMatchName = (v: unknown): string | undefined => {
  const raw = str(v);
  if (!raw) return undefined;
  const n = raw.toLowerCase().replace(/[\s!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, "");
  return n ? n : undefined;
};

export const hashMatchValue = (normalized: string): string => sha256Hex(normalized);

const pick = (m: MatchParams, ...keys: string[]): unknown => {
  for (const k of keys) if (m[k] !== undefined) return m[k];
  return undefined;
};

/** OpenAI `oaiq("init", { user })` object: hashed *_sha256 fields + plain geo. Accepts canonical short keys (em/ph/fn/ln/ct/st/zp) and legacy long forms. */
export function buildOpenAIUser(m: MatchParams): MatchParams {
  const out: MatchParams = {};
  const email = normalizeMatchEmail(pick(m, "em", "email"));
  if (email) out.email_sha256 = hashMatchValue(email);
  const phone = normalizeMatchPhone(pick(m, "ph", "phone", "phone_number"));
  if (phone) out.phone_number_sha256 = hashMatchValue(phone);
  const externalId = str(pick(m, "external_id", "user_id"));
  if (externalId) out.external_id_sha256 = hashMatchValue(externalId);
  const fn = normalizeMatchName(pick(m, "fn", "first_name"));
  if (fn) out.first_name_sha256 = hashMatchValue(fn);
  const ln = normalizeMatchName(pick(m, "ln", "last_name"));
  if (ln) out.last_name_sha256 = hashMatchValue(ln);
  const country = str(pick(m, "country"));
  if (country) out.country = country.length === 2 ? country.toUpperCase() : country;
  const city = str(pick(m, "ct", "city"));
  if (city) out.city = city;
  const region = str(pick(m, "st", "state", "region"));
  if (region) out.region = region;
  const postal = str(pick(m, "zp", "postal_code", "zip"));
  if (postal) out.postal_code = postal;
  return out;
}

/** Snap Pixel init third argument: hashed email/phone only. Accepts short (em/ph) and legacy long-form keys. */
export function buildSnapUser(m: MatchParams): MatchParams {
  const out: MatchParams = {};
  const email = normalizeMatchEmail(pick(m, "em", "email"));
  if (email) out.user_email = hashMatchValue(email);
  const phone = normalizeMatchPhone(pick(m, "ph", "phone", "phone_number"));
  if (phone) out.user_phone_number = hashMatchValue(phone);
  return out;
}

/** Spotify pixel advanced matching (SDK mode): hashed identifiers attached to event payload. */
export function buildSpotifyUser(m: MatchParams): MatchParams {
  const out: MatchParams = {};
  const email = normalizeMatchEmail(pick(m, "em", "email"));
  if (email) out.hashed_email = hashMatchValue(email);
  const phone = normalizeMatchPhone(pick(m, "ph", "phone", "phone_number"));
  if (phone) out.hashed_phone_number = hashMatchValue(phone);
  const externalId = str(pick(m, "external_id", "user_id"));
  if (externalId) out.external_id = hashMatchValue(externalId);
  return out;
}

/** Spotify AM is checkout-gated like Meta: email/phone only exist once the
 *  checkout form supplies them. Before checkout no identifiers are attached;
 *  from checkout on, scraped contact data wins and the known external ID
 *  (Config match data / account ID) rides along. */
export function buildSpotifyAdvancedMatch(m: MatchParams, checkoutUd?: UserDataObject): MatchParams {
  if (!checkoutUd) return {};
  const known = buildSpotifyUser(m);
  const contact = buildSpotifyUser({
    ...(checkoutUd.email ? { email: checkoutUd.email } : {}),
    ...(checkoutUd.phone_number ? { phone_number: checkoutUd.phone_number } : {}),
  });
  return {
    ...(known.external_id ? { external_id: known.external_id } : {}),
    ...contact,
  };
}
