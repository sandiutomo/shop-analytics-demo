import type { LoggedEvent } from "@/lib/types";

export interface VariantMetrics {
  exposures: number;
  conversions: number;
  conversion_rate: number;
}

export function summarizeExperimentEvents(events: LoggedEvent[]) {
  const variants = {
    control: { exposed: false, purchased: false },
    treatment: { exposed: false, purchased: false },
  };

  for (const event of events) {
    const payload = event.payload;
    if (payload.experiment_key !== "hero_cta_v1") continue;
    const variant = payload.experiment_variant;
    if (variant !== "control" && variant !== "treatment") continue;

    if (event.name === "experiment_exposure") variants[variant].exposed = true;
    if (event.name === "purchase") variants[variant].purchased = true;
  }

  const summarize = (variant: keyof typeof variants): VariantMetrics => {
    const activity = variants[variant];
    const exposures = Number(activity.exposed);
    const conversions = Number(activity.exposed && activity.purchased);
    return {
      exposures,
      conversions,
      conversion_rate: exposures ? conversions / exposures : 0,
    };
  };

  return { control: summarize("control"), treatment: summarize("treatment") };
}
