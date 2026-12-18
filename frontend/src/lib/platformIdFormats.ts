import type { Platform } from "@/lib/types";

/**
 * Non-blocking ID format hints for Config. These only ever *suggest* a shape:
 * they are deliberately disjoint from the hard-validated fields in Config
 * (Statsig client- prefix, Bing/AB Tasty/Piano numeric IDs, HTTPS script URLs,
 * Google Ads AW-…), which keep their existing blocking messages. A value that
 * fails here still activates; the hint just explains the vendor's usual format
 * so demo audiences see fewer mysterious red delivery lights.
 */
export interface IdFormatHint {
  pattern: RegExp;
  example: string;
}

const UUID: IdFormatHint = {
  pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  example: "01234567-89ab-cdef-0123-456789abcdef",
};

// Browser pixel IDs are 32-char hex; CAPI uses a UUID Connection ID.
const SPOTIFY_ID: IdFormatHint = {
  pattern: /^(?:[a-f0-9]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  example: "d0d9d414ee7043c990dae70d80c7694f",
};

export const PLATFORM_ID_FORMATS: Partial<Record<Platform, IdFormatHint>> = {
  ga4: { pattern: /^G-[A-Z0-9]+$/i, example: "G-XXXXXXXXXX" },
  gtm: { pattern: /^GTM-[A-Z0-9]+$/i, example: "GTM-XXXXXXX" },
  mixpanel: { pattern: /^[0-9a-f]{32}$/i, example: "0123456789abcdef0123456789abcdef" },
  amplitude: { pattern: /^[0-9a-f]{32}$/i, example: "0123456789abcdef0123456789abcdef" },
  posthog: { pattern: /^phc_[A-Za-z0-9]+$/, example: "phc_XXXXXXXXXXXX" },
  umami: UUID,
  fbpixel: { pattern: /^\d{8,}$/, example: "123456789012345" },
  tiktok: { pattern: /^[A-Z0-9]{8,}$/i, example: "C4XXXXXXXXXXXX" },
  matomo: { pattern: /^\d+$/, example: "1" },
  rybbit: { pattern: /^\d+$/, example: "123" },
  adobe: UUID,
  adobecja: UUID,
  adobejourneyoptimizer: UUID,
  fathom: { pattern: /^[A-Z0-9]{4,}$/i, example: "ABCDEFGH" },
  braze: UUID,
  segment: { pattern: /^[A-Za-z0-9]{16,}$/, example: "aBcD1234eFgH5678IjKlMnOp" },
  clarity: { pattern: /^[A-Za-z0-9]{8,}$/i, example: "abcd1234ef" },
  fullstory: { pattern: /^o-[A-Za-z0-9]+(-[A-Za-z0-9]+)?$/, example: "o-1ABC2D-na1" },
  contentsquare: { pattern: /^[A-Za-z0-9]{13}$/, example: "769238b6e1309" },
  heap: { pattern: /^\d+$/, example: "1234567890" },
  klaviyo: { pattern: /^[A-Za-z0-9]{6,}$/, example: "AbC123" },
  onesignal: UUID,
  piwikpro: UUID,
  tealium: { pattern: /^[^/\s]+\/[^/\s]+\/[^/\s]+$/, example: "acme/main/dev" },
  spotify: SPOTIFY_ID,
  spotify_conversions: SPOTIFY_ID,
  linkedin: { pattern: /^\d{4,}$/, example: "1234567" },
  snappixel: UUID,
  pinterest: { pattern: /^\d{10,}$/, example: "2612345678901" },
  reddit: { pattern: /^t2_[A-Za-z0-9]+$/, example: "t2_abc123def456" },
  countly: { pattern: /^[0-9a-f]{40}$/i, example: "0123456789abcdef0123456789abcdef01234567" },
};

/**
 * Returns the expected-format example when `value` is present but doesn't
 * match the platform's usual ID shape; null when valid, empty, or the
 * platform has no hint. Never blocks anything: display only.
 */
export function idFormatHint(platform: Platform, value: string): string | null {
  const format = PLATFORM_ID_FORMATS[platform];
  if (!format) return null;
  const trimmed = value.trim();
  if (!trimmed || format.pattern.test(trimmed)) return null;
  return format.example;
}
