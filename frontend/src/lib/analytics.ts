// Real, hardcoded vendor integrations. Each enabled platform loads its own official
// snippet/script and receives every funnel event through its native API.
import type { Consent, Dispatch, KeyValue, Platform, PlatformSetting } from "@/lib/types";
import { googleConsentSignals, purposeDecision } from "@/lib/consent";
import { GOOGLE_TAG_PLATFORMS, PLATFORM_PURPOSES } from "@/lib/platformConsent";
import { expectHit, installNetMon, isPlatformBlocked as isSimBlocked, param, setGoogleTagGatewayUrl, word } from "@/lib/netmon";
import { StatsigClient } from "@statsig/js-client";
import { readAdobeVisitorId, readHeapVisitorId, readMoEngageDeviceId, readPiwikVisitorId } from "@/lib/analyticsIdentity";

export { GOOGLE_TAG_PLATFORMS, PLATFORM_PURPOSES } from "@/lib/platformConsent";

type Params = Record<string, unknown>;
type Item = { item_id: string; item_name: string; price: number; quantity: number };
// Vendor globals are untyped third-party objects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const w = window as unknown as Record<string, any>;

/** Platforms grouped by what they do — drives the Config page sections and the global ordering. */
export const PLATFORM_GROUPS: { id: string; title: string; blurb: string; platforms: Platform[] }[] = [
  { id: "web", title: "Web Analytics", blurb: "", platforms: ["ga4", "adobe", "piwikpro", "matomo", "umami", "plausible", "simpleanalytics", "rybbit", "goatcounter"] },
  { id: "tagcdp", title: "Tag Management, CDP & Data Pipelines", blurb: "", platforms: ["gtm", "tealium", "segment", "treasuredata", "snowplow", "elevar"] },
  { id: "product", title: "Product Analytics", blurb: "", platforms: ["mixpanel", "amplitude", "posthog", "heap", "openpanel"] },
  { id: "replay", title: "Session Replay & Heatmaps", blurb: "", platforms: ["clarity", "fullstory"] },
  { id: "engagement", title: "Customer Engagement", blurb: "", platforms: ["braze", "moengage", "insider", "klaviyo", "clevertap", "onesignal", "d365", "salesforcedatacloud", "salesforcemc"] },
  { id: "experimentation", title: "Experimentation", blurb: "", platforms: ["abtasty", "statsig"] },
  { id: "ads", title: "Ad Pixels & Conversion Tags", blurb: "", platforms: ["googleads", "bingads", "fbpixel", "snappixel", "tiktok", "linkedin", "openai", "spotify", "triplewhale"] },
];
export const PLATFORM_ORDER: Platform[] = PLATFORM_GROUPS.flatMap((g) => g.platforms);

/** Platforms with a session-replay feature and their default (replay-first tools default on). */
export const REPLAY_DEFAULT: Partial<Record<Platform, boolean>> = {
  clarity: true, fullstory: true, mixpanel: false, amplitude: false, posthog: false, matomo: false, heap: false,
};
export const REPLAY_HINT: Partial<Record<Platform, string>> = {
  clarity: "Replay is Clarity's core — an unsampled or off session calls clarity('stop'), which also stops its events.",
  fullstory: "_fs_capture_on_startup follows the per-session sample roll — when false Fullstory captures nothing, events included.",
  mixpanel: "Native: record_sessions_percent = sample rate.",
  amplitude: "Native: Session Replay plugin with sampleRate = rate / 100.",
  posthog: "Sampled per session here → disable_session_recording when not picked.",
  matomo: "Sampled per session here; needs the Heatmap & Session Recording plugin.",
  heap: "Heap's disableSessionReplay option turns replay off for sessions outside the selected sample.",
};
export const replayOn = (s: PlatformSetting) => s.session_replay ?? REPLAY_DEFAULT[s.platform] ?? false;
export const replaySample = (s: PlatformSetting) => s.replay_sample ?? 100;
/** Native sampling (SDK option) vs. per-session dice roll done here for SDKs without a client-side rate. */
export const NATIVE_SAMPLING: Partial<Record<Platform, boolean>> = { mixpanel: true, amplitude: true };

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
    .filter((s) => loaded[s.platform] && REPLAY_DEFAULT[s.platform] !== undefined && replayOn(s))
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
  identifiers: { name: string; value: string | null }[];
  unavailableReason?: string;
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  const value = document.cookie.split(";").map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
  return value || null;
}

export async function readPlatformIdentity(platform: Platform, analyticsId: string): Promise<PlatformIdentity> {
  switch (platform) {
    case "ga4": {
      const clientId = await within(new Promise<unknown>((resolve) => {
        if (typeof w.gtag !== "function") return resolve(null);
        w.gtag("get", analyticsId, "client_id", (value: unknown) => resolve(value));
      }));
      const gaCookie = readCookie("_ga");
      const cookieClientId = gaCookie?.split(".").slice(-2).join(".");
      return { identifiers: [{ name: "client_id", value: str(clientId) ?? cookieClientId ?? null }] };
    }
    case "mixpanel":
      return {
        identifiers: [
          { name: "distinct_id", value: str(w.mixpanel?.get_distinct_id?.()) },
          { name: "device_id", value: str(w.mixpanel?.get_property?.("$device_id")) },
        ],
      };
    case "amplitude":
      return { identifiers: [{ name: "device_id", value: str(w.amplitude?.getDeviceId?.()) }] };
    case "posthog":
      return {
        identifiers: [
          { name: "distinct_id", value: str(w.posthog?.get_distinct_id?.()) },
          { name: "device_id", value: str(w.posthog?.get_property?.("$device_id")) },
        ],
      };
    case "matomo":
      return { identifiers: [{ name: "visitor_id", value: str(w.Matomo?.getAsyncTracker?.()?.getVisitorId?.()) ?? readPiwikVisitorId(document.cookie, analyticsId) }] };
    case "piwikpro":
      return { identifiers: [{ name: "visitor_id", value: readPiwikVisitorId(document.cookie, analyticsId) }] };
    case "segment":
      return { identifiers: [{ name: "anonymousId", value: str(w.analytics?.user?.()?.anonymousId?.()) }] };
    case "braze":
      return { identifiers: [{ name: "device_id", value: str(w.braze?.getDeviceId?.()) }] };
    case "heap":
      return { identifiers: [{ name: "heap_user_id", value: readHeapVisitorId(document.cookie, analyticsId) }] };
    case "adobe": {
      const identity = typeof w.alloy === "function"
        ? await within(Promise.resolve().then(() => w.alloy("getIdentity")).catch(() => null))
        : null;
      const ecid = str(identity?.identity?.ECID);
      const cookieIdentity = readAdobeVisitorId(document.cookie);
      return {
        identifiers: [{
          name: ecid ? "ECID" : cookieIdentity?.name ?? "ECID",
          value: ecid ?? cookieIdentity?.value ?? null,
        }],
      };
    }
    case "clarity": {
      const metadata = await within(new Promise<{ userId?: string } | null>((resolve) => {
        if (typeof w.clarity !== "function") return resolve(null);
        w.clarity("metadata", (value: { userId?: string } | null) => resolve(value), false, true, true);
      }));
      const clarityCookie = readCookie("_clck")?.split("|")[0] ?? null;
      return { identifiers: [{ name: "userId", value: str(metadata?.userId) ?? clarityCookie }] };
    }
    case "fbpixel":
      return { identifiers: [{ name: "browser_id", value: readCookie("_fbp") }] };
    case "tiktok":
      return { identifiers: [{ name: "browser_id", value: readCookie("_ttp") }] };
    case "bingads":
      return { identifiers: [{ name: "visitor_id", value: readCookie("_uetvid")?.split("|")[0] ?? null }] };
    case "snappixel":
      return { identifiers: [{ name: "browser_id", value: readCookie("_scid") }] };
    case "clevertap": {
      const cleverTapId = await within(new Promise<unknown>((resolve) => {
        if (typeof w.clevertap?.getCleverTapID !== "function") return resolve(null);
        w.clevertap.getCleverTapID((value: unknown) => resolve(value));
      }));
      return { identifiers: [{ name: "clevertap_id", value: str(cleverTapId) }] };
    }
    case "onesignal":
      return { identifiers: [{ name: "onesignalId", value: str(w.__onesignal?.User?.onesignalId) }] };
    case "moengage":
      return { identifiers: [{ name: "device_id", value: readMoEngageDeviceId(document.cookie) }] };
    case "goatcounter":
      return {
        identifiers: [],
        unavailableReason: "GoatCounter keeps its visitor UUID server-side for an 8-hour session; it is not exposed to the browser.",
      };
    case "gtm":
    case "umami":
    case "simpleanalytics":
    case "plausible":
    case "rybbit":
    case "fullstory":
    case "openai":
    case "snowplow":
    case "tealium":
    case "treasuredata":
    case "triplewhale":
    case "elevar":
    case "insider":
    case "klaviyo":
    case "openpanel":
    case "d365":
    case "salesforcedatacloud":
    case "salesforcemc":
    case "abtasty":
    case "statsig":
    case "spotify":
    case "googleads":
    case "linkedin":
      return { identifiers: [] };
  }
}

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
  { label: string; short: string; idLabel: string; placeholder: string; description: string; extraLabel?: string; extraPlaceholder?: string }
> = {
  ga4: { label: "Google Analytics 4", short: "GA4", idLabel: "Measurement ID", placeholder: "G-XXXXXXX", description: "Hardcoded gtag.js · gtag('event', name, params)" },
  gtm: { label: "GA4 via Google Tag Manager", short: "GTM", idLabel: "Container ID", placeholder: "GTM-XXXXXXX", description: "GTM container · dataLayer.push with GA4 ecommerce object" },
  mixpanel: { label: "Mixpanel", short: "Mixpanel", idLabel: "Project Token", placeholder: "XXXXXXX", description: "Hardcoded snippet · mixpanel.track(name, props)" },
  amplitude: { label: "Amplitude", short: "Amplitude", idLabel: "API Key", placeholder: "XXXXXXX", description: "Browser SDK 2 · amplitude.track(type, props)" },
  posthog: { label: "PostHog", short: "PostHog", idLabel: "Project API Key", placeholder: "phc_XXXXXXX", description: "Hardcoded snippet · posthog.capture(name, props)", extraLabel: "API host (optional)", extraPlaceholder: "https://us.i.posthog.com" },
  umami: { label: "Umami", short: "Umami", idLabel: "Website ID", placeholder: "XXXXXXXX-XXXX-…", description: "Tracker script · umami.track(name, data)", extraLabel: "Script URL (optional)", extraPlaceholder: "https://cloud.umami.is/script.js" },
  fbpixel: { label: "Meta (Facebook) Pixel", short: "Meta Pixel", idLabel: "Pixel ID", placeholder: "123456789012345", description: "fbevents.js · fbq('track', StandardEvent, params)" },
  tiktok: { label: "TikTok Pixel", short: "TikTok", idLabel: "Pixel ID", placeholder: "C4XXXXXXXXXXXX", description: "TikTok pixel · ttq.track(StandardEvent, params)" },
  matomo: { label: "Matomo", short: "Matomo", idLabel: "Site ID", placeholder: "1", description: "Hardcoded _paq · trackEvent / ecommerce API", extraLabel: "Matomo URL", extraPlaceholder: "https://yourname.matomo.cloud/" },
  simpleanalytics: { label: "Simple Analytics", short: "Simple", idLabel: "Hostname", placeholder: "shop.example.com", description: "latest.js · sa_event(name, metadata)" },
  plausible: { label: "Plausible", short: "Plausible", idLabel: "Domain", placeholder: "shop.example.com", description: "script.manual.js · plausible(name, { props, revenue })", extraLabel: "Script URL (optional)", extraPlaceholder: "https://plausible.io/js/script.manual.js" },
  rybbit: { label: "Rybbit", short: "Rybbit", idLabel: "Site ID", placeholder: "123", description: "script.js · rybbit.event(name, props)", extraLabel: "Script URL (optional)", extraPlaceholder: "https://app.rybbit.io/api/script.js" },
  adobe: { label: "Adobe Analytics (Web SDK)", short: "Adobe", idLabel: "Datastream ID", placeholder: "xxxxxxxx-xxxx-xxxx-…", description: "alloy.js · alloy('sendEvent', { xdm, data })", extraLabel: "IMS Org ID", extraPlaceholder: "ABC123@AdobeOrg" },
  braze: { label: "Braze", short: "Braze", idLabel: "Web SDK API Key", placeholder: "xxxxxxxx-xxxx-…", description: "Web SDK · braze.logCustomEvent / logPurchase", extraLabel: "SDK endpoint (optional)", extraPlaceholder: "sdk.iad-01.braze.com" },
  moengage: { label: "MoEngage", short: "MoEngage", idLabel: "Workspace (App) ID", placeholder: "ABCD1234EFGH", description: "Web SDK · Moengage.track_event(name, attrs)", extraLabel: "Data center (optional)", extraPlaceholder: "DC_1" },
  segment: { label: "Twilio Segment", short: "Segment", idLabel: "Write Key", placeholder: "aBcD1234…", description: "analytics.js · analytics.track(Spec event, props)" },
  clarity: { label: "Microsoft Clarity", short: "Clarity", idLabel: "Project ID", placeholder: "abcd1234ef", description: "Clarity tag · clarity('event', name) + clarity('set', key, value)" },
  fullstory: { label: "Fullstory", short: "Fullstory", idLabel: "Org ID", placeholder: "o-1ABC2D-na1", description: "FS v2 snippet · FS('trackEvent', { name, properties })" },
  openai: { label: "OpenAI Ads Pixel", short: "OpenAI", idLabel: "Pixel ID", placeholder: "Xk3PqR8mZt2vLn7fHs5yBa", description: "oaiq.min.js · oaiq('measure', event, { type: 'contents', … })" },
  snowplow: { label: "Snowplow", short: "Snowplow", idLabel: "Collector endpoint", placeholder: "collector.example.com", description: "sp.js v3 · snowplow('trackStructEvent', { category, action, … })", extraLabel: "App ID (optional)", extraPlaceholder: "aura-shop" },
  tealium: { label: "Tealium iQ", short: "Tealium", idLabel: "account/profile/env", placeholder: "acme/main/dev", description: "utag.js · utag.link({ tealium_event, product_id: […] })" },
  treasuredata: { label: "Treasure Data", short: "Treasure", idLabel: "Write-only API key", placeholder: "1234/abcd…", description: "td-js-sdk · td.trackEvent(table, record)", extraLabel: "Database (optional)", extraPlaceholder: "aura_demo" },
  triplewhale: { label: "Triple Whale (Triple Pixel)", short: "Triple Whale", idLabel: "Shop domain", placeholder: "yourshop.myshopify.com", description: "TriplePixel('AddToCart' | 'Purchase' | 'custom', …)", extraLabel: "Pixel loader URL (from Triple Whale)", extraPlaceholder: "https://…/triplepixel.js" },
  elevar: { label: "Elevar", short: "Elevar", idLabel: "Elevar config ID", placeholder: "a1b2c3…", description: "ElevarDataLayer.push({ event: 'dl_add_to_cart', ecommerce })", extraLabel: "Elevar script URL (headless)", extraPlaceholder: "https://shopify-gtm-suite.getelevar.com/…" },
  piwikpro: { label: "Piwik PRO", short: "Piwik PRO", idLabel: "Site / App ID", placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-…", description: "ppms.js · _paq ecommerceAddToCart / ecommerceOrder / trackEvent", extraLabel: "Account URL", extraPlaceholder: "https://yourname.piwik.pro/" },
  heap: { label: "Heap", short: "Heap", idLabel: "Environment ID", placeholder: "1234567890", description: "Heap v5 · heap.track(name, props) + addUserProperties" },
  insider: { label: "Insider One", short: "Insider", idLabel: "Partner ID", placeholder: "1234567", description: "Insider Web SDK · custom_event queue", extraLabel: "Partner name (required)", extraPlaceholder: "your-partner-name" },
  klaviyo: { label: "Klaviyo", short: "Klaviyo", idLabel: "Public API key", placeholder: "AbC123", description: "Onsite JavaScript API · klaviyo.track(event, properties)" },
  clevertap: { label: "CleverTap", short: "CleverTap", idLabel: "Account ID", placeholder: "ABC-123", description: "Web SDK · clevertap.event.push(event, properties)", extraLabel: "Region (optional)", extraPlaceholder: "in1" },
  goatcounter: { label: "GoatCounter", short: "GoatCounter", idLabel: "Count endpoint", placeholder: "https://shop.goatcounter.com/count", description: "count.js · goatcounter.count({ path, event: true })" },
  openpanel: { label: "OpenPanel", short: "OpenPanel", idLabel: "Client ID", placeholder: "op_demo123", description: "OpenPanel JS · op('track', event, properties)" },
  onesignal: { label: "OneSignal", short: "OneSignal", idLabel: "App ID", placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", description: "Web SDK v16 · OneSignal.User.trackEvent(event, properties)" },
  d365: { label: "Microsoft Dynamics 365 Customer Insights - Journeys", short: "Microsoft D365", idLabel: "Web tracking script URL", placeholder: "https://…/webtracking.js", description: "Customer Insights web tracking · page-view activity only; no ecommerce events" },
  salesforcedatacloud: { label: "Salesforce Data Cloud", short: "Data Cloud", idLabel: "Web SDK script URL", placeholder: "https://cdn.c360a.salesforce.com/beacon/c360a/…/scripts/c360a.min.js", description: "Data Cloud Web SDK · SalesforceInteractions.sendEvent" },
  salesforcemc: { label: "Salesforce Marketing Cloud Engagement", short: "Marketing Cloud", idLabel: "Web Collect tracking script URL", placeholder: "https://…/web-collect.js", description: "Web Collect · page-view activity only; no ecommerce events" },
  abtasty: { label: "AB Tasty", short: "AB Tasty", idLabel: "Tag identifier", placeholder: "1234567", description: "AB Tasty hosted tag · CTA assignment and experiment events", extraLabel: "CTA campaign ID (required)", extraPlaceholder: "246802" },
  statsig: { label: "Statsig", short: "Statsig", idLabel: "Client SDK key", placeholder: "client-…", description: "Statsig JavaScript SDK · assigns the hero CTA experiment and logs events" },
  bingads: { label: "Microsoft Advertising (Bing) UET", short: "Bing UET", idLabel: "UET tag ID", placeholder: "12345678", description: "Microsoft UET tag · event goals and purchase revenue" },
  snappixel: { label: "Snap Pixel", short: "Snap Pixel", idLabel: "Pixel ID", placeholder: "12345678-ABCD-1234-EFGH-1234567890AB", description: "Snap Pixel · ecommerce standard and custom events" },
  spotify: { label: "Spotify Ads Pixel", short: "Spotify", idLabel: "Pixel ID", placeholder: "1234567890", description: "Spotify Pixel · view, cart, checkout, and purchase events" },
  googleads: { label: "Google Ads Conversion Tracking", short: "Google Ads", idLabel: "Conversion ID", placeholder: "AW-123456789", description: "Google tag · sends Purchase conversions only", extraLabel: "Purchase conversion label (required)", extraPlaceholder: "AbCDefGhIjK" },
  linkedin: { label: "LinkedIn Insight Tag", short: "LinkedIn", idLabel: "Partner ID", placeholder: "1234567", description: "Insight Tag page tracking · lintrk conversion on purchase", extraLabel: "Purchase conversion ID (optional)", extraPlaceholder: "9876543" },
};

export const kvToObject = (kvs: KeyValue[]): Params =>
  Object.fromEntries(kvs.filter((kv) => kv.key.trim()).map((kv) => [kv.key.trim(), kv.value]));

/** Build the first-party Google tag loader URL for a configured gateway base path. */
export function googleTagScriptUrl(gatewayBase: string, script: "gtm.js" | "gtag/js", id: string): string {
  const url = new URL(gatewayBase);
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error("Google Tag Gateway URL must be an HTTPS base URL without query parameters");
  }
  const basePath = url.pathname.replace(/\/(?:gtm\.js|gtag\/js)\/?$/, "").replace(/\/+$/, "");
  url.pathname = `${basePath}/${script}`;
  url.search = "";
  url.hash = "";
  url.searchParams.set("id", id);
  return url.toString();
}

// ---------- official loader snippets (also shown on the Config page) ----------
const MIXPANEL_SNIPPET = `(function(f,b){if(!b.__SV){var e,g,i,h;window.mixpanel=b;b._i=[];b.init=function(e,f,c){function g(a,d){var b=d.split(".");2==b.length&&(a=a[b[0]],d=b[1]);a[d]=function(){a.push([d].concat(Array.prototype.slice.call(arguments,0)))}}var a=b;"undefined"!==typeof c?a=b[c]=[]:c="mixpanel";a.people=a.people||[];a.toString=function(a){var d="mixpanel";"mixpanel"!==c&&(d+="."+c);a||(d+=" (stub)");return d};a.people.toString=function(){return a.toString(1)+".people (stub)"};i="disable time_event track track_pageview track_links track_forms track_with_groups add_group set_group remove_group register register_once alias unregister identify name_tag set_config reset opt_in_tracking opt_out_tracking has_opted_in_tracking has_opted_out_tracking clear_opt_in_out_tracking start_batch_senders people.set people.set_once people.unset people.increment people.append people.union people.track_charge people.clear_charges people.delete_user people.remove".split(" ");for(h=0;h<i.length;h++)g(a,i[h]);b._i.push([e,f,c])};b.__SV=1.2;e=f.createElement("script");e.type="text/javascript";e.async=!0;e.src="https://cdn.mxpnl.com/libs/mixpanel-2-latest.min.js";g=f.getElementsByTagName("script")[0];g.parentNode.insertBefore(e,g)}})(document,window.mixpanel||[]);`;

const POSTHOG_SNIPPET = `!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags on onFeatureFlags onSessionId identify setPersonProperties group resetGroups reset get_distinct_id getGroups get_session_id alias set_config startSessionRecording stopSessionRecording opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);`;

const FB_SNIPPET = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');`;

const TIKTOK_SNIPPET = `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)}}(window,document,'ttq');`;

const SNAP_PIXEL_SNIPPET = `!function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var r=t.createElement("script");r.async=!0;r.src=n;var s=t.getElementsByTagName("script")[0];s.parentNode.insertBefore(r,s)}(window,document,"https://sc-static.net/scevent.min.js");`;

const SPOTIFY_SNIPPET = `(function(w,d){w.spdt=w.spdt||function(){(w.spdt.q=w.spdt.q||[]).push(arguments)};var s=d.createElement("script");s.async=true;s.src="https://pixel.byspotify.com/ping.min.js";var x=d.getElementsByTagName("script")[0];x.parentNode.insertBefore(s,x)})(window,document);`;

const LINKEDIN_LOADER = `(function(l){if(!l){window.lintrk=function(a,b){window.lintrk.q.push([a,b])};window.lintrk.q=[]}var s=document.getElementsByTagName("script")[0];var b=document.createElement("script");b.type="text/javascript";b.async=true;b.src="https://snap.licdn.com/li.lms-analytics/insight.min.js";s.parentNode.insertBefore(b,s);})(window.lintrk);`;

const MATOMO_URL = "https://demo.matomo.cloud/";
const SA_SRC = "https://scripts.simpleanalyticscdn.com/latest.js";
const PLAUSIBLE_SRC = "https://plausible.io/js/script.manual.js";
const RYBBIT_SRC = "https://app.rybbit.io/api/script.js";
const ALLOY_SRC = "https://cdn1.adoberesources.net/alloy/2.24.0/alloy.min.js";
const ALLOY_STUB = `!function(n,o){o.forEach(function(o){n[o]||((n.__alloyNS=n.__alloyNS||[]).push(o),n[o]=function(){var u=arguments;return new Promise(function(i,l){n[o].q.push([i,l,u])})},n[o].q=[])})}(window,["alloy"]);`;
const BRAZE_SRC = "https://js.appboycdn.com/web-sdk/5.6/braze.min.js";
const BRAZE_URL = "sdk.iad-01.braze.com";
const MOE_SRC = "https://cdn.moengage.com/webpush/moe_webSdk.min.latest.js";
const GOATCOUNTER_SRC = "https://gc.zgo.at/count.js";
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

// ---------- user-profile mapping for ad pixels (only documented keys are accepted) ----------
const FB_KEYS: Record<string, string> = { user_id: "external_id", external_id: "external_id", email: "em", phone: "ph", first_name: "fn", last_name: "ln", city: "ct", state: "st", zip: "zp", postal_code: "zp", country: "country", gender: "ge", birthday: "db" };
const TT_KEYS: Record<string, string> = { user_id: "external_id", external_id: "external_id", email: "email", phone: "phone_number", phone_number: "phone_number" };
function mapKeys(user: Params, keys: Record<string, string>, normalise = false): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(user)) {
    const mk = keys[k.toLowerCase()];
    if (mk) out[mk] = normalise && typeof v === "string" ? v.toLowerCase().replace(/\s+/g, "") : v;
  }
  return out;
}
const unmapped = (user: Params, keys: Record<string, string>) => Object.keys(user).filter((k) => !keys[k.toLowerCase()]);
export const fbUser = (user: Params) => mapKeys(user, FB_KEYS, true);
export const ttUser = (user: Params) => mapKeys(user, TT_KEYS);

/** Human-readable install code for the Config page preview. */
export function installCode(s: PlatformSetting, user: Params, consentMode = false, gatewayUrl: string | null = null): string {
  const base = installCodeBase(s, user, consentMode, gatewayUrl);
  return REPLAY_DEFAULT[s.platform] === undefined ? base : `${base}\n<!-- session replay: ${replayOn(s) ? `ON · ${replaySample(s)}% of sessions` : "OFF"} — ${REPLAY_HINT[s.platform]} -->`;
}

function installCodeBase(s: PlatformSetting, user: Params, consentMode: boolean, gatewayUrl: string | null): string {
  const cm = consentMode
    ? `\n  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', personalization_storage: 'denied', functionality_storage: 'granted', security_storage: 'granted', wait_for_update: 500 });`
    : "";
  const id = s.analytics_id || PLATFORM_META[s.platform].placeholder;
  const uid = user.user_id as string | undefined;
  switch (s.platform) {
    case "ga4":
      return `<script async src="${gatewayUrl ? googleTagScriptUrl(gatewayUrl, "gtag/js", id) : `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n  gtag('js', new Date());\n  gtag('config', '${id}', { send_page_view: false${uid ? `, user_id: '${uid}'` : ""} });${hasKeys(user) ? `\n  gtag('set', 'user_properties', ${JSON.stringify(user)});` : ""}\n</script>`;
    case "googleads": {
      const label = s.extra || "PURCHASE_CONVERSION_LABEL";
      return `<script async src="${gatewayUrl ? googleTagScriptUrl(gatewayUrl, "gtag/js", id) : `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n  gtag('js', new Date());\n  gtag('config', ${JSON.stringify(id)});\n  function reportGoogleAdsPurchase(value, currency, transactionId) {\n    gtag('event', 'conversion', { send_to: ${JSON.stringify(`${id}/${label}`)}, value, currency, transaction_id: transactionId });\n  }\n  // Call reportGoogleAdsPurchase with confirmed order values.\n</script>`;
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
      return `${cm ? `<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}${cm}\n</script>\n` : ""}<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':\nnew Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],\nj=d.createElement(s);j.async=true;j.src=${JSON.stringify(loader)};\nf.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');</script>${hasKeys(user) ? `\n<script>dataLayer.push({ event: 'user_properties', user_properties: ${JSON.stringify(user)} });</script>` : ""}`;
    }
    case "mixpanel":
      return `<script>/* Mixpanel JS snippet */</script>\n<script>\n  mixpanel.init('${id}', { track_pageview: false });${uid ? `\n  mixpanel.identify('${uid}');` : ""}${hasKeys(user) ? `\n  mixpanel.people.set(${JSON.stringify(user)});` : ""}\n</script>`;
    case "amplitude":
      return `<script src="${AMPLITUDE_SRC}"></script>\n<script>\n  amplitude.init('${id}', { autocapture: false });${uid ? `\n  amplitude.setUserId('${uid}');` : ""}${hasKeys(user) ? `\n  const identify = new amplitude.Identify();\n${Object.entries(user).map(([k, v]) => `  identify.set('${k}', ${JSON.stringify(v)});`).join("\n")}\n  amplitude.identify(identify);` : ""}\n</script>`;
    case "posthog":
      return `<script>/* PostHog JS snippet */</script>\n<script>\n  posthog.init('${id}', { api_host: '${s.extra || POSTHOG_HOST}' });${hasKeys(user) ? (uid ? `\n  posthog.identify('${uid}', ${JSON.stringify(user)});` : `\n  posthog.setPersonProperties(${JSON.stringify(user)});`) : ""}\n</script>`;
    case "umami":
      return `<script defer src="${s.extra || UMAMI_SRC}"\n  data-website-id="${id}"></script>${hasKeys(user) ? `\n<script>umami.identify(${JSON.stringify(user)});</script>` : ""}`;
    case "fbpixel":
      return `<script>/* Meta Pixel base code */</script>\n<script>\n  fbq('init', '${id}'${hasKeys(fbUser(user)) ? `, ${JSON.stringify(fbUser(user))}` : ""});\n  fbq('track', 'PageView');\n</script>`;
    case "tiktok":
      return `<script>/* TikTok Pixel base code */</script>\n<script>\n  ttq.load('${id}');\n  ttq.page();${hasKeys(ttUser(user)) ? `\n  ttq.identify(${JSON.stringify(ttUser(user))});` : ""}\n</script>`;
    case "matomo":
      return `<script>\n  var _paq = window._paq = window._paq || [];${uid ? `\n  _paq.push(['setUserId', '${uid}']);` : ""}\n  _paq.push(['trackPageView']);\n  _paq.push(['enableLinkTracking']);\n  _paq.push(['setTrackerUrl', '${s.extra || MATOMO_URL}matomo.php']);\n  _paq.push(['setSiteId', '${id}']);\n</script>\n<script async src="${s.extra || MATOMO_URL}matomo.js"></script>`;
    case "simpleanalytics":
      return `<script async src="${SA_SRC}" data-hostname="${id}"></script>\n<!-- events: sa_event(name, metadata) · no user profiles (privacy-first) -->`;
    case "plausible":
      return `<script defer data-domain="${id}" src="${s.extra || PLAUSIBLE_SRC}"></script>\n<script>window.plausible = window.plausible || function() { (window.plausible.q = window.plausible.q || []).push(arguments) };\n  plausible('pageview');</script>`;
    case "rybbit":
      return `<script src="${s.extra || RYBBIT_SRC}" data-site-id="${id}" defer></script>${uid ? `\n<script>rybbit.identify('${uid}', ${JSON.stringify(user)});</script>` : ""}`;
    case "adobe":
      return `<script>/* Adobe Web SDK base code */</script>\n<script async src="${ALLOY_SRC}"></script>\n<script>\n  alloy('configure', { datastreamId: '${id}', orgId: '${s.extra || "ABC123@AdobeOrg"}' });\n  alloy('sendEvent', { xdm: { eventType: 'web.webpagedetails.pageViews' } });\n</script>`;
    case "braze":
      return `<script src="${BRAZE_SRC}"></script>\n<script>\n  braze.initialize('${id}', { baseUrl: '${s.extra || BRAZE_URL}' });${uid ? `\n  braze.changeUser('${uid}');` : ""}\n  braze.openSession();\n</script>`;
    case "moengage":
      return `<script src="${MOE_SRC}"></script>\n<script>\n  window.Moengage = moe({ app_id: '${id}', cluster: '${s.extra || "DC_1"}' });${uid ? `\n  Moengage.add_unique_user_id('${uid}');` : ""}\n</script>`;
    case "openai":
      return `<script>/* OpenAI Ads pixel loader → bzrcdn.openai.com/sdk/oaiq.min.js */</script>\n<script>\n  oaiq('init', { pixelId: '${id}' });\n  oaiq('measure', 'page_viewed');\n</script>`;
    case "snowplow":
      return `<script>/* Snowplow sp.js v3 loader */</script>\n<script>\n  snowplow('newTracker', 'sp', '${id}', { appId: '${s.extra || "aura-shop"}', eventMethod: 'post' });${uid ? `\n  snowplow('setUserId', '${uid}');` : ""}\n  snowplow('trackPageView');\n</script>`;
    case "tealium": {
      const [a, pr, env] = id.split("/");
      return `<script>\n  window.utag_cfg_ovrd = { noview: true };\n  window.utag_data = ${JSON.stringify(user)};\n</script>\n<script async src="https://tags.tiqcdn.com/utag/${a}/${pr || "main"}/${env || "dev"}/utag.js"></script>`;
    }
    case "treasuredata":
      return `<script>/* td-js-sdk loader */</script>\n<script>\n  var td = new Treasure({ database: '${s.extra || "aura_demo"}', writeKey: '${id}', host: 'us01.records.in.treasuredata.com' });${hasKeys(user) ? `\n  td.set('$global', ${JSON.stringify(user)});` : ""}\n  td.trackPageview('pageviews');\n</script>`;
    case "triplewhale":
      return `<script>\n  window.TriplePixelData = { TripleName: '${id}', plat: 'CUSTOM', isHeadless: true };\n  // paste the Triple Pixel loader from your Triple Whale dashboard${s.extra ? `: ${s.extra}` : ""}\n  TriplePixel('pageLoad');\n</script>`;
    case "elevar":
      return `<script>\n  window.ElevarDataLayer = window.ElevarDataLayer || [];${hasKeys(user) ? `\n  ElevarDataLayer.push({ event: 'dl_user_data', user_properties: ${JSON.stringify(user)} });` : ""}\n</script>${s.extra ? `\n<script type="module" src="${s.extra}"></script>` : "\n<!-- add your Elevar headless script URL -->"}`;
    case "segment":
      return `<script>/* Segment analytics.js snippet */</script>\n<script>\n  analytics.load('${id}');\n  analytics.page();${uid ? `\n  analytics.identify('${uid}', ${JSON.stringify(user)});` : ""}\n</script>`;
    case "clarity":
      return `<script>/* Clarity tag */ (window,document,"clarity","script","${id}");</script>${uid ? `\n<script>clarity('identify', '${uid}');</script>` : ""}`;
    case "fullstory":
      return `<script>\n  window['_fs_host'] = 'fullstory.com';\n  window['_fs_script'] = 'edge.fullstory.com/s/fs.js';\n  window['_fs_org'] = '${id}';\n  window['_fs_namespace'] = 'FS';\n  window['_fs_capture_on_startup'] = ${replayOn(s)};\n</script>\n<script>/* Fullstory v2 snippet */</script>${uid ? `\n<script>FS('setIdentity', { uid: '${uid}' });</script>` : ""}`;
    case "piwikpro": {
      const base = s.extra || PIWIK_URL;
      return `<script>\n  var _paq = window._paq = window._paq || [];${uid ? `\n  _paq.push(['setUserId', '${uid}']);` : ""}\n  _paq.push(['trackPageView'], ['enableLinkTracking']);\n  _paq.push(['setTrackerUrl', '${base}ppms.php'], ['setSiteId', '${id}']);\n</script>\n<script async src="${base}ppms.js"></script>`;
    }
    case "heap": {
      const rate = replaySample(s);
      const sampling = replayOn(s)
        ? `var heapReplayRate = ${rate};\n  var heapReplayKey = 'aura.replay.heap';\n  var heapReplayChoice = sessionStorage.getItem(heapReplayKey);\n  if (!heapReplayChoice || !heapReplayChoice.startsWith(heapReplayRate + ':')) {\n    heapReplayChoice = heapReplayRate + ':' + (Math.random() * 100 < heapReplayRate ? '1' : '0');\n    sessionStorage.setItem(heapReplayKey, heapReplayChoice);\n  }\n  heap.load('${id}', { disableSessionReplay: heapReplayChoice.endsWith(':0') });`
        : `heap.load('${id}', { disableSessionReplay: true });`;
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
      return `<script src="${ONESIGNAL_SRC}" defer></script>\n<script>\n  window.OneSignalDeferred = window.OneSignalDeferred || [];\n  OneSignalDeferred.push(async function(OneSignal) {\n    await OneSignal.init({ appId: '${id}' });\n    ${uid ? `await OneSignal.login('${uid}');\n    OneSignal.User.trackEvent('example_event', { source: 'sandbox-dummy-commerce' });` : "// Custom Events require a logged-in OneSignal user; call OneSignal.login(externalId) first."}\n  });\n</script>`;
    case "d365":
      return `<script async src="${id}"></script>\n<!-- Customer Insights - Journeys web tracking records page activity; no generic ecommerce event API is exposed here. -->`;
    case "salesforcedatacloud":
      return `<script async src="${id}"></script>\n<script>\n  window.trackDataCloudInteraction = function(name, properties) {\n    SalesforceInteractions.sendEvent({ interaction: { name: name, ...properties } });\n  };\n  // Call after the Web SDK loads, using fields from your Data Cloud event schema.\n</script>`;
    case "salesforcemc":
      return `<script async src="${id}"></script>\n<!-- Marketing Cloud Engagement Web Collect records page activity; ecommerce event collection is not sent by this integration. -->`;
    case "abtasty":
      return `<script src="https://try.abtasty.com/${encodeURIComponent(id)}.js"></script>\n<script>\n  const campaignId = ${JSON.stringify(s.extra || "CAMPAIGN_ID")};\n  const campaign = ABTasty.getTestsOnPage(Number(campaignId))?.[campaignId];\n  const variant = String(campaign?.variationName || "").toLowerCase();\n  if (campaign?.name?.toLowerCase() === "hero_cta_v1" && ["control", "treatment"].includes(variant)) {\n    abtasty.send("event", { ec: "Action Tracking", ea: "experiment_exposure", el: "hero_cta_v1:" + variant, ev: 1 });\n  } else {\n    console.warn("No supported hero_cta_v1 AB Tasty variation was assigned.");\n  }\n</script>`;
    case "statsig":
      return `<script type="module">\n  import StatsigClient from "https://esm.sh/@statsig/js-client@3.33.8";\n  const statsig = new StatsigClient(${JSON.stringify(id)}, { userID: ${JSON.stringify(uid || "anonymous-visitor")} });\n  await statsig.initializeAsync();\n  const experiment = statsig.getExperiment("hero_cta_v1");\n  const configuredVariant = String(experiment.get("variant", "")).toLowerCase();\n  const groupName = String(experiment.groupName || "").toLowerCase();\n  const variant = configuredVariant || groupName;\n  if (variant === "control" || variant === "treatment") {\n    statsig.logEvent("experiment_exposure", undefined, { experiment_key: "hero_cta_v1", experiment_variant: variant });\n  } else {\n    console.warn("No supported hero_cta_v1 Statsig variant was assigned.");\n  }\n</script>`;
    case "bingads":
      return `<script>\n  window.uetq = window.uetq || [];\n  (function(w,d,t,r,u){var f,n,i;w[u]=w[u]||[];f=function(){var o={ti:${JSON.stringify(id)},enableAutoSpaTracking:false};o.q=w[u];w[u]=new UET(o);w[u].push("pageLoad")};n=d.createElement(t);n.src=r;n.async=1;n.onload=n.onreadystatechange=function(){var s=this.readyState;if(!s||s==="loaded"||s==="complete"){f();n.onload=n.onreadystatechange=null}};i=d.getElementsByTagName(t)[0];i.parentNode.insertBefore(n,i)})(window,document,"script","https://bat.bing.com/bat.js","uetq");\n  // UET ecommerce event: uetq.push("event", "purchase", { event_category, event_action, event_label, revenue_value, currency });\n</script>`;
    case "snappixel":
      return `<script>${SNAP_PIXEL_SNIPPET}</script>\n<script>\n  snaptr("init", ${JSON.stringify(id)});\n  snaptr("track", "PAGE_VIEW");\n  // Standard ecommerce events use snaptr("track", "ADD_CART" | "START_CHECKOUT" | "PURCHASE", properties).\n</script>`;
    case "spotify":
      return `<script>${SPOTIFY_SNIPPET}</script>\n<script>\n  spdt("conf", { key: ${JSON.stringify(id)} });\n  spdt("consent", "granted");\n  // Ecommerce events: spdt("product" | "addtocart" | "checkout" | "purchase", properties).\n</script>`;
    case "linkedin":
      return `<script>\n  _linkedin_partner_id = "${id}";\n  window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];\n  window._linkedin_data_partner_ids.push(_linkedin_partner_id);\n</script>\n<script>/* Insight Tag loader → insight.min.js */</script>${s.extra ? `\n<!-- purchase → lintrk('track', { conversion_id: ${s.extra} }) -->` : ""}`;
  }
}

type StatusPatch = Partial<Pick<Dispatch, "status" | "note" | "hit" | "released">>;
let onStatus: (eventId: string, platform: Platform, patch: StatusPatch) => void = () => undefined;
export const setStatusListener = (cb: typeof onStatus) => {
  onStatus = cb;
};

interface Built {
  code: string;
  run: () => void;
  tests: RegExp[] | null; // null → no network request is expected
  note?: string;
}

let activeKey: string | null = null;
let settings: PlatformSetting[] = [];
let userProps: Params = {};
let requireConsent = false;
let consent: Consent | null = null;
let googleTagGatewayUrl: string | null = null;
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
): Promise<"control" | "treatment" | null> {
  const client = await getStatsigClient(setting, userId);
  const experiment = client.getExperiment("hero_cta_v1");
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

export async function resolveAbtastyVariant(setting: PlatformSetting): Promise<"control" | "treatment" | null> {
  if (!setting.extra || !await waitUntilReady("abtasty")) return null;
  const campaignId = setting.extra.trim();
  const campaign = w.ABTasty?.getTestsOnPage?.(Number(campaignId))?.[campaignId];
  if (String(campaign?.name ?? "").trim().toLowerCase() !== "hero_cta_v1") return null;
  const variant = String(campaign?.variationName ?? "").trim().toLowerCase();
  return variant === "control" || variant === "treatment" ? variant : null;
}

/** true = may send · false = declined · null = waiting for the visitor's answer */
function allowed(p: Platform): boolean | null {
  if (!requireConsent || GOOGLE_TAG_PLATFORMS.has(p)) return true;
  return purposeDecision(PLATFORM_PURPOSES[p], consent);
}

export const googleConsent = googleConsentSignals;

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
    w.gtag("consent", "default", { ...googleConsent(consent), wait_for_update: 500 });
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
  const id = s.analytics_id;
  const uid = userProps.user_id as string | undefined;
  try {
    switch (s.platform) {
      case "ga4":
        startGtag(id);
        if (hasKeys(userProps)) w.gtag("set", "user_properties", userProps);
        w.gtag("config", id, { debug_mode: true, send_page_view: false, ...(uid ? { user_id: uid } : {}) });
        break;
      case "googleads":
        startGtag(id);
        w.gtag("config", id);
        break;
      case "gtm":
        ensureGtag();
        w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        injectScript(googleTagGatewayUrl
          ? googleTagScriptUrl(googleTagGatewayUrl, "gtm.js", id)
          : `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`);
        break;
      case "mixpanel":
        injectInline(MIXPANEL_SNIPPET);
        w.mixpanel.init(id, { debug: true, track_pageview: false, persistence: "localStorage", api_payload_format: "json", batch_flush_interval_ms: 1000, record_sessions_percent: replayOn(s) ? replaySample(s) : 0 });
        break;
      case "amplitude":
        injectScript(AMPLITUDE_SRC, {}, () => {
          const start = () => {
            w.amplitude.init(id, { autocapture: false, logLevel: 3, flushIntervalMillis: 1000 });
            markReady("amplitude");
          };
          if (!replayOn(s)) return start();
          injectScript(AMPLITUDE_REPLAY_SRC, {}, () => {
            if (w.sessionReplay?.plugin) w.amplitude.add(w.sessionReplay.plugin({ sampleRate: replaySample(s) / 100 }));
            start();
          });
        });
        break;
      case "posthog":
        injectInline(POSTHOG_SNIPPET);
        w.posthog.init(id, { api_host: s.extra || POSTHOG_HOST, person_profiles: "identified_only", request_batching: false, disable_compression: true, disable_session_recording: !sampled(s) });
        break;
      case "umami":
        injectScript(s.extra || UMAMI_SRC, { "data-website-id": id }, () => markReady("umami"));
        break;
      case "fbpixel":
        injectInline(FB_SNIPPET);
        // Meta's user profile = advanced matching, which must be passed to init
        w.fbq("init", id, hasKeys(fbUser(userProps)) ? fbUser(userProps) : undefined);
        w.fbq("track", "PageView");
        break;
      case "tiktok":
        injectInline(TIKTOK_SNIPPET);
        w.ttq.load(id);
        w.ttq.page();
        break;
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
        injectInline(ALLOY_STUB);
        injectScript(ALLOY_SRC);
        w.alloy("configure", { datastreamId: id, orgId: s.extra || "ABC123@AdobeOrg", debugEnabled: true, clickCollectionEnabled: false }).catch(() => undefined);
        w.alloy("sendEvent", { xdm: { eventType: "web.webpagedetails.pageViews" } }).catch(() => undefined);
        break;
      case "braze":
        injectScript(BRAZE_SRC, {}, () => {
          w.braze.initialize(id, { baseUrl: s.extra || BRAZE_URL, enableLogging: true });
          w.braze.openSession();
          markReady("braze");
        });
        break;
      case "moengage":
        injectScript(MOE_SRC, {}, () => {
          w.Moengage = w.moe({ app_id: id, cluster: s.extra || "DC_1", debug_logs: 1 });
          markReady("moengage");
        });
        break;
      case "openai":
        injectInline(OAIQ_SNIPPET);
        w.oaiq("init", { pixelId: id });
        w.oaiq("measure", "page_viewed");
        break;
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
      case "triplewhale":
        w.TriplePixelData = { TripleName: id, plat: "CUSTOM", isHeadless: true };
        w.TriplePixel = w.TriplePixel || function (...args: unknown[]) { (w.TriplePixel.q = w.TriplePixel.q || []).push(args); };
        if (s.extra) injectScript(s.extra);
        w.TriplePixel("pageLoad");
        break;
      case "elevar":
        w.ElevarDataLayer = w.ElevarDataLayer || [];
        if (s.extra) injectScript(s.extra, { type: "module" });
        break;
      case "segment":
        injectInline(SEGMENT_SNIPPET);
        w.analytics._writeKey = id;
        w.analytics.load(id);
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
        w.heap.load(id, { disableSessionReplay: !sampled(s) });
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
        w.OneSignalDeferred.push(async (OneSignal: { init: (options: { appId: string }) => Promise<void> }) => {
          await OneSignal.init({ appId: id });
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
        const readyHandler = () => {
          if (typeof w.abtasty?.send === "function") markReady("abtasty");
        };
        window.addEventListener("abtasty_trackingInitialized", readyHandler, { once: true });
        injectScript(`https://try.abtasty.com/${encodeURIComponent(id)}.js`, {}, readyHandler);
        break;
      }
      case "statsig":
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
      case "snappixel":
        injectInline(SNAP_PIXEL_SNIPPET);
        w.snaptr("init", id);
        w.snaptr("track", "PAGE_VIEW");
        markReady("snappixel");
        break;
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
    }
  } catch (err) {
    console.warn(`analytics init failed for ${s.platform}`, err);
  }
}

/** Each platform's own user-profile method. */
function identifyFor(s: PlatformSetting): Built | null {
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
      return { code: call("dataLayer.push", obj), run: () => w.dataLayer.push(obj), tests: null, note: "dataLayer only — map it to a GA4 user-property in your container." };
    }
    case "mixpanel":
      return {
        code: `${uid ? `mixpanel.identify('${uid}');\n` : ""}${call("mixpanel.people.set", user)}`,
        run: () => {
          if (uid) w.mixpanel.identify(uid);
          w.mixpanel.people.set(user);
        },
        tests: [word("$set")],
      };
    case "amplitude":
      return {
        code: `${uid ? `amplitude.setUserId('${uid}');\n` : ""}const identify = new amplitude.Identify();\n${Object.entries(user).map(([k, v]) => `identify.set('${k}', ${JSON.stringify(v)});`).join("\n")}\namplitude.identify(identify);`,
        run: () =>
          whenReady("amplitude", () => {
            const a = w.amplitude;
            if (uid) a.setUserId(uid);
            const ident = new a.Identify();
            Object.entries(user).forEach(([k, v]) => ident.set(k, v));
            a.identify(ident);
          }),
        tests: [word("$identify")],
      };
    case "posthog":
      return uid
        ? { code: call("posthog.identify", uid, user), run: () => w.posthog.identify(uid, user), tests: [/\$identify|\$set/] }
        : { code: call("posthog.setPersonProperties", user), run: () => w.posthog.setPersonProperties(user), tests: [word("$set")] };
    case "umami":
      return {
        code: call("umami.identify", user),
        run: () => whenReady("umami", () => typeof w.umami?.identify === "function" && w.umami.identify(user)),
        tests: [/"type":\s*"identify"/],
      };
    case "fbpixel": {
      const mapped = fbUser(user);
      const skipped = unmapped(user, FB_KEYS);
      return {
        code: `fbq('init', '${s.analytics_id}', ${j(mapped)});${skipped.length ? `\n// not an advanced-matching key, skipped: ${skipped.join(", ")}` : ""}`,
        run: () => undefined, // passed to fbq('init') when the pixel loaded
        tests: [param("ev", "PageView")],
        note: "Advanced-matching data is hashed and sent with the PageView hit.",
      };
    }
    case "tiktok": {
      const mapped = ttUser(user);
      const skipped = unmapped(user, TT_KEYS);
      return {
        code: `${call("ttq.identify", mapped)}${skipped.length ? `\n// not a TikTok identify key, skipped: ${skipped.join(", ")}` : ""}`,
        run: () => w.ttq.identify(mapped),
        tests: null,
        note: "TikTok attaches identity to the next event request — no separate call.",
      };
    }
    case "piwikpro":
      return {
        code: `${uid ? `_paq.push(['setUserId', '${uid}']);\n` : ""}// other keys need Piwik PRO custom dimensions: ${Object.keys(user).filter((k) => k !== "user_id").join(", ") || "none"}`,
        run: () => undefined, // set before the first trackPageView
        tests: uid ? [param("uid", uid)] : null,
        note: "Piwik PRO's visitor profile is keyed by setUserId; it rides on the first page-view hit.",
      };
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
    case "snappixel":
    case "spotify":
      return null;
    case "linkedin":
      return { code: "// LinkedIn Insight Tag has no user-properties API.", run: () => undefined, tests: null };
    case "openai":
      return { code: "// OpenAI pixel: automatic advanced matching hashes customer data in the browser — no user-properties call.", run: () => undefined, tests: null };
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
    case "triplewhale":
      return { code: "// Triple Pixel identifies shoppers from checkout/contact data — no user-properties API.", run: () => undefined, tests: null };
    case "elevar": {
      const obj = { event: "dl_user_data", user_properties: { customer_id: uid, ...user } };
      return { code: call("ElevarDataLayer.push", obj), run: () => w.ElevarDataLayer.push(obj), tests: null, note: "dataLayer push — Elevar forwards it server-side to your destinations." };
    }
    case "segment":
      return { code: call("analytics.identify", uid ?? null, user), run: () => w.analytics.identify(uid ?? null, user), tests: [/"type":\s*"identify"/] };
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
    case "matomo":
      return {
        code: `${uid ? `_paq.push(['setUserId', '${uid}']);\n` : ""}// other keys need Matomo Custom Dimensions (configured per site): ${Object.keys(user).filter((k) => k !== "user_id").join(", ") || "none"}`,
        run: () => undefined, // set before the first trackPageView
        tests: uid ? [param("uid", uid)] : null,
        note: "Matomo's user profile is setUserId; it rides on the first page-view hit.",
      };
    case "simpleanalytics":
      return { code: "// Simple Analytics is privacy-first: no user profiles or identify call.", run: () => undefined, tests: null };
    case "plausible":
      return { code: "// Plausible stores no user profiles — send attributes as event props instead.", run: () => undefined, tests: null };
    case "rybbit":
      return {
        code: uid ? call("rybbit.identify", uid, user) : "// Rybbit identify needs a user_id key",
        run: () => uid && whenReady("rybbit", () => typeof w.rybbit?.identify === "function" && w.rybbit.identify(uid, user)),
        tests: uid ? [] : null,
      };
    case "adobe": {
      const ident = uid ? { identityMap: { CRMID: [{ id: uid, authenticatedState: "authenticated", primary: true }] } } : {};
      return {
        code: `// Adobe: identity travels in xdm.identityMap; profile attributes in data\n${call("alloy", "sendEvent", { xdm: { eventType: "aura.userProfile", ...ident }, data: { profile: user } })}`,
        run: () => w.alloy?.("sendEvent", { xdm: { eventType: "aura.userProfile", ...ident }, data: { profile: user } }).catch(() => undefined),
        tests: [word("aura.userProfile")],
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

function splitItems(params: Params) {
  const { items, ...rest } = params as Params & { items?: Item[] };
  return { items: items ?? [], rest };
}

function build(s: PlatformSetting, name: string, params: Params): Built {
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
      const conversion = {
        send_to: `${s.analytics_id}/${s.extra}`,
        ...(rest.value !== undefined ? { value: Number(rest.value) } : {}),
        ...(rest.currency ? { currency: rest.currency } : {}),
        ...(rest.transaction_id ? { transaction_id: rest.transaction_id } : {}),
      };
      return {
        code: call("gtag", "event", "conversion", conversion),
        run: () => w.gtag?.("event", "conversion", conversion),
        tests: [param("label", s.extra ?? "")],
      };
    }
    case "ga4":
      return { code: call("gtag", "event", name, params), run: () => w.gtag?.("event", name, params), tests: [param("en", name), param("tid", s.analytics_id)] };
    case "gtm": {
      const { items, rest } = splitItems(params);
      const custom = Object.fromEntries(Object.entries(rest).filter(([k]) => !GA_ECOM_KEYS.includes(k)));
      const ecommerce = Object.fromEntries(Object.entries(rest).filter(([k]) => GA_ECOM_KEYS.includes(k)));
      const obj = { event: name, ...custom, ecommerce: { ...ecommerce, items } };
      return {
        code: `dataLayer.push({ ecommerce: null });\n${call("dataLayer.push", obj)}`,
        run: () => {
          w.dataLayer = w.dataLayer || [];
          w.dataLayer.push({ ecommerce: null });
          w.dataLayer.push(obj);
        },
        tests: [param("en", name)],
        note: "A network hit only appears if a tag in your GTM container fires on this event.",
      };
    }
    case "mixpanel":
      return { code: call("mixpanel.track", name, params), run: () => w.mixpanel?.track(name, params), tests: [word(name)] };
    case "amplitude":
      return { code: call("amplitude.track", name, params), run: () => whenReady("amplitude", () => w.amplitude?.track(name, params)), tests: [word(name)] };
    case "posthog":
      return { code: call("posthog.capture", name, params), run: () => w.posthog?.capture(name, params), tests: [word(name)] };
    case "umami":
      return { code: call("umami.track", name, params), run: () => whenReady("umami", () => w.umami?.track(name, params)), tests: [word(name)] };
    case "fbpixel": {
      const { items, rest } = splitItems(params);
      const fb = {
        ...rest,
        content_type: "product",
        content_ids: items.map((i) => i.item_id),
        contents: items.map((i) => ({ id: i.item_id, quantity: i.quantity, item_price: i.price })),
        num_items: items.reduce((n, i) => n + i.quantity, 0),
      };
      const std = FB_STANDARD[name];
      const method = std ? "track" : "trackCustom";
      const evt = std ?? pascal(name);
      return { code: call("fbq", method, evt, fb), run: () => w.fbq?.(method, evt, fb), tests: [param("ev", evt)] };
    }
    case "tiktok": {
      const { items, rest } = splitItems(params);
      const tt = {
        ...rest,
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
      return { code: cmds.map((c) => `_paq.push(${JSON.stringify(c)});`).join("\n"), run: () => cmds.forEach((c) => w._paq?.push(c)), tests, note: "Custom parameters need Matomo Custom Dimensions, so they are not attached." };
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
    case "adobe": {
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
      return { code: call("alloy", "sendEvent", payload), run: () => w.alloy?.("sendEvent", payload).catch(() => undefined), tests: [word(eventType)] };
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
      if (!evt) return { code: `// OpenAI pixel has no standard event for '${name}' — not sent.`, run: () => undefined, tests: null };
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
    case "triplewhale": {
      const { items, rest } = splitItems(params);
      if (name === "add_to_cart") {
        const it = items[0];
        const d = { item: it?.item_id, q: it?.quantity, v: it?.item_id, token: "demo-cart" };
        return { code: call("TriplePixel", "AddToCart", d), run: () => w.TriplePixel?.("AddToCart", d), tests: s.extra ? [] : null, note: s.extra ? undefined : "No loader URL set — calls are queued locally only." };
      }
      const evt = name === "purchase" ? "Purchase" : "custom";
      const args = evt === "custom" ? [evt, name, params] : [evt, { orderId: rest.transaction_id, total: rest.value, currency: rest.currency, items }];
      return { code: call("TriplePixel", ...args), run: () => w.TriplePixel?.(...args), tests: s.extra ? [] : null, note: s.extra ? undefined : "No loader URL set — calls are queued locally only." };
    }
    case "elevar": {
      const { items, rest } = splitItems(params);
      const obj = { event: `dl_${name}`, event_id: crypto.randomUUID(), ecommerce: { currencyCode: rest.currency, ...rest, products: items.map((i) => ({ id: i.item_id, name: i.item_name, price: String(i.price), quantity: String(i.quantity) })) } };
      return { code: call("ElevarDataLayer.push", obj), run: () => w.ElevarDataLayer?.push(obj), tests: s.extra ? [] : null, note: "Elevar data layer event — forwarded server-side by Elevar." };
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
        note: "Clarity events take no payload — scalar params are sent as custom tags. Uploads are batched and compressed.",
      };
    }
    case "fullstory":
      return { code: call("FS", "trackEvent", { name, properties: params }), run: () => w.FS?.("trackEvent", { name, properties: params }), tests: [], note: "Fullstory bundles are compressed; any bundle upload counts as delivered." };
    case "piwikpro": {
      const { items, rest } = splitItems(params);
      const products = items.map((i) => ({ sku: i.item_id, name: i.item_name, category: [(i as Item & { item_category?: string }).item_category ?? ""], price: i.price, quantity: i.quantity, brand: (i as Item & { item_brand?: string }).item_brand ?? "" }));
      let cmds: unknown[][];
      if (name === "view_item") cmds = [["ecommerceProductDetailView", products]];
      else if (name === "add_to_cart") cmds = [["ecommerceAddToCart", products]];
      else if (name === "purchase") cmds = [["ecommerceOrder", products, { orderId: rest.transaction_id, grandTotal: rest.value, tax: rest.tax, shipping: rest.shipping }, { currencyCode: rest.currency }]];
      else cmds = [["trackEvent", "Ecommerce", name, items[0]?.item_name ?? "", Number(rest.value ?? 0) || undefined]];
      return { code: cmds.map((c) => `_paq.push(${JSON.stringify(c)});`).join("\n"), run: () => cmds.forEach((c) => w._paq?.push(c)), tests: [], note: "Piwik PRO ecommerce API; custom parameters need custom dimensions, so they are not attached." };
    }
    case "heap": {
      const { items, rest } = splitItems(params);
      const props = Object.fromEntries(Object.entries({ ...rest, item_ids: items.map((i) => i.item_id).join(","), item_names: items.map((i) => i.item_name).join(", ") }).filter(([, v]) => v !== undefined && typeof v !== "object"));
      return { code: call("heap.track", name, props), run: () => w.heap?.track(name, props), tests: [], note: "Heap event properties must be flat — items are reduced to item_ids / item_names." };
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
        note: "Sends an interaction through the Data Cloud Web SDK; fields must match your configured event schema.",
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
        note: "AB Tasty receives this event as an Action Tracking goal; experiment key and variant are included as its label.",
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
        note: "Logged to the Statsig client SDK. Configure the hero_cta_v1 experiment with a variant parameter of control or treatment.",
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
    case "spotify": {
      const { items, rest } = splitItems(params);
      const product = items[0];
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
      const eventData = eventName === "custom_event_1" ? { ...productData, custom_event_name: name } : productData;
      return {
        code: call("window.spdt", eventName, eventData),
        run: () => whenReady("spotify", () => w.spdt?.(eventName, eventData)),
        tests: [word(eventName)],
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
  }
}

function googleNote(p: Platform) {
  if (p === "googleads") {
    if (!requireConsent || (consent?.advertising && consent.personalization)) return undefined;
    return `Consent Mode v2: ad_storage ${consent?.advertising ? "granted" : "denied"}, ad_user_data ${consent?.advertising ? "granted" : "denied"}, ad_personalization ${consent?.personalization ? "granted" : "denied"}.`;
  }
  if (!requireConsent || !GOOGLE_TAG_PLATFORMS.has(p) || consent?.analytics) return undefined;
  return "Consent Mode v2: analytics_storage denied — Google Analytics can send cookieless pings.";
}

/** Run a built call now and start watching the network for its hit. */
function execute(eventId: string, s: PlatformSetting, b: Built): Dispatch {
  if (b.tests)
    expectHit(s.platform, b.tests, (r) =>
      onStatus(
        eventId,
        s.platform,
        r.ok
          ? { status: "sent", hit: r.hit }
          : r.hit
            ? { status: "blocked", hit: r.hit, note: r.hit.url && isSimBlocked(s.platform) ? "net::ERR_BLOCKED_BY_CLIENT — blocked by the Ad Blocker Simulator." : "Request failed — blocked by the browser, an ad blocker or the network." }
            : isSimBlocked(s.platform)
              ? { status: "blocked", note: "net::ERR_BLOCKED_BY_CLIENT — the Ad Blocker Simulator stopped this platform (its SDK gave up retrying)." }
              : { status: "not_seen", note: "No request left the browser in time (ad blocker, invalid ID, or the tag never loaded)." },
      ),
    );
  try {
    b.run();
  } catch (err) {
    console.warn(`analytics dispatch failed for ${s.platform}`, err);
  }
  const gn = googleNote(s.platform);
  return { platform: s.platform, code: b.code, status: b.tests ? "pending" : "na", note: gn ?? b.note ?? null, cookieless: !!gn };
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
  opts: { requireConsent: boolean; consent: Consent | null; identifyId: string; experimentUserId: string; googleTagGatewayUrl: string | null },
): { ok: boolean; identify: Dispatch[] } {
  const key = JSON.stringify({ platforms, user, rc: opts.requireConsent, gateway: opts.googleTagGatewayUrl, experimentUserId: opts.experimentUserId });
  if (activeKey) return { ok: activeKey === key, identify: [] };
  activeKey = key;
  settings = platforms;
  userProps = user;
  statsigUserId = opts.experimentUserId;
  requireConsent = opts.requireConsent;
  consent = opts.consent;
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
  const revoked = settings.some((s) => !GOOGLE_TAG_PLATFORMS.has(s.platform) && loaded[s.platform] && !allowed(s.platform));
  if (revoked) return { reload: true, consentRows: [] as Dispatch[], identify: [] as Dispatch[] };

  const consentRows: Dispatch[] = [];
  const g = googleConsent(c);
  for (const s of settings) {
    if (GOOGLE_TAG_PLATFORMS.has(s.platform)) {
      consentRows.push({ platform: s.platform, code: call("gtag", "consent", "update", g), status: "na", note: "Google Consent Mode v2 signals updated for every Google tag." });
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
      onStatus(h.eventId, h.s.platform, { status: d.status, note: "Released after consent was granted.", released: true });
    } else {
      onStatus(h.eventId, h.s.platform, { status: "dropped", note: "Discarded — visitor declined this consent category." });
    }
  }
  return { reload: false, consentRows, identify };
}

export function dispatchAll(eventId: string, name: string, params: Params): Dispatch[] {
  return settings.map((s) => {
    const b = build(s, name, params);
    const a = allowed(s.platform);
    if (a === null) {
      held.push({ eventId, s, b });
      return { platform: s.platform, code: b.code, status: "held", note: "Held until the visitor answers the consent banner." };
    }
    if (a === false) return { platform: s.platform, code: b.code, status: "dropped", note: "Not sent — visitor declined this consent category." };
    return execute(eventId, s, b);
  });
}
