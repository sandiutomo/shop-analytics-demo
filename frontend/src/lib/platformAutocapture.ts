import type { Platform, PlatformSetting } from "@/lib/types";

/**
 * Platforms whose browser SDK captures interaction events automatically, with
 * per-event-type switches instead of one all-or-nothing autocapture flag.
 * Option keys are the SDK's own config keys, verified against each bundle:
 *  - Mixpanel 2.x `init({ autocapture: { pageview, click, ... } })` object
 *    (docs.mixpanel.com capture-events/autocapture; bundle defaults object).
 *  - Amplitude Browser SDK 2 `init({ autocapture: { elementInteractions,
 *    pageViews, sessions, formInteractions, fileDownloads, attribution } })`
 *    (2.11.1 bundle: the object also becomes `defaultTracking`, so explicit
 *    false values are required to keep features off).
 *  - PostHog init options `autocapture` (element clicks/changes),
 *    `rageclick`, and `capture_dead_clicks` (separate top-level switches).
 *  - Heap v5 `heap.load(id, { disablePageviewAutocapture,
 *    disableInteractionEvents: ["click" | "change" | "submit", ...] })`
 *    (bundle: Od() gates the change/submit/click listeners).
 * Anything not listed has no documented per-type client switch, so Config
 * hides the controls.
 *
 * Defaults: every autocapture type OFF (Mixpanel/Amplitude/PostHog/Heap).
 * Contentsquare, Microsoft Clarity and Fullstory capture interactions by
 * design (session replay) and expose no per-type client switch, so they
 * have no autocapture controls here.
 */
export interface AutocaptureOptionDef {
  /** SDK config key (or this demo's key for PostHog's top-level switches). */
  key: string;
  label: string;
  /** Automatic event name(s) shown next to the toggle. */
  event: string;
  defaultOn: boolean;
}

export const AUTOCAPTURE_OPTIONS: Partial<Record<Platform, AutocaptureOptionDef[]>> = {
  mixpanel: [
    { key: "pageview", label: "Page views", event: "$mp_web_page_view", defaultOn: false },
    { key: "click", label: "Element clicks", event: "$mp_click", defaultOn: false },
    { key: "input", label: "Input changes", event: "$mp_input_change", defaultOn: false },
    { key: "rage_click", label: "Rage clicks", event: "$mp_rage_click", defaultOn: false },
    { key: "dead_click", label: "Dead clicks", event: "$mp_dead_click", defaultOn: false },
    { key: "scroll", label: "Scrolls", event: "$mp_scroll", defaultOn: false },
    { key: "submit", label: "Form submits", event: "$mp_submit", defaultOn: false },
    { key: "page_leave", label: "Page leaves", event: "$mp_page_leave", defaultOn: false },
  ],
  amplitude: [
    { key: "elementInteractions", label: "Element interactions", event: "[Amplitude] Element Clicked / Changed", defaultOn: false },
    { key: "pageViews", label: "Page views", event: "[Amplitude] Page Viewed", defaultOn: false },
    { key: "sessions", label: "Sessions", event: "[Amplitude] Session Start / End", defaultOn: false },
    { key: "formInteractions", label: "Form interactions", event: "[Amplitude] Form Interaction", defaultOn: false },
    { key: "fileDownloads", label: "File downloads", event: "[Amplitude] File Downloaded", defaultOn: false },
    { key: "attribution", label: "Attribution", event: "campaign params on page views", defaultOn: false },
  ],
  posthog: [
    { key: "autocapture", label: "Element clicks & changes", event: "$autocapture", defaultOn: false },
    { key: "rageclick", label: "Rage clicks", event: "$rageclick", defaultOn: false },
    { key: "capture_dead_clicks", label: "Dead clicks", event: "dead-click autocapture", defaultOn: false },
  ],
  heap: [
    { key: "pageview", label: "Page views", event: "pageview autocapture", defaultOn: false },
    { key: "click", label: "Element clicks", event: "click autocapture", defaultOn: false },
    { key: "change", label: "Input changes", event: "change autocapture", defaultOn: false },
    { key: "submit", label: "Form submits", event: "submit autocapture", defaultOn: false },
  ],
  umami: [
    { key: "auto_track_off", label: "Disable auto track", event: "data-auto-track=\"false\"", defaultOn: true },
    { key: "auto_pageview_off", label: "Disable auto pageview", event: "data-auto-pageview=\"false\"", defaultOn: true },
  ],
};

export const autocaptureSupported = (platform: Platform): boolean => platform in AUTOCAPTURE_OPTIONS;

export const autocaptureDefs = (platform: Platform): AutocaptureOptionDef[] =>
  AUTOCAPTURE_OPTIONS[platform] ?? [];

/** Saved per-type value wins; null/undefined falls back to that type's default. */
export function autocaptureEnabled(setting: PlatformSetting, key: string): boolean {
  const def = autocaptureDefs(setting.platform).find((option) => option.key === key);
  return setting.autocapture_options?.[key] ?? def?.defaultOn ?? false;
}

/** Every supported type resolved to on/off for this setting. */
export function autocaptureValues(setting: PlatformSetting): Record<string, boolean> {
  return Object.fromEntries(
    autocaptureDefs(setting.platform).map((option) => [option.key, autocaptureEnabled(setting, option.key)]),
  );
}

/** Mixpanel `autocapture` init value: false when everything is off, else the docs object form. */
export function mixpanelAutocaptureValue(setting: PlatformSetting): boolean | Record<string, unknown> {
  const values = autocaptureValues(setting);
  if (!Object.values(values).some(Boolean)) return false;
  return {
    pageview: values.pageview ? "full-url" : false,
    click: values.click,
    input: values.input,
    rage_click: values.rage_click,
    dead_click: values.dead_click,
    scroll: values.scroll,
    submit: values.submit,
    page_leave: values.page_leave,
  };
}

/** Amplitude `autocapture` init value: false when everything is off, else the object form. */
export function amplitudeAutocaptureValue(setting: PlatformSetting): boolean | Record<string, boolean> {
  const values = autocaptureValues(setting);
  if (!Object.values(values).some(Boolean)) return false;
  return {
    elementInteractions: values.elementInteractions,
    pageViews: values.pageViews,
    sessions: values.sessions,
    formInteractions: values.formInteractions,
    fileDownloads: values.fileDownloads,
    attribution: values.attribution,
  };
}

/** Heap `heap.load` additions: pageview switch + interaction kinds to disable. */
export function heapAutocaptureConfig(setting: PlatformSetting): {
  disablePageviewAutocapture: boolean;
  disableInteractionEvents: string[];
} {
  const values = autocaptureValues(setting);
  return {
    disablePageviewAutocapture: !values.pageview,
    disableInteractionEvents: [
      ...(values.click ? [] : ["click"]),
      ...(values.change ? [] : ["change"]),
      ...(values.submit ? [] : ["submit"]),
    ],
  };
}
