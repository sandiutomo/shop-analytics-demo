import type { Consent } from "@/lib/types";

export type ConsentScenarioId = "eu" | "us-ca" | "global";
export type ConsentBannerVariant = "gdpr" | "ccpa" | "none";

export interface ConsentScenario {
  id: ConsentScenarioId;
  label: string;
  region: string;
  mode: "opt-in" | "opt-out" | "none";
  bannerVariant: ConsentBannerVariant;
  /** Consent treated as in effect before the visitor answers (Google defaults + SDK gating). */
  defaultConsent: Consent;
  /** Plain-language consequence for picker buttons, e.g. what runs before answering. */
  hint: string;
  blurb: string;
}

const ALL_GRANTED: Consent = { necessary: true, analytics: true, advertising: true, personalization: true };

export const CONSENT_SCENARIOS: ConsentScenario[] = [
  {
    id: "eu",
    label: "European Union",
    region: "EEA / UK",
    mode: "opt-in",
    bannerVariant: "gdpr",
    defaultConsent: { necessary: true, analytics: false, advertising: false, personalization: false },
    hint: "Nothing optional runs until you accept",
    blurb: "Nothing optional runs until the visitor accepts. Google Consent Mode defaults deny all optional signals.",
  },
  {
    id: "us-ca",
    label: "California",
    region: "US-CA · CCPA/CPRA",
    mode: "opt-out",
    bannerVariant: "ccpa",
    defaultConsent: { necessary: true, analytics: true, advertising: false, personalization: false },
    hint: "Analytics runs · ads wait for you",
    blurb: "Analytics runs by default. Sale/share for advertising stays off until allowed; a “Do not sell or share” choice is offered.",
  },
  {
    id: "global",
    label: "Rest of world",
    region: "No banner regime",
    mode: "none",
    bannerVariant: "none",
    defaultConsent: ALL_GRANTED,
    hint: "Everything runs · no banner",
    blurb: "No banner is shown and every purpose is treated as granted (until the visitor opens privacy choices manually).",
  },
];

export const DEFAULT_SCENARIO: ConsentScenario = CONSENT_SCENARIOS[0];

export function normalizeScenarioId(value: unknown): ConsentScenarioId {
  return value === "us-ca" || value === "global" ? value : "eu";
}

export function scenarioById(id: ConsentScenarioId): ConsentScenario {
  return CONSENT_SCENARIOS.find((s) => s.id === id) ?? DEFAULT_SCENARIO;
}

/** Days after which a saved choice expires and the banner re-prompts. 0 = never. */
export const CONSENT_EXPIRY_OPTIONS = [
  { days: 0, label: "Never expire" },
  { days: 30, label: "Re-prompt after 30 days" },
  { days: 7, label: "Re-prompt after 7 days" },
  { days: 1, label: "Re-prompt after 1 day (demo)" },
] as const;

export function isConsentExpired(savedAtIso: string | null, expiryDays: number, now = Date.now()): boolean {
  if (!expiryDays || !savedAtIso) return false;
  const savedAt = Date.parse(savedAtIso);
  if (Number.isNaN(savedAt)) return false;
  return now - savedAt > expiryDays * 24 * 60 * 60 * 1000;
}
