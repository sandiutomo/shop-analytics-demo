import { apiPut } from "@/lib/api";
import { DEFAULT_GOOGLE_TAG_GATEWAY_URL } from "@/lib/analytics";
import { DEMO_CUSTOM_PARAMETERS, DEMO_MATCH_DATA, DEMO_USER_ID, DEMO_USER_PROPERTIES } from "@/lib/presets";
import type { AnalyticsConfigIn, Consent, Platform, PlatformSetting } from "@/lib/types";

/** EventDock panels a coach step can open/highlight (see EventDock listener). */
export type DockPanelName = "identity" | "consent" | "adblock" | "replay";

export interface CoachStep {
  title: string;
  body: string;
  /** Open + pulse this EventDock panel when the step shows. */
  dockPanel?: DockPanelName;
  /** Scroll this data-testid into view when the step shows. */
  scrollTestId?: string;
}

export interface DemoScript {
  id: string;
  name: string;
  blurb: string;
  /** One line: what the audience will notice. */
  outcome: string;
  /** Where the script lands the presenter after one-click start. */
  startPath: string;
  consent: Consent;
  /** Platforms preset as blocked in the ad-blocker simulator. */
  blocked: Platform[];
  platforms: PlatformSetting[];
  steps: CoachStep[];
  /** When set, the saved config enables Google Tag Gateway at this base URL. */
  gatewayUrl?: string;
}

export const COACH_STORAGE_KEY = "aura.demo-script.v1";
export const DOCK_PANEL_EVENT = "aura:open-dock-panel";

export interface CoachState {
  scriptId: string;
  stepIndex: number;
}

export function parseCoachState(raw: string | null): CoachState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CoachState>;
    if (typeof parsed.scriptId !== "string" || !DEMO_SCRIPTS.some((s) => s.id === parsed.scriptId)) return null;
    const script = DEMO_SCRIPTS.find((s) => s.id === parsed.scriptId)!;
    const stepIndex = typeof parsed.stepIndex === "number" && Number.isFinite(parsed.stepIndex) ? parsed.stepIndex : 0;
    return { scriptId: parsed.scriptId, stepIndex: Math.min(Math.max(0, Math.floor(stepIndex)), script.steps.length - 1) };
  } catch {
    return null;
  }
}

function setting(
  platform: Platform,
  analyticsId: string,
  opts: { extra?: string; replay?: boolean; sample?: number; userData?: boolean; serverMode?: boolean } = {},
): PlatformSetting {
  return {
    platform,
    analytics_id: analyticsId,
    extra: opts.extra ?? null,
    session_replay: opts.replay === undefined ? null : opts.replay,
    replay_sample: opts.replay === undefined ? null : (opts.sample ?? 100),
    debug_mode: null,
    autocapture_options: null,
    user_data_enabled: opts.userData === undefined ? null : opts.userData,
    server_mode: opts.serverMode === undefined ? null : opts.serverMode,
  };
}

const ALL_DENIED: Consent = { necessary: true, analytics: false, advertising: false, personalization: false };
const ALL_GRANTED: Consent = { necessary: true, analytics: true, advertising: true, personalization: true };

export const DEMO_SCRIPTS: DemoScript[] = [
  {
    id: "consent-denied",
    name: "Consent denied",
    blurb: "Reject everything, run the funnel, then grant analytics only.",
    outcome: "Google cookieless pings fire; Mixpanel + Meta stay held until consent.",
    startPath: "/shop",
    consent: ALL_DENIED,
    blocked: [],
    platforms: [
      setting("ga4", "G-DEMO123456"),
      setting("mixpanel", "0123456789abcdef0123456789abcdef"),
      setting("fbpixel", "123456789012345"),
    ],
    steps: [
      {
        title: "Consent starts denied",
        body: "Preset to reject-all. Google tags still load and send cookieless pings (gcs G100). Mixpanel and Meta never load: their events sit in the log as held.",
        dockPanel: "consent",
      },
      {
        title: "Run the funnel",
        body: "Open the mascara product, add it to the bag, and check out. GA4 rows turn green as cookieless pings; Mixpanel and Meta rows stay grey: held, not sent.",
        scrollTestId: "nav-consent-button",
      },
      {
        title: "Grant analytics only",
        body: "In the Consent playground, switch Analytics on. Mixpanel loads and releases its held events; Meta stays held until Advertising is granted. Then open Insights → Read the codes to see gcs/gcd on the next hit.",
        dockPanel: "consent",
      },
    ],
  },
  {
    id: "adblock-loss",
    name: "Ad blocker loss",
    blurb: "Consent granted, but Meta + TikTok requests blocked before sending.",
    outcome: "Same funnel: GA4 green, Meta/TikTok red “blocked”: delivery ≠ consent.",
    startPath: "/shop",
    consent: ALL_GRANTED,
    blocked: ["fbpixel", "tiktok"],
    platforms: [
      setting("ga4", "G-DEMO123456"),
      setting("fbpixel", "123456789012345"),
      setting("tiktok", "C4DEMO1234567890"),
    ],
    steps: [
      {
        title: "Blocked before consent even matters",
        body: "All consent granted, but the ad-blocker simulator blocks Meta and TikTok. GA4 is allowed through. Watch the delivery lights in the log.",
        dockPanel: "adblock",
      },
      {
        title: "Run the funnel",
        body: "Browse the product, add to bag, complete a purchase. GA4 rows go green; Meta and TikTok rows go red: requests rejected by the “blocker” before leaving the browser.",
      },
      {
        title: "Unblock Meta only",
        body: "Switch Meta back on in the Ad blocker panel, then fire another event (e.g. add to bag again). Meta turns green, TikTok stays red. Consent never changed: this is delivery loss, not consent loss.",
        dockPanel: "adblock",
      },
    ],
  },
  {
    id: "gtg-proxy",
    name: "GTG proxy run",
    blurb: "GA4, Ads and GTM load via the first-party /metrics gateway.",
    outcome: "Same Google hits, first-party path: Event Log rows badge “Via GTG”.",
    startPath: "/",
    consent: ALL_GRANTED,
    blocked: [],
    gatewayUrl: DEFAULT_GOOGLE_TAG_GATEWAY_URL,
    platforms: [
      setting("ga4", "G-DEMO123456"),
      setting("googleads", "AW-123456789", { extra: "AbCdEfGhIjKLmNoP" }),
      setting("gtm", "GTM-DEMO123"),
    ],
    steps: [
      {
        title: "Gateway preset on",
        body: "Stack saved with Google Tag Gateway enabled at the production /metrics endpoint. GA4, Google Ads and GTM now load from the first-party proxy instead of googletagmanager.com.",
        scrollTestId: "config-google-tag-gateway-section",
      },
      {
        title: "Validate the gateway",
        body: "Run Validate gateway: a health check plus a geo-header probe against the endpoint. Healthy means the proxy serves the Google tags and passes geo headers through.",
        scrollTestId: "config-google-tag-gateway-validate-button",
      },
      {
        title: "Activate and watch the proxy",
        body: "Click “Activate & open the store”. On the shop, GA4/Ads/GTM rows in the Event Log carry a “Via GTG” badge: same hits, first-party path. Flip the gateway off in Config and re-activate to compare direct loading.",
        scrollTestId: "config-confirm-button",
      },
    ],
  },
  {
    id: "ec-purchase",
    name: "Enhanced conversions purchase",
    blurb: "Consented user data trails a GA4 + Google Ads purchase.",
    outcome: "EC header pill on checkout events: green when Google's em lands, amber on placeholders.",
    startPath: "/shop",
    consent: ALL_GRANTED,
    blocked: [],
    platforms: [
      setting("ga4", "G-DEMO123456", { userData: true }),
      setting("googleads", "AW-123456789", { extra: "AbCdEfGhIjKLmNoP", userData: true }),
    ],
    steps: [
      {
        title: "Consent unlocks user data",
        body: "Analytics + advertising consent are pre-granted: that pair gates Enhanced Conversions. Checkout builds user_data (email, phone, address) only under consent; deny advertising in the Consent playground and the Ads side switches off.",
        dockPanel: "consent",
      },
      {
        title: "Buy with prefilled checkout",
        body: "Open the mascara, add to bag, and place the order. Shipping is prefilled with the demo persona, so the purchase carries Google-matched identifiers as a side channel: never inside the shared event payload the other platforms receive.",
      },
      {
        title: "Read the Enhanced Conversion pill",
        body: "Find the Enhanced Conversion pill (Google G) beside the event name in the Event Log (next to any Via GTG pill): it appears on every checkout event while EC is active, from begin_checkout on. Green “Enhanced Conversion” when Google's em parameter lands on the hit; amber “Enhanced Conversion no em” on this placeholder property, because gtag strips user_data until UPD is enabled in GA4 Admin.",
        dockPanel: "identity",
      },
    ],
  },
  {
    id: "spotify-tracking",
    name: "Spotify tracking",
    blurb: "Spotify pixel and Spotify Conversions API for music streaming analytics.",
    outcome: "Server-mode Spotify Conversions API sends events with hashed user data.",
    startPath: "/shop",
    consent: ALL_GRANTED,
    blocked: [],
    platforms: [
      setting("spotify", "d0d9d414ee7043c990dae70d80c7694f", { userData: true }),
      setting("spotify_conversions", "d0d9d414ee7043c990dae70d80c7694f", { extra: "01234567-89ab-cdef-0123-456789abcdef", userData: true, serverMode: true }),
    ],
    steps: [
      {
        title: "Spotify pixel tracking",
        body: "The Spotify pixel tracks standard events like page views and purchases. The Spotify Conversions API is configured in server mode to send events directly from the backend.",
        scrollTestId: "config-analytics-id-input-spotify",
      },
      {
        title: "Run the funnel",
        body: "Browse products, add items to cart, and complete a purchase. Both Spotify platforms will track these events with server-side processing.",
        scrollTestId: "nav-cart-link",
      },
      {
        title: "Check server events",
        body: "In the Insights panel, view the server-side events sent to Spotify's API. The events include hashed user data when enabled.",
        scrollTestId: "nav-insights-link",
      },
    ],
  },
];

export function scriptConfigPayload(script: DemoScript): AnalyticsConfigIn {
  return {
    platforms: script.platforms,
    custom_params: DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })),
    user_properties: [
      { key: "user_id", value: DEMO_USER_ID },
      ...DEMO_USER_PROPERTIES.map((row) => ({ ...row })),
    ],
    customer_match_data: DEMO_MATCH_DATA.map((row) => ({ ...row })),
    require_consent: true,
    google_tag_gateway_enabled: !!script.gatewayUrl,
    google_tag_gateway_url: script.gatewayUrl ?? null,
  };
}

/**
 * One-click start: save the script's stack, preset consent + ad-blocker
 * state, stash coach state (sessionStorage survives the reload), then land
 * on the script's start page with a fresh SDK boot.
 */
export async function applyDemoScript(script: DemoScript): Promise<void> {
  await apiPut("/config", scriptConfigPayload(script));
  localStorage.setItem("aura.consent.v1", JSON.stringify(script.consent));
  if (script.blocked.length) {
    localStorage.setItem("aura.adblock.sim", JSON.stringify(script.blocked));
  } else {
    localStorage.removeItem("aura.adblock.sim");
  }
  const state: CoachState = { scriptId: script.id, stepIndex: 0 };
  sessionStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(state));
  window.location.assign(script.startPath);
}
