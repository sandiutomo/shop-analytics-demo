/**
 * Decoders for the encoded consent strings Google stamps on collect hits
 * (`gcs`, `gcd`, `gcu`/`gcut`, `npa`).
 *
 * Google does not publish a spec for these values. The formats below were
 * reverse-engineered from the current gtag.js builders (`wu()` for gcs,
 * `Au()` for gcd, `oU()`/`bV()` for gcu) and verified against live hits
 * captured from a real gtag.js load (default-denied, default-granted, and
 * single-signal update scenarios).
 */

export type TriState = "unset" | "denied" | "granted" | "other";

/** The four consent types encoded in gcd, in order (also the gcut ids). */
export const CONSENT_TYPE_ORDER = [
  { id: 1, signal: "ad_storage", label: "ad_storage" },
  { id: 2, signal: "analytics_storage", label: "analytics_storage" },
  { id: 3, signal: "ad_user_data", label: "ad_user_data" },
  { id: 4, signal: "ad_personalization", label: "ad_personalization" },
] as const;

export type EncodedConsentSignal = (typeof CONSENT_TYPE_ORDER)[number]["signal"];

/** Base64url alphabet gtag.js indexes into (`"[0-9a-zA-Z-_]..."[idx]`). */
export const GCD_CHARSET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";

/** gtag.js `zu()`: undefined→1, true→3, false→2, anything else→0. */
export function triStateName(code: number): TriState {
  switch (code) {
    case 1:
      return "unset";
    case 2:
      return "denied";
    case 3:
      return "granted";
    default:
      return "other";
  }
}

/** Inverse of `zu()` for building canonical state characters. */
export function triStateCode(state: TriState): number {
  switch (state) {
    case "unset":
      return 1;
    case "denied":
      return 2;
    case "granted":
      return 3;
    default:
      return 0;
  }
}

/** The gcd state character for a (declare, default, update) triple. */
export function gcdStateChar(declare: TriState, def: TriState, update: TriState): string {
  return GCD_CHARSET[(triStateCode(declare) << 4) | (triStateCode(def) << 2) | triStateCode(update)];
}

/* ------------------------------------------------------------------ gcs */

export interface GcsDigit {
  char: string;
  state: "granted" | "denied" | "unset" | "other";
  meaning: string;
}

export interface DecodedGcs {
  kind: "gcs";
  raw: string;
  /** Second character — hard-coded `1` by gtag.js (`"G1" + digit + digit`). */
  versionChar: string;
  adStorage: GcsDigit;
  analyticsStorage: GcsDigit;
}

function gcsDigit(char: string, signal: string): GcsDigit {
  switch (char) {
    case "1":
      return { char, state: "granted", meaning: `${signal} granted` };
    case "0":
      return { char, state: "denied", meaning: `${signal} denied` };
    case "-":
      return { char, state: "unset", meaning: `${signal} not explicitly set (implicit/unset only)` };
    default:
      return { char, state: "other", meaning: `unrecognized code for ${signal}` };
  }
}

export function decodeGcs(value: string): DecodedGcs | null {
  const raw = value.trim().toUpperCase();
  if (!/^G.{3}$/.test(raw)) return null;
  return {
    kind: "gcs",
    raw,
    versionChar: raw[1],
    adStorage: gcsDigit(raw[2], "ad_storage"),
    analyticsStorage: gcsDigit(raw[3], "analytics_storage"),
  };
}

/** Encode the gcs gtag.js would send for the given effective signal values. */
export function encodeGcs(adStorageGranted: boolean, analyticsStorageGranted: boolean): string {
  return `G1${adStorageGranted ? "1" : "0"}${analyticsStorageGranted ? "1" : "0"}`;
}

export type ConsentSignalValues = Record<EncodedConsentSignal, "granted" | "denied">;

/**
 * Encode the current gcd for a consent choice: update signals over the consent default.
 * Plain-gtag.js shape: prefix `1`, one `3<state>` pair per type (CONSENT_TYPE_ORDER),
 * trailer `5l1` when a consent default was set, else `1l1` (update-only, no default).
 * `defaults=null` means no consent default was ever set (update is the only input).
 */
export function encodeGcd(update: ConsentSignalValues, defaults: ConsentSignalValues | null): string {
  const pairs = CONSENT_TYPE_ORDER.map((t) => {
    const def: TriState = defaults ? defaults[t.signal] : "unset";
    return `3${gcdStateChar("unset", def, update[t.signal])}`;
  }).join("");
  return `1${pairs}${defaults ? "5" : "1"}l1`;
}

/** The gcs + gcd pair to show as a diagnostic on a consent-update dispatch. */
export function consentCodesForUpdate(
  update: ConsentSignalValues,
  defaults: ConsentSignalValues | null,
): { gcs: string; gcd: string } {
  return {
    gcs: encodeGcs(update.ad_storage === "granted", update.analytics_storage === "granted"),
    gcd: encodeGcd(update, defaults),
  };
}

export const GCS_EXAMPLES: { value: string; meaning: string }[] = [
  { value: "G111", meaning: "ad_storage granted · analytics_storage granted" },
  { value: "G110", meaning: "ad_storage granted · analytics_storage denied" },
  { value: "G101", meaning: "ad_storage denied · analytics_storage granted" },
  { value: "G100", meaning: "ad_storage denied · analytics_storage denied" },
  { value: "G1--", meaning: "neither signal explicitly set (implicit/unset only)" },
];

/* ------------------------------------------------------------------ gcd */

export interface GcdPair {
  signal: EncodedConsentSignal;
  typeId: number;
  /** Two characters for this type: delegated/implicit char + state char. */
  pair: string;
  delegatedChar: string;
  /** High part of char 1: 0 = no delegated type, 8 = other delegated type, 12–15 = delegated to a consent type. */
  delegatedBase: number;
  delegatedLabel: string;
  implicit: TriState;
  stateChar: string;
  declare: TriState;
  default: TriState;
  update: TriState;
  /** Effective state following gtag.js precedence: update > default > declare. */
  effective: TriState;
  summary: string;
}

export interface DecodedGcd {
  kind: "gcd";
  raw: string;
  prefixChar: string;
  types: GcdPair[];
  trailer: {
    flagsChar: string;
    /** Bit 3: Global Privacy Control signal present. Bit 2: a consent default/update was processed. Low 2 bits: allow_ad_personalization_signals (0 none · 1 unset · 2 true · 3 false). */
    gpc: boolean;
    consentDefaultActive: boolean;
    allowAdPersonalizationSignals: string;
    containerDefaultsChar: string;
    containerDefaults: { ad_storage: TriState; analytics_storage: TriState; ad_user_data: TriState };
    containerFlagsChar: string;
    usedContainerScopedDefaults: boolean;
    containerAdPersonalization: TriState;
  };
}

const DELEGATED_BASE_LABELS: Record<number, string> = {
  12: "delegated → ad_storage",
  13: "delegated → analytics_storage",
  14: "delegated → ad_user_data",
  15: "delegated → ad_personalization",
};

function pairSummary(def: TriState, update: TriState, declare: TriState): string {
  if (update === "granted") {
    if (def === "denied") return "denied by default → granted by update";
    if (def === "granted") return "granted by default, confirmed by update";
    return "granted by update (no default set)";
  }
  if (update === "denied") {
    if (def === "granted") return "granted by default → denied by update";
    if (def === "denied") return "denied by default, confirmed by update";
    return "denied by update (no default set)";
  }
  if (def === "granted") return "granted by default";
  if (def === "denied") return "denied by default";
  if (declare === "granted") return "granted by declare (no default/update)";
  if (declare === "denied") return "denied by declare (no default/update)";
  return "not set (no default, update, or declare)";
}

export function decodeGcd(value: string): DecodedGcd | null {
  const raw = value.trim();
  if (raw.length !== 12) return null;
  const idx = [...raw].map((c) => GCD_CHARSET.indexOf(c));
  if (idx.some((i) => i < 0)) return null;

  const types: GcdPair[] = CONSENT_TYPE_ORDER.map((t, i) => {
    const delegatedIdx = idx[1 + i * 2];
    const stateIdx = idx[2 + i * 2];
    const declare = triStateName((stateIdx >> 4) & 3);
    const def = triStateName((stateIdx >> 2) & 3);
    const update = triStateName(stateIdx & 3);
    const base = delegatedIdx >> 2;
    const delegatedLabel =
      base === 0 ? "no delegated type" : base === 8 ? "delegated to another type" : (DELEGATED_BASE_LABELS[base] ?? `unknown delegated code ${base}`);
    const effective: TriState = update !== "unset" && update !== "other" ? update : def !== "unset" && def !== "other" ? def : declare;
    return {
      signal: t.signal,
      typeId: t.id,
      pair: raw.slice(1 + i * 2, 3 + i * 2),
      delegatedChar: raw[1 + i * 2],
      delegatedBase: base,
      delegatedLabel,
      implicit: triStateName(delegatedIdx & 3),
      stateChar: raw[2 + i * 2],
      declare,
      default: def,
      update,
      effective,
      summary: pairSummary(def, update, declare),
    };
  });

  const flagsIdx = idx[9];
  const allowCode = flagsIdx & 3;
  const containerIdx = idx[10];
  const containerFlagsIdx = idx[11];
  return {
    kind: "gcd",
    raw,
    prefixChar: raw[0],
    types,
    trailer: {
      flagsChar: raw[9],
      gpc: (flagsIdx & 8) !== 0,
      consentDefaultActive: (flagsIdx & 4) !== 0,
      allowAdPersonalizationSignals:
        allowCode === 0 ? "none" : allowCode === 1 ? "unset" : allowCode === 2 ? "true" : "false",
      containerDefaultsChar: raw[10],
      containerDefaults: {
        ad_storage: triStateName((containerIdx >> 4) & 3),
        analytics_storage: triStateName((containerIdx >> 2) & 3),
        ad_user_data: triStateName(containerIdx & 3),
      },
      containerFlagsChar: raw[11],
      usedContainerScopedDefaults: (containerFlagsIdx & 4) !== 0,
      containerAdPersonalization: triStateName(containerFlagsIdx & 3),
    },
  };
}

/** Canonical gcd state letters (declare unset) with their meanings. */
export const GCD_STATE_LETTERS: { char: string; meaning: string }[] = (
  [
    ["unset", "unset", "unset", "nothing set for this type"],
    ["unset", "denied", "unset", "denied by consent default, never updated"],
    ["unset", "granted", "unset", "granted by consent default, never updated"],
    ["unset", "denied", "denied", "denied by default, confirmed by update"],
    ["unset", "denied", "granted", "denied by default → granted by update"],
    ["unset", "granted", "denied", "granted by default → denied by update"],
    ["unset", "granted", "granted", "granted by default, confirmed by update"],
  ] as const
).map(([declare, def, update, meaning]) => ({
  char: gcdStateChar(declare, def, update),
  meaning,
}));

export const GCD_EXAMPLES: { value: string; label: string }[] = [
  { value: "13p3p3p3p5l1", label: "All four denied by default (plain gtag.js — this demo's starting state)" },
  { value: "13r3r3r3r5l1", label: "Allow all: all four denied by default → granted by update (`r` ×4, gcs G111, gcu=1)" },
  { value: "13q3r3q3q5l1", label: "Analytics only: analytics granted by update (`r`), others confirmed denied (`q`) — gcs G101" },
  { value: "13t3t3t3t5l1", label: "All four granted by default" },
  { value: "13p3r3p3p5l1", label: "Analytics denied by default → granted by update (`r`)" },
  { value: "13t3u3t3t5l1", label: "Analytics granted by default → denied by update (`u`)" },
  { value: "11p1p1p1p5l1", label: "GTM-style `1p1p1p1p` — same denied-by-default state, char 1 = `1` instead of `3`" },
  { value: "13l3l3l3l1l1", label: "No consent default/update set at all (`l` pairs, trailer `1l1`)" },
];

/* ------------------------------------------------------- auto-detect glue */

export type DecodedConsentParam = DecodedGcs | DecodedGcd | { kind: "error"; message: string };

/** Extract and decode a `gcs` or `gcd` value pasted on its own or copied from a hit URL. */
export function decodeConsentParam(input: string): DecodedConsentParam {
  const trimmed = input.trim();
  if (!trimmed) return { kind: "error", message: "Paste a gcs or gcd value to decode it." };

  const fromUrl = (key: string): string | null => {
    const m = trimmed.match(new RegExp(`(?:^|[?&])${key}=([^&\\s]+)`));
    return m ? decodeURIComponent(m[1]) : null;
  };

  const gcdValue = fromUrl("gcd") ?? (/^[0-9a-zA-Z-_]{12}$/.test(trimmed) ? trimmed : null);
  if (gcdValue) {
    const decoded = decodeGcd(gcdValue);
    if (decoded) return decoded;
    return { kind: "error", message: `"${gcdValue}" is not a valid gcd (expected 12 base64url characters: 1 + 4 pairs + 3 trailer).` };
  }

  const gcsValue = fromUrl("gcs") ?? (/^G.{3}$/i.test(trimmed) ? trimmed : null);
  if (gcsValue) {
    const decoded = decodeGcs(gcsValue);
    if (decoded) return decoded;
    return { kind: "error", message: `"${gcsValue}" is not a valid gcs (expected G + version char + ad_storage digit + analytics_storage digit, e.g. G111).` };
  }

  return { kind: "error", message: "That doesn't look like a gcs (G111) or gcd (13p3p3p3p5l1) value. Paste the parameter value, or a full collect URL containing gcs=/gcd=." };
}

/** Example chips shown in the decoder (values only; labels live in the tables). */
export const DECODER_EXAMPLES: string[] = ["G111", "G100", ...GCD_EXAMPLES.map((e) => e.value)];

/** gcut type ids: 1 ad_storage · 2 analytics_storage · 3 ad_user_data · 4 ad_personalization. */
export const GCUT_TYPE_IDS = CONSENT_TYPE_ORDER.map((t) => `${t.id} = ${t.signal}`).join(" · ");
