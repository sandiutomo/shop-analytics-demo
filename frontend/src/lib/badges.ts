import { PLATFORM_META } from "@/lib/analytics";
import type { Dispatch } from "@/lib/types";

export interface BadgeInfo {
  label: string;
  color: string;
  title: string;
}

/** EC badge beside the event name (side by side with GTG): aggregates this
 *  event's dispatches where Enhanced Conversions was active: green when a
 *  hit carried a clean `em`, red with decoded codes when Google flagged
 *  field problems, amber when EC was pushed but the hit carried no `em`.
 *  Only shown once a hit is observed (pending/not-seen dispatches stay bare). */
export function computeEcBadge(dispatches: Dispatch[]): BadgeInfo | null {
  const attached = dispatches.filter((d) => d.ec?.attached);
  if (!attached.length) return null;
  const detail = attached
    .map((d) => `${PLATFORM_META[d.platform]?.short ?? d.platform}: ${d.ec?.errors.length ? d.ec.errors.map((e) => `${e.code}: ${e.label}`).join("; ") : d.status === "sent" ? (d.ec?.emPresent ? "em on hit" : "no em on hit yet") : d.status}`)
    .join(" · ");
  if (attached.some((d) => d.ec?.errors.length))
    return { label: "Enhanced Conversion error", color: "#FF453A", title: `Enhanced conversions data error: ${detail}` };
  if (attached.some((d) => d.status === "sent" && d.ec?.emPresent))
    return { label: "Enhanced Conversion", color: "#30D158", title: `Enhanced conversions sent: Google received user_data (em on hit). ${detail}` };
  if (attached.some((d) => d.status === "sent"))
    return { label: "Enhanced Conversion no em", color: "#FF9F0A", title: `Enhanced Conversion data pushed: no em on hit yet: Google didn’t receive user_data on this hit. ${detail}` };
  return null;
}

/** AM badge beside the event name (side by side with EC): aggregates Meta
 *  dispatches where advanced matching was active: green "Advanced Matching"
 *  when the hit (or the recorded server payload) carried em, amber
 *  "Advanced Matching only ID" when only external_id landed, amber
 *  "Advanced Matching no ID" when the sent hit carried neither. Only shown
 *  once a hit is observed. */
export function computeAmBadge(dispatches: Dispatch[]): BadgeInfo | null {
  const attached = dispatches.filter((d) => d.platform === "fbpixel" && d.am?.attached);
  if (!attached.length) return null;
  const detail = attached
    .map((d) => `${PLATFORM_META[d.platform]?.short ?? d.platform}: ${d.status === "sent" ? (d.am?.emPresent ? "em on hit" : d.am?.externalIdPresent ? "external_id on hit" : "no AM identifiers on hit yet") : d.status}`)
    .join(" · ");
  if (attached.some((d) => d.status === "sent" && d.am?.emPresent))
    return { label: "Advanced Matching", color: "#30D158", title: `Advanced matching sent: Meta received user_data (em on hit). ${detail}` };
  if (attached.some((d) => d.status === "sent" && d.am?.externalIdPresent))
    return { label: "Advanced Matching only ID", color: "#FF9F0A", title: `Advanced matching sent with external_id only: no em on hit yet, so Meta matched by ID alone. ${detail}` };
  if (attached.some((d) => d.status === "sent"))
    return { label: "Advanced Matching no ID", color: "#FF9F0A", title: `Advanced matching set: no em or external_id on hit yet: Meta didn’t receive user_data on this hit. ${detail}` };
  return null;
}
