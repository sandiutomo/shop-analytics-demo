import { useState } from "react";
import { Play } from "lucide-react";
import { DEMO_SCRIPTS, applyDemoScript, type DemoScript } from "@/lib/demoScripts";
import PlatformIcon from "@/components/PlatformIcon";
import { Button } from "@/components/ui/button";

/**
 * Guided demo scripts — its own panel beside Demo presets:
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
    <section className="flex h-full flex-col rounded-2xl border border-[#DFD9F5] bg-[#F7F5FF] p-4 sm:p-5" data-testid="config-guided-scripts-section" aria-label="Guided demo scripts">
      <div className="flex flex-1 flex-col" data-testid="demo-scripts">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFB] text-[#6C2BD9] ring-1 ring-[#DDD3F7]"><Play className="size-3.5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold leading-tight">Guided demo scripts</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#86868B]">Saves stack + consent, then coaches you.</p>
          </div>
        </div>
        <div className="mt-3 grid flex-1 auto-rows-fr gap-2">
          {DEMO_SCRIPTS.map((script) => (
            <article key={script.id} className="flex flex-col gap-1.5 rounded-xl border border-[#E7E1F7] bg-white p-2.5" data-testid={`demo-script-${script.id}`}>
              <div className="flex w-full items-center gap-2.5">
                <div className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
                  {script.platforms.map((s) => (
                    <span key={s.platform} className="flex size-6 items-center justify-center rounded-full bg-[#F5F5F7] ring-2 ring-white">
                      <PlatformIcon platform={s.platform} size={12} />
                    </span>
                  ))}
                </div>
                <p className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight" title={script.name}>{script.name}</p>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0 rounded-full bg-[#6C2BD9] px-3 text-xs text-white hover:bg-[#5A1FB8]"
                  disabled={startingScriptId === script.id}
                  onClick={() => void startScript(script)}
                  data-testid={`demo-script-start-${script.id}`}
                >
                  <Play className="size-3.5" /> {startingScriptId === script.id ? "Starting…" : "Start"}
                </Button>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] leading-snug text-[#6E6E73]" title={script.blurb}>{script.blurb}</p>
              </div>
            </article>
          ))}
        </div>
        {startScriptError && (
          <p className="mt-2 text-xs font-medium text-[#B42318]" data-testid="demo-script-error" role="alert">{startScriptError}</p>
        )}
      </div>
    </section>
  );
}
