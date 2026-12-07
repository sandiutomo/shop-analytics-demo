import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { Activity, Check, ChevronDown, Copy, ExternalLink, GripHorizontal, History, Minus, RotateCcw, ShieldBan, Terminal, Trash2 } from "lucide-react";
import ConsentReplay from "@/components/ConsentReplay";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { PLATFORM_META, replaySessions, type ReplaySession } from "@/lib/analytics";
import PlatformIcon from "@/components/PlatformIcon";
import type { Dispatch, LoggedEvent, NetState, Platform } from "@/lib/types";

const STATE: Record<NetState, { color: string; label: string; pulse?: boolean }> = {
  sent: { color: "#30D158", label: "Request left the browser" },
  pending: { color: "#FFD60A", label: "Waiting for network request…", pulse: true },
  held: { color: "#8E8E93", label: "Held — awaiting consent", pulse: true },
  blocked: { color: "#FF453A", label: "Request failed / blocked" },
  not_seen: { color: "#FF453A", label: "No request seen" },
  dropped: { color: "#FF453A", label: "Not sent — consent declined" },
  na: { color: "#636366", label: "No request expected" },
};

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
        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.04]"
        data-testid={`event-log-item-toggle-${index}`}
      >
        <span className="rounded-md bg-[#D2A8FF]/10 px-2 py-0.5 font-mono text-xs font-medium text-[#D2A8FF]" data-testid={`event-log-item-name-${index}`}>
          {evt.name}
        </span>
        <span className="whitespace-nowrap font-mono text-[10.5px] text-[#98989D]">{new Date(evt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span>
        <span className="ml-auto flex items-center gap-1" aria-label="Network status per platform">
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
  const { events, clearEvents, config, dockOpen, setDockOpen, blocked, toggleBlocked, recording } = useShop();
  const [sessions, setSessions] = useState<ReplaySession[]>([]);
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
  const [panel, setPanel] = useState(false);
  const [replay, setReplay] = useState(false);
  const resetConsent = () => {
    localStorage.removeItem("aura.consent.v1");
    clearEvents();
    setTimeout(() => window.location.reload(), 50);
  };
  const drag = useDragControls();
  const bounds = useRef<HTMLDivElement>(null);
  const platforms = config?.configured ? config.platforms : [];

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
            className="pointer-events-auto absolute bottom-0 right-0 flex max-h-[42vh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121214]/90 text-[#F5F5F7] shadow-[0_24px_80px_-12px_rgba(0,0,0,0.55)] backdrop-blur-2xl sm:max-h-[46vh] sm:w-[380px]"
            data-testid="event-dock"
          >
            <header
              onPointerDown={(e) => drag.start(e)}
              className="flex cursor-grab touch-none select-none items-center gap-2 border-b border-[#27272A] px-4 py-3 active:cursor-grabbing"
            >
              <GripHorizontal className="size-4 text-[#52525B]" />
              <Terminal className="size-4 text-[#2997FF]" />
              <span className="whitespace-nowrap text-sm font-semibold">Event Log</span>
              <span className="ml-auto whitespace-nowrap font-mono text-xs text-[#98989D]" data-testid="event-dock-count">
                {events.length} events
              </span>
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
                aria-label="Minimise log"
                data-testid="event-dock-collapse-button"
              >
                <Minus className="size-4" />
              </button>
            </header>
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
              <ul className="flex-1 overflow-y-auto overscroll-contain">
                {events.map((evt, i) => (
                  <EventRow key={evt.id} evt={evt} index={i} defaultOpen={false} sessions={sessions} />
                ))}
              </ul>
            )}
          </motion.aside>
        ) : (
          <motion.button
            key="pill"
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            onClick={() => setDockOpen(true)}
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
