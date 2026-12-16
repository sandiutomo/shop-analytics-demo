import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { Activity, Check, ChevronDown, Cookie, Copy, ExternalLink, Fingerprint, GripHorizontal, GripVertical, History, Minus, RotateCcw, Route, Server, ShieldBan, Terminal, Trash2 } from "lucide-react";
import ConsentReplay from "@/components/ConsentReplay";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { formatAttributionTouch, normalizeAttributionTouch, UTM_FIELDS } from "@/lib/attribution";
import { googleConsent, GOOGLE_TAG_PLATFORMS, PLATFORM_META, PLATFORM_PURPOSES, readPlatformIdentity, replaySessions, type PlatformIdentity, type ReplaySession } from "@/lib/analytics";
import { consentFromTcfPurposes, consentToTcfPurposes, CONSENT_PURPOSES, DEFAULT_CONSENT, TCF_PURPOSES } from "@/lib/consent";
import { CONSENT_EXPIRY_OPTIONS, CONSENT_SCENARIOS, scenarioById } from "@/lib/consentScenarios";
import { decodeTcString, encodeTcString } from "@/lib/tcfString";
import PlatformIcon from "@/components/PlatformIcon";
import { resetDemo } from "@/lib/demoReset";
import { highlightCode } from "@/lib/codeHighlight";
import { decodeGcd, decodeGcs } from "@/lib/consentEncoding";
import { DOCK_PANEL_EVENT, type DockPanelName } from "@/lib/demoScripts";
import type { AttributionTouch } from "@/lib/attribution";
import type { Dispatch, LoggedEvent, NetState, Platform } from "@/lib/types";
import type { TcfPurposeConsents } from "@/lib/consent";

const STATE: Record<NetState, { color: string; label: string; pulse?: boolean }> = {
  sent: { color: "#30D158", label: "Request left the browser" },
  pending: { color: "#FFD60A", label: "Waiting for network request…", pulse: true },
  held: { color: "#8E8E93", label: "Held: awaiting consent", pulse: true },
  blocked: { color: "#FF453A", label: "Request failed / blocked" },
  not_seen: { color: "#FF453A", label: "No request seen" },
  dropped: { color: "#FF453A", label: "Not sent: consent declined" },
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
const GOOGLE_SIGNAL_GLOSS: Record<string, string> = {
  analytics_storage: "Analytics storage, such as visit duration",
  ad_storage: "Storage for advertising, such as cookies or device IDs",
  ad_user_data: "Sending user data to Google for ads",
  ad_personalization: "Personalized advertising",
  personalization_storage: "Storage for personalization, such as recommendations",
  functionality_storage: "Storage for essential features, such as cart and language. Always granted",
  security_storage: "Storage for security, such as login and fraud checks. Always granted",
};
const googleSignalGloss = (signal: string) => `${GOOGLE_SIGNAL_GLOSS[signal] ?? signal}. Denied means Google may not use this yet; granted means it may.`;
const MIN_DOCK_WIDTH = 320;
const MAX_DOCK_WIDTH = 720;

/** Multicolor Google "G" for the Enhanced Conversion badge (Google platforms
 *  only; the Meta Advanced Matching badge keeps the Fingerprint icon). */
function GoogleGIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

/** Google tags send only cookieless pings while the relevant consent is
 *  denied: once such a ping has left, show an orange circle (instead of the
 *  green "sent") so the degraded state reads at a glance. DebugView also
 *  stays empty in this state. */
function displayState(d: Dispatch): { color: string; label: string; pulse?: boolean } {
  if (d.channel === "server" || d.server) {
    // Held events are not sending yet; consent rows carry channel=server with
    // no server info and no send. Neither is the yellow "sending" state.
    if (d.status === "held") return { color: "#8E8E93", label: "Held: awaiting consent", pulse: true };
    if (!d.server) return STATE[d.status];
    switch (d.server.status) {
      case "sent": return { color: "#30D158", label: "Sent via server" };
      case "failed": return { color: "#FF453A", label: "Server send failed" };
      case "dropped": return { color: "#FF453A", label: "Not sent: consent declined" };
      case "skipped": return { color: "#636366", label: "Skipped: nothing sent" };
      default: return { color: "#FFD60A", label: "Sending via the server…", pulse: true };
    }
  }
  if (d.cookieless && d.status === "sent") return { color: "#FF9F0A", label: "Sent as cookieless ping" };
  return STATE[d.status];
}

function StatusDot({ state, size = 8, color }: { state: NetState; size?: number; color?: string }) {
  const st = STATE[state];
  const c = color ?? st.color;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {st.pulse && <span className="absolute inline-flex size-full animate-ping-soft rounded-full" style={{ background: c }} />}
      <span className="relative inline-flex size-full rounded-full ring-2 ring-[#121214]" style={{ background: c }} />
    </span>
  );
}

/** Tooltip summary for a gcd diagnostic: one effective state per encoded signal. */
function decodeGcdTitle(gcd: string): string | undefined {
  const decoded = decodeGcd(gcd);
  return decoded ? decoded.types.map((t) => `${t.signal}: ${t.effective}`).join(" · ") : undefined;
}

function StatusBar({ d, index }: { d: Dispatch; index: number }) {
  const st = displayState(d);
  // Server/GTG/EC badges live in the row header beside the event name
  // (aggregated across dispatches): see EventRow.serverBadge/gtgBadge/ecBadge.
  const decodedGcs = d.consentCodes ? decodeGcs(d.consentCodes.gcs) : null;
  return (
    <div className="mb-2 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2 text-[11px]" data-cookieless={d.cookieless || undefined} data-channel={d.channel ?? "browser"} data-testid={`event-log-item-${index}-net-${d.platform}`}>
      <div className="flex items-center gap-2">
        <StatusDot state={d.status} color={st.color} />
        <span className="font-medium" style={{ color: st.color }} data-testid={`event-log-item-${index}-net-status-${d.platform}`}>{st.label}</span>
        {d.server && d.server.httpStatus != null ? (
          <span className="ml-auto font-mono text-[#98989D]">HTTP {d.server.httpStatus}</span>
        ) : d.hit && (
          <span className="ml-auto font-mono text-[#98989D]">
            {d.hit.transport}
            {d.hit.status !== null ? ` · ${d.hit.status}` : ""}
          </span>
        )}
      </div>
      {d.server && (
        <div className="mt-1.5 space-y-0.5" data-testid={`event-log-item-${index}-server-${d.platform}`} data-server-status={d.server.status}>
          {d.server.endpoint && <p className="truncate font-mono text-[10.5px] text-[#98989D]" title={d.server.endpoint}>{d.server.endpoint.replace(/^https:\/\//, "")}</p>}
          {d.server.vendorResponse && <p className="font-mono text-[10.5px] leading-snug text-[#98989D] [overflow-wrap:anywhere]" title={d.server.vendorResponse}>Vendor response: {d.server.vendorResponse}</p>}
          <p className="font-mono text-[10.5px] text-[#98989D]" title={`Event ID: ${d.server.eventId}`}>
            {d.server.vendorEventName ?? "event"}
            {` · ID ${d.server.eventId.length > 12 ? `${d.server.eventId.slice(0, 8)}…` : d.server.eventId}`}
          </p>
          {d.server.payload !== undefined && (
            <details>
              <summary className="cursor-pointer text-[#D1D1D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70">Payload sent (IDs hashed)</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[10px] leading-relaxed text-[#D1D1D6] [overflow-wrap:anywhere]">{JSON.stringify(d.server.payload, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
      {d.consentCodes && (
        <div className="mt-1.5" data-testid={`event-log-item-${index}-consent-codes-${d.platform}`}>
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#98989D]">Diagnostic: current:</span>
            <span className="rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[10.5px] text-[#D1D1D6]">gcs {d.consentCodes.gcs}</span>
            <span className="rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[10.5px] text-[#D1D1D6]" title={decodeGcdTitle(d.consentCodes.gcd)}>gcd {d.consentCodes.gcd}</span>
          </p>
          {decodedGcs && (
            <p className="mt-1 text-[10px] text-[#98989D]">
              {decodedGcs.adStorage.meaning} · {decodedGcs.analyticsStorage.meaning}
            </p>
          )}
        </div>
      )}
      {d.hit && <p className="mt-1 truncate font-mono text-[10.5px] text-[#98989D]" title={d.hit.url}>{d.hit.url}</p>}
      {d.note && <p className="mt-1 text-[#98989D]">{d.note}</p>}
    </div>
  );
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
        title={`${s.id}: click to copy`}
        data-testid={testid}
      >
        {s.id}
      </button>
    );
  return <span className="text-[11px] text-[#98989D]" data-testid={testid}>waiting for session…</span>;
}

function EventRow({ evt, index, defaultOpen, sessions, gtgEnabled }: { evt: LoggedEvent; index: number; defaultOpen: boolean; sessions: ReplaySession[]; gtgEnabled: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState<Platform | undefined>(evt.dispatches[0]?.platform);
  const [copied, setCopied] = useState(false);
  const current = evt.dispatches.find((d) => d.platform === tab) ?? evt.dispatches[0];
  // Server badge beside the event name (same slot/style as GTG): aggregates
  // this event's server-mode dispatches: green when the vendor API accepted
  // the server send, red on rejection, amber when consent dropped it.
  const serverBadge = (() => {
    // Require server info so the consent_update row (channel only, no send) gets no badge.
    const serverDispatches = evt.dispatches.filter((d) => d.server);
    if (!serverDispatches.length) return null;
    if (serverDispatches.some((d) => d.server?.status === "sent"))
      return { label: "Via server", color: "#30D158", title: "Sent via the demo server to the vendor API. An accepted send isn't proof of ingestion (GA4/Mixpanel acknowledge syntactically) — check DebugView/Realtime/Test Events for the landed hit." };
    if (serverDispatches.some((d) => d.server?.status === "failed"))
      return { label: "Server failed", color: "#FF453A", title: "Server send failed: the vendor API call was rejected or unreachable" };
    if (serverDispatches.some((d) => d.server?.status === "dropped"))
      return { label: "Server dropped", color: "#FF9F0A", title: "Consent denied: the server recorded the event as dropped and sent nothing" };
    return { label: "Server-side", color: "#98989D", title: "Server-side measurement: the demo server sends this event to the vendor API" };
  })();
  // GTG badge beside the event name: aggregates this event's Google dispatches:
  // green when any Google hit left via the first-party gateway path and landed,
  // red when a gateway hit failed. A hit that went directly to Google is a
  // regular event: no badge.
  const gtgBadge = (() => {
    if (!gtgEnabled) return null;
    const googleHits = evt.dispatches.filter((d) => GOOGLE_TAG_PLATFORMS.has(d.platform) && d.hit);
    if (!googleHits.length) return null;
    if (googleHits.some((d) => d.hit?.viaGateway && d.status === "sent"))
      return { label: "Via GTG", color: "#30D158", title: "Sent via the first-party Google Tag Gateway" };
    if (googleHits.some((d) => d.hit?.viaGateway))
      return { label: "GTG failed", color: "#FF453A", title: "Hit went via the gateway but failed or was blocked" };
    return null;
  })();
  // EC badge beside the event name (side by side with GTG): aggregates this
  // event's dispatches where Enhanced Conversions was active: green when a
  // hit carried a clean `em`, red with decoded codes when Google flagged
  // field problems, amber when EC was pushed but the hit carried no `em`.
  // Only shown once a hit is observed (pending/not-seen dispatches stay bare).
  const ecBadge = (() => {
    const attached = evt.dispatches.filter((d) => d.ec?.attached);
    if (!attached.length) return null;
    const detail = attached
      .map((d) => `${PLATFORM_META[d.platform].short}: ${d.ec?.errors.length ? d.ec.errors.map((e) => `${e.code}: ${e.label}`).join("; ") : d.status === "sent" ? (d.ec?.emPresent ? "em on hit" : "no em on hit yet") : d.status}`)
      .join(" · ");
    if (attached.some((d) => d.ec?.errors.length))
      return { label: "Enhanced Conversion error", color: "#FF453A", title: `Enhanced conversions data error: ${detail}` };
    if (attached.some((d) => d.status === "sent" && d.ec?.emPresent))
      return { label: "Enhanced Conversion", color: "#30D158", title: `Enhanced conversions sent: Google received user_data (em on hit). ${detail}` };
    if (attached.some((d) => d.status === "sent"))
      return { label: "Enhanced Conversion no em", color: "#FF9F0A", title: `Enhanced Conversion data pushed: no em on hit yet: Google didn’t receive user_data on this hit. ${detail}` };
    return null;
  })();
  // AM badge beside the event name (side by side with EC): aggregates Meta
  // dispatches where advanced matching was active: green "Advanced Matching"
  // when the hit (or the recorded server payload) carried em, amber
  // "Advanced Matching only ID" when only external_id landed, amber
  // "Advanced Matching no ID" when the sent hit carried neither. Only shown
  // once a hit is observed.
  const amBadge = (() => {
    const attached = evt.dispatches.filter((d) => d.platform === "fbpixel" && d.am?.attached);
    if (!attached.length) return null;
    const detail = attached
      .map((d) => `${PLATFORM_META[d.platform].short}: ${d.status === "sent" ? (d.am?.emPresent ? "em on hit" : d.am?.externalIdPresent ? "external_id on hit" : "no AM identifiers on hit yet") : d.status}`)
      .join(" · ");
    if (attached.some((d) => d.status === "sent" && d.am?.emPresent))
      return { label: "Advanced Matching", color: "#30D158", title: `Advanced matching sent: Meta received user_data (em on hit). ${detail}` };
    if (attached.some((d) => d.status === "sent" && d.am?.externalIdPresent))
      return { label: "Advanced Matching only ID", color: "#FF9F0A", title: `Advanced matching sent with external_id only: no em on hit yet, so Meta matched by ID alone. ${detail}` };
    if (attached.some((d) => d.status === "sent"))
      return { label: "Advanced Matching no ID", color: "#FF9F0A", title: `Advanced matching set: no em or external_id on hit yet: Meta didn’t receive user_data on this hit. ${detail}` };
    return null;
  })();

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
        {serverBadge && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[9px] font-medium"
            style={{ color: serverBadge.color, borderColor: `${serverBadge.color}66`, background: `${serverBadge.color}14` }}
            title={serverBadge.title}
            data-testid={`event-log-item-${index}-server-badge`}
          >
            <Server className="size-3" /> {serverBadge.label}
          </span>
        )}
        {gtgBadge && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[9px] font-medium"
            style={{ color: gtgBadge.color, borderColor: `${gtgBadge.color}66`, background: `${gtgBadge.color}14` }}
            title={gtgBadge.title}
            data-testid={`event-log-item-${index}-gtg-badge`}
          >
            <Route className="size-3" /> {gtgBadge.label}
          </span>
        )}
        {ecBadge && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[9px] font-medium"
            style={{ color: ecBadge.color, borderColor: `${ecBadge.color}66`, background: `${ecBadge.color}14` }}
            title={ecBadge.title}
            data-testid={`event-log-item-${index}-ec-badge`}
          >
            <GoogleGIcon className="size-3" /> {ecBadge.label}
          </span>
        )}
        {amBadge && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[9px] font-medium"
            style={{ color: amBadge.color, borderColor: `${amBadge.color}66`, background: `${amBadge.color}14` }}
            title={amBadge.title}
            data-testid={`event-log-item-${index}-am-badge`}
          >
            <Fingerprint className="size-3" /> {amBadge.label}
          </span>
        )}
        <span className="ml-auto flex max-w-[36%] shrink-0 items-center gap-1 overflow-x-auto" aria-label="Network status per platform">
          {evt.dispatches.map((d) => (
            <span
              key={d.platform}
              title={`${PLATFORM_META[d.platform].short}: ${displayState(d).label}`}
              className="inline-flex"
              data-testid={`event-log-item-${index}-light-${d.platform}`}
              data-status={d.status}
              data-cookieless={d.cookieless || undefined}
              data-channel={d.channel ?? "browser"}
              data-server-status={d.server?.status}
            >
              <StatusDot state={d.status} size={8} color={displayState(d).color} />
            </span>
          ))}
        </span>
        <span className="hidden shrink-0 whitespace-nowrap font-mono text-[10.5px] text-[#98989D] sm:inline">{new Date(evt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span>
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
                  {d.channel === "server" && <span className="text-[9px] font-medium text-[#64B5F6]">Server</span>}
                  <StatusDot state={d.status} size={6} color={displayState(d).color} />
                </button>
              ))}
            </div>
          )}
          <StatusBar d={current} index={index} />
          <details className="mb-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid={`event-log-item-${index}-consent-inspector`}>
            <summary className="cursor-pointer rounded text-[11px] font-medium text-[#D1D1D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70">Consent decision inspector</summary>
            <p className="mt-1 text-[10px] text-[#98989D]">
              What consent allowed or blocked this event, and what actually happened on the network. The consent shown is from the moment this event was created.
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
                    : dispatch.channel === "server"
                      ? !evt.consent
                        ? "Held until consent is chosen, then checked on the server."
                        : missing.length
                          ? `Denied purpose${missing.length > 1 ? "s" : ""}: ${missing.map((purpose) => CONSENT_PURPOSES.find((item) => item.key === purpose)?.label).join(", ")}. The server sent nothing.`
                          : "Allowed. Consent re-checked on the server."
                      : google
                      ? evt.consent
                        ? "Not blocked. The Google tag loads right away, and your choice is sent to Google as Consent Mode signals: they tell Google what the tag may store and use."
                        : "Not blocked yet. The Google tag loads right away, but every signal starts denied until the visitor answers. The choice is then sent to Google as an update."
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
                      <span className="ml-auto text-[#98989D]">Request: {displayState(dispatch).label}</span>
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
              className="max-h-64 overflow-y-auto overflow-x-hidden whitespace-pre-wrap rounded-lg bg-black/40 p-3 pr-10 font-mono text-[11px] leading-relaxed text-[#F5F5F7] [overflow-wrap:anywhere]"
              data-testid={`event-log-item-code-${index}`}
              dangerouslySetInnerHTML={{ __html: highlightCode(current.code) }}
            />
          </div>
        </div>
      )}
    </motion.li>
  );
}

/** Floating, draggable widget that overlays the page: it never takes layout space. */
export default function EventDock() {
  const { events, clearEvents, config, dockOpen, setDockOpen, blocked, toggleBlocked, recording, consent, setConsent, attribution, recordAttribution, clearAttribution, autoHits, clearAutoHits, consentScenario, setConsentScenario, consentExpiryDays, setConsentExpiryDays, expireConsentNow } = useShop();
  const platforms = useMemo(() => config?.configured ? config.platforms : [], [config]);
  const gtgActive = !!config?.google_tag_gateway_enabled && !!config?.google_tag_gateway_url;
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
  const [tcfStringInput, setTcfStringInput] = useState("");
  const [tcfDecoded, setTcfDecoded] = useState<string | null>(null);
  const encodedTcString = useMemo(() => encodeTcString(tcfPurposes), [tcfPurposes]);
  const [attributionPanel, setAttributionPanel] = useState(false);
  const [campaignDraft, setCampaignDraft] = useState<AttributionTouch>({
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "pmax",
  });
  const [replay, setReplay] = useState(false);
  const [pulsedPanel, setPulsedPanel] = useState<DockPanelName | null>(null);
  const pulseTimer = useRef<number | undefined>(undefined);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  const resetArmedTimer = useRef<number | undefined>(undefined);
  // Coach overlay (demo scripts) asks us to open + pulse a panel by name.
  useEffect(() => {
    const handler = (event: Event) => {
      const panel = (event as CustomEvent<{ panel?: string }>).detail?.panel;
      if (panel !== "identity" && panel !== "consent" && panel !== "adblock" && panel !== "replay") return;
      setDockOpen(true);
      if (panel === "identity") setIdentityPanel(true);
      else if (panel === "consent") setConsentPanel(true);
      else if (panel === "adblock") setPanel(true);
      else { setReplay(true); return; }
      setPulsedPanel(panel);
      if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
      pulseTimer.current = window.setTimeout(() => setPulsedPanel(null), 2800);
    };
    window.addEventListener(DOCK_PANEL_EVENT, handler);
    return () => window.removeEventListener(DOCK_PANEL_EVENT, handler);
  }, [setDockOpen]);
  const [dockWidth, setDockWidth] = useState(520);
  const resizeStart = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  useEffect(() => {
    if (!consent) return;
    setTcfPurposes((current) => {
      const mapped = consentFromTcfPurposes(current);
      // Consent just applied from this mock panel maps back lossily (e.g. P1 alone
      // -> advertising still off). Keep the visitor's fine-grained toggles instead
      // of snapping them to the coarse reverse mapping, which looked like Apply
      // had silently undone their choice. Banner/playground changes still sync.
      if (mapped.analytics === consent.analytics && mapped.advertising === consent.advertising && mapped.personalization === consent.personalization) return current;
      return consentToTcfPurposes(consent);
    });
  }, [consent]);
  const tcfMappedConsent = consentFromTcfPurposes(tcfPurposes);
  const googleSignals = googleConsent(consent ?? scenarioById(consentScenario).defaultConsent);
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
  const handleResetDemo = () => {
    if (!confirmResetDemo) {
      setConfirmResetDemo(true);
      if (resetArmedTimer.current) window.clearTimeout(resetArmedTimer.current);
      resetArmedTimer.current = window.setTimeout(() => setConfirmResetDemo(false), 3000);
      return;
    }
    setConfirmResetDemo(false);
    void resetDemo().catch(() => toast.error("Reset failed: could not clear the config. Is the backend up?"));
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
            className="pointer-events-auto absolute bottom-0 left-0 flex max-h-[72dvh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121214]/90 text-[#F5F5F7] shadow-[0_24px_80px_-12px_rgba(0,0,0,0.55)] backdrop-blur-2xl sm:max-h-[80dvh] sm:w-[min(var(--event-dock-width),100%)]"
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
                const width = start.width + event.clientX - start.x;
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
                const delta = event.key === "ArrowRight" ? 24 : -24;
                setDockWidth((width) => Math.min(maxWidth, Math.max(minWidth, width + delta)));
              }}
              className="absolute inset-y-0 right-0 z-10 hidden w-3 cursor-ew-resize touch-none items-center justify-center text-[#52525B] hover:text-[#98989D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2997FF] sm:flex"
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
                onClick={handleResetDemo}
                className={`rounded-md transition-colors duration-150 ${confirmResetDemo ? "bg-[#FF453A] px-2 py-1.5 text-[10px] font-bold text-white" : "p-1.5 text-[#98989D] hover:bg-white/10 hover:text-white"}`}
                aria-label="Reset demo"
                title={confirmResetDemo ? "Click again to reset config, consent, log and storage" : "Reset demo: config, consent, log and storage"}
                data-testid="event-dock-reset-demo-button"
              >
                {confirmResetDemo ? "Sure?" : <RotateCcw className="size-4" />}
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
              <section className={`max-h-[38dvh] shrink-0 overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3 ${pulsedPanel === "identity" ? "ring-2 ring-inset ring-[#0071E3]" : ""}`} aria-label="Platform identities" data-testid="event-dock-identity-panel">
                <p className="text-xs font-semibold text-white">Platform identities</p>
                <p className="mt-1 truncate font-mono text-[10px] text-[#98989D]" title={`user_id (from Config User ID): ${userId || "not configured"}`}>
                  user_id · Config: <span className="text-[#D1D1D6]">{userId || "not configured"}</span>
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
                              ? identity.identifiers.map(({ name, value, source }) => (
                                  <p key={name} className="truncate" title={`${name} · ${source}: ${value ?? "None"}`}>
                                    {name} · {source}: <span className="text-[#D1D1D6]">{value ?? "None"}</span>
                                  </p>
                                ))
                              : (
                                  <p className="truncate" title={identity.unavailableReason}>
                                    <span className="text-[#D1D1D6]">{identity.unavailableReason ?? "no browser ID"}</span>
                                  </p>
                                )
                            : <p>…</p>}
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
              <div className={`shrink-0 border-b border-[#27272A] bg-black/30 px-4 py-3 transition-shadow ${pulsedPanel === "adblock" ? "ring-2 ring-inset ring-[#0071E3]" : ""}`} data-testid="adblock-panel">
                <p className="text-xs font-semibold text-white">Ad Blocker Simulator</p>
                <p className="mt-0.5 text-[11px] text-[#98989D]">Blocks the platform's network requests like uBlock would: its lights turn red.</p>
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
              <div className={`max-h-[55vh] shrink-0 overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3 ${pulsedPanel === "consent" ? "ring-2 ring-inset ring-[#0071E3]" : ""}`} data-testid="consent-playground">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white">Purpose-based consent</p>
                  {config?.require_consent && (
                    <button type="button" onClick={resetConsent} className="flex items-center gap-1 text-[11px] text-[#2997FF] hover:underline" data-testid="reset-consent-button">
                      <RotateCcw className="size-3" /> Reset consent
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[#98989D]">
                  Necessary storage is always granted. {config?.require_consent
                    ? "Other SDKs require every purpose listed for that vendor; Google tags use Consent Mode v2."
                    : "Purpose gating is disabled in this configuration."}{" "}
                  Browser-observed requests do not confirm vendor-side processing.
                </p>
                <details className="group mt-3 rounded-lg border border-[#0071E3]/30 bg-[#0071E3]/[0.06] px-3 py-2" data-testid="consent-scenarios-panel">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70 [&::-webkit-details-marker]:hidden">
                    <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-[#98989D] transition-transform duration-200 -rotate-90 group-open:rotate-0" />
                    <span className="text-[11px] font-semibold text-[#D1D1D6]">Consent scenario · geo defaults</span>
                    <span className="ml-auto rounded-full bg-[#0071E3]/15 px-2 py-0.5 text-[9px] font-medium text-[#7FB3FF]">
                      {scenarioById(consentScenario).label} · {scenarioById(consentScenario).mode}
                    </span>
                  </summary>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-[#98989D]">
                    Pretend the visitor is in this region: its rules decide what runs <b>before</b> they answer. Switching reloads the shop.
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {CONSENT_SCENARIOS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={consentScenario === s.id}
                        onClick={() => setConsentScenario(s.id)}
                        className={`rounded-md px-2 py-1.5 text-left transition-colors duration-150 ${consentScenario === s.id ? "bg-[#0071E3] text-white" : "bg-white/[0.06] text-[#D1D1D6] hover:bg-white/10"}`}
                        data-testid={`consent-scenario-${s.id}`}
                      >
                        <span className="block text-[11px] font-semibold leading-tight">{s.label}</span>
                        <span className="mt-0.5 block text-[9px] font-normal leading-tight opacity-80">{s.hint}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-[#98989D]" data-testid="consent-scenario-blurb">
                    {scenarioById(consentScenario).blurb} A saved choice still wins over the region default.
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="text-[10px] text-[#98989D]">
                      Choice expiry{" "}
                      <select
                        value={consentExpiryDays}
                        onChange={(e) => setConsentExpiryDays(Number(e.target.value))}
                        className="ml-1 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-1 text-[10px] text-white outline-none"
                        data-testid="consent-expiry-select"
                        aria-label="Consent choice expiry"
                      >
                        {CONSENT_EXPIRY_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={!consent}
                      onClick={expireConsentNow}
                      className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-medium text-[#D1D1D6] transition-colors duration-150 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                      data-testid="consent-expire-now-button"
                    >
                      Simulate expiry now
                    </button>
                  </div>
                </details>
                <details className="group mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2" data-testid="cmp-interoperability-demo">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70 [&::-webkit-details-marker]:hidden">
                    <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-[#98989D] transition-transform duration-200 -rotate-90 group-open:rotate-0" />
                    <span className="text-[11px] font-medium text-[#D1D1D6]">CMP interoperability · TCF v2.2</span>
                  </summary>
                  <p className="mt-1 text-[10px] text-[#98989D]">
                    {typeof window.__tcfapi === "function" ? "A __tcfapi CMP is detected. Its completed choice is imported automatically, and each platform captures it as the visitor's consent selection." : "No __tcfapi CMP detected. Use this mock to simulate a real CMP signal. When applied, each platform captures it as the visitor's consent selection."}
                    {" "}Simplified TCF v2 core segment for teaching, not a certified CMP.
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
                  <pre className="mt-2 max-h-24 overflow-y-auto overflow-x-hidden whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[9px] text-[#A5D6FF] [overflow-wrap:anywhere]" data-testid="cmp-tcf-signal-preview">
                    {JSON.stringify({ gdprApplies: true, eventStatus: "useractioncomplete", purpose: { consents: tcfPurposes } }, null, 2)}
                  </pre>
                  <p className="mt-2 text-[10px] text-[#98989D]">TC string · core segment encoded live from the toggles above</p>
                  <pre className="mt-1 max-h-16 overflow-y-auto overflow-x-hidden whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[9px] text-[#A5D6FF] [overflow-wrap:anywhere]" data-testid="cmp-tc-string-preview">{encodedTcString}</pre>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      value={tcfStringInput}
                      onChange={(e) => setTcfStringInput(e.target.value)}
                      placeholder="Paste a TC string to decode…"
                      aria-label="TC string to decode"
                      className="h-8 min-w-0 flex-1 rounded-md border border-white/10 bg-white/[0.04] px-2 font-mono text-[10px] text-white outline-none focus:border-[#2997FF]"
                      data-testid="cmp-tcf-string-input"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const d = decodeTcString(tcfStringInput);
                          const on = Object.entries(d.purposeConsents).filter(([, v]) => v).map(([k]) => `P${k}`).join(", ") || "none";
                          setTcfDecoded(`TC v${d.version} · CMP ${d.cmpId}.${d.cmpVersion} · ${d.language} · purpose consent: ${on}`);
                          setTcfPurposes(d.purposeConsents);
                        } catch (e) {
                          setTcfDecoded(`Decode failed: ${e instanceof Error ? e.message : String(e)}`);
                        }
                      }}
                      className="shrink-0 rounded-full bg-white/[0.06] px-3 py-1.5 text-[10px] font-medium text-white transition-colors duration-150 hover:bg-white/10"
                      data-testid="cmp-tcf-decode-button"
                    >
                      Decode
                    </button>
                  </div>
                  {tcfDecoded && <p className="mt-1.5 text-[10px] text-[#D1D1D6]" data-testid="cmp-tcf-decode-result">{tcfDecoded}</p>}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="min-w-0 text-[10px] text-[#98989D]">{`Applying this signal sets Analytics to ${tcfMappedConsent.analytics ? "granted" : "denied"}, Advertising to ${tcfMappedConsent.advertising ? "granted" : "denied"}, and Personalization to ${tcfMappedConsent.personalization ? "granted" : "denied"}.`}</span>
                    <button type="button" disabled={!config?.configured || !config.require_consent} title={!config?.configured || !config.require_consent ? "Save a platform with “Require consent” on in Config first" : undefined} onClick={() => { setConsent(tcfMappedConsent, "tcf-v2.2-demo"); toast.success(`CMP signal applied: Analytics ${tcfMappedConsent.analytics ? "granted" : "denied"} · Advertising ${tcfMappedConsent.advertising ? "granted" : "denied"} · Personalization ${tcfMappedConsent.personalization ? "granted" : "denied"}`); }} className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1.5 text-[10px] font-medium text-white hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-40" data-testid="cmp-tcf-apply-button">
                      Apply mock signal
                    </button>
                  </div>
                  {(!config?.configured || !config.require_consent) && (
                    <p className="mt-1.5 text-[10px] text-[#98989D]" data-testid="cmp-apply-disabled-hint">
                      Disabled until a platform is saved with “Require consent” on in Config: same gate as the purpose toggles below.
                    </p>
                  )}
                </details>
                <div className="mt-3 flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2" data-testid="consent-purpose-necessary">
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
                <details className="group mt-3 rounded-lg border border-[#30D158]/25 bg-[#30D158]/[0.05] px-3 py-2" data-testid="google-consent-mode-panel">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70 [&::-webkit-details-marker]:hidden">
                    <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-[#98989D] transition-transform duration-200 -rotate-90 group-open:rotate-0" />
                    <span className="text-[11px] font-semibold text-[#D1D1D6]">Google Consent Mode v2</span>
                    {googleTags.length > 0 && config?.require_consent ? (
                      <span className="ml-auto rounded-full bg-[#30D158]/15 px-2 py-0.5 text-[9px] text-[#7EE787]">Active</span>
                    ) : null}
                  </summary>
                  <p className="mt-1 text-[10px] text-[#98989D]">
                    Only Google tags read this panel. They load straight away, but these signals decide which storage and ads uses Google may run, so loaded tags stay quiet until the visitor answers.
                  </p>
                  <p className="mt-1 text-[10px] text-[#D1D1D6]" data-testid="google-consent-configured-tags">
                    {googleTags.length ? `Google tags in this setup: ${googleTags.map(({ platform }) => PLATFORM_META[platform].short).join(", ")}. They read the signals below.` : "No Google tags in this setup, so nothing reads these signals yet. Add GA4, GTM, or Google Ads in Config to see them receive the signals."}
                  </p>
                  <p className="mt-1 text-[10px] text-[#98989D]" data-testid="google-consent-call-flow">
                    {config?.require_consent
                      ? consent
                        ? "The visitor already answered, so their choice is sent to Google tags as soon as the page loads. Change a purpose above and the tags get an update right away."
                        : "The visitor has not answered yet. Optional signals start denied, and Google tags get an update as soon as the visitor chooses."
                      : "Consent gating is off in Config. This panel is just a preview, and none of these signals are sent to Google tags."}
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
                    {GOOGLE_V2_SIGNAL_KEYS.map((signal) => {
                      const value = googleSignals[signal];
                      return (
                        <div key={signal} className="flex justify-between gap-2" data-testid={`google-consent-signal-${signal}`}>
                          <dt className="cursor-help text-[#98989D] underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-1 focus-visible:ring-[#7FB3FF]" title={googleSignalGloss(signal)} aria-label={googleSignalGloss(signal)} tabIndex={0}>{signal}</dt>
                          <dd className={value === "granted" ? "text-[#7EE787]" : "text-[#FF8A80]"}>{value}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  <details className="mt-2 text-[10px]" data-testid="google-consent-additional-signals">
                    <summary className="cursor-pointer rounded text-[#98989D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997FF]/70">Additional storage signals</summary>
                    <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 font-mono">
                      {GOOGLE_ADDITIONAL_SIGNAL_KEYS.map((signal) => {
                        const value = googleSignals[signal];
                        return (
                        <div key={signal} className="flex justify-between gap-2">
                          <dt className="cursor-help text-[#98989D] underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-1 focus-visible:ring-[#7FB3FF]" title={googleSignalGloss(signal)} aria-label={googleSignalGloss(signal)} tabIndex={0}>{signal}</dt>
                          <dd className={value === "granted" ? "text-[#7EE787]" : "text-[#FF8A80]"}>{value}</dd>
                        </div>
                        );
                      })}
                    </dl>
                  </details>
                </details>
              </div>
            )}
            {attributionPanel && (
              <div className="max-h-[55dvh] shrink-0 overflow-y-auto border-b border-[#27272A] bg-black/30 px-4 py-3" data-testid="attribution-playground">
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
              <div className="shrink-0 border-b border-[#27272A] bg-[#FF453A]/[0.06] px-4 py-2.5" data-testid="replay-sessions-panel">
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
            {autoHits.length > 0 && (
              <div className="shrink-0 border-b border-[#27272A] bg-white/[0.02] px-4 py-2.5" data-testid="auto-events-panel">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#98989D]">
                    Automatic events <span className="font-normal normal-case">sent by gtag.js itself, not dispatched by this demo</span>
                  </p>
                  <button type="button" onClick={clearAutoHits} className="shrink-0 text-[10px] text-[#98989D] hover:text-white hover:underline" data-testid="auto-events-clear-button">Clear</button>
                </div>
                <ul className="mt-1.5 max-h-24 space-y-1 overflow-y-auto">
                  {autoHits.map((h, i) => (
                    <li key={`${h.at}-${h.name}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#98989D]" data-testid={`auto-event-item-${i}-${h.name}`}>
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: h.ok ? "#30D158" : "#FF453A" }} />
                      <span className="font-mono text-[#D1D1D6]">{h.name}</span>
                      <span>{PLATFORM_META[h.platform].short} · automatic</span>
                      {h.viaGateway && <span className="rounded border border-[#30D158]/40 bg-[#30D158]/10 px-1 py-px font-mono text-[9px] text-[#30D158]" title="Sent via first-party Google Tag Gateway">Via GTG</span>}
                      {h.gcs && <span className="rounded border border-white/10 bg-black/30 px-1 py-px font-mono text-[9px] text-[#D1D1D6]">gcs {h.gcs}</span>}
                      {h.gcd && <span className="rounded border border-white/10 bg-black/30 px-1 py-px font-mono text-[9px] text-[#D1D1D6]" title={decodeGcdTitle(h.gcd)}>gcd {h.gcd}</span>}
                      <span className="ml-auto font-mono text-[9px]">{new Date(h.at).toLocaleTimeString([], { hour12: false })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {events.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#98989D]" data-testid="event-dock-empty">
                {platforms.length
                  ? "No events yet. Walk through the store: every funnel step appears here with the exact code sent to each platform."
                  : "No platforms active. Pick at least one on the Config page."}
              </div>
            ) : (
              <ul className="max-h-[32rem] min-h-[5rem] flex-1 overflow-y-auto overscroll-contain">
                {events.map((evt, i) => (
                  <EventRow key={evt.id} evt={evt} index={i} defaultOpen={false} sessions={sessions} gtgEnabled={gtgActive} />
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
            className="pointer-events-auto absolute bottom-0 left-0 flex items-center gap-2 rounded-full bg-[#121214] px-4 py-3 text-sm font-medium text-white shadow-2xl transition-transform duration-150 hover:scale-[1.03] active:scale-95"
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
