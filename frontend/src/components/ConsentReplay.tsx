import { Fragment } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useShop } from "@/context/ShopContext";
import { PLATFORM_META } from "@/lib/analytics";
import PlatformIcon from "@/components/PlatformIcon";
import type { Dispatch, LoggedEvent, Platform } from "@/lib/types";

type Cell = { label: string; cls: string };

function cell(d: Dispatch | undefined): Cell {
  if (!d) return { label: "—", cls: "text-[#C7C7CC]" };
  if (d.status === "sent" && d.released) return { label: "Released", cls: "bg-[#E8F8EC] text-[#1E7E34] ring-1 ring-[#1E7E34]/30" };
  if (d.status === "sent" && d.cookieless) return { label: "Cookieless ping", cls: "bg-[#E6F6F8] text-[#0E7490]" };
  switch (d.status) {
    case "sent":
      return { label: "Received", cls: "bg-[#E8F8EC] text-[#1E7E34]" };
    case "pending":
      return { label: "Sending…", cls: "bg-[#FFF8E1] text-[#8A6D00]" };
    case "held":
      return { label: "Held", cls: "bg-[#F2F2F7] text-[#6E6E73]" };
    case "dropped":
      return { label: "Dropped", cls: "bg-[#FDECEA] text-[#B3261E]" };
    case "blocked":
      return { label: "Blocked", cls: "bg-[#FDECEA] text-[#B3261E]" };
    case "not_seen":
      return { label: "Not seen", cls: "bg-[#FDECEA] text-[#B3261E]" };
    default:
      return { label: "n/a", cls: "text-[#86868B]" };
  }
}

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour12: false });

export default function ConsentReplay({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { events, config } = useShop();
  const timeline: LoggedEvent[] = [...events].reverse();
  const firstConsent = timeline.findIndex((e) => e.name === "consent_update");
  const platforms: Platform[] = config?.platforms.map((p) => p.platform) ?? [];

  const tally = (rows: LoggedEvent[], p: Platform) => {
    const ds = rows.filter((e) => e.name !== "consent_update").map((e) => e.dispatches.find((d) => d.platform === p)).filter(Boolean) as Dispatch[];
    return {
      received: ds.filter((d) => d.status === "sent" && !d.released).length,
      released: ds.filter((d) => d.released && d.status === "sent").length,
      lost: ds.filter((d) => ["dropped", "blocked", "not_seen"].includes(d.status)).length,
    };
  };
  const before = firstConsent < 0 ? timeline : timeline.slice(0, firstConsent);
  const after = firstConsent < 0 ? [] : timeline.slice(firstConsent);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-hidden p-0 sm:max-w-[min(1180px,96vw)]" data-testid="consent-replay-dialog">
        <DialogHeader className="border-b border-[#E5E5EA] px-6 pb-4 pt-6">
          <DialogTitle className="text-2xl font-semibold">Consent event replay</DialogTitle>
          <DialogDescription>
            What each platform actually received, side by side — before the visitor answered the banner and after.
            “Released” means the event was held in the queue and delivered once consent was granted.
          </DialogDescription>
        </DialogHeader>

        {timeline.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-[#6E6E73]" data-testid="consent-replay-empty">
            No events yet. Clear site data or press “Reset consent”, browse the store, then answer the banner.
          </p>
        ) : (
          <div className="max-h-[68vh] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-xs" data-testid="consent-replay-table">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                <tr>
                  <th className="sticky left-0 z-20 min-w-[170px] border-b border-[#E5E5EA] bg-white px-4 py-3 text-left font-medium text-[#6E6E73]">Event</th>
                  {platforms.map((p) => (
                    <th key={p} className="min-w-[104px] border-b border-[#E5E5EA] px-2 py-3 text-left font-medium" data-testid={`consent-replay-col-${p}`}>
                      <span className="flex items-center gap-1.5">
                        <PlatformIcon platform={p} size={13} /> {PLATFORM_META[p].short}
                      </span>
                    </th>
                  ))}
                </tr>
                <tr>
                  <td className="sticky left-0 z-20 border-b border-[#E5E5EA] bg-white px-4 py-2 text-[11px] text-[#86868B]">Before → after</td>
                  {platforms.map((p) => {
                    const b = tally(before, p);
                    const a = tally(after, p);
                    return (
                      <td key={p} className="border-b border-[#E5E5EA] px-2 py-2 font-mono text-[10.5px] text-[#6E6E73]" data-testid={`consent-replay-summary-${p}`}>
                        <span className="text-[#1D1D1F]">{b.received}</span>
                        {b.released ? <span className="text-[#1E7E34]"> +{b.released}r</span> : null} → <span className="text-[#1D1D1F]">{a.received}</span>
                        {b.lost + a.lost ? <span className="text-[#B3261E]"> · {b.lost + a.lost}✕</span> : null}
                      </td>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {timeline.map((e, i) => (
                  <Fragment key={e.id}>
                    {i === 0 && (
                      <tr>
                        <td colSpan={platforms.length + 1} className="bg-[#F5F5F7] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
                          {!config?.require_consent ? "Consent banner is off — every event is sent immediately" : firstConsent === 0 ? "After consent" : "Before consent"}
                        </td>
                      </tr>
                    )}
                    {e.name === "consent_update" ? (
                      <tr data-testid="consent-replay-divider">
                        <td colSpan={platforms.length + 1} className="border-y-2 border-[#0071E3] bg-[#E8F0FE] px-4 py-2 text-[12px] font-medium text-[#0058B0]">
                          {fmtTime(e.timestamp)} · Consent updated — Necessary ✓ · Analytics {e.payload.analytics ? "✓" : "✕"} · Advertising{" "}
                          {(e.payload.advertising ?? e.payload.marketing) ? "✓" : "✕"} · Personalization{" "}
                          {(e.payload.personalization ?? e.payload.marketing) ? "✓" : "✕"} · {typeof e.payload.source === "string" ? e.payload.source : "saved choice"}
                        </td>
                      </tr>
                    ) : (
                      <tr className="transition-colors duration-150 hover:bg-[#FAFAFC]" data-testid={`consent-replay-row-${i}`}>
                        <td className="sticky left-0 border-b border-[#F2F2F7] bg-white px-4 py-2">
                          <span className="font-mono text-[11.5px] font-medium">{e.name}</span>
                          <span className="ml-2 font-mono text-[10px] text-[#86868B]">{fmtTime(e.timestamp)}</span>
                        </td>
                        {platforms.map((p) => {
                          const d = e.dispatches.find((x) => x.platform === p);
                          const c = cell(d);
                          return (
                            <td key={p} className="border-b border-[#F2F2F7] px-2 py-2" title={d?.note ?? ""}>
                              <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10.5px] font-medium ${c.cls}`}>{c.label}</span>
                            </td>
                          );
                        })}
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
