import type { LoggedEvent } from "@/lib/types";

export const EXPERIMENT_INSIGHT_KEYS = ["hero_cta_v1", "free_express_threshold_v1"] as const;
export type ExperimentInsightKey = (typeof EXPERIMENT_INSIGHT_KEYS)[number];
export type ExperimentVariant = "control" | "treatment";

export interface VariantMetrics {
  /** 1 when this tab observed an assignment for the variant, else 0 (tab preview, not aggregated traffic). */
  exposures: number;
  /** 1 when the exposed variant also logged a purchase in this tab, else 0 (legacy preview semantics). */
  conversions: number;
  /** Eligible purchase events logged for the exposed variant. */
  purchases: number;
  conversion_rate: number;
  /** Mean purchase `value` across eligible purchases (0 when there are none). */
  avg_order_value: number;
}

export interface ExperimentSummary {
  control: VariantMetrics;
  treatment: VariantMetrics;
}

function validVariant(value: unknown): ExperimentVariant | null {
  return value === "control" || value === "treatment" ? value : null;
}

/**
 * Variant credited for a purchase under `experimentKey`.
 * Hero purchases carry the legacy experiment_key/experiment_variant pair.
 * Other experiments carry `<key>_variant` (e.g. free_express_threshold_v1_variant),
 * added by ShopContext when it tags purchases with every active assignment.
 */
function purchaseVariant(payload: Record<string, unknown>, experimentKey: ExperimentInsightKey): ExperimentVariant | null {
  if (payload.experiment_key === experimentKey) {
    const variant = validVariant(payload.experiment_variant);
    if (variant) return variant;
  }
  const direct = validVariant(payload[`${experimentKey}_variant`]);
  if (direct) return direct;
  const assignments = payload.experiment_assignments;
  if (assignments && typeof assignments === "object" && !Array.isArray(assignments)) {
    const nested = (assignments as Record<string, unknown>)[experimentKey];
    if (typeof nested === "string") return validVariant(nested);
    if (nested && typeof nested === "object") return validVariant((nested as Record<string, unknown>).variant);
  }
  return null;
}

export function summarizeExperimentEvents(
  events: LoggedEvent[],
  experimentKey: ExperimentInsightKey = "hero_cta_v1",
): ExperimentSummary {
  const exposed: Record<ExperimentVariant, boolean> = { control: false, treatment: false };
  const purchaseValues: Record<ExperimentVariant, number[]> = { control: [], treatment: [] };

  for (const event of events) {
    const payload = event.payload;
    if (payload.experiment_key !== experimentKey) {
      if (event.name !== "purchase") continue;
    }
    if (event.name === "experiment_exposure") {
      const variant = validVariant(payload.experiment_variant);
      if (variant) exposed[variant] = true;
    } else if (event.name === "purchase") {
      const variant = purchaseVariant(payload, experimentKey);
      if (variant) {
        const value = payload.value;
        purchaseValues[variant].push(typeof value === "number" && Number.isFinite(value) ? value : 0);
      }
    }
  }

  const summarize = (variant: ExperimentVariant): VariantMetrics => {
    const values = exposed[variant] ? purchaseValues[variant] : [];
    const purchases = values.length;
    const conversions = Number(exposed[variant] && purchases > 0);
    const total = values.reduce((sum, value) => sum + value, 0);
    return {
      exposures: Number(exposed[variant]),
      conversions,
      purchases,
      conversion_rate: exposed[variant] ? conversions : 0,
      avg_order_value: purchases ? total / purchases : 0,
    };
  };

  return { control: summarize("control"), treatment: summarize("treatment") };
}

export function summarizeAllExperimentEvents(events: LoggedEvent[]): Record<ExperimentInsightKey, ExperimentSummary> {
  return {
    hero_cta_v1: summarizeExperimentEvents(events, "hero_cta_v1"),
    free_express_threshold_v1: summarizeExperimentEvents(events, "free_express_threshold_v1"),
  };
}
