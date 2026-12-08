import { Activity, FlaskConical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { Button } from "@/components/ui/button";
import { summarizeExperimentEvents } from "@/lib/experimentInsights";

export default function Insights() {
  const { events, clearEvents } = useShop();
  const experiment = summarizeExperimentEvents(events);
  const reset = () => {
    if (window.confirm("Reset Analytics Lab stats and clear the Event Log for this tab?")) {
      clearEvents();
      toast.success("Analytics Lab stats reset");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8" data-testid="insights-page">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-[#0071E3]"><Activity className="size-4" /> Analytics lab</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">See how store events flow.</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6E6E73]">
            Inspect browser-to-platform delivery in the Event Log and preview the CTA experiment assignment in this tab.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={reset}
          className="self-start rounded-full sm:self-auto"
          data-testid="reset-stats-button"
        >
          <Trash2 className="size-4" /> Reset stats
        </Button>
      </header>

      <section className="mt-6 rounded-2xl border border-[#D7E9FF] bg-[#EAF4FF] p-4 sm:p-5" aria-label="How to use the analytics lab">
        <h2 className="font-semibold">How to try it</h2>
        <ol className="mt-2 grid gap-3 text-sm text-[#424245] sm:grid-cols-3">
          <li><strong>1.</strong> Browse the store and expand Event Log to inspect each platform’s delivery status.</li>
          <li><strong>2.</strong> Configure Statsig or AB Tasty and visit the store to receive an experiment assignment.</li>
          <li><strong>3.</strong> Place a test order to see the purchase event sent from the browser.</li>
        </ol>
        <p className="mt-3 text-xs text-[#6E6E73]">
          Activity below is stored in this tab only. It is a hands-on preview, not aggregated customer data or a statistical significance test.
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="experiment-results">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><FlaskConical className="size-5 text-[#0071E3]" /> CTA A/B test</h2>
        <p className="mt-1 text-sm text-[#6E6E73]">Check which button copy was assigned and whether this tab logged a purchase with that variant.</p>
        {experiment.control.exposures + experiment.treatment.exposures === 0 && (
          <p className="mt-3 rounded-xl bg-[#EAF4FF] p-3 text-sm text-[#424245]" data-testid="experiment-empty-state">
            No assignment recorded in this tab yet. Enable Statsig or AB Tasty, configure <code>hero_cta_v1</code> with <code>control</code> and <code>treatment</code>, then visit the store.
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(["control", "treatment"] as const).map((variant) => {
            const metrics = experiment[variant];
            return (
              <article key={variant} className="rounded-xl bg-[#F5F5F7] p-4" data-testid={`experiment-variant-${variant}`}>
                <h3 className="font-medium">{variant === "control" ? "Buy now" : "Discover the product"}</h3>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                  <p><strong>{metrics.exposures}</strong> assignment observed</p>
                  <p><strong>{metrics.conversions}</strong> purchase logged</p>
                  <p><strong>{(metrics.conversion_rate * 100).toFixed(1)}%</strong> preview rate</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
