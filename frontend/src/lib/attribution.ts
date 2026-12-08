export const UTM_FIELDS = [
  { key: "utm_source", label: "Source" },
  { key: "utm_medium", label: "Medium" },
  { key: "utm_campaign", label: "Campaign" },
  { key: "utm_term", label: "Term" },
  { key: "utm_content", label: "Content" },
] as const;

export type UtmKey = (typeof UTM_FIELDS)[number]["key"];
export type AttributionTouch = Partial<Record<UtmKey, string>>;

export interface AttributionState {
  firstTouch: AttributionTouch | null;
  lastTouch: AttributionTouch | null;
}

export const EMPTY_ATTRIBUTION: AttributionState = { firstTouch: null, lastTouch: null };

export function normalizeAttributionTouch(input: AttributionTouch): AttributionTouch | null {
  const touch: AttributionTouch = {};
  for (const { key } of UTM_FIELDS) {
    const value = input[key]?.trim();
    if (value) touch[key] = value;
  }
  return Object.keys(touch).length ? touch : null;
}

export function parseUtmParams(params: URLSearchParams): AttributionTouch | null {
  const values: AttributionTouch = {};
  for (const { key } of UTM_FIELDS) {
    const value = params.get(key);
    if (value) values[key] = value;
  }
  return normalizeAttributionTouch(values);
}

export function recordAttributionTouch(state: AttributionState, touch: AttributionTouch): AttributionState {
  return {
    firstTouch: state.firstTouch ?? touch,
    lastTouch: touch,
  };
}

export function attributionEventParams(state: AttributionState): Record<string, string> {
  const params: Record<string, string> = {};
  for (const { key } of UTM_FIELDS) {
    const firstValue = state.firstTouch?.[key];
    const lastValue = state.lastTouch?.[key];
    if (lastValue) {
      params[key] = lastValue;
      params[`last_touch_${key}`] = lastValue;
    }
    if (firstValue) params[`first_touch_${key}`] = firstValue;
  }
  return params;
}

export function formatAttributionTouch(touch: AttributionTouch | null): string {
  if (!touch) return "No campaign captured";
  return UTM_FIELDS
    .map(({ key, label }) => touch[key] && `${label}: ${touch[key]}`)
    .filter((value): value is string => Boolean(value))
    .join(" · ");
}
