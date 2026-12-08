import type { Consent, ConsentPurpose } from "@/lib/types";

export const CONSENT_PURPOSES: { key: ConsentPurpose; label: string; description: string }[] = [
  { key: "analytics", label: "Analytics", description: "Measure how visitors use the store." },
  { key: "advertising", label: "Advertising", description: "Measure and deliver advertising." },
  { key: "personalization", label: "Personalization", description: "Personalize marketing and visitor experiences." },
];

export const DEFAULT_CONSENT: Consent = {
  necessary: true,
  analytics: false,
  advertising: false,
  personalization: false,
};

export const TCF_PURPOSES = [
  { id: 1, label: "Store or access information on a device" },
  { id: 2, label: "Select basic ads" },
  { id: 3, label: "Create profiles for personalized ads" },
  { id: 4, label: "Select personalized ads" },
  { id: 7, label: "Measure advertising performance" },
  { id: 9, label: "Understand audiences through statistics" },
] as const;

export type TcfPurposeId = (typeof TCF_PURPOSES)[number]["id"];
export type TcfPurposeConsents = Partial<Record<TcfPurposeId, boolean>>;
export type ConsentSource = "banner" | "playground" | "tcf-v2.2-demo" | "tcf-v2.2-cmp";

export interface TcfApiData {
  gdprApplies?: boolean | null;
  eventStatus?: string;
  listenerId?: number;
  purpose?: { consents?: Record<number, boolean> };
}

export type GoogleConsentValue = "granted" | "denied";

export interface GoogleConsentSignals {
  analytics_storage: GoogleConsentValue;
  ad_storage: GoogleConsentValue;
  ad_user_data: GoogleConsentValue;
  ad_personalization: GoogleConsentValue;
  personalization_storage: GoogleConsentValue;
  functionality_storage: "granted";
  security_storage: "granted";
}

export type TcfApi = (
  command: "addEventListener" | "removeEventListener",
  version: 2,
  callback: (data: TcfApiData, success: boolean) => void,
  listenerId?: number,
) => void;

declare global {
  interface Window {
    __tcfapi?: TcfApi;
  }
}

export function normalizeConsent(value: unknown): Consent | null {
  if (!value || typeof value !== "object") return null;
  const saved = value as Record<string, unknown>;
  if (typeof saved.analytics !== "boolean") return null;

  if (typeof saved.advertising === "boolean" && typeof saved.personalization === "boolean") {
    return {
      necessary: true,
      analytics: saved.analytics,
      advertising: saved.advertising,
      personalization: saved.personalization,
    };
  }

  if (typeof saved.marketing === "boolean") {
    return {
      necessary: true,
      analytics: saved.analytics,
      advertising: saved.marketing,
      personalization: saved.marketing,
    };
  }
  return null;
}

export function consentEquals(left: Consent | null, right: Consent): boolean {
  return !!left &&
    left.analytics === right.analytics &&
    left.advertising === right.advertising &&
    left.personalization === right.personalization;
}

export function purposeDecision(required: ConsentPurpose[], consent: Consent | null): boolean | null {
  if (!consent) return null;
  return required.every((purpose) => consent[purpose]);
}

export function googleConsentSignals(consent: Consent | null): GoogleConsentSignals {
  const value = (granted: boolean | undefined): GoogleConsentValue => granted ? "granted" : "denied";
  return {
    analytics_storage: value(consent?.analytics),
    ad_storage: value(consent?.advertising),
    ad_user_data: value(consent?.advertising),
    ad_personalization: value(consent?.personalization),
    personalization_storage: value(consent?.personalization),
    functionality_storage: "granted",
    security_storage: "granted",
  };
}

export function consentToTcfPurposes(consent: Consent | null): TcfPurposeConsents {
  return {
    1: consent?.advertising ?? false,
    2: consent?.advertising ?? false,
    3: consent?.personalization ?? false,
    4: consent?.personalization ?? false,
    7: consent?.advertising ?? false,
    9: consent?.analytics ?? false,
  };
}

export function consentFromTcfPurposes(purposes: TcfPurposeConsents): Consent {
  return {
    necessary: true,
    analytics: purposes[9] ?? false,
    advertising: Boolean(purposes[1] && purposes[2] && purposes[7]),
    personalization: Boolean(purposes[3] && purposes[4]),
  };
}

export function consentFromTcfData(data: TcfApiData): Consent {
  const purposes: TcfPurposeConsents = {};
  for (const { id } of TCF_PURPOSES) purposes[id] = data.purpose?.consents?.[id] ?? false;
  return consentFromTcfPurposes(purposes);
}
