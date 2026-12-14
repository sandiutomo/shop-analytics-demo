import type { Platform, PlatformSetting } from "@/lib/types";

/** Platforms with a session-replay feature and their default (replay-first tools default on). */
export const REPLAY_DEFAULT: Partial<Record<Platform, boolean>> = {
  clarity: true, fullstory: true, contentsquare: true, mixpanel: false, amplitude: false, posthog: false, matomo: false, heap: false,
};
export const REPLAY_HINT: Partial<Record<Platform, string>> = {
  clarity: "Replay is Clarity's core: an unsampled or off session calls clarity('stop'), which also stops its events.",
  fullstory: "_fs_capture_on_startup follows the per-session sample roll: when false Fullstory captures nothing, events included.",
  contentsquare: "Replay sampling is set in the Contentsquare project (_cs_s collection state 5/6/8 = replayed). Here, when replay is off or the session misses the sample roll, the demo pushes optout before the tag loads, so nothing is collected.",
  mixpanel: "Native: record_sessions_percent = sample rate.",
  amplitude: "Native: Session Replay plugin added with amplitude.add() and sampleRate = rate / 100; one pinned deviceId is passed to both SDK init and the plugin so replay matches events.",
  posthog: "Sampled per session here → disable_session_recording when not picked.",
  matomo: "Sampled per session here; needs the Heatmap & Session Recording plugin.",
  heap: "Heap's disableSessionReplay option turns replay off for sessions outside the selected sample.",
};
export const replayOn = (s: PlatformSetting) => s.session_replay ?? REPLAY_DEFAULT[s.platform] ?? false;
export const replaySample = (s: PlatformSetting) => s.replay_sample ?? 100;
/** Config slider stops: 0 means session replay off, the rest are predefined sample rates. */
export const REPLAY_STOPS = [0, 25, 50, 100] as const;
export function snapReplaySample(value: number): number {
  const v = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  return REPLAY_STOPS.reduce((best, stop) => (Math.abs(stop - v) <= Math.abs(best - v) ? stop : best), REPLAY_STOPS[0]);
}
/** Native sampling (SDK option) vs. per-session dice roll done here for SDKs without a client-side rate. */
export const NATIVE_SAMPLING: Partial<Record<Platform, boolean>> = { mixpanel: true, amplitude: true };
