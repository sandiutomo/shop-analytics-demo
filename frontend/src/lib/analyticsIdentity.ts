export interface CookieIdentityDetail {
  name: string;
  value: string;
}

type CookieEntry = { name: string; value: string };

function cookieEntries(cookieString: string): CookieEntry[] {
  return cookieString.split(";").map((entry) => {
    const cookie = entry.trim();
    const separator = cookie.indexOf("=");
    return separator < 0
      ? null
      : { name: cookie.slice(0, separator), value: cookie.slice(separator + 1) };
  }).filter((cookie): cookie is CookieEntry => cookie !== null);
}

export function readPiwikVisitorIdCookie(cookieString: string, siteId: string): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString)
    .filter((cookie) => cookie.name === "_pk_id" || cookie.name.startsWith("_pk_id."));
  const cookie = cookies.find(({ name }) => name.split(".")[1] === siteId)
    ?? (cookies.length === 1 ? cookies[0] : null);
  const value = cookie?.value.split(".")[0] || null;
  return cookie && value ? { name: cookie.name, value } : null;
}

export function readPiwikVisitorId(cookieString: string, siteId: string): string | null {
  return readPiwikVisitorIdCookie(cookieString, siteId)?.value ?? null;
}

export function readHeapVisitorIdCookie(cookieString: string, appId: string): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString)
    .filter((cookie) => cookie.name.startsWith("_hp5_meta.")
      || cookie.name.startsWith("_hp2_id.")
      || cookie.name === "_hp5_meta"
      || cookie.name === "_hp2_id");
  const cookie = cookies.find(({ name }) => name.endsWith(`.${appId}`))
    ?? (cookies.length === 1 ? cookies[0] : null);
  if (!cookie) return null;

  let value = cookie.value;
  try {
    value = decodeURIComponent(value);
  } catch {
    // Some browsers expose the cookie value already decoded.
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || !("userId" in parsed)) return null;
    const userId = parsed.userId;
    const text = typeof userId === "string" || typeof userId === "number" ? String(userId) : "";
    return text ? { name: cookie.name, value: text } : null;
  } catch {
    return null;
  }
}

export function readHeapVisitorId(cookieString: string, appId: string): string | null {
  return readHeapVisitorIdCookie(cookieString, appId)?.value ?? null;
}

function base64DecodeUtf8(value: string): string | null {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "");
  if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null;
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function objectFieldText(obj: Record<string, unknown>, fields: string[]): string | null {
  for (const field of fields) {
    const value = obj[field];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number") return String(value);
  }
  return null;
}

/** MoEngage cookie payloads are compressed-key JSON, either plain or base64url-encoded (v3). */
function moengageObjectFromValue(value: string): Record<string, unknown> | null {
  const decoded = decode(value);
  const direct = parseJsonObject(decoded);
  if (direct) return direct;
  try {
    const asString: unknown = JSON.parse(decoded);
    if (typeof asString === "string") {
      const inner = parseJsonObject(asString) ?? (base64DecodeUtf8(asString) ? parseJsonObject(base64DecodeUtf8(asString) as string) : null);
      if (inner) return inner;
    }
  } catch {
    // Not a JSON string wrapper; fall through to base64 decoding.
  }
  const fromBase64 = base64DecodeUtf8(decoded);
  return fromBase64 ? parseJsonObject(fromBase64) : null;
}

export function readMoEngageDeviceIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString);
  // `moe_uuid` is the raw deviceUuid cookie the SDK still writes on save().
  const uuid = cookies.find((cookie) => cookie.name === "moe_uuid")?.value;
  if (uuid) {
    const value = decode(uuid);
    if (value) return { name: "moe_uuid", value };
  }
  // `moe_u_d` is the compressed USER_DATA cookie; v3 stores the device id as `d_uid`.
  const userCookie = cookies.find((cookie) => cookie.name === "moe_u_d");
  if (userCookie?.value) {
    const obj = moengageObjectFromValue(userCookie.value);
    const value = obj ? objectFieldText(obj, ["d_uid", "deviceUuid", "d_id", "deviceUniqueId"]) : null;
    if (value) return { name: "moe_u_d", value };
  }
  // `moe_d_d` is the legacy DEVICE_DATA cookie: compressed/deviceUniqueId JSON, or a raw id in old SDKs.
  const deviceCookie = cookies.find((cookie) => cookie.name === "moe_d_d");
  if (deviceCookie?.value) {
    const obj = moengageObjectFromValue(deviceCookie.value);
    const value = obj ? objectFieldText(obj, ["deviceUniqueId", "d_uid", "deviceUuid", "d_id"]) : null;
    if (value) return { name: "moe_d_d", value };
    const raw = decode(deviceCookie.value);
    if (/^[A-Za-z0-9._-]+$/.test(raw)) return { name: "moe_d_d", value: raw };
  }
  return null;
}

export function readMoEngageDeviceId(cookieString: string): string | null {
  return readMoEngageDeviceIdCookie(cookieString)?.value ?? null;
}

/**
 * MoEngage's current Web SDK persists identity in localStorage `MOE_DATA`:
 * `USER_DATA.deviceUuid` (what getCurrentDeviceId() returns) and
 * `DEVICE_DATA.deviceUniqueId`. Keys may carry an SDK prefix.
 */
export function readMoEngageDeviceIdFromStorage(raw: string | null): CookieIdentityDetail | null {
  if (!raw) return null;
  const root = parseJsonObject(raw);
  if (!root) return null;
  const pick = (suffix: string): unknown => {
    const key = Object.keys(root).find((candidate) => candidate === suffix || candidate.endsWith(`_${suffix}`));
    return key ? root[key] : null;
  };
  const asObject = (value: unknown): Record<string, unknown> | null =>
    typeof value === "string" ? moengageObjectFromValue(value)
      : typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown>
      : null;
  const userData = asObject(pick("USER_DATA"));
  const fromUser = userData ? objectFieldText(userData, ["deviceUuid", "d_id", "deviceUniqueId", "d_uid"]) : null;
  if (fromUser) return { name: "MOE_DATA", value: fromUser };
  const deviceData = asObject(pick("DEVICE_DATA"));
  const fromDevice = deviceData ? objectFieldText(deviceData, ["deviceUniqueId", "d_uid", "deviceUuid", "d_id"]) : null;
  return fromDevice ? { name: "MOE_DATA", value: fromDevice } : null;
}

/** CleverTap GUID: localStorage `WZRK_G` holds encodeURIComponent(JSON.stringify(guid)); cookie is the fallback. */
export function readCleverTapGuid(storageValue: string | null, cookieString = ""): CookieIdentityDetail | null {
  const fromRaw = (raw: string | null): string | null => {
    if (!raw) return null;
    const decoded = decode(raw);
    try {
      const parsed: unknown = JSON.parse(decoded);
      if (typeof parsed === "string" && parsed) return parsed;
    } catch {
      // Raw GUID stored without the JSON wrapper.
    }
    return /^[A-Za-z0-9-]{32,}$/.test(decoded) ? decoded : null;
  };
  const fromStorage = fromRaw(storageValue);
  if (fromStorage) return { name: "WZRK_G", value: fromStorage };
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "WZRK_G");
  const fromCookie = cookie ? fromRaw(cookie.value) : null;
  return fromCookie ? { name: "WZRK_G", value: fromCookie } : null;
}

export function readPianoVisitorIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString);
  const pcid = cookies.find((cookie) => cookie.name === "_pcid")?.value;
  if (pcid) {
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(pcid));
      if (typeof parsed === "object" && parsed !== null && "browserId" in parsed) {
        const browserId = (parsed as { browserId?: unknown }).browserId;
        const text = typeof browserId === "string" || typeof browserId === "number" ? String(browserId) : "";
        return text ? { name: "_pcid", value: text } : null;
      }
    } catch {
      // Older SDKs stored the visitor ID in pa_vid without the JSON wrapper.
    }
  }
  const legacy = cookies.find((cookie) => cookie.name === "pa_vid")?.value;
  return legacy ? { name: "pa_vid", value: legacy } : null;
}

export function readPianoVisitorId(cookieString: string): string | null {
  return readPianoVisitorIdCookie(cookieString)?.value ?? null;
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function jsonField(value: string, fields: string[]): string | null {
  try {
    const parsed: unknown = JSON.parse(decode(value));
    if (typeof parsed !== "object" || parsed === null) return null;
    for (const field of fields) {
      const fieldValue = (parsed as Record<string, unknown>)[field];
      if (typeof fieldValue === "string" && fieldValue) return fieldValue;
      if (typeof fieldValue === "number") return String(fieldValue);
    }
  } catch {
    return null;
  }
  return null;
}

/** Snowplow: `_sp_id.<domain-hash>` cookie holds JSON with the domain_userid in `id`. */
export function readSnowplowVisitorIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name.startsWith("_sp_id"));
  if (!cookie) return null;
  const value = jsonField(cookie.value, ["id", "domain_userid", "uid"]);
  return value ? { name: cookie.name, value } : null;
}

/** Tealium: `utag_main` (or split `utag_main_*` cookies) encode `v_id:<id>` among `$`-separated fields. */
export function readTealiumVisitorIdCookie(cookieString: string): CookieIdentityDetail | null {
  for (const cookie of cookieEntries(cookieString).filter((entry) => entry.name.startsWith("utag_main"))) {
    const match = decode(cookie.value).match(/(?:^|[$&;])v_id[:=]([^$&;]+)/);
    if (match?.[1]) return { name: cookie.name, value: match[1] };
    if (cookie.name === "utag_main_v_id" && cookie.value) return { name: cookie.name, value: decode(cookie.value) };
  }
  return null;
}

/** AB Tasty: the `ABTasty` cookie carries the visitor ID as its `uid` field. */
export function readAbTastyVisitorIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "ABTasty");
  const match = cookie ? decode(cookie.value).match(/(?:^|&)uid=([^&]+)/) : null;
  return cookie && match?.[1] ? { name: cookie.name, value: match[1] } : null;
}

/**
 * Klaviyo: `__kla_id` stores Base64(UTF-8 JSON.stringify(identity)) — never a raw ID.
 * The identity object carries $exchange_id / id / $id / $kid / $anonymous / cid.
 */
export function readKlaviyoIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "__kla_id");
  if (!cookie?.value) return null;
  const decoded = decode(cookie.value);
  const fields = ["$exchange_id", "id", "$id", "$kid", "$anonymous", "cid"];
  const plain = parseJsonObject(decoded);
  const fromPlain = plain ? objectFieldText(plain, fields) : null;
  const base64Text = base64DecodeUtf8(decoded);
  const base64Object = base64Text ? parseJsonObject(base64Text) : null;
  const fromBase64 = base64Object ? objectFieldText(base64Object, fields) : null;
  // A JSON identity object without any ID field is still an identity blob — never surface it raw.
  if (plain || base64Object) return fromPlain ?? fromBase64 ? { name: cookie.name, value: (fromPlain ?? fromBase64) as string } : null;
  const value = /^[A-Za-z0-9._-]+$/.test(decoded) ? decoded : null;
  return value ? { name: cookie.name, value } : null;
}

/** Fullstory: `fs_uid_<org-id>` cookie (legacy `_fs_uid`) holds the user identifier. */
export function readFullstoryIdCookie(cookieString: string, orgId: string): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString).filter((entry) => entry.name.startsWith("fs_uid") || entry.name.startsWith("_fs_uid"));
  const cookie = cookies.find((entry) => entry.name === `fs_uid_${orgId}` || entry.name === `_fs_uid_${orgId}`)
    ?? (cookies.length === 1 ? cookies[0] : null);
  const value = cookie ? decode(cookie.value).split(/[&|]/)[0] : null;
  return cookie && value ? { name: cookie.name, value } : null;
}

/**
 * Adobe ECID cookies: `s_ecid` (AppMeasurement) and `AMCV_<orgId>` (Experience Cloud ID
 * service) both carry the ECID inside a pipe-delimited value as `MCMID|<digits>`.
 * Plain legacy values (s_vi/s_fid, or a raw s_ecid) are returned as-is.
 */
export function readAdobeVisitorId(cookieString: string, orgId?: string | null): CookieIdentityDetail | null {
  const cookies = cookieEntries(cookieString);
  const mcmid = (value: string): string | null => decode(value).match(/(?:^|\|)MCMID\|(\d+)/)?.[1] ?? null;

  const amcv = (orgId ? cookies.find((candidate) => candidate.name === `AMCV_${orgId}`) : undefined)
    ?? cookies.find((candidate) => candidate.name.startsWith("AMCV_"));
  const sEcid = cookies.find((candidate) => candidate.name === "s_ecid");
  for (const cookie of [sEcid, amcv]) {
    if (!cookie?.value) continue;
    const parsed = mcmid(cookie.value);
    if (parsed) return { name: cookie.name, value: parsed };
  }
  if (sEcid?.value) return { name: "s_ecid", value: decode(sEcid.value) };
  for (const name of ["s_vi", "s_fid"]) {
    const cookie = cookies.find((candidate) => candidate.name === name);
    if (cookie?.value) return { name, value: decode(cookie.value) };
  }
  return null;
}

/**
 * Google Ads: the tag mints `_gcl_au` = `1.<domain-hash>.<random>.<timestamp>`
 * (Cv() = `<random>.<ts>`, Ov() prefixes `1.<hash>.`) — the persistent Ads
 * browser ID. Surface `<random>.<timestamp>` like GA4's `_ga` client_id.
 */
export function readGclAuBrowserIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "_gcl_au");
  if (!cookie?.value) return null;
  const decoded = decode(cookie.value);
  const parts = decoded.split(".");
  const tail = parts.slice(-2).join(".");
  const value = parts.length >= 3 && /^\d+\.\d+$/.test(tail) ? tail : decoded;
  return value ? { name: cookie.name, value } : null;
}

/**
 * Contentsquare: `_cs_id` = `<user UUID>.<created>.<visits>.<last pageview>.
 * <last visit>.<drawn>.<expires>[.<shared>][.<identity print>]` (dots inside
 * values escaped as `__DOT__`). The visitor ID is the first segment. On
 * cookieless projects the same value lives in localStorage `_cs_id` instead.
 */
export function readContentsquareVisitorId(rawValue: string | null, name = "_cs_id"): CookieIdentityDetail | null {
  if (!rawValue) return null;
  const first = decode(rawValue).split(".")[0].replace(/__DOT__/g, ".");
  return /^[0-9a-fA-F-]{8,}$/.test(first) ? { name, value: first } : null;
}

export function readContentsquareVisitorIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "_cs_id");
  return readContentsquareVisitorId(cookie?.value ?? null);
}

/** Google Ads: `_gcl_aw` = `GCL.<timestamp>.<gclid>` — the click ID is the last segment. */
export function readGclAwClickIdCookie(cookieString: string): CookieIdentityDetail | null {
  const cookie = cookieEntries(cookieString).find((entry) => entry.name === "_gcl_aw");
  if (!cookie?.value) return null;
  const last = decode(cookie.value).split(".").pop() ?? "";
  return /^[\w-]+$/.test(last) ? { name: cookie.name, value: last } : null;
}
