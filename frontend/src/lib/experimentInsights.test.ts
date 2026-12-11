import { describe, expect, it } from "vitest";
import { summarizeAllExperimentEvents, summarizeExperimentEvents } from "@/lib/experimentInsights";
import type { LoggedEvent } from "@/lib/types";

function event(name: string, variant: string, key = "hero_cta_v1", value?: number): LoggedEvent {
  return {
    id: `${name}-${key}-${variant}-${value ?? ""}`,
    timestamp: "2026-12-08T00:00:00.000Z",
    name,
    payload: key === "hero_cta_v1"
      ? { experiment_key: key, experiment_variant: variant, ...(value !== undefined ? { value } : {}) }
      : { experiment_key: key, experiment_variant: variant, [`${key}_variant`]: variant, ...(value !== undefined ? { value } : {}) },
    dispatches: [],
  };
}

describe("local experiment summary", () => {
  it("counts a conversion only after the same browser saw that variant", () => {
    expect(summarizeExperimentEvents([
      event("experiment_exposure", "control"),
      event("purchase", "control"),
      event("purchase", "treatment"),
    ])).toEqual({
      control: { exposures: 1, conversions: 1, purchases: 1, conversion_rate: 1, avg_order_value: 0 },
      treatment: { exposures: 0, conversions: 0, purchases: 0, conversion_rate: 0, avg_order_value: 0 },
    });
  });

  it("credits free-express purchases via <key>_variant and averages order value per exposed variant", () => {
    const summary = summarizeExperimentEvents([
      event("experiment_exposure", "treatment", "free_express_threshold_v1"),
      event("purchase", "treatment", "free_express_threshold_v1", 1_118_880),
      event("purchase", "treatment", "free_express_threshold_v1", 881_120),
      // Unexposed control purchase must not count toward control AOV/conversions.
      event("purchase", "control", "free_express_threshold_v1", 500_000),
    ], "free_express_threshold_v1");

    expect(summary.treatment).toEqual({
      exposures: 1,
      conversions: 1,
      purchases: 2,
      conversion_rate: 1,
      avg_order_value: 1_000_000,
    });
    expect(summary.control).toEqual({
      exposures: 0,
      conversions: 0,
      purchases: 0,
      conversion_rate: 0,
      avg_order_value: 0,
    });
  });

  it("summarizes every experiment key independently from the same event log", () => {
    const all = summarizeAllExperimentEvents([
      event("experiment_exposure", "control"),
      event("purchase", "control", "hero_cta_v1", 200_000),
      event("experiment_exposure", "treatment", "free_express_threshold_v1"),
      event("purchase", "treatment", "free_express_threshold_v1", 1_000_000),
    ]);

    expect(all.hero_cta_v1.control).toMatchObject({ exposures: 1, conversions: 1, avg_order_value: 200_000 });
    expect(all.hero_cta_v1.treatment.exposures).toBe(0);
    expect(all.free_express_threshold_v1.treatment).toMatchObject({ exposures: 1, conversions: 1, avg_order_value: 1_000_000 });
    expect(all.free_express_threshold_v1.control.exposures).toBe(0);
  });
});
