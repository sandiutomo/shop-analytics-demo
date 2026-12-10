import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowRight, ArrowUpRight, Braces, Bug, Check, ChevronDown, Code2, Cookie, Fingerprint, Info, LoaderCircle, MousePointerClick, Plus, RotateCcw, ShieldCheck, Sparkles, TriangleAlert, User, Video, X } from "lucide-react";
import { DEMO_CUSTOM_PARAMETERS, DEMO_MATCH_DATA, DEMO_USER_ID, DEMO_USER_PROPERTIES, clearLastShipping, effectiveMatchData, PRESETS, type Preset } from "@/lib/presets";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { PLATFORM_GROUPS, PLATFORM_META, PLATFORM_ORDER, REPLAY_DEFAULT, installCode, kvToObject, validateGoogleTagGateway, type GatewayValidation } from "@/lib/analytics";
import { DEBUG_DEFAULT, debugSupported } from "@/lib/platformDebug";
import { userDataSupported } from "@/lib/userData";
import { detectPlatformConflicts } from "@/lib/platformConflicts";
import { idFormatHint } from "@/lib/platformIdFormats";
import { highlightCode } from "@/lib/codeHighlight";
import { formatCode } from "@/lib/formatCode";
import { autocaptureDefs, autocaptureSupported } from "@/lib/platformAutocapture";
import { CONFIG_KEY, useShop } from "@/context/ShopContext";
import PlatformIcon from "@/components/PlatformIcon";
import GuidedDemoScripts from "@/components/GuidedDemoScripts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AnalyticsConfig, AnalyticsConfigIn, KeyValue, Platform, PlatformSetting } from "@/lib/types";

type Draft = Record<Platform, { enabled: boolean; id: string; extra: string; replay: boolean; sample: number; debug: boolean; userData: boolean; autocapture: Record<string, boolean> }>;
const GOOGLE_TAG_PLATFORMS: Platform[] = ["gtm", "ga4", "googleads"];
// Tag-management / pipeline platforms load a library or collector hook — the
// actual tags, destinations and rules must be configured in the platform itself.
const TAG_MANAGEMENT_DISCLAIMER: Partial<Record<Platform, string>> = {
  gtm: "GTM loads only the container — every tag, trigger and variable must be configured in GTM for this to be fully working. The demo pushes dataLayer events for your container to consume.",
  adobelaunch: "Adobe Launch loads only the library — every rule, data element and extension must be configured in Launch for this to be fully working. The demo sends Direct Call events for your rules to consume.",
  tealium: "Tealium loads only the tag library — every tag, load rule and extension must be configured in Tealium iQ for this to be fully working. The demo seeds utag_data and utag.link events for your tags to consume.",
  segment: "Segment collects events into your workspace — configure destinations in Segment for this to be fully working. The demo sends track and identify calls to your Segment source.",
  treasuredata: "Treasure Data collects records into your configured database — confirm the database and destination in Treasure Data for this to be fully working.",
  snowplow: "Snowplow sends events to your collector — confirm collector, enrichment and pipeline configuration in Snowplow for this to be fully working.",
  elevar: "Elevar consumes dataLayer events server-side — configure your destinations in Elevar for this to be fully working.",
};
const DISCLAIMER_CLASS = "mt-2 flex items-start gap-1.5 rounded-lg bg-[#F5F5F7] px-2.5 py-2 text-[11px] leading-snug text-[#6E6E73]";
// Platforms whose extra field must be filled before saving (labelled "(required)" in the UI).
const REQUIRED_EXTRA: Platform[] = ["piano", "googleads", "abtasty", "insider", "pug", "countly", "trafficsource"];
const autocaptureDefaults = (p: Platform): Record<string, boolean> =>
  Object.fromEntries(autocaptureDefs(p).map((option) => [option.key, option.defaultOn]));
// Per-platform copy for the customer match-data toggle (`user_data_enabled`):
// Google calls it enhanced conversions; the ad pixels call it advanced matching.
const USER_DATA_ROW_LABEL: Partial<Record<Platform, string>> = {
  fbpixel: "Advanced matching",
  tiktok: "Advanced matching",
  openai: "Advanced matching",
  snappixel: "Advanced matching",
};
const USER_DATA_ROW_HINT: Partial<Record<Platform, string>> = {
  ga4: "Sends consented checkout email, phone, and address as user_data on purchase for Google matching. Requires user-provided data collection turned on in GA4 Admin.",
  googleads: "Sends consented checkout email, phone, and address as user_data on purchase for Google matching. Requires user-provided data collection turned on in GA4 Admin.",
  fbpixel: "Sends Customer match data (email, phone, name, address + external_id) with fbq init for matching; the pixel hashes values in-browser. Also enable Advanced Matching in Events Manager. Sent only with advertising consent.",
  tiktok: "Sends Customer match data (email, phone, external_id) via ttq.identify for matching. Sent only with advertising consent.",
  openai: "Sends SHA-256 hashed Customer match data (email, phone, names, external_id + geo) in the oaiq init user object. Sent only with advertising consent.",
  snappixel: "Sends SHA-256 hashed email/phone from Customer match data in the snaptr init call. Sent only with advertising consent.",
};
const emptyDraft = (): Draft =>
  Object.fromEntries(PLATFORM_ORDER.map((p) => [p, { enabled: false, id: "", extra: "", replay: REPLAY_DEFAULT[p] ?? false, sample: 100, debug: DEBUG_DEFAULT[p] ?? false, userData: false, autocapture: autocaptureDefaults(p) }])) as Draft;

function isSecureGatewayUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password && !url.search && !url.hash;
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

function KVEditor({ title, hint, rows, onChange, testid, keyPlaceholder = "key", valuePlaceholder = "value", addLabel, icon, columns2 = false, note }: { title: string; hint: string; rows: KeyValue[]; onChange: (r: KeyValue[]) => void; testid: string; keyPlaceholder?: string; valuePlaceholder?: string; addLabel?: string; icon?: ReactNode; columns2?: boolean; note?: string }) {
  const update = (i: number, patch: Partial<KeyValue>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <section data-testid={`${testid}-section`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {icon && <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#F5F5F7] text-[#1D1D1F]">{icon}</span>}
        <h3 className="text-[15px] font-semibold leading-tight">{title}</h3>
        <span className="text-xs text-[#86868B]">{hint}</span>
      </div>
      <div className={columns2 ? "mt-3 grid gap-2 sm:grid-cols-2" : "mt-3 space-y-2"}>
        {rows.map((r, i) => (
          <div key={i} className="flex animate-fade-up items-center gap-1.5 rounded-xl bg-[#F5F5F7] p-1.5" data-testid={`${testid}-row-${i}`}>
            <Input value={r.key} placeholder={keyPlaceholder} aria-label={`${title} key`} onChange={(e) => update(i, { key: e.target.value })} className="h-9 flex-[2] border-[#E5E5EA] bg-white font-mono text-[13px]" data-testid={`${testid}-key-input-${i}`} />
            <span className="text-xs font-semibold text-[#A1A1A6]" aria-hidden="true">=</span>
            <Input value={r.value} placeholder={valuePlaceholder} aria-label={`${title} value`} onChange={(e) => update(i, { value: e.target.value })} className="h-9 flex-[3] border-[#E5E5EA] bg-white font-mono text-[13px]" data-testid={`${testid}-value-input-${i}`} />
            <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[#86868B] transition-colors duration-150 hover:bg-white hover:text-[#D32F2F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" aria-label="Remove" data-testid={`${testid}-remove-button-${i}`}>
              <X className="size-4" />
            </button>
          </div>
        ))}
        {rows.length === 0 && <p className={`rounded-xl border border-dashed border-[#D2D2D7] px-3 py-3 text-center text-xs text-[#86868B] ${columns2 ? "sm:col-span-2" : ""}`}>None yet — add one below.</p>}
      </div>
      {note && (
        <div className="mt-3 flex items-start gap-1.5 rounded-lg bg-[#F5F5F7] px-2.5 py-2 text-[11px] leading-snug text-[#6E6E73]">
          <ShieldCheck className="mt-px size-3.5 shrink-0 text-[#86868B]" aria-hidden />
          <p>{note}</p>
        </div>
      )}
      <button type="button" onClick={() => onChange([...rows, { key: "", value: "" }])} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-white px-3 text-xs font-medium text-[#0066CC] transition-colors duration-150 hover:border-[#C7C7CC] hover:bg-[#F5F5F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" data-testid={`${testid}-add-button`}>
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
  const [match, setMatch] = useState<KeyValue[]>(() => effectiveMatchData().map((row) => ({ ...row })));
  const [preview, setPreview] = useState<Platform | null>(null);
  const [requireConsent, setRequireConsent] = useState(true);
  const [googleTagGatewayEnabled, setGoogleTagGatewayEnabled] = useState(false);
  const [googleTagGatewayUrl, setGoogleTagGatewayUrl] = useState("");
  const [gatewayValidation, setGatewayValidation] = useState<GatewayValidation | null>(null);
  const [gatewayValidating, setGatewayValidating] = useState(false);

  // hydrate the form from the saved config once it arrives
  useEffect(() => {
    if (!config?.configured) return;
    const d = emptyDraft();
    for (const s of config.platforms)
      d[s.platform] = { enabled: true, id: s.analytics_id, extra: s.extra ?? "", replay: s.session_replay ?? REPLAY_DEFAULT[s.platform] ?? false, sample: s.replay_sample ?? 100, debug: s.debug_mode ?? DEBUG_DEFAULT[s.platform] ?? false, userData: s.user_data_enabled ?? false, autocapture: { ...autocaptureDefaults(s.platform), ...s.autocapture_options } };
    setDraft(d);
    const loadedCustom = config.custom_params.filter((row) => row.key !== "campaign_name");
    const isUserIdRow = (row: KeyValue) => row.key.trim().toLowerCase() === "user_id";
    const loadedUserId = config.user_properties.find(isUserIdRow)?.value;
    const loadedUser = config.user_properties.filter((row) => row.key !== "customer_type" && !isUserIdRow(row));
    setCustom(loadedCustom.length ? loadedCustom : DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })));
    setUserId(loadedUserId?.trim() ? loadedUserId : DEMO_USER_ID);
    setUser(loadedUser.length ? loadedUser : DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
    setMatch(effectiveMatchData(config.customer_match_data).map((row) => ({ ...row })));
    setRequireConsent(config.require_consent);
    setGoogleTagGatewayEnabled(config.google_tag_gateway_enabled);
    setGoogleTagGatewayUrl(config.google_tag_gateway_url ?? "");
    setPreview(config.platforms[0]?.platform ?? null);
  }, [config]);

  const runGatewayValidation = async () => {
    setGatewayValidating(true);
    setGatewayValidation(null);
    try {
      setGatewayValidation(await validateGoogleTagGateway(googleTagGatewayUrl.trim()));
    } catch {
      setGatewayValidation(null); // invalid base URL — the inline error below the input covers it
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
  const enabledGoogleTags = enabled.some((p) => GOOGLE_TAG_PLATFORMS.includes(p));
  const minLen = (p: Platform) => (p === "matomo" || p === "rybbit" ? 1 : 3);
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
    ((p === "countly" || p === "trafficsource") && !isSecureScriptUrl(draft[p].extra.trim())) ||
    (p === "googleads" && (!/^AW-\d+$/.test(draft[p].id.trim()) || !draft[p].extra.trim())),
  );
  const invalidGatewayUrl = googleTagGatewayEnabled && enabledGoogleTags && !isSecureGatewayUrl(googleTagGatewayUrl);
  const settings: PlatformSetting[] = enabled.map((p) => ({
    platform: p,
    analytics_id: draft[p].id.trim(),
    extra: draft[p].extra.trim() || null,
    session_replay: p in REPLAY_DEFAULT ? draft[p].replay : null,
    replay_sample: p in REPLAY_DEFAULT ? draft[p].sample : null,
    debug_mode: debugSupported(p) ? draft[p].debug : null,
    user_data_enabled: userDataSupported(p) ? draft[p].userData : null,
    autocapture_options: autocaptureSupported(p) ? draft[p].autocapture : null,
  }));
  const shown = preview && draft[preview].enabled ? preview : enabled[0];
  const shownSetting = settings.find((s) => s.platform === shown);
  // User ID is edited in its own field; it is persisted as the leading user_id row
  // so runtime identify calls (which read user_properties) keep working unchanged.
  const trimmedUserId = userId.trim();
  const propertyRows = user.filter((u) => u.key.trim() && u.key.trim().toLowerCase() !== "user_id");
  const userObject = { ...(trimmedUserId ? { user_id: trimmedUserId } : {}), ...kvToObject(propertyRows) };
  const matchRows = match.filter((r) => r.key.trim());
  const matchObject = kvToObject(matchRows);
  // Warnings only — conflicts explain double-firing risks, they never block Activate.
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
    setGoogleTagGatewayEnabled(false);
    setGoogleTagGatewayUrl("");
    toast.info("Platform selections reset", { description: "Platform IDs and replay options were cleared. Other settings were kept." });
  };

  const applyPreset = (ps: Preset) => {
    if (presetId === ps.id) {
      setDraft(emptyDraft());
      setCustom(DEMO_CUSTOM_PARAMETERS.map((row) => ({ ...row })));
      setUserId(DEMO_USER_ID);
      setUser(DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
      setMatch(DEMO_MATCH_DATA.map((row) => ({ ...row })));
      setRequireConsent(true);
      setGoogleTagGatewayEnabled(false);
      setGoogleTagGatewayUrl("");
      setPreview(null);
      setPresetId(null);
      toast.info("Demo preset cleared", { description: "Platforms cleared and form defaults restored." });
      return;
    }
    const d = emptyDraft();
    for (const [p, v] of Object.entries(ps.platforms) as [Platform, NonNullable<Preset["platforms"][Platform]>][])
      d[p] = { enabled: true, id: v.id, extra: v.extra ?? "", replay: v.replay ?? REPLAY_DEFAULT[p] ?? false, sample: v.sample ?? 100, debug: DEBUG_DEFAULT[p] ?? false, userData: v.userData ?? false, autocapture: autocaptureDefaults(p) };
    setDraft(d);
    setCustom(ps.custom);
    setUserId(ps.userId || DEMO_USER_ID);
    setUser(ps.user.filter((row) => row.key.trim().toLowerCase() !== "user_id"));
    setRequireConsent(ps.requireConsent);
    setGoogleTagGatewayEnabled(false);
    setGoogleTagGatewayUrl("");
    setPreview(Object.keys(ps.platforms)[0] as Platform);
    setPresetId(ps.id);
    toast.success(`${ps.name} loaded`, { description: "IDs are demo placeholders — review, then Activate." });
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
      toast.info(`${PLATFORM_META[rival].short} turned off`, { description: "Matomo and Piwik PRO share the _paq queue — only one can run per page." });
    }
    setDraft((d) => ({ ...d, [p]: { ...d[p], enabled: !d[p].enabled } }));
    if (!draft[p].enabled) setPreview(p);
  };
  const setField = (p: Platform, k: "id" | "extra", v: string) => setDraft((d) => ({ ...d, [p]: { ...d[p], [k]: v } }));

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
          <section data-testid="config-presets-section">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles className="size-4 text-[#0071E3]" /> Demo presets</h2>
              <p className="min-w-0 text-sm text-[#86868B]">One click fills platforms, IDs, replay, and parameters.</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {PRESETS.map((ps) => {
                const active = presetId === ps.id;
                return (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => applyPreset(ps)}
                    aria-pressed={active}
                    className={`min-w-0 rounded-xl border bg-[#EAF4FF] p-3 text-left transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-md ${active ? "border-[#0071E3] ring-2 ring-[#0071E3]/20" : "border-[#E5E5EA]"}`}
                    data-testid={`config-preset-${ps.id}`}
                  >
                    <div className="flex items-center -space-x-1">
                      {(Object.keys(ps.platforms) as Platform[]).map((p) => (
                        <span key={p} className="flex size-6 items-center justify-center rounded-full bg-[#F5F5F7] ring-2 ring-white">
                          <PlatformIcon platform={p} size={12} />
                        </span>
                      ))}
                      {active && <Check className="ml-auto size-4 text-[#0071E3]" data-testid={`config-preset-active-${ps.id}`} />}
                    </div>
                    <p className="mt-2 text-xs font-semibold">{ps.name}</p>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#6E6E73]">{ps.blurb}</p>
                  </button>
                );
              })}
            </div>
          </section>
          <GuidedDemoScripts />
          <fieldset className="space-y-8" data-testid="config-platform-group">
            <legend className="sr-only">Analytics platforms</legend>
            <div className="flex flex-wrap items-center justify-between gap-3" data-testid="config-platform-selection-controls">
              <div>
                <h2 className="text-lg font-semibold">Platforms</h2>
                <p className="text-sm text-[#86868B]">Select integrations and enter their configuration IDs.</p>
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
            {PLATFORM_GROUPS.map((g) => (
            <section key={g.id} data-testid={`config-category-${g.id}`}>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="min-w-0 text-lg font-semibold">{g.title}</h2>
                <p className="min-w-0 flex-1 text-sm text-[#86868B]">{g.blurb}</p>
                <span className="ml-auto shrink-0 font-mono text-xs text-[#86868B]" data-testid={`config-category-count-${g.id}`}>
                  {g.platforms.filter((p) => draft[p].enabled).length}/{g.platforms.length} on
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
            {g.platforms.map((p, i) => {
              const on = draft[p].enabled;
              const meta = PLATFORM_META[p];
              const idHint = idFormatHint(p, draft[p].id);
              return (
                <div
                  key={p}
                  style={{ animationDelay: `${i * 40}ms` }}
                  className={`animate-fade-up rounded-2xl border bg-white p-4 transition-[border-color,box-shadow] duration-200 ${
                    on ? "border-[#0071E3] shadow-[0_0_0_3px_rgba(0,113,227,0.12)]" : "border-[#E5E5EA] hover:border-[#C7C7CC]"
                  }`}
                  data-testid={`config-platform-option-${p}`}
                >
                  <label className="flex cursor-pointer items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#F5F5F7]">
                      <PlatformIcon platform={p} size={22} />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[15px] font-medium leading-tight">{meta.label}</span>
                      <span className="mt-1 block font-mono text-[11px] leading-snug text-[#6E6E73]">{meta.description}</span>
                    </span>
                    <input type="checkbox" checked={on} onChange={() => toggle(p)} className="peer sr-only" data-testid={`config-platform-checkbox-${p}`} />
                    <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0071E3]/40 ${on ? "border-[#0071E3] bg-[#0071E3] text-white" : "border-[#C7C7CC] bg-white"}`}>
                      {on && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                  </label>
                  <a href={meta.website} target="_blank" rel="noopener noreferrer" data-testid={`config-platform-website-${p}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0066CC] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded-sm">
                    Visit {meta.short}
                    <ArrowUpRight className="size-3" aria-hidden />
                  </a>
                  {on && (
                    <div className="mt-4 animate-fade-up space-y-3">
                      <div>
                        {p === "statsig" && <p className="mb-1.5 text-xs leading-relaxed text-[#6E6E73]" data-testid="config-statsig-hint">Paste your Statsig client SDK key — it must start with <code>client-</code>. In Statsig, create experiment <code>hero_cta_v1</code> with variants <code>control</code> and <code>treatment</code>, and add both groups in the experiment allocation. Assignment stays sticky per browser: clear localStorage key <code>sdc.visitor.id</code> to test a new visitor.</p>}
                        {p === "abtasty" && <p className="mb-1.5 text-xs leading-relaxed text-[#6E6E73]" data-testid="config-abtasty-hint">Paste your AB Tasty tag identifier. In AB Tasty, name the CTA campaign <code>hero_cta_v1</code> and its variations exactly <code>control</code> and <code>treatment</code>.</p>}
                        <Label htmlFor={`id-${p}`} className="text-xs text-[#6E6E73]">{meta.idLabel} (required)</Label>
                        <Input id={`id-${p}`} type={["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) ? "url" : "text"} value={draft[p].id} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "id", e.target.value)} placeholder={meta.placeholder} className="mt-1 h-10 bg-white font-mono text-sm" aria-invalid={(["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) && Boolean(draft[p].id) && !isSecureScriptUrl(draft[p].id.trim())) || (p === "piano" && Boolean(draft[p].id) && !/^\d+$/.test(draft[p].id.trim()))} data-testid={`config-analytics-id-input-${p}`} />
                        {["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) && draft[p].id && !isSecureScriptUrl(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS tracking script URL.</p>}
                        {p === "piano" && draft[p].id && !/^\d+$/.test(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric Piano Analytics site ID.</p>}
                        {TAG_MANAGEMENT_DISCLAIMER[p] && (
                          <div className={DISCLAIMER_CLASS} data-testid={`config-${p}-disclaimer`}>
                            <Info className="mt-px size-3.5 shrink-0 text-[#86868B]" aria-hidden />
                            <p>{TAG_MANAGEMENT_DISCLAIMER[p]}</p>
                          </div>
                        )}
                        {p === "d365" && (
                          <div className={DISCLAIMER_CLASS} data-testid="config-d365-disclaimer">
                            <Info className="mt-px size-3.5 shrink-0 text-[#86868B]" aria-hidden />
                            <p>Customer Insights web tracking records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Dynamics 365 events. Product, cart, checkout, and purchase events are not sent.</p>
                          </div>
                        )}
                        {p === "salesforcemc" && (
                          <div className={DISCLAIMER_CLASS} data-testid="config-salesforcemc-disclaimer">
                            <Info className="mt-px size-3.5 shrink-0 text-[#86868B]" aria-hidden />
                            <p>Web Collect records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Marketing Cloud events. Product, cart, checkout, and purchase events are not sent.</p>
                          </div>
                        )}
                        {p === "statsig" && draft[p].id && !draft[p].id.trim().startsWith("client-") && <p className="mt-1 text-xs text-[#D32F2F]">Use a Statsig client SDK key starting with “client-”.</p>}
                        {p === "bingads" && draft[p].id && !/^\d+$/.test(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric Microsoft UET tag ID.</p>}
                        {idHint && <p className="mt-1 text-xs text-[#B25E00]" data-testid={`config-id-format-hint-${p}`} role="note">Expected format: <span className="font-mono">{idHint}</span>.</p>}
                      </div>
                      {meta.extraLabel && (
                        <div>
                          <Label htmlFor={`extra-${p}`} className="text-xs text-[#6E6E73]">{meta.extraLabel}{REQUIRED_EXTRA.includes(p) ? " (required)" : ""}</Label>
                          <Input id={`extra-${p}`} type={p === "d365" || p === "piano" || p === "fathom" || p === "countly" || p === "trafficsource" ? "url" : "text"} value={draft[p].extra} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "extra", e.target.value)} placeholder={meta.extraPlaceholder} className="mt-1 h-10 bg-white font-mono text-sm" aria-invalid={(p === "d365" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "piano" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "fathom" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || ((p === "countly" || p === "trafficsource") && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "pug" && Boolean(draft[p].extra) && !draft[p].extra.trim().startsWith("pub_")) || (p === "abtasty" && Boolean(draft[p].extra) && !/^\d+$/.test(draft[p].extra.trim()))} data-testid={`config-extra-input-${p}`} />
                          {p === "abtasty" && draft[p].extra && !/^\d+$/.test(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric AB Tasty campaign ID.</p>}
                          {p === "piano" && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS collection domain.</p>}
                          {p === "piano" && !draft[p].extra.trim() && <p className="mt-1 text-xs text-[#D32F2F]">Enter the collection domain from your Piano data collection portal.</p>}
                          {p === "fathom" && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS script URL.</p>}
                          {p === "pug" && draft[p].extra && !draft[p].extra.trim().startsWith("pub_") && <p className="mt-1 text-xs text-[#D32F2F]">Enter a Pug public API key starting with “pub_”.</p>}
                          {(p === "countly" || p === "trafficsource") && draft[p].extra && !isSecureScriptUrl(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS URL.</p>}
                        </div>
                      )}
                      {debugSupported(p) && (
                        <div className="flex items-start gap-3 rounded-xl bg-[#F5F5F7] p-3" data-testid={`config-debug-row-${p}`}>
                          <Bug className="mt-0.5 size-4 shrink-0 text-[#1D1D1F]" />
                          <div className="flex-1">
                            <p className="text-xs font-medium">Debug mode</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={draft[p].debug}
                            aria-label={`Debug mode for ${meta.short}`}
                            onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], debug: !d[p].debug } }))}
                            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${draft[p].debug ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                            data-testid={`config-debug-switch-${p}`}
                          >
                            <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${draft[p].debug ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                          </button>
                        </div>
                      )}
                      {userDataSupported(p) && (
                        <div className="flex items-start gap-3 rounded-xl bg-[#F5F5F7] p-3" data-testid={`config-userdata-row-${p}`}>
                          <Fingerprint className="mt-0.5 size-4 shrink-0 text-[#1D1D1F]" />
                          <div className="flex-1">
                            <p className="text-xs font-medium">{USER_DATA_ROW_LABEL[p] ?? "Enhanced conversions data"}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[#6E6E73]">{USER_DATA_ROW_HINT[p]}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={draft[p].userData}
                            aria-label={`${USER_DATA_ROW_LABEL[p] ?? "Enhanced conversions data"} for ${meta.short}`}
                            onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], userData: !d[p].userData } }))}
                            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${draft[p].userData ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                            data-testid={`config-userdata-switch-${p}`}
                          >
                            <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${draft[p].userData ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                          </button>
                        </div>
                      )}
                      {p in REPLAY_DEFAULT && (
                        <div className="flex items-start gap-3 rounded-xl bg-[#F5F5F7] p-3" data-testid={`config-replay-row-${p}`}>
                          <Video className="mt-0.5 size-4 shrink-0 text-[#1D1D1F]" />
                          <div className="flex-1">
                            <p className="text-xs font-medium">Session replay</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={draft[p].replay}
                            onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], replay: !d[p].replay } }))}
                            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${draft[p].replay ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                            data-testid={`config-replay-switch-${p}`}
                          >
                            <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${draft[p].replay ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                          </button>
                        </div>
                      )}
                      {p in REPLAY_DEFAULT && draft[p].replay && (
                        <div className="flex items-center gap-3 rounded-xl border border-[#E5E5EA] px-3 py-2.5" data-testid={`config-replay-sample-row-${p}`}>
                          <Label htmlFor={`sample-${p}`} className="whitespace-nowrap text-xs text-[#6E6E73]">Sample rate</Label>
                          <input
                            id={`sample-${p}`}
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={draft[p].sample}
                            onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], sample: Number(e.target.value) } }))}
                            className="h-1.5 flex-1 cursor-pointer accent-[#0071E3]"
                            data-testid={`config-replay-sample-slider-${p}`}
                          />
                          <span className="flex items-center rounded-lg border border-[#D2D2D7] bg-white px-2">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={draft[p].sample}
                              onChange={(e) => setDraft((d) => ({ ...d, [p]: { ...d[p], sample: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) } }))}
                              className="h-8 w-11 bg-transparent text-right font-mono text-sm outline-none"
                              aria-label="Sample rate percent"
                              data-testid={`config-replay-sample-input-${p}`}
                            />
                            <span className="text-xs text-[#86868B]">%</span>
                          </span>
                        </div>
                      )}
                      {autocaptureSupported(p) && (
                        <div className="rounded-xl bg-[#F5F5F7] p-3" data-testid={`config-autocapture-row-${p}`}>
                          <div className="flex items-start gap-3">
                            <MousePointerClick className="mt-0.5 size-4 shrink-0 text-[#1D1D1F]" />
                            <div className="flex-1">
                              <p className="text-xs font-medium">Autocapture</p>
                              <p className="mt-0.5 text-[11px] leading-snug text-[#6E6E73]">Pick which automatic events this SDK captures — each type has its own switch below.</p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Object.values(draft[p].autocapture).some(Boolean)}
                              aria-label={`All autocapture for ${meta.short}`}
                              onClick={() => setDraft((d) => {
                                const next = !Object.values(d[p].autocapture).some(Boolean);
                                return { ...d, [p]: { ...d[p], autocapture: Object.fromEntries(autocaptureDefs(p).map((option) => [option.key, next])) } };
                              })}
                              className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${Object.values(draft[p].autocapture).some(Boolean) ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                              data-testid={`config-autocapture-switch-${p}`}
                            >
                              <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${Object.values(draft[p].autocapture).some(Boolean) ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                            </button>
                          </div>
                          <div className="mt-2.5 space-y-1.5">
                            {autocaptureDefs(p).map((option) => (
                              <div key={option.key} className="flex items-center gap-3 rounded-lg bg-white/70 px-2.5 py-1.5" data-testid={`config-autocapture-option-${p}-${option.key}`}>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs text-[#1D1D1F]">{option.label}</p>
                                  <p className="truncate font-mono text-[10px] text-[#6E6E73]">{option.event}</p>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={Boolean(draft[p].autocapture[option.key])}
                                  aria-label={`${option.label} autocapture for ${meta.short}`}
                                  onClick={() => setDraft((d) => ({ ...d, [p]: { ...d[p], autocapture: { ...d[p].autocapture, [option.key]: !d[p].autocapture[option.key] } } }))}
                                  className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${draft[p].autocapture[option.key] ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                                  data-testid={`config-autocapture-${p}-${option.key}-switch`}
                                >
                                  <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${draft[p].autocapture[option.key] ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
              </div>
            </section>
            ))}
          </fieldset>

          <section className="rounded-2xl border border-[#E5E5EA] bg-white p-6" data-testid="config-event-user-data-section">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-lg font-semibold">Event &amp; user data</h2>
              <p className="text-sm text-[#86868B]">Parameters, identity traits, and match data sent to enabled platforms.</p>
            </div>
            <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-2">
              <KVEditor title="Custom parameters" hint="Merged into every event." rows={custom} onChange={setCustom} testid="config-custom-param" keyPlaceholder="environment" valuePlaceholder="demo" addLabel="Add parameter" icon={<Braces className="size-4" />} />
              <div className="space-y-8">
                <section data-testid="config-user-id-section">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#F5F5F7] text-[#1D1D1F]"><User className="size-4" /></span>
                    <h3 className="text-[15px] font-semibold leading-tight">User ID</h3>
                    <span className="font-mono text-[11px] text-[#86868B]">identify(user_id) on load</span>
                  </div>
                  <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-[#F5F5F7] p-1.5">
                    <span className="shrink-0 px-1.5 font-mono text-xs text-[#86868B]">user_id</span>
                    <Input id="user-id" aria-label="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder={DEMO_USER_ID} className="h-9 flex-1 border-[#E5E5EA] bg-white font-mono text-[13px]" data-testid="config-user-id-input" />
                  </div>
                </section>
                <KVEditor title="User properties" hint="Traits on the identified user." rows={user} onChange={setUser} testid="config-user-prop" keyPlaceholder="loyalty_tier" valuePlaceholder="gold" addLabel="Add property" icon={<User className="size-4" />} />
              </div>
              <div className="lg:col-span-2">
                <KVEditor title="Customer match data" hint="Meta · TikTok · OpenAI · Snap, when toggled on." rows={match} onChange={setMatch} testid="config-match-prop" keyPlaceholder="email" valuePlaceholder="budi@example.com" addLabel="Add field" icon={<ShieldCheck className="size-4" />} columns2 note="Sent only with advertising consent. Prefills checkout shipping; defaults to your last checkout's customer." />
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          {conflicts.length > 0 && (
            <section className="relative overflow-hidden rounded-2xl border-2 border-[#D98E00] bg-[#FFF8E1] p-4 shadow-[0_10px_30px_-12px_rgba(154,107,0,0.55)]" data-testid="config-conflict-warnings" aria-label="Stack conflict warnings">
              <span className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-[#FFB340] to-[#E07B00]" aria-hidden="true" />
              <div className="flex items-start gap-3 pl-1.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E8890C] text-white shadow-sm">
                  <TriangleAlert className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#7A4D00]">Stack warnings</h2>
                    <span className="rounded-full bg-[#9A6B00] px-2 py-0.5 text-[11px] leading-none font-bold text-white">{conflicts.length}</span>
                    <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#9A6B00] uppercase ring-1 ring-[#EBCB7A]">Won&apos;t block Activate</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#6B4E00]">Review these overlaps before you activate</p>
                </div>
              </div>
              <ul className="mt-3 space-y-2.5 pl-1.5">
                {conflicts.map((c) => (
                  <li key={c.id} className="rounded-xl border border-[#EBCB7A] bg-white/85 p-3 shadow-sm" data-testid={`config-conflict-${c.id}`}>
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#424245]">
                      <TriangleAlert className="size-3.5 shrink-0 text-[#C77400]" />
                      {c.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">{c.detail}</p>
                    {c.platforms.length > 0 && (
                      <p className="mt-2 flex flex-wrap gap-1.5">
                        {c.platforms.map((p) => (
                          <span key={p} className="rounded-full bg-[#FFF3D6] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[#8A5A00] ring-1 ring-[#EBCB7A]">{PLATFORM_META[p].short}</span>
                        ))}
                      </p>
                    )}
                    <p className="mt-2 rounded-lg bg-[#FFF3D6] px-2 py-1.5 text-xs leading-relaxed text-[#6B4E00]"><span className="font-bold">Suggested fix:</span> {c.suggestion}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-[#E5E5EA] bg-[#FFF7E6] p-4" data-testid="config-google-tag-gateway-section">
              <div>
                <h2 className="text-base font-semibold">Google Tag Gateway</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">GA4, GTM, and Google Ads only.</p>
              </div>
              {googleTagGatewayEnabled && enabledGoogleTags && (
                <div className="mt-3">
                  <Label htmlFor="google-tag-gateway-url" className="text-xs text-[#6E6E73]">First-party gateway base URL</Label>
                  <Input
                    id="google-tag-gateway-url"
                    type="url"
                    value={googleTagGatewayUrl}
                    onFocus={() => setPreview(enabled.includes("gtm") ? "gtm" : enabled.includes("ga4") ? "ga4" : "googleads")}
                    onChange={(e) => {
                      setGoogleTagGatewayUrl(e.target.value);
                      setGatewayValidation(null);
                    }}
                    placeholder="https://shop.example.com/metrics"
                    className="mt-1 h-9 bg-white font-mono text-sm"
                    aria-invalid={Boolean(invalidGatewayUrl)}
                    data-testid="config-google-tag-gateway-url"
                  />
                  {invalidGatewayUrl && <p className="mt-1 text-xs text-[#D32F2F]">Enter an HTTPS base URL without query parameters.</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={gatewayValidating || invalidGatewayUrl || !googleTagGatewayUrl.trim()}
                      onClick={() => void runGatewayValidation()}
                      className="h-8 bg-white text-xs"
                      data-testid="config-google-tag-gateway-validate-button"
                    >
                      {gatewayValidating ? <LoaderCircle className="size-3.5 animate-spin" /> : <Activity className="size-3.5" />}
                      {gatewayValidating ? "Validating…" : "Validate gateway"}
                    </Button>
                    {gatewayValidation && (
                      <span className={`text-xs font-medium ${gatewayValidation.healthy.ok && gatewayValidation.geo.ok ? "text-[#248A3D]" : "text-[#D32F2F]"}`} data-testid="config-google-tag-gateway-validation-summary">
                        {gatewayValidation.healthy.ok && gatewayValidation.geo.ok ? "Gateway healthy — geo headers passing" : "Gateway validation failed"}
                      </span>
                    )}
                  </div>
                  {gatewayValidation && (
                    <ul className="mt-2 space-y-1.5" data-testid="config-google-tag-gateway-validation-results">
                      {([["healthy", "Health check", gatewayValidation.healthy], ["geo", "Geo headers (validate_geo)", gatewayValidation.geo]] as const).map(([key, label, check]) => (
                        <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" data-testid={`config-google-tag-gateway-${key}-result`}>
                          {check.ok ? <Check className="size-3.5 shrink-0 text-[#248A3D]" /> : <X className="size-3.5 shrink-0 text-[#D32F2F]" />}
                          <span className="font-medium">{label}</span>
                          <code className="max-w-full truncate font-mono text-[11px] text-[#6E6E73]" title={check.url}>{check.url}</code>
                          <span className={check.ok ? "text-[#248A3D]" : "text-[#D32F2F]"}>{check.detail}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {!enabledGoogleTags && <p className="mt-3 text-xs text-[#86868B]">Enable GA4, GTM, or Google Ads to turn this on.</p>}
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs font-medium">Enable gateway</span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Google Tag Gateway"
                  aria-checked={googleTagGatewayEnabled}
                  disabled={!enabledGoogleTags}
                  onClick={() => setGoogleTagGatewayEnabled((value) => !value)}
                  className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${googleTagGatewayEnabled ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                  data-testid="config-google-tag-gateway-switch"
                >
                  <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${googleTagGatewayEnabled ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                </button>
              </div>
          </section>

          <section className="flex items-start gap-3 rounded-2xl border border-[#E5E5EA] bg-[#F5F3FF] p-4" data-testid="config-consent-section">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F5F7]">
              <Cookie className="size-4" />
            </span>
            <div className="flex-1">
              <h2 className="text-base font-semibold">Cookie consent banner</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                Advertising consent gates ad pixels; personalization gates lifecycle messaging and experiment assignment. Experiment measurement also requires analytics consent. Google tags stay loaded and receive Consent Mode signals.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={requireConsent}
              onClick={() => setRequireConsent((v) => !v)}
              className={`relative mt-1 h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${requireConsent ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
              data-testid="config-require-consent-switch"
            >
              <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${requireConsent ? "translate-x-[18px]" : "translate-x-0.5"}`} />
            </button>
          </section>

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

          <details className="group overflow-hidden rounded-2xl bg-[#121214] text-[#F5F5F7]" data-testid="config-install-snippet-accordion">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
              <Code2 className="size-4 text-[#2997FF]" /> Install snippet
              <ChevronDown className="ml-auto size-4 text-[#98989D] transition-transform group-open:rotate-180" />
            </summary>
            {enabled.length > 1 && (
              <div className="flex flex-wrap gap-1 border-t border-[#27272A] px-3 py-2">
                {enabled.map((p) => (
                  <button key={p} type="button" onClick={() => setPreview(p)} className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors duration-150 ${p === shown ? "bg-white/10 text-white" : "text-[#98989D] hover:text-white"}`} data-testid={`config-snippet-tab-${p}`}>
                    <PlatformIcon platform={p} size={11} light /> {PLATFORM_META[p].short}
                  </button>
                ))}
              </div>
            )}
            <pre
              className="max-h-80 overflow-y-auto overflow-x-hidden whitespace-pre-wrap border-t border-[#27272A] p-4 font-mono text-[10px] leading-relaxed text-[#F5F5F7] [overflow-wrap:anywhere]"
              data-testid="config-install-snippet"
              dangerouslySetInnerHTML={{ __html: highlightCode(formatCode(snippetText)) }}
            />
          </details>
          {(!enabled.length || invalid.length > 0 || Boolean(invalidGatewayUrl)) && (
            <p className="text-center text-xs text-[#86868B]" data-testid="config-id-hint">
              {!enabled.length
                ? "Select at least one platform to continue."
                : invalid.length
                  ? `Complete required fields for ${invalid.map((p) => p === "insider" ? "Insider One (Partner ID and partner name)" : p === "googleads" ? "Google Ads (AW conversion ID and purchase label)" : p === "statsig" ? "Statsig (client SDK key beginning with client-)" : p === "pug" ? "Pug (project ID and pub_ public API key)" : p === "countly" ? "Countly (app key and HTTPS server URL)" : p === "trafficsource" ? "TrafficSource (site ID and HTTPS instance URL)" : p === "abtasty" ? "AB Tasty (numeric campaign ID)" : p === "bingads" ? "Microsoft UET (numeric tag ID)" : ["d365", "salesforcedatacloud", "salesforcemc", "adobelaunch"].includes(p) ? `${PLATFORM_META[p].short} (HTTPS script URL)` : p === "piano" ? "Piano Analytics (numeric site ID and HTTPS collection domain)" : p === "fathom" ? "Fathom Analytics (HTTPS script URL)" : PLATFORM_META[p].short).join(", ")}.`
                  : "Enter a valid HTTPS Google Tag Gateway base URL."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
