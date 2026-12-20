import { useState } from "react";
import { ChevronDown, Play } from "lucide-react";
import { DEMO_SCRIPTS, applyDemoScript, type DemoScript } from "@/lib/demoScripts";
import PlatformIcon from "@/components/PlatformIcon";
import { Button } from "@/components/ui/button";

/**
 * Guided demo scripts: an accordion item beside Demo presets in the same
 * `demo-accordion` group (one open at a time). Presets only fill the form
 * (Activate saves), while a script start saves its stack immediately, presets
 * consent/ad-block state, reloads, and walks the presenter through coach steps
 * (DemoScriptCoach).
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
      setStartScriptError("Could not start the script: check the backend is running, then try again.");
    }
  };

  return (
    <details
      name="demo-accordion"
      className="group overflow-hidden rounded-2xl border border-[#DFD9F5] bg-[#F7F5FF]"
      data-testid="config-guided-scripts-section"
      aria-label="Guided demo scripts"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFB] text-[#6C2BD9] ring-1 ring-[#DDD3F7]"><Play className="size-3.5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold leading-tight">Guided demo scripts</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[#86868B]">Saves stack + consent, then coaches you.</p>
        </div>
        <span className="hidden font-mono text-[10px] text-[#86868B] sm:block">{DEMO_SCRIPTS.length} scripts</span>
        <ChevronDown className="size-4 shrink-0 text-[#86868B] transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-[#DFD9F5] px-4 pb-4 pt-3 sm:px-5" data-testid="demo-scripts">
        <div className="grid auto-rows-fr gap-2 sm:grid-cols-2">
          {DEMO_SCRIPTS.map((script) => (
            <article key={script.id} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-[#E7E1F7] bg-white p-2.5" data-testid={`demo-script-${script.id}`}>
              <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
                {script.platforms.map((s) => (
                  <span key={s.platform} className="flex size-6 items-center justify-center rounded-full bg-[#F5F5F7] ring-2 ring-white">
                    <PlatformIcon platform={s.platform} size={12} />
                  </span>
                ))}
              </span>
              <span className="w-full min-w-0">
                <span className="block text-[13px] font-semibold leading-tight" title={script.name}>{script.name}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-[#6E6E73]" title={script.blurb}>{script.blurb}</span>
              </span>
              <Button
                type="button"
                size="sm"
                className="mt-auto h-7 shrink-0 self-start rounded-full bg-[#6C2BD9] px-3 text-xs text-white hover:bg-[#5A1FB8]"
                disabled={startingScriptId === script.id}
                onClick={() => void startScript(script)}
                data-testid={`demo-script-start-${script.id}`}
              >
                <Play className="size-3.5" /> {startingScriptId === script.id ? "Starting…" : "Start"}
              </Button>
            </article>
          ))}
        </div>
        {startScriptError && (
          <p className="mt-2 text-xs font-medium text-[#B42318]" data-testid="demo-script-error" role="alert">{startScriptError}</p>
        )}
      </div>
    </details>
  );
}
