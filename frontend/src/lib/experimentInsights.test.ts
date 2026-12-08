import { describe, expect, it } from "vitest";
import { summarizeExperimentEvents } from "@/lib/experimentInsights";
import type { LoggedEvent } from "@/lib/types";

function event(name: string, variant: string): LoggedEvent {
  return {
    id: `${name}-${variant}`,
    timestamp: "2026-12-08T00:00:00.000Z",
    name,
    payload: { experiment_key: "hero_cta_v1", experiment_variant: variant },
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
      control: { exposures: 1, conversions: 1, conversion_rate: 1 },
      treatment: { exposures: 0, conversions: 0, conversion_rate: 0 },
    });
  });
});
