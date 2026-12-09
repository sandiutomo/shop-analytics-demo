import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import {
  COACH_STORAGE_KEY,
  DOCK_PANEL_EVENT,
  DEMO_SCRIPTS,
  parseCoachState,
  type CoachState,
} from "@/lib/demoScripts";

/**
 * Presenter coach overlay for guided demo scripts (Insights → How to try it).
 * State lives in sessionStorage so the tour survives the full reload that
 * applying a script's config/consent preset requires. Each step may open +
 * pulse an EventDock panel and/or scroll a target into view.
 */
export default function DemoScriptCoach() {
  const [state, setState] = useState<CoachState | null>(() => {
    try {
      return parseCoachState(sessionStorage.getItem(COACH_STORAGE_KEY));
    } catch {
      return null;
    }
  });
  const script = state ? (DEMO_SCRIPTS.find((s) => s.id === state.scriptId) ?? null) : null;
  const step = script && state ? script.steps[state.stepIndex] : undefined;

  useEffect(() => {
    if (!script || !state || !step) return;
    try {
      sessionStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(state));
    } catch {
      return;
    }
    const fire = () => {
      if (step.dockPanel) {
        window.dispatchEvent(new CustomEvent(DOCK_PANEL_EVENT, { detail: { panel: step.dockPanel } }));
      }
      if (step.scrollTestId) {
        document
          .querySelector(`[data-testid="${step.scrollTestId}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    // Fire twice: the dock listener may register just after a navigation reload.
    const timers = [window.setTimeout(fire, 450), window.setTimeout(fire, 1200)];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [script, state, step]);

  if (!script || !state || !step) return null;
  const isLast = state.stepIndex >= script.steps.length - 1;
  const end = () => {
    try {
      sessionStorage.removeItem(COACH_STORAGE_KEY);
    } catch {
      /* storage unavailable — tour state is only in this tab anyway */
    }
    setState(null);
  };

  return (
    <aside
      aria-label={`Demo script: ${script.name}`}
      className="fixed right-3 top-20 z-[60] w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl bg-[#1D1D1F] p-4 text-white shadow-[0_24px_80px_-12px_rgba(0,0,0,0.55)] sm:right-5"
      data-testid="demo-coach"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-[#7ED492]" data-testid="demo-coach-step">
          Demo script · {script.name} · Step {state.stepIndex + 1} of {script.steps.length}
        </p>
        <button
          type="button"
          onClick={end}
          aria-label="End demo script"
          className="-mr-1 -mt-1 rounded-md p-1 text-[#98989D] transition-colors hover:bg-white/10 hover:text-white"
          data-testid="demo-coach-end"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
        <div
          className="h-full rounded-full bg-[#2997FF] transition-all duration-300"
          style={{ width: `${((state.stepIndex + 1) / script.steps.length) * 100}%` }}
        />
      </div>
      <h3 className="mt-3 text-sm font-semibold" data-testid="demo-coach-title">{step.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-[#D1D1D6]" data-testid="demo-coach-body">{step.body}</p>
      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          disabled={state.stepIndex === 0}
          onClick={() => setState({ ...state, stepIndex: state.stepIndex - 1 })}
          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-[#D1D1D6] transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          data-testid="demo-coach-back"
        >
          <ArrowLeft className="size-3.5" /> Back
        </button>
        <button
          type="button"
          onClick={() => (isLast ? end() : setState({ ...state, stepIndex: state.stepIndex + 1 }))}
          className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#0077ED]"
          data-testid="demo-coach-next"
        >
          {isLast ? (
            <>
              Finish <Check className="size-3.5" />
            </>
          ) : (
            <>
              Next <ArrowRight className="size-3.5" />
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
