import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ChevronDown, Code2, Cookie, Plus, RotateCcw, Sparkles, Video, X } from "lucide-react";
import { DEMO_CUSTOM_PARAMETERS, DEMO_USER_PROPERTIES, PRESETS, type Preset } from "@/lib/presets";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { PLATFORM_GROUPS, PLATFORM_META, PLATFORM_ORDER, REPLAY_DEFAULT, REPLAY_HINT, installCode, kvToObject } from "@/lib/analytics";
import { CONFIG_KEY, useShop } from "@/context/ShopContext";
import PlatformIcon from "@/components/PlatformIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AnalyticsConfig, AnalyticsConfigIn, KeyValue, Platform, PlatformSetting } from "@/lib/types";

type Draft = Record<Platform, { enabled: boolean; id: string; extra: string; replay: boolean; sample: number }>;
const GOOGLE_TAG_PLATFORMS: Platform[] = ["gtm", "ga4", "googleads"];
const emptyDraft = (): Draft =>
  Object.fromEntries(PLATFORM_ORDER.map((p) => [p, { enabled: false, id: "", extra: "", replay: REPLAY_DEFAULT[p] ?? false, sample: 100 }])) as Draft;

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

function KVEditor({ title, hint, rows, onChange, testid }: { title: string; hint: string; rows: KeyValue[]; onChange: (r: KeyValue[]) => void; testid: string }) {
  const update = (i: number, patch: Partial<KeyValue>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <section className="rounded-2xl border border-[#E5E5EA] bg-white p-6" data-testid={`${testid}-section`}>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-[#6E6E73]">{hint}</p>
      <div className="mt-5 space-y-2.5">
        {rows.map((r, i) => (
          <div key={i} className="flex animate-fade-up items-center gap-2" data-testid={`${testid}-row-${i}`}>
            <Input value={r.key} placeholder="key" onChange={(e) => update(i, { key: e.target.value })} className="h-10 flex-1 bg-white font-mono text-sm" data-testid={`${testid}-key-input-${i}`} />
            <Input value={r.value} placeholder="value" onChange={(e) => update(i, { value: e.target.value })} className="h-10 flex-1 bg-white font-mono text-sm" data-testid={`${testid}-value-input-${i}`} />
            <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="rounded-lg p-2 text-[#86868B] transition-colors duration-150 hover:bg-[#F5F5F7] hover:text-[#D32F2F]" aria-label="Remove" data-testid={`${testid}-remove-button-${i}`}>
              <X className="size-4" />
            </button>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-[#86868B]">None yet.</p>}
      </div>
      <button type="button" onClick={() => onChange([...rows, { key: "", value: "" }])} className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0071E3] hover:underline" data-testid={`${testid}-add-button`}>
        <Plus className="size-4" /> Add {title.toLowerCase().replace(/s$/, "")}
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
  const [user, setUser] = useState<KeyValue[]>(() => DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
  const [preview, setPreview] = useState<Platform | null>(null);
  const [requireConsent, setRequireConsent] = useState(true);
  const [googleTagGatewayEnabled, setGoogleTagGatewayEnabled] = useState(false);
  const [googleTagGatewayUrl, setGoogleTagGatewayUrl] = useState("");

  // hydrate the form from the saved config once it arrives
  useEffect(() => {
    if (!config?.configured) return;
    const d = emptyDraft();
    for (const s of config.platforms)
      d[s.platform] = { enabled: true, id: s.analytics_id, extra: s.extra ?? "", replay: s.session_replay ?? REPLAY_DEFAULT[s.platform] ?? false, sample: s.replay_sample ?? 100 };
    setDraft(d);
    setCustom(config.custom_params.filter((row) => row.key !== "campaign_name"));
    setUser(config.user_properties.filter((row) => row.key !== "customer_type"));
    setRequireConsent(config.require_consent);
    setGoogleTagGatewayEnabled(config.google_tag_gateway_enabled);
    setGoogleTagGatewayUrl(config.google_tag_gateway_url ?? "");
    setPreview(config.platforms[0]?.platform ?? null);
  }, [config]);

  const save = useMutation({
    mutationFn: (body: AnalyticsConfigIn) => apiPut<AnalyticsConfig>("/config", body),
    onSuccess: (cfg) => {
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
    (["d365", "salesforcedatacloud", "salesforcemc"].includes(p) && !isSecureScriptUrl(draft[p].id.trim())) ||
    (p === "googleads" && (!/^AW-\d+$/.test(draft[p].id.trim()) || !draft[p].extra.trim())),
  );
  const invalidGatewayUrl = googleTagGatewayEnabled && enabledGoogleTags && !isSecureGatewayUrl(googleTagGatewayUrl);
  const settings: PlatformSetting[] = enabled.map((p) => ({
    platform: p,
    analytics_id: draft[p].id.trim(),
    extra: draft[p].extra.trim() || null,
    session_replay: p in REPLAY_DEFAULT ? draft[p].replay : null,
    replay_sample: p in REPLAY_DEFAULT ? draft[p].sample : null,
  }));
  const shown = preview && draft[preview].enabled ? preview : enabled[0];
  const shownSetting = settings.find((s) => s.platform === shown);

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
      setUser(DEMO_USER_PROPERTIES.map((row) => ({ ...row })));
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
      d[p] = { enabled: true, id: v.id, extra: v.extra ?? "", replay: v.replay ?? REPLAY_DEFAULT[p] ?? false, sample: v.sample ?? 100 };
    setDraft(d);
    setCustom(ps.custom);
    setUser(ps.user);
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
                  {on && (
                    <div className="mt-4 animate-fade-up space-y-3">
                      <div>
                        <Label htmlFor={`id-${p}`} className="text-xs text-[#6E6E73]">{meta.idLabel}</Label>
                        <Input id={`id-${p}`} type={["d365", "salesforcedatacloud", "salesforcemc"].includes(p) ? "url" : "text"} value={draft[p].id} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "id", e.target.value)} placeholder={meta.placeholder} className="mt-1 h-10 bg-white font-mono text-sm" aria-invalid={["d365", "salesforcedatacloud", "salesforcemc"].includes(p) && Boolean(draft[p].id) && !isSecureScriptUrl(draft[p].id.trim())} data-testid={`config-analytics-id-input-${p}`} />
                        {["d365", "salesforcedatacloud", "salesforcemc"].includes(p) && draft[p].id && !isSecureScriptUrl(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter an absolute HTTPS tracking script URL.</p>}
                        {p === "d365" && <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]" data-testid="config-d365-disclaimer">Customer Insights web tracking records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Dynamics 365 events. Product, cart, checkout, and purchase events are not sent.</p>}
                        {p === "salesforcemc" && <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]" data-testid="config-salesforcemc-disclaimer">Web Collect records page-view activity only. SPA route changes appear in the EventDock for the demo but are not sent as custom Marketing Cloud events. Product, cart, checkout, and purchase events are not sent.</p>}
                        {p === "statsig" && draft[p].id && !draft[p].id.trim().startsWith("client-") && <p className="mt-1 text-xs text-[#D32F2F]">Use a Statsig client SDK key starting with “client-”.</p>}
                        {p === "statsig" && <p className="mt-1 text-xs text-[#6E6E73]">Create <code>hero_cta_v1</code> with a <code>variant</code> value of <code>control</code> or <code>treatment</code>. Configure both groups in the experiment allocation; assignment stays sticky per browser. Clear localStorage key <code>sdc.visitor.id</code> to test a new visitor.</p>}
                        {p === "abtasty" && <p className="mt-1 text-xs text-[#6E6E73]">Name the campaign <code>hero_cta_v1</code> and its variations exactly <code>control</code> and <code>treatment</code>.</p>}
                        {p === "bingads" && draft[p].id && !/^\d+$/.test(draft[p].id.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric Microsoft UET tag ID.</p>}
                      </div>
                      {p in REPLAY_DEFAULT && (
                        <div className="flex items-start gap-3 rounded-xl bg-[#F5F5F7] p-3" data-testid={`config-replay-row-${p}`}>
                          <Video className="mt-0.5 size-4 shrink-0 text-[#1D1D1F]" />
                          <div className="flex-1">
                            <p className="text-xs font-medium">Session replay</p>
                            <p className="mt-0.5 text-[11px] leading-snug text-[#6E6E73]">{REPLAY_HINT[p]}</p>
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
                      {meta.extraLabel && (
                        <div>
                          <Label htmlFor={`extra-${p}`} className="text-xs text-[#6E6E73]">{meta.extraLabel}</Label>
                          <Input id={`extra-${p}`} type={p === "d365" ? "url" : "text"} value={draft[p].extra} onFocus={() => setPreview(p)} onChange={(e) => setField(p, "extra", e.target.value)} placeholder={meta.extraPlaceholder} className="mt-1 h-10 bg-white font-mono text-sm" aria-invalid={(p === "d365" && Boolean(draft[p].extra) && !isSecureScriptUrl(draft[p].extra.trim())) || (p === "abtasty" && Boolean(draft[p].extra) && !/^\d+$/.test(draft[p].extra.trim()))} data-testid={`config-extra-input-${p}`} />
                          {p === "abtasty" && draft[p].extra && !/^\d+$/.test(draft[p].extra.trim()) && <p className="mt-1 text-xs text-[#D32F2F]">Enter the numeric AB Tasty campaign ID.</p>}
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

          <div className="grid gap-6 xl:grid-cols-2">
            <KVEditor title="Custom parameters" hint="Attached to every event sent to every platform." rows={custom} onChange={setCustom} testid="config-custom-param" />
            <KVEditor title="User properties" hint="Set once on load via each platform's identify / user-properties call." rows={user} onChange={setUser} testid="config-user-prop" />
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-2xl border border-[#E5E5EA] bg-[#FFF7E6] p-4" data-testid="config-google-tag-gateway-section">
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <h2 className="text-base font-semibold">Google Tag Gateway</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                    Applies only to Google tags (GA4, GTM, Google Ads).
                    Use the base URL from a gateway already configured on your CDN, load balancer, or web server.
                    <a className="ml-1 text-[#0071E3] hover:underline" href="https://www.analyticsmania.com/post/google-tag-gateway/" target="_blank" rel="noreferrer">Setup</a>
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Google Tag Gateway"
                  aria-checked={googleTagGatewayEnabled}
                  disabled={!enabledGoogleTags}
                  onClick={() => setGoogleTagGatewayEnabled((value) => !value)}
                  className={`relative mt-1 h-6 w-10 shrink-0 rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${googleTagGatewayEnabled ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
                  data-testid="config-google-tag-gateway-switch"
                >
                  <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${googleTagGatewayEnabled ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                </button>
              </div>
              {!enabledGoogleTags && <p className="mt-3 text-xs text-[#86868B]">Enable GA4, GTM, or Google Ads to turn this on.</p>}
              {googleTagGatewayEnabled && enabledGoogleTags && (
                <div className="mt-3">
                  <Label htmlFor="google-tag-gateway-url" className="text-xs text-[#6E6E73]">First-party gateway base URL</Label>
                  <Input
                    id="google-tag-gateway-url"
                    type="url"
                    value={googleTagGatewayUrl}
                    onFocus={() => setPreview(enabled.includes("gtm") ? "gtm" : enabled.includes("ga4") ? "ga4" : "googleads")}
                    onChange={(e) => setGoogleTagGatewayUrl(e.target.value)}
                    placeholder="https://shop.example.com/metrics"
                    className="mt-1 h-9 bg-white font-mono text-sm"
                    aria-invalid={Boolean(invalidGatewayUrl)}
                    data-testid="config-google-tag-gateway-url"
                  />
                  {invalidGatewayUrl && <p className="mt-1 text-xs text-[#D32F2F]">Enter an HTTPS base URL without query parameters.</p>}
                </div>
              )}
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
              user_properties: user.filter((u) => u.key.trim()),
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
            <pre className="max-h-80 overflow-auto border-t border-[#27272A] p-4 font-mono text-[11px] leading-relaxed text-[#7EE787]" data-testid="config-install-snippet">
              {shownSetting
                ? googleTagGatewayEnabled && !isSecureGatewayUrl(googleTagGatewayUrl)
                  ? "// Enter a valid HTTPS Google Tag Gateway base URL."
                  : installCode(shownSetting, kvToObject(user), requireConsent, googleTagGatewayEnabled ? googleTagGatewayUrl : null)
                : "// Select at least one platform"}
            </pre>
          </details>
          {(!enabled.length || invalid.length > 0 || Boolean(invalidGatewayUrl)) && (
            <p className="text-center text-xs text-[#86868B]" data-testid="config-id-hint">
              {!enabled.length
                ? "Select at least one platform to continue."
                : invalid.length
                  ? `Complete required fields for ${invalid.map((p) => p === "insider" ? "Insider One (Partner ID and partner name)" : p === "googleads" ? "Google Ads (AW conversion ID and purchase label)" : p === "statsig" ? "Statsig (client SDK key beginning with client-)" : p === "abtasty" ? "AB Tasty (numeric campaign ID)" : p === "bingads" ? "Microsoft UET (numeric tag ID)" : ["d365", "salesforcedatacloud", "salesforcemc"].includes(p) ? `${PLATFORM_META[p].short} (HTTPS tracking script URL)` : PLATFORM_META[p].short).join(", ")}.`
                  : "Enter a valid HTTPS Google Tag Gateway base URL."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
