import { replayOn, replaySample } from "@/lib/platformReplay";
import type { Platform, PlatformSetting } from "@/lib/types";

/**
 * Non-blocking stack conflicts. Config shows these as warnings next to the
 * Activate button — they never block saving, they explain double-firing /
 * overlap risks in a demo stack. Duplicate identify is intentionally not
 * flagged: sending the same user to many platforms is expected in this
 * sandbox demo.
 */
export interface PlatformConflict {
  id: string;
  severity: "warning";
  title: string;
  detail: string;
  suggestion: string;
  platforms: Platform[];
}

const TAG_MANAGERS: Platform[] = ["gtm", "adobelaunch", "tealium"];
const EXPERIMENTS: Platform[] = ["abtasty", "statsig", "launchdarkly", "optimizely", "adobetarget"];
// Tools that run their own session logic in this demo (own start triggers and
// inactivity timeouts): GA4/Matomo/Piwik PRO and the product-analytics SDKs,
// plus Countly (track_sessions) and Pug (session configured on init).
const SESSIONIZING: Platform[] = ["ga4", "matomo", "piwikpro", "mixpanel", "amplitude", "posthog", "heap", "countly", "pug"];

export interface ConflictOptions {
  /** Display-name resolver (Config passes PLATFORM_META short names). */
  label?: (platform: Platform) => string;
}

export function detectPlatformConflicts(
  settings: PlatformSetting[],
  opts: ConflictOptions = {},
): PlatformConflict[] {
  const label = opts.label ?? ((p: Platform) => p);
  const names = (ps: Platform[]) => ps.map(label).join(", ");
  const enabled = new Set(settings.map((s) => s.platform));
  const has = (...ps: Platform[]) => ps.every((p) => enabled.has(p));
  const conflicts: PlatformConflict[] = [];

  if (has("matomo", "piwikpro")) {
    conflicts.push({
      id: "paq-shared",
      severity: "warning",
      title: "Matomo + Piwik PRO share the _paq queue",
      detail: `${names(["matomo", "piwikpro"])} both own window._paq and track into the same queue — hits can land in the wrong tracker with the wrong site ID.`,
      suggestion: "Run only one of them per page (Config already turns the other off).",
      platforms: ["matomo", "piwikpro"],
    });
  }

  if (has("ga4", "gtm")) {
    conflicts.push({
      id: "ga4-gtm-double-pageview",
      severity: "warning",
      title: "GA4 + GTM can double-fire pageviews",
      detail: `${names(["ga4", "gtm"])} both send a GA4 page_view/config for the same property unless the container's GA4 tag is paused or the direct gtag config sets send_page_view: false.`,
      suggestion: "Keep one GA4 path: load GA4 only via GTM, or pause the GA4 tag inside the container.",
      platforms: ["ga4", "gtm"],
    });
  }

  const replaying = settings
    .filter((s) => replayOn(s) && replaySample(s) > 0)
    .map((s) => s.platform);
  if (replaying.length >= 3) {
    conflicts.push({
      id: "replay-overload",
      severity: "warning",
      title: `${replaying.length} session-replay tools recording at once`,
      detail: `${names(replaying)} each capture DOM/session data in the same browser — stacked payloads, masking-surface risk, and competing replay timelines.`,
      suggestion: "Keep replay on the primary tool and sample the rest at a low rate, or turn the extras off.",
      platforms: replaying,
    });
  }

  const sessionizers = SESSIONIZING.filter((p) => enabled.has(p));
  if (sessionizers.length >= 3) {
    conflicts.push({
      id: "session-definition-overload",
      severity: "warning",
      title: `${sessionizers.length} tools sessionize independently`,
      detail: `${names(sessionizers)} each start and expire sessions on their own triggers/timeouts (e.g. GA4's inactivity window, Countly's session timeout), so the same visit lands in different session counts and durations in every dashboard.`,
      suggestion: "Pick one tool's session definition as your reporting source of truth and use the others for event-level comparison only.",
      platforms: sessionizers,
    });
  }

  const experiments = EXPERIMENTS.filter((p) => enabled.has(p));
  if (experiments.length >= 2) {
    const unevaluated = experiments.filter(
      (p) => p !== "statsig" && p !== "abtasty" && !settings.find((s) => s.platform === p)?.simulated_mode,
    );
    const resolvers = experiments.filter((p) => !unevaluated.includes(p));
    const ldNote = unevaluated.length
      ? ` ${unevaluated.map(label).join(", ")} ${unevaluated.length === 1 ? "isn't" : "aren't"} evaluated by this demo (SDK init + track only), so only ${resolvers.map(label).join(", ")} resolve${resolvers.length === 1 ? "s" : ""} hero_cta_v1 here.`
      : "";
    conflicts.push({
      id: "dual-experiment",
      severity: "warning",
      title: "Experiment tools can disagree on assignment",
      detail: `${names(experiments)} can each bucket visitors independently (sticky per browser in this demo), so one tool can show “control” while another shows “treatment” for hero_cta_v1.${ldNote}`,
      suggestion: "Run one experiment provider per test, or keep the other tools' tests paused.",
      platforms: experiments,
    });
  }

  const managers = TAG_MANAGERS.filter((p) => enabled.has(p));
  if (managers.length >= 2) {
    conflicts.push({
      id: "multiple-tag-managers",
      severity: "warning",
      title: "Multiple tag managers on one page",
      detail: `${names(managers)} can each load the same downstream tags — duplicate pageviews/conversions and competing data-layer conventions.`,
      suggestion: "Pick one tag manager to load downstream pixels; keep the others for comparison only.",
      platforms: managers,
    });
  }

  return conflicts;
}
