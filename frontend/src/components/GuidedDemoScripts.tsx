import { useState } from "react";
import { Play } from "lucide-react";
import { DEMO_SCRIPTS, applyDemoScript, type DemoScript } from "@/lib/demoScripts";
import PlatformIcon from "@/components/PlatformIcon";
import { Button } from "@/components/ui/button";

/**
 * Guided demo scripts — its own section on Config, separate from Demo presets:
 * presets only fill the form (Activate saves), while a script start saves its
 * stack immediately, presets consent/ad-block state, reloads, and walks the
 * presenter through coach steps (DemoScriptCoach).
 */
export default function GuidedDemoScripts() {
  const [startingScriptId, setStartingScriptId] = useState<string | null>(null);
  const [startScriptError, setStartScriptError] = useState<string | null>(null);

  const startScript = async (script: DemoScript) => {
    setStartingScriptId(script.id);
    setStartScriptError(null);
    try {
      await applyDemoScript(script);
    } catch {
      setStartingScriptId(null);
      setStartScriptError("Could not start the script — check the backend is running, then try again.");
    }
  };

  return (
    <section className="rounded-2xl border border-[#BFD9F5] bg-white p-4 shadow-sm sm:p-5" data-testid="config-guided-scripts-section" aria-label="Guided demo scripts">
      <div data-testid="demo-scripts">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[#004A8F]">
          <Play className="size-4" /> Guided demo scripts
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#33506E]">
          One click presets the stack, consent, and ad-block state, then walks you through what to look for. Starting a script replaces the active config.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {DEMO_SCRIPTS.map((script) => (
            <article key={script.id} className="flex flex-col rounded-xl bg-[#EAF4FF] p-3 ring-1 ring-[#BFD9F5]" data-testid={`demo-script-${script.id}`}>
              <div className="flex items-center -space-x-1" aria-hidden="true">
                {script.platforms.map((s) => (
                  <span key={s.platform} className="flex size-6 items-center justify-center rounded-full bg-white ring-2 ring-[#EAF4FF]">
                    <PlatformIcon platform={s.platform} size={12} />
                  </span>
                ))}
              </div>
              <p className="mt-2 text-sm font-bold text-[#1D1D1F]">{script.name}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">{script.blurb}</p>
              <p className="mt-2 text-xs leading-relaxed text-[#424245]"><strong>Watch for:</strong> {script.outcome}</p>
              <Button
                type="button"
                size="sm"
                className="mt-3 self-start rounded-full bg-[#0071E3] text-white hover:bg-[#0077ED]"
                disabled={startingScriptId === script.id}
                onClick={() => void startScript(script)}
                data-testid={`demo-script-start-${script.id}`}
              >
                <Play className="size-3.5" /> {startingScriptId === script.id ? "Starting…" : "Start script"}
              </Button>
            </article>
          ))}
        </div>
        {startScriptError && (
          <p className="mt-3 text-xs font-medium text-[#B42318]" data-testid="demo-script-error" role="alert">{startScriptError}</p>
        )}
      </div>
    </section>
  );
}
