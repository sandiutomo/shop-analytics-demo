import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowRight, ArrowUpRight, Braces, Check, ChevronDown, CircleHelp, Code2, Fingerprint, LoaderCircle, Lock, Plus, RotateCcw, Search, ShieldCheck, Sparkles, TriangleAlert, User, X } from "lucide-react";
import { DEMO_CUSTOM_PARAMETERS, DEMO_MATCH_DATA, DEMO_USER_ID, DEMO_USER_PROPERTIES, MATCH_KEY_DEFS, clearLastShipping, effectiveMatchData, ensureRequiredMatchKeys, normalizeMatchKey, PRESETS, type MatchKeyDef, type Preset } from "@/lib/presets";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { EXPERIMENTATION_PLATFORMS, PLATFORM_GROUPS, PLATFORM_META, PLATFORM_ORDER, REPLAY_DEFAULT, REPLAY_STOPS, SERVER_PLATFORMS, SERVER_TOKEN_LABEL, SIMULATED_EXPERIMENT_PRESET, installCode, kvToObject, parseGroupSpec, parsePosthogExtra, snapReplaySample, validateGoogleTagGateway, DEFAULT_GOOGLE_TAG_GATEWAY_URL, type GatewayValidation } from "@/lib/analytics";
import { DEBUG_DEFAULT, debugSupported } from "@/lib/platformDebug";
import { userDataSupported } from "@/lib/userData";
import { detectPlatformConflicts } from "@/lib/platformConflicts";
import { idFormatHint } from "@/lib/platformIdFormats";
import { highlightCode } from "@/lib/codeHighlight";
import { formatCode } from "@/lib/formatCode";
import { autocaptureDefs, autocaptureSupported } from "@/lib/platformAutocapture";
import { PRICING_TIERS, PRICING_TIER_ORDER, pricingTier, pricingTierCounts } from "@/lib/platformPricing";
import { CONFIG_KEY, useShop } from "@/context/ShopContext";
import PlatformIcon from "@/components/PlatformIcon";
import GuidedDemoScripts from "@/components/GuidedDemoScripts";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AnalyticsConfig, AnalyticsConfigIn, KeyValue, Platform, PlatformSetting } from "@/lib/types";

type Draft = Record<Platform, { enabled: boolean; id: string; extra: string; replay: boolean; sample: number; debug: boolean; userData: boolean; simulated: boolean; allocation: number; autocapture: Record<string, boolean>; server: boolean; serverToken: string; hasServerToken: boolean; testEventCode: string }>;
const GOOGLE_TAG_PLATFORMS: Platform[] = ["gtm", "ga4", "googleads"];
const GROUP_SHORT_LABEL: Record<string, string> = { web: "Web", tagcdp: "Tag/CDP", product: "Product", replay: "Replay", engagement: "Engagement", experimentation: "Experimentation", ads: "Ads" };
// Tag-management / pipeline platforms load a library or collector hook: the
// actual tags, destinations and rules must be configured in the platform itself.
const TAG_MANAGEMENT_DISCLAIMER: Partial<Record<Platform, string>> = {
  gtm: "GTM loads only the container: every tag, trigger and variable must be configured in GTM for this to be fully working. The demo pushes dataLayer events for your container to consume. Enhanced conversions: consented checkout user_data is published as a persistent {{user_data}} dataLayer variable from checkout entry (no toggle: consent-gated): map a Data Layer Variable named user_data as User-Provided Data on your Google tags.",
  adobelaunch: "Adobe Experience Platform Tags loads only the library: every rule, data element and extension must be configured in Tags for this to be fully working. The demo sends Direct Call events for your rules to consume.",
  adobecja: "Adobe Customer Journey Analytics has no tag of its own: Alloy sends XDM to your Experience Platform dataset via your Datastream; connect that dataset and build a Data View in CJA for this to be fully working.",
  adobejourneyoptimizer: "Adobe Journey Optimizer sends no browser tag of its own: Alloy events land in your Experience Platform dataset via your Datastream and can trigger journeys there; configure the journey/campaign and its trigger source in AJO for this to be fully working.",
  tealium: "Tealium loads only the tag library: every tag, load rule and extension must be configured in Tealium iQ for this to be fully working. The demo seeds utag_data and utag.link events for your tags to consume.",
  segment: "Segment collects events into your workspace: configure destinations in Segment for this to be fully working. The demo sends track and identify calls to your Segment source.",
  treasuredata: "Treasure Data collects records into your configured database: confirm the database and destination in Treasure Data for this to be fully working.",
  snowplow: "Snowplow sends events to your collector: confirm collector, enrichment and pipeline configuration in Snowplow for this to be fully working.",
  elevar: "Elevar consumes dataLayer events server-side: configure your destinations in Elevar for this to be fully working.",
};
const DISCLAIMER_CLASS = "mt-1.5 rounded-md bg-[#FFF7E6] px-2.5 py-1.5 text-[10px] leading-snug text-[#7A4A00] ring-1 ring-[#F2D492]";
// Group Analytics only fully works when the platform-side requirement is done: shown as a disclaimer
// once a group (key:id) is entered for one of these platforms.
const GROUP_ANALYTICS_REQUIREMENT: Partial<Record<Platform, (key: string) => string>> = {
  mixpanel: (key) => `Group Analytics is a paid add-on in Mixpanel. Enable it for this project and define the “${key}” group key in Mixpanel Project Settings. Without that setup, events still carry the group property but no group breakdowns appear in Mixpanel.`,
  amplitude: (_key) => `Group-level reporting is a paid add-on in Amplitude. Enable the Accounts add-on for this project (Plus, Growth and Enterprise) and set up your group types (up to 5 per project, managed in Amplitude Data). Without that setup, group assignments are sent but cannot be used for account-level reporting.`,
  posthog: (key) => `Group analytics is a paid add-on in PostHog. Enable it for this project and define the “${key}” group type in PostHog project settings (up to 5 group types per project) for group breakdowns to appear.`,
  segment: () => `Segment itself needs no group setup: the Group call lands in your workspace. Each destination you forward to must support Group calls for the group traits to reach it.`,
};
const SetupCode = ({ children }: { children: ReactNode }) => <code className="rounded bg-white px-1 py-px font-mono text-[10px] text-[#1D1D1F]">{children}</code>;
// Compact switch shared by every Config toggle row (20px track, 16px knob).
const MiniSwitch = ({ checked, onClick, ariaLabel, testId, disabled }: { checked: boolean; onClick: () => void; ariaLabel: string; testId: string; disabled?: boolean }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onClick}
    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${checked ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
    data-testid={testId}
  >
    <span className={`absolute left-0 top-0.5 size-4 rounded-full bg-white shadow transition-transform duration-150 ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
  </button>
);
// Slim single-line toggle row shell used by Debug / User data / Simulated / Replay / Autocapture.
const TOGGLE_ROW_CLASS = "flex items-center gap-2 rounded-lg px-2.5 py-1.5";
// A/B testing platforms: the experiment must exist in the platform, with the
// exact hero_cta_v1 / control / treatment naming the demo resolves.
const EXPERIMENTATION_SETUP: Partial<Record<Platform, ReactNode>> = {
  statsig: <>Use a Statsig <SetupCode>client-</SetupCode> key. Create two experiments in Statsig: <SetupCode>hero_cta_v1</SetupCode> (hero banner copy on /shop) and <SetupCode>free_express_threshold_v1</SetupCode> (free Express shipping in cart). In each experiment, set the <SetupCode>variant</SetupCode> parameter to <SetupCode>control</SetupCode> or <SetupCode>treatment</SetupCode> and put both groups in allocation. Paste your client- key below. The demo reads both experiments and fires <SetupCode>experiment_exposure</SetupCode> (sticky per browser: clear <SetupCode>sdc.visitor.id</SetupCode> to retest).</>,
  abtasty: <>Create a campaign in AB Tasty named <SetupCode>hero_cta_v1</SetupCode> with two variations named exactly <SetupCode>control</SetupCode> and <SetupCode>treatment</SetupCode>. Paste the campaign ID below. The demo reads your variation on /shop and fires <SetupCode>experiment_exposure</SetupCode>.</>,
  launchdarkly: <>Create a flag in LaunchDarkly named <SetupCode>hero_cta_v1</SetupCode> with two variations: <SetupCode>control</SetupCode> and <SetupCode>treatment</SetupCode>. Paste the client-side ID below.</>,
  optimizely: <>Create an experiment in Optimizely named <SetupCode>hero_cta_v1</SetupCode> with two variations: <SetupCode>control</SetupCode> and <SetupCode>treatment</SetupCode>. Paste the project ID below.</>,
  adobetarget: <>Create an activity in Adobe Target named <SetupCode>hero_cta_v1</SetupCode> with two experiences: <SetupCode>control</SetupCode> and <SetupCode>treatment</SetupCode>. Paste the <SetupCode>at.js</SetupCode> script URL below.</>,
};
// Platforms whose extra field must be filled before saving (labelled "(required)" in the UI).
const REQUIRED_EXTRA: Platform[] = ["piano", "googleads", "abtasty", "insider", "pug", "countly"];
const autocaptureDefaults = (p: Platform): Record<string, boolean> =>
  Object.fromEntries(autocaptureDefs(p).map((option) => [option.key, option.defaultOn]));
// Per-platform copy for the customer match-data toggle (`user_data_enabled`):
// Google calls it enhanced conversions; the ad pixels call it advanced matching.
const USER_DATA_ROW_LABEL: Partial<Record<Platform, string>> = {
  fbpixel: "Advanced matching",
  tiktok: "Advanced matching",
  spotify: "Advanced matching",
  openai: "Advanced matching",
  snappixel: "Advanced matching",
  xpixel: "Advanced matching",
  pinterest: "Advanced matching",
  reddit: "Advanced matching",
};
const USER_DATA_ROW_HINT: Partial<Record<Platform, string>> = {
  spotify: "From checkout entry on, sends SHA-256 hashed email and phone (plus external_id when set) as advanced-matching identifiers. Browser mode attaches them to Spotify pixel events; server mode sends them as CAPI user_data (with device ID and client IP). Pre-checkout events carry no advanced-matching identifiers. Sent only with advertising consent.",
  ga4: "Sends consented email, phone, and address as user_data on purchase. Requires GA4 user-provided data collection.",
  googleads: "Sends consented email, phone, and address as user_data on purchase. Requires GA4 user-provided data collection.",
  fbpixel: "Inits plain (Meta locks the user profile at init), then sends external_id plus checkout email, phone, and address in one init update from checkout on. The pixel hashes values in-browser. Also enable Advanced Matching in Events Manager. Sent only with advertising consent.",
  tiktok: "Sends Customer match data (em→email, ph→phone_number, external_id) via ttq.identify for matching. Sent only with advertising consent.",
  openai: "Sends SHA-256 hashed Customer match data (em, ph, fn, ln, external_id + ct/st/zp/country geo) in the oaiq init user object. Sent only with advertising consent.",
  snappixel: "Sends SHA-256 hashed em/ph from Customer match data in the snaptr init call. Sent only with advertising consent.",
  xpixel: "Sends Customer match data (em→email_address, ph→phone_number, fn→first_name, ln→last_name, external_id) in the twq config call for matching; the pixel hashes values in-browser. Sent only with advertising consent.",
  pinterest: "Sends Customer match data (em, ph, fn, ln, ct, st, zp, country, external_id) in the pintrk load call for matching; the tag hashes values in-browser. Sent only with advertising consent.",
  reddit: "Sends Customer match data (em→email, ph→phoneNumber, external_id→externalId) in the rdt init call for matching; the pixel hashes values in-browser. Sent only with advertising consent.",
};
const emptyDraft = (): Draft =>
  Object.fromEntries(PLATFORM_ORDER.map((p) => [p, { enabled: false, id: "", extra: "", replay: REPLAY_DEFAULT[p] ?? false, sample: 100, debug: DEBUG_DEFAULT[p] ?? false, userData: false, simulated: false, allocation: 50, autocapture: autocaptureDefaults(p), server: false, serverToken: "", hasServerToken: false, testEventCode: "" }])) as Draft;

function isLocalGatewayHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "::1" || hostname === "[::1]";
}

function isSecureGatewayUrl(value: string) {
  try {
    const url = new URL(value);
    const schemeOk = url.protocol === "https:" || (url.protocol === "http:" && isLocalGatewayHost(url.hostname));
    return schemeOk && Boolean(url.hostname) && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function isSecureScriptUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function KVEditor({ title, hint, rows, onChange, testid, keyPlaceholder = "key", valuePlaceholder = "value", addLabel, icon, columns2 = false, note, titleLevel = 3, staticKeys, leadingKeys, keyOptions }: { title: string; hint: ReactNode; rows: KeyValue[]; onChange: (r: KeyValue[]) => void; testid: string; keyPlaceholder?: string; valuePlaceholder?: string; addLabel?: string; icon?: ReactNode; columns2?: boolean; note?: string; titleLevel?: 2 | 3; staticKeys?: string[]; leadingKeys?: string[]; keyOptions?: MatchKeyDef[] }) {
  const staticSet = new Set((staticKeys ?? []).map((k) => k.trim().toLowerCase()));
  const isStaticKey = (key: string) => staticSet.has(key.trim().toLowerCase());
  const update = (i: number, patch: Partial<KeyValue>) => {
    if (patch.key !== undefined && isStaticKey(rows[i]?.key ?? "")) return;
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  // Optional two-column layout: rows whose key is in leadingKeys stack in the
  // left column (in listed order), the rest flow in the right column.
  const normKey = (k: string) => normalizeMatchKey(k) ?? k.trim().toLowerCase();
  const keyDefOf = (key: string) => keyOptions?.find((d) => d.key === normalizeMatchKey(key));
  const usedKeys = new Set(rows.map((r) => normKey(r.key)));
  const allKeysUsed = !!keyOptions?.length && keyOptions.every((d) => usedKeys.has(d.key));
  const indexed = rows.map((r, i) => ({ r, i }));
  const leadingRank = new Map((leadingKeys ?? []).map((k, idx) => [normKey(k), idx]));
  const leftRows = leadingKeys?.length ? indexed.filter(({ r }) => leadingRank.has(normKey(r.key))).sort((a, b) => (leadingRank.get(normKey(a.r.key))! - leadingRank.get(normKey(b.r.key))!) || a.i - b.i) : [];
  const rightRows = leadingKeys?.length ? indexed.filter(({ r }) => !leadingRank.has(normKey(r.key))) : indexed;
  const renderRow = ({ r, i }: { r: KeyValue; i: number }) => {
    const isStatic = isStaticKey(r.key);
    const keyDef = keyDefOf(r.key);
    return (
    <div key={i} className="flex animate-fade-up items-center gap-1 rounded-xl bg-[#F5F5F7] p-1" data-testid={`${testid}-row-${i}`}>
      {isStatic && <Lock className="ml-1 size-3.5 shrink-0 text-[#86868B]" aria-hidden />}
      {keyOptions && !isStatic ? (
        <div className="relative min-w-0 flex-1">
          <select value={normKey(r.key)} aria-label={`${title} key`} title={keyDef ? `${keyDef.key} (${keyDef.label}): ${keyDef.format}` : undefined} onChange={(e) => update(i, { key: e.target.value })} className="h-9 w-full min-w-0 appearance-none truncate rounded-lg border border-[#E5E5EA] bg-white pr-6 pl-1.5 font-mono text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 md:text-[11px]" data-testid={`${testid}-key-input-${i}`}>
            {keyOptions.filter((d) => d.key === normKey(r.key) || !usedKeys.has(d.key)).map((d) => (
              <option key={d.key} value={d.key} title={d.format}>{d.key} · {d.label}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-[#86868B]" aria-hidden />
        </div>
      ) : (
      <Input value={r.key} placeholder={keyPlaceholder} aria-label={`${title} key`} readOnly={isStatic} title={isStatic ? `Required identifier: key is fixed${keyDef ? ` (${keyDef.format})` : ""}` : undefined} onChange={(e) => update(i, { key: e.target.value })} className={`h-9 flex-1 border-[#E5E5EA] px-1.5 font-mono text-[11px] md:text-[11px] ${isStatic ? "cursor-not-allowed bg-[#ECECF0] font-semibold text-[#424245]" : "bg-white"}`} data-testid={`${testid}-key-input-${i}`} />
      )}
      <Input value={r.value} placeholder={keyDef?.placeholder ?? valuePlaceholder} aria-label={`${title} value`} onChange={(e) => update(i, { value: e.target.value })} className="h-9 flex-1 border-[#E5E5EA] bg-white px-1.5 font-mono text-[11px] md:text-[11px]" data-testid={`${testid}-value-input-${i}`} />
      {isStatic ? (
        <span className="size-8 shrink-0" aria-hidden="true" />
      ) : (
      <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#86868B] transition-colors duration-150 hover:bg-white hover:text-[#D32F2F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" aria-label="Remove" data-testid={`${testid}-remove-button-${i}`}>
        <X className="size-4" />
      </button>
      )}
    </div>
    );
  };
  const TitleTag = titleLevel === 2 ? "h2" : "h3";
  return (
    <section data-testid={`${testid}-section`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {icon && <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white text-[#1D1D1F] ring-1 ring-[#E5E5EA]">{icon}</span>}
        <TitleTag className="text-[15px] font-semibold leading-tight">{title}</TitleTag>
        <span className="text-xs text-[#86868B]">{hint}</span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-[#D2D2D7] px-3 py-3 text-center text-xs text-[#86868B]">None yet: add one below.</p>
      ) : leadingKeys?.length ? (
        <div className="mt-3 grid items-start gap-2 sm:grid-cols-2">
          <div className="space-y-2">{leftRows.map(renderRow)}</div>
          <div className="space-y-2">{rightRows.map(renderRow)}</div>
        </div>
      ) : (
        <div className={columns2 ? "mt-3 grid gap-2 sm:grid-cols-2" : "mt-3 space-y-2"}>
          {indexed.map(renderRow)}
        </div>
      )}
      {note && (
        <div className="mt-3 flex items-start gap-1.5 rounded-lg bg-[#F5F5F7] px-2.5 py-2 text-[11px] leading-snug text-[#6E6E73]">
          <ShieldCheck className="mt-px size-3.5 shrink-0 text-[#86868B]" aria-hidden />
          <p>{note}</p>
        </div>
      )}
      <button type="button" disabled={allKeysUsed} title={allKeysUsed ? "All predefined keys are already in use" : undefined} onClick={() => onChange([...rows, { key: keyOptions?.find((d) => !usedKeys.has(d.key))?.key ?? "", value: "" }])} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-white px-3 text-xs font-medium text-[#0066CC] transition-colors duration-150 hover:border-[#C7C7CC] hover:bg-[#F5F5F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 disabled:pointer-events-none disabled:opacity-40" data-testid={`${testid}-add-button`}>
        <Plus className="size-3.5" /> {addLabel ?? `Add ${title.toLowerCase().replace(/ies$/, "y").replace(/s$/, "")}`}
      </button>
    </section>
  );
}

export default function Config() {
  const { config } = useShop();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [custom, setCustom] = useState<KeyValue[]>(() => DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })));
  const [userId, setUserId] = useState(DEMO_USER_ID);
  const [user, setUser] = useState<KeyValue[]>(() => DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
  // Match data reflects the last checkout's shipping customer when one exists.
  const [match, setMatch] = useState<KeyValue[]>(() => ensureRequiredMatchKeys(effectiveMatchData()).map((row) => ({ ...row })));
  const [preview, setPreview] = useState<Platform | null>(null);
  const [platformQuery, setPlatformQuery] = useState("");
  const [platformCategory, setPlatformCategory] = useState<string>("all");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [focusPlatform, setFocusPlatform] = useState<Platform | null>(null);
  const [requireConsent, setRequireConsent] = useState(true);
  const [googleTagGatewayEnabled, setGoogleTagGatewayEnabled] = useState(false);
  const [googleTagGatewayUrl, setGoogleTagGatewayUrl] = useState(DEFAULT_GOOGLE_TAG_GATEWAY_URL);
  const [gatewayValidation, setGatewayValidation] = useState<GatewayValidation | null>(null);
  const [gatewayValidating, setGatewayValidating] = useState(false);
  const [warningsOpen, setWarningsOpen] = useState(false);

  // hydrate the form from the saved config once it arrives
  useEffect(() => {
    if (!config?.configured) return;
    const d = emptyDraft();
    for (const s of config.platforms)
      d[s.platform] = { enabled: true, id: s.analytics_id, extra: s.extra ?? "", replay: s.session_replay ?? REPLAY_DEFAULT[s.platform] ?? false, sample: s.replay_sample ?? 100, debug: s.debug_mode ?? DEBUG_DEFAULT[s.platform] ?? false, userData: s.user_data_enabled ?? false, simulated: s.simulated_mode ?? false, allocation: s.simulated_allocation ?? 50, autocapture: { ...autocaptureDefaults(s.platform), ...s.autocapture_options }, server: s.server_mode ?? false, serverToken: "", hasServerToken: Boolean(s.has_server_token), testEventCode: s.test_event_code ?? "" };
    setDraft(d);
    const loadedCustom = config.custom_params.filter((row) => row.key !== "campaign_name");
    const isUserIdRow = (row: KeyValue) => row.key.trim().toLowerCase() === "user_id";
    const loadedUserId = config.user_properties.find(isUserIdRow)?.value;
    const loadedUser = config.user_properties.filter((row) => row.key !== "customer_type" && !isUserIdRow(row));
    setCustom(loadedCustom.length ? loadedCustom : DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })));
    setUserId(loadedUserId?.trim() ? loadedUserId : DEMO_USER_ID);
    setUser(loadedUser.length ? loadedUser : DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
    setMatch(ensureRequiredMatchKeys(effectiveMatchData(config.customer_match_data)).map((row) => ({ ...row })));
    setRequireConsent(config.require_consent);
    setGoogleTagGatewayEnabled(config.google_tag_gateway_enabled);
    setGoogleTagGatewayUrl(config.google_tag_gateway_url ?? DEFAULT_GOOGLE_TAG_GATEWAY_URL);
    setPreview(config.platforms[0]?.platform ?? null);
    setFocusPlatform(config.platforms[0]?.platform ?? null);
  }, [config]);

  const runGatewayValidation = async () => {
    setGatewayValidating(true);
    setGatewayValidation(null);
    try {
      setGatewayValidation(await validateGoogleTagGateway(googleTagGatewayUrl.trim()));
    } catch {
      setGatewayValidation(null); // invalid base URL: the inline error below the input covers it
    } finally {
      setGatewayValidating(false);
    }
  };

  const save = useMutation({
    mutationFn: (body: AnalyticsConfigIn) => apiPut<AnalyticsConfig>("/config", body),
    onSuccess: (cfg) => {
      // Explicit Config save (incl. Customer match data edits) wins over the
      // last checkout's shipping copy, so match-data edits drive checkout.
      clearLastShipping();
      qc.setQueryData(CONFIG_KEY, cfg);
      toast.success(`${cfg.platforms.length} platform${cfg.platforms.length > 1 ? "s" : ""} now active`);
      navigate("/shop");
    },
    onError: () => toast.error("Could not save configuration"),
  });

  const enabled = PLATFORM_ORDER.filter((p) => draft[p].enabled);
  // Server-mode GA4 sends via Measurement Protocol and never loads a tag, so it
  // cannot use the Google Tag Gateway (which only proxies browser tags).
  const enabledGoogleTags = enabled.some((p) => GOOGLE_TAG_PLATFORMS.includes(p) && !draft[p].server);
  const ga4ServerOnly = enabled.includes("ga4") && draft.ga4.server && !enabledGoogleTags;
  useEffect(() => {
    if (!enabledGoogleTags) setGoogleTagGatewayEnabled(false);
  }, [enabledGoogleTags]);
  const minLen = (p: Platform) => (p === "matomo" || p === "matomo_tag_manager" || p === "rybbit" ? 1 : 3);
  const invalid = enabled.filter((p) =>
    draft[p].id.trim().length < minLen(p) ||
    (p === "insider" && !draft[p].extra.trim()) ||
    (p === "statsig" && !draft[p].id.trim().startsWith("client-")) ||
    (p === "abtasty" && !/^\d+$/.test(draft[p].extra.trim())) ||
    (p === "bingads" && !/^\d+$/.test(draft[p].id.trim())) ||
    (["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) && !isSecureScriptUrl(draft[p].id.trim())) ||
    (p === "fathom" && Boolean(draft[p].extra.trim()) && !isSecureScriptUrl(draft[p].extra.trim())) ||
    (p === "piano" && (!/^\d+$/.test(draft[p].id.trim()) || !isSecureScriptUrl(draft[p].extra.trim()))) ||
    (p === "pug" && !draft[p].extra.trim().startsWith("pub_")) ||
    (p === "countly" && !isSecureScriptUrl(draft[p].extra.trim())) ||
    (["mixpanel", "amplitude", "segment"].includes(p) && Boolean(draft[p].extra.trim()) && !parseGroupSpec(draft[p].extra)) ||
    (p === "posthog" && Boolean(draft[p].extra.trim()) && parsePosthogExtra(draft[p].extra).malformed) ||
    (p === "googleads" && (!/^AW-\d+$/.test(draft[p].id.trim()) || !draft[p].extra.trim())),
  );
  const invalidGatewayUrl = googleTagGatewayEnabled && enabledGoogleTags && !isSecureGatewayUrl(googleTagGatewayUrl);
  const gatewayUrlMalformed = Boolean(googleTagGatewayUrl.trim()) && !isSecureGatewayUrl(googleTagGatewayUrl);
  const settings: PlatformSetting[] = enabled.map((p) => {
    const serverOn = SERVER_PLATFORMS.includes(p) && draft[p].server;
    return {
      platform: p,
      analytics_id: draft[p].id.trim(),
      extra: draft[p].extra.trim() || null,
      // Browser-only settings are not sent in Server mode (no tag runs them).
      session_replay: !serverOn && p in REPLAY_DEFAULT ? draft[p].replay : null,
      replay_sample: !serverOn && p in REPLAY_DEFAULT ? draft[p].sample : null,
      // GA4 debug stays live in Server mode: the backend adds debug_mode params to Measurement Protocol.
      debug_mode: debugSupported(p) && (!serverOn || p === "ga4") ? draft[p].debug : null,
      user_data_enabled: userDataSupported(p) ? draft[p].userData : null,
      autocapture_options: !serverOn && autocaptureSupported(p) ? draft[p].autocapture : null,
      simulated_mode: EXPERIMENTATION_PLATFORMS.includes(p) ? draft[p].simulated : null,
      simulated_allocation: EXPERIMENTATION_PLATFORMS.includes(p) && draft[p].simulated ? draft[p].allocation : null,
      server_mode: SERVER_PLATFORMS.includes(p) ? draft[p].server : null,
      // Write-only token: blank keeps the saved one (API never returns it).
      server_token: serverOn && draft[p].serverToken.trim() ? draft[p].serverToken.trim() : null,
      // Meta/TikTok Test Events code rides on every event in either mode:
      // browser events carry it as a track/page property, server events as the
      // top-level vendor API field beside data.
      test_event_code: (p === "fbpixel" || p === "tiktok") && draft[p].testEventCode.trim() ? draft[p].testEventCode.trim() : null,
    };
  });
  const shown = preview && draft[preview].enabled ? preview : enabled[0];
  const focusedPlatform = focusPlatform && draft[focusPlatform].enabled ? focusPlatform : enabled[0] ?? null;
  const pricingCounts = pricingTierCounts(PLATFORM_ORDER);
  const platformMatches = (p: Platform) => {
    if (selectedOnly && !draft[p].enabled) return false;
    const q = platformQuery.trim().toLowerCase();
    if (!q) return true;
    const m = PLATFORM_META[p];
    const tier = PRICING_TIERS[pricingTier(p)];
    return m.label.toLowerCase().includes(q) || m.short.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || tier.label.toLowerCase().includes(q) || tier.shortLabel.toLowerCase().includes(q);
  };
  const visibleGroups = PLATFORM_GROUPS.filter((g) => (platformCategory === "all" || platformCategory === g.id) && g.platforms.some(platformMatches)).map((g) => ({ ...g, platforms: g.platforms.filter(platformMatches), total: g.platforms.length, onCount: g.platforms.filter((p) => draft[p].enabled).length }));
  const shownSetting = settings.find((s) => s.platform === shown);
  // User ID is edited in its own field; it is persisted as the leading user_id row
  // so runtime identify calls (which read user_properties) keep working unchanged.
  const trimmedUserId = userId.trim();
  const propertyRows = user.filter((u) => u.key.trim() && u.key.trim().toLowerCase() !== "user_id");
  const userObject = { ...(trimmedUserId ? { user_id: trimmedUserId } : {}), ...kvToObject(propertyRows) };
  const matchRows = match.filter((r) => r.key.trim());
  const matchObject = kvToObject(matchRows);
  // Warnings only: conflicts explain double-firing risks, they never block Activate.
  const conflicts = detectPlatformConflicts(settings, { label: (p) => PLATFORM_META[p].short });
  const snippetText = !shownSetting
    ? "// Select at least one platform"
    : googleTagGatewayEnabled && !isSecureGatewayUrl(googleTagGatewayUrl)
      ? "// Enter a valid HTTPS Google Tag Gateway base URL."
      : installCode(shownSetting, userObject, requireConsent, googleTagGatewayEnabled ? googleTagGatewayUrl : null, matchObject);

  const [presetId, setPresetId] = useState<string | null>(null);
  const resetPlatformSelection = () => {
    setDraft(emptyDraft());
    setPresetId(null);
    setPreview(null);
    setFocusPlatform(null);
    setGoogleTagGatewayEnabled(false);
    setGoogleTagGatewayUrl(DEFAULT_GOOGLE_TAG_GATEWAY_URL);
    setWarningsOpen(false);
    toast.info("Platform selections reset", { description: "Platform IDs and replay options were cleared. Other settings were kept." });
  };

  const applyPreset = (ps: Preset) => {
    if (presetId === ps.id) {
      setDraft(emptyDraft());
      setCustom(DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })));
      setUserId(DEMO_USER_ID);
      setUser(DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
      setMatch(ensureRequiredMatchKeys(DEMO_MATCH_DATA).map((row) => ({ ...row })));
      setRequireConsent(true);
      setGoogleTagGatewayEnabled(false);
      setGoogleTagGatewayUrl(DEFAULT_GOOGLE_TAG_GATEWAY_URL);
      setPreview(null);
      setFocusPlatform(null);
      setPresetId(null);
      toast.info("Demo preset cleared", { description: "Platforms cleared and form defaults restored." });
      return;
    }
    const d = emptyDraft();
    for (const [p, v] of Object.entries(ps.platforms) as [Platform, NonNullable<Preset["platforms"][Platform]>][])
      d[p] = { enabled: true, id: v.id, extra: v.extra ?? "", replay: v.replay ?? REPLAY_DEFAULT[p] ?? false, sample: v.sample ?? 100, debug: DEBUG_DEFAULT[p] ?? false, userData: v.userData ?? false, simulated: false, allocation: 50, autocapture: autocaptureDefaults(p), server: false, serverToken: "", hasServerToken: false, testEventCode: "" };
    setDraft(d);
    setCustom(ps.custom);
    setUserId(ps.userId || DEMO_USER_ID);
    setUser(ps.user.filter((row) => row.key.trim().toLowerCase() !== "user_id"));
    setRequireConsent(ps.requireConsent);
    setGoogleTagGatewayEnabled(false);
    setGoogleTagGatewayUrl(DEFAULT_GOOGLE_TAG_GATEWAY_URL);
    setPreview(Object.keys(ps.platforms)[0] as Platform);
    setFocusPlatform(Object.keys(ps.platforms)[0] as Platform);
    setPresetId(ps.id);
    toast.success(`${ps.name} loaded`, { description: "IDs are demo placeholders: review, then Activate." });
  };

  // Matomo and Piwik PRO both own window._paq, so only one can run at a time.
  const PAQ_RIVAL: Partial<Record<Platform, Platform>> = { matomo: "piwikpro", piwikpro: "matomo" };
  const toggle = (p: Platform) => {
    const rival = PAQ_RIVAL[p];
    const removingLastGoogleTag = draft[p].enabled && GOOGLE_TAG_PLATFORMS.includes(p) &&
      !enabled.some((enabledPlatform) => enabledPlatform !== p && GOOGLE_TAG_PLATFORMS.includes(enabledPlatform));
    if (removingLastGoogleTag) setGoogleTagGatewayEnabled(false);
    if (!draft[p].enabled && rival && draft[rival].enabled) {
      setDraft((d) => ({ ...d, [rival]: { ...d[rival], enabled: false } }));
      toast.info(`${PLATFORM_META[rival].short} turned off`, { description: "Matomo and Piwik PRO share the _paq queue: only one can run per page." });
    }
    setDraft((d) => ({ ...d, [p]: { ...d[p], enabled: !d[p].enabled } }));
    if (!draft[p].enabled) { setPreview(p); setFocusPlatform(p); }
  };
  const setField = (p: Platform, k: "id" | "extra", v: string) => setDraft((d) => ({ ...d, [p]: { ...d[p], [k]: v } }));

  // Per-platform configuration form (ID, extras, disclaimers, toggles): rendered
  // by the Configure-selected section inside the merged Launch panel.
  const renderPlatformFields = (p: Platform) => {
    const meta = PLATFORM_META[p];
    const idHint = idFormatHint(p, draft[p].id);
    const idTrimmed = draft[p].id.trim();
    const idUsesScriptUrl = ["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p);
    const hardIdError = idUsesScriptUrl && idTrimmed && !isSecureScriptUrl(idTrimmed)
      ? "Enter an absolute HTTPS tracking script URL."
      : p === "piano" && idTrimmed && !/^\d+$/.test(idTrimmed)
        ? "Enter the numeric Piano Analytics site ID."
        : p === "statsig" && idTrimmed && !idTrimmed.startsWith("client-")
          ? "Statsig IDs start with client-."
          : p === "bingads" && idTrimmed && !/^\d+$/.test(idTrimmed)
            ? "Enter the numeric Bing Ads ID."
            : p === "googleads" && idTrimmed && !/^AW-\d+$/.test(idTrimmed)
              ? "Google Ads IDs look like AW-123456789."
              : idTrimmed && idTrimmed.length < minLen(p)
                ? `Use at least ${minLen(p)} characters.`
                : null;
    const idValid = Boolean(idTrimmed) && !hardIdError && !idHint;
    const groupSpec = p === "posthog" ? parsePosthogExtra(draft[p].extra).group : ["mixpanel", "amplitude", "segment"].includes(p) ? parseGroupSpec(draft[p].extra) : null;
    const autocaptureOptions = autocaptureDefs(p);
    const autocaptureEnabledCount = autocaptureOptions.filter((option) => draft[p].autocapture[option.key]).length;
    const autocaptureSummary = autocaptureEnabledCount === 0 ? "None on" : autocaptureEnabledCount === autocaptureOptions.length ? "All on" : `${autocaptureEnabledCount} of ${autocaptureOptions.length} on`;
    const isServer = SERVER_PLATFORMS.includes(p) && draft[p].server;
    return (
      <div className="mt-3 animate-fade-up space-y-1.5">
      {EXPERIMENTATION_SETUP[p] && (
        <div className={`space-y-0.5 rounded-md px-2.5 py-1.5 text-[10px] leading-snug ring-1 ${draft[p].simulated ? "bg-[#F5F3FF] text-[#5B21B6] ring-[#DDD6FE]" : "bg-[#FFF7E6] text-[#7A4A00] ring-[#F2D492]"}`} data-testid={`config-${p}-disclaimer`}>
          <p className={`font-medium ${draft[p].simulated ? "text-[#5B21B6]" : "text-[#7A4A00]"}`}>A/B testing setup</p>
          <p>{draft[p].simulated ? <>Simulated A/B test is on. The demo fills a fake preset ID and assigns <SetupCode>hero_cta_v1</SetupCode> and <SetupCode>free_express_threshold_v1</SetupCode> locally: no experiment needs to exist in {meta.short}, and no vendor script is loaded. Turn the toggle off to use a real {meta.short} configuration.</> : EXPERIMENTATION_SETUP[p]}</p>
        </div>
      )}
      <div>
        <Label htmlFor={`id-${p}`} className="text-xs font-medium text-[#D32F2F]">{meta.idLabel} (required)</Label>
        <div className="relative mt-1">
          <Input id={`id-${p}`} type={idUsesScriptUrl ? "url" : "text"} value={draft[p].id} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "id", e.target.value)} placeholder={meta.placeholder} className="h-9 bg-white pr-8 font-mono text-sm" aria-invalid={Boolean(hardIdError)} aria-describedby={(hardIdError || idHint) ? `config-id-format-hint-${p}` : idTrimmed ? `config-id-status-text-${p}` : undefined} data-testid={`config-analytics-id-input-${p}`} />
          {idTrimmed && (
            <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2" data-testid={`config-id-status-${p}`} data-valid={idValid}>
              {idValid ? <Check className="size-4 text-[#248A3D]" strokeWidth={3} aria-hidden /> : <X className="size-4 text-[#D32F2F]" strokeWidth={3} aria-hidden />}
            </span>
          )}
          <span className="sr-only" role="status" data-testid={`config-id-status-text-${p}`}>{idTrimmed ? (idValid ? "ID format looks valid." : "ID format needs checking.") : ""}</span>
          {(hardIdError || idHint) && (
            <div id={`config-id-format-hint-${p}`} role="note" data-testid={`config-id-format-hint-${p}`} className={`pointer-events-none absolute top-full right-0 z-30 mt-1.5 flex w-max max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] leading-snug shadow-lg ring-1 animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150 ${hardIdError ? "bg-[#FFF1F0] text-[#B42318] ring-[#F3B3AC]" : "bg-[#FFF7E6] text-[#7A4A00] ring-[#F2D492]"}`}>
              {hardIdError ? <X className="size-3.5 shrink-0 text-[#D32F2F]" strokeWidth={3} aria-hidden /> : <TriangleAlert className="size-3.5 shrink-0 text-[#B54708]" aria-hidden />}
              <span>{hardIdError ?? <>Expected format: <span className="font-mono">{idHint}</span>.</>}</span>
            </div>
          )}
        </div>
        {TAG_MANAGEMENT_DISCLAIMER[p] && (
          <div className={DISCLAIMER_CLASS} data-testid={`config-${p}-disclaimer`}>
            <p>{TAG_MANAGEMENT_DISCLAIMER[p]}</p>
          </div>
        )}
        {p === "d365" && (
          <div className={DISCLAIMER_CLASS} data-testid="config-d365-disclaimer">
            <p>Customer Insights web tracking records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Dynamics 365 events. Product, cart, checkout, and purchase events are not sent.</p>
          </div>
        )}
        {p === "salesforcemc" && (
          <div className={DISCLAIMER_CLASS} data-testid="config-salesforcemc-disclaimer">
            <p>Web Collect records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Marketing Cloud events. Product, cart, checkout, and purchase events are not sent.</p>
          </div>
        )}
        {p === "statsig" && draft[p].id && !draft[p].id.trim().startsWith("client-") && <p className="mt-1 text-xs text-[#D32F2F]">Use a Statsig client SDK key starting with “client-”.</p>}
        {p === "bingads" && draft[p].id && !/^\d+$/.test(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric Microsoft UET tag ID.</p>}
      </div>
      {p === "heap" && (
        <div>
          <Label htmlFor={`extra-${p}`} className="text-xs text-[#6E6E73]">Server region / endpoint (optional, server mode)</Label>
          <Input id={`extra-${p}`} type="text" value={draft[p].extra} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "extra", e.target.value)} placeholder="us (default) or eu or https://c.eu.heap-api.com/api/track" className="mt-1 h-9 bg-white font-mono text-sm" data-testid={`config-extra-input-${p}`} />
          <p className="mt-1 text-[11px] text-[#86868B]">Leave blank for US. Use <span className="font-mono">eu</span> for EU. Full HTTPS endpoint also accepted.</p>
        </div>
      )}
      {meta.extraLabel && p !== "heap" && (
        <div>
          <Label htmlFor={`extra-${p}`} className={REQUIRED_EXTRA.includes(p) ? "text-xs font-medium text-[#D32F2F]" : "text-xs text-[#6E6E73]"}>{meta.extraLabel}{REQUIRED_EXTRA.includes(p) ? " (required)" : " (optional)"}</Label>
          <Input id={`extra-${p}`} type={p === "d365" || p === "piano" || p === "fathom" || p === "countly" ? "url" : "text"} value={draft[p].extra} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "extra", e.target.value)} placeholder={meta.extraPlaceholder} className="mt-1 h-9 bg-white font-mono text-sm" aria-invalid={(p === "d365" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "piano" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "fathom" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "countly" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "pug" && Boolean(draft[p].extra) && !draft[p].extra.trim().startsWith("pub_")) || (p === "abtasty" && Boolean(draft[p].extra) && !/^\d+$/.test(draft[p].extra.trim())) || (["mixpanel", "amplitude", "segment"].includes(p) && Boolean(draft[p].extra.trim()) && !parseGroupSpec(draft[p].extra)) || (p === "posthog" && Boolean(draft[p].extra.trim()) && parsePosthogExtra(draft[p].extra).malformed)} data-testid={`config-extra-input-${p}`} />
          {p === "spotify" && <p className="mt-1 text-[11px] text-[#86868B]">Server mode: used as capi_connection_id. Leave blank only if the ID above is already the UUID Connection ID.</p>}
          {p === "abtasty" && draft[p].extra && !/^\d+$/.test(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric AB Tasty campaign ID.</p>}
          {p === "piano" && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS collection domain.</p>}
          {p === "piano" && !draft[p].extra.trim() && <p className="mt-1 text-xs text-[#D32F2F]">Enter the collection domain from your Piano data collection portal.</p>}
          {p === "fathom" && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS script URL.</p>}
          {p === "pug" && draft[p].extra && !draft[p].extra.trim().startsWith("pub_") && <p className="mt-1 text-xs text-[#D32F2F]">Enter a Pug public API key starting with “pub_”.</p>}
          {p === "countly" && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS URL.</p>}
          {p === "rybbit" && <p className="mt-1 text-[11px] text-[#86868B]">Server mode: used as API host base (POST /api/track). Optional API key enables server-side visitor attribution.</p>}
          {p === "mixpanel" && <p className="mt-1 text-xs text-[#6E6E73]">Optional Group Analytics attribution as <span className="font-mono">group-key:group-id</span>.</p>}
          {p === "mixpanel" && draft[p].extra.trim() && !parseGroupSpec(draft[p].extra) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the group as key:id, e.g. company:aura_demo_company.</p>}
          {p === "amplitude" && <p className="mt-1 text-xs text-[#6E6E73]">Optional Groups attribution as <span className="font-mono">group-key:group-id</span> (amplitude.setGroup + groupIdentify).</p>}
          {p === "segment" && <p className="mt-1 text-xs text-[#6E6E73]">Optional: associates the user with a group via the analytics.group call, entered as <span className="font-mono">group-key:group-id</span>: Segment groups by ID, so the ID part is used.</p>}
          {["amplitude", "segment"].includes(p) && draft[p].extra.trim() && !parseGroupSpec(draft[p].extra) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the group as key:id, e.g. company:aura_demo_company.</p>}
          {p === "posthog" && <p className="mt-1 text-xs text-[#6E6E73]">API host alone, a group as <span className="font-mono">company:aura_demo_company</span>, or both joined by <span className="font-mono">|</span>.</p>}
          {p === "posthog" && draft[p].extra.trim() && parsePosthogExtra(draft[p].extra).malformed && <p className="mt-1 text-xs text-[#D32F2F]">Enter an API host URL and/or a group as key:id, joined by |.</p>}
          {groupSpec && GROUP_ANALYTICS_REQUIREMENT[p] && (
            <div className={DISCLAIMER_CLASS} data-testid={`config-${p}-group-disclaimer`}>
              <p>{GROUP_ANALYTICS_REQUIREMENT[p]?.(groupSpec.key)}</p>
            </div>
          )}
        </div>
      )}
      {SERVER_PLATFORMS.includes(p) && (
        <div className="rounded-lg border border-[#BFE6DD] bg-[#EAF7F3] px-2.5 py-1.5" data-testid={`config-server-row-${p}`}>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-xs font-medium">Measurement delivery</p>
            <div className="flex shrink-0 rounded-full bg-white p-0.5 ring-1 ring-[#CFE9E2]" role="group" aria-label={`Measurement delivery for ${meta.short}`}>
              <button type="button" aria-pressed={!draft[p].server} onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], server: false } }))} className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${!draft[p].server ? "bg-[#0F766E] text-white" : "text-[#6E6E73] hover:text-[#1D1D1F]"}`} data-testid={`config-channel-browser-${p}`}>
                SDK
              </button>
              <button type="button" aria-pressed={draft[p].server} onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], server: true } }))} className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${draft[p].server ? "bg-[#0F766E] text-white" : "text-[#6E6E73] hover:text-[#1D1D1F]"}`} data-testid={`config-channel-server-${p}`}>
                Server
              </button>
            </div>
          </div>
          <p className="mt-1 text-[10px] leading-snug text-[#6E6E73]">
            {draft[p].server
              ? `Events are sent via the server to the vendor API. Consent is checked again on the server.${!SERVER_TOKEN_LABEL[p] ? " The ID entered above is used as the token." : ""}${p === "ga4" ? " Google Tag Gateway does not apply for server-delivered measurement." : ""}`
              : `The ${meta.short} SDK loads in the browser and sends events to the vendor API.`}
          </p>
          {p === "tiktok" && draft[p].server && (
            <p className="mt-1 text-[10px] leading-snug text-[#7A4A00]" data-testid="config-tiktok-server-disclaimer">Server sends may fail depending on hosting: TikTok can block some server IPs before accepting events. SDK mode is unaffected.</p>
          )}
          {draft[p].server && SERVER_TOKEN_LABEL[p] && (
            <div className="mt-1.5">
              <Input id={`server-token-${p}`} type="password" autoComplete="off" aria-label={`${SERVER_TOKEN_LABEL[p]} (optional)`} value={draft[p].serverToken} onFocus={() => setPreview(p)} onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], serverToken: e.target.value } }))} placeholder={draft[p].hasServerToken ? "Saved: leave blank to keep" : SERVER_TOKEN_LABEL[p]} className="h-9 bg-white font-mono text-sm" data-testid={`config-server-token-input-${p}`} />
              {p === "spotify" && (
                <p className="mt-1 text-[10px] leading-snug text-[#6E6E73]">Paste the CAPI token string only — not a URL or Bearer prefix.</p>
              )}
            </div>
          )}
          {(p === "fbpixel" || p === "tiktok") && (
            <div className="mt-1.5">
              <Input id={`${p === "fbpixel" ? "meta" : "tiktok"}-test-event-code-${p}`} type="text" autoComplete="off" aria-label={`${meta.short} test event code (optional)`} value={draft[p].testEventCode} onFocus={() => setPreview(p)} onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], testEventCode: e.target.value } }))} placeholder="TEST12345" className="h-9 bg-white font-mono text-sm" data-testid={`config-${p === "fbpixel" ? "meta" : "tiktok"}-test-event-code-input-${p}`} />
              <p className="mt-1 text-[10px] leading-snug text-[#6E6E73]">Test event code from Events Manager Test Events: events sent with it show there.</p>
            </div>
          )}
        </div>
      )}
      {debugSupported(p) && (
        <div className={`${TOGGLE_ROW_CLASS} bg-[#F5F5F7] ${isServer && p !== "ga4" ? "opacity-60" : ""}`} data-testid={`config-debug-row-${p}`} title={isServer && p !== "ga4" ? "Browser-only: no tag loads in Server mode" : undefined}>
          <p className="min-w-0 flex-1 truncate text-xs font-medium">Debug mode</p>
          <MiniSwitch checked={draft[p].debug} disabled={isServer && p !== "ga4"} ariaLabel={`Debug mode for ${meta.short}`} onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], debug: !d[p].debug } }))} testId={`config-debug-switch-${p}`} />
        </div>
      )}
      {userDataSupported(p) && (
        <div className={`${TOGGLE_ROW_CLASS} ${USER_DATA_ROW_LABEL[p] ? "border border-[#D6E2EE] bg-[#F4F8FB]" : "border border-[#D3E3FD] bg-[#E8F0FE]"}`} data-testid={`config-userdata-row-${p}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{USER_DATA_ROW_LABEL[p] ?? "Enhanced conversions data"}</p>
            <p className="mt-px text-[10px] leading-snug text-[#6E6E73]" title={isServer ? (p === "ga4" ? "Server-side: checkout email and phone are SHA-256 hashed before sending, from checkout on." : p === "fbpixel" ? "Server-side: external_id is SHA-256 hashed on every event; checkout email and phone are hashed from checkout on." : "Server-side: match data is SHA-256 hashed before sending.") : USER_DATA_ROW_HINT[p]}>{isServer ? (p === "ga4" ? "Server-side: checkout email and phone are SHA-256 hashed before sending, from checkout on." : p === "fbpixel" ? "Server-side: external_id is hashed on every event; checkout email and phone from checkout on." : "Server-side: match data is SHA-256 hashed before sending.") : USER_DATA_ROW_HINT[p]}</p>
          </div>
          <MiniSwitch checked={draft[p].userData} ariaLabel={`${USER_DATA_ROW_LABEL[p] ?? "Enhanced conversions data"} for ${meta.short}`} onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], userData: !d[p].userData } }))} testId={`config-userdata-switch-${p}`} />
        </div>
      )}
      {EXPERIMENTATION_PLATFORMS.includes(p) && (
        <div className={`${TOGGLE_ROW_CLASS} border border-[#DDD6FE] bg-[#F5F3FF]`} data-testid={`config-simulated-row-${p}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-[#5B21B6]">Simulated A/B test</p>
            <p className="mt-px line-clamp-2 text-[10px] leading-snug text-[#6E6E73]" title="Fake preset ID; assigns hero_cta_v1 + free_express_threshold_v1 locally. No vendor script loaded.">Fake preset ID; assigns <span className="font-mono">hero_cta_v1</span> + <span className="font-mono">free_express_threshold_v1</span> locally. No vendor script loaded.</p>
          </div>
          <MiniSwitch checked={draft[p].simulated} ariaLabel={`Simulated A/B test for ${meta.short}`} onClick={() => setDraft((d) => {
              const on = !d[p].simulated;
              const preset = SIMULATED_EXPERIMENT_PRESET[p];
              return { ...d, [p]: { ...d[p], simulated: on, ...(on && preset ? { id: d[p].id.trim() ? d[p].id : preset.id, extra: preset.extra && !d[p].extra.trim() ? preset.extra : d[p].extra } : {}) } };
            })} testId={`config-simulated-switch-${p}`} />
        </div>
      )}
      {EXPERIMENTATION_PLATFORMS.includes(p) && draft[p].simulated && (
        <div className="space-y-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5" data-testid={`config-simulated-allocation-row-${p}`}>
          <div className="flex items-center gap-2">
            <Label htmlFor={`allocation-${p}`} className="whitespace-nowrap text-[11px] text-[#6E6E73]">Treatment allocation</Label>
            <input
              id={`allocation-${p}`}
              type="range"
              min={10}
              max={90}
              step={10}
              value={draft[p].allocation}
              onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], allocation: Number(e.target.value) } }))}
              className="h-1 flex-1 cursor-pointer rounded-full accent-[#7C3AED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/40"
              aria-label={`Treatment allocation percent for ${meta.short}`}
              data-testid={`config-simulated-allocation-slider-${p}`}
            />
            <span className="flex items-center rounded-md border border-[#D2D2D7] bg-white px-1.5">
              <input
                type="number"
                min={10}
                max={90}
                value={draft[p].allocation}
                onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], allocation: Math.max(10, Math.min(90, Math.round(Number(e.target.value) || 50))) } }))}
                className="h-6 w-10 bg-transparent text-right font-mono text-xs outline-none"
                aria-label="Treatment allocation percent"
                data-testid={`config-simulated-allocation-input-${p}`}
              />
              <span className="text-xs text-[#86868B]">%</span>
            </span>
          </div>
          <p className="text-[10px] leading-snug text-[#6E6E73]">{100 - draft[p].allocation}% of simulated visitors → control · {draft[p].allocation}% → treatment (buckets 0–99 per visitor, sticky).</p>
        </div>
      )}
      {p in REPLAY_DEFAULT && (
        <div className={`rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 ${isServer ? "opacity-60" : ""}`} data-testid={`config-replay-row-${p}`} title={isServer ? "Browser-only: no tag loads in Server mode" : undefined}>
          <div className="flex items-center gap-2">
            <Label htmlFor={`sample-${p}`} className="whitespace-nowrap text-xs font-medium text-[#1D1D1F]">Session replay</Label>
            <div className="min-w-0 flex-1">
              <input
                id={`sample-${p}`}
                type="range"
                min={0}
                max={100}
                step={25}
                value={draft[p].replay ? snapReplaySample(draft[p].sample) : 0}
                onChange={(e) => {
                  const stop = snapReplaySample(Number(e.target.value));
                  setDraft((d) => ({ ...d, [p]: { ...d[p], replay: stop > 0, sample: stop } }));
                }}
                disabled={isServer}
                className="h-1 w-full cursor-pointer rounded-full accent-[#0071E3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 disabled:cursor-not-allowed"
                aria-label={`Session replay sample rate for ${meta.short}: 0 is off`}
                data-testid={`config-replay-sample-slider-${p}`}
              />
              <div className="relative mt-1 h-3 text-[9px] leading-none text-[#86868B]" aria-hidden="true">
                {REPLAY_STOPS.map((stop) => (
                  <span
                    key={stop}
                    className="absolute top-0 -translate-x-1/2"
                    style={{ left: `calc(${stop}% + ${(0.5 - stop / 100) * 16}px)` }}
                  >
                    {stop === 0 ? "0 · Off" : stop}
                  </span>
                ))}
              </div>
            </div>
            <span className="flex shrink-0 items-center rounded-md border border-[#D2D2D7] bg-white px-1.5">
              <input
                type="number"
                min={0}
                max={100}
                step={25}
                value={draft[p].replay ? snapReplaySample(draft[p].sample) : 0}
                onChange={(e) => {
                  const stop = snapReplaySample(Number(e.target.value) || 0);
                  setDraft((d) => ({ ...d, [p]: { ...d[p], replay: stop > 0, sample: stop } }));
                }}
                disabled={isServer}
                className="h-6 w-10 bg-transparent text-right font-mono text-xs outline-none disabled:cursor-not-allowed"
                aria-label="Session replay sample rate percent: 0 is off"
                data-testid={`config-replay-sample-input-${p}`}
              />
              <span className="text-xs text-[#86868B]">%</span>
            </span>
          </div>
        </div>
      )}
      {autocaptureSupported(p) && (
        <div className={`${TOGGLE_ROW_CLASS} bg-[#F5F5F7] ${isServer ? "opacity-60" : ""}`} data-testid={`config-autocapture-row-${p}`} title={isServer ? "Browser-only: no tag loads in Server mode" : undefined}>
          <p className="min-w-0 flex-1 truncate text-xs font-medium">Autocapture</p>
          <DropdownMenu>
            <DropdownMenuTrigger
              type="button"
              disabled={isServer}
              aria-label={`${p === "umami" ? "Tracker configuration" : "Autocapture"} for ${meta.short}: ${autocaptureSummary}`}
              className="flex h-7 shrink-0 items-center justify-between gap-1 rounded-md border border-[#D2D2D7] bg-white px-2 text-[11px] text-[#1D1D1F] transition-colors hover:border-[#C7C7CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
              data-testid={`config-autocapture-${p}-dropdown`}
            >
              <span className="whitespace-nowrap">{autocaptureSummary}</span>
              <ChevronDown className="size-3.5 shrink-0 text-[#86868B]" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-1.5">
              {autocaptureOptions.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option.key}
                  checked={Boolean(draft[p].autocapture[option.key])}
                  onCheckedChange={(checked) => setDraft((d) => ({ ...d, [p]: { ...d[p], autocapture: { ...d[p].autocapture, [option.key]: checked } } }))}
                  closeOnClick={false}
                  className="items-start py-1.5 pr-8"
                  data-testid={`config-autocapture-option-${p}-${option.key}`}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs text-[#1D1D1F]">{option.label}</span>
                    <span className="truncate font-mono text-[10px] text-[#6E6E73]">{option.event}</span>
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], autocapture: Object.fromEntries(autocaptureOptions.map((option) => [option.key, autocaptureEnabledCount < autocaptureOptions.length])) } }))}
                className="text-xs"
                data-testid={`config-autocapture-${p}-toggle-all`}
              >
                {autocaptureEnabledCount < autocaptureOptions.length ? "Turn all on" : "Turn all off"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <MiniSwitch checked={autocaptureEnabledCount > 0} disabled={isServer} ariaLabel={`All autocapture for ${meta.short}`} onClick={() => setDraft((d) => {
              const next = !Object.values(d[p].autocapture).some(Boolean);
              return { ...d, [p]: { ...d[p], autocapture: Object.fromEntries(autocaptureDefs(p).map((option) => [option.key, next])) } };
            })} testId={`config-autocapture-switch-${p}`} />
        </div>
      )}
    </div>
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      <div className="max-w-2xl animate-fade-up">
        <p className="text-sm font-medium text-[#0071E3]">Step 1 · Admin</p>
        <h1 className="mt-2 text-4xl font-semibold sm:text-5xl" data-testid="config-title">
          Choose Analytics Stack
        </h1>
        <p className="mt-4 text-lg text-[#6E6E73]">
          Turn on as many platforms as you like and enter their IDs.
        </p>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <div className="space-y-8">
          <div className="space-y-3" data-testid="config-demo-accordion">
            <details
              name="demo-accordion"
              className="group overflow-hidden rounded-2xl border border-[#D6E4F5] bg-[#F5F9FF]"
              data-testid="config-presets-section"
            >
              <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#EAF4FF] text-[#0071E3] ring-1 ring-[#C7DFFA]"><Sparkles className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold leading-tight">Demo presets</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#86868B]">Fill platforms + IDs, then Activate.</p>
                </div>
                <span className="hidden font-mono text-[10px] text-[#86868B] sm:block">{PRESETS.length} presets</span>
                <ChevronDown className="size-4 shrink-0 text-[#86868B] transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-[#D6E4F5] px-4 pb-4 pt-3 sm:px-5">
                <div className="grid auto-rows-fr gap-2 sm:grid-cols-2">
                  {PRESETS.map((ps) => {
                    const active = presetId === ps.id;
                    return (
                      <button
                        key={ps.id}
                        type="button"
                        onClick={() => applyPreset(ps)}
                        aria-pressed={active}
                        className={`relative flex min-w-0 flex-col items-start gap-1.5 rounded-xl border bg-white p-2.5 text-left transition-[border-color,box-shadow] duration-150 hover:border-[#C7C7CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${active ? "border-[#0071E3] shadow-[0_0_0_3px_rgba(0,113,227,0.12)]" : "border-[#E5E5EA]"}`}
                        data-testid={`config-preset-${ps.id}`}
                      >
                        <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
                          {(Object.keys(ps.platforms) as Platform[]).map((p) => (
                            <span key={p} className="flex size-6 items-center justify-center rounded-full bg-[#F5F5F7] ring-2 ring-white">
                              <PlatformIcon platform={p} size={12} />
                            </span>
                          ))}
                        </span>
                        <span className="w-full min-w-0">
                          <span className="block text-[13px] font-semibold leading-tight">{ps.name}</span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-[#6E6E73]">{ps.blurb}</span>
                        </span>
                        {active && <Check className="absolute top-2.5 right-2.5 size-4 shrink-0 text-[#0071E3]" data-testid={`config-preset-active-${ps.id}`} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
            <GuidedDemoScripts />
          </div>
          <fieldset className="space-y-8" data-testid="config-platform-group">
            <legend className="sr-only">Analytics platforms</legend>
            <div className="sticky top-20 z-20 overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white/95 shadow-sm backdrop-blur" data-testid="config-platform-frozen-module">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5" data-testid="config-platform-selection-controls">
              <div>
                <h2 className="text-lg font-semibold">Platforms</h2>
                <p className="text-sm text-[#86868B]">Select integrations and enter their configuration IDs.</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1" data-testid="config-pricing-legend">
                  <span className="text-xs font-semibold text-[#6E6E73]">Pricing</span>
                  {PRICING_TIER_ORDER.map((tier) => (
                    <span key={tier} className="inline-flex items-center gap-1.5 text-xs" title={PRICING_TIERS[tier].description} data-testid={`config-pricing-legend-${tier}`}>
                      <span className={`size-2 rounded-full ${PRICING_TIERS[tier].dotClass}`} aria-hidden="true" />
                      <span className={`font-medium ${PRICING_TIERS[tier].textClass}`}>{PRICING_TIERS[tier].label}</span>
                      <span className="font-mono text-[11px] text-[#86868B]">{pricingCounts[tier]}</span>
                    </span>
                  ))}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetPlatformSelection}
                className="shrink-0 rounded-full"
                data-testid="config-platform-reset-button"
              >
                <RotateCcw className="size-4" /> Reset selections
              </Button>
            </div>
            <div className="px-4 pb-4 sm:px-5" data-testid="config-platform-toolbar">
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F0F0F2] pt-3">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[#86868B]" aria-hidden />
                  <Input value={platformQuery} onChange={(e) => setPlatformQuery(e.target.value)} placeholder="Search platforms…" aria-label="Search platforms" className="h-9 bg-white pl-8" data-testid="config-platform-search-input" />
                </div>
                <button type="button" onClick={() => setPlatformCategory("all")} aria-pressed={platformCategory === "all"} data-testid="config-platform-filter-all" className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${platformCategory === "all" ? "border-[#0071E3] bg-[#0071E3] text-white" : "border-[#E5E5EA] bg-white text-[#424245] hover:border-[#C7C7CC]"}`}>
                  All <span className="font-mono text-[11px] opacity-70">{PLATFORM_ORDER.length}</span>
                </button>
                {PLATFORM_GROUPS.map((g) => (
                  <button key={g.id} type="button" onClick={() => setPlatformCategory(g.id)} aria-pressed={platformCategory === g.id} data-testid={`config-platform-filter-${g.id}`} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${platformCategory === g.id ? "border-[#0071E3] bg-[#0071E3] text-white" : "border-[#E5E5EA] bg-white text-[#424245] hover:border-[#C7C7CC]"}`}>
                    {GROUP_SHORT_LABEL[g.id] ?? g.title} <span className={`font-mono text-[11px] ${platformCategory === g.id ? "text-[#BFE0FF]" : "text-[#86868B]"}`}>{g.platforms.filter((p) => draft[p].enabled).length}/{g.platforms.length}</span>
                  </button>
                ))}
                <button type="button" role="switch" aria-checked={selectedOnly} onClick={() => setSelectedOnly((v) => !v)} data-testid="config-platform-selected-only-switch" className="inline-flex shrink-0 items-center gap-2 text-[12.5px] font-medium text-[#424245] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded-full">
                  Selected only
                  <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${selectedOnly ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`} aria-hidden="true">
                    <span className={`absolute top-0.5 left-0 size-4 rounded-full bg-white shadow transition-transform duration-150 ${selectedOnly ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                  </span>
                </button>
              </div>
              {enabled.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#F0F0F2] pt-3" data-testid="config-stack-chips">
                  <span className="text-xs font-semibold text-[#6E6E73]">Your stack</span>
                  {enabled.map((p) => (
                    <span key={p} className={`inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs font-semibold ${p === focusedPlatform ? "border-[#0071E3] bg-[#0071E3] text-white" : "border-[#B9D9FA] bg-[#EAF4FF] text-[#0057B8]"}`}>
                      <button type="button" onClick={() => { setFocusPlatform(p); setPreview(p); document.getElementById("config-configure-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} data-testid={`config-stack-chip-${p}`} className="inline-flex items-center gap-1.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                        <PlatformIcon platform={p} size={12} light={p === focusedPlatform} /> {PLATFORM_META[p].short}
                        {invalid.includes(p) && <span className="size-2 rounded-full bg-[#FF9F0A]" title="ID missing or invalid" aria-label="ID missing or invalid" />}
                      </button>
                      <button type="button" onClick={() => toggle(p)} aria-label={`Remove ${PLATFORM_META[p].short} from stack`} data-testid={`config-stack-remove-${p}`} className="flex size-4 items-center justify-center rounded-full bg-white/90 text-[#0071E3] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" style={p === focusedPlatform ? { backgroundColor: "rgba(255,255,255,0.25)", color: "#fff" } : undefined}>
                        <X className="size-3" aria-hidden />
                      </button>
                    </span>
                  ))}
                  <span className="ml-auto font-mono text-xs text-[#86868B]" data-testid="config-platform-enabled-count">{enabled.length} on</span>
                </div>
              )}
              </div>
            </div>
            {visibleGroups.map((g) => (
            <section key={g.id} data-testid={`config-category-${g.id}`}>
              <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="min-w-0 text-[15px] font-semibold">{g.title}</h2>
                <p className="min-w-0 flex-1 text-sm text-[#86868B]">{g.blurb}</p>
                <span className="ml-auto shrink-0 font-mono text-xs text-[#86868B]" data-testid={`config-category-count-${g.id}`}>
                  {g.onCount}/{g.total} on
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
            {g.platforms.map((p) => {
              const on = draft[p].enabled;
              const meta = PLATFORM_META[p];
              const isInvalid = on && invalid.includes(p);
              const tier = pricingTier(p);
              const tierMeta = PRICING_TIERS[tier];
              return (
                <label
                  key={p}
                  title={`${meta.label}: ${meta.description} · ${tierMeta.label}`}
                  className={`relative flex cursor-pointer items-center gap-2.5 rounded-xl border bg-white px-3 py-2.5 transition-[border-color,box-shadow] duration-150 ${on ? "border-[#0071E3] shadow-[0_0_0_3px_rgba(0,113,227,0.12)]" : "border-[#E5E5EA] hover:border-[#C7C7CC]"}`}
                  data-testid={`config-platform-option-${p}`}
                >
                  <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${tierMeta.iconBgClass}`}>
                    <PlatformIcon platform={p} size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] leading-tight font-medium">{meta.short}</span>
                    <span className={`mt-0.5 flex items-center gap-1 truncate text-[10px] leading-tight font-medium ${tierMeta.textClass}`} data-testid={`config-pricing-${p}`} data-tier={tier} title={tierMeta.description}>
                      <span className={`size-1.5 shrink-0 rounded-full ${tierMeta.dotClass}`} aria-hidden="true" />
                      {tierMeta.shortLabel}
                    </span>
                  </span>
                  {isInvalid && <span className="size-2 shrink-0 rounded-full bg-[#FF9F0A]" title="ID missing or invalid" aria-label="ID missing or invalid" />}
                  <input type="checkbox" checked={on} onChange={() => toggle(p)} className="peer absolute inset-0 size-full cursor-pointer opacity-0" data-testid={`config-platform-checkbox-${p}`} />
                  <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0071E3]/40 ${on ? "border-[#0071E3] bg-[#0071E3] text-white" : "border-[#C7C7CC] bg-white"}`} aria-hidden="true">
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                </label>
              );
            })}
              </div>
            </section>
            ))}
            {visibleGroups.length === 0 && (
              <p className="rounded-xl border border-dashed border-[#D2D2D7] px-3 py-4 text-center text-sm text-[#86868B]" data-testid="config-platform-no-results">No platforms match your filters.</p>
            )}
          </fieldset>
          <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 sm:p-6" data-testid="config-event-user-data-section">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold leading-tight">Event &amp; user data</h2>
                <p className="mt-0.5 text-sm text-[#86868B]">Parameters and identity traits sent to enabled platforms.</p>
              </div>
            </div>
            <div className="mt-5 divide-y divide-[#F0F0F2]">
              <div className="pb-6">
                <KVEditor title="Custom parameters" hint="Merged into every event." rows={custom} onChange={setCustom} testid="config-custom-param" keyPlaceholder="environment" valuePlaceholder="demo" addLabel="Add parameter" icon={<Braces className="size-4" />} columns2 />
              </div>
              <section className="py-6" data-testid="config-user-id-section">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white text-[#1D1D1F] ring-1 ring-[#E5E5EA]"><User className="size-4" /></span>
                  <h3 className="text-[15px] font-semibold leading-tight">User ID</h3>
                  <span className="text-xs leading-relaxed text-[#86868B]">Stable identity attached to every event for the identified user.</span>
                </div>
                <Input id="user-id" aria-label="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder={DEMO_USER_ID} className="mt-3 h-11 w-full border-[#7DB8F7] bg-white font-mono text-sm font-semibold text-[#1D1D1F] shadow-[0_0_0_3px_rgba(0,113,227,0.12)] md:text-sm" data-testid="config-user-id-input" />
              </section>
              <div className="py-6">
                <KVEditor title="User properties" hint="Traits on the identified user." rows={user} onChange={setUser} testid="config-user-prop" keyPlaceholder="loyalty_tier" valuePlaceholder="gold" addLabel="Add property" icon={<Fingerprint className="size-4" />} columns2 />
              </div>
              <div className="pt-6" data-testid="config-match-data-section">
                <div className="rounded-xl border border-[#D6E2EE] bg-[#F4F8FB] px-3.5 py-3">
                <KVEditor title="Customer match data" hint={<span className="inline-flex items-center gap-1.5" role="img" aria-label="Meta, TikTok, OpenAI, Snap, X, Pinterest, Reddit, Spotify: when toggled on" title="Meta · TikTok · OpenAI · Snap · X · Pinterest · Reddit · Spotify, when toggled on"><PlatformIcon platform="fbpixel" size={14} /><PlatformIcon platform="tiktok" size={14} /><PlatformIcon platform="openai" size={14} /><PlatformIcon platform="snappixel" size={14} /><PlatformIcon platform="xpixel" size={14} /><PlatformIcon platform="pinterest" size={14} /><PlatformIcon platform="reddit" size={14} /><PlatformIcon platform="spotify" size={14} /><span>when toggled on</span></span>} rows={match} onChange={setMatch} testid="config-match-prop" keyPlaceholder="em" valuePlaceholder="budi@example.com" addLabel="Add field" icon={<ShieldCheck className="size-4" />} columns2 staticKeys={["em", "ph"]} leadingKeys={["em", "ph", "fn", "ln"]} keyOptions={MATCH_KEY_DEFS} note="Sent only with advertising consent. Prefills locked checkout shipping (edit here, not at checkout); defaults to your last order's customer. Keys are the predefined advanced-matching set (em, ph, fn, ln, external_id, ge, db, ct, st, zp, country): em and ph are required, so their keys are fixed (values stay editable); value formats are normalized when sent. Spotify advanced matching starts at checkout: em/ph come from checkout shipping (these rows prefill it), not from match data alone." />
                </div>
              </div>
            </div>
          </section>

          <details className="group overflow-hidden rounded-2xl bg-[#121214] text-[#F5F5F7] shadow-sm" data-testid="config-install-snippet-accordion">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-5 py-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 [&::-webkit-details-marker]:hidden">
              <Code2 className="size-4 text-[#2997FF]" /> Install snippet
              {shown && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-[#D6D6DB]">{PLATFORM_META[shown].short}</span>}
              <span className="ml-auto font-mono text-[10px] text-[#6E6E73]">{snippetText.split("\n").length} lines</span>
              <ChevronDown className="size-4 shrink-0 text-[#98989D] transition-transform group-open:rotate-180" />
            </summary>
            {enabled.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#27272A] px-5 py-3">
              {enabled.map((p) => (
                <button key={p} type="button" onClick={() => setPreview(p)} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${p === shown ? "bg-white font-semibold text-[#121214]" : "border border-white/10 text-[#98989D] hover:border-white/30 hover:text-white"}`} data-testid={`config-snippet-tab-${p}`}>
                  <PlatformIcon platform={p} size={11} light={p !== shown} /> {PLATFORM_META[p].short}
                </button>
              ))}
              </div>
            )}
            <pre
              className="whitespace-pre-wrap border-t border-[#27272A] p-4 font-mono text-[11px] leading-relaxed text-[#F5F5F7] [overflow-wrap:anywhere] sm:p-5"
              data-testid="config-install-snippet"
              dangerouslySetInnerHTML={{ __html: highlightCode(formatCode(snippetText)) }}
            />
          </details>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start lg:max-h-[calc(100vh-6.5rem)] lg:overflow-y-auto lg:pb-1 [scrollbar-width:thin]">
          <div className="overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white shadow-sm" data-testid="config-launch-panel">
            <section id="config-configure-section" className="scroll-mt-24 px-4 py-3" data-testid="config-configure-section" aria-label="Launch and configure">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${!enabled.length ? "bg-[#F5F5F7] text-[#6E6E73] ring-[#E5E5EA]" : invalid.length > 0 || invalidGatewayUrl ? "bg-[#FFF7E6] text-[#B54708] ring-[#F2DFB5]" : "bg-[#E8F8EE] text-[#248A3D] ring-[#BFE8CD]"}`} data-testid="config-launch-status">
                  <span className={`size-1.5 rounded-full ${!enabled.length ? "bg-[#86868B]" : invalid.length > 0 || invalidGatewayUrl ? "bg-[#FF9F0A]" : "bg-[#30D158]"}`} aria-hidden="true" />
                  {!enabled.length ? "No platforms" : invalid.length > 0 || invalidGatewayUrl ? "Needs input" : "Ready"}
                </span>
                <span className="text-[11px] text-[#6E6E73]" data-testid="config-launch-count">{enabled.length} platform{enabled.length === 1 ? "" : "s"}</span>
                {focusedPlatform && (
                  <a href={PLATFORM_META[focusedPlatform].website} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${PLATFORM_META[focusedPlatform].label}`} data-testid={`config-platform-website-${focusedPlatform}`} className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-sm text-xs font-medium text-[#0066CC] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40">
                    Visit platform
                    <ArrowUpRight className="size-3" aria-hidden />
                  </a>
                )}
              </div>
              <h2 className="mt-1.5 text-base font-semibold leading-tight" data-testid="config-configure-title">{focusedPlatform ? PLATFORM_META[focusedPlatform].label : "Launch"}</h2>
              {focusedPlatform && (
                <>
                  <p className="mt-1.5 line-clamp-2 font-mono text-[10px] leading-snug text-[#6E6E73]" title={PLATFORM_META[focusedPlatform].description}>{PLATFORM_META[focusedPlatform].description}</p>
                  <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="Enabled platforms to configure" data-testid="config-configure-tabs">
                    {enabled.map((p) => (
                      <button key={p} type="button" role="tab" aria-selected={p === focusedPlatform} title={PLATFORM_META[p].label} onClick={() => { setFocusPlatform(p); setPreview(p); }} data-testid={`config-configure-tab-${p}`} className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] leading-tight font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${p === focusedPlatform ? "border-[#1D1D1F] bg-[#1D1D1F] text-white" : "border-[#E5E5EA] bg-[#F5F5F7] text-[#424245] hover:border-[#C7C7CC]"}`}>
                        {PLATFORM_META[p].short}
                        {invalid.includes(p) && <span className="size-1.5 shrink-0 rounded-full bg-[#FF9F0A]" title="ID missing or invalid" aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                  {renderPlatformFields(focusedPlatform)}
                </>
              )}
            </section>

                        <section className="border-t border-[#F0F0F2] px-4 py-3" data-testid="config-google-tag-gateway-section">
              <div className="flex items-center gap-2">
                <h2 className="flex-1 text-[13px] font-semibold text-[#1D1D1F]">Google Tag Gateway</h2>
                {!ga4ServerOnly && (
                  <Popover>
                    <PopoverTrigger
                      type="button"
                      aria-label="Google Tag Gateway caveats"
                      data-testid="config-google-tag-gateway-caveats-button"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[#86868B] transition-colors hover:text-[#1D1D1F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
                    >
                      <CircleHelp className="size-4" />
                    </PopoverTrigger>
                    <PopoverContent side="bottom" align="end" sideOffset={6} className="w-72" data-testid="config-google-tag-gateway-caveats">
                      <p className="text-[13px] font-semibold text-[#1D1D1F]">Caveats</p>
                      <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#424245]">
                        {!enabledGoogleTags && <li>Enable GA4, GTM, or Google Ads to turn this on.</li>}
                        <li>The proxy is a single point of failure: no direct fallback when it is down.</li>
                        <li>Google sees visitor geo from the proxy&apos;s headers only.</li>
                        <li>Some hits may still go directly to Google regional endpoints.</li>
                      </ul>
                    </PopoverContent>
                  </Popover>
                )}
                <MiniSwitch checked={googleTagGatewayEnabled} disabled={!enabledGoogleTags} ariaLabel="Google Tag Gateway" onClick={() => setGoogleTagGatewayEnabled((value) => !value)} testId="config-google-tag-gateway-switch" />
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#6E6E73]" data-testid={ga4ServerOnly ? "config-google-tag-gateway-hint" : undefined}>
                {ga4ServerOnly ? "Unavailable while GA4 is in Server mode." : <>First-party <code className="rounded bg-[#F5F5F7] px-1 py-px font-mono text-[10px] text-[#1D1D1F]">/metrics</code> proxy for GA4, GTM, and Google Ads only.</>}
              </p>
              <div className="mt-2">
                  <Label htmlFor="google-tag-gateway-url" className={googleTagGatewayEnabled ? "text-xs font-medium text-[#D32F2F]" : "text-xs text-[#6E6E73]"}>First-party gateway base URL{googleTagGatewayEnabled ? " (required)" : " (optional)"}</Label>
                  <Input
                    id="google-tag-gateway-url"
                    type="url"
                    value={googleTagGatewayUrl}
                    onFocus={() => setPreview(enabled.includes("gtm") ? "gtm" : enabled.includes("ga4") ? "ga4" : "googleads")}
                    onChange={(e) => {
                      setGoogleTagGatewayUrl(e.target.value);
                      setGatewayValidation(null);
                    }}
                    placeholder={DEFAULT_GOOGLE_TAG_GATEWAY_URL}
                    disabled={!googleTagGatewayEnabled}
                    className="mt-1 h-9 bg-white font-mono text-[11px] disabled:cursor-not-allowed disabled:bg-[#F5F5F7] disabled:text-[#86868B] md:text-[11px]"
                    aria-invalid={gatewayUrlMalformed}
                    data-testid="config-google-tag-gateway-url"
                  />
                  {gatewayUrlMalformed && <p className="mt-1 text-xs text-[#D32F2F]">Enter an HTTPS base URL without query parameters (http://localhost allowed for local dev).</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!googleTagGatewayEnabled || gatewayValidating || gatewayUrlMalformed || !googleTagGatewayUrl.trim()}
                      onClick={() => void runGatewayValidation()}
                      className="h-7 bg-white text-[11px]"
                      data-testid="config-google-tag-gateway-validate-button"
                    >
                      {gatewayValidating ? <LoaderCircle className="size-3.5 animate-spin" /> : <Activity className="size-3.5" />}
                      {gatewayValidating ? "Validating…" : "Validate gateway"}
                    </Button>
                    {gatewayValidation && (
                      <span className={`text-xs font-medium ${gatewayValidation.healthy.ok && gatewayValidation.geo.ok ? "text-[#248A3D]" : "text-[#D32F2F]"}`} data-testid="config-google-tag-gateway-validation-summary">
                        {gatewayValidation.healthy.ok && gatewayValidation.geo.ok ? "Gateway healthy: geo headers passing" : "Gateway validation failed"}
                      </span>
                    )}
                  </div>
                  {gatewayValidation && (
                    <ul className="mt-2 space-y-1.5" data-testid="config-google-tag-gateway-validation-results">
                      {([["healthy", "Health check", gatewayValidation.healthy], ["geo", "Geo headers (validate_geo)", gatewayValidation.geo]] as const).map(([key, label, check]) => (
                        <li key={key} className="flex flex-col gap-1 text-xs" data-testid={`config-google-tag-gateway-${key}-result`}>
                          <span className="flex items-center gap-2">
                            {check.ok ? <Check className="size-3.5 shrink-0 text-[#248A3D]" /> : <X className="size-3.5 shrink-0 text-[#D32F2F]" />}
                            <span className="font-medium">{label}</span>
                          </span>
                          <span className="flex items-start gap-2">
                            <code className="min-w-0 flex-1 break-all font-mono text-[8px] leading-snug text-[#6E6E73]" title={check.url}>{check.url}</code>
                            <span className={`shrink-0 font-medium ${check.ok ? "text-[#248A3D]" : "text-[#D32F2F]"}`}>{check.detail}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            </section>

            <section className="border-t border-[#F0F0F2] px-4 py-3" data-testid="config-consent-section">
              <div className="flex items-center gap-2">
                <h2 className="flex-1 text-[13px] font-semibold text-[#1D1D1F]">Cookie consent banner</h2>
                <MiniSwitch checked={requireConsent} ariaLabel="Require cookie consent" onClick={() => setRequireConsent((v) => !v)} testId="config-require-consent-switch" />
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#6E6E73]" data-testid="config-require-consent-description">
                {requireConsent
                  ? "Tags wait for the visitor’s consent before firing."
                  : "No banner. Tags fire immediately."}
              </p>
            </section>

            {conflicts.length > 0 && (
            <section className="border-t border-[#F2D492] bg-[#FFF7E6]" data-testid="config-conflict-warnings" aria-label="Stack conflict warnings">
              <button
                type="button"
                onClick={() => setWarningsOpen((v) => !v)}
                aria-expanded={warningsOpen}
                aria-controls="config-conflict-details"
                className="flex w-full items-center gap-2 border-l-4 border-l-[#FF9F0A] bg-[#FFF7E6] px-5 py-3 text-left transition-colors duration-150 hover:bg-[#FFEFCC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF9F0A]/60"
                data-testid="config-conflict-toggle"
              >
                <TriangleAlert className="size-4 shrink-0 text-[#D97706]" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  <span className="font-semibold text-[#7A4A00]">{conflicts.length} Potential conflict{conflicts.length === 1 ? "" : "s"} on selected platforms</span>
                </span>
                <ChevronDown className={`size-4 shrink-0 text-[#B54708] transition-transform duration-200 ${warningsOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {warningsOpen && (
              <div id="config-conflict-details" className="px-5 pt-1 pb-4">
                <p className="py-2 text-[11px] leading-relaxed text-[#86868B]">Review these overlaps before activating: some results may be double-counted.</p>
                <ul className="divide-y divide-[#F0F0F2]">
                  {conflicts.map((c) => (
                    <li key={c.id} className="py-3 first:pt-2 last:pb-0" data-testid={`config-conflict-${c.id}`}>
                      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#1D1D1F]">
                        <TriangleAlert className="size-3.5 shrink-0 text-[#B54708]" aria-hidden />
                        {c.title}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">{c.detail}</p>
                      {c.platforms.length > 0 && (
                        <p className="mt-2 flex flex-wrap gap-1.5">
                          {c.platforms.map((p) => (
                            <span key={p} className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[#424245] ring-1 ring-[#E5E5EA]"><PlatformIcon platform={p} size={12} />{PLATFORM_META[p].short}</span>
                          ))}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs leading-relaxed text-[#6E6E73]"><span className="font-semibold text-[#1D1D1F]">Suggested fix:</span> {c.suggestion}</p>
                    </li>
                  ))}
                </ul>
              </div>
              )}
            </section>
            )}
            <section className="border-t border-[#F0F0F2] bg-[#FBFBFD] px-4 py-3">
              <Button
                size="lg"
                disabled={!enabled.length || invalid.length > 0 || Boolean(invalidGatewayUrl) || save.isPending}
                onClick={() => save.mutate({
                  platforms: settings,
                  custom_params: custom.filter((c) => c.key.trim()),
                  user_properties: [...(trimmedUserId ? [{ key: "user_id", value: trimmedUserId }] : []), ...propertyRows],
                  customer_match_data: matchRows,
                  require_consent: requireConsent,
                  google_tag_gateway_enabled: googleTagGatewayEnabled && enabledGoogleTags,
                  google_tag_gateway_url: googleTagGatewayEnabled && enabledGoogleTags ? googleTagGatewayUrl.trim() : null,
                })}
                className="h-12 w-full rounded-full bg-[#0071E3] text-base text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-[0.98]"
                data-testid="config-confirm-button"
              >
                {save.isPending ? "Saving…" : `Activate ${enabled.length || ""} & open the store`} <ArrowRight className="ml-1 size-4" />
              </Button>
              {(!enabled.length || invalid.length > 0 || Boolean(invalidGatewayUrl)) && (
                <p className="mt-2.5 text-center text-xs leading-relaxed text-[#86868B]" data-testid="config-id-hint">
                  {!enabled.length
                    ? "Select at least one platform to continue."
                    : invalid.length
                      ? `Complete required fields for ${invalid.map((p) => p === "insider" ? "Insider One (Partner ID and partner name)" : p === "googleads" ? "Google Ads (AW conversion ID and purchase label)" : p === "statsig" ? "Statsig (client SDK key beginning with client-)" : p === "pug" ? "Pug (project ID and pub_ public API key)" : p === "countly" ? "Countly (app key and HTTPS server URL)" : p === "abtasty" ? "AB Tasty (numeric campaign ID)" : p === "bingads" ? "Microsoft UET (numeric tag ID)" : ["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) ? `${PLATFORM_META[p].short} (HTTPS script URL)` : p === "piano" ? "Piano Analytics (numeric site ID and HTTPS collection domain)" : p === "fathom" ? "Fathom Analytics (HTTPS script URL)" : PLATFORM_META[p].short).join(", ")}.`
                      : "Enter a valid HTTPS Google Tag Gateway base URL."}
                </p>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
