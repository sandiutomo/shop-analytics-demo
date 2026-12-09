import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { Activity, Check, ChevronDown, Cookie, Copy, ExternalLink, Fingerprint, GripHorizontal, GripVertical, History, Minus, RotateCcw, ShieldBan, Terminal, Trash2 } from "lucide-react";
import ConsentReplay from "@/components/ConsentReplay";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { formatAttributionTouch, normalizeAttributionTouch, UTM_FIELDS } from "@/lib/attribution";
import { googleConsent, GOOGLE_TAG_PLATFORMS, PLATFORM_META, PLATFORM_PURPOSES, readPlatformIdentity, replaySessions, type PlatformIdentity, type ReplaySession } from "@/lib/analytics";
import { consentFromTcfPurposes, consentToTcfPurposes, CONSENT_PURPOSES, DEFAULT_CONSENT, TCF_PURPOSES } from "@/lib/consent";
import PlatformIcon from "@/components/PlatformIcon";
import type { AttributionTouch } from "@/lib/attribution";
import type { Dispatch, LoggedEvent, NetState, Platform } from "@/lib/types";
import type { TcfPurposeConsents } from "@/lib/consent";

const STATE: Record<NetState, { color: string; label: string; pulse?: boolean }> = {
  sent: { color: "#30D158", label: "Request left the browser" },
  pending: { color: "#FFD60A", label: "Waiting for network request…", pulse: true },
  held: { color: "#8E8E93", label: "Held — awaiting consent", pulse: true },
  blocked: { color: "#FF453A", label: "Request failed / blocked" },
  not_seen: { color: "#FF453A", label: "No request seen" },
  dropped: { color: "#FF453A", label: "Not sent — consent declined" },
  na: { color: "#636366", label: "No request expected" },
};

const GOOGLE_V2_SIGNAL_KEYS = [
  "analytics_storage",
  "ad_storage",
  "ad_user_data",
  "ad_personalization",
] as const;
const GOOGLE_ADDITIONAL_SIGNAL_KEYS = [
  "personalization_storage",
  "functionality_storage",
  "security_storage",
] as const;
const MIN_DOCK_WIDTH = 320;
const MAX_DOCK_WIDTH = 720;

function StatusDot({ state, size = 8 }: { state: NetState; size?: number }) {
  const st = STATE[state];
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {st.pulse && <span className="absolute inline-flex size-full animate-ping-soft rounded-full" style={{ background: st.color }} />}
      <span className="relative inline-flex size-full rounded-full ring-2 ring-[#121214]" style={{ background: st.color }} />
    </span>
  );
}

function StatusBar({ d, index }: { d: Dispatch; index: number }) {
  const st = STATE[d.status];
  return (
    <div className="mb-2 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2 text-[11px]" data-testid={`event-log-item-${index}-net-${d.platform}`}>
      <div className="flex items-center gap-2">
        <StatusDot state={d.status} />
        <span className="font-medium" style={{ color: st.color }} data-testid={`event-log-item-${index}-net-status-${d.platform}`}>{st.label}</span>
        {d.hit && (
          <span className="ml-auto font-mono text-[#98989D]">
            {d.hit.transport}
            {d.hit.status !== null ? ` · ${d.hit.status}` : ""}
          </span>
        )}
      </div>
      {d.hit && <p className="mt-1 truncate font-mono text-[10.5px] text-[#98989D]" title={d.hit.url}>{d.hit.url}</p>}
      {d.note && <p className="mt-1 text-[#98989D]">{d.note}</p>}
    </div>
  );
}

function highlight(code: string) {
  const esc = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .replace(/(\/\/[^\n]*)/g, '<span style="color:#8B949E">$1</span>')
    .replace(/("[^"]*")(\s*:)/g, '<span style="color:#79C0FF">$1</span>$2')
    .replace(/(:\s*)("[^"]*")/g, '$1<span style="color:#7EE787">$2</span>')
    .replace(/('[^']*')/g, '<span style="color:#D2A8FF">$1</span>')
    .replace(/(:\s*)(-?\d+\.?\d*)/g, '$1<span style="color:#FFA657">$2</span>');
}

function ReplayLink({ s, testid }: { s: ReplaySession; testid: string }) {
  if (s.url)
    return (
      <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-[#2997FF] hover:underline" data-testid={testid}>
        Open replay <ExternalLink className="size-3" />
      </a>
    );
  if (s.id)
    return (
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(s.id ?? "").catch(() => undefined);
          toast.success(`${PLATFORM_META[s.platform].short} session ID copied`);
        }}
        className="max-w-40 truncate font-mono text-[11px] text-[#D1D1D6] hover:text-white"
        title={`${s.id} — click to copy`}
        data-testid={testid}
      >
        {s.id}
      </button>
    );
  return <span className="text-[11px] text-[#98989D]" data-testid={testid}>waiting for session…</span>;
}

function EventRow({ evt, index, defaultOpen, sessions }: { evt: LoggedEvent; index: number; defaultOpen: boolean; sessions: ReplaySession[] }) {
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState<Platform | undefined>(evt.dispatches[0]?.platform);
  const [copied, setCopied] = useState(false);
  const current = evt.dispatches.find((d) => d.platform === tab) ?? evt.dispatches[0];

  const copy = async () => {
    if (!current) return;
    await navigator.clipboard?.writeText(current.code).catch(() => undefined);
    setCopied(true);
    toast.success(`Copied ${PLATFORM_META[current.platform].short} code for ${evt.name}`);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <motion.li
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="border-b border-[#27272A] last:border-b-0"
      data-testid={`event-log-item-${index}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.04] sm:gap-2.5 sm:px-4"
        data-testid={`event-log-item-toggle-${index}`}
      >
        <span className="max-w-[42%] shrink truncate rounded-md bg-[#D2A8FF]/10 px-2 py-0.5 font-mono text-xs font-medium text-[#D2A8FF]" data-testid={`event-log-item-name-${index}`}>
          {evt.name}
        </span>
        <span className="hidden shrink-0 whitespace-nowrap font-mono text-[10.5px] text-[#98989D] sm:inline">{new Date(evt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span>
        <span className="ml-auto flex max-w-[36%] shrink-0 items-center gap-1 overflow-x-auto" aria-label="Network status per platform">
          {evt.dispatches.map((d) => (
            <span
              key={d.platform}
              title={`${PLATFORM_META[d.platform].short}: ${STATE[d.status].label}`}
              className="inline-flex"
              data-testid={`event-log-item-${index}-light-${d.platform}`}
              data-status={d.status}
            >
              <StatusDot state={d.status} size={8} />
            </span>
          ))}
        </span>
        <ChevronDown className={`size-4 text-[#98989D] transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && current && (
        <div className="px-4 pb-4">
          {evt.dispatches.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1" role="tablist">
              {evt.dispatches.map((d) => (
                <button
                  key={d.platform}
                  type="button"
                  role="tab"
                  onClick={() => setTab(d.platform)}
                  className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors duration-150 ${
                    d.platform === current.platform ? "bg-white/10 text-white" : "text-[#98989D] hover:bg-white/5 hover:text-white"
                  }`}
                  data-testid={`event-log-item-${index}-tab-${d.platform}`}
                >
                  <PlatformIcon platform={d.platform} size={11} light />
                  {PLATFORM_META[d.platform].short}
                  <StatusDot state={d.status} size={6} />
                </button>
              ))}
            </div>
          )}
          <StatusBar d={current} index={index} />
          <details className="mb-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid={`event-log-item-${index}-consent-inspector`}>
            <summary className="cursor-pointer text-[11px] font-medium text-[#D1D1D6]">Consent decision inspector</summary>
            <p className="mt-1 text-[10px] text-[#98989D]">
              Purpose decision and network outcome are shown separately. The consent snapshot is from when this event was created.
            </p>
            <ul className="mt-2 space-y-2">
              {evt.dispatches.map((dispatch) => {
                const required = PLATFORM_PURPOSES[dispatch.platform];
                const google = GOOGLE_TAG_PLATFORMS.has(dispatch.platform);
                const hasSnapshot = evt.consentRequired !== undefined && evt.consent !== undefined;
                const missing = required.filter((purpose) => !evt.consent?.[purpose]);
                const decision = !hasSnapshot
                  ? "Consent snapshot unavailable for this event."
                  : !evt.consentRequired
                    ? "Purpose gate disabled; consent did not block this event."
                    : google
                      ? evt.consent
                        ? "Google tag remains loaded; consent is passed through Consent Mode signals."
                        : "Google tag remains loaded; default Consent Mode signals are denied until a choice."
                      : !evt.consent
                        ? "Held until a consent choice is made."
                        : missing.length
                          ? `Not allowed; denied purpose${missing.length > 1 ? "s" : ""}: ${missing.map((purpose) => CONSENT_PURPOSES.find((item) => item.key === purpose)?.label).join(", ")}.`
                          : "Allowed; all required purposes were granted.";
                return (
                  <li key={dispatch.platform} className="rounded-md bg-black/20 px-2.5 py-2 text-[10px]" data-testid={`event-log-item-${index}-consent-${dispatch.platform}`}>
                    <div className="flex items-center gap-1.5">
                      <PlatformIcon platform={dispatch.platform} size={11} light />
                      <span className="font-medium text-[#D1D1D6]">{PLATFORM_META[dispatch.platform].short}</span>
                      <span className="ml-auto text-[#98989D]">Request: {STATE[dispatch.status].label}</span>
                    </div>
                    <p className="mt-1 text-[#98989D]">
                      Requires: {required.length
                        ? required.map((purpose) => {
                            const label = CONSENT_PURPOSES.find((item) => item.key === purpose)?.label ?? purpose;
                            const granted = evt.consent?.[purpose];
                            return `${label} (${granted === undefined ? "pending" : granted ? "granted" : "denied"})`;
                          }).join(" · ")
                        : "no additional purpose"}
                    </p>
                    <p className="mt-1 text-[#D1D1D6]">Decision: {decision}</p>
                    {google && dispatch.cookieless && evt.consentRequired && (
                      <p className="mt-1 text-[#FFD60A]">At least one Google consent signal was denied.</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
          {current && sessions.find((s) => s.platform === current.platform) && (
            <div className="flex items-center gap-2 rounded-lg bg-[#FF453A]/10 px-3 py-1.5" data-testid={`event-log-item-${index}-replay`}>
              <span className="size-1.5 rounded-full bg-[#FF453A]" />
              <span className="text-[11px] text-[#FF8A80]">Recorded in replay</span>
              <span className="ml-auto"><ReplayLink s={sessions.find((s) => s.platform === current.platform)!} testid={`event-log-item-${index}-replay-link`} /></span>
            </div>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={copy}
              className="absolute right-2 top-2 rounded-md bg-white/5 p-1.5 text-[#98989D] transition-colors duration-150 hover:bg-white/10 hover:text-white"
              aria-label="Copy code"
              data-testid={`event-dock-copy-button-${index}`}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
            <pre
              className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 pr-10 font-mono text-[11px] leading-relaxed text-[#F5F5F7]"
              data-testid={`event-log-item-code-${index}`}
              dangerouslySetInnerHTML={{ __html: highlight(current.code) }}
            />
          </div>
        </div>
      )}
    </motion.li>
  );
}

/** Floating, draggable widget that overlays the page — it never takes layout space. */
export default function EventDock() {
  const { events, clearEvents, config, dockOpen, setDockOpen, blocked, toggleBlocked, recording, consent, setConsent, attribution, recordAttribution, clearAttribution } = useShop();
  const platforms = useMemo(() => config?.configured ? config.platforms : [], [config]);
  const [sessions, setSessions] = useState<ReplaySession[]>([]);
  const [identities, setIdentities] = useState<Partial<Record<Platform, PlatformIdentity>>>({});
  const [identityPanel, setIdentityPanel] = useState(false);
  const userId = config?.user_properties.find(({ key }) => key === "user_id")?.value;
  // SDKs assign session ids asynchronously, so poll while the dock is open and something is recording
  useEffect(() => {
    if (!recording.length) return setSessions([]);
    if (!dockOpen) return;
    let alive = true;
    const tick = () => void replaySessions().then((s) => alive && setSessions(s));
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [recording, dockOpen]);
  useEffect(() => {
    if (!identityPanel || !dockOpen || !platforms.length) return;
    let alive = true;
    const refresh = async () => {
      const values = await Promise.all(platforms.map(async ({ platform, analytics_id }) => [
        platform,
        await readPlatformIdentity(platform, analytics_id),
      ] as const));
      if (alive) setIdentities(Object.fromEntries(values));
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [identityPanel, dockOpen, platforms]);
  const [panel, setPanel] = useState(false);
  const [consentPanel, setConsentPanel] = useState(false);
  const [tcfPurposes, setTcfPurposes] = useState<TcfPurposeConsents>(() => consentToTcfPurposes(consent));
  const [attributionPanel, setAttributionPanel] = useState(false);
  const [campaignDraft, setCampaignDraft] = useState<AttributionTouch>({
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "pmax",
  });
  const [replay, setReplay] = useState(false);
  const [dockWidth, setDockWidth] = useState(520);
  const resizeStart = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  useEffect(() => setTcfPurposes(consentToTcfPurposes(consent)), [consent]);
  const tcfMappedConsent = consentFromTcfPurposes(tcfPurposes);
  const googleSignals = googleConsent(consent);
  const googleTags = platforms.filter(({ platform }) => GOOGLE_TAG_PLATFORMS.has(platform));
  const applyCampaign = () => {
    const touch = normalizeAttributionTouch(campaignDraft);
    if (!touch?.utm_source) {
      toast.error("Add a UTM source to apply a campaign");
      return;
    }
    const url = new URL(window.location.href);
    for (const { key } of UTM_FIELDS) url.searchParams.delete(key);
    for (const [key, value] of Object.entries(touch)) {
      if (value) url.searchParams.set(key, value);
    }
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    recordAttribution(touch);
    toast.success(`Campaign applied: ${touch.utm_source}`);
  };
  const resetAttribution = () => {
    const url = new URL(window.location.href);
    for (const { key } of UTM_FIELDS) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    clearAttribution();
    setCampaignDraft({ utm_source: "google", utm_medium: "cpc", utm_campaign: "pmax" });
    toast.info("Attribution cleared for this tab");
  };
  const resetConsent = () => {
    localStorage.removeItem("aura.consent.v1");
    clearEvents();
    setTimeout(() => window.location.reload(), 50);
  };
  const drag = useDragControls();
  const bounds = useRef<HTMLDivElement>(null);

  return (
    <div ref={bounds} className="pointer-events-none fixed inset-3 z-50 sm:inset-5" data-testid="event-dock-layer">
      <ConsentReplay open={replay} onOpenChange={setReplay} />
      <AnimatePresence mode="wait">
        {dockOpen ? (
          <motion.aside
            key="dock"
            drag
            dragListener={false}
            dragControls={drag}
            dragMomentum={false}
            dragConstraints={bounds}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            style={{ "--event-dock-width": `${dockWidth}px` } as CSSProperties}
            className="pointer-events-auto absolute bottom-0 right-0 flex max-h-[72dvh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121214]/90 text-[#F5F5F7] shadow-[0_24px_80px_-12px_rgba(0,0,0,0.55)] backdrop-blur-2xl sm:max-h-[80dvh] sm:w-[min(var(--event-dock-width),100%)]"
            data-testid="event-dock"
          >
            <div
              role="separator"
              aria-label="Resize EventDock"
              aria-orientation="vertical"
              aria-valuemin={MIN_DOCK_WIDTH}
              aria-valuemax={MAX_DOCK_WIDTH}
              aria-valuenow={dockWidth}
              aria-valuetext={`${dockWidth} pixels`}
              tabIndex={0}
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.setPointerCapture(event.pointerId);
                resizeStart.current = { pointerId: event.pointerId, x: event.clientX, width: dockWidth };
              }}
              onPointerMove={(event) => {
                const start = resizeStart.current;
                if (!start || start.pointerId !== event.pointerId) return;
                const availableWidth = bounds.current?.clientWidth ?? window.innerWidth;
                const maxWidth = Math.min(MAX_DOCK_WIDTH, availableWidth);
                const minWidth = Math.min(MIN_DOCK_WIDTH, maxWidth);
                const width = start.width + start.x - event.clientX;
                setDockWidth(Math.min(maxWidth, Math.max(minWidth, width)));
              }}
              onPointerUp={(event) => {
                if (resizeStart.current?.pointerId !== event.pointerId) return;
                resizeStart.current = null;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onPointerCancel={() => { resizeStart.current = null; }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const availableWidth = bounds.current?.clientWidth ?? window.innerWidth;
                const maxWidth = Math.min(MAX_DOCK_WIDTH, availableWidth);
                const minWidth = Math.min(MIN_DOCK_WIDTH, maxWidth);
                const delta = event.key === "ArrowLeft" ? 24 : -24;
                setDockWidth((width) => Math.min(maxWidth, Math.max(minWidth, width + delta)));
              }}
              className="absolute inset-y-0 left-0 z-10 hidden w-3 cursor-ew-resize touch-none items-center justify-center text-[#52525B] hover:text-[#98989D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2997FF] sm:flex"
              data-testid="event-dock-resize-handle"
            >
              <GripVertical className="size-4" />
            </div>
            <header
              onPointerDown={(e) => drag.start(e)}
              className="flex cursor-grab touch-none select-none flex-wrap items-center gap-1 border-b border-[#27272A] px-2 py-2 active:cursor-grabbing sm:flex-nowrap sm:gap-2 sm:px-4 sm:py-3"
            >
              <GripHorizontal className="size-4 shrink-0 text-[#52525B]" />
              <Terminal className="size-4 shrink-0 text-[#2997FF]" />
              <span className="shrink-0 whitespace-nowrap text-xs font-semibold sm:text-sm">Event Log</span>
              <span className="ml-auto whitespace-nowrap font-mono text-[10px] text-[#98989D] sm:ml-auto sm:text-xs" data-testid="event-dock-count">
                {events.length} events
              </span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setIdentityPanel((v) => !v)}
                className={`rounded-md p-1.5 transition-colors duration-150 hover:bg-white/10 hover:text-white ${identityPanel ? "text-[#2997FF]" : "text-[#98989D]"}`}
                aria-label="Platform identity inspector"
                aria-expanded={identityPanel}
                title="Platform identity inspector"
                data-testid="event-dock-identity-button"
              >
                <Fingerprint className="size-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setConsentPanel((v) => !v)}
                className={`rounded-md p-1.5 transition-colors duration-150 hover:bg-white/10 hover:text-white ${consentPanel ? "text-[#2997FF]" : "text-[#98989D]"}`}
                aria-label="Consent playground"
                title="Consent playground"
                data-testid="event-dock-consent-button"
              >
                <Cookie className="size-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setAttributionPanel((v) => !v)}
                className={`rounded-md p-1.5 transition-colors duration-150 hover:bg-white/10 hover:text-white ${attributionPanel ? "text-[#2997FF]" : "text-[#98989D]"}`}
                aria-label="Attribution playground"
                title="Attribution playground"
                data-testid="event-dock-attribution-button"
              >
                <Activity className="size-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setReplay(true)}
                className="rounded-md p-1.5 text-[#98989D] transition-colors duration-150 hover:bg-white/10 hover:text-white"
                aria-label="Consent event replay"
                title="Consent event replay"
                data-testid="event-dock-replay-button"
              >
                <History className="size-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setPanel((v) => !v)}
                className={`relative rounded-md p-1.5 transition-colors duration-150 hover:bg-white/10 hover:text-white ${panel || blocked.length ? "text-[#FF453A]" : "text-[#98989D]"}`}
                aria-label="Ad blocker simulator"
                title="Ad blocker simulator"
                data-testid="event-dock-adblock-button"
              >
                <ShieldBan className="size-4" />
                {blocked.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex size-3.5 items-center justify-center rounded-full bg-[#FF453A] font-mono text-[8px] text-white">{blocked.length}</span>
                )}
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={clearEvents}
                className="rounded-md p-1.5 text-[#98989D] transition-colors duration-150 hover:bg-white/10 hover:text-white"
                aria-label="Clear log"
                data-testid="event-dock-clear-button"
              >
                <Trash2 className="size-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setDockOpen(false)}
                className="rounded-md p-1.5 text-[#98989D] transition-colors duration-150 hover:bg-white/10 hover:text-white"
                aria-label="Minimize EventDock"
                title="Minimize EventDock"
                data-testid="event-dock-collapse-button"
              >
                <Minus className="size-4" />
              </button>
            </header>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {identityPanel && (
              <section className="max-h-[50dvh] overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3" aria-label="Platform identities" data-testid="event-dock-identity-panel">
                <p className="text-xs font-semibold text-white">Platform identities</p>
                <p className="mt-1 text-[10px] text-[#98989D]">
                  Each active platform shows its visitor ID using the native SDK or cookie field when readable, plus the configured user_id. Some platforms do not expose a stable visitor ID.
                </p>
                {platforms.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {platforms.map(({ platform }) => {
                    const identity = identities[platform];
                    return (
                      <li key={platform} className="grid grid-cols-[minmax(5.5rem,auto)_1fr] gap-x-2 rounded-md bg-white/[0.04] px-2.5 py-2 text-[10px]" data-testid={`event-dock-identity-${platform}`}>
                        <span className="flex items-start gap-1.5 pt-0.5 text-[#D1D1D6]">
                          <PlatformIcon platform={platform} size={11} light />
                          {PLATFORM_META[platform].short}
                        </span>
                        <div className="min-w-0 space-y-0.5 font-mono text-[#98989D]">
                          {identity
                            ? identity.identifiers.length
                              ? (
                                <>
                                  <p className="truncate" title={identity.identifiers[0].value ?? `${identity.identifiers[0].name} is not available`}>
                                    visitor_id ({identity.identifiers[0].name}): <span className="text-[#D1D1D6]">{identity.identifiers[0].value ?? "not available"}</span>
                                  </p>
                                  {identity.identifiers.slice(1).map(({ name, value }) => (
                                    <p key={name} className="truncate" title={value ?? `${name} is not available`}>
                                      {name}: <span className="text-[#D1D1D6]">{value ?? "not available"}</span>
                                    </p>
                                  ))}
                                </>
                              )
                              : (
                                <>
                                  <p>visitor_id: <span className="text-[#D1D1D6]">not available</span></p>
                                  {identity.unavailableReason && (
                                    <p className="truncate" title={identity.unavailableReason}>{identity.unavailableReason}</p>
                                  )}
                                </>
                              )
                            : <p>Reading SDK identity...</p>}
                          <p className="truncate" title={userId || "No user_id configured"}>
                            user_id: <span className="text-[#D1D1D6]">{userId || "not configured"}</span>
                          </p>
                        </div>
                      </li>
                    );
                  })}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-[#98989D]">No platforms are active.</p>
                )}
              </section>
            )}
            {panel && (
              <div className="border-b border-[#27272A] bg-black/30 px-4 py-3" data-testid="adblock-panel">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white">Ad Blocker Simulator</p>
                  {config?.require_consent && (
                    <button type="button" onClick={resetConsent} className="flex items-center gap-1 text-[11px] text-[#2997FF] hover:underline" data-testid="reset-consent-button">
                      <RotateCcw className="size-3" /> Reset consent
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-[#98989D]">Blocks the platform's network requests like uBlock would — its lights turn red.</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {platforms.map((p) => {
                    const on = blocked.includes(p.platform);
                    return (
                      <button
                        key={p.platform}
                        type="button"
                        onClick={() => toggleBlocked(p.platform)}
                        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors duration-150 ${on ? "border-[#FF453A] bg-[#FF453A]/15 text-[#FF8A80]" : "border-white/10 text-[#D1D1D6] hover:border-white/30"}`}
                        aria-pressed={on}
                        data-testid={`adblock-toggle-${p.platform}`}
                      >
                        <PlatformIcon platform={p.platform} size={11} light />
                        {PLATFORM_META[p.platform].short}
                        {on && <span className="font-mono text-[9px] uppercase">blocked</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {consentPanel && (
              <div className="max-h-[55vh] overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3" data-testid="consent-playground">
                <p className="text-xs font-semibold text-white">Purpose-based consent</p>
                <p className="mt-1 text-[11px] text-[#98989D]">
                  Necessary storage is always granted. {config?.require_consent
                    ? "Other SDKs require every purpose listed for that vendor; Google tags use Consent Mode v2."
                    : "Purpose gating is disabled in this configuration."}
                  Browser-observed requests do not confirm vendor-side processing.
                </p>
                <div className="mt-2 flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2" data-testid="consent-purpose-necessary">
                  <div>
                    <p className="text-xs font-medium text-[#F5F5F7]">Necessary</p>
                    <p className="text-[10px] text-[#98989D]">Always granted · core functionality and security</p>
                  </div>
                  <span className="rounded-full bg-[#30D158]/15 px-2 py-1 text-[10px] text-[#7EE787]">Granted</span>
                </div>
                {CONSENT_PURPOSES.map(({ key, label, description }) => {
                  const granted = consent?.[key] ?? false;
                  return (
                    <div key={key} className="mt-2 flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2">
                      <div>
                        <p className="text-xs font-medium text-[#F5F5F7]">{label}</p>
                        <p className="text-[10px] text-[#98989D]">{description} · {consent ? (granted ? "Granted" : "Denied") : "Pending"}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-label={`${label} consent`}
                        aria-checked={granted}
                        disabled={!config?.configured || !config.require_consent}
                        onClick={() => setConsent({ ...(consent ?? DEFAULT_CONSENT), [key]: !granted }, "playground")}
                        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${granted ? "bg-[#30D158]" : "bg-[#52525B]"}`}
                        data-testid={`consent-playground-toggle-${key}`}
                      >
                        <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${granted ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                      </button>
                    </div>
                  );
                })}
                <details className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid="consent-vendor-matrix">
                  <summary className="cursor-pointer text-[11px] font-medium text-[#D1D1D6]">Vendor purpose requirements</summary>
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto">
                    {platforms.map(({ platform }) => {
                      const required = PLATFORM_PURPOSES[platform];
                      const missing = required.filter((purpose) => !consent?.[purpose]);
                      const google = GOOGLE_TAG_PLATFORMS.has(platform);
                      const status = !config?.require_consent
                        ? "Allowed · gate off"
                        : google
                          ? "Google Consent Mode"
                          : !consent
                            ? "Held · pending choice"
                            : missing.length
                              ? `Blocked · ${missing.map((purpose) => CONSENT_PURPOSES.find((item) => item.key === purpose)?.label).join(", ")}`
                              : "Allowed";
                      return (
                        <li key={platform} className="flex items-start gap-2 text-[10px]" data-testid={`consent-vendor-row-${platform}`}>
                          <PlatformIcon platform={platform} size={11} light />
                          <span className="w-24 shrink-0 text-[#D1D1D6]">{PLATFORM_META[platform].short}</span>
                          <span className="flex-1 text-[#98989D]">{required.map((purpose) => CONSENT_PURPOSES.find((item) => item.key === purpose)?.label).join(" + ")}</span>
                          <span className={status.startsWith("Blocked") ? "text-[#FF8A80]" : status.startsWith("Held") ? "text-[#FFD60A]" : "text-[#7EE787]"}>{status}</span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
                <section className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid="google-consent-mode-panel">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold text-[#D1D1D6]">Google Consent Mode v2</h3>
                    <span className={`rounded-full px-2 py-0.5 text-[9px] ${googleTags.length && config?.require_consent ? "bg-[#30D158]/15 text-[#7EE787]" : "bg-white/10 text-[#98989D]"}`}>
                      {googleTags.length && config?.require_consent ? "Active" : "Preview only"}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[#98989D]">
                    Google only. Tags stay loaded; these signals tell Google which storage and ad uses are permitted. A browser request does not confirm vendor-side processing.
                  </p>
                  <p className="mt-1 text-[10px] text-[#D1D1D6]" data-testid="google-consent-configured-tags">
                    {googleTags.length ? `Configured tags: ${googleTags.map(({ platform }) => PLATFORM_META[platform].short).join(", ")}` : "No Google tags selected. Add GA4, GTM, or Google Ads to send these signals."}
                  </p>
                  <p className="mt-1 text-[10px] text-[#98989D]" data-testid="google-consent-call-flow">
                    {config?.require_consent
                      ? consent
                        ? "The saved choice is applied as the startup default; later changes send consent updates."
                        : "With no choice yet, the default denies optional signals; a later choice sends a consent update."
                      : "Consent gating is off, so this is a preview and Google consent defaults are not applied."}
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
                    {GOOGLE_V2_SIGNAL_KEYS.map((signal) => {
                      const value = googleSignals[signal];
                      return (
                        <div key={signal} className="flex justify-between gap-2" data-testid={`google-consent-signal-${signal}`}>
                          <dt className="text-[#98989D]">{signal}</dt>
                          <dd className={value === "granted" ? "text-[#7EE787]" : "text-[#FF8A80]"}>{value}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  <details className="mt-2 text-[10px]" data-testid="google-consent-additional-signals">
                    <summary className="cursor-pointer text-[#98989D]">Additional storage signals</summary>
                    <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 font-mono">
                      {GOOGLE_ADDITIONAL_SIGNAL_KEYS.map((signal) => {
                        const value = googleSignals[signal];
                        return (
                        <div key={signal} className="flex justify-between gap-2">
                          <dt className="text-[#98989D]">{signal}</dt>
                          <dd className={value === "granted" ? "text-[#7EE787]" : "text-[#FF8A80]"}>{value}</dd>
                        </div>
                        );
                      })}
                    </dl>
                  </details>
                </section>
                <details className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid="cmp-interoperability-demo">
                  <summary className="cursor-pointer text-[11px] font-medium text-[#D1D1D6]">CMP interoperability · TCF v2.2</summary>
                  <p className="mt-1 text-[10px] text-[#98989D]">
                    {typeof window.__tcfapi === "function" ? "A __tcfapi CMP is detected; completed choices are imported automatically." : "No __tcfapi CMP detected; use this mock signal to try the adapter."}
                    {" "}This maps purpose-consent fields; it does not encode/decode a TC String or certify compliance.
                  </p>
                  <div className="mt-2 grid gap-1">
                    {TCF_PURPOSES.map(({ id, label }) => {
                      const granted = tcfPurposes[id] ?? false;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="switch"
                          aria-checked={granted}
                          onClick={() => setTcfPurposes((current) => ({ ...current, [id]: !granted }))}
                          className="flex items-center justify-between gap-2 rounded-md bg-white/[0.04] px-2 py-1 text-left text-[10px] text-[#D1D1D6]"
                          data-testid={`cmp-tcf-purpose-${id}`}
                        >
                          <span><span className="mr-1 font-mono text-[#98989D]">P{id}</span>{label}</span>
                          <span className={granted ? "text-[#7EE787]" : "text-[#FF8A80]"}>{granted ? "consent" : "no consent"}</span>
                        </button>
                      );
                    })}
                  </div>
                  <pre className="mt-2 max-h-24 overflow-auto rounded-md bg-black/30 p-2 font-mono text-[9px] text-[#A5D6FF]" data-testid="cmp-tcf-signal-preview">
                    {JSON.stringify({ gdprApplies: true, eventStatus: "useractioncomplete", purpose: { consents: tcfPurposes } }, null, 2)}
                  </pre>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-[#98989D]">Maps to A:{tcfMappedConsent.analytics ? "✓" : "✕"} Ad:{tcfMappedConsent.advertising ? "✓" : "✕"} P:{tcfMappedConsent.personalization ? "✓" : "✕"}</span>
                    <button type="button" disabled={!config?.configured || !config.require_consent} onClick={() => setConsent(tcfMappedConsent, "tcf-v2.2-demo")} className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1.5 text-[10px] font-medium text-white hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-40" data-testid="cmp-tcf-apply-button">
                      Apply mock signal
                    </button>
                  </div>
                </details>
                <p className="mt-2 text-[10px] text-[#98989D]">Revoking a purpose reloads the page if an SDK requiring it was already loaded.</p>
              </div>
            )}
            {attributionPanel && (
              <div className="max-h-[55dvh] overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3" data-testid="attribution-playground">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white">Attribution playground</p>
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={applyCampaign} className="rounded-full bg-[#0071E3] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0077ED]" data-testid="attribution-apply-button">
                      Apply campaign
                    </button>
                    <button type="button" onClick={resetAttribution} className="text-[11px] text-[#2997FF] hover:underline" data-testid="attribution-reset-button">
                      Reset
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-[#98989D]">
                  Incoming UTMs are captured automatically. First touch stays fixed for this tab; applying another campaign updates last touch.
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {UTM_FIELDS.map(({ key, label }) => (
                    <label key={key} className="text-[10px] text-[#98989D]">
                      {label}
                      <input
                        value={campaignDraft[key] ?? ""}
                        onChange={(event) => setCampaignDraft((current) => ({ ...current, [key]: event.target.value }))}
                        placeholder={`utm_${label.toLowerCase()}`}
                        aria-label={`UTM ${label.toLowerCase()}`}
                        className="mt-0.5 h-8 w-full rounded-md border border-white/10 bg-white/[0.04] px-2 font-mono text-[11px] text-white outline-none focus:border-[#2997FF]"
                        data-testid={`attribution-${key}-input`}
                      />
                    </label>
                  ))}
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-white/[0.04] px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wide text-[#98989D]">First touch</p>
                    <p className="mt-1 break-words text-[11px] text-[#D1D1D6]" data-testid="attribution-first-touch">
                      {formatAttributionTouch(attribution.firstTouch)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/[0.04] px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wide text-[#98989D]">Last touch</p>
                    <p className="mt-1 break-words text-[11px] text-[#D1D1D6]" data-testid="attribution-last-touch">
                      {formatAttributionTouch(attribution.lastTouch)}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[10px] text-[#98989D]">New events include last-touch utm_* fields plus first_touch_utm_* and last_touch_utm_* fields.</p>
              </div>
            )}
            {sessions.length > 0 && (
              <div className="border-b border-[#27272A] bg-[#FF453A]/[0.06] px-4 py-2.5" data-testid="replay-sessions-panel">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#FF8A80]">
                  <span className="size-1.5 animate-pulse rounded-full bg-[#FF453A]" /> Session replays
                </p>
                <ul className="mt-1.5 space-y-1">
                  {sessions.map((s) => (
                    <li key={s.platform} className="flex items-center gap-2" data-testid={`replay-session-${s.platform}`}>
                      <PlatformIcon platform={s.platform} size={12} light />
                      <span className="text-xs text-[#D1D1D6]">{PLATFORM_META[s.platform].short}</span>
                      <span className="ml-auto"><ReplayLink s={s} testid={`replay-session-link-${s.platform}`} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {events.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#98989D]" data-testid="event-dock-empty">
                {platforms.length
                  ? "No events yet. Walk through the store — every funnel step appears here with the exact code sent to each platform."
                  : "No platforms active. Pick at least one on the Config page."}
              </div>
            ) : (
              <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {events.map((evt, i) => (
                  <EventRow key={evt.id} evt={evt} index={i} defaultOpen={false} sessions={sessions} />
                ))}
              </ul>
            )}
            </div>
          </motion.aside>
        ) : (
          <motion.button
            key="pill"
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            onClick={() => setDockOpen(true)}
            aria-label={`Restore EventDock, ${events.length} events`}
            title="Restore EventDock"
            className="pointer-events-auto absolute bottom-0 right-0 flex items-center gap-2 rounded-full bg-[#121214] px-4 py-3 text-sm font-medium text-white shadow-2xl transition-transform duration-150 hover:scale-[1.03] active:scale-95"
            data-testid="event-dock-toggle-button"
          >
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping-soft rounded-full bg-[#2997FF]" />
              <span className="relative inline-flex size-2 rounded-full bg-[#2997FF]" />
            </span>
            <Activity className="size-4" />
            Event log · {events.length}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
