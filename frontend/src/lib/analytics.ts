// Real, hardcoded vendor integrations. Each enabled platform loads its own official
// snippet/script and receives every funnel event through its native API.
import type { AmInfo, Consent, Dispatch, EcInfo, HitInfo, KeyValue, Platform, PlatformSetting, ServerInfo } from "@/lib/types";
import { googleConsentSignals, purposeDecision, type GoogleConsentSignals } from "@/lib/consent";
import { GOOGLE_TAG_PLATFORMS, PLATFORM_PURPOSES } from "@/lib/platformConsent";
import { NATIVE_SAMPLING, REPLAY_DEFAULT, REPLAY_HINT, REPLAY_STOPS, replayOn, replaySample, snapReplaySample } from "@/lib/platformReplay";
import { expectHit, installNetMon, isPlatformBlocked as isSimBlocked, param, setGoogleTagGatewayUrl, word } from "@/lib/netmon";
import { StatsigClient } from "@statsig/js-client";
import { readAbTastyVisitorIdCookie, readAdobeVisitorId, readCleverTapGuid, readContentsquareVisitorId, readContentsquareVisitorIdCookie, readFullstoryIdCookie, readGclAuBrowserIdCookie, readGclAwClickIdCookie, readHeapVisitorIdCookie, readKlaviyoIdCookie, readMoEngageDeviceIdCookie, readMoEngageDeviceIdFromStorage, readPianoVisitorIdCookie, readPiwikVisitorIdCookie, readSnowplowVisitorIdCookie, readTealiumVisitorIdCookie } from "@/lib/analyticsIdentity";
import { debugOn } from "@/lib/platformDebug";
import { buildUserData, normalizePhoneE164, parseEcEm, userDataAllowed, type UserDataObject, type UserDataSource } from "@/lib/userData";
import { buildOpenAIUser, buildSnapUser, buildSpotifyAdvancedMatch, buildSpotifyUser } from "@/lib/advancedMatching";
import { consentCodesForUpdate, type ConsentSignalValues } from "@/lib/consentEncoding";
import { amplitudeAutocaptureValue, autocaptureEnabled, autocaptureSupported, autocaptureValues, heapAutocaptureConfig, mixpanelAutocaptureValue } from "@/lib/platformAutocapture";
import { DEMO_GROUP_PROPERTIES } from "@/lib/presets";

export { GOOGLE_TAG_PLATFORMS, PLATFORM_PURPOSES } from "@/lib/platformConsent";

type Params = Record<string, unknown>;
type Item = { item_id: string; item_name: string; price: number; quantity: number };
// Vendor globals are untyped third-party objects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const w = window as unknown as Record<string, any>;

/** Platforms grouped by what they do: drives the Config page sections and the global ordering. */
export const PLATFORM_GROUPS: { id: string; title: string; blurb: string; platforms: Platform[] }[] = [
  { id: "tagcdp", title: "Tag Management, CDP & Data Pipelines", blurb: "", platforms: ["gtm", "adobelaunch", "matomo_tag_manager", "tealium", "segment", "treasuredata", "snowplow", "elevar"] },
  { id: "web", title: "Web Analytics", blurb: "", platforms: ["ga4", "adobe", "adobecja", "matomo", "piwikpro", "plausible", "piano", "fathom", "umami", "rybbit", "simpleanalytics", "goatcounter"] },
  { id: "product", title: "Product Analytics", blurb: "", platforms: ["mixpanel", "amplitude", "posthog", "heap", "pug", "openpanel", "countly"] },
  { id: "replay", title: "Session Replay & Heatmaps", blurb: "", platforms: ["clarity", "fullstory", "contentsquare"] },
  { id: "engagement", title: "Customer Engagement", blurb: "", platforms: ["adobejourneyoptimizer", "braze", "moengage", "insider", "klaviyo", "clevertap", "onesignal", "d365", "salesforcedatacloud", "salesforcemc"] },
  { id: "experimentation", title: "Experimentation", blurb: "", platforms: ["abtasty", "adobetarget", "launchdarkly", "optimizely", "statsig"] },
  { id: "ads", title: "Ad Pixels & Conversion Tags", blurb: "", platforms: ["googleads", "bingads", "openai", "fbpixel", "tiktok", "xpixel", "linkedin", "snappixel", "spotify", "pinterest", "reddit"] },
];
export const PLATFORM_ORDER: Platform[] = PLATFORM_GROUPS.flatMap((g) => g.platforms);

/** Platforms with a server-side delivery mode (Config Browser ⇄ Server switch):
 *  in Server mode no browser tag loads; the demo backend sends to the vendor API. */
export const SERVER_PLATFORMS: Platform[] = ["fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe", "heap", "rybbit", "spotify"];
export const serverMode = (s: PlatformSetting): boolean => Boolean(s.server_mode) && SERVER_PLATFORMS.includes(s.platform);
/** Token label per server-mode platform that needs a separate secret. Mixpanel,
 *  Amplitude, PostHog, Umami, Heap, and Adobe need none: the ID above is the credential. */
export const SERVER_TOKEN_LABEL: Partial<Record<Platform, string>> = {
  fbpixel: "Meta access token",
  tiktok: "TikTok access token",
  ga4: "Measurement Protocol API secret",
  braze: "Braze REST API key",
  rybbit: "Rybbit API key (optional, for attribution)",
  spotify: "Spotify CAPI token",
};

/** Vendor API name per server-mode platform (EventDock relay wording). */
export const SERVER_VENDOR_LABEL: Partial<Record<Platform, string>> = {
  fbpixel: "Meta Conversions API",
  tiktok: "TikTok Events API",
  ga4: "GA4 Measurement Protocol",
  mixpanel: "Mixpanel Track API",
  amplitude: "Amplitude HTTP API",
  posthog: "PostHog Capture API",
  braze: "Braze REST API",
  umami: "Umami Send API",
  adobe: "Adobe Edge Network",
  heap: "Heap Track API",
  rybbit: "Rybbit API",
  spotify: "Spotify Conversions API",
};

/** Session-replay defaults/helpers live in platformReplay (pure, unit-testable); re-exported here for existing imports. */
export { NATIVE_SAMPLING, REPLAY_DEFAULT, REPLAY_HINT, REPLAY_STOPS, replayOn, replaySample, snapReplaySample };

/** Roll once per browser session per platform+rate, so a session is consistently recorded or not. */
function sampled(s: PlatformSetting): boolean {
  if (!replayOn(s)) return false;
  const rate = replaySample(s);
  const key = `aura.replay.${s.platform}`;
  const prev = sessionStorage.getItem(key);
  if (prev?.startsWith(`${rate}:`)) return prev.endsWith(":1");
  const hit = Math.random() * 100 < rate;
  sessionStorage.setItem(key, `${rate}:${hit ? 1 : 0}`);
  return hit;
}

/** Platforms whose SDK is loaded and recording this session (native-sampled ones count when rate > 0). */
export function recordingPlatforms(): Platform[] {
  return settings
    .filter((s) => !serverMode(s) && loaded[s.platform] && REPLAY_DEFAULT[s.platform] !== undefined && replayOn(s))
    .filter((s) => (NATIVE_SAMPLING[s.platform] ? replaySample(s) > 0 : sampled(s)))
    .map((s) => s.platform);
}

// ---------- replay session links ----------
export interface ReplaySession {
  platform: Platform;
  id: string | null;
  url: string | null;
}
const within = <T,>(pr: Promise<T>, ms = 1500) => Promise.race([pr, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
const str = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));

export interface PlatformIdentity {
  identifiers: { name: string; value: string | null; source: string }[];
  unavailableReason?: string;
}

/** Last Adobe Alloy configure() rejection, surfaced in the identity panel instead of a silent blank. */
let adobeConfigureError: string | null = null;
/** Adobe Analytics / CJA / Journey Optimizer share one Alloy instance per page: inject + configure once per Datastream/org pair. */
let alloyInjected = false;
let alloyConfiguredKey: string | null = null;

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  const value = document.cookie.split(";").map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
  return value || null;
}

function decodeCookieValue(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Single deviceId shared by the Amplitude analytics SDK and the Session Replay plugin.
 * Amplitude warns when their device IDs differ, so resolve one ID up front: from the SDK's
 * own `AMP_<apiKey[0:10]>` identity cookie when present, else a persisted demo seed:
 * and pass it to both `amplitude.init({ deviceId })` and `sessionReplay.plugin({ deviceId })`.
 * Pinning also bypasses the SDK's legacy/marketing-cookie deviceId priority chain, which
 * can resurrect a stale ID that the replay plugin does not share.
 */
function resolveAmplitudeDeviceId(apiKey: string): string {
  const key10 = apiKey.slice(0, 10);
  const raw = readCookie(`AMP_${key10}`);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(raw));
      const deviceId = (parsed as { deviceId?: unknown } | null)?.deviceId;
      if (typeof deviceId === "string" && deviceId) return deviceId;
    } catch {
      const legacy = decodeURIComponent(raw).split(".")[0];
      if (/^[0-9a-fA-F-]{8,}$/.test(legacy)) return legacy;
    }
  }
  const seedKey = `aura.amplitude.deviceId.${key10}`;
  const stored = localStorage.getItem(seedKey);
  if (stored) return stored;
  const fresh = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
        const rand = Math.floor(Math.random() * 16);
        return (char === "x" ? rand : (rand & 0x3) | 0x8).toString(16);
      });
  localStorage.setItem(seedKey, fresh);
  return fresh;
}

export async function readPlatformIdentity(platform: Platform, analyticsId: string): Promise<PlatformIdentity> {
  switch (platform) {
    case "ga4": {
      const clientId = await within(new Promise<unknown>((resolve) => {
        if (typeof w.gtag !== "function") return resolve(null);
        w.gtag("get", analyticsId, "client_id", (value: unknown) => resolve(value));
      }));
      const gaCookie = readCookie("_ga");
      const cookieClientId = gaCookie?.split(".").slice(-2).join(".") ?? null;
      const fromTag = str(clientId);
      return {
        identifiers: [{
          name: "client_id",
          value: fromTag ?? cookieClientId,
          source: fromTag ? "gtag client_id" : "_ga cookie",
        }],
      };
    }
    case "mixpanel":
      return {
        identifiers: [
          { name: "distinct_id", value: str(w.mixpanel?.get_distinct_id?.()), source: "SDK get_distinct_id()" },
          { name: "device_id", value: str(w.mixpanel?.get_property?.("$device_id")), source: "SDK $device_id" },
        ],
      };
    case "amplitude":
      return {
        identifiers: [
          { name: "device_id", value: str(w.amplitude?.getDeviceId?.() ?? w.amplitude?.options?.deviceId), source: "SDK getDeviceId()" },
          // Amplitude has no distinct_id name in the browser SDK; user_id (setUserId/getUserId) is the equivalent distinct ID.
          { name: "user_id", value: str(w.amplitude?.getUserId?.() ?? w.amplitude?.options?.userId), source: "SDK getUserId()" },
        ],
      };
    case "posthog":
      return {
        identifiers: [
          { name: "distinct_id", value: str(w.posthog?.get_distinct_id?.()), source: "SDK get_distinct_id()" },
          { name: "device_id", value: str(w.posthog?.get_property?.("$device_id")), source: "SDK $device_id" },
        ],
      };
    case "matomo": {
      const fromSdk = str(w.Matomo?.getAsyncTracker?.()?.getVisitorId?.());
      const fromCookie = readPiwikVisitorIdCookie(document.cookie, analyticsId);
      return {
        identifiers: [{
          name: "visitor_id",
          value: fromSdk ?? fromCookie?.value ?? null,
          source: fromSdk ? "SDK getVisitorId()" : fromCookie ? `${fromCookie.name} cookie` : "SDK / _pk_id cookie",
        }],
      };
    }
    case "piwikpro": {
      const fromCookie = readPiwikVisitorIdCookie(document.cookie, analyticsId);
      return { identifiers: [{ name: "visitor_id", value: fromCookie?.value ?? null, source: fromCookie ? `${fromCookie.name} cookie` : "_pk_id cookie" }] };
    }
    case "segment":
      return { identifiers: [{ name: "anonymousId", value: str(w.analytics?.user?.()?.anonymousId?.()), source: "SDK user().anonymousId()" }] };
    case "braze":
      return { identifiers: [{ name: "device_id", value: str(w.braze?.getDeviceId?.()), source: "SDK getDeviceId()" }] };
    case "heap": {
      const fromCookie = readHeapVisitorIdCookie(document.cookie, analyticsId);
      return { identifiers: [{ name: "heap_user_id", value: fromCookie?.value ?? null, source: fromCookie ? `${fromCookie.name} userId` : "_hp5_meta/_hp2_id cookie" }] };
    }

    case "adobe":
    case "adobecja":
    case "adobejourneyoptimizer": {
      const orgId = settings.find((s) => s.platform === platform)?.extra || settings.find((s) => s.platform === "adobe")?.extra || "ABC123@AdobeOrg";
      let identityError: string | null = null;
      const identity = typeof w.alloy === "function"
        ? await within(Promise.resolve().then(() => w.alloy("getIdentity")).catch((error: unknown) => {
            identityError = error instanceof Error ? error.message : String(error);
            return null;
          }), 5000)
        : null;
      const ecid = str(identity?.identity?.ECID);
      if (ecid) {
        return { identifiers: [{ name: "ECID", value: ecid, source: "SDK getIdentity()" }] };
      }
      const cookieIdentity = readAdobeVisitorId(document.cookie, orgId);
      if (cookieIdentity) {
        return { identifiers: [{ name: "ECID", value: cookieIdentity.value, source: `${cookieIdentity.name} MCMID` }] };
      }
      const failure = adobeConfigureError ?? identityError;
      return {
        identifiers: [],
        unavailableReason: failure
          ? `ECID unavailable: Alloy failed: ${failure} (check Datastream ID + IMS Org ID in Config)`
          : "ECID not minted yet: Alloy not configured or still loading (check Datastream ID + IMS Org ID)",
      };
    }
    case "piano": {
      const fromSdk = str(w.pa?.getVisitorId?.());
      const fromCookie = readPianoVisitorIdCookie(document.cookie);
      return {
        identifiers: [{
          name: "visitor_id",
          value: fromSdk ?? fromCookie?.value ?? null,
          source: fromSdk ? "SDK getVisitorId()" : fromCookie ? `${fromCookie.name} cookie` : "SDK / _pcid cookie",
        }],
      };
    }
    case "fathom":
      return { identifiers: [], unavailableReason: COOKIELESS_REASON };
    case "adobelaunch":
      return { identifiers: [], unavailableReason: "Tag manager: IDs come from your configured tags." };
    case "clarity": {
      const metadata = await within(new Promise<{ userId?: string } | null>((resolve) => {
        if (typeof w.clarity !== "function") return resolve(null);
        w.clarity("metadata", (value: { userId?: string } | null) => resolve(value), false, true, true);
      }));
      const clarityCookie = readCookie("_clck")?.split("|")[0] ?? null;
      const fromSdk = str(metadata?.userId);
      return {
        identifiers: [{
          name: "userId",
          value: fromSdk ?? clarityCookie,
          source: fromSdk ? "SDK metadata" : "_clck cookie",
        }],
      };
    }
    case "contentsquare": {
      // _cs_id first segment is the visitor UUID (cookieless projects keep the same value in localStorage).
      const fromCookie = readContentsquareVisitorIdCookie(document.cookie);
      const fromStorage = fromCookie ? null : readContentsquareVisitorId(localStorage.getItem("_cs_id"));
      return {
        identifiers: [{
          name: "visitor_id",
          value: fromCookie?.value ?? fromStorage?.value ?? null,
          source: fromCookie ? "_cs_id cookie" : fromStorage ? "localStorage _cs_id" : "_cs_id cookie",
        }],
      };
    }
    case "fbpixel":
      return { identifiers: [{ name: "browser_id", value: readCookie("_fbp"), source: "_fbp cookie" }] };
    case "tiktok":
      return { identifiers: [{ name: "browser_id", value: readCookie("_ttp"), source: "_ttp cookie" }] };
    case "bingads": {
      // UET writes _uetvid (GUID, optionally GUID|insights-data) and mirrors it to localStorage under the same key.
      const fromCookie = readCookie("_uetvid")?.split("|")[0] ?? null;
      const fromStorage = fromCookie ? null : str(localStorage.getItem("_uetvid"))?.split("|")[0] ?? null;
      return { identifiers: [{ name: "visitor_id", value: fromCookie ?? fromStorage, source: fromCookie ? "_uetvid cookie" : "localStorage _uetvid" }] };
    }
    case "snappixel":
      return { identifiers: [{ name: "browser_id", value: readCookie("_scid"), source: "_scid cookie" }] };
    case "pinterest":
      // Pinterest Tag persists its unauthenticated user ID in the _pin_unauth cookie (_epik carries the click ID).
      return { identifiers: [{ name: "browser_id", value: readCookie("_pin_unauth"), source: "_pin_unauth cookie" }] };
    case "reddit":
      // Reddit Pixel persists its browser UUID in the _rdt_uuid cookie (older builds used _rdt_cid).
      const uuid = readCookie("_rdt_uuid");
      const cid = uuid ? null : readCookie("_rdt_cid");
      return { identifiers: [{ name: "browser_id", value: uuid ?? cid, source: uuid ? "_rdt_uuid cookie" : "_rdt_cid cookie" }] };
    case "clevertap": {
      // Current CleverTap SDK: getCleverTapID() returns the GUID synchronously (no callback).
      let fromSdk: string | null = null;
      try {
        fromSdk = str(w.clevertap?.getCleverTapID?.());
      } catch {
        fromSdk = null;
      }
      if (!fromSdk && typeof w.clevertap?.getCleverTapID === "function") {
        fromSdk = str(await within(new Promise<unknown>((resolve) => {
          try {
            w.clevertap.getCleverTapID((value: unknown) => resolve(value));
          } catch {
            resolve(null);
          }
        })));
      }
      // Fallback: the same GUID lives in localStorage/cookie WZRK_G.
      const fromStorage = fromSdk ? null : readCleverTapGuid(localStorage.getItem("WZRK_G"), document.cookie);
      return {
        identifiers: [{
          name: "clevertap_id",
          value: fromSdk ?? fromStorage?.value ?? null,
          source: fromSdk ? "SDK getCleverTapID()" : fromStorage ? "WZRK_G localStorage/cookie" : "SDK getCleverTapID() / WZRK_G",
        }],
      };
    }
    case "onesignal": {
      // Web SDK v16 exposes User.onesignalId as a property getter; there is no getOnesignalId() method.
      const sdk = w.__onesignal ?? w.OneSignal ?? null;
      let fromSdk: string | null = null;
      try {
        fromSdk = str(sdk?.User?.onesignalId);
      } catch {
        fromSdk = null;
      }
      return { identifiers: [{ name: "onesignalId", value: fromSdk, source: "SDK User.onesignalId" }] };
    }
    case "moengage": {
      // Current SDK: identity lives in localStorage MOE_DATA (USER_DATA.deviceUuid);
      // cookies (moe_uuid / moe_u_d / moe_d_d) are legacy/cross-subdomain fallbacks.
      const fromStorage = readMoEngageDeviceIdFromStorage(localStorage.getItem("MOE_DATA"));
      const fromCookie = fromStorage ? null : readMoEngageDeviceIdCookie(document.cookie);
      return {
        identifiers: [{
          name: "device_id",
          value: fromStorage?.value ?? fromCookie?.value ?? null,
          source: fromStorage ? "localStorage MOE_DATA" : fromCookie ? `${fromCookie.name} cookie` : "localStorage MOE_DATA / moe_uuid cookie",
        }],
      };
    }
    case "d365": {
      // Microsoft Customer Insights web tracking stores its visitor identifier in the `_msci` cookie.
      const raw = readCookie("_msci");
      let value: string | null = raw;
      try {
        value = raw ? decodeURIComponent(raw) : null;
      } catch {
        value = raw;
      }
      return { identifiers: [{ name: "visitor_id", value: str(value), source: "_msci cookie" }] };
    }
    case "treasuredata":
      return { identifiers: [{ name: "global_id", value: readCookie("_td_global"), source: "_td_global cookie" }] };
    case "linkedin": {
      // Insight Tag persists its ads/browser ID as li_adsId: localStorage first, 180-day cookie fallback
      // (Bn() in insight.min.js). bcookie is set on LinkedIn's own domains, not by the tag on advertiser sites.
      const fromStorage = str(localStorage.getItem("li_adsId"));
      const fromCookie = fromStorage ? null : decodeCookieValue(readCookie("li_adsId"));
      return { identifiers: [{ name: "browser_id", value: fromStorage ?? fromCookie, source: fromStorage ? "localStorage li_adsId" : "li_adsId cookie" }] };
    }
    case "rybbit": {
      // Rybbit has no window visitor-ID getter. Its anonymous visitor ID is generated
      // ephemerally per page load and only persisted (plain string, <=64 chars) to
      // localStorage `<namespace>-visitor-id` when server feature flags are enabled.
      // After identify(), the user ID is persisted to `<namespace>-user-id` instead.
      const visitorKey = localStorage.getItem("rybbit-visitor-id") ? "rybbit-visitor-id"
        : Object.keys(localStorage).find((candidate) => candidate.endsWith("-visitor-id")) ?? null;
      const storedVisitor = visitorKey ? str(localStorage.getItem(visitorKey)) : null;
      if (storedVisitor && storedVisitor.length <= 64) {
        return { identifiers: [{ name: "visitor_id", value: storedVisitor, source: `localStorage ${visitorKey}` }] };
      }
      const userKey = Object.keys(localStorage).find((candidate) => candidate.endsWith("-user-id")) ?? null;
      const storedUser = userKey ? str(localStorage.getItem(userKey)) : null;
      if (storedUser) {
        return { identifiers: [{ name: "user_id", value: storedUser, source: `localStorage ${userKey}` }] };
      }
      return { identifiers: [], unavailableReason: "ephemeral per-load visitor ID: nothing persisted to read (no cookie)" };
    }
    case "snowplow": {
      const fromCookie = readSnowplowVisitorIdCookie(document.cookie);
      const localKey = fromCookie ? null : Object.keys(localStorage).find((candidate) => candidate.startsWith("_sp_id")) ?? null;
      const fromLocal = !fromCookie && localKey
        ? (readSnowplowVisitorIdCookie(`${localKey}=${localStorage.getItem(localKey) ?? ""}`)?.value ?? null)
        : null;
      return { identifiers: [{ name: "domain_userid", value: fromCookie?.value ?? fromLocal, source: fromCookie ? `${fromCookie.name} cookie` : "localStorage" }] };
    }
    case "tealium": {
      const fromCookie = readTealiumVisitorIdCookie(document.cookie);
      return { identifiers: [{ name: "v_id", value: fromCookie?.value ?? null, source: fromCookie ? `${fromCookie.name} cookie` : "utag_main cookie" }] };
    }
    case "klaviyo": {
      const fromCookie = readKlaviyoIdCookie(document.cookie);
      return { identifiers: [{ name: "profile_id", value: fromCookie?.value ?? null, source: "__kla_id cookie (Base64 identity)" }] };
    }
    case "abtasty": {
      const fromCookie = readAbTastyVisitorIdCookie(document.cookie);
      return { identifiers: [{ name: "visitor_id", value: fromCookie?.value ?? null, source: "ABTasty cookie uid" }] };
    }
    case "statsig": {
      const raw = localStorage.getItem("STATSIG_LOCAL_STORAGE_STABLE_ID");
      let value: string | null = raw;
      try {
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (typeof parsed === "object" && parsed !== null) {
          const field = (parsed as Record<string, unknown>).id ?? (parsed as Record<string, unknown>).stableID;
          if (typeof field === "string" || typeof field === "number") value = String(field);
        }
      } catch { /* stored as a plain string */ }
      return { identifiers: [{ name: "stable_id", value: str(value), source: "localStorage" }] };
    }
    case "spotify": {
      // ping.min.js persists its ID in the __spdt cookie (legacy __pdst when window.pdst existed before load).
      const spdt = readCookie("__spdt");
      const pdst = spdt ? null : readCookie("__pdst");
      return { identifiers: [{ name: "browser_id", value: spdt ?? pdst, source: spdt ? "__spdt cookie" : "__pdst cookie" }] };
    }
    case "fullstory": {
      const fromCookie = readFullstoryIdCookie(document.cookie, analyticsId);
      const localKey = fromCookie ? null : Object.keys(localStorage).find((candidate) => candidate.startsWith("fs_uid")) ?? null;
      return { identifiers: [{ name: "uid", value: fromCookie?.value ?? (localKey ? str(localStorage.getItem(localKey))?.split(/[&|]/)[0] ?? null : null), source: fromCookie ? `${fromCookie.name} cookie` : "localStorage" }] };
    }
    case "goatcounter":
      return {
        identifiers: [],
        unavailableReason: COOKIELESS_REASON,
      };
    case "googleads": {
      // The Google tag mints _gcl_au (1.<hash>.<random>.<ts>) as its persistent Ads browser ID;
      // _gcl_aw additionally carries the GCLID after an ad click.
      const au = readGclAuBrowserIdCookie(document.cookie);
      const aw = readGclAwClickIdCookie(document.cookie);
      return {
        identifiers: [
          { name: "browser_id", value: au?.value ?? null, source: "_gcl_au cookie" },
          ...(aw ? [{ name: "click_id", value: aw.value, source: "_gcl_aw cookie" }] : []),
        ],
      };
    }
    case "openai": {
      // oaiq.min.js persists its browser reference (sent as obref on every event) in the __obref cookie (v4 UUID, 365 days).
      return { identifiers: [{ name: "browser_id", value: decodeCookieValue(readCookie("__obref")), source: "__obref cookie" }] };
    }
    case "optimizely": {
      // Legacy Web Experimentation snippet persists its end-user ID in localStorage (JSON with an id field).
      const raw = str(localStorage.getItem("optimizelyEndUserId"));
      let value: string | null = raw;
      try {
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (typeof parsed === "object" && parsed !== null) value = str((parsed as Record<string, unknown>).id) ?? raw;
      } catch { /* stored as a plain string */ }
      return { identifiers: [{ name: "end_user_id", value, source: "localStorage optimizelyEndUserId" }] };
    }
    case "launchdarkly": {
      // The browser context key is the visitor identity LaunchDarkly events carry.
      let key: string | null = null;
      try {
        key = str(w.__launchdarkly?.getContext?.()?.key);
      } catch {
        key = null;
      }
      return { identifiers: [{ name: "context_key", value: key, source: "SDK getContext().key" }] };
    }
    case "gtm":
    case "umami":
    case "simpleanalytics":
    case "plausible":
    case "elevar":
    case "insider":
    case "openpanel":
    case "countly":
    case "pug":
    case "salesforcedatacloud":
    case "salesforcemc":
    case "xpixel":
    case "adobetarget":
    case "matomo_tag_manager":
      return { identifiers: [], unavailableReason: NO_ID_REASON[platform] };
  }
}

/** Cookieless platforms surface no visitor ID in the browser: identity is hashed/handled
 *  server-side (or simply not exposed publicly), never via cookie/storage. */
const COOKIELESS_REASON = "no browser visitor ID: cookieless, server-hashed / not surfaced";

/** Where each platform without a readable window/cookie ID keeps its visitor ID instead. */
const NO_ID_REASON: Partial<Record<Platform, string>> = {
  gtm: "container: no own ID",
  umami: COOKIELESS_REASON,
  plausible: COOKIELESS_REASON,
  simpleanalytics: COOKIELESS_REASON,
  elevar: "data-layer forwarder: no own ID",
  insider: "no public visitor-ID getter: ID kept in Insider SDK",
  openpanel: "IDs in SDK storage, no getter",
  countly: "device ID kept in Countly SDK storage, no public getter",
  pug: "IDs in Pug SDK storage, no getter",
  salesforcedatacloud: "no public getter: ID internal to SalesforceInteractions",
  salesforcemc: "no browser visitor ID surfaced: activity recorded server-side",
  xpixel: "no public visitor-ID getter: identity kept in X pixel cookies (personalization_id/guest_id on X domains)",
  adobetarget: "no public visitor-ID getter: identity via Experience Cloud ID (AMCV) cookie / mbox state",
};

async function sessionFor(p: Platform): Promise<Omit<ReplaySession, "platform">> {
  switch (p) {
    case "posthog": {
      if (typeof w.posthog?.get_session_id !== "function") return { id: null, url: null };
      return { id: str(w.posthog.get_session_id()), url: str(w.posthog.get_session_replay_url?.({ withTimestamp: true })) };
    }
    case "mixpanel": {
      const props = w.mixpanel?.get_session_recording_properties?.();
      return { id: str(props?.$mp_replay_id), url: str(w.mixpanel?.get_session_replay_url?.()) };
    }
    case "amplitude": {
      const props = w.sessionReplay?.getSessionReplayProperties?.();
      return { id: str(props?.["[Amplitude] Session Replay ID"] ?? w.amplitude?.getSessionId?.()), url: null };
    }
    case "clarity": {
      const meta = await within(new Promise<{ projectId?: string; userId?: string; sessionId?: string } | null>((r) => w.clarity?.("metadata", (d: never) => r(d), false, true, true)));
      if (!meta?.sessionId) return { id: null, url: null };
      return { id: meta.sessionId, url: `https://clarity.microsoft.com/player/${meta.projectId}/${meta.userId}/${meta.sessionId}` };
    }
    case "fullstory": {
      const url = await within<unknown>(Promise.resolve(w.FS?.("getSessionAsync", { format: "url" })).catch(() => null));
      return { id: str(typeof url === "string" ? url.split("/").pop() : null), url: str(url) };
    }
    case "contentsquare": {
      // Integration _cs_rl_<integration> cookies hold the quick-playback replay URL when enabled.
      const rl = document.cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith("_cs_rl_"));
      const url = rl ? decodeCookieValue(rl.slice(rl.indexOf("=") + 1)) : null;
      return { id: null, url: url && /^https?:\/\//.test(url) ? url : null };
    }
    case "heap":
      return { id: str(w.heap?.getSessionId?.()), url: null };
    case "matomo":
      return { id: str(w.Matomo?.getAsyncTracker?.()?.getVisitorId?.()), url: null };
    default:
      return { id: null, url: null };
  }
}

/** Session id / replay link for every platform currently recording (null fields → SDK not ready yet). */
export async function replaySessions(): Promise<ReplaySession[]> {
  return Promise.all(
    recordingPlatforms().map(async (p) => {
      try {
        return { platform: p, ...(await sessionFor(p)) };
      } catch {
        return { platform: p, id: null, url: null };
      }
    }),
  );
}

export const PLATFORM_META: Record<
  Platform,
  { label: string; short: string; idLabel: string; placeholder: string; description: string; website: string; extraLabel?: string; extraPlaceholder?: string }
> = {
  ga4: { label: "Google Analytics 4", short: "GA4", idLabel: "Measurement ID", placeholder: "G-XXXXXXX", description: "gtag.js", website: "https://marketingplatform.google.com/about/analytics/" },
  gtm: { label: "GA4 via Google Tag Manager", short: "GTM", idLabel: "Container ID", placeholder: "GTM-XXXXXXX", description: "gtm.js", website: "https://tagmanager.google.com/" },
  mixpanel: { label: "Mixpanel", short: "Mixpanel", idLabel: "Project Token", placeholder: "XXXXXXX", description: "mixpanel-2-latest.min.js", website: "https://mixpanel.com/", extraLabel: "Group Analytics: group key : group ID", extraPlaceholder: "company:aura_demo_company" },
  amplitude: { label: "Amplitude", short: "Amplitude", idLabel: "API Key", placeholder: "XXXXXXX", description: "analytics-browser-2.11.1-min.js", website: "https://amplitude.com/", extraLabel: "Group Analytics: group key : group ID", extraPlaceholder: "company:aura_demo_company" },
  posthog: { label: "PostHog", short: "PostHog", idLabel: "Project API Key", placeholder: "phc_XXXXXXX", description: "array.js", website: "https://posthog.com/", extraLabel: "API host and/or Group Analytics", extraPlaceholder: "https://us.i.posthog.com|company:aura_demo_company" },
  umami: { label: "Umami", short: "Umami", idLabel: "Website ID", placeholder: "XXXXXXXX-XXXX-…", description: "script.js", website: "https://umami.is/", extraLabel: "Script URL", extraPlaceholder: "https://cloud.umami.is/script.js" },
  fbpixel: { label: "Meta (Facebook)", short: "Meta", idLabel: "Pixel ID", placeholder: "123456789012345", description: "fbevents.js", website: "https://business.facebook.com/" },
  tiktok: { label: "TikTok Pixel", short: "TikTok", idLabel: "Pixel ID", placeholder: "C4XXXXXXXXXXXX", description: "events.js", website: "https://business.tiktok.com/" },
  matomo: { label: "Matomo", short: "Matomo", idLabel: "Site ID", placeholder: "1", description: "matomo.js", website: "https://matomo.org/", extraLabel: "Matomo URL", extraPlaceholder: "https://yourname.matomo.cloud/" },
  matomo_tag_manager: { label: "Matomo Tag Manager", short: "Matomo Tag Manager", idLabel: "Container ID", placeholder: "AbCdEf12", description: "container_*.js", website: "https://matomo.org/guide/tag-manager/", extraLabel: "Matomo URL", extraPlaceholder: "https://yourname.matomo.cloud/" },
  simpleanalytics: { label: "Simple Analytics", short: "Simple Analytics", idLabel: "Hostname", placeholder: "shop.example.com", description: "latest.js", website: "https://simpleanalytics.com/" },
  plausible: { label: "Plausible", short: "Plausible", idLabel: "Domain", placeholder: "shop.example.com", description: "script.manual.js", website: "https://plausible.io/", extraLabel: "Script URL", extraPlaceholder: "https://plausible.io/js/script.manual.js" },
  rybbit: { label: "Rybbit", short: "Rybbit", idLabel: "Site ID", placeholder: "123", description: "script.js", website: "https://rybbit.io/", extraLabel: "Script URL", extraPlaceholder: "https://app.rybbit.io/api/script.js" },
  adobe: { label: "Adobe Analytics", short: "Adobe Analytics", idLabel: "Datastream ID", placeholder: "xxxxxxxx-xxxx-xxxx-…", description: "alloy.min.js", website: "https://business.adobe.com/products/analytics.html", extraLabel: "IMS Org ID", extraPlaceholder: "ABC123@AdobeOrg" },
  adobelaunch: { label: "Adobe Experience Platform Tags", short: "Adobe Tags", idLabel: "Tags embed script URL", placeholder: "https://assets.adobedtm.com/…/launch-EN….min.js", description: "launch.min.js", website: "https://www.adobe.com/experience-platform/launch.html" },
  adobecja: { label: "Adobe Customer Journey Analytics", short: "Adobe Customer Journey Analytics", idLabel: "Datastream ID", placeholder: "xxxxxxxx-xxxx-xxxx-…", description: "alloy.min.js", website: "https://business.adobe.com/products/customer-journey-analytics.html", extraLabel: "IMS Org ID", extraPlaceholder: "ABC123@AdobeOrg" },
  adobejourneyoptimizer: { label: "Adobe Journey Optimizer", short: "Adobe Journey Optimizer", idLabel: "Datastream ID", placeholder: "xxxxxxxx-xxxx-xxxx-…", description: "alloy.min.js", website: "https://business.adobe.com/products/journey-optimizer.html", extraLabel: "IMS Org ID", extraPlaceholder: "ABC123@AdobeOrg" },
  fathom: { label: "Fathom Analytics", short: "Fathom", idLabel: "Site ID", placeholder: "ABCDEFGH", description: "script.js", website: "https://usefathom.com/", extraLabel: "Script URL", extraPlaceholder: "https://cdn.usefathom.com/script.js" },
  piano: { label: "Piano Analytics", short: "Piano Analytics", idLabel: "Site ID", placeholder: "123456789", description: "piano-analytics.js", website: "https://piano.io/", extraLabel: "Collect domain", extraPlaceholder: "https://xxxxxxx.pa-cd.com" },
  braze: { label: "Braze", short: "Braze", idLabel: "Web SDK API Key", placeholder: "xxxxxxxx-xxxx-…", description: "braze.min.js", website: "https://www.braze.com/", extraLabel: "SDK endpoint", extraPlaceholder: "sdk.iad-01.braze.com" },
  moengage: { label: "MoEngage", short: "MoEngage", idLabel: "Workspace (App) ID", placeholder: "ABCD1234EFGH", description: "moe_webSdk.min.latest.js", website: "https://www.moengage.com/", extraLabel: "Data center", extraPlaceholder: "DC_1" },
  segment: { label: "Twilio Segment", short: "Segment", idLabel: "Write Key", placeholder: "aBcD1234…", description: "analytics.min.js", website: "https://segment.com/", extraLabel: "Group Analytics: group key : group ID", extraPlaceholder: "company:aura_demo_company" },
  clarity: { label: "Microsoft Clarity", short: "Clarity", idLabel: "Project ID", placeholder: "abcd1234ef", description: "clarity.js", website: "https://clarity.microsoft.com/" },
  fullstory: { label: "Fullstory", short: "Fullstory", idLabel: "Org ID", placeholder: "o-1ABC2D-na1", description: "fs.js", website: "https://www.fullstory.com/" },
  contentsquare: { label: "Contentsquare", short: "Contentsquare", idLabel: "Tag ID", placeholder: "769238b6e1309", description: "uxa/<id>.js", website: "https://contentsquare.com/" },
  openai: { label: "OpenAI Ads Pixel", short: "OpenAI", idLabel: "Pixel ID", placeholder: "Xk3PqR8mZt2vLn7fHs5yBa", description: "oaiq.min.js", website: "https://ads.openai.com/" },
  snowplow: { label: "Snowplow", short: "Snowplow", idLabel: "Collector endpoint", placeholder: "collector.example.com", description: "sp.min.js", website: "https://snowplow.io/", extraLabel: "App ID", extraPlaceholder: "aura-shop" },
  tealium: { label: "Tealium iQ", short: "Tealium", idLabel: "account/profile/env", placeholder: "acme/main/dev", description: "utag.js", website: "https://tealium.com/" },
  treasuredata: { label: "Treasure Data", short: "Treasure", idLabel: "Write-only API key", placeholder: "1234/abcd…", description: "td.min.js", website: "https://www.treasure.ai/", extraLabel: "Database", extraPlaceholder: "aura_demo" },
  elevar: { label: "Elevar", short: "Elevar", idLabel: "Elevar config ID", placeholder: "a1b2c3…", description: "elevar.js", website: "https://getelevar.com/", extraLabel: "Elevar headless script URL", extraPlaceholder: "https://shopify-gtm-suite.getelevar.com/…" },
  piwikpro: { label: "Piwik PRO", short: "Piwik PRO", idLabel: "Site / App ID", placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-…", description: "ppms.js", website: "https://piwik.pro/", extraLabel: "Account URL", extraPlaceholder: "https://yourname.piwik.pro/" },
  heap: { label: "Heap", short: "Heap", idLabel: "Environment ID", placeholder: "1234567890", description: "heap_config.js", website: "https://heap.io/" },
  insider: { label: "Insider One", short: "Insider", idLabel: "Partner ID", placeholder: "1234567", description: "ins.js", website: "https://useinsider.com/", extraLabel: "Partner name", extraPlaceholder: "your-partner-name" },
  klaviyo: { label: "Klaviyo", short: "Klaviyo", idLabel: "Public API key", placeholder: "AbC123", description: "klaviyo.js", website: "https://www.klaviyo.com/" },
  clevertap: { label: "CleverTap", short: "CleverTap", idLabel: "Account ID", placeholder: "ABC-123", description: "a.js", website: "https://clevertap.com/", extraLabel: "Region", extraPlaceholder: "in1" },
  goatcounter: { label: "GoatCounter", short: "GoatCounter", idLabel: "Count endpoint", placeholder: "https://shop.goatcounter.com/count", description: "count.js", website: "https://www.goatcounter.com/" },
  openpanel: { label: "OpenPanel", short: "OpenPanel", idLabel: "Client ID", placeholder: "op_demo123", description: "op1.js", website: "https://openpanel.dev/" },
  onesignal: { label: "OneSignal", short: "OneSignal", idLabel: "App ID", placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", description: "OneSignalSDK.page.js", website: "https://onesignal.com/" },
  d365: { label: "Microsoft Dynamics 365 Customer Insights - Journeys", short: "Microsoft D365", idLabel: "Web tracking script URL", placeholder: "https://…/webtracking.js", description: "webtracking.js", website: "https://dynamics.microsoft.com/" },
  salesforcedatacloud: { label: "Salesforce Data 360", short: "Data 360", idLabel: "Web SDK script URL", placeholder: "https://cdn.c360a.salesforce.com/beacon/c360a/…/scripts/c360a.min.js", description: "c360a.min.js", website: "https://www.salesforce.com/data-cloud/" },
  salesforcemc: { label: "Salesforce Marketing Cloud Engagement", short: "Marketing Cloud", idLabel: "Web Collect tracking script URL", placeholder: "https://…/web-collect.js", description: "web-collect.js", website: "https://www.salesforce.com/marketing-cloud/" },
  abtasty: { label: "AB Tasty", short: "AB Tasty", idLabel: "Tag identifier", placeholder: "1234567", description: "<id>.js", website: "https://www.abtasty.com/", extraLabel: "CTA campaign ID", extraPlaceholder: "246802" },
  statsig: { label: "Statsig", short: "Statsig", idLabel: "Client SDK key", placeholder: "client-…", description: "js-client.js", website: "https://www.statsig.com/" },
  bingads: { label: "Microsoft Advertising (Bing) UET", short: "Bing UET", idLabel: "UET tag ID", placeholder: "12345678", description: "bat.js", website: "https://ads.microsoft.com/" },
  snappixel: { label: "Snap", short: "Snap", idLabel: "Pixel ID", placeholder: "12345678-ABCD-1234-EFGH-1234567890AB", description: "scevent.min.js", website: "https://business.snapchat.com/" },
  spotify: { label: "Spotify Ads Pixel", short: "Spotify", idLabel: "Pixel ID", placeholder: "d0d9d414ee7043c990dae70d80c7694f", description: "ping.min.js", website: "https://ads.spotify.com/", extraLabel: "CAPI Connection ID (UUID)", extraPlaceholder: "01234567-89ab-cdef-0123-456789abcdef" },
  googleads: { label: "Google Ads Conversion Tracking", short: "Google Ads", idLabel: "Conversion ID", placeholder: "AW-123456789", description: "gtag.js", website: "https://ads.google.com/", extraLabel: "Purchase conversion label", extraPlaceholder: "AbCDefGhIjK" },
  linkedin: { label: "LinkedIn Insight Tag", short: "LinkedIn", idLabel: "Partner ID", placeholder: "1234567", description: "insight.min.js", website: "https://business.linkedin.com/", extraLabel: "Purchase conversion ID", extraPlaceholder: "9876543" },
  countly: { label: "Countly", short: "Countly", idLabel: "App Key", placeholder: "0123456789abcdef0123456789abcdef01234567", description: "countly.min.js", website: "https://countly.com/", extraLabel: "Server URL", extraPlaceholder: "https://your.server.ly" },
  pug: { label: "Pug", short: "Pug", idLabel: "Project ID", placeholder: "YOUR_PROJECT_ID", description: "pug.min.js", website: "https://pug.sh/", extraLabel: "Public API key", extraPlaceholder: "pub_…" },
  launchdarkly: { label: "LaunchDarkly", short: "LaunchDarkly", idLabel: "Client-side ID", placeholder: "YOUR_CLIENT_SIDE_ID", description: "ldclient.min.js", website: "https://launchdarkly.com/" },
  adobetarget: { label: "Adobe Target", short: "Adobe Target", idLabel: "at.js script URL", placeholder: "https://assets.adobedtm.com/…/at.js", description: "at.js", website: "https://business.adobe.com/products/target.html" },
  xpixel: { label: "X (Twitter)", short: "X", idLabel: "Pixel ID", placeholder: "ow1234567890abc", description: "uwt.js", website: "https://business.x.com/" },
  optimizely: { label: "Optimizely", short: "Optimizely", idLabel: "Project ID", placeholder: "1234567890", description: "<project-id>.js", website: "https://www.optimizely.com/" },
  pinterest: { label: "Pinterest Tag", short: "Pinterest", idLabel: "Tag ID", placeholder: "2612345678901", description: "core.js", website: "https://business.pinterest.com/" },
  reddit: { label: "Reddit Pixel", short: "Reddit", idLabel: "Pixel ID", placeholder: "t2_abc123def456", description: "pixel.js", website: "https://ads.reddit.com/" },
};

export const kvToObject = (kvs: KeyValue[]): Params =>
  Object.fromEntries(kvs.filter((kv) => kv.key.trim()).map((kv) => [kv.key.trim(), kv.value]));

/**
 * Build the first-party Google tag loader URL for a configured gateway base
 * path. Official GTG (fps.goog) serving: the tag is served at the measurement
 * path root: gtag.js needs no suffix/query (`/metrics/`), GTM takes `?id=`.
 * Tag identity comes from the gateway origin, not the URL.
 */
function isLocalGatewayHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "::1" || hostname === "[::1]";
}

function isAllowedGatewayUrl(url: URL) {
  const schemeOk = url.protocol === "https:" || (url.protocol === "http:" && isLocalGatewayHost(url.hostname));
  return schemeOk && Boolean(url.hostname) && !url.username && !url.password && !url.search && !url.hash;
}

export function googleTagScriptUrl(gatewayBase: string, script: "gtm.js" | "gtag/js", id: string): string {
  const url = new URL(gatewayBase);
  if (!isAllowedGatewayUrl(url)) {
    throw new Error("Google Tag Gateway URL must be an HTTPS base URL without query parameters (http://localhost allowed for local dev)");
  }
  const basePath = url.pathname.replace(/\/(?:gtm\.js|gtag\/js)\/?$/, "").replace(/\/+$/, "");
  url.pathname = `${basePath}/`;
  url.search = "";
  url.hash = "";
  if (script === "gtm.js") url.searchParams.set("id", id);
  return url.toString();
}

export interface GatewayValidationCheck {
  url: string;
  ok: boolean;
  status: number | null;
  detail: string;
}

export interface GatewayValidation {
  healthy: GatewayValidationCheck;
  geo: GatewayValidationCheck;
}

/** Official GTG probe URLs under a configured gateway base: `/healthy`, `/?validate_geo=healthy`. */
export function gatewayValidationUrls(gatewayBase: string): { healthy: string; geo: string } {
  const url = new URL(gatewayBase);
  if (!isAllowedGatewayUrl(url)) {
    throw new Error("Google Tag Gateway URL must be an HTTPS base URL without query parameters (http://localhost allowed for local dev)");
  }
  const basePath = url.pathname.replace(/\/(?:gtm\.js|gtag\/js|healthy)\/?$/, "").replace(/\/+$/, "");
  return { healthy: `${url.origin}${basePath}/healthy`, geo: `${url.origin}${basePath}/?validate_geo=healthy` };
}

async function checkGatewayUrl(url: string, fetcher: typeof fetch): Promise<GatewayValidationCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetcher(url, { cache: "no-store", signal: controller.signal });
    const body = (await res.text()).trim();
    const ok = res.ok && body === "ok";
    return { url, ok, status: res.status, detail: ok ? "ok" : body ? `HTTP ${res.status}: ${body.slice(0, 80)}` : `HTTP ${res.status}` };
  } catch (err) {
    return { url, ok: false, status: null, detail: err instanceof Error && err.name === "AbortError" ? "Timed out after 10s" : "Network error: gateway unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** Probe both official GTG endpoints (`/healthy` + `?validate_geo=healthy`) for a gateway base URL. */
export async function validateGoogleTagGateway(gatewayBase: string, fetcher?: typeof fetch): Promise<GatewayValidation> {
  const doFetch: typeof fetch = fetcher ?? ((input, init) => fetch(input, init));
  const urls = gatewayValidationUrls(gatewayBase);
  const [healthy, geo] = await Promise.all([checkGatewayUrl(urls.healthy, doFetch), checkGatewayUrl(urls.geo, doFetch)]);
  return { healthy, geo };
}

// ---------- official loader snippets (also shown on the Config page) ----------
const MIXPANEL_SNIPPET = `(function(f,b){if(!b.__SV){var e,g,i,h;window.mixpanel=b;b._i=[];b.init=function(e,f,c){function g(a,d){var b=d.split(".");2==b.length&&(a=a[b[0]],d=b[1]);a[d]=function(){a.push([d].concat(Array.prototype.slice.call(arguments,0)))}}var a=b;"undefined"!==typeof c?a=b[c]=[]:c="mixpanel";a.people=a.people||[];a.toString=function(a){var d="mixpanel";"mixpanel"!==c&&(d+="."+c);a||(d+=" (stub)");return d};a.people.toString=function(){return a.toString(1)+".people (stub)"};i="disable time_event track track_pageview track_links track_forms track_with_groups add_group set_group remove_group register register_once alias unregister identify name_tag set_config reset opt_in_tracking opt_out_tracking has_opted_in_tracking has_opted_out_tracking clear_opt_in_out_tracking start_batch_senders people.set people.set_once people.unset people.increment people.append people.union people.track_charge people.clear_charges people.delete_user people.remove".split(" ");for(h=0;h<i.length;h++)g(a,i[h]);var j="set set_once union unset remove delete".split(" ");a.get_group=function(){var d={},e=["get_group"].concat(Array.prototype.slice.call(arguments,0));function b(c){d[c]=function(){a.push([e,[c].concat(Array.prototype.slice.call(arguments,0))])}}for(var c=0;c<j.length;c++)b(j[c]);return d};b._i.push([e,f,c])};b.__SV=1.2;e=f.createElement("script");e.type="text/javascript";e.async=!0;e.src="https://cdn.mxpnl.com/libs/mixpanel-2-latest.min.js";g=f.getElementsByTagName("script")[0];g.parentNode.insertBefore(e,g)}})(document,window.mixpanel||[]);`;

const POSTHOG_SNIPPET = `!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags on onFeatureFlags onSessionId identify setPersonProperties group resetGroups reset get_distinct_id getGroups get_session_id alias set_config startSessionRecording stopSessionRecording opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);`;

const FB_SNIPPET = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');`;

const TIKTOK_SNIPPET = `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)}}(window,document,'ttq');`;

const SNAP_PIXEL_SNIPPET = `!function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var r=t.createElement("script");r.async=!0;r.src=n;var s=t.getElementsByTagName("script")[0];s.parentNode.insertBefore(r,s)}(window,document,"https://sc-static.net/scevent.min.js");`;
const X_SNIPPET = `!function(e,t,n,s){if(e.twq)return;var q=e.twq=function(){q.exe?q.exe.apply(q,arguments):q.queue.push(arguments)};q.version='1.1';q.queue=[];var r=t.createElement(n);r.async=!0;r.src=s;var c=t.getElementsByTagName(n)[0];c.parentNode.insertBefore(r,c)}(window,document,'script','https://static.ads-twitter.com/uwt.js');`;
const PINTEREST_SNIPPET = `!function(e){if(!window.pintrk){window.pintrk=function(){window.pintrk.queue.push(Array.prototype.slice.apply(arguments))};window.pintrk.queue=[];window.pintrk.version="3.0";var t=document.createElement("script");t.async=!0,t.src=e;var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r)}}("https://s.pinimg.com/ct/core.js");`;
const REDDIT_SNIPPET = `!function(w,d){if(!window.rdt){var i=w.rdt=function(){i.sendEvent?i.sendEvent.apply(i,arguments):i.callQueue.push(arguments)};i.callQueue=[];var t=d.createElement("script");t.src="https://www.redditstatic.com/ads/pixel.js",t.async=!0;var e=d.getElementsByTagName("script")[0];e.parentNode.insertBefore(t,e)}}(window,document);`;

const SPOTIFY_SNIPPET = `(function(w,d){w.spdt=w.spdt||function(){(w.spdt.q=w.spdt.q||[]).push(arguments)};var s=d.createElement("script");s.async=true;s.src="https://pixel.byspotify.com/ping.min.js";var x=d.getElementsByTagName("script")[0];x.parentNode.insertBefore(s,x)})(window,document);`;

const LINKEDIN_LOADER = `(function(l){if(!l){window.lintrk=function(a,b){window.lintrk.q.push([a,b])};window.lintrk.q=[]}var s=document.getElementsByTagName("script")[0];var b=document.createElement("script");b.type="text/javascript";b.async=true;b.src="https://snap.licdn.com/li.lms-analytics/insight.min.js";s.parentNode.insertBefore(b,s);})(window.lintrk);`;

const MATOMO_URL = "https://demo.matomo.cloud/";
const SA_SRC = "https://scripts.simpleanalyticscdn.com/latest.js";
const PLAUSIBLE_SRC = "https://plausible.io/js/script.manual.js";
const RYBBIT_SRC = "https://app.rybbit.io/api/script.js";
const FATHOM_SRC = "https://cdn.usefathom.com/script.js";
const PIANO_SRC = "https://tag.aticdn.net/piano-analytics.js";
const ALLOY_SRC = "https://cdn1.adoberesources.net/alloy/2.24.0/alloy.min.js";
const ALLOY_STUB = `!function(n,o){o.forEach(function(o){n[o]||((n.__alloyNS=n.__alloyNS||[]).push(o),n[o]=function(){var u=arguments;return new Promise(function(i,l){n[o].q.push([i,l,u])})},n[o].q=[])})}(window,["alloy"]);`;
const BRAZE_SRC = "https://js.appboycdn.com/web-sdk/5.6/braze.min.js";
const BRAZE_URL = "sdk.iad-01.braze.com";
const MOE_SRC = "https://cdn.moengage.com/webpush/moe_webSdk.min.latest.js";
const GOATCOUNTER_SRC = "https://gc.zgo.at/count.js";
const COUNTLY_SRC = "https://cdn.jsdelivr.net/npm/countly-sdk-web@26.8.1/lib/countly.min.js";
const PUG_SRC = "https://cdn.pugs.dev/v0.1.9/pug.min.js";
const PUG_SNIPPET = `!(function(w,d){if(w.pug)return;var q=[];var pug=(w.pug={_q:q,_v:1});var methods=('init track identify reset destroy setAutoCapture setTrackingConsent optInTracking optOutTracking isTrackingEnabled getTrackingConsent isConsentPending rotate ready').split(' ');methods.forEach(function(m){pug[m]=function(){if(q.length<1000)q.push([m,[].slice.call(arguments)])}});var s=d.createElement('script');s.async=true;s.src='${PUG_SRC}';d.head.appendChild(s)})(window,document);`;
const LD_SRC = "https://cdn.jsdelivr.net/npm/launchdarkly-js-client-sdk@3.9.7/dist/ldclient.min.js";
const OPENPANEL_SRC = "https://openpanel.dev/op1.js";
const ONESIGNAL_SRC = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
const SEGMENT_SNIPPET = `!function(){var i="analytics",analytics=window[i]=window[i]||[];if(!analytics.initialize)if(analytics.invoked)window.console&&console.error&&console.error("Segment snippet included twice.");else{analytics.invoked=!0;analytics.methods=["trackSubmit","trackClick","trackLink","trackForm","pageview","identify","reset","group","track","ready","alias","debug","page","screen","once","off","on","addSourceMiddleware","addIntegrationMiddleware","setAnonymousId","addDestinationMiddleware","register"];analytics.factory=function(e){return function(){if(window[i].initialized)return window[i][e].apply(window[i],arguments);var n=Array.prototype.slice.call(arguments);n.unshift(e);analytics.push(n);return analytics}};for(var n=0;n<analytics.methods.length;n++){var key=analytics.methods[n];analytics[key]=analytics.factory(key)}analytics.load=function(key,n){var t=document.createElement("script");t.type="text/javascript";t.async=!0;t.setAttribute("data-global-segment-analytics-key",i);t.src="https://cdn.segment.com/analytics.js/v1/"+key+"/analytics.min.js";var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r);analytics._loadOptions=n};analytics.SNIPPET_VERSION="5.2.0"}}();`;
const CLARITY_SNIPPET = (id: string) => `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(id)});`;
const FULLSTORY_SNIPPET = `!function(m,n,e,t,l,o,g,y){var s,f,a=function(h){return!(h in m)||(m.console&&m.console.log&&m.console.log('FullStory namespace conflict. Please set window["_fs_namespace"].'),!1)}(e);function p(b){var h,d=[];function j(){h&&(d.forEach((function(b){var d;try{d=b[h[0]]&&b[h[0]](h[1])}catch(h){return void(b[3]&&b[3](h))}d&&d.then?d.then(b[2],b[3]):b[2]&&b[2](d)})),d.length=0)}function r(b){return function(d){h||(h=[b,d],j())}}return b(r(0),r(1)),{then:function(b,h){return p((function(r,i){d.push([b,h,r,i]),j()}))}}}a&&(g=m[e]=function(){var b=function(b,d,j,r){function i(i,c){h(b,d,j,i,c,r)}r=r||2;var c,u=/Async$/;return u.test(b)?(b=b.replace(u,""),"function"==typeof Promise?new Promise(i):p(i)):h(b,d,j,c,c,r)};function h(h,d,j,r,i,c){return b._api?b._api(h,d,j,r,i,c):(b.q&&b.q.push([h,d,j,r,i,c]),null)}return b.q=[],b}(),y=function(b){function h(h){"function"==typeof h[4]&&h[4](new Error(b))}var d=g.q;if(d){for(var j=0;j<d.length;j++)h(d[j]);d.length=0,d.push=h}},function(){(o=n.createElement(t)).async=!0,o.crossOrigin="anonymous",o.src="https://"+l,o.onerror=function(){y("Error loading "+l)};var b=n.getElementsByTagName(t)[0];b&&b.parentNode?b.parentNode.insertBefore(o,b):n.head.appendChild(o)}(),s="fetch",f="XMLHttpRequest",g._w={},g._w[f]=m[f],g._w[s]=m[s],m[s]&&(m[s]=function(){return g._w[s].apply(this,arguments)}),g._v="2.0.0")}(window,document,window._fs_namespace,"script",window._fs_script);`;
const OAIQ_SNIPPET = `(function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var js=d.createElement(s);js.async=true;js.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(js,f)})(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");`;
const SNOWPLOW_SNIPPET = `;(function(p,l,o,w,i,n,g){if(!p[i]){p.GlobalSnowplowNamespace=p.GlobalSnowplowNamespace||[];p.GlobalSnowplowNamespace.push(i);p[i]=function(){(p[i].q=p[i].q||[]).push(arguments)};p[i].q=p[i].q||[];n=l.createElement(o);g=l.getElementsByTagName(o)[0];n.async=1;n.src=w;g.parentNode.insertBefore(n,g)}}(window,document,"script","https://cdn.jsdelivr.net/npm/@snowplow/javascript-tracker@3/dist/sp.min.js","snowplow"));`;
const TD_SNIPPET = `!function(t,e){if(void 0===e[t]){e[t]=function(){e[t].clients.push(this),this._init=[Array.prototype.slice.call(arguments)]},e[t].clients=[];for(var r=function(t){return function(){return this["_"+t]=this["_"+t]||[],this["_"+t].push(Array.prototype.slice.call(arguments)),this}},s=["blockEvents","fetchServerCookie","unblockEvents","setSignedMode","setAnonymousMode","resetUUID","addRecord","fetchGlobalID","set","trackEvent","trackPageview","trackClicks","ready"],n=0;n<s.length;n++){var c=s[n];e[t].prototype[c]=r(c)}var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src="https://cdn.treasuredata.com/sdk/2.5/td.min.js";var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)}}("Treasure",window);`;
const HEAP_SNIPPET = `window.heapReadyCb=window.heapReadyCb||[],window.heap=window.heap||[],heap.load=function(e,t){window.heap.envId=e,window.heap.clientConfig=t=t||{},window.heap.clientConfig.shouldFetchServerConfig=!1;var a=document.createElement("script");a.type="text/javascript",a.async=!0,a.src="https://cdn.us.heap-api.com/config/"+e+"/heap_config.js";var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(a,r);var n=["init","startTracking","stopTracking","track","resetIdentity","identify","getSessionId","getUserId","getIdentity","addUserProperties","addEventProperties","removeEventProperty","clearEventProperties","addAccountProperties","addAdapter","addTransformer","addTransformerFn","onReady","addPageviewProperties","removePageviewProperty","clearPageviewProperties","trackPageview"],i=function(e){return function(){var t=Array.prototype.slice.call(arguments,0);window.heapReadyCb.push({name:e,fn:function(){heap[e]&&heap[e].apply(heap,t)}})}};for(var p=0;p<n.length;p++)heap[n[p]]=i(n[p])};`;
const PIWIK_URL = "https://demo.piwik.pro/";
const AMPLITUDE_REPLAY_SRC = "https://cdn.amplitude.com/libs/plugin-session-replay-browser-1.8.0-min.js.gz";
const AMPLITUDE_SRC = "https://cdn.amplitude.com/libs/analytics-browser-2.11.1-min.js.gz";
const UMAMI_SRC = "https://cloud.umami.is/script.js";
const POSTHOG_HOST = "https://us.i.posthog.com";

const q = (s: string) => `'${s.replace(/'/g, "\\'")}'`;
const j = (o: unknown) => JSON.stringify(o, null, 2);
const call = (fn: string, ...args: unknown[]) =>
  `${fn}(${args.map((a) => (typeof a === "string" ? q(a) : j(a))).join(", ")});`;
const pascal = (s: string) => s.split("_").map((p) => p[0].toUpperCase() + p.slice(1)).join("");
const hasKeys = (o: Params) => Object.keys(o).length > 0;

/** Group Analytics config: the platform `extra` field as "group-key:group-id" (split on the first colon). */
export interface GroupSpec {
  key: string;
  id: string;
}
export function parseGroupSpec(extra?: string | null): GroupSpec | null {
  if (!extra) return null;
  const sep = extra.indexOf(":");
  if (sep < 0) return null;
  const key = extra.slice(0, sep).trim();
  const id = extra.slice(sep + 1).trim();
  return key && id && !/\s/.test(key) ? { key, id } : null;
}
/** Built-in demo group profile properties sent with each platform's group-properties call. */
export const demoGroupProps = (): Params => kvToObject(DEMO_GROUP_PROPERTIES);

/**
 * PostHog's `extra` predates Group Analytics and already holds the optional API host, so both share the
 * field: `host`, `group-key:group-id`, or `host|group-key:group-id`. Host-only values keep working unchanged.
 */
export interface PosthogExtra {
  host: string | null;
  group: GroupSpec | null;
  malformed: boolean;
}
export function parsePosthogExtra(extra?: string | null): PosthogExtra {
  const none: PosthogExtra = { host: null, group: null, malformed: false };
  if (!extra?.trim()) return none;
  const parts = extra.split("|");
  if (parts.length > 2) return { ...none, malformed: true };
  const head = parts[0].trim();
  const tail = parts.length === 2 ? parts[1].trim() : "";
  let host: string | null = null;
  let group: GroupSpec | null = null;
  if (head) {
    if (/^https?:\/\//i.test(head)) host = head;
    else if (parts.length === 1) {
      group = parseGroupSpec(head);
      if (!group) return { ...none, malformed: true };
    } else return { ...none, malformed: true };
  }
  if (parts.length === 2) {
    if (!tail) return { ...none, malformed: true };
    group = parseGroupSpec(tail);
    if (!group) return { ...none, malformed: true };
  }
  return { host, group, malformed: false };
}

// ---------- user-profile mapping for ad pixels (only documented keys are accepted) ----------
const FB_KEYS: Record<string, string> = { user_id: "external_id", external_id: "external_id", email: "em", em: "em", phone: "ph", ph: "ph", first_name: "fn", fn: "fn", last_name: "ln", ln: "ln", city: "ct", ct: "ct", state: "st", st: "st", zip: "zp", postal_code: "zp", zp: "zp", country: "country", gender: "ge", ge: "ge", birthday: "db", birthdate: "db", db: "db" };
const TT_KEYS: Record<string, string> = { user_id: "external_id", external_id: "external_id", email: "email", em: "email", phone: "phone_number", phone_number: "phone_number", ph: "phone_number" };
function mapKeys(user: Params, keys: Record<string, string>, normalise = false): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(user)) {
    const mk = keys[k.toLowerCase()];
    if (mk) out[mk] = normalise && typeof v === "string" ? v.toLowerCase().replace(/\s+/g, "") : v;
  }
  return out;
}
const unmapped = (user: Params, keys: Record<string, string>) => Object.keys(user).filter((k) => !keys[k.toLowerCase()]);
export const fbUser = (user: Params) => {
  const out = mapKeys(user, FB_KEYS, true);
  // Meta expects phone as country-code digits only (no `+`/separators) and birthday as YYYYMMDD.
  if (typeof out.ph === "string") out.ph = out.ph.replace(/\D/g, "");
  if (typeof out.db === "string") out.db = out.db.replace(/\D/g, "");
  return out;
};
/** Meta known-at-load identifier: external_id (account/CRM identity). The
 *  pixel locks its user profile at init (a repeat init is ignored once user
 *  data is set; verified against live fbevents.js), so the demo inits plain
 *  and sends external_id together with the checkout contact data in one
 *  init update from checkout entry onward (fbCheckoutUser below). */
export const fbInitUser = (user: Params): Params => {
  const mapped = fbUser(user);
  return mapped.external_id ? { external_id: mapped.external_id } : {};
};

/** Map checkout user_data (Google shape) to Meta short keys for the per-event
 *  user_data parameter. Plain values: the Meta Pixel hashes them in-browser. */
export const fbCheckoutUser = (ud: UserDataObject): Params => {
  const src: Params = {
    ...(ud.email ? { email: ud.email } : {}),
    ...(ud.phone_number ? { phone: ud.phone_number } : {}),
    ...(ud.address?.first_name ? { first_name: ud.address.first_name } : {}),
    ...(ud.address?.last_name ? { last_name: ud.address.last_name } : {}),
    ...(ud.address?.city ? { city: ud.address.city } : {}),
    ...(ud.address?.postal_code ? { postal_code: ud.address.postal_code } : {}),
    ...(ud.address?.country ? { country: ud.address.country } : {}),
  };
  return fbUser(src);
};

export const ttUser = (user: Params) => mapKeys(user, TT_KEYS);
const X_KEYS: Record<string, string> = { user_id: "external_id", external_id: "external_id", email: "email_address", email_address: "email_address", em: "email_address", phone: "phone_number", phone_number: "phone_number", ph: "phone_number", first_name: "first_name", fn: "first_name", last_name: "last_name", ln: "last_name" };
export const xUser = (user: Params) => {
  const out = mapKeys(user, X_KEYS);
  // X hashes these known keys in-browser, but only names are trimmed/lowercased
  // by the pixel itself: normalize email/phone here or the hashes won't match.
  if (typeof out.email_address === "string") {
    const email = out.email_address.trim().toLowerCase();
    if (email) out.email_address = email;
    else delete out.email_address;
  }
  if (out.phone_number !== undefined) {
    const phone = typeof out.phone_number === "string" ? normalizePhoneE164(out.phone_number) : undefined;
    if (phone) out.phone_number = phone;
    else delete out.phone_number;
  }
  for (const key of ["first_name", "last_name", "external_id"]) {
    if (typeof out[key] === "string") {
      const value = out[key].trim();
      if (value) out[key] = value;
      else delete out[key];
    }
  }
  return out;
};

const REDDIT_KEYS: Record<string, string> = { user_id: "externalId", external_id: "externalId", email: "email", em: "email", phone: "phoneNumber", phone_number: "phoneNumber", ph: "phoneNumber" };
/** Reddit Pixel init advanced matching: plain values; the pixel normalizes and SHA-256 hashes them in-browser. */
export const redditUser = (user: Params) => mapKeys(user, REDDIT_KEYS);
/** Pinterest Tag advanced matching keys are the Meta-style short keys (em/ph/fn/ln/ct/st/zp/country/ge/db/external_id): reuse fbUser. Plain values; the tag hashes them in-browser. */
export const pinUser = fbUser;

/** The five A/B testing platforms that can resolve the demo experiment assignments. */
export const EXPERIMENTATION_PLATFORMS: Platform[] = ["abtasty", "adobetarget", "launchdarkly", "optimizely", "statsig"];

/** Demo experiment keys, in resolution order. Real Statsig resolves both; real AB Tasty resolves hero only. */
export const EXPERIMENT_KEYS = ["hero_cta_v1", "free_express_threshold_v1"] as const;
export type ExperimentKey = (typeof EXPERIMENT_KEYS)[number];
export type ExperimentVariant = "control" | "treatment";

/** Fake IDs the Config simulated-preset fills in when Simulated A/B test is turned on.
 *  Each satisfies that platform's backend validators (Statsig client- prefix, AB Tasty numeric campaign). */
export const SIMULATED_EXPERIMENT_PRESET: Partial<Record<Platform, { id: string; extra?: string }>> = {
  statsig: { id: "client-DemoSimulatedKey0000000000" },
  abtasty: { id: "1234567", extra: "246802" },
  launchdarkly: { id: "demo-simulated-client-id" },
  optimizely: { id: "1234567890" },
  adobetarget: { id: "https://assets.adobedtm.com/demo-simulated/launch/at.js" },
};

/** Simulated A/B test mode: local assignment, no vendor script. Experimentation platforms only. */
export function simulatedOn(s: PlatformSetting): boolean {
  return Boolean(s.simulated_mode) && EXPERIMENTATION_PLATFORMS.includes(s.platform);
}

/** Deterministic 0–99 bucket for simulated assignment (FNV-1a over experiment + visitor). */
export function experimentBucket(visitorId: string, experimentKey: ExperimentKey = "hero_cta_v1"): number {
  const text = `${experimentKey}:${visitorId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100;
}

/** Simulated treatment share for a setting: saved allocation (10–90) or the 50/50 default. */
export function simulatedAllocation(s: PlatformSetting): number {
  const pct = s.simulated_allocation;
  if (typeof pct !== "number" || !Number.isFinite(pct)) return 50;
  return Math.min(90, Math.max(10, Math.round(pct)));
}

/** Deterministic local assignment for simulated mode.
 *  Bucket < treatmentPercent → treatment, otherwise control. The same visitor always
 *  lands in the same variant, like real sticky bucketing. Each experiment key buckets independently. */
export function simulateExperimentVariant(visitorId: string, experimentKey: ExperimentKey = "hero_cta_v1", treatmentPercent = 50): ExperimentVariant {
  const pct = Math.min(100, Math.max(0, Math.round(treatmentPercent)));
  return experimentBucket(visitorId, experimentKey) < pct ? "treatment" : "control";
}

/** First `aura-swap-<n>` visitor ID that buckets to the opposite variant: used by the shop
 *  "Swap variant" button so one click always flips control/treatment (simulated mode only). */
export function swappedVisitorId(visitorId: string, experimentKey: ExperimentKey = "hero_cta_v1", treatmentPercent = 50): string {
  const current = simulateExperimentVariant(visitorId, experimentKey, treatmentPercent);
  for (let n = 1; n <= 1000; n++) {
    const candidate = `aura-swap-${n}`;
    if (candidate !== visitorId && simulateExperimentVariant(candidate, experimentKey, treatmentPercent) !== current) return candidate;
  }
  return visitorId;
}

/** Human-readable install code for the Config page preview. */
export function installCode(s: PlatformSetting, user: Params, consentMode = false, gatewayUrl: string | null = null, match: Params = {}): string {
  const base = installCodeBase(s, user, consentMode, gatewayUrl, match);
  if (serverMode(s)) return base; // browser-only notes (replay/autocapture) do not apply off-page
  const notes: string[] = [];
  if (REPLAY_DEFAULT[s.platform] !== undefined) {
    notes.push(`<!-- session replay: ${replayOn(s) ? `ON · ${replaySample(s)}% of sessions` : "OFF"}: ${REPLAY_HINT[s.platform]} -->`);
  }
  if (autocaptureSupported(s.platform)) {
    const values = autocaptureValues(s);
    const on = Object.keys(values).filter((key) => values[key]);
    notes.push(`<!-- autocapture: ${on.length ? `ON · ${on.join(", ")}` : "OFF"} -->`);
  }
  return notes.length ? `${base}\n${notes.join("\n")}` : base;
}

/** Origin of a configured script/endpoint URL; bare hosts get https:// prepended. */
function originOf(raw: string | null | undefined, fallback: string): string {
  const text = raw?.trim();
  if (!text) return fallback;
  try {
    return new URL(text.includes("://") ? text : `https://${text}`).origin;
  } catch {
    return fallback;
  }
}

/** Braze REST host for a Web SDK endpoint (sdk.<instance> becomes rest.<instance>). */
function brazeRestOrigin(extra: string | null | undefined): string {
  return originOf(extra, "https://rest.iad-01.braze.com").replace("://sdk.", "://rest.");
}

/** Server-side install code for the Config preview when Server mode is on.
 *  Tokens are placeholders on purpose: real credentials live only on the server. */
function serverInstallCode(s: PlatformSetting, id: string): string {
  const head = `<!-- Server-side: no ${PLATFORM_META[s.platform].short} tag loads in the browser. Events are sent from your server to the vendor API. Keep the token on the server only. -->`;
  if (s.platform === "fbpixel") {
    const code = s.test_event_code?.trim();
    const testLine = code ? `,\n    "test_event_code": ${JSON.stringify(code)}  # Events Manager > Test Events` : "";
    return `${head}\n# server (Python) - Meta Conversions API\nimport hashlib, time, requests\n\ndef sha256(v):\n    return hashlib.sha256(v.encode()).hexdigest()\n\npayload = {"data": [{\n    "event_name": "Purchase", "event_time": int(time.time()), "event_id": ORDER_EVENT_ID,\n    "action_source": "website", "event_source_url": "https://your-shop.example/thank-you/ORDER_ID",\n    "user_data": {"em": [sha256("customer@example.com")], "ph": [sha256("6281234567890")]},  # checkout contact data, normalized then SHA-256 hashed on the server; pre-checkout events carry external_id only\n    "custom_data": {"s2s_event": true, "value": 1118880, "currency": "IDR", "content_ids": ["1"], "contents": [{"id": "1", "quantity": 7, "item_price": 159840}]},\n}]${testLine}}\nrequests.post("https://graph.facebook.com/v21.0/${id}/events", params={"access_token": "<META_ACCESS_TOKEN>"}, json=payload, timeout=5)`;
  }
  if (s.platform === "tiktok") {
    const code = s.test_event_code?.trim();
    const testLine = code ? `\n    "test_event_code": ${JSON.stringify(code)}  # Events Manager > Test Events` : "";
    return `${head}\n# server (Python) - TikTok Events API\nimport hashlib, time, requests\n\ndef sha256(v):\n    return hashlib.sha256(v.encode()).hexdigest()\n\npayload = {\n    "event_source": "web", "event_source_id": "${id}",\n    "data": [{"event": "Purchase", "event_id": ORDER_EVENT_ID, "event_time": int(time.time()),\n              "user": {"email": sha256("customer@example.com"), "ttclid": TTCLID_FROM_URL},\n              "properties": {"s2s_event": true, "value": 1118880, "currency": "IDR", "contents": [{"content_id": "1", "content_name": "Aura Product", "quantity": 7, "price": 159840}]},\n              "page": {"url": "https://your-shop.example/thank-you/ORDER_ID"}}],${testLine}\n}\nrequests.post("https://business-api.tiktok.com/openapi/v1.3/event/track/", headers={"Access-Token": "<TIKTOK_ACCESS_TOKEN>"}, json=payload, timeout=5)`;
  }
  if (s.platform === "ga4") {
    // DebugView needs debug_mode (+ engagement_time_msec) in the params on the
    // regular /mp/collect endpoint. /debug/mp/collect is validation-only.
    const debugParams = s.debug_mode ? ', "debug_mode": true, "engagement_time_msec": 100' : "";
    return `${head}\n# server (Python) - GA4 Measurement Protocol${s.debug_mode ? " (debug_mode params: shows in DebugView, excluded from reports)" : ""}\nimport requests\n\npayload = {\n    "client_id": CLIENT_ID,  # normally the _ga cookie value; the demo mints a stable one when no tag loads\n    "events": [{"name": "purchase", "params": {"s2s_event": true, "transaction_id": "ORD-...", "value": 1118880, "currency": "IDR"${debugParams}, "items": [{"item_id": "1", "item_name": "Aura Product", "price": 159840, "quantity": 7}]}}],\n}\nrequests.post("https://www.google-analytics.com/mp/collect", params={"measurement_id": "${id}", "api_secret": "<GA4_API_SECRET>"}, json=payload, timeout=5)`;
  }
  if (s.platform === "amplitude") {
    return `${head}\n# server (Python) - Amplitude HTTP API (the API key is the ID below; no separate secret)\nimport time, requests\n\npayload = {\n    "api_key": "${id}",\n    "events": [{"event_type": "purchase", "user_id": USER_ID, "time": int(time.time() * 1000), "insert_id": ORDER_EVENT_ID,\n                "event_properties": {"s2s_event": true, "value": 1118880, "currency": "IDR", "transaction_id": "ORD-...", "item_ids": "1", "item_count": 7}}],\n}\nrequests.post("https://api2.amplitude.com/2/httpapi", json=payload, timeout=5)`;
  }
  if (s.platform === "posthog") {
    const host = (parsePosthogExtra(s.extra).host || POSTHOG_HOST).replace(/\/+$/, "");
    return `${head}\n# server (Python) - PostHog Capture API (the project token is the ID below; no separate secret)\nfrom datetime import datetime, timezone\nimport requests\n\npayload = {\n    "api_key": "${id}", "event": "purchase", "distinct_id": USER_ID,\n    "timestamp": datetime.now(timezone.utc).isoformat(),\n    "properties": {"s2s_event": true, "$lib": "shop-analytics-demo (server)", "value": 1118880, "currency": "IDR", "transaction_id": "ORD-...", "item_ids": "1", "item_count": 7},\n}\nrequests.post("${host}/capture/", json=payload, timeout=5)`;
  }
  if (s.platform === "umami") {
    const host = originOf(s.extra, "https://cloud.umami.is");
    return `${head}\n# server (Python) - Umami Send API (the website ID is public; no token needed)\nimport requests\n\npayload = {"type": "event", "payload": {\n    "website": "${id}", "name": "purchase", "url": "/thank-you/ORDER_ID", "hostname": "your-shop.example",\n    "data": {"s2s_event": true, "value": 1118880, "revenue": 1118880, "currency": "IDR", "transaction_id": "ORD-...", "item_ids": "1", "item_count": 7},\n}}\nrequests.post("${host}/api/send", json=payload, timeout=5)`;
  }
  if (s.platform === "braze") {
    const host = brazeRestOrigin(s.extra);
    return `${head}\n# server (Python) - Braze REST API (keep the REST API key on the server only)\nimport time, requests\n\npayload = {\n    "purchases": [{"product_id": "1", "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "price": 159840, "currency": "IDR", "quantity": 7,\n                   "user_alias": {"alias_name": "user_id", "external_id": USER_ID},\n                   "properties": {"s2s_event": true, "value": 1118880, "transaction_id": "ORD-..."}}],\n}\nrequests.post("${host}/users/track", headers={"Authorization": "Bearer <BRAZE_REST_API_KEY>"}, json=payload, timeout=5)`;
  }
  if (s.platform === "adobe") {
    return `${head}\n# server (Python) - Adobe Edge interact (Web SDK server-side; the datastream ID is public, no IMS token for anonymous collection)\nimport requests\n\npayload = {"events": [{\n    "xdm": {"eventType": "commerce.purchases", "web": {"webPageDetails": {"name": "purchase", "URL": "https://your-shop.example/thank-you/ORDER_ID"}},\n            "commerce": {"purchases": {"value": 1}, "order": {"purchaseID": "ORD-...", "priceTotal": 1118880, "currencyCode": "IDR"}},\n            "productListItems": [{"SKU": "1", "name": "Aura Product", "quantity": 7, "priceTotal": 1118880, "currencyCode": "IDR"}]},\n    "data": {"s2s_event": true, "eventName": "purchase", "value": 1118880, "currency": "IDR", "transaction_id": "ORD-..."},\n    "eventType": "commerce.purchases", "originalSystem": "HTTP",\n}]}\nrequests.post("https://edge.adobedc.net/v2/interact", headers={"x-adobe-edge-configuration-id": "${id}"}, json=payload, timeout=5)`;
  }
  if (s.platform === "heap") {
    const extra = (s.extra || "").trim().toLowerCase();
    const endpoint = extra === "eu" || extra === "c.eu" || extra === "eu.heap-api.com" ? "https://c.eu.heap-api.com/api/track" : (extra.startsWith("http") ? extra.replace(/\/+$/, "") : "https://heapanalytics.com/api/track");
    return `${head}\n# server (Python) - Heap Track API (identity or user_id required; no separate secret)\nfrom datetime import datetime, timezone\nimport requests\n\npayload = {\n    "app_id": "${id}",\n    "identity": USER_ID,  # required (or use user_id instead; not both)\n    "event": "purchase",\n    "timestamp": datetime.now(timezone.utc).isoformat(),\n    "properties": {"s2s_event": true, "value": 1118880, "currency": "IDR", "transaction_id": "ORD-...", "item_ids": "1", "item_count": 7},\n}\nrequests.post("${endpoint}", json=payload, timeout=5)`;
  }
  if (s.platform === "rybbit") {
    let host = "https://app.rybbit.io";
    try { const raw = (s.extra || RYBBIT_SRC).trim(); const u = new URL(raw.includes("://") ? raw : `https://${raw}`); host = u.origin; } catch {}
    return `${head}\n# server (Python) - Rybbit Events API (Bearer API key optional; with key, ip_address/user_agent can be used for attribution)\nimport json, requests\n\npayload = {\n    "site_id": "${id}",\n    "type": "custom_event",\n    "pathname": "/thank-you/ORDER_ID",\n    "event_name": "purchase",\n    "user_id": USER_ID,          # optional\n    "anonymous_id": DISTINCT_ID, # optional but recommended\n    "properties": json.dumps({"s2s_event": True, "value": 1118880, "currency": "IDR", "transaction_id": "ORD-...", "item_ids": "1", "item_count": 7}),\n}\nheaders = {"Authorization": "Bearer <RYBBIT_API_KEY>"}  # optional\nrequests.post("${host}/api/track", headers=headers, json=payload, timeout=5)`;
  }
  return `${head}\n# server (Python) - Mixpanel Track API (the project token is the ID below; no separate secret)\nimport base64, json, requests\n\npayload = {"event": "purchase", "properties": {\n    "token": "${id}", "distinct_id": USER_ID, "$insert_id": ORDER_EVENT_ID,\n    "s2s_event": true, "value": 1118880, "currency": "IDR", "transaction_id": "ORD-...",\n}}\nrequests.post("https://api.mixpanel.com/track", data={"data": base64.b64encode(json.dumps(payload).encode()).decode()}, timeout=5)`;
}

function installCodeBase(s: PlatformSetting, user: Params, consentMode: boolean, gatewayUrl: string | null, match: Params): string {
  const cm = consentMode
    ? `\n  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', personalization_storage: 'denied', functionality_storage: 'granted', security_storage: 'granted', wait_for_update: 500 });`
    : "";
  const id = s.analytics_id || PLATFORM_META[s.platform].placeholder;
  const uid = user.user_id as string | undefined;
  const matchSrc: Params = { ...user, ...match }; // advanced-matching source: match-data group wins over traits
  if (simulatedOn(s)) {
    // Simulated A/B test: no vendor script is installed: the demo assigns both experiments locally.
    return `<!-- Simulated A/B test is on for ${PLATFORM_META[s.platform].short}: no ${PLATFORM_META[s.platform].short} script is loaded and no experiment needs to exist in ${PLATFORM_META[s.platform].short}. The demo assigns the hero_cta_v1 and free_express_threshold_v1 variants locally (sticky per visitor) and logs experiment_exposure itself. Turn Simulated A/B test off in Config to install the real ${PLATFORM_META[s.platform].short} tag. -->`;
  }
  if (serverMode(s)) {
    // Server mode: no browser tag at all; the server code below is the integration.
    return serverInstallCode(s, id);
  }
  switch (s.platform) {
    case "ga4":
      const gaEc = "\n  // Enhanced conversions (user-provided data; needs the Enhanced conversions toggle in Config): add user_data to purchase events, only with consent. Plain values shown for readability: the Google tag normalizes + SHA-256 hashes them in-browser; this demo does not hash them.\n  // gtag('event', 'purchase', { ..., user_data: { email: 'customer@example.com', phone_number: '+6281234567890', address: { first_name: 'Budi', last_name: 'Santoso', postal_code: '12190', country: 'ID' } } });";
      return `<script async src="${gatewayUrl ? googleTagScriptUrl(gatewayUrl, "gtag/js", id) : `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n  gtag('js', new Date());\n  gtag('config', '${id}', { ${debugOn(s) ? "debug_mode: true, " : ""}send_page_view: false${uid ? `, user_id: '${uid}'` : ""} });${hasKeys(user) ? `\n  gtag('set', 'user_properties', ${JSON.stringify(user)});` : ""}${gaEc}\n</script>`;
    case "googleads": {
      const label = s.extra || "PURCHASE_CONVERSION_LABEL";
      return `<script async src="${gatewayUrl ? googleTagScriptUrl(gatewayUrl, "gtag/js", id) : `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n  gtag('js', new Date());\n  gtag('config', ${JSON.stringify(id)}${debugOn(s) ? ", { debug_mode: true }" : ""});\n  function reportGoogleAdsPurchase(value, currency, transactionId${s.user_data_enabled ? ", userData" : ""}) {\n    gtag('event', 'conversion', { send_to: ${JSON.stringify(`${id}/${label}`)}${debugOn(s) ? ", debug_mode: true" : ""}, value, currency, transaction_id: transactionId${s.user_data_enabled ? ", ...(userData ? { user_data: userData } : {})" : ""} });\n  }\n  // Enhanced conversions (needs the Enhanced conversions toggle in Config): pass consented userData as the 4th argument; omit it without ad_user_data consent. Plain values: the Google tag hashes them in-browser.\n  // Call reportGoogleAdsPurchase with confirmed order values.\n</script>`;
    }
    case "gtm": {
      let loader = "https://www.googletagmanager.com/gtm.js";
      if (gatewayUrl) {
        try {
          loader = googleTagScriptUrl(gatewayUrl, "gtm.js", id);
        } catch {
          return "// Enter a valid HTTPS Google Tag Gateway base URL to generate the GTM snippet.";
        }
      }
      const gtmEc = "\n<!-- Enhanced conversions (user-provided data; no Config toggle: consent-gated): from checkout entry the demo pushes a persistent { user_data } dataLayer variable (refreshed on the purchase event, which also carries user_data). In your container, create a Data Layer Variable named user_data and map it as the User-Provided Data of your GA4 / Google Ads tags: the Google tag normalizes + SHA-256 hashes it in-browser. Send only with analytics + advertising consent. -->";
      return `${cm ? `<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n</script>\n` : ""}<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':\nnew Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],\nj=d.createElement(s);j.async=true;j.src=${JSON.stringify(loader)};\nf.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');</script>${hasKeys(user) ? `\n<script>dataLayer.push({ event: 'user_properties', user_properties: ${JSON.stringify(user)} });</script>` : ""}${gtmEc}\n<!-- Disclaimer: GTM loads only the container: every tag, trigger and variable must be configured in GTM for this setup to be fully working. The demo pushes dataLayer events; your container decides what fires. -->`;
    }
    case "mixpanel": {
      const grp = parseGroupSpec(s.extra);
      const peopleUser = grp ? { ...user, [grp.key]: grp.id } : user;
      const grpLines = grp
        ? `\n  // Group Analytics (paid add-on: enable the Group Analytics add-on and define the group key in Mixpanel Project Settings): set_group attributes every following event to this group, get_group().set() sets the group profile, and people.set above links the user to the group.\n  mixpanel.set_group(${q(grp.key)}, ${q(grp.id)});\n  mixpanel.get_group(${q(grp.key)}, ${q(grp.id)}).set(${JSON.stringify(demoGroupProps())});`
        : "";
      return `<script>/* Mixpanel JS snippet */</script>\n<script>\n  mixpanel.init('${id}', { debug: ${debugOn(s)}, track_pageview: false, autocapture: ${JSON.stringify(mixpanelAutocaptureValue(s))} });${uid ? `\n  mixpanel.identify('${uid}');` : ""}${hasKeys(user) || grp ? `\n  mixpanel.people.set(${JSON.stringify(peopleUser)});` : ""}${grpLines}\n</script>`;
    }
    case "amplitude": {
      // No deviceId override here: the plugin inherits the SDK config deviceId at
      // setup, which is exactly the matching behavior Amplitude requires.
      const replayAdd = replayOn(s)
        ? `\n  amplitude.add(window.sessionReplay.plugin({ sampleRate: ${replaySample(s) / 100} }));`
        : "";
      const grp = parseGroupSpec(s.extra);
      const grpLines = grp
        ? `\n  // Groups (paid Accounts add-on: enable it in Amplitude and set up the group type there for group-level reporting): setGroup attributes following events to this group; groupIdentify sets its group properties.\n  amplitude.setGroup(${q(grp.key)}, ${q(grp.id)});\n  const groupIdentify = new amplitude.Identify();\n${Object.entries(demoGroupProps()).map(([k, v]) => `  groupIdentify.set(${q(k)}, ${JSON.stringify(v)});`).join("\n")}\n  amplitude.groupIdentify(${q(grp.key)}, ${q(grp.id)}, groupIdentify);`
        : "";
      return `${replayOn(s) ? `<script src="${AMPLITUDE_REPLAY_SRC}"></script>\n` : ""}<script src="${AMPLITUDE_SRC}"></script>\n<script>\n  amplitude.init('${id}', { autocapture: ${JSON.stringify(amplitudeAutocaptureValue(s))}${debugOn(s) ? ", logLevel: 3" : ""} });${replayAdd}${uid ? `\n  amplitude.setUserId('${uid}');` : ""}${hasKeys(user) ? `\n  const identify = new amplitude.Identify();\n${Object.entries(user).map(([k, v]) => `  identify.set('${k}', ${JSON.stringify(v)});`).join("\n")}\n  amplitude.identify(identify);` : ""}${grpLines}\n</script>`;
    }
    case "posthog": {
      const ph = parsePosthogExtra(s.extra);
      const grpLines = ph.group
        ? `\n  // Group analytics (paid add-on; up to 5 group types per project: define the "${ph.group.key}" group type in PostHog project settings): group() attributes this session's events to the group and sets its properties.\n  posthog.group(${q(ph.group.key)}, ${q(ph.group.id)}, ${JSON.stringify(demoGroupProps())});`
        : "";
      return `<script>/* PostHog JS snippet */</script>\n<script>\n  posthog.init('${id}', { api_host: '${ph.host || POSTHOG_HOST}', autocapture: ${autocaptureEnabled(s, "autocapture")}, rageclick: ${autocaptureEnabled(s, "rageclick")}, capture_dead_clicks: ${autocaptureEnabled(s, "capture_dead_clicks")}${debugOn(s) ? ", debug: true" : ""} });${hasKeys(user) ? (uid ? `\n  posthog.identify('${uid}', ${JSON.stringify(user)});` : `\n  posthog.setPersonProperties(${JSON.stringify(user)});`) : ""}${grpLines}\n</script>`;
    }
    case "umami": {
      const attrs: string[] = [`defer src="${UMAMI_SRC}"`, `data-website-id="${id}"`];
      if (autocaptureEnabled(s, "auto_track_off")) attrs.push('data-auto-track="false"');
      if (autocaptureEnabled(s, "auto_pageview_off")) attrs.push('data-auto-pageview="false"');
      return `<script ${attrs.join("\n  ")}></script>${hasKeys(user) ? `\n<script>umami.identify(${JSON.stringify(user)});</script>` : ""}`;
    }
    case "fbpixel": {
      const testCode = s.test_event_code?.trim();
      return `<script>/* Meta Pixel base code */</script>\n<script>\n  // autoConfig off: no automatic events from the pixel (SubscribedButtonClick, automatic PageView); demo events are sent explicitly below.\n  fbq('set', 'autoConfig', false, '${id}');\n  // Advanced matching (needs the Advanced matching toggle in Config): init plain, no user data. Meta locks the user profile at init (a repeat init is ignored once user data is set), so identifiers go in one init update later. Plain values shown for readability; the Meta Pixel hashes them (SHA-256) in-browser before sending: this demo does not hash them. Send only with advertising consent.\n  fbq('init', '${id}');\n  // Email, phone, and address are collected at checkout, not known at load: from checkout entry on, send external_id plus the checkout contact data in one init update before the checkout/purchase track calls, e.g.\n  // fbq('init', '${id}', { external_id: 'customer_123', em: 'customer@example.com', ph: '6281234567890' });\n  // fbq('track', 'Purchase', { value: 1118880, currency: 'IDR' });\n  fbq('track', 'PageView'${testCode ? `, ${JSON.stringify({ test_event_code: testCode })}` : ""});\n</script>`;
    }
    case "tiktok": {
      const tt = s.user_data_enabled ? ttUser(matchSrc) : {};
      const testCode = s.test_event_code?.trim();
      return `<script>/* TikTok Pixel base code */</script>\n<script>\n  ttq.load('${id}');${debugOn(s) ? "\n  ttq.debug(true);" : ""}\n  ttq.page(${testCode ? JSON.stringify({ test_event_code: testCode }) : ""});\n  // Advanced matching (needs the Advanced matching toggle in Config): ttq.identify({ email, phone_number, external_id }): the TikTok Pixel hashes values in-browser; this demo does not hash them. Send only with advertising consent.${hasKeys(tt) ? `\n  ttq.identify(${JSON.stringify(tt)});` : ""}\n</script>`;
    }
    case "matomo":
      return `<script>\n  var _paq = window._paq = window._paq || [];${uid ? `\n  _paq.push(['setUserId', '${uid}']);` : ""}\n  _paq.push(['trackPageView']);\n  _paq.push(['enableLinkTracking']);\n  _paq.push(['setTrackerUrl', '${s.extra || MATOMO_URL}matomo.php']);\n  _paq.push(['setSiteId', '${id}']);\n</script>\n<script async src="${s.extra || MATOMO_URL}matomo.js"></script>`;
    case "matomo_tag_manager": {
      const base = (s.extra || MATOMO_URL).replace(/\/+$/, "");
      return `<script async src="${base}/plugins/TagManager/js/container_${id}.js"></script>\n<script>window._mtm = window._mtm || []; window._mtm.push({'mtm.Start': { containerId: '${id}' } });</script>`;
    }
    case "simpleanalytics":
      return `<script async src="${SA_SRC}" data-hostname="${id}"></script>\n<!-- events: sa_event(name, metadata) · no user profiles (privacy-first) -->`;
    case "plausible":
      return `<script defer data-domain="${id}" src="${s.extra || PLAUSIBLE_SRC}"></script>\n<script>window.plausible = window.plausible || function() { (window.plausible.q = window.plausible.q || []).push(arguments) };\n  plausible('pageview');</script>`;
    case "rybbit":
      return `<script src="${s.extra || RYBBIT_SRC}" data-site-id="${id}" defer></script>${uid ? `\n<script>rybbit.identify('${uid}', ${JSON.stringify(user)});</script>` : ""}`;
    case "adobe":
    case "adobecja":
    case "adobejourneyoptimizer": {
      const pipelineNote =
        s.platform === "adobecja"
          ? "\n  // Adobe Customer Journey Analytics has no tag of its own: this Alloy event goes to your Datastream → Experience Platform dataset → Connection → Data View. Configure that pipeline in CJA/AEP for this to be fully working."
          : s.platform === "adobejourneyoptimizer"
            ? "\n  // Adobe Journey Optimizer triggers journeys from Experience Platform dataset events and profile qualification: this Alloy event lands in your dataset via the Datastream. Configure the journey and its trigger in AJO for this to be fully working."
            : "";
      return `<script>/* Adobe Web SDK base code */</script>\n<script async src="${ALLOY_SRC}"></script>\n<script>${pipelineNote}\n  alloy('configure', { datastreamId: '${id}', orgId: '${s.extra || "ABC123@AdobeOrg"}', debugEnabled: ${debugOn(s)} });\n  alloy('sendEvent', { xdm: { eventType: 'web.webpagedetails.pageViews' } });\n</script>`;
    }
    case "adobelaunch":
      return `<script async src="${id}"></script>\n<script>\n  _satellite.setDebug(${debugOn(s)});\n  _satellite.track('page_view');\n  // Define one Direct Call rule per event name in your Tags property.\n</script>\n<!-- Disclaimer: Adobe Experience Platform Tags loads only the library: configure every rule, data element and extension in Tags for this to be fully working. -->`;
    case "fathom":
      return `<script src="${s.extra || FATHOM_SRC}" data-site="${id}" data-auto="false" defer></script>\n<script>\n  fathom.trackPageview();\n  fathom.trackEvent('example_event', { _value: 100 }); // value is in cents\n</script>`;
    case "piano": {
      const site = /^\d+$/.test(id) ? id : JSON.stringify(id);
      return `<script src="${PIANO_SRC}"></script>\n<script>\n  pa.setConfigurations({ site: ${site}, collectDomain: ${JSON.stringify(s.extra || "https://xxxxxxx.pa-cd.com")} });\n  pa.sendEvent('page.display', { page: 'page name' });\n</script>`;
    }
    case "braze":
      return `<script src="${BRAZE_SRC}"></script>\n<script>\n  braze.initialize('${id}', { baseUrl: '${s.extra || BRAZE_URL}', enableLogging: ${debugOn(s)} });${uid ? `\n  braze.changeUser('${uid}');` : ""}\n  braze.openSession();\n</script>`;
    case "moengage":
      return `<script src="${MOE_SRC}"></script>\n<script>\n  window.Moengage = moe({ app_id: '${id}', cluster: '${s.extra || "DC_1"}', debug_logs: ${debugOn(s) ? 1 : 0} });${uid ? `\n  Moengage.add_unique_user_id('${uid}');` : ""}\n</script>`;
    case "openai": {
      const oaiUser = s.user_data_enabled ? buildOpenAIUser(matchSrc) : {};
      return `<script>/* OpenAI Ads pixel loader → bzrcdn.openai.com/sdk/oaiq.min.js */</script>\n<script>\n  // Advanced matching (needs the Advanced matching toggle in Config): the init user object carries SHA-256 hashed identifiers hashed by this demo (OpenAI expects pre-hashed *_sha256 values): send only with advertising consent.\n  oaiq('init', { pixelId: '${id}'${hasKeys(oaiUser) ? `, user: ${JSON.stringify(oaiUser)}` : ""} });\n  oaiq('measure', 'page_viewed');\n</script>`;
    }
    case "snowplow":
      return `<script>/* Snowplow sp.js v3 loader */</script>\n<script>\n  snowplow('newTracker', 'sp', '${id}', { appId: '${s.extra || "aura-shop"}', eventMethod: 'post' });${uid ? `\n  snowplow('setUserId', '${uid}');` : ""}\n  snowplow('trackPageView');\n</script>\n<!-- Disclaimer: Snowplow sends events to your collector: confirm collector, enrichment and pipeline configuration for this to be fully working. -->`;
    case "tealium": {
      const [a, pr, env] = id.split("/");
      return `<script>\n  window.utag_cfg_ovrd = { noview: true };\n  window.utag_data = ${JSON.stringify(user)};\n</script>\n<script async src="https://tags.tiqcdn.com/utag/${a}/${pr || "main"}/${env || "dev"}/utag.js"></script>\n<!-- Disclaimer: Tealium loads only the tag library: configure every tag, load rule and extension in Tealium iQ for this to be fully working. -->`;
    }
    case "treasuredata":
      return `<script>/* td-js-sdk loader */</script>\n<script>\n  var td = new Treasure({ database: '${s.extra || "aura_demo"}', writeKey: '${id}', host: 'us01.records.in.treasuredata.com' });${hasKeys(user) ? `\n  td.set('$global', ${JSON.stringify(user)});` : ""}\n  td.trackPageview('pageviews');\n</script>\n<!-- Disclaimer: Treasure Data collects records into your configured database: confirm the database and destination for this to be fully working. -->`;
    case "elevar":
      return `<script>\n  window.ElevarDataLayer = window.ElevarDataLayer || [];${hasKeys(user) ? `\n  ElevarDataLayer.push({ event: 'dl_user_data', user_properties: ${JSON.stringify(user)} });` : ""}\n</script>${s.extra ? `\n<script type="module" src="${s.extra}"></script>` : "\n<!-- add your Elevar headless script URL -->"}\n<!-- Disclaimer: Elevar consumes dataLayer events server-side: configure your destinations in Elevar for this to be fully working. -->`;
    case "segment": {
      const grp = parseGroupSpec(s.extra);
      const grpLines = grp
        ? `\n  // Group call (Segment groups by ID: the configured group ID is used): associates the user with this group and sets its traits.\n  analytics.group(${q(grp.id)}, ${JSON.stringify(demoGroupProps())});`
        : "";
      return `<script>/* Segment analytics.js snippet */</script>\n<script>\n  analytics.load('${id}');${debugOn(s) ? "\n  analytics.debug();" : ""}\n  analytics.page();${uid ? `\n  analytics.identify('${uid}', ${JSON.stringify(user)});` : ""}${grpLines}\n</script>\n<!-- Disclaimer: Segment collects events into your workspace: configure destinations in Segment for this to be fully working. -->`;
    }
    case "clarity":
      return `<script>/* Clarity tag */ (window,document,"clarity","script","${id}");</script>${uid ? `\n<script>clarity('identify', '${uid}');</script>` : ""}`;
    case "fullstory":
      return `<script>\n  window['_fs_host'] = 'fullstory.com';\n  window['_fs_script'] = 'edge.fullstory.com/s/fs.js';\n  window['_fs_org'] = '${id}';\n  window['_fs_namespace'] = 'FS';\n  window['_fs_capture_on_startup'] = ${replayOn(s)};\n</script>\n<script>/* Fullstory v2 snippet */</script>${uid ? `\n<script>FS('setIdentity', { uid: '${uid}' });</script>` : ""}`;
    case "contentsquare": {
      const props = Object.fromEntries(Object.entries(user).filter(([k]) => k !== "user_id"));
      return `<script type="text/javascript">\n  (function () {\n    window._uxa = window._uxa || [];${debugOn(s) ? `\n    document.cookie = '_cs_debug=compressionDisabled; path=/'; // debug: uncompressed payloads` : ""}${uid ? `\n    window._uxa.push(['identify', '${uid}']);` : ""}${hasKeys(props) ? `\n    window._uxa.push(['addUserProperties', ${JSON.stringify(props)}]);` : ""}\n    if (typeof CS_CONF === 'undefined') {\n      window._uxa.push(['setPath', window.location.pathname]);\n      var mt = document.createElement('script'); mt.type = 'text/javascript'; mt.async = true;\n      mt.src = 'https://t.contentsquare.net/uxa/${id}.js';\n      document.getElementsByTagName('head')[0].appendChild(mt);\n    } else {\n      window._uxa.push(['trackPageview', window.location.pathname]);\n    }\n  })();\n</script>${replayOn(s) ? "" : `\n<!-- session replay off: push ['optout'] before this snippet so the tag collects nothing -->`}`;
    }
    case "piwikpro": {
      const base = s.extra || PIWIK_URL;
      return `<script>\n  var _paq = window._paq = window._paq || [];${uid ? `\n  _paq.push(['setUserId', '${uid}']);` : ""}\n  _paq.push(['trackPageView'], ['enableLinkTracking']);\n  _paq.push(['setTrackerUrl', '${base}ppms.php'], ['setSiteId', '${id}']);\n</script>\n<script async src="${base}ppms.js"></script>`;
    }
    case "heap": {
      const heapAc = heapAutocaptureConfig(s);
      const heapAcSnippet = `, disablePageviewAutocapture: ${heapAc.disablePageviewAutocapture}, disableInteractionEvents: ${JSON.stringify(heapAc.disableInteractionEvents)}`;
      const rate = replaySample(s);
      const sampling = replayOn(s)
        ? `var heapReplayRate = ${rate};\n  var heapReplayKey = 'aura.replay.heap';\n  var heapReplayChoice = sessionStorage.getItem(heapReplayKey);\n  if (!heapReplayChoice || !heapReplayChoice.startsWith(heapReplayRate + ':')) {\n    heapReplayChoice = heapReplayRate + ':' + (Math.random() * 100 < heapReplayRate ? '1' : '0');\n    sessionStorage.setItem(heapReplayKey, heapReplayChoice);\n  }\n  heap.load('${id}', { disableSessionReplay: heapReplayChoice.endsWith(':0')${heapAcSnippet} });`
        : `heap.load('${id}', { disableSessionReplay: true${heapAcSnippet} });`;
      return `<script>/* Heap v5 snippet */</script>\n<script>\n  ${sampling}${uid ? `\n  heap.identify('${uid}');` : ""}${hasKeys(user) ? `\n  heap.addUserProperties(${JSON.stringify(user)});` : ""}\n</script>`;
    }
    case "insider": {
      const partner = s.extra || "your-partner-name";
      const userData = Object.fromEntries(Object.entries(user).filter(([k]) => !["email", "phone", "user_id"].includes(k)));
      const insiderUser = {
        ...(user.user_id ? { uuid: user.user_id } : {}),
        ...(user.email ? { email: user.email } : {}),
        ...((user.phone || user.phone_number) ? { phone_number: user.phone ?? user.phone_number } : {}),
        ...(hasKeys(userData) ? { custom: userData } : {}),
      };
      return `<script>window.InsiderQueue = window.InsiderQueue || [];</script>\n<script async src="https://${partner}.api.useinsider.com/ins.js?id=${encodeURIComponent(id)}"></script>\n<script>${hasKeys(insiderUser) ? `\n  InsiderQueue.push({ type: 'user', value: ${JSON.stringify(insiderUser)} });` : ""}\n  InsiderQueue.push({ type: 'other_page_view', value: {} });\n  InsiderQueue.push({ type: 'init' });\n</script>\n<!-- Define custom events in Insider One before sending them. -->`;
    }
    case "klaviyo":
      return `<script>window.klaviyo = window.klaviyo || [];\n  window.addEventListener('load', function() {\n    ${user.email || user.phone || user.phone_number ? `klaviyo.identify(${JSON.stringify({ ...user, ...((user.phone || user.phone_number) ? { phone_number: user.phone ?? user.phone_number } : {}) })});` : "// Identify requires an email or phone_number."}\n    klaviyo.track('Viewed Product', { source: 'aura-demo' });\n  });\n</script>\n<script async src="https://static.klaviyo.com/onsite/js/${encodeURIComponent(id)}/klaviyo.js"></script>`;
    case "clevertap": {
      const profile = Object.fromEntries(Object.entries(user).map(([k, v]) => [k === "user_id" ? "Identity" : k === "email" ? "Email" : k === "phone" || k === "phone_number" ? "Phone" : k, v]));
      return `<script>\n  window.clevertap = { event: [], profile: [], account: [], onUserLogin: [], notifications: [], privacy: [] };\n  clevertap.account.push({ id: '${id}'${s.extra ? `, region: '${s.extra}'` : ""} });\n  (function(){ var s=document.createElement('script'); s.async=true; s.src='https://d2r1yp2w7bby2u.cloudfront.net/js/a.js'; var e=document.getElementsByTagName('script')[0]; e.parentNode.insertBefore(s,e); })();\n  ${hasKeys(profile) ? `clevertap.${user.user_id ? "onUserLogin" : "profile"}.push({ Site: ${JSON.stringify(profile)} });` : ""}\n  clevertap.event.push('Viewed Product', { source: 'aura-demo' });\n</script>`;
    }
    case "goatcounter":
      return `<script data-goatcounter="${id}" async src="${GOATCOUNTER_SRC}"></script>\n<script>\n  goatcounter.count({ path: 'example_event', title: 'Example event', event: true });\n</script>`;
    case "openpanel":
      return `<script>window.op=window.op||function(){var n=[];return new Proxy(function(){arguments.length&&n.push([].slice.call(arguments))},{get:function(t,r){return"q"===r?n:function(){n.push([r].concat([].slice.call(arguments))) }},has:function(t,r){return"q"===r}})}();\n  window.op('init', { clientId: '${id}', trackScreenViews: false, trackOutgoingLinks: false, trackAttributes: false });\n</script>\n<script src="${OPENPANEL_SRC}" defer async></script>\n<script>window.op('track', 'example_event', { source: 'sandbox-dummy-commerce' });</script>`;
    case "onesignal":
      return `<script src="${ONESIGNAL_SRC}" defer></script>\n<script>\n  window.OneSignalDeferred = window.OneSignalDeferred || [];\n  OneSignalDeferred.push(async function(OneSignal) {\n    await OneSignal.init({ appId: '${id}' });${debugOn(s) ? "\n    OneSignal.Debug.setLogLevel(OneSignal.Debug.LogLevel.Debug);" : ""}\n    ${uid ? `await OneSignal.login('${uid}');\n    OneSignal.User.trackEvent('example_event', { source: 'sandbox-dummy-commerce' });` : "// Custom Events require a logged-in OneSignal user; call OneSignal.login(externalId) first."}\n  });\n</script>`;
    case "d365":
      return `<script async src="${id}"></script>\n<!-- Customer Insights - Journeys web tracking records page activity; no generic ecommerce event API is exposed here. -->`;
    case "salesforcedatacloud":
      return `<script async src="${id}"></script>\n<script>\n  window.trackDataCloudInteraction = function(name, properties) {\n    SalesforceInteractions.sendEvent({ interaction: { name: name, ...properties } });\n  };\n  // Call after the Web SDK loads, using fields from your Data 360 event schema.\n</script>`;
    case "salesforcemc":
      return `<script async src="${id}"></script>\n<!-- Marketing Cloud Engagement Web Collect records page activity; ecommerce event collection is not sent by this integration. -->`;
    case "abtasty":
      return `<script src="https://try.abtasty.com/${encodeURIComponent(id)}.js"></script>\n<script>\n  const campaignId = ${JSON.stringify(s.extra || "CAMPAIGN_ID")};\n  const campaign = ABTasty.getTestsOnPage(Number(campaignId))?.[campaignId];\n  const variant = String(campaign?.variationName || "").toLowerCase();\n  if (campaign?.name?.toLowerCase() === "hero_cta_v1" && ["control", "treatment"].includes(variant)) {\n    abtasty.send("event", { ec: "Action Tracking", ea: "experiment_exposure", el: "hero_cta_v1:" + variant, ev: 1 });\n  } else {\n    console.warn("No supported hero_cta_v1 AB Tasty variation was assigned.");\n  }\n</script>`;
    case "statsig":
      return `<script type="module">\n  import StatsigClient from "https://esm.sh/@statsig/js-client@3.33.8";\n  const statsig = new StatsigClient(${JSON.stringify(id)}, { userID: ${JSON.stringify(uid || "anonymous-visitor")} });\n  await statsig.initializeAsync();\n  for (const key of ["hero_cta_v1", "free_express_threshold_v1"]) {\n    const experiment = statsig.getExperiment(key);\n    const configuredVariant = String(experiment.get("variant", "")).toLowerCase();\n    const groupName = String(experiment.groupName || "").toLowerCase();\n    const variant = configuredVariant || groupName;\n    if (variant === "control" || variant === "treatment") {\n      statsig.logEvent("experiment_exposure", undefined, { experiment_key: key, experiment_variant: variant });\n    } else {\n      console.warn("No supported " + key + " Statsig variant was assigned.");\n    }\n  }\n</script>`;
    case "bingads":
      return `<script>\n  window.uetq = window.uetq || [];\n  (function(w,d,t,r,u){var f,n,i;w[u]=w[u]||[];f=function(){var o={ti:${JSON.stringify(id)},enableAutoSpaTracking:false};o.q=w[u];w[u]=new UET(o);w[u].push("pageLoad")};n=d.createElement(t);n.src=r;n.async=1;n.onload=n.onreadystatechange=function(){var s=this.readyState;if(!s||s==="loaded"||s==="complete"){f();n.onload=n.onreadystatechange=null}};i=d.getElementsByTagName(t)[0];i.parentNode.insertBefore(n,i)})(window,document,"script","https://bat.bing.com/bat.js","uetq");\n  // UET ecommerce event: uetq.push("event", "purchase", { event_category, event_action, event_label, revenue_value, currency });\n</script>`;
    case "snappixel": {
      const snapUser = s.user_data_enabled ? buildSnapUser(matchSrc) : {};
      return `<script>${SNAP_PIXEL_SNIPPET}</script>\n<script>\n  // Advanced matching (needs the Advanced matching toggle in Config): the init user object carries SHA-256 hashed user_email/user_phone_number hashed by this demo: send only with advertising consent.\n  snaptr("init", ${JSON.stringify(id)}${hasKeys(snapUser) ? `, ${JSON.stringify(snapUser)}` : ""});\n  snaptr("track", "PAGE_VIEW");\n  // Standard ecommerce events use snaptr("track", "ADD_CART" | "START_CHECKOUT" | "PURCHASE", properties).\n</script>`;
    }
    case "xpixel": {
      const x = s.user_data_enabled ? xUser(matchSrc) : {};
      return `<script>${X_SNIPPET}</script>\n<script>\n  // Advanced matching (needs the Advanced matching toggle in Config): the twq config call carries email_address/phone_number/first_name/last_name/external_id: the X Pixel SHA-256 hashes them in-browser before sending, this demo does not hash them. Send only with advertising consent.${s.user_data_enabled ? "" : `\n  twq('set', 'autoAdvancedMatching', 'false', '${id}');`}\n  twq('config', '${id}'${hasKeys(x) ? `, ${JSON.stringify(x)}` : ""});\n  twq('event', 'tw-pageview');\n  // Conversion events: twq('event', 'tw-<conversion-id>', { value, currency, conversion_id }): create the conversion in X Ads Manager first.\n</script>`;
    }
    case "pinterest": {
      const pin = s.user_data_enabled ? pinUser(matchSrc) : {};
      return `<script>${PINTEREST_SNIPPET}</script>\n<script>\n  // Advanced matching (needs the Advanced matching toggle in Config): the pintrk load partner data carries em/ph/fn/ln/ct/st/zp/country/ge/db/external_id: the Pinterest Tag hashes them in-browser before sending, this demo does not hash them. Send only with advertising consent.\n  pintrk('load', '${id}'${hasKeys(pin) ? `, ${JSON.stringify(pin)}` : ""});\n  pintrk('track', 'pagevisit', {});\n  // Standard events: pintrk('track', 'viewcontent' | 'search' | 'addtocart' | 'initiatecheckout' | 'addpaymentinfo' | 'checkout', { value, currency, order_id, order_quantity, line_items }).\n</script>`;
    }
    case "reddit": {
      const rd = s.user_data_enabled ? redditUser(matchSrc) : {};
      return `<script>${REDDIT_SNIPPET}</script>\n<script>\n  // Advanced matching (needs the Advanced matching toggle in Config): the rdt init call carries email/phoneNumber/externalId: the Reddit Pixel normalizes and SHA-256 hashes them in-browser before sending, this demo does not hash them. Send only with advertising consent.\n  rdt('init', '${id}'${hasKeys(rd) ? `, ${JSON.stringify(rd)}` : ""});\n  rdt('track', 'PageVisit');\n  // Standard events: rdt('track', 'ViewContent' | 'Search' | 'AddToCart' | 'Purchase' | 'Lead' | 'SignUp', { value, currency, transactionId, itemCount, products }).\n</script>`;
    }
    case "spotify": {
      const sp = s.user_data_enabled ? buildSpotifyUser(matchSrc) : {};
      const am = hasKeys(sp) ? `
  // Advanced matching (needs the Advanced matching toggle in Config): from checkout entry on, events carry SHA-256 hashed contact data plus the known external ID. Sent only with advertising consent.
  // Example: spdt("purchase", { ...event, hashed_email: "...", hashed_phone_number: "...", external_id: "..." });` : "";
      return `<script>${SPOTIFY_SNIPPET}</script>
<script>
  spdt("conf", { key: ${JSON.stringify(id)} });
  spdt("consent", "granted");${am}
  // Ecommerce events: spdt("product" | "addtocart" | "checkout" | "purchase", properties).
</script>`;
    }
    case "linkedin":
      return `<script>\n  _linkedin_partner_id = "${id}";\n  window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];\n  window._linkedin_data_partner_ids.push(_linkedin_partner_id);\n</script>\n<script>/* Insight Tag loader → insight.min.js */</script>${s.extra ? `\n<!-- purchase → lintrk('track', { conversion_id: ${s.extra} }) -->` : ""}`;
    case "countly": {
      const server = (s.extra || "https://your.server.ly").replace(/\/+$/, "");
      return `<script src="${COUNTLY_SRC}"></script>\n<script>\n  Countly.init({ app_key: '${id}', url: '${server}' });${uid ? `\n  Countly.user_details({ username: '${uid}'${hasKeys(user) ? `, custom: ${JSON.stringify(user)}` : ""} });` : ""}\n  Countly.track_sessions();\n  Countly.track_pageview();\n</script>`;
    }
    case "pug": {
      return `<script>${PUG_SNIPPET}</script>\n<script>\n  pug.init('${id}', { apiKey: '${s.extra || "pub_…"}', autoCapture: false, trackingConsent: 'granted' });${uid ? `\n  pug.identify('${uid}', ${JSON.stringify(user)});` : ""}\n  pug.track('example_event', { source: 'sandbox-dummy-commerce' });\n</script>`;
    }
    case "launchdarkly": {
      const ctx = uid ? { key: uid } : { key: "anonymous-visitor", anonymous: true };
      return `<script src="${LD_SRC}"></script>\n<script>\n  const ldClient = LDClient.initialize('${id}', ${JSON.stringify(ctx)});\n  ldClient.on('ready', function() { ldClient.track('example_event', { source: 'sandbox-dummy-commerce' }); });\n</script>\n<!-- Disclaimer: LaunchDarkly is experimentation/feature flags, like AB Tasty and Statsig: create the hero_cta_v1 flag/experiment with control and treatment variations in LaunchDarkly. This snippet only initializes the SDK and tracks events; it does not evaluate the flag or assign variants. -->`;
    }
    case "optimizely":
      return `<script src="https://cdn.optimizely.com/js/${encodeURIComponent(id)}.js"></script>\n<script>\n  window.optimizely = window.optimizely || [];\n  optimizely.push(["activateExperiment", "hero_cta_v1", ${JSON.stringify(uid || "anonymous-visitor")}]);\n  optimizely.push(["trackEvent", "example_event"]);\n</script>\n<!-- Disclaimer: Optimizely is experimentation/personalization: create the hero_cta_v1 experiment with control and treatment variations in Optimizely. This snippet only loads the project script and tracks events; it does not evaluate the experiment or assign variants. -->`;
    case "adobetarget":
      return `<script async src="${id}"></script>\n<script>\n  // Call adobe.target.getOffer(...) / applyPropositions(...) from your at.js property configuration.\n</script>\n<!-- Disclaimer: Adobe Target loads only the at.js library: configure every mbox/activity and offer in Target for this to be fully working. The demo sends sendEvents calls when adobe.target is available. -->`;
  }
}

type StatusPatch = Partial<Pick<Dispatch, "status" | "note" | "hit" | "released" | "ec" | "am" | "server">>;
let onStatus: (eventId: string, platform: Platform, patch: StatusPatch) => void = () => undefined;
export const setStatusListener = (cb: typeof onStatus) => {
  onStatus = cb;
};

interface Built {
  code: string;
  run: () => void;
  tests: RegExp[] | null; // null → no network request is expected
  note?: string;
  ecAttached?: boolean; // code carries consented Google user_data (enhanced conversions)
  amAttached?: boolean; // Meta: advanced matching active (browser: checkout init update; server: external_id every event, em from checkout on)
  amEmailAttached?: boolean; // Meta/Spotify: email/hash attached to this dispatch
  amExternalIdAttached?: boolean; // external_id attached to this dispatch
  server?: { name: string; params: Params }; // Server mode: relay canonical event to /api/collect instead of running SDK code
}

let activeKey: string | null = null;
let settings: PlatformSetting[] = [];
let userProps: Params = {};
let matchProps: Params = {}; // Config "Customer match data": init-time advanced-matching identifiers
let requireConsent = false;
let consent: Consent | null = null;
/** Last checkout identity published for Enhanced Conversions (in-memory only).
 *  Set when Cart publishes shipping (GTM persistent push is the external copy);
 *  GA4/Ads fall back to it on events without an explicit per-event user_data,
 *  so EC attaches on every event while active: each platform still gates at
 *  attach time via userDataAllowed (+ toggle for GA4/Ads). */
let activeUserData: UserDataObject | undefined;
/** Mirror of the GTM persistent {user_data} dataLayer variable: set only on an
 *  actual push, cleared when the GTM consent gate closes. */
let gtmEcUserData: UserDataObject | undefined;
let scenarioDefaultConsent: Consent | null = null; // pre-answer defaults (geo scenario); visitor choice overrides
let googleTagGatewayUrl: string | null = null;
/** Default first-party GTG endpoint for this demo deployment (Vercel /metrics proxy). */
export const DEFAULT_GOOGLE_TAG_GATEWAY_URL = "https://shop-analytics-demo.vercel.app/metrics/";
let googleConsentSet = false;
let gtagStarted = false;
let gtagScriptLoaded = false;
const loaded: Partial<Record<Platform, boolean>> = {};
const ready: Partial<Record<Platform, boolean>> = {};
const queues: Partial<Record<Platform, Array<() => void>>> = {};
const held: Array<{ eventId: string; s: PlatformSetting; b: Built }> = [];
let statsigClient: StatsigClient | null = null;
let statsigInitKey = "";
let statsigInitPromise: Promise<StatsigClient> | null = null;
let statsigUserId = "sdc-anonymous";

/** Match-data source for ad-pixel mappers: user traits merged under the dedicated match-data group (match data wins). */
const matchSource = (): Params => ({ ...userProps, ...matchProps });

/** Runtime send decision for match identifiers: per-platform toggle ON and the consent gate passed. */
const matchAllowed = (s: PlatformSetting): boolean => !!s.user_data_enabled && userDataAllowed(s.platform, consent, requireConsent);

function getStatsigClient(setting: PlatformSetting, userId: string): Promise<StatsigClient> {
  const key = `${setting.analytics_id}:${userId}`;
  if (statsigClient && statsigInitKey === key) return Promise.resolve(statsigClient);
  if (statsigInitPromise && statsigInitKey === key) return statsigInitPromise;

  statsigInitKey = key;
  const client = new StatsigClient(setting.analytics_id, { userID: userId });
  const initialized = client.initializeAsync().then(() => {
    statsigClient = client;
    return client;
  }).catch((error: unknown) => {
    if (statsigInitKey === key) {
      statsigInitKey = "";
      statsigInitPromise = null;
    }
    throw error;
  });
  statsigInitPromise = initialized;
  return initialized;
}

export async function resolveStatsigVariant(
  setting: PlatformSetting,
  userId: string,
  experimentKey: ExperimentKey = "hero_cta_v1",
): Promise<ExperimentVariant | null> {
  const client = await getStatsigClient(setting, userId);
  const experiment = client.getExperiment(experimentKey);
  const configuredVariant = String(experiment.get("variant", "")).toLowerCase();
  const groupName = String(experiment.groupName ?? "").toLowerCase();
  const variant = configuredVariant || groupName;
  return variant === "control" || variant === "treatment" ? variant : null;
}

function injectScript(src: string, attrs: Record<string, string> = {}, onload?: () => void) {
  const el = document.createElement("script");
  el.async = true;
  el.src = src;
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  if (onload) el.onload = onload;
  document.head.appendChild(el);
}
function injectInline(code: string) {
  const el = document.createElement("script");
  el.text = code;
  document.head.appendChild(el);
}
function whenReady(p: Platform, fn: () => void) {
  if (ready[p]) fn();
  else (queues[p] ??= []).push(fn);
}
function markReady(p: Platform) {
  ready[p] = true;
  for (const fn of (queues[p] ?? []).splice(0)) fn();
}

function waitUntilReady(p: Platform, timeoutMs = 7000): Promise<boolean> {
  if (ready[p]) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve(false);
    }, timeoutMs);
    whenReady(p, () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(true);
    });
  });
}

export async function resolveAbtastyVariant(setting: PlatformSetting, experimentKey: ExperimentKey = "hero_cta_v1"): Promise<ExperimentVariant | null> {
  if (!setting.extra || !await waitUntilReady("abtasty")) return null;
  const campaignId = setting.extra.trim();
  const campaign = w.ABTasty?.getTestsOnPage?.(Number(campaignId))?.[campaignId];
  if (String(campaign?.name ?? "").trim().toLowerCase() !== experimentKey) return null;
  const variant = String(campaign?.variationName ?? "").trim().toLowerCase();
  return variant === "control" || variant === "treatment" ? variant : null;
}

/** true = may send · false = declined · null = waiting for the visitor's answer.
 *  Before any answer, the geo-scenario default applies (US-CA opt-out lets
 *  analytics run; EU opt-in holds everything). */
function allowed(p: Platform): boolean | null {
  if (!requireConsent || GOOGLE_TAG_PLATFORMS.has(p)) return true;
  return purposeDecision(PLATFORM_PURPOSES[p], consent ?? scenarioDefaultConsent);
}

export const googleConsent = googleConsentSignals;

/** Google consent signals for the enabled Google tags, straight from the
 *  visitor's choice. GA4 debug mode never changes consent: with Analytics
 *  denied the signals stay denied, Google sends only cookieless pings, and
 *  debug events stay hidden in DebugView. */
function googleSignalsFor(c: Consent | null): GoogleConsentSignals {
  return googleConsentSignals(c ?? scenarioDefaultConsent);
}

/** The four gcd-encoded signals out of a full Google signal set. */
function gcdSignalValues(g: GoogleConsentSignals): ConsentSignalValues {
  return {
    ad_storage: g.ad_storage,
    analytics_storage: g.analytics_storage,
    ad_user_data: g.ad_user_data,
    ad_personalization: g.ad_personalization,
  };
}

const ALL_DENIED_SIGNALS: ConsentSignalValues = {
  ad_storage: "denied",
  analytics_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

function ensureGtag() {
  w.dataLayer = w.dataLayer || [];
  if (!w.gtag)
    w.gtag = function gtag() {
      // gtag.js requires the raw `arguments` object
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
  if (requireConsent && !googleConsentSet) {
    googleConsentSet = true;
    w.gtag("consent", "default", { ...googleSignalsFor(consent), wait_for_update: 500 });
  }
}

function startGtag(id: string) {
  ensureGtag();
  if (!gtagStarted) {
    gtagStarted = true;
    w.gtag("js", new Date());
  }
  if (!gtagScriptLoaded) {
    gtagScriptLoaded = true;
    const src = googleTagGatewayUrl
      ? googleTagScriptUrl(googleTagGatewayUrl, "gtag/js", id)
      : `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    injectScript(src);
  }
}

/** Load one vendor SDK (no events, no profile calls except where the vendor requires them at init). */
function load(s: PlatformSetting) {
  if (loaded[s.platform]) return;
  loaded[s.platform] = true;
  if (serverMode(s)) {
    // Server mode: no browser tag, no vendor cookies. Events relay to the demo
    // server, which sends them to the vendor API. Mark ready so dispatch proceeds.
    markReady(s.platform);
    return;
  }
  const id = s.analytics_id;
  const uid = userProps.user_id as string | undefined;
  try {
    switch (s.platform) {
      case "ga4":
        startGtag(id);
        if (hasKeys(userProps)) w.gtag("set", "user_properties", userProps);
        w.gtag("config", id, { ...(debugOn(s) ? { debug_mode: true } : {}), send_page_view: false, ...(uid ? { user_id: uid } : {}) });
        break;
      case "googleads":
        startGtag(id);
        w.gtag("config", id, debugOn(s) ? { debug_mode: true } : undefined);
        break;
      case "gtm": {
        ensureGtag();
        w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        injectScript(googleTagGatewayUrl
          ? googleTagScriptUrl(googleTagGatewayUrl, "gtm.js", id)
          : `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`);
        break;
      }
      case "mixpanel": {
        injectInline(MIXPANEL_SNIPPET);
        w.mixpanel.init(id, { ...(debugOn(s) ? { debug: true } : {}), track_pageview: false, autocapture: mixpanelAutocaptureValue(s), persistence: "localStorage", api_payload_format: "json", batch_flush_interval_ms: 1000, record_sessions_percent: replayOn(s) ? replaySample(s) : 0 });
        // Group Analytics: set_group right after init so every tracked event carries the group property (queued by the stub until the SDK loads).
        const grp = parseGroupSpec(s.extra);
        if (grp) w.mixpanel.set_group(grp.key, grp.id);
        break;
      }
      case "amplitude": {
        // One pinned deviceId for both the analytics SDK and the Session Replay plugin:
        // mismatched IDs make Amplitude drop the replay↔event link ("device IDs do not
        // match the Session Replay data"). The plugin is registered with add() before
        // init (SDK 2.11.1 ignores init `plugins: []`: verified in the bundle; add()
        // queues until config exists, then setup receives that same config).
        const amplitudeDeviceId = replayOn(s) ? resolveAmplitudeDeviceId(id) : null;
        const ampGrp = parseGroupSpec(s.extra);
        injectScript(AMPLITUDE_SRC, {}, () => {
          const start = () => {
            try {
              if (amplitudeDeviceId && w.sessionReplay?.plugin) {
                w.amplitude.add(w.sessionReplay.plugin({ sampleRate: replaySample(s) / 100, deviceId: amplitudeDeviceId }));
              }
              w.amplitude.init(id, {
                autocapture: amplitudeAutocaptureValue(s),
                ...(debugOn(s) ? { logLevel: 3 } : {}),
                flushIntervalMillis: 1000,
                ...(amplitudeDeviceId ? { deviceId: amplitudeDeviceId } : {}),
              });
              // Groups: setGroup right after init so following events carry the group assignment.
              if (ampGrp) w.amplitude.setGroup(ampGrp.key, ampGrp.id);
            } catch (err) {
              console.warn("analytics init failed for amplitude (session replay)", err);
            }
            markReady("amplitude");
          };
          if (!amplitudeDeviceId) return start();
          injectScript(AMPLITUDE_REPLAY_SRC, {}, start);
        });
        break;
      }
      case "posthog": {
        injectInline(POSTHOG_SNIPPET);
        const ph = parsePosthogExtra(s.extra);
        w.posthog.init(id, { api_host: ph.host || POSTHOG_HOST, person_profiles: "identified_only", autocapture: autocaptureEnabled(s, "autocapture"), rageclick: autocaptureEnabled(s, "rageclick"), capture_dead_clicks: autocaptureEnabled(s, "capture_dead_clicks"), request_batching: false, disable_compression: true, disable_session_recording: !sampled(s), ...(debugOn(s) ? { debug: true } : {}) });
        // Group analytics: group() right after init so this session's events attribute to the group (queued by the stub until array.js loads).
        if (ph.group) w.posthog.group(ph.group.key, ph.group.id, demoGroupProps());
        break;
      }
      case "umami": {
        const attrs: Record<string, string> = { "data-website-id": id };
        if (autocaptureEnabled(s, "auto_track_off")) attrs["data-auto-track"] = "false";
        if (autocaptureEnabled(s, "auto_pageview_off")) attrs["data-auto-pageview"] = "false";
        injectScript(UMAMI_SRC, attrs, () => markReady("umami"));
        break;
      }
      case "fbpixel": {
        injectInline(FB_SNIPPET);
        // Opt out of AutomaticSetup before init: no automatic events from the
        // pixel itself (SubscribedButtonClick, automatic PageView). Demo
        // events stay explicit; click-ID (_fbc) capture is unaffected.
        w.fbq("set", "autoConfig", false, id);
        // Meta advanced matching: init plain, no user data. The pixel locks
        // its user profile at init (verified live: a repeat init is ignored
        // once user data is set), so external_id plus checkout contact data
        // go in one init update from checkout entry onward in build().
        w.fbq("init", id);
        const testCode = browserMetaTestCode(s);
        if (testCode) w.fbq("track", "PageView", { test_event_code: testCode });
        else w.fbq("track", "PageView");
        break;
      }
      case "tiktok": {
        injectInline(TIKTOK_SNIPPET);
        w.ttq.load(id);
        if (debugOn(s)) w.ttq.debug(true);
        // Test Events code rides on the page properties when saved (or landed
        // via ?test_event_code=, persisted by browserTikTokTestCode).
        const testCode = browserTikTokTestCode(s);
        if (testCode) w.ttq.page({ test_event_code: testCode });
        else w.ttq.page();
        break;
      }
      case "matomo": {
        const base = s.extra || MATOMO_URL;
        w._paq = w._paq || [];
        if (uid) w._paq.push(["setUserId", uid]); // profile id must precede the first hit
        if (!sampled(s)) w._paq.push(["HeatmapSessionRecording::disable"]);
        w._paq.push(["trackPageView"], ["enableLinkTracking"], ["setTrackerUrl", `${base}matomo.php`], ["setSiteId", id]);
        injectScript(`${base}matomo.js`);
        break;
      }
      case "simpleanalytics":
        injectInline(`window.sa_event=window.sa_event||function(){var a=[].slice.call(arguments);window.sa_event.q?window.sa_event.q.push(a):window.sa_event.q=[a]};`);
        injectScript(SA_SRC, { "data-hostname": id, "data-collect-dnt": "true" });
        break;
      case "plausible":
        injectInline(`window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};`);
        injectScript(s.extra || PLAUSIBLE_SRC, { "data-domain": id });
        w.plausible("pageview");
        break;
      case "rybbit":
        injectScript(s.extra || RYBBIT_SRC, { "data-site-id": id }, () => markReady("rybbit"));
        break;
      case "adobe":
      case "adobecja":
      case "adobejourneyoptimizer": {
        if (!alloyInjected) {
          injectInline(ALLOY_STUB);
          injectScript(ALLOY_SRC);
          alloyInjected = true;
        }
        const alloyOrgId = s.extra || "ABC123@AdobeOrg";
        const alloyKey = `${id}|${alloyOrgId}|${debugOn(s)}`;
        if (alloyConfiguredKey !== alloyKey) {
          alloyConfiguredKey = alloyKey;
          adobeConfigureError = null;
          w.alloy("configure", { datastreamId: id, orgId: alloyOrgId, debugEnabled: debugOn(s), clickCollectionEnabled: false })
            .then(() => { adobeConfigureError = null; })
            .catch((error: unknown) => {
              adobeConfigureError = error instanceof Error ? error.message : String(error);
            });
        }
        w.alloy("sendEvent", { xdm: { eventType: "web.webpagedetails.pageViews" } }).catch((error: unknown) => {
          adobeConfigureError ??= error instanceof Error ? error.message : String(error);
        });
        break;
      }
      case "adobelaunch":
        injectScript(id, {}, () => {
          if (debugOn(s)) w._satellite?.setDebug?.(true);
          markReady("adobelaunch");
        });
        break;
      case "fathom":
        injectScript(s.extra || FATHOM_SRC, { "data-site": id, "data-auto": "false" }, () => markReady("fathom"));
        break;
      case "piano":
        injectScript(PIANO_SRC, {}, () => {
          w.pa?.setConfigurations?.({ site: /^\d+$/.test(id) ? Number(id) : id, collectDomain: s.extra });
          markReady("piano");
        });
        break;
      case "braze":
        injectScript(BRAZE_SRC, {}, () => {
          w.braze.initialize(id, { baseUrl: s.extra || BRAZE_URL, enableLogging: debugOn(s) });
          w.braze.openSession();
          markReady("braze");
        });
        break;
      case "moengage":
        injectScript(MOE_SRC, {}, () => {
          w.Moengage = w.moe({ app_id: id, cluster: s.extra || "DC_1", debug_logs: debugOn(s) ? 1 : 0 });
          markReady("moengage");
        });
        break;
      case "openai": {
        injectInline(OAIQ_SNIPPET);
        const oaiUser = matchAllowed(s) ? buildOpenAIUser(matchSource()) : {};
        w.oaiq("init", { pixelId: id, ...(hasKeys(oaiUser) ? { user: oaiUser } : {}) });
        w.oaiq("measure", "page_viewed");
        break;
      }
      case "snowplow":
        injectInline(SNOWPLOW_SNIPPET);
        w.snowplow("newTracker", "sp", id, { appId: s.extra || "aura-shop", eventMethod: "post", bufferSize: 1 });
        if (uid) w.snowplow("setUserId", uid);
        w.snowplow("trackPageView");
        break;
      case "tealium": {
        const [a, pr, env] = id.split("/");
        w.utag_cfg_ovrd = { noview: true };
        w.utag_data = { ...userProps };
        injectScript(`https://tags.tiqcdn.com/utag/${a}/${pr || "main"}/${env || "dev"}/utag.js`, {}, () => markReady("tealium"));
        break;
      }
      case "treasuredata":
        injectInline(TD_SNIPPET);
        w.td = new w.Treasure({ database: s.extra || "aura_demo", writeKey: id, host: "us01.records.in.treasuredata.com" });
        w.td.trackPageview("pageviews");
        break;
      case "elevar":
        w.ElevarDataLayer = w.ElevarDataLayer || [];
        if (s.extra) injectScript(s.extra, { type: "module" });
        break;
      case "segment":
        injectInline(SEGMENT_SNIPPET);
        w.analytics._writeKey = id;
        w.analytics.load(id);
        if (debugOn(s)) w.analytics.debug();
        w.analytics.page();
        break;
      case "clarity":
        injectInline(CLARITY_SNIPPET(id));
        if (!sampled(s)) w.clarity("stop");
        break;
      case "fullstory":
        w._fs_host = "fullstory.com";
        w._fs_script = "edge.fullstory.com/s/fs.js";
        w._fs_org = id;
        w._fs_namespace = "FS";
        w._fs_capture_on_startup = sampled(s);
        injectInline(FULLSTORY_SNIPPET);
        break;
      case "contentsquare": {
        w._uxa = w._uxa || [];
        if (debugOn(s)) document.cookie = "_cs_debug=compressionDisabled; path=/";
        if (!sampled(s)) {
          w._uxa.push(["optout"]);
          markReady("contentsquare");
          break;
        }
        injectScript(`https://t.contentsquare.net/uxa/${encodeURIComponent(id)}.js`, {}, () => markReady("contentsquare"));
        break;
      }
      case "piwikpro": {
        const base = s.extra || PIWIK_URL;
        w._paq = w._paq || [];
        if (uid) w._paq.push(["setUserId", uid]);
        w._paq.push(["trackPageView"], ["enableLinkTracking"], ["setTrackerUrl", `${base}ppms.php`], ["setSiteId", id]);
        injectScript(`${base}ppms.js`);
        break;
      }
      case "heap":
        injectInline(HEAP_SNIPPET);
        w.heap.load(id, { disableSessionReplay: !sampled(s), ...heapAutocaptureConfig(s) });
        break;
      case "insider": {
        w.InsiderQueue = w.InsiderQueue || [];
        injectScript(`https://${s.extra || "your-partner-name"}.api.useinsider.com/ins.js?id=${encodeURIComponent(id)}`, {}, () => markReady("insider"));
        const user = Object.fromEntries(Object.entries(userProps).filter(([k]) => !["email", "phone", "user_id"].includes(k)));
        const insiderUser = {
          ...(userProps.user_id ? { uuid: userProps.user_id } : {}),
          ...(userProps.email ? { email: userProps.email } : {}),
          ...((userProps.phone || userProps.phone_number) ? { phone_number: userProps.phone ?? userProps.phone_number } : {}),
          ...(hasKeys(user) ? { custom: user } : {}),
        };
        if (hasKeys(insiderUser)) w.InsiderQueue.push({ type: "user", value: insiderUser });
        w.InsiderQueue.push({ type: "other_page_view", value: {} });
        w.InsiderQueue.push({ type: "init" });
        break;
      }
      case "klaviyo":
        w.klaviyo = w.klaviyo || [];
        injectScript(`https://static.klaviyo.com/onsite/js/${encodeURIComponent(id)}/klaviyo.js`, {}, () => markReady("klaviyo"));
        break;
      case "clevertap":
        w.clevertap = { event: [], profile: [], account: [], onUserLogin: [], notifications: [], privacy: [] };
        w.clevertap.account.push({ id, ...(s.extra ? { region: s.extra } : {}) });
        injectScript("https://d2r1yp2w7bby2u.cloudfront.net/js/a.js", {}, () => markReady("clevertap"));
        break;
      case "goatcounter":
        injectScript(GOATCOUNTER_SRC, { "data-goatcounter": id }, () => markReady("goatcounter"));
        break;
      case "openpanel":
        w.op = w.op || function (...args: unknown[]) { (w.op.q = w.op.q || []).push(args); };
        w.op("init", { clientId: id, trackScreenViews: false, trackOutgoingLinks: false });
        injectScript(OPENPANEL_SRC, {}, () => markReady("openpanel"));
        break;
      case "onesignal": {
        w.OneSignalDeferred = w.OneSignalDeferred || [];
        w.OneSignalDeferred.push(async (OneSignal: { init: (options: { appId: string }) => Promise<void>; Debug?: { setLogLevel?: (level: unknown) => void; LogLevel?: { Debug?: unknown } } }) => {
          await OneSignal.init({ appId: id });
          if (debugOn(s)) OneSignal.Debug?.setLogLevel?.(OneSignal.Debug.LogLevel?.Debug);
          w.__onesignal = OneSignal;
          markReady("onesignal");
        });
        injectScript(ONESIGNAL_SRC);
        break;
      }
      case "d365":
        injectScript(id, {}, () => markReady("d365"));
        break;
      case "salesforcedatacloud":
        injectScript(id, {}, () => markReady("salesforcedatacloud"));
        break;
      case "salesforcemc":
        injectScript(id, {}, () => markReady("salesforcemc"));
        break;
      case "abtasty": {
        if (simulatedOn(s)) { markReady("abtasty"); break; }
        const readyHandler = () => {
          if (typeof w.abtasty?.send === "function") markReady("abtasty");
        };
        window.addEventListener("abtasty_trackingInitialized", readyHandler, { once: true });
        injectScript(`https://try.abtasty.com/${encodeURIComponent(id)}.js`, {}, readyHandler);
        break;
      }
      case "statsig":
        if (simulatedOn(s)) { markReady("statsig"); break; }
        void getStatsigClient(s, statsigUserId)
          .then(() => markReady("statsig"))
          .catch((err: unknown) => {
            console.warn("analytics init failed for statsig", err);
            markReady("statsig");
          });
        break;
      case "bingads":
        w.uetq = w.uetq || [];
        injectScript("https://bat.bing.com/bat.js", {}, () => {
          if (typeof w.UET !== "function") {
            console.warn("Microsoft UET script loaded without its UET constructor");
            return;
          }
          w.uetq = new w.UET({ ti: id, enableAutoSpaTracking: false });
          w.uetq.push("pageLoad");
          markReady("bingads");
        });
        break;
      case "xpixel": {
        injectInline(X_SNIPPET);
        const x = matchAllowed(s) ? xUser(matchSource()) : {};
        // Manual matching off (toggle off or consent withheld): also stop the
        // pixel's automatic form-field matching, or identifiers would leak.
        if (!matchAllowed(s)) w.twq("set", "autoAdvancedMatching", "false", id);
        w.twq("config", id, hasKeys(x) ? x : undefined);
        w.twq("event", "tw-pageview");
        break;
      }
      case "snappixel": {
        injectInline(SNAP_PIXEL_SNIPPET);
        const snapUser = matchAllowed(s) ? buildSnapUser(matchSource()) : {};
        if (hasKeys(snapUser)) w.snaptr("init", id, snapUser);
        else w.snaptr("init", id);
        w.snaptr("track", "PAGE_VIEW");
        markReady("snappixel");
        break;
      }
      case "pinterest": {
        injectInline(PINTEREST_SNIPPET);
        const pin = matchAllowed(s) ? pinUser(matchSource()) : {};
        if (hasKeys(pin)) w.pintrk("load", id, pin);
        else w.pintrk("load", id);
        w.pintrk("track", "pagevisit", {});
        markReady("pinterest");
        break;
      }
      case "reddit": {
        injectInline(REDDIT_SNIPPET);
        const rd = matchAllowed(s) ? redditUser(matchSource()) : {};
        if (hasKeys(rd)) w.rdt("init", id, rd);
        else w.rdt("init", id);
        w.rdt("track", "PageVisit");
        markReady("reddit");
        break;
      }
      case "spotify":
        w.spdt = w.spdt || function (...args: unknown[]) {
          (w.spdt.q = w.spdt.q || []).push(args);
        };
        injectScript("https://pixel.byspotify.com/ping.min.js", {}, () => {
          w.spdt("conf", { key: id });
          w.spdt("consent", "granted");
          markReady("spotify");
        });
        break;
      case "linkedin":
        w._linkedin_partner_id = id;
        w._linkedin_data_partner_ids = w._linkedin_data_partner_ids || [];
        w._linkedin_data_partner_ids.push(id);
        injectInline(LINKEDIN_LOADER);
        break;
      case "countly":
        injectScript(COUNTLY_SRC, {}, () => {
          w.Countly.init({ app_key: id, url: (s.extra || "https://try.count.ly").replace(/\/+$/, "") });
          w.Countly.track_sessions?.();
          markReady("countly");
        });
        break;
      case "pug":
        injectInline(PUG_SNIPPET);
        w.pug?.init(id, { apiKey: s.extra, autoCapture: false, trackingConsent: "granted" });
        markReady("pug");
        break;
      case "launchdarkly":
        if (simulatedOn(s)) { markReady("launchdarkly"); break; }
        injectScript(LD_SRC, {}, () => {
          try {
            const client = w.LDClient.initialize(id, uid ? { key: uid } : { key: "anonymous-visitor", anonymous: true });
            w.__launchdarkly = client;
            client.on("ready", () => markReady("launchdarkly"));
            client.on("error", (err: unknown) => {
              console.warn("analytics init failed for launchdarkly", err);
              markReady("launchdarkly");
            });
          } catch (err) {
            console.warn("analytics init failed for launchdarkly", err);
            markReady("launchdarkly");
          }
        });
        break;
      case "optimizely": {
        if (simulatedOn(s)) { markReady("optimizely"); break; }
        w.optimizely = w.optimizely || [];
        injectScript(`https://cdn.optimizely.com/js/${encodeURIComponent(id)}.js`, {}, () => {
          w.optimizely.push(["activateExperiment", "hero_cta_v1", uid || "anonymous-visitor"]);
          markReady("optimizely");
        });
        break;
      }
      case "adobetarget":
        if (simulatedOn(s)) { markReady("adobetarget"); break; }
        injectScript(id, {}, () => markReady("adobetarget"));
        break;
    }
  } catch (err) {
    console.warn(`analytics init failed for ${s.platform}`, err);
  }
}

/** Each platform's own user-profile method. */
function identifyFor(s: PlatformSetting): Built | null {
  if (serverMode(s)) return null; // no SDK: user_id/distinct_id ride along on each relayed event instead
  const user = userProps;
  if (!hasKeys(user)) return null;
  const uid = user.user_id as string | undefined;
  switch (s.platform) {
    case "googleads":
      return null;
    case "ga4":
      return {
        code: `gtag('set', 'user_properties', ${j(user)});${uid ? `\ngtag('config', '${s.analytics_id}', { user_id: '${uid}' });` : ""}`,
        run: () => undefined, // applied before config so it rides on the page_view hit
        tests: [param("en", "page_view"), param("tid", s.analytics_id)],
        note: "User properties ride along on the page_view hit (up.* parameters).",
      };
    case "gtm": {
      const obj = { event: "user_properties", user_properties: user };
      return { code: call("dataLayer.push", obj), run: () => w.dataLayer.push(obj), tests: null, note: "dataLayer only: map it to a GA4 user-property in your container." };
    }
    case "mixpanel": {
      const grp = parseGroupSpec(s.extra);
      const peopleUser = grp ? { ...user, [grp.key]: grp.id } : user;
      const grpProps = grp ? demoGroupProps() : null;
      return {
        code: `${uid ? `mixpanel.identify('${uid}');\n` : ""}${call("mixpanel.people.set", peopleUser)}${grp && grpProps ? `\nmixpanel.set_group(${q(grp.key)}, ${q(grp.id)});\nmixpanel.get_group(${q(grp.key)}, ${q(grp.id)}).set(${JSON.stringify(grpProps)});` : ""}`,
        run: () => {
          if (uid) w.mixpanel.identify(uid);
          w.mixpanel.people.set(peopleUser);
          if (grp && grpProps) {
            w.mixpanel.set_group(grp.key, grp.id);
            w.mixpanel.get_group(grp.key, grp.id).set(grpProps);
          }
        },
        tests: [word("$set")],
      };
    }
    case "amplitude": {
      const grp = parseGroupSpec(s.extra);
      const grpProps = grp ? demoGroupProps() : null;
      return {
        code: `${uid ? `amplitude.setUserId('${uid}');\n` : ""}const identify = new amplitude.Identify();\n${Object.entries(user).map(([k, v]) => `identify.set('${k}', ${JSON.stringify(v)});`).join("\n")}\namplitude.identify(identify);${grp && grpProps ? `\namplitude.setGroup(${q(grp.key)}, ${q(grp.id)});\nconst groupIdentify = new amplitude.Identify();\n${Object.entries(grpProps).map(([k, v]) => `groupIdentify.set(${q(k)}, ${JSON.stringify(v)});`).join("\n")}\namplitude.groupIdentify(${q(grp.key)}, ${q(grp.id)}, groupIdentify);` : ""}`,
        run: () =>
          whenReady("amplitude", () => {
            const a = w.amplitude;
            if (uid) a.setUserId(uid);
            const ident = new a.Identify();
            Object.entries(user).forEach(([k, v]) => ident.set(k, v));
            a.identify(ident);
            if (grp && grpProps) {
              a.setGroup(grp.key, grp.id);
              const gIdent = new a.Identify();
              Object.entries(grpProps).forEach(([k, v]) => gIdent.set(k, v));
              a.groupIdentify(grp.key, grp.id, gIdent);
            }
          }),
        tests: [word("$identify")],
      };
    }
    case "posthog": {
      const grp = parsePosthogExtra(s.extra).group;
      const grpProps = grp ? demoGroupProps() : null;
      return {
        code: `${uid ? call("posthog.identify", uid, user) : call("posthog.setPersonProperties", user)}${grp && grpProps ? `\n${call("posthog.group", grp.key, grp.id, grpProps)}` : ""}`,
        run: () => {
          if (uid) w.posthog.identify(uid, user);
          else w.posthog.setPersonProperties(user);
          if (grp && grpProps) w.posthog.group(grp.key, grp.id, grpProps);
        },
        tests: uid ? [/\$identify|\$set/] : [word("$set")],
      };
    }
    case "umami":
      return {
        code: call("umami.identify", user),
        run: () => whenReady("umami", () => typeof w.umami?.identify === "function" && w.umami.identify(user)),
        tests: [/"type":\s*"identify"/],
      };
    case "fbpixel": {
      if (!matchAllowed(s)) {
        return {
          code: `fbq('set', 'autoConfig', false, '${s.analytics_id}');\nfbq('init', '${s.analytics_id}');`,
          run: () => undefined, // passed to fbq('init') when the pixel loaded
          tests: [param("ev", "PageView")],
          note: s.user_data_enabled
            ? "Advanced-matching identifiers withheld until advertising consent is granted: init sent without user data."
            : "Advanced matching is off for Meta in Config: init sent without user data.",
        };
      }
      const src = matchSource();
      const skipped = unmapped(src, FB_KEYS);
      return {
        code: `fbq('set', 'autoConfig', false, '${s.analytics_id}');\nfbq('init', '${s.analytics_id}');${skipped.length ? `\n// not an advanced-matching key, skipped: ${skipped.join(", ")}` : ""}`,
        run: () => undefined, // passed to fbq('init') when the pixel loaded
        tests: [param("ev", "PageView")],
        note: "Init sends no user data: Meta locks the profile at init, so external_id plus checkout email, phone, and address go in one init update from checkout on (hashed by the Meta Pixel in-browser; plain values in checkout code are for readability).",
      };
    }
    case "tiktok": {
      if (!matchAllowed(s)) {
        return {
          code: s.user_data_enabled
            ? "// Advanced-matching identifiers withheld until advertising consent is granted: no ttq.identify call."
            : "// Advanced matching is off for TikTok in Config: no ttq.identify call.",
          run: () => undefined,
          tests: null,
        };
      }
      const src = matchSource();
      const mapped = ttUser(src);
      const skipped = unmapped(src, TT_KEYS);
      return {
        code: `${call("ttq.identify", mapped)}${skipped.length ? `\n// not a TikTok identify key, skipped: ${skipped.join(", ")}` : ""}`,
        run: () => w.ttq.identify(mapped),
        tests: null,
        note: "TikTok attaches identity to the next event request: no separate call.",
      };
    }
    case "piwikpro": {
      const skipped = Object.keys(user).filter((k) => k !== "user_id");
      return {
        code: `${uid ? `_paq.push(['setUserId', '${uid}']);\n` : ""}${skipped.length ? `// Not sent to Piwik PRO: ${skipped.join(", ")}. Piwik PRO takes extra traits only via custom dimensions configured in its admin, which this demo does not set up.` : !uid ? "// No user ID set: Piwik PRO visitor stays anonymous." : ""}`,
        run: () => undefined, // set before the first trackPageView
        tests: uid ? [param("uid", uid)] : null,
        note: "Piwik PRO's visitor profile is keyed by setUserId; it rides on the first page-view hit.",
      };
    }
    case "heap":
      return {
        code: `${uid ? `heap.identify('${uid}');\n` : ""}${call("heap.addUserProperties", user)}`,
        run: () => {
          if (uid) w.heap?.identify(uid);
          w.heap?.addUserProperties(user);
        },
        tests: [],
      };
    case "insider":
      return null;
    case "klaviyo": {
      const email = user.email;
      const phone = user.phone_number ?? user.phone;
      if (!email && !phone) return null;
      const profile = { ...user, ...(phone ? { phone_number: phone } : {}) };
      return {
        code: call("klaviyo.identify", profile),
        run: () => whenReady("klaviyo", () => w.klaviyo?.identify(profile)),
        tests: [/client\/profiles|identify/i],
        note: "Klaviyo identify requires an email or phone number.",
      };
    }
    case "clevertap": {
      const profile = Object.fromEntries(Object.entries(user).map(([k, v]) => [k === "user_id" ? "Identity" : k === "email" ? "Email" : k === "phone" || k === "phone_number" ? "Phone" : k, v]));
      const queue = user.user_id ? "onUserLogin" : "profile";
      return {
        code: `clevertap.${queue}.push({ Site: ${JSON.stringify(profile)} });`,
        run: () => whenReady("clevertap", () => w.clevertap?.[queue]?.push({ Site: profile })),
        tests: [],
        note: "CleverTap queues the profile update until the SDK is ready.",
      };
    }
    case "openpanel":
      return {
        code: uid ? call("op", "identify", { profileId: uid, properties: user }) : call("op", "setGlobalProperties", user),
        run: () => whenReady("openpanel", () => uid ? w.op?.("identify", { profileId: uid, properties: user }) : w.op?.("setGlobalProperties", user)),
        tests: [],
      };
    case "onesignal": {
      const tags = Object.fromEntries(Object.entries(user).filter(([key]) => key !== "user_id").map(([key, value]) => [key, String(value)]));
      return {
        code: `OneSignalDeferred.push(async function(OneSignal) {\n  ${uid ? `await OneSignal.login('${uid}');` : "// Set a stable user ID before tracking OneSignal Custom Events."}${hasKeys(tags) ? `\n  OneSignal.User.addTags(${JSON.stringify(tags)});` : ""}\n});`,
        run: () => whenReady("onesignal", () => {
          if (uid) w.__onesignal?.login(uid);
          if (hasKeys(tags)) w.__onesignal?.User?.addTags(tags);
        }),
        tests: [],
      };
    }
    case "goatcounter":
    case "d365":
    case "salesforcedatacloud":
    case "salesforcemc":
    case "abtasty":
    case "statsig":
    case "bingads":
    case "spotify":
    case "adobetarget":
    case "optimizely":
    case "matomo_tag_manager":
      return null;
    case "countly": {
      const details: Params = {
        ...(uid ? { username: uid } : {}),
        ...(user.email ? { email: user.email } : {}),
        ...(user.name ? { name: user.name } : {}),
        custom: user,
      };
      return {
        code: call("Countly.user_details", details),
        run: () => whenReady("countly", () => w.Countly?.user_details?.(details)),
        tests: [],
        note: "Countly uploads the profile with its next batched request.",
      };
    }
    case "pug": {
      if (!uid) return null;
      return {
        code: call("pug.identify", uid, user),
        run: () => whenReady("pug", () => w.pug?.identify?.(uid, user)),
        tests: [],
        note: "Pug identify merges the anonymous profile; it is uploaded with the next batched request.",
      };
    }
    case "launchdarkly": {
      if (!uid) return null;
      const ctx = { key: uid, ...user };
      return {
        code: call("ldClient.identify", ctx),
        run: () => whenReady("launchdarkly", () => w.__launchdarkly?.identify?.(ctx)),
        tests: [],
        note: "LaunchDarkly context is sent with the next event/stream update.",
      };
    }
    case "linkedin":
      return { code: "// LinkedIn Insight Tag has no user-properties API.", run: () => undefined, tests: null };
    case "snappixel": {
      const snapUser = matchAllowed(s) ? buildSnapUser(matchSource()) : {};
      if (hasKeys(snapUser)) {
        return {
          code: `snaptr("init", '${s.analytics_id}', ${j(snapUser)});`,
          run: () => undefined, // applied to snaptr init when the pixel loaded
          tests: null,
          note: "Snap advanced matching rides on snaptr init (applied at load): there is no separate identify call.",
        };
      }
      return {
        code: s.user_data_enabled
          ? "// Snap advanced-matching identifiers withheld until advertising consent is granted: plain snaptr init, no user data."
          : "// Advanced matching is off for Snap in Config: plain snaptr init, no user data.",
        run: () => undefined,
        tests: null,
      };
    }
    case "openai": {
      const oaiUser = matchAllowed(s) ? buildOpenAIUser(matchSource()) : {};
      if (hasKeys(oaiUser)) {
        return {
          code: `oaiq('init', { pixelId: '${s.analytics_id}', user: ${j(oaiUser)} });`,
          run: () => w.oaiq?.("init", { pixelId: s.analytics_id, user: oaiUser }),
          tests: null,
          note: "Manual advanced matching: identifiers are SHA-256 hashed into the init user object (request-scoped). Automatic advanced matching may also detect customer data on the page.",
        };
      }
      return {
        code: "// OpenAI pixel: automatic advanced matching hashes customer data in the browser: no user-properties call.",
        run: () => undefined,
        tests: null,
        note: s.user_data_enabled
          ? "Manual advanced-matching identifiers withheld until advertising consent is granted: only automatic matching (if enabled in Ads Manager) applies."
          : "Manual advanced matching is off for OpenAI in Config: only automatic matching (if enabled in Ads Manager) applies.",
      };
    }
    case "xpixel": {
      const x = matchAllowed(s) ? xUser(matchSource()) : {};
      if (hasKeys(x)) {
        return {
          code: `twq('config', '${s.analytics_id}', ${j(x)});`,
          run: () => undefined, // applied to twq config when the pixel loaded
          tests: null,
          note: "X advanced matching rides on twq config (applied at load): the X Pixel SHA-256 hashes the identifiers in-browser and attaches them to every event.",
        };
      }
      return {
        code: s.user_data_enabled
          ? "// X advanced-matching identifiers withheld until advertising consent is granted: twq config sent without user data, automatic advanced matching disabled."
          : "// Advanced matching is off for X in Config: twq config sent without user data, automatic advanced matching disabled.",
        run: () => undefined,
        tests: null,
      };
    }
    case "pinterest": {
      const pin = matchAllowed(s) ? pinUser(matchSource()) : {};
      if (hasKeys(pin)) {
        return {
          code: `pintrk('load', '${s.analytics_id}', ${j(pin)});`,
          run: () => undefined, // applied to pintrk load when the tag loaded
          tests: null,
          note: "Pinterest advanced matching rides on pintrk load partner data (applied at load): the tag hashes the identifiers in-browser and attaches them to every event.",
        };
      }
      return {
        code: s.user_data_enabled
          ? "// Pinterest advanced-matching identifiers withheld until advertising consent is granted: plain pintrk load, no user data."
          : "// Advanced matching is off for Pinterest in Config: plain pintrk load, no user data.",
        run: () => undefined,
        tests: null,
      };
    }
    case "reddit": {
      const rd = matchAllowed(s) ? redditUser(matchSource()) : {};
      if (hasKeys(rd)) {
        return {
          code: `rdt('init', '${s.analytics_id}', ${j(rd)});`,
          run: () => undefined, // applied to rdt init when the pixel loaded
          tests: null,
          note: "Reddit advanced matching rides on rdt init (applied at load): the pixel normalizes and SHA-256 hashes the identifiers in-browser.",
        };
      }
      return {
        code: s.user_data_enabled
          ? "// Reddit advanced-matching identifiers withheld until advertising consent is granted: plain rdt init, no user data."
          : "// Advanced matching is off for Reddit in Config: plain rdt init, no user data.",
        run: () => undefined,
        tests: null,
      };
    }
    case "snowplow":
      return {
        code: `${uid ? `snowplow('setUserId', '${uid}');\n` : ""}// other attributes need a custom context entity (Iglu schema): ${Object.keys(user).filter((k) => k !== "user_id").join(", ") || "none"}`,
        run: () => undefined, // setUserId applied at tracker creation
        tests: uid ? [/"uid":\s*"/] : null,
        note: "uid rides on the next Snowplow event.",
      };
    case "tealium": {
      const obj = { tealium_event: "user_properties", ...user };
      return { code: `// utag_data seeded at load, then\n${call("utag.link", obj)}`, run: () => whenReady("tealium", () => w.utag?.link(obj)), tests: [] };
    }
    case "treasuredata":
      return { code: call("td.set", "$global", user), run: () => w.td?.set("$global", user), tests: null, note: "td.set('$global') attaches these properties to every following record." };
    case "elevar": {
      const obj = { event: "dl_user_data", user_properties: { customer_id: uid, ...user } };
      return { code: call("ElevarDataLayer.push", obj), run: () => w.ElevarDataLayer.push(obj), tests: null, note: "dataLayer push: Elevar forwards it server-side to your destinations." };
    }
    case "segment": {
      const grp = parseGroupSpec(s.extra);
      const grpProps = grp ? demoGroupProps() : null;
      return {
        code: `${call("analytics.identify", uid ?? null, user)}${grp && grpProps ? `\n${call("analytics.group", grp.id, grpProps)}` : ""}`,
        run: () => {
          w.analytics.identify(uid ?? null, user);
          if (grp && grpProps) w.analytics.group(grp.id, grpProps);
        },
        tests: [/"type":\s*"identify"/],
      };
    }
    case "clarity": {
      const tags = Object.entries(user).filter(([k]) => k !== "user_id");
      return {
        code: `${uid ? `clarity('identify', '${uid}');\n` : ""}${tags.map(([k, v]) => `clarity('set', '${k}', ${JSON.stringify(String(v))});`).join("\n")}`,
        run: () => {
          if (uid) w.clarity("identify", uid);
          tags.forEach(([k, v]) => w.clarity("set", k, String(v)));
        },
        tests: [],
        note: "Clarity custom tags/identity are uploaded with its next compressed batch.",
      };
    }
    case "fullstory": {
      const props = Object.fromEntries(Object.entries(user).filter(([k]) => k !== "user_id"));
      return {
        code: uid ? call("FS", "setIdentity", { uid, properties: props }) : call("FS", "setProperties", { type: "user", properties: props }),
        run: () => (uid ? w.FS("setIdentity", { uid, properties: props }) : w.FS("setProperties", { type: "user", properties: props })),
        tests: [],
      };
    }
    case "contentsquare": {
      const props = Object.fromEntries(Object.entries(user).filter(([k]) => k !== "user_id"));
      return {
        code: `${uid ? `${call("window._uxa.push", ["identify", uid])}\n` : ""}${hasKeys(props) ? call("window._uxa.push", ["addUserProperties", props]) : "// no user properties beyond user_id"}`,
        run: () => {
          w._uxa = w._uxa || [];
          if (uid) w._uxa.push(["identify", uid]);
          if (hasKeys(props)) w._uxa.push(["addUserProperties", props]);
        },
        tests: [],
        note: "Contentsquare uploads identity/properties with its next batched request.",
      };
    }
    case "matomo": {
      const skipped = Object.keys(user).filter((k) => k !== "user_id");
      return {
        code: `${uid ? `_paq.push(['setUserId', '${uid}']);\n` : ""}${skipped.length ? `// Not sent to Matomo: ${skipped.join(", ")}. Matomo takes extra traits only via Custom Dimensions configured per site, which this demo does not set up.` : !uid ? "// No user ID set: Matomo visitor stays anonymous." : ""}`,
        run: () => undefined, // set before the first trackPageView
        tests: uid ? [param("uid", uid)] : null,
        note: "Matomo's user profile is setUserId; it rides on the first page-view hit.",
      };
    }
    case "simpleanalytics":
      return { code: "// Simple Analytics is privacy-first: no user profiles or identify call.", run: () => undefined, tests: null };
    case "plausible":
      return { code: "// Plausible stores no user profiles: send attributes as event props instead.", run: () => undefined, tests: null };
    case "rybbit":
      return {
        code: uid ? call("rybbit.identify", uid, user) : "// Rybbit identify needs a user_id key",
        run: () => uid && whenReady("rybbit", () => typeof w.rybbit?.identify === "function" && w.rybbit.identify(uid, user)),
        tests: uid ? [] : null,
      };
    case "adobe":
    case "adobecja":
    case "adobejourneyoptimizer": {
      const ident = uid ? { identityMap: { CRMID: [{ id: uid, authenticatedState: "authenticated", primary: true }] } } : {};
      return {
        code: `// Adobe Web SDK: identity travels in xdm.identityMap; profile attributes in data\n${call("alloy", "sendEvent", { xdm: { eventType: "aura.userProfile", ...ident }, data: { profile: user } })}`,
        run: () => w.alloy?.("sendEvent", { xdm: { eventType: "aura.userProfile", ...ident }, data: { profile: user } }).catch(() => undefined),
        tests: [word("aura.userProfile")],
      };
    }
    case "adobelaunch":
      return { code: "// Adobe Experience Platform Tags forwards data-layer variables to tags; it has no user-profile API.", run: () => undefined, tests: null };
    case "fathom":
      return { code: "// Fathom is cookieless and has no user-profile or identify API.", run: () => undefined, tests: null };
    case "piano": {
      const props = Object.fromEntries(Object.entries(user).filter(([k]) => k !== "user_id"));
      return {
        code: `${uid ? `pa.setProperty('user_id', '${uid}', { persistent: true });\n` : ""}${hasKeys(props) ? call("pa.setProperties", props, { persistent: true }) : ""}`,
        run: () => whenReady("piano", () => {
          if (uid) w.pa?.setProperty?.("user_id", uid, { persistent: true });
          if (hasKeys(props)) w.pa?.setProperties?.(props, { persistent: true });
        }),
        tests: null,
        note: "Piano keeps these properties on subsequent events; user_id links the visitor to your CRM ID.",
      };
    }
    case "braze": {
      const lines = Object.entries(user).filter(([k]) => k !== "user_id");
      return {
        code: `${uid ? `braze.changeUser('${uid}');\n` : ""}${lines.map(([k, v]) => (k === "city" ? `braze.getUser().setHomeCity(${JSON.stringify(v)});` : `braze.getUser().setCustomUserAttribute('${k}', ${JSON.stringify(v)});`)).join("\n")}\nbraze.requestImmediateDataFlush();`,
        run: () =>
          whenReady("braze", () => {
            if (uid) w.braze.changeUser(uid);
            const u = w.braze.getUser();
            lines.forEach(([k, v]) => (k === "city" ? u.setHomeCity(v) : u.setCustomUserAttribute(k, v)));
            w.braze.requestImmediateDataFlush();
          }),
        tests: [],
      };
    }
    case "moengage": {
      const lines = Object.entries(user).filter(([k]) => k !== "user_id");
      return {
        code: `${uid ? `Moengage.add_unique_user_id('${uid}');\n` : ""}${lines.map(([k, v]) => `Moengage.add_user_attribute('${k}', ${JSON.stringify(v)});`).join("\n")}`,
        run: () =>
          whenReady("moengage", () => {
            if (uid) w.Moengage.add_unique_user_id(uid);
            lines.forEach(([k, v]) => w.Moengage.add_user_attribute(k, v));
          }),
        tests: [],
      };
    }
  }
}

// ---------- event mapping ----------
const FB_STANDARD: Record<string, string> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  add_payment_info: "AddPaymentInfo",
  purchase: "Purchase",
};
const TIKTOK_STANDARD: Record<string, string> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  add_payment_info: "AddPaymentInfo",
  purchase: "Purchase", // TikTok now maps legacy CompletePayment → Purchase itself
};
const GA_ECOM_KEYS = ["currency", "value", "transaction_id", "tax", "shipping", "coupon", "item_list_id", "item_list_name", "payment_type", "shipping_tier"];

const PIANO_PRODUCT_EVENTS: Record<string, string> = {
  view_item_list: "product.display",
  view_item: "product.page_display",
  add_to_cart: "product.add_to_cart",
};
const PIANO_CART_EVENTS: Record<string, string> = {
  begin_checkout: "cart.creation",
  add_shipping_info: "cart.delivery",
  add_payment_info: "cart.payment",
};

let pianoCartId = "";
/** Piano requires cart_id on product and cart events; the demo cart has no server-side ID. */
function pianoCart(): string {
  if (!pianoCartId) pianoCartId = `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return pianoCartId;
}

/** Translate the demo funnel into Piano Analytics' standard event/property model. */
function pianoEvents(name: string, params: Params): { name: string; data: Params }[] {
  const { items, rest } = splitItems(params);
  const flat = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null && typeof v !== "object"));
  const quantity = items.reduce((count, item) => count + item.quantity, 0);
  if (name === "page_view") {
    return [{ name: "page.display", data: { page: String(rest.page_path ?? window.location.pathname) } }];
  }
  const productEvent = PIANO_PRODUCT_EVENTS[name];
  if (productEvent) {
    return items.length
      ? items.map((item) => ({
          name: productEvent,
          data: {
            cart_id: String(rest.transaction_id ?? pianoCart()),
            product_id: item.item_id,
            product: item.item_name,
            product_pricetaxincluded: item.price,
            product_quantity: item.quantity,
          },
        }))
      : [{ name: productEvent, data: { cart_id: String(rest.transaction_id ?? pianoCart()), product_id: String(rest.item_id ?? "unknown") } }];
  }
  const cartEvent = PIANO_CART_EVENTS[name];
  if (cartEvent) {
    return [{
      name: cartEvent,
      data: {
        cart_id: String(rest.transaction_id ?? pianoCart()),
        ...(rest.currency ? { cart_currency: String(rest.currency) } : {}),
        ...(rest.value !== undefined ? { cart_turnovertaxincluded: Number(rest.value) } : {}),
        cart_quantity: quantity,
        cart_nbdistinctproduct: items.length,
      },
    }];
  }
  if (name === "purchase") {
    const transactionId = String(rest.transaction_id ?? "");
    const order: Params = {
      transaction_id: transactionId,
      cart_id: transactionId,
      ...(rest.currency ? { cart_currency: String(rest.currency) } : {}),
      cart_turnovertaxincluded: Number(rest.value ?? 0),
      cart_quantity: quantity,
      cart_nbdistinctproduct: items.length,
      ...(rest.shipping !== undefined ? { shipping_costtaxincluded: Number(rest.shipping) } : {}),
    };
    return [
      { name: "transaction.confirmation", data: order },
      ...items.map((item) => ({
        name: "product.purchased",
        data: {
          cart_id: transactionId,
          transaction_id: transactionId,
          product_id: item.item_id,
          product: item.item_name,
          product_pricetaxincluded: item.price,
          product_quantity: item.quantity,
        },
      })),
    ];
  }
  return [{ name, data: flat }];
}


function splitItems(params: Params) {
  const { items, ...rest } = params as Params & { items?: Item[] };
  return { items: items ?? [], rest };
}

function attachableUserData(s: PlatformSetting, userData?: UserDataObject): UserDataObject | undefined {
  return s.user_data_enabled && userData && userDataAllowed(s.platform, consent, requireConsent) ? userData : undefined;
}

/** Publish checkout shipping as the active Enhanced Conversions identity:
 *  records it in-memory for GA4/Ads attach fallbacks and pushes the persistent
 *  { user_data } GTM variable to the dataLayer (no Config toggle, no storage
 *  copy: gated solely by the GTM consent pair). Cart calls this on mount
 *  (before begin_checkout fires) and on shipping/purchase refreshes, so EC is
 *  active from checkout entry onward on every Google platform. */
export function stashEcUserDataForGtm(source: UserDataSource): void {
  const userData = buildUserData(source);
  if (!userData) return;
  // Recorded regardless of platform/consent: per-platform attach gates decide
  // at dispatch time whether GA4/Ads may use it (GTM push below is stricter).
  activeUserData = userData;
  const s = settings.find((x) => x.platform === "gtm");
  if (!s || !userDataAllowed("gtm", consent, requireConsent)) return;
  gtmEcUserData = userData;
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push({ user_data: userData });
}

function build(s: PlatformSetting, name: string, params: Params, userData?: UserDataObject): Built {
  switch (s.platform) {
    case "googleads": {
      if (name !== "purchase") {
        return {
          code: `// Google Ads is configured for Purchase conversions only; '${name}' is not sent as a conversion.`,
          run: () => undefined,
          tests: null,
        };
      }
      const { rest } = splitItems(params);
      // Conversion fired only on purchase; explicit per-event user_data wins,
      // else the published checkout identity (attachableUserData re-checks
      // the Ads toggle + ad_user_data consent).
      const adsUserData = attachableUserData(s, userData ?? activeUserData);
      const conversion = {
        send_to: `${s.analytics_id}/${s.extra}`,
        ...(debugOn(s) ? { debug_mode: true } : {}),
        ...(adsUserData ? { user_data: adsUserData } : {}),
        ...(rest.value !== undefined ? { value: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: rest.currency } : {}),
        ...(rest.transaction_id ? { transaction_id: rest.transaction_id } : {}),
      };
      return {
        code: call("gtag", "event", "conversion", conversion),
        run: () => w.gtag?.("event", "conversion", conversion),
        tests: [param("label", s.extra ?? "")],
        ecAttached: !!adsUserData,
      };
    }
    case "ga4": {
      // Event-level debug_mode as well as the config one: config debug_mode alone arrives
      // as ep.debug_mode=true on /g/collect (there is no _dbg param on GA4 hits; _dbg=1
      // only appears on Google Ads hits). Per-event makes it robust to config ordering.
      // EC attaches on every event while active: explicit per-event user_data
      // (purchase) wins, else the published checkout identity.
      // attachableUserData re-checks the GA4 toggle + analytics consent.
      const gaUserData = attachableUserData(s, name === "purchase" && userData ? userData : activeUserData);
      const withUserData = gaUserData ? { ...params, user_data: gaUserData } : params;
      const gaParams = debugOn(s) ? { ...withUserData, debug_mode: true } : withUserData;
      return { code: call("gtag", "event", name, gaParams), run: () => w.gtag?.("event", name, gaParams), tests: [param("en", name), param("tid", s.analytics_id)], ecAttached: !!gaUserData };
    }
    case "gtm": {
      const { items, rest } = splitItems(params);
      const custom = Object.fromEntries(Object.entries(rest).filter(([k]) => !GA_ECOM_KEYS.includes(k)));
      const ecommerce = Object.fromEntries(Object.entries(rest).filter(([k]) => GA_ECOM_KEYS.includes(k)));
      // Enhanced conversions via GTM: the demo has no Google tag of its own
      // here and NO Config toggle: consented user_data is handed to the
      // container as a persistent { user_data } dataLayer variable (published
      // since checkout entry, refreshed on purchase) plus the purchase-event
      // field, for its GA4/Ads tags to send as User-Provided Data on ANY event
      // they fire from checkout entry onward. Consent-gated only. EC counts
      // as attached on every event while that variable is published, so the
      // badge lights whenever the container's hit carries (or misses) `em`.
      const gtmAllowed = userDataAllowed("gtm", consent, requireConsent);
      const purchaseUserData = name === "purchase" && userData && gtmAllowed ? userData : undefined;
      const gtmActiveUserData = purchaseUserData ?? (gtmAllowed ? gtmEcUserData : undefined);
      const obj = { event: name, ...custom, ecommerce: { ...ecommerce, items }, ...(purchaseUserData ? { user_data: purchaseUserData } : {}) };
      const codeLines = [
        ...(purchaseUserData ? [call("dataLayer.push", { user_data: purchaseUserData })] : []),
        "dataLayer.push({ ecommerce: null });",
        call("dataLayer.push", obj),
      ];
      return {
        code: codeLines.join("\n"),
        run: () => {
          w.dataLayer = w.dataLayer || [];
          if (purchaseUserData) {
            gtmEcUserData = purchaseUserData;
            activeUserData = purchaseUserData;
            w.dataLayer.push({ user_data: purchaseUserData });
          }
          w.dataLayer.push({ ecommerce: null });
          w.dataLayer.push(obj);
        },
        tests: [param("en", name)],
        ecAttached: !!gtmActiveUserData,
        note: purchaseUserData
          ? "Enhanced conversions: user_data available as persistent {{user_data}} since checkout entry (refreshed on this purchase event): map it as User-Provided Data in your container's GA4 / Google Ads tags. A network hit only appears if a tag in your GTM container fires on this event."
          : gtmActiveUserData
            ? "Enhanced conversions active: {{user_data}} is published for container tags firing on this event: the badge turns green when their hit carries `em`, amber when it lands without."
            : "A network hit only appears if a tag in your GTM container fires on this event.",
      };
    }
    case "mixpanel":
      return { code: call("mixpanel.track", name, params), run: () => w.mixpanel?.track(name, params), tests: [word(name)] };
    case "amplitude":
      return { code: call("amplitude.track", name, params), run: () => whenReady("amplitude", () => w.amplitude?.track(name, params)), tests: [word(name)] };
    case "posthog":
      return { code: call("posthog.capture", name, params), run: () => w.posthog?.capture(name, params), tests: [word(name)] };
    case "umami": {
      const umamiData: Params = { ...params };
      // Umami Revenue requires `revenue` + `currency` in event data.
      if (umamiData.revenue === undefined && umamiData.value !== undefined && umamiData.value !== "") {
        const rev = Number(umamiData.value);
        if (Number.isFinite(rev)) umamiData.revenue = rev;
      }
      if (typeof umamiData.currency === "string") umamiData.currency = umamiData.currency.toUpperCase();
      return { code: call("umami.track", name, umamiData), run: () => whenReady("umami", () => w.umami?.track(name, umamiData)), tests: [word(name)] };
    }
    case "fbpixel": {
      const { items, rest } = splitItems(params);
      const testCode = browserMetaTestCode(s);
      // Advanced matching timing: init is plain (the pixel locks its user
      // profile at init; a repeat init after user data is ignored, verified
      // live). Checkout contact data exists only from checkout entry on, so
      // from then on external_id (known at load) plus the checkout contact
      // data go in ONE init update before the track call (explicit purchase
      // wins, else the published checkout identity), toggle + consent gated
      // like GA4 EC. Attachable is what unlocks the update: pre-checkout
      // events send no user data at all.
      const checkoutUd = attachableUserData(s, name === "purchase" && userData ? userData : activeUserData);
      const checkoutFb = checkoutUd ? { ...fbInitUser(matchSource()), ...fbCheckoutUser(checkoutUd) } : {};
      const fb = {
        ...rest,
        ...(testCode ? { test_event_code: testCode } : {}),
        content_type: "product",
        content_ids: items.map((i) => i.item_id),
        contents: items.map((i) => ({ id: i.item_id, quantity: i.quantity, item_price: i.price })),
        num_items: items.reduce((n, i) => n + i.quantity, 0),
      };
      const std = FB_STANDARD[name];
      const method = std ? "track" : "trackCustom";
      const evt = std ?? pascal(name);
      const amAttached = hasKeys(checkoutFb);
      return {
        code: `${amAttached ? `${call("fbq", "init", s.analytics_id, checkoutFb)}\n` : ""}${call("fbq", method, evt, fb)}`,
        run: () => {
          if (amAttached) w.fbq?.("init", s.analytics_id, checkoutFb);
          w.fbq?.(method, evt, fb);
        },
        tests: [param("ev", evt)],
        amAttached,
        amEmailAttached: !!checkoutFb.em,
        note: amAttached
          ? "Advanced matching: this init update (external_id + checkout contact data) lands before the track call, so the identifiers ride on this hit (hashed in-browser)."
          : "No advanced-matching identifiers on this hit: init was plain, and contact data only exists from checkout on.",
      };
    }
    case "tiktok": {
      const { items, rest } = splitItems(params);
      const testCode = browserTikTokTestCode(s);
      const tt = {
        ...rest,
        ...(testCode ? { test_event_code: testCode } : {}),
        content_type: "product",
        contents: items.map((i) => ({ content_id: i.item_id, content_name: i.item_name, quantity: i.quantity, price: i.price })),
      };
      const evt = TIKTOK_STANDARD[name] ?? pascal(name);
      return { code: call("ttq.track", evt, tt), run: () => w.ttq?.track(evt, tt), tests: [word(evt)] };
    }
    case "matomo": {
      const { items, rest } = splitItems(params);
      const it = items[0];
      const value = Number(rest.value ?? 0);
      const addItems = items.map((i) => ["addEcommerceItem", i.item_id, i.item_name, (i as Item & { item_category?: string }).item_category ?? "", i.price, i.quantity]);
      let cmds: unknown[][];
      let tests: RegExp[];
      if (name === "view_item" && it) {
        cmds = [["setEcommerceView", it.item_id, it.item_name, (it as Item & { item_category?: string }).item_category ?? "", it.price], ["trackPageView"]];
        tests = [/_pks=/];
      } else if (name === "add_to_cart") {
        cmds = [...addItems, ["trackEcommerceCartUpdate", value]];
        tests = [param("idgoal", "0")];
      } else if (name === "purchase") {
        cmds = [...addItems, ["trackEcommerceOrder", rest.transaction_id, value, value - Number(rest.tax ?? 0) - Number(rest.shipping ?? 0), rest.tax, rest.shipping]];
        tests = [/ec_id=/];
      } else {
        cmds = [["trackEvent", "Ecommerce", name, it?.item_name ?? "", value || undefined]];
        tests = [param("e_a", name)];
      }
      return { code: cmds.map((c) => `_paq.push(${JSON.stringify(c)});`).join("\n"), run: () => cmds.forEach((c) => w._paq?.push(c)), tests, note: "Sent without your Config custom parameters (e.g. store_id): Matomo takes extra values only via Custom Dimensions configured per site, which this demo does not set up." };
    }
    case "matomo_tag_manager": {
      const payload = { event: name, ...params };
      return {
        code: call("window._mtm.push", payload),
        run: () => { w._mtm = w._mtm || []; w._mtm.push(payload); },
        tests: null,
        note: "Matomo Tag Manager dataLayer push only: configure triggers/tags in MTM to forward this event.",
      };
    }
    case "simpleanalytics": {
      const { items, rest } = splitItems(params);
      const meta = { ...rest, item_ids: items.map((i) => i.item_id).join(",") };
      return { code: call("sa_event", name, meta), run: () => w.sa_event?.(name, meta), tests: [word(name)], note: "Metadata must be flat, so items are reduced to item_ids." };
    }
    case "plausible": {
      const { items, rest } = splitItems(params);
      const props = Object.fromEntries(Object.entries({ ...rest, item_ids: items.map((i) => i.item_id).join(",") }).map(([k, v]) => [k, String(v)]));
      const opts = name === "purchase" ? { props, revenue: { currency: String(rest.currency), amount: Number(rest.value) } } : { props };
      return { code: call("plausible", name, opts), run: () => w.plausible?.(name, opts), tests: [word(name)], note: "Plausible props are flat strings; purchase also sends revenue. The event must be a goal in Plausible to appear in reports." };
    }
    case "rybbit":
      return { code: call("rybbit.event", name, params), run: () => whenReady("rybbit", () => w.rybbit?.event(name, params)), tests: [word(name)] };
    case "adobe":
    case "adobecja":
    case "adobejourneyoptimizer": {
      const { items, rest } = splitItems(params);
      const XDM: Record<string, string> = { view_item: "productViews", add_to_cart: "productListAdds", begin_checkout: "checkouts", purchase: "purchases", view_item_list: "productListViews" };
      const key = XDM[name];
      const eventType = key ? `commerce.${key}` : `aura.${name}`;
      const xdm: Params = {
        eventType,
        productListItems: items.map((i) => ({ SKU: i.item_id, name: i.item_name, quantity: i.quantity, priceTotal: i.price * i.quantity, currencyCode: rest.currency })),
        ...(key ? { commerce: { [key]: { value: 1 }, ...(name === "purchase" ? { order: { purchaseID: rest.transaction_id, priceTotal: rest.value, currencyCode: rest.currency } } : {}) } } : {}),
      };
      const payload = { xdm, data: { ...rest, eventName: name } };
      const pipelineNote =
        s.platform === "adobecja"
          ? "Adobe Customer Journey Analytics has no tag of its own: this XDM event lands in your Experience Platform dataset via the Datastream and appears in a CJA Data View once that dataset is connected."
          : s.platform === "adobejourneyoptimizer"
            ? "Adobe Journey Optimizer journeys trigger from Experience Platform dataset events / profile qualification: this event lands in your dataset via the Datastream; configure the journey and its trigger in AJO."
            : undefined;
      return { code: call("alloy", "sendEvent", payload), run: () => w.alloy?.("sendEvent", payload).catch(() => undefined), tests: [word(eventType)], ...(pipelineNote ? { note: pipelineNote } : {}) };
    }
    case "adobelaunch":
      return {
        code: call("_satellite.track", name),
        run: () => whenReady("adobelaunch", () => w._satellite?.track?.(name)),
        tests: null,
        note: "Tags is a tag manager: create a Direct Call rule for each event name to decide which tags fire.",
      };
    case "fathom": {
      const { rest } = splitItems(params);
      if (name === "page_view") {
        const page = { url: String(rest.page_location ?? window.location.href) };
        return {
          code: call("fathom.trackPageview", page),
          run: () => whenReady("fathom", () => w.fathom?.trackPageview?.(page)),
          tests: [param("sid", s.analytics_id)],
          note: "Fathom's automatic page views are disabled; the demo sends one pageview for each route.",
        };
      }
      const value = name === "purchase" ? Number(rest.value) : NaN;
      const options = Number.isFinite(value) ? { _value: Math.round(value * 100) } : undefined;
      return {
        code: options ? call("fathom.trackEvent", name, options) : call("fathom.trackEvent", name),
        run: () => whenReady("fathom", () => w.fathom?.trackEvent?.(name, options)),
        tests: [word(name)],
        note: "Fathom events accept a name and an optional value in cents; item and campaign properties are not sent.",
      };
    }
    case "piano": {
      const events = pianoEvents(name, params);
      const single = events.length === 1;
      return {
        code: single ? call("pa.sendEvent", events[0].name, events[0].data) : call("pa.sendEvents", events),
        run: () => whenReady("piano", () => single ? w.pa?.sendEvent?.(events[0].name, events[0].data) : w.pa?.sendEvents?.(events)),
        tests: [word(events[0].name)],
        note: "Mapped to Piano's standard ecommerce events; custom events and properties must exist in your Piano data model.",
      };
    }
    case "braze": {
      const { items, rest } = splitItems(params);
      if (name === "purchase") {
        return {
          code: `${items.map((i) => call("braze.logPurchase", i.item_id, i.price, String(rest.currency), i.quantity, rest)).join("\n")}\nbraze.requestImmediateDataFlush();`,
          run: () => whenReady("braze", () => { items.forEach((i) => w.braze.logPurchase(i.item_id, i.price, String(rest.currency), i.quantity, rest)); w.braze.requestImmediateDataFlush(); }),
          tests: [],
        };
      }
      return {
        code: `${call("braze.logCustomEvent", name, params)}\nbraze.requestImmediateDataFlush();`,
        run: () => whenReady("braze", () => { w.braze.logCustomEvent(name, params); w.braze.requestImmediateDataFlush(); }),
        tests: [],
      };
    }
    case "openai": {
      const { items, rest } = splitItems(params);
      const MAP: Record<string, string> = { view_item: "product_viewed", add_to_cart: "add_to_cart", begin_checkout: "checkout_started", purchase: "order_created" };
      const evt = MAP[name];
      if (!evt) return { code: `// OpenAI pixel has no standard event for '${name}': not sent.`, run: () => undefined, tests: null };
      const data: Params = {
        type: "contents",
        ...(name === "view_item" ? {} : { amount: Math.round(Number(rest.value) * 100), currency: rest.currency }),
        contents: items.map((i) => ({ id: i.item_id, name: i.item_name, content_type: "product", quantity: i.quantity })),
        ...(name === "purchase" ? { event_id: rest.transaction_id } : {}),
      };
      return { code: call("oaiq", "measure", evt, data), run: () => w.oaiq?.("measure", evt, data), tests: [word(evt)], note: "amount is in minor units (×100), per OpenAI's data shape." };
    }
    case "snowplow": {
      const { items, rest } = splitItems(params);
      const ev = { category: "ecommerce", action: name, label: items.map((i) => i.item_name).join(", ") || undefined, property: String(rest.item_list_name ?? rest.payment_type ?? rest.shipping_tier ?? ""), value: rest.value as number | undefined };
      return { code: call("snowplow", "trackStructEvent", ev), run: () => w.snowplow?.("trackStructEvent", ev), tests: [word(name)] };
    }
    case "tealium": {
      const { items, rest } = splitItems(params);
      const udo = {
        tealium_event: name, ...rest,
        product_id: items.map((i) => i.item_id), product_name: items.map((i) => i.item_name),
        product_price: items.map((i) => String(i.price)), product_quantity: items.map((i) => String(i.quantity)),
      };
      return { code: call("utag.link", udo), run: () => whenReady("tealium", () => w.utag?.link(udo)), tests: [], note: "Tealium UDO uses parallel product_* arrays." };
    }
    case "treasuredata": {
      const { items, rest } = splitItems(params);
      const rec = { event_name: name, ...rest, item_ids: items.map((i) => i.item_id).join(","), items_json: JSON.stringify(items) };
      return { code: call("td.trackEvent", "ecommerce_events", rec), run: () => w.td?.trackEvent("ecommerce_events", rec), tests: [word(name)] };
    }
    case "elevar": {
      const { items, rest } = splitItems(params);
      const obj = { event: `dl_${name}`, event_id: crypto.randomUUID(), ecommerce: { currencyCode: rest.currency, ...rest, products: items.map((i) => ({ id: i.item_id, name: i.item_name, price: String(i.price), quantity: String(i.quantity) })) } };
      return { code: call("ElevarDataLayer.push", obj), run: () => w.ElevarDataLayer?.push(obj), tests: s.extra ? [] : null, note: "Elevar data layer event: forwarded server-side by Elevar." };
    }
    case "segment": {
      const { items, rest } = splitItems(params);
      const SPEC: Record<string, string> = {
        view_item_list: "Product List Viewed", select_item: "Product Clicked", view_item: "Product Viewed", add_to_cart: "Product Added",
        begin_checkout: "Checkout Started", add_shipping_info: "Checkout Step Completed", add_payment_info: "Payment Info Entered", purchase: "Order Completed",
      };
      const evt = SPEC[name] ?? name;
      const products = items.map((i) => ({ product_id: i.item_id, name: i.item_name, price: i.price, quantity: i.quantity, brand: (i as Item & { item_brand?: string }).item_brand, category: (i as Item & { item_category?: string }).item_category }));
      const props: Params = { ...rest, ...(name === "purchase" ? { order_id: rest.transaction_id, total: rest.value, revenue: Number(rest.value) - Number(rest.tax ?? 0) - Number(rest.shipping ?? 0) } : {}), ...(items.length === 1 && name !== "purchase" && name !== "begin_checkout" && name !== "view_item_list" ? products[0] : { products }) };
      return { code: call("analytics.track", evt, props), run: () => w.analytics?.track(evt, props), tests: [word(evt)], note: "Mapped to the Segment Ecommerce Spec event name." };
    }
    case "clarity": {
      const tags = Object.entries(params).filter(([, v]) => typeof v !== "object");
      return {
        code: `clarity('event', '${name}');\n${tags.map(([k, v]) => `clarity('set', '${k}', ${JSON.stringify(String(v))});`).join("\n")}`,
        run: () => {
          w.clarity?.("event", name);
          tags.forEach(([k, v]) => w.clarity?.("set", k, String(v)));
        },
        tests: [],
        note: "Clarity events take no payload: scalar params are sent as custom tags. Uploads are batched and compressed.",
      };
    }
    case "fullstory":
      return { code: call("FS", "trackEvent", { name, properties: params }), run: () => w.FS?.("trackEvent", { name, properties: params }), tests: [], note: "Fullstory bundles are compressed; any bundle upload counts as delivered." };
    case "contentsquare": {
      const { items, rest } = splitItems(params);
      const push = (cmd: unknown[]) => { w._uxa = w._uxa || []; w._uxa.push(cmd); };
      if (name === "page_view") {
        const path = String(rest.page_path ?? window.location.pathname);
        return {
          code: call("window._uxa.push", ["trackPageview", path]),
          run: () => whenReady("contentsquare", () => push(["trackPageview", path])),
          tests: [],
          note: "Artificial pageview: the tag's natural pageview covers the initial load.",
        };
      }
      if (name === "add_to_cart") {
        const cmds = items.map((item) => ["ec:cart:add", { sku: item.item_id, ...(((item as Item & { item_brand?: string }).item_brand) ? { merchant: (item as Item & { item_brand?: string }).item_brand } : {}) }]);
        return {
          code: cmds.map((c) => call("window._uxa.push", c)).join("\n"),
          run: () => whenReady("contentsquare", () => cmds.forEach(push)),
          tests: [],
          note: "ec:cart:add registers the add-to-cart with Contentsquare merchandising (sku + optional merchant).",
        };
      }
      if (name === "purchase") {
        const txId = String(rest.transaction_id ?? "");
        const create: unknown[] = ["ec:transaction:create", { id: txId, revenue: Number(rest.value ?? 0), ...(rest.currency ? { currency: String(rest.currency) } : {}) }];
        const adds = items.map((item) => ["ec:transaction:items:add", { id: txId, name: item.item_name, sku: item.item_id, price: item.price, quantity: item.quantity }]);
        const cmds = [create, ...adds, ["ec:transaction:send"]];
        return {
          code: cmds.map((c) => call("window._uxa.push", c)).join("\n"),
          run: () => whenReady("contentsquare", () => cmds.forEach(push)),
          tests: [],
          note: "Transaction create → items:add per line item → send, per Contentsquare's ecommerce commands.",
        };
      }
      return {
        code: call("window._uxa.push", ["trackPageEvent", name]),
        run: () => whenReady("contentsquare", () => push(["trackPageEvent", name])),
        tests: [],
        note: "Sent as a Contentsquare page event; event properties need the Product Analytics customProperties commands.",
      };
    }
    case "piwikpro": {
      const { items, rest } = splitItems(params);
      const products = items.map((i) => ({ sku: i.item_id, name: i.item_name, category: [(i as Item & { item_category?: string }).item_category ?? ""], price: i.price, quantity: i.quantity, brand: (i as Item & { item_brand?: string }).item_brand ?? "" }));
      let cmds: unknown[][];
      if (name === "view_item") cmds = [["ecommerceProductDetailView", products]];
      else if (name === "add_to_cart") cmds = [["ecommerceAddToCart", products]];
      else if (name === "purchase") cmds = [["ecommerceOrder", products, { orderId: rest.transaction_id, grandTotal: rest.value, tax: rest.tax, shipping: rest.shipping }, { currencyCode: rest.currency }]];
      else cmds = [["trackEvent", "Ecommerce", name, items[0]?.item_name ?? "", Number(rest.value ?? 0) || undefined]];
      return { code: cmds.map((c) => `_paq.push(${JSON.stringify(c)});`).join("\n"), run: () => cmds.forEach((c) => w._paq?.push(c)), tests: [], note: "Sent via Piwik PRO's ecommerce API without your Config custom parameters (e.g. store_id): Piwik PRO takes extra values only via custom dimensions configured in its admin, which this demo does not set up." };
    }
    case "heap": {
      const { items, rest } = splitItems(params);
      const props = Object.fromEntries(Object.entries({ ...rest, item_ids: items.map((i) => i.item_id).join(","), item_names: items.map((i) => i.item_name).join(", ") }).filter(([, v]) => v !== undefined && typeof v !== "object"));
      return { code: call("heap.track", name, props), run: () => w.heap?.track(name, props), tests: [], note: "Heap event properties must be flat: items are reduced to item_ids / item_names." };
    }
    case "insider":
      return {
        code: call("InsiderQueue.push", { type: "custom_event", value: { event_name: name, event_parameters: params } }),
        run: () => whenReady("insider", () => w.InsiderQueue?.push({ type: "custom_event", value: { event_name: name, event_parameters: params } })),
        tests: [word(name)],
        note: "Define this custom event and its parameters in Insider One before sending.",
      };
    case "klaviyo": {
      const { items, rest } = splitItems(params);
      const SPEC: Record<string, string> = {
        view_item: "Viewed Product", add_to_cart: "Added to Cart", begin_checkout: "Started Checkout", purchase: "Placed Order",
      };
      const event = SPEC[name] ?? pascal(name);
      const properties = { ...rest, ...(items.length ? { Items: items } : {}) };
      return {
        code: call("klaviyo.track", event, properties),
        run: () => whenReady("klaviyo", () => w.klaviyo?.track(event, properties)),
        tests: [word(event)],
      };
    }
    case "clevertap":
      return {
        code: call("clevertap.event.push", name, params),
        run: () => whenReady("clevertap", () => w.clevertap?.event?.push(name, params)),
        tests: [word(name)],
      };
    case "goatcounter":
      return {
        code: call("goatcounter.count", { path: name, title: name, event: true }),
        run: () => whenReady("goatcounter", () => w.goatcounter?.count({ path: name, title: name, event: true })),
        tests: [word(name)],
        note: "GoatCounter custom events are reported as event paths.",
      };
    case "openpanel":
      return {
        code: call("op", "track", name, params),
        run: () => whenReady("openpanel", () => w.op?.("track", name, params)),
        tests: [word(name)],
      };
    case "onesignal":
      if (!userProps.user_id) {
        return {
          code: "// OneSignal Custom Events require a logged-in user; no event was sent because user_id is unset.",
          run: () => undefined,
          tests: null,
          note: "Set a stable user_id to enable OneSignal Custom Events.",
        };
      }
      return {
        code: call("OneSignal.User.trackEvent", name, params),
        run: () => whenReady("onesignal", () => w.__onesignal?.User?.trackEvent(name, params)),
        tests: [word(name)],
        note: "OneSignal Custom Events require a logged-in user and Web SDK 16.5.0 or later.",
      };
    case "d365":
      if (name === "page_view") {
        return {
          code: "// Customer Insights web tracking records page activity; no custom ecommerce event is sent.",
          run: () => undefined,
          tests: null,
          note: "SPA page view logged in the EventDock; this is not sent as a custom Dynamics 365 event.",
        };
      }
      return {
        code: "// Customer Insights - Journeys Web Tracking records page activity automatically; it has no generic browser ecommerce-event API.",
        run: () => undefined,
        tests: null,
        note: "Only page activity is sent by the configured web tracking script; ecommerce events are not sent.",
      };
    case "salesforcedatacloud":
      return {
        code: call("SalesforceInteractions.sendEvent", { interaction: { name, ...params } }),
        run: () => whenReady("salesforcedatacloud", () => w.SalesforceInteractions?.sendEvent({ interaction: { name, ...params } })),
        tests: [/\/web\/events\//i],
        note: "Sends an interaction through the Salesforce Data 360 Web SDK; fields must match your configured event schema.",
      };
    case "salesforcemc":
      if (name === "page_view") {
        return {
          code: "// Web Collect records page activity; no custom ecommerce event is sent.",
          run: () => undefined,
          tests: null,
          note: "SPA page view logged in the EventDock; this is not sent as a custom Marketing Cloud event.",
        };
      }
      return {
        code: "// Marketing Cloud Engagement Web Collect records page activity; no ecommerce event was sent.",
        run: () => undefined,
        tests: null,
        note: "Only page activity is collected by Web Collect; ecommerce events are not sent.",
      };
    case "abtasty": {
      const eventLabel = `${String(params.experiment_key ?? "")}:${String(params.experiment_variant ?? "")}`;
      const value = typeof params.value === "number" ? params.value : 1;
      const hit = { ec: "Action Tracking", ea: name, el: eventLabel, ev: value };
      return {
        code: call("window.abtasty.send", "event", hit),
        run: () => whenReady("abtasty", () => w.abtasty?.send("event", hit)),
        tests: null,
        note: simulatedOn(s)
          ? "Simulated A/B test: no AB Tasty script was loaded; the demo experiments are assigned locally by the demo and events are recorded by the demo dispatch."
          : "AB Tasty receives this event as an Action Tracking goal; experiment key and variant are included as its label.",
      };
    }
    case "statsig": {
      const metadata = Object.fromEntries(
        Object.entries(params)
          .filter(([, value]) => value !== undefined && value !== null && typeof value !== "object")
          .map(([key, value]) => [key, String(value)]),
      );
      const value = typeof params.value === "number" ? params.value : undefined;
      return {
        code: call("statsig.logEvent", name, value, metadata),
        run: () => whenReady("statsig", () => statsigClient?.logEvent(name, value, metadata)),
        tests: null,
        note: simulatedOn(s)
          ? "Simulated A/B test: no Statsig script was loaded; the demo experiments are assigned locally by the demo and events are recorded by the demo dispatch."
          : "Logged to the Statsig client SDK. Configure the hero_cta_v1 and free_express_threshold_v1 experiments with a variant parameter of control or treatment.",
      };
    }
    case "bingads": {
      const { rest } = splitItems(params);
      const eventData = {
        event_category: "ecommerce",
        event_label: name,
        ...(rest.value !== undefined ? {
          event_value: Number(rest.value),
          ...(name === "purchase" ? { revenue_value: Number(rest.value) } : {}),
        } : {}),
        ...(name === "purchase" && rest.currency ? { currency: String(rest.currency) } : {}),
      };
      return {
        code: call("window.uetq.push", "event", name, eventData),
        run: () => whenReady("bingads", () => w.uetq?.push("event", name, eventData)),
        tests: [word(name)],
      };
    }
    case "xpixel": {
      const { items, rest } = splitItems(params);
      const data = { ...rest, item_ids: items.map((i) => i.item_id) };
      const evt = name === "page_view" ? "tw-pageview" : name;
      return {
        code: call("twq", "event", evt, data),
        run: () => w.twq?.("event", evt, data),
        tests: evt === "tw-pageview" ? [/adsct|analytics\.twitter\.com/i] : [word(name)],
        note: "X page views fire as tw-pageview; other events are forwarded as custom twq events: map conversions to tw-<conversion-id> events created in X Ads Manager.",
      };
    }
    case "snappixel": {
      const { items, rest } = splitItems(params);
      const standard: Record<string, string> = {
        view_item: "VIEW_CONTENT",
        search: "SEARCH",
        add_to_cart: "ADD_CART",
        begin_checkout: "START_CHECKOUT",
        add_payment_info: "ADD_BILLING",
        purchase: "PURCHASE",
        sign_up: "SIGN_UP",
      };
      const eventName = standard[name] ?? "CUSTOM_EVENT_1";
      const properties = {
        ...(rest.value !== undefined ? { price: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: String(rest.currency) } : {}),
        ...(rest.transaction_id ? { transaction_id: String(rest.transaction_id) } : {}),
        ...(rest.search_term ? { search_string: String(rest.search_term) } : {}),
        ...(items.length ? {
          item_ids: items.map((item) => item.item_id),
          item_category: (items[0] as Item & { item_category?: string }).item_category,
          number_items: items.reduce((count, item) => count + item.quantity, 0),
        } : {}),
        ...(eventName === "CUSTOM_EVENT_1" ? { custom_event_tag: name } : {}),
      };
      return {
        code: call("window.snaptr", "track", eventName, properties),
        run: () => w.snaptr?.("track", eventName, properties),
        tests: [word(eventName)],
      };
    }
    case "pinterest": {
      const { items, rest } = splitItems(params);
      const standard: Record<string, string> = {
        page_view: "pagevisit",
        view_item_list: "viewcategory",
        view_item: "viewcontent",
        search: "search",
        add_to_cart: "addtocart",
        begin_checkout: "initiatecheckout",
        add_payment_info: "addpaymentinfo",
        purchase: "checkout",
        sign_up: "signup",
      };
      const eventName = standard[name] ?? name;
      const data: Params = {
        ...(rest.value !== undefined ? { value: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: String(rest.currency) } : {}),
        ...(name === "purchase" && rest.transaction_id ? { order_id: String(rest.transaction_id) } : {}),
        ...(rest.search_term ? { search_query: String(rest.search_term) } : {}),
        ...(items.length ? {
          order_quantity: items.reduce((count, item) => count + item.quantity, 0),
          line_items: items.map((item) => ({
            product_id: item.item_id,
            product_name: item.item_name,
            product_price: item.price,
            product_quantity: item.quantity,
            ...((item as Item & { item_category?: string }).item_category ? { product_category: (item as Item & { item_category?: string }).item_category } : {}),
          })),
        } : {}),
      };
      return {
        code: call("pintrk", "track", eventName, data),
        run: () => w.pintrk?.("track", eventName, data),
        tests: [/ct\.pinterest\.com\/v3\//i],
        note: name === "purchase"
          ? "Pinterest Tag has no separate purchase event: the conversion fires as checkout with order_id."
          : standard[name] ? undefined : "Pinterest Tag sends this as a non-standard event name: mark it as a custom event in Pinterest Ads Manager events overview.",
      };
    }
    case "reddit": {
      const { items, rest } = splitItems(params);
      const standard: Record<string, string> = {
        page_view: "PageVisit",
        view_item: "ViewContent",
        search: "Search",
        add_to_cart: "AddToCart",
        purchase: "Purchase",
        sign_up: "SignUp",
      };
      const isCustom = !standard[name];
      const eventName = standard[name] ?? "Custom";
      const data: Params = {
        ...(isCustom ? { customEventName: pascal(name) } : {}),
        ...(items.length ? {
          itemCount: items.reduce((count, item) => count + item.quantity, 0),
          products: items.map((item) => ({
            id: String(item.item_id),
            name: item.item_name,
            quantity: item.quantity,
            itemPrice: item.price,
            ...((item as Item & { item_category?: string }).item_category ? { category: (item as Item & { item_category?: string }).item_category } : {}),
          })),
        } : {}),
        ...(rest.value !== undefined ? { value: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: String(rest.currency) } : {}),
        ...(rest.transaction_id ? { transactionId: String(rest.transaction_id), orderId: String(rest.transaction_id) } : {}),
      };
      return {
        code: call("rdt", "track", eventName, data),
        run: () => w.rdt?.("track", eventName, data),
        tests: [/alb\.reddit\.com\/rp/i],
        note: isCustom ? "Reddit fires this as a Custom event with customEventName set to the demo event name." : undefined,
      };
    }
    case "spotify": {
      const { items, rest } = splitItems(params);
      const product = items[0];
      // Same timing as Meta: contact data only exists from checkout entry on.
      // Pre-checkout hits carry no AM identifiers even if Config match rows
      // have email/phone; from checkout on the scraped contact data wins.
      const checkoutUd = attachableUserData(s, name === "purchase" && userData ? userData : activeUserData);
      const spUser = matchAllowed(s) ? buildSpotifyAdvancedMatch(matchSource(), checkoutUd) : {};
      const productData = {
        ...(product ? { product_id: product.item_id, product_name: product.item_name, quantity: product.quantity, price: product.price } : {}),
        ...(rest.value !== undefined ? { value: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: String(rest.currency) } : {}),
        ...(rest.transaction_id ? { order_id: String(rest.transaction_id) } : {}),
        ...(items.length ? { line_items: items.map((item) => ({ product_id: item.item_id, product_name: item.item_name, price: item.price, quantity: item.quantity })) } : {}),
      };
      const eventName = name === "view_item" ? "product"
        : name === "add_to_cart" ? "addtocart"
          : name === "begin_checkout" ? "checkout"
            : name === "purchase" ? "purchase"
              : "custom_event_1";
      const eventData = eventName === "custom_event_1" ? { ...productData, custom_event_name: name, ...spUser } : { ...productData, ...spUser };
      return {
        code: call("window.spdt", eventName, eventData),
        run: () => whenReady("spotify", () => w.spdt?.(eventName, eventData)),
        tests: [word(eventName)],
        amAttached: hasKeys(spUser),
        amEmailAttached: !!spUser.hashed_email,
        amExternalIdAttached: !!spUser.external_id,
        note: hasKeys(spUser)
          ? "Advanced matching: checkout contact data (hashed in-browser) plus the known external ID ride on this hit."
          : "No advanced-matching identifiers on this hit: contact data only exists from checkout on.",
      };
    }
    case "moengage":
      return { code: call("Moengage.track_event", name, params), run: () => whenReady("moengage", () => w.Moengage?.track_event(name, params)), tests: [] };
    case "linkedin":
      if (name === "purchase" && s.extra) {
        const payload = { conversion_id: Number(s.extra) || s.extra };
        return { code: call("window.lintrk", "track", payload), run: () => w.lintrk?.("track", payload), tests: [new RegExp(`conversion_?id=${s.extra}`, "i")] };
      }
      return {
        code: `// LinkedIn Insight Tag: page views are tracked automatically.\n// '${name}' has no conversion mapped${name === "purchase" ? " (add a purchase conversion ID on Config)" : ""}.`,
        run: () => undefined,
        tests: null,
      };
    case "countly": {
      if (name === "page_view") {
        return {
          code: "Countly.track_pageview();",
          run: () => whenReady("countly", () => w.Countly?.track_pageview?.()),
          tests: [],
          note: "Countly page views ride its session/request batch.",
        };
      }
      const { items, rest } = splitItems(params);
      const segmentation = Object.fromEntries(
        Object.entries({ ...rest, item_ids: items.map((i) => i.item_id).join(",") })
          .filter(([, v]) => v !== undefined && typeof v !== "object")
          .map(([k, v]) => [k, String(v)]),
      );
      const evt: Params = { key: name, count: 1, ...(typeof rest.value === "number" ? { value: rest.value } : {}), segmentation };
      return { code: call("Countly.add_event", evt), run: () => whenReady("countly", () => w.Countly?.add_event?.(evt)), tests: [word(name)] };
    }
    case "pug":
      return {
        code: call("pug.track", name, params, { immediate: true }),
        run: () => whenReady("pug", () => w.pug?.track?.(name, params, { immediate: true })),
        tests: [word(name)],
      };
    case "launchdarkly": {
      const { items, rest } = splitItems(params);
      const data = { ...rest, item_ids: items.map((i) => i.item_id) };
      return {
        code: call("ldClient.track", name, data),
        run: () => whenReady("launchdarkly", () => w.__launchdarkly?.track?.(name, data)),
        tests: [word(name)],
        note: simulatedOn(s)
          ? "Simulated A/B test: no LaunchDarkly script was loaded; the demo experiments are assigned locally by the demo and events are recorded by the demo dispatch."
          : "LaunchDarkly custom events are batched and sent to its events endpoint. As with AB Tasty/Statsig, configure the hero_cta_v1 experiment in LaunchDarkly: this demo does not evaluate the flag or assign variants.",
      };
    }
    case "optimizely": {
      return {
        code: call("optimizely.push", ["trackEvent", name]),
        run: () => whenReady("optimizely", () => w.optimizely?.push?.(["trackEvent", name])),
        tests: null,
        note: simulatedOn(s)
          ? "Simulated A/B test: no Optimizely project script was loaded; the demo experiments are assigned locally by the demo and events are recorded by the demo dispatch."
          : "Optimizely receives this as a custom trackEvent (event name only); create the event/goal in your Optimizely project: this demo does not evaluate hero_cta_v1 (project script + track only, like LaunchDarkly).",
      };
    }
    case "adobetarget": {
      const payload = { xdm: { eventType: `aura.${name}`, eventName: name } };
      return {
        code: call("adobe.target.sendEvents", payload),
        run: () => whenReady("adobetarget", () => { try { w.adobe?.target?.sendEvents?.(payload); } catch { /* at.js not ready */ } }),
        tests: null,
        note: simulatedOn(s)
          ? "Simulated A/B test: at.js was not loaded; the demo experiments are assigned locally by the demo and events are recorded by the demo dispatch."
          : "Adobe Target acts on mbox activities/offers configured in Target; this demo loads at.js and calls sendEvents when adobe.target is available: no offer is evaluated here.",
      };
    }

  }
}

function googleNote(p: Platform, s: PlatformSetting): { note: string; cookieless: boolean } | undefined {
  if (p === "googleads") {
    if (!requireConsent || (consent?.advertising && consent.personalization)) return undefined;
    const ecNote = s.user_data_enabled && !consent?.advertising ? " Enhanced-conversions user data withheld until ad_user_data is granted." : "";
    return { note: `Consent Mode v2: ad_storage ${consent?.advertising ? "granted" : "denied"}, ad_user_data ${consent?.advertising ? "granted" : "denied"}, ad_personalization ${consent?.personalization ? "granted" : "denied"}.${ecNote}`, cookieless: true };
  }
  if (!requireConsent || !GOOGLE_TAG_PLATFORMS.has(p) || (p === "gtm" ? consent?.analytics && consent?.advertising : consent?.analytics)) return undefined;
  const gaEcNote = p === "ga4" && s.user_data_enabled ? " Enhanced-conversions user data withheld until analytics consent is granted." : p === "gtm" ? " Enhanced-conversions user data withheld until analytics and advertising consent are granted." : "";
  if (p === "ga4" && debugOn(s))
    return { note: `GA4 debug mode is on, but Analytics consent is denied. Google sends only cookieless pings in that state and hides debug events, so DebugView stays empty: debug mode cannot override the visitor's consent. Grant Analytics consent to see events in DebugView.${gaEcNote}`, cookieless: true };
  return { note: `Consent Mode: Analytics consent is denied, so Google tags may only send cookieless pings. DebugView stays empty until Analytics consent is granted.${gaEcNote}`, cookieless: true };
}

/** Token-redacted vendor endpoint shown in EventDock for Server-mode dispatches. */
export const serverEndpointPreview = (s: PlatformSetting): string => {
  switch (s.platform) {
    case "fbpixel": return `https://graph.facebook.com/v21.0/${s.analytics_id}/events?access_token=***`;
    case "tiktok": return "https://business-api.tiktok.com/openapi/v1.3/event/track/ (Access-Token header)";
    case "ga4": return `https://www.google-analytics.com/mp/collect?measurement_id=${s.analytics_id}&api_secret=***`;
    case "mixpanel": return "https://api.mixpanel.com/track";
    case "amplitude": return "https://api2.amplitude.com/2/httpapi";
    case "posthog": return `${(parsePosthogExtra(s.extra).host || POSTHOG_HOST).replace(/\/+$/, "")}/capture/`;
    case "umami": return "https://cloud.umami.is/api/send";
    case "braze": return `${brazeRestOrigin(s.extra)}/users/track`;
    case "adobe": return "https://edge.adobedc.net/v2/interact";
    default: return "";
  }
};

function serverStorageId(key: string): string {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** Identity the browser can still offer without loading the tag: click IDs from the
 *  landing URL, any cookies a previous Browser-mode visit left, and demo-minted
 *  stable IDs (GA4 client_id / Mixpanel distinct_id). SDK cookies (_fbp/_ga) will
 *  normally be absent in pure Server mode: that weaker matching is part of the lesson. */
/** Click ID from the landing URL, persisted like the SDK cookies Browser mode
 *  would set, so later SPA events (purchase) keep the click attribution. */
function persistedClickId(param: string, storageKey: string): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get(param);
  try {
    if (fromUrl) {
      localStorage.setItem(storageKey, fromUrl);
      return fromUrl;
    }
    return localStorage.getItem(storageKey);
  } catch {
    return fromUrl;
  }
}

/** Test Events code for browser hits: the saved Config code wins;
 *  otherwise a landing ?test_event_code= (how Events Manager opens the site
 *  for browser testing) persisted like click IDs so later SPA events keep it.
 *  Browser events carry it as a track/page property on the hit
 *  (cd[test_event_code] on Meta's /tr, properties.test_event_code on TikTok);
 *  Server mode sends it as the top-level vendor API field instead. */
function browserTestCode(s: PlatformSetting, storageKey: string): string | null {
  const saved = s.test_event_code?.trim();
  if (saved) return saved;
  return persistedClickId("test_event_code", storageKey);
}
function browserMetaTestCode(s: PlatformSetting): string | null {
  return browserTestCode(s, "aura.meta.test_event_code");
}
function browserTikTokTestCode(s: PlatformSetting): string | null {
  return browserTestCode(s, "aura.tiktok.test_event_code");
}

function serverIdentityHints() {
  const gaCookie = readCookie("_ga");
  const gaClientId = gaCookie && gaCookie.includes(".") ? gaCookie.split(".").slice(2).join(".") : null;
  return {
    fbp: readCookie("_fbp"),
    fbc: readCookie("_fbc"),
    ttp: readCookie("_ttp"),
    ttclid: persistedClickId("ttclid", "aura.server.ttclid"),
    fbclid: persistedClickId("fbclid", "aura.server.fbclid"),
    ga_client_id: gaClientId || serverStorageId("aura.server.client_id"),
    distinct_id: (userProps.user_id as string | undefined) || serverStorageId("aura.server.anonymous_id"),
    user_id: (userProps.user_id as string | undefined) ?? null,
  };
}

interface ServerRelayResult {
  status: ServerInfo["status"];
  dispatchStatus: Dispatch["status"];
  note: string | null;
  info: ServerInfo;
  ec?: EcInfo | null;
  am?: AmInfo | null;
}

/** POST one canonical event to the demo server relay. The server re-checks consent,
 *  enriches purchases from the order record, hashes match data, and really calls
 *  the vendor API with the saved token (a dummy token earns the vendor's rejection). */
async function fireServerRelay(eventId: string, s: PlatformSetting, name: string, params: Params): Promise<ServerRelayResult> {
  const effective = consent ?? scenarioDefaultConsent ?? { necessary: true as const, analytics: false, advertising: false, personalization: false };
  try {
    const res = await fetch("/api/collect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform: s.platform,
        event_id: eventId,
        name,
        params,
        page_url: window.location.href,
        require_consent: requireConsent,
        consent: effective,
        identity: serverIdentityHints(),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { status: ServerInfo["status"]; http_status?: number | null; endpoint?: string | null; vendor_event_name?: string | null; payload?: unknown; note?: string | null; vendor_response?: string | null };
    const dispatchStatus: Dispatch["status"] = data.status === "sent" ? "sent" : data.status === "failed" ? "blocked" : data.status === "dropped" ? "dropped" : "na";
    // GA4 EC parity with the tag: relayed checkout user_data attaches EC;
    // the recorded top-level MP user_data carries hashed email/phone.
    const payloadUserData = (data.payload as { user_data?: { sha256_email_address?: string; sha256_phone_number?: string } } | undefined)?.user_data;
    const ec: EcInfo | null = s.platform === "ga4" && params.user_data ? { attached: true, emPresent: Boolean(payloadUserData?.sha256_email_address || payloadUserData?.sha256_phone_number), errors: [] } : null;
    // Meta AM parity: the recorded CAPI payload user_data is the truth
    // (external_id from match data on every event, em only from checkout on).
    const metaUserData = (data.payload as { data?: { user_data?: { em?: unknown; external_id?: unknown } }[] } | undefined)?.data?.[0]?.user_data;
    // Spotify CAPI AM parity: recorded payload shows hashed identifiers actually sent.
    const spotifyUserDataPayload = (data.payload as { conversion_events?: { events?: { user_data?: { hashed_emails?: string[]; hashed_phone_number?: string; device_id?: string } }[] } } | undefined)?.conversion_events?.events?.[0]?.user_data;
    const am: AmInfo | null =
      s.platform === "fbpixel" && (metaUserData?.em || metaUserData?.external_id)
        ? { attached: true, emPresent: Array.isArray(metaUserData.em) ? metaUserData.em.length > 0 : !!metaUserData.em, externalIdPresent: Array.isArray(metaUserData.external_id) ? metaUserData.external_id.length > 0 : !!metaUserData.external_id }
        : s.platform === "spotify" && spotifyUserDataPayload && ((spotifyUserDataPayload.hashed_emails?.length ?? 0) > 0 || !!spotifyUserDataPayload.hashed_phone_number || !!spotifyUserDataPayload.device_id)
          ? { attached: true, emPresent: (spotifyUserDataPayload.hashed_emails?.length ?? 0) > 0 || !!spotifyUserDataPayload.hashed_phone_number, externalIdPresent: !!spotifyUserDataPayload.device_id }
          : null;
    return {
      status: data.status,
      dispatchStatus,
      note: data.note ?? null,
      info: { status: data.status, eventId, endpoint: data.endpoint ?? serverEndpointPreview(s), vendorEventName: data.vendor_event_name ?? null, httpStatus: data.http_status ?? null, payload: data.payload, note: data.note ?? null, vendorResponse: data.vendor_response ?? null },
      ec,
      am,
    };
  } catch (err) {
    const note = `Relay failed (${err instanceof Error ? err.message : String(err)}). Vendor API not called.`;
    const ec: EcInfo | null = s.platform === "ga4" && params.user_data ? { attached: true, emPresent: false, errors: [] } : null;
    const am: AmInfo | null = s.platform === "fbpixel" && params.user_data ? { attached: true, emPresent: false } : null;
    return { status: "failed", dispatchStatus: "blocked", note, info: { status: "failed", eventId, endpoint: serverEndpointPreview(s), note }, ec, am };
  }
}

/** Built call for Server mode: shown code is the relay contract, run() is a no-op
 *  (execute() fires the relay instead of watching the network). */
function buildServerBuilt(s: PlatformSetting, name: string, params: Params, userData?: UserDataObject): Built {
  const gaUserData = s.platform === "ga4" ? attachableUserData(s, name === "purchase" && userData ? userData : activeUserData) : undefined;
  // Meta server parity with the browser pixel: checkout contact data relays
  // from checkout entry on (same published identity, toggle + consent gated);
  // the backend hashes it into CAPI user_data. external_id needs no relay:
  // the backend reads it from the saved match data on every event.
  const metaUserData = s.platform === "fbpixel" ? attachableUserData(s, name === "purchase" && userData ? userData : activeUserData) : undefined;
  // Spotify CAPI advanced matching: the same checkout contact data is relayed
  // and hashed server-side into hashed_emails / hashed_phone_number.
  const spotifyUserData = s.platform === "spotify"
    ? attachableUserData(s, name === "purchase" && userData ? userData : activeUserData)
    : undefined;
  const checkoutUserData = gaUserData ?? metaUserData ?? spotifyUserData;
  const relayParams: Params = checkoutUserData ? { ...params, user_data: checkoutUserData } : params;
  const displayParams: Params = checkoutUserData ? { ...params, user_data: "[checkout user data: sent to the server, hashed before forwarding]" } : params;
  const vendor = SERVER_VENDOR_LABEL[s.platform] ?? "Mixpanel Track API";
  const amExternalId = s.platform === "fbpixel" && matchAllowed(s) && hasKeys(fbInitUser(matchSource()));
  return {
    code: `// No ${PLATFORM_META[s.platform].short} tag loads. The event is relayed to the server, which sends it to ${vendor}.\nPOST /api/collect ${JSON.stringify({ platform: s.platform, name, params: displayParams }, null, 2)}`,
    run: () => undefined,
    tests: null,
    server: { name, params: relayParams },
    note: `Sent via the server to ${vendor}.`,
    ecAttached: !!gaUserData,
    amAttached: !!metaUserData || amExternalId || !!spotifyUserData,
    amEmailAttached: !!(metaUserData?.email || spotifyUserData?.email),
  };
}

/** Run a built call now and start watching the network for its hit. */
function execute(eventId: string, s: PlatformSetting, b: Built): Dispatch {
  if (b.server) {
    const pendingInfo: ServerInfo = { status: "pending", eventId, endpoint: serverEndpointPreview(s) };
    void fireServerRelay(eventId, s, b.server.name, b.server.params).then((r) =>
      onStatus(eventId, s.platform, { status: r.dispatchStatus, note: r.note, server: r.info, ec: r.ec ?? null, am: r.am ?? null }),
    );
    return { platform: s.platform, code: b.code, status: "pending", note: b.note ?? null, channel: "server", server: pendingInfo, ec: b.ecAttached ? { attached: true, emPresent: false, errors: [] } : null, am: b.amAttached ? { attached: true, emPresent: false, externalIdPresent: false } : null };
  }
  const ecForHit = (em?: string | null) => {
    if (!b.ecAttached) return {};
    const parsed = parseEcEm(em);
    return { ec: { attached: true, emPresent: parsed.present, errors: parsed.errors } };
  };
  const amForHit = (hit?: HitInfo | null) => {
    if (!b.amAttached) return {};
    return { am: { attached: true, emPresent: !!hit?.amEm || !!b.amEmailAttached, externalIdPresent: !!hit?.amExternalId || !!b.amExternalIdAttached } };
  };
  if (b.tests)
    expectHit(s.platform, b.tests, (r) =>
      onStatus(
        eventId,
        s.platform,
        r.ok
          ? { status: "sent", hit: r.hit, ...ecForHit(r.hit?.em), ...amForHit(r.hit) }
          : r.hit
            ? { status: "blocked", hit: r.hit, ...ecForHit(r.hit?.em), ...amForHit(r.hit), note: r.hit.url && isSimBlocked(s.platform) ? "net::ERR_BLOCKED_BY_CLIENT: blocked by the Ad Blocker Simulator." : "Request failed: blocked by the browser, an ad blocker or the network." }
            : isSimBlocked(s.platform)
              ? { status: "blocked", note: "net::ERR_BLOCKED_BY_CLIENT: the Ad Blocker Simulator stopped this platform (its SDK gave up retrying)." }
              : { status: "not_seen", note: "No request left the browser in time (ad blocker, invalid ID, or the tag never loaded)." },
      ),
    );
  try {
    b.run();
  } catch (err) {
    console.warn(`analytics dispatch failed for ${s.platform}`, err);
  }
  const gn = googleNote(s.platform, s);
  return { platform: s.platform, code: b.code, status: b.tests ? "pending" : "na", note: gn?.note ?? b.note ?? null, cookieless: gn?.cookieless ?? false, ec: b.ecAttached ? { attached: true, emPresent: false, errors: [] } : null, am: b.amAttached ? { attached: true, emPresent: !!b.amEmailAttached, externalIdPresent: !!b.amExternalIdAttached } : null };
}

function identifyAll(eventId: string, targets: PlatformSetting[]): Dispatch[] {
  return targets.flatMap((s) => {
    const b = identifyFor(s);
    return b ? [execute(eventId, s, b)] : [];
  });
}

/** Initialise once per page load. `ok:false` means a different setup is already live → hard reload. */
export function initAnalytics(
  platforms: PlatformSetting[],
  user: Params,
  opts: { requireConsent: boolean; consent: Consent | null; identifyId: string; experimentUserId: string; googleTagGatewayUrl: string | null; scenarioDefaultConsent?: Consent | null; match?: Params },
): { ok: boolean; identify: Dispatch[] } {
  const key = JSON.stringify({ platforms, user, match: opts.match ?? {}, rc: opts.requireConsent, gateway: opts.googleTagGatewayUrl, experimentUserId: opts.experimentUserId, scenarioDefault: opts.scenarioDefaultConsent ?? null });
  if (activeKey) return { ok: activeKey === key, identify: [] };
  activeKey = key;
  activeUserData = undefined;
  gtmEcUserData = undefined;
  settings = platforms;
  userProps = user;
  matchProps = opts.match ?? {};
  statsigUserId = opts.experimentUserId;
  requireConsent = opts.requireConsent;
  consent = opts.consent;
  scenarioDefaultConsent = opts.scenarioDefaultConsent ?? null;
  googleTagGatewayUrl = opts.googleTagGatewayUrl;
  setGoogleTagGatewayUrl(googleTagGatewayUrl);
  installNetMon();
  const toLoad = platforms.filter((s) => allowed(s.platform) === true);
  toLoad.forEach(load);
  return { ok: true, identify: identifyAll(opts.identifyId, toLoad) };
}

/** Apply the visitor's consent choice: update Google consent mode, load newly allowed SDKs,
 *  then flush (or drop) every held event. */
export function updateConsent(
  c: Consent,
  ids: { consentId: string; identifyId: string },
  options: { loadAllowedPlatforms?: boolean } = {},
) {
  consent = c;
  // Consent revoked/partial for the GTM gate: clear the persistent EC
  // variable so no later container tag can read it.
  if (!userDataAllowed("gtm", c, requireConsent) && settings.some((s) => s.platform === "gtm")) {
    gtmEcUserData = undefined;
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ user_data: undefined });
  }
  const revoked = settings.some((s) => !GOOGLE_TAG_PLATFORMS.has(s.platform) && loaded[s.platform] && !allowed(s.platform));
  if (revoked) return { reload: true, consentRows: [] as Dispatch[], identify: [] as Dispatch[] };

  const consentRows: Dispatch[] = [];
  const g = googleSignalsFor(c);
  // Current gcs/gcd diagnostic for this consent choice, encoded over the
  // demo's denied-all consent default. No default at all when consent
  // gating is off.
  const codes = consentCodesForUpdate(gcdSignalValues(googleConsentSignals(c)), requireConsent ? ALL_DENIED_SIGNALS : null);
  for (const s of settings) {
    if (serverMode(s)) {
      consentRows.push({ platform: s.platform, code: `// No ${PLATFORM_META[s.platform].short} tag loads in Server mode. The server re-checks consent before sending.`, status: "na", channel: "server" });
    } else if (GOOGLE_TAG_PLATFORMS.has(s.platform)) {
      consentRows.push({ platform: s.platform, code: call("gtag", "consent", "update", g), status: "na", consentCodes: codes, note: "Consent Mode signals updated for every Google tag." });
    } else if (allowed(s.platform)) {
      consentRows.push({ platform: s.platform, code: `// Required purposes granted → ${PLATFORM_META[s.platform].label} SDK loaded`, status: "na" });
    } else {
      consentRows.push({ platform: s.platform, code: `// Required purpose denied → ${PLATFORM_META[s.platform].label} never loads`, status: "dropped" });
    }
  }
  if (settings.some((s) => GOOGLE_TAG_PLATFORMS.has(s.platform))) w.gtag?.("consent", "update", g);

  if (options.loadAllowedPlatforms === false) {
    return { reload: false, consentRows, identify: [] as Dispatch[] };
  }

  const fresh = settings.filter((s) => allowed(s.platform) && !loaded[s.platform]);
  fresh.forEach(load);
  const identify = identifyAll(ids.identifyId, fresh);

  for (const h of held.splice(0)) {
    if (allowed(h.s.platform)) {
      const d = execute(h.eventId, h.s, h.b);
      onStatus(h.eventId, h.s.platform, { status: d.status, note: "Released after consent was granted.", released: true, ec: d.ec ?? null, am: d.am ?? null });
    } else if (h.b.server) {
      // Server mode: still relay once so the server records (and drops) it.
      const d = execute(h.eventId, h.s, h.b);
      onStatus(h.eventId, h.s.platform, { status: d.status, note: "Declined: server recorded it as dropped, nothing sent.", ec: d.ec ?? null, am: d.am ?? null });
    } else {
      onStatus(h.eventId, h.s.platform, { status: "dropped", note: "Discarded: visitor declined this consent category." });
    }
  }
  return { reload: false, consentRows, identify };
}

export function dispatchAll(eventId: string, name: string, params: Params, userData?: UserDataObject): Dispatch[] {
  return settings.map((s) => {
    if (serverMode(s)) {
      // Server mode: no SDK call and no network watching. Consent still gates at
      // the browser layer (held/dropped wording), and the relay re-checks it
      // server-side for every send, including dropped ones.
      const sb = buildServerBuilt(s, name, params, userData);
      const a = allowed(s.platform);
      if (a === null) {
        held.push({ eventId, s, b: sb });
        return { platform: s.platform, code: sb.code, status: "held" as const, note: "Held until consent is answered.", channel: "server" as const, server: { status: "pending" as const, eventId, endpoint: serverEndpointPreview(s) }, ec: sb.ecAttached ? { attached: true, emPresent: false, errors: [] } : null, am: sb.amAttached ? { attached: true, emPresent: !!sb.amEmailAttached, externalIdPresent: !!sb.amExternalIdAttached } : null };
      }
      return execute(eventId, s, sb);
    }
    const b = build(s, name, params, userData);
    const a = allowed(s.platform);
    if (a === null) {
      held.push({ eventId, s, b });
      return { platform: s.platform, code: b.code, status: "held", note: "Held until the visitor answers the consent banner.", ec: b.ecAttached ? { attached: true, emPresent: false, errors: [] } : null, am: b.amAttached ? { attached: true, emPresent: false, externalIdPresent: false } : null };
    }
    if (a === false) return { platform: s.platform, code: b.code, status: "dropped", note: "Not sent: visitor declined this consent category." };
    return execute(eventId, s, b);
  });
}
