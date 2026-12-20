import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { apiGet } from "@/lib/api";
import { dispatchAll, initAnalytics, kvToObject, recordingPlatforms, resolveAbtastyVariant, resolveStatsigVariant, simulateExperimentVariant, simulatedAllocation, simulatedOn, swappedVisitorId, setStatusListener, updateConsent, DEFAULT_GOOGLE_TAG_GATEWAY_URL, EXPERIMENT_KEYS, PLATFORM_ORDER, type ExperimentKey, type ExperimentVariant } from "@/lib/analytics";
import { onAutoHit, setBlockedPlatforms } from "@/lib/netmon";
import { isConsentExpired, normalizeScenarioId, scenarioById, type ConsentScenarioId } from "@/lib/consentScenarios";
import { CURRENCY } from "@/lib/products";
import { consentEquals, consentFromTcfData, normalizeConsent, purposeDecision } from "@/lib/consent";
import { EXPERIMENT_PURPOSES } from "@/lib/platformConsent";
import type { UserDataObject } from "@/lib/userData";
import { effectiveMatchData } from "@/lib/presets";
import { attributionEventParams, EMPTY_ATTRIBUTION, parseUtmParams, recordAttributionTouch } from "@/lib/attribution";
import type { AnalyticsConfig, AutoHit, CartLine, Consent, Dispatch, DummyProduct, LoggedEvent, Platform } from "@/lib/types";
import type { AttributionState, AttributionTouch } from "@/lib/attribution";
import type { ConsentSource, TcfApiData } from "@/lib/consent";

export const CONFIG_KEY = ["config"] as const;
const EVENTS_KEY = "aura.events.v3";
const CART_KEY = "aura.cart.idr";
const CONSENT_KEY = "aura.consent.v1"; // per browser, like a real cookie banner
const ATTRIBUTION_KEY = "aura.attribution.v1";
const IDENTIFY_MARK = "aura.identify.mark";
const BLOCKED_KEY = "aura.adblock.sim";
const VISITOR_ID_KEY = "sdc.visitor.id";
const EXPERIMENT_ASSIGNED_KEY = "aura.experiment.assigned.v1"; // simulated assignment time (badge provenance popover)
const HERO_EXPERIMENT: ExperimentKey = EXPERIMENT_KEYS[0];
const SCENARIO_KEY = "aura.consent.scenario.v1";
const EXPIRY_KEY = "aura.consent.expiryDays.v1";

/** Saved choice + savedAt; expired choices are cleared so the banner re-prompts. */
function loadSavedConsent(): Consent | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const expiryDays = Number(localStorage.getItem(EXPIRY_KEY) ?? 0) || 0;
    if (isConsentExpired(typeof parsed.savedAt === "string" ? parsed.savedAt : null, expiryDays)) {
      localStorage.removeItem(CONSENT_KEY);
      return null;
    }
    return normalizeConsent(parsed);
  } catch {
    return null;
  }
}

/** First-seen assignment time for this simulated visitor + experiment (sticky with the
 *  visitor ID; a swapped visitor ID starts a new assignment). Real providers assign
 *  server-side → null. Storage is a map keyed `<experiment>:<visitorId>`; the legacy
 *  single `{key, at}` shape (hero only) is migrated on read. */
function simulatedAssignedAt(experimentKey: ExperimentKey, visitorId: string): string | null {
  const storageKey = `${experimentKey}:${visitorId}`;
  try {
    const raw = localStorage.getItem(EXPERIMENT_ASSIGNED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const map: Record<string, string> = {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (typeof record.key === "string" && typeof record.at === "string") {
        map[record.key] = record.at;
      } else {
        for (const [k, v] of Object.entries(record)) if (typeof v === "string") map[k] = v;
      }
    }
    const existing = map[storageKey];
    if (existing) return existing;
    const at = new Date().toISOString();
    map[storageKey] = at;
    localStorage.setItem(EXPERIMENT_ASSIGNED_KEY, JSON.stringify(map));
    return at;
  } catch {
    return null;
  }
}

function getOrCreateId(storage: Storage, key: string): string {
  try {
    const saved = storage.getItem(key);
    if (saved) return saved;
    const id = crypto.randomUUID();
    storage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function load<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

// statuses that were still in flight when the page unloaded can never resolve now
const KNOWN_PLATFORMS = new Set(PLATFORM_ORDER);
function settleStale(events: LoggedEvent[]): LoggedEvent[] {
  return events.map((e) => ({
    ...e,
    dispatches: e.dispatches
      .filter((d) => KNOWN_PLATFORMS.has(d.platform))
      .map((d) =>
        d.status === "pending"
          ? { ...d, status: "not_seen" as const, note: "Page reloaded before a request was observed." }
          : d.status === "held"
            ? { ...d, status: "dropped" as const, note: "Page reloaded before consent was given." }
            : d,
      ),
  }));
}

function loadAttribution(): AttributionState {
  const saved = load(sessionStorage, ATTRIBUTION_KEY, EMPTY_ATTRIBUTION);
  const incoming = parseUtmParams(new URLSearchParams(window.location.search));
  return incoming ? recordAttributionTouch(saved, incoming) : saved;
}

export function toItem(p: DummyProduct, quantity = 1, index?: number) {
  return {
    item_id: String(p.id),
    item_name: p.title,
    item_brand: p.brand ?? "Generic",
    item_category: p.category,
    price: p.price,
    quantity,
    ...(index !== undefined ? { index } : {}),
  };
}

export type ExperimentProvider = "Statsig" | "AB Tasty" | "Adobe Target" | "LaunchDarkly" | "Optimizely";

export interface ExperimentAssignment {
  key: ExperimentKey;
  variant: ExperimentVariant;
  provider: ExperimentProvider;
  simulated: boolean;
  allocation: number;
  assignedAt: string | null;
}

interface ShopCtx {
  config: AnalyticsConfig | undefined;
  configLoading: boolean;
  events: LoggedEvent[];
  track: (name: string, params: Record<string, unknown>, eventId?: string, userData?: UserDataObject) => void;
  visitorId: string;
  /** Active assignments by experiment key (hero + free-Express threshold). */
  experiments: Partial<Record<ExperimentKey, ExperimentAssignment>>;
  /** Hero aliases: the promo banner reads these; keep in sync with experiments.hero_cta_v1. */
  experimentVariant: ExperimentVariant | null;
  experimentProvider: ExperimentProvider | null;
  experimentSimulated: boolean;
  experimentAllocation: number;
  experimentAssignedAt: string | null;
  swapExperimentVariant: () => void;
  experimentReady: boolean;
  clearEvents: () => void;
  cart: CartLine[];
  setCartLine: (product: DummyProduct, quantity: number) => void;
  clearCart: () => void;
  dockOpen: boolean;
  setDockOpen: (v: boolean) => void;
  consent: Consent | null;
  setConsent: (c: Consent, source?: ConsentSource) => void;
  attribution: AttributionState;
  recordAttribution: (touch: AttributionTouch) => void;
  clearAttribution: () => void;
  consentOpen: boolean;
  setConsentOpen: (v: boolean) => void;
  blocked: Platform[];
  toggleBlocked: (p: Platform) => void;
  recording: Platform[];
  autoHits: AutoHit[];
  clearAutoHits: () => void;
  consentScenario: ConsentScenarioId;
  setConsentScenario: (id: ConsentScenarioId) => void;
  consentExpiryDays: number;
  setConsentExpiryDays: (days: number) => void;
  expireConsentNow: () => void;
}

const Ctx = createContext<ShopCtx | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { data: config, isLoading: configLoading } = useQuery({
    queryKey: CONFIG_KEY,
    queryFn: () => apiGet<AnalyticsConfig>("/config"),
  });
  const [visitorId] = useState(() => getOrCreateId(localStorage, VISITOR_ID_KEY));
  const [experiments, setExperiments] = useState<Partial<Record<ExperimentKey, ExperimentAssignment>>>({});
  const [experimentLoading, setExperimentLoading] = useState(false);
  const [events, setEvents] = useState<LoggedEvent[]>(() => settleStale(load(sessionStorage, EVENTS_KEY, [])));
  const [cart, setCart] = useState<CartLine[]>(() => load(sessionStorage, CART_KEY, []));
  const [dockOpen, setDockOpen] = useState(() => pathname !== "/");
  const [consent, setConsentState] = useState<Consent | null>(loadSavedConsent);
  const [autoHits, setAutoHits] = useState<AutoHit[]>([]);
  const [consentScenario, setConsentScenarioState] = useState<ConsentScenarioId>(() => normalizeScenarioId(localStorage.getItem(SCENARIO_KEY)));
  const [consentExpiryDays, setConsentExpiryDaysState] = useState<number>(() => Number(localStorage.getItem(EXPIRY_KEY) ?? 0) || 0);
  const [attribution, setAttribution] = useState<AttributionState>(loadAttribution);
  const [consentOpen, setConsentOpen] = useState(false);
  const [recording, setRecording] = useState<Platform[]>([]);
  const statsigSetting = config?.platforms.find((setting) => setting.platform === "statsig");
  const abtastySetting = config?.platforms.find((setting) => setting.platform === "abtasty");
  const adobetargetSetting = config?.platforms.find((setting) => setting.platform === "adobetarget");
  const launchdarklySetting = config?.platforms.find((setting) => setting.platform === "launchdarkly");
  const optimizelySetting = config?.platforms.find((setting) => setting.platform === "optimizely");
  const experimentConsentAllowed = !config?.require_consent || purposeDecision(EXPERIMENT_PURPOSES, consent) === true;
  const heroAssignment = experiments[HERO_EXPERIMENT] ?? null;
  const experimentVariant = heroAssignment?.variant ?? null;
  const experimentProvider = heroAssignment?.provider ?? null;
  const experimentSimulated = heroAssignment?.simulated ?? false;
  const experimentAllocation = heroAssignment?.allocation ?? 50;
  const experimentAssignedAt = heroAssignment?.assignedAt ?? null;
  const experimentReady = !experimentLoading;
  const [blocked, setBlocked] = useState<Platform[]>(() => {
    const list = load<Platform[]>(localStorage, BLOCKED_KEY, []);
    setBlockedPlatforms(list); // apply before any SDK boots
    return list;
  });
  const toggleBlocked = useCallback((p: Platform) => {
    setBlocked((prev) => {
      const next = prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p];
      setBlockedPlatforms(next);
      localStorage.setItem(BLOCKED_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    if (!experimentConsentAllowed || (!statsigSetting && !abtastySetting && !adobetargetSetting && !launchdarklySetting && !optimizelySetting)) {
      setExperiments({});
      setExperimentLoading(false);
      return;
    }
    let active = true;
    setExperiments({});
    setExperimentLoading(true);
    void (async () => {
      // Priority: Statsig > AB Tasty (existing order) > Adobe Target > LaunchDarkly > Optimizely.
      // Simulated mode (per-platform toggle) resolves locally instead of reading the vendor SDK.
      const resolvers = [
        ...(statsigSetting ? [{
          provider: "Statsig" as const,
          simulated: simulatedOn(statsigSetting),
          allocation: simulatedAllocation(statsigSetting),
          resolve: (key: ExperimentKey) => simulatedOn(statsigSetting) ? simulateExperimentVariant(visitorId, key, simulatedAllocation(statsigSetting)) : resolveStatsigVariant(statsigSetting, visitorId, key),
        }] : []),
        ...(abtastySetting ? [{
          provider: "AB Tasty" as const,
          simulated: simulatedOn(abtastySetting),
          allocation: simulatedAllocation(abtastySetting),
          // Real AB Tasty resolves hero only (one campaign ID in `extra`); simulated resolves every key.
          resolve: (key: ExperimentKey) => simulatedOn(abtastySetting) ? simulateExperimentVariant(visitorId, key, simulatedAllocation(abtastySetting)) : key === HERO_EXPERIMENT ? resolveAbtastyVariant(abtastySetting, key) : null,
        }] : []),
        ...(adobetargetSetting ? [{
          provider: "Adobe Target" as const,
          simulated: simulatedOn(adobetargetSetting),
          allocation: simulatedAllocation(adobetargetSetting),
          resolve: (key: ExperimentKey) => simulatedOn(adobetargetSetting) ? simulateExperimentVariant(visitorId, key, simulatedAllocation(adobetargetSetting)) : null,
        }] : []),
        ...(launchdarklySetting ? [{
          provider: "LaunchDarkly" as const,
          simulated: simulatedOn(launchdarklySetting),
          allocation: simulatedAllocation(launchdarklySetting),
          resolve: (key: ExperimentKey) => simulatedOn(launchdarklySetting) ? simulateExperimentVariant(visitorId, key, simulatedAllocation(launchdarklySetting)) : null,
        }] : []),
        ...(optimizelySetting ? [{
          provider: "Optimizely" as const,
          simulated: simulatedOn(optimizelySetting),
          allocation: simulatedAllocation(optimizelySetting),
          resolve: (key: ExperimentKey) => simulatedOn(optimizelySetting) ? simulateExperimentVariant(visitorId, key, simulatedAllocation(optimizelySetting)) : null,
        }] : []),
      ];
      // Resolve every experiment key independently (same provider priority per key).
      const resolvedAssignments: Partial<Record<ExperimentKey, ExperimentAssignment>> = {};
      for (const key of EXPERIMENT_KEYS) {
        for (const resolver of resolvers) {
          try {
            const variant = await resolver.resolve(key);
            if (variant) {
              resolvedAssignments[key] = {
                key,
                variant,
                provider: resolver.provider,
                simulated: resolver.simulated,
                allocation: resolver.allocation,
                assignedAt: resolver.simulated ? simulatedAssignedAt(key, visitorId) : null,
              };
              break;
            }
          } catch (error: unknown) {
            console.warn(`Could not resolve ${resolver.provider} ${key} assignment`, error);
          }
        }
      }
      if (active) setExperiments(resolvedAssignments);
      if (active) setExperimentLoading(false);
    })();
    return () => { active = false; };
  }, [statsigSetting, abtastySetting, adobetargetSetting, launchdarklySetting, optimizelySetting, experimentConsentAllowed, visitorId]);

  useEffect(() => sessionStorage.setItem(EVENTS_KEY, JSON.stringify(events)), [events]);
  useEffect(() => sessionStorage.setItem(CART_KEY, JSON.stringify(cart)), [cart]);
  useEffect(() => sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution)), [attribution]);
  useEffect(() => {
    if (pathname === "/") setDockOpen(false);
  }, [pathname]);

  const consentRef = useRef(consent);
  consentRef.current = consent;
  const pendingConsentSync = useRef(false);
  const pageViewSentRef = useRef<string | null>(null);
  const pendingIdentifyRef = useRef<{ payload: Record<string, unknown>; dispatches: Dispatch[]; mark: string } | null>(null);

  const recordAttribution = useCallback((touch: AttributionTouch) => {
    setAttribution((current) => recordAttributionTouch(current, touch));
  }, []);
  const clearAttribution = useCallback(() => setAttribution(EMPTY_ATTRIBUTION), []);

  // vendor-automatic hits (GA4 session_start etc.) observed by netmon: displayed, never dispatched
  useEffect(() => onAutoHit((h) => setAutoHits((prev) => [h, ...prev].slice(0, 50))), []);
  const clearAutoHits = useCallback(() => setAutoHits([]), []);

  /** Geo scenario changes pre-answer defaults; reload so Google defaults/SDK gating re-init cleanly. */
  const setConsentScenario = useCallback((id: ConsentScenarioId) => {
    localStorage.setItem(SCENARIO_KEY, id);
    setConsentScenarioState(id);
    window.setTimeout(() => window.location.reload(), 50);
  }, []);
  const setConsentExpiryDays = useCallback((days: number) => {
    localStorage.setItem(EXPIRY_KEY, String(days));
    setConsentExpiryDaysState(days);
  }, []);
  /** Simulate the saved choice ageing out: clear it and reload so the banner re-prompts. */
  const expireConsentNow = useCallback(() => {
    localStorage.removeItem(CONSENT_KEY);
    window.setTimeout(() => window.location.reload(), 50);
  }, []);

  const addEvent = useCallback((
    id: string,
    name: string,
    payload: Record<string, unknown>,
    dispatches: Dispatch[],
    eventConsent: Consent | null = consentRef.current,
  ) => {
    if (!dispatches.length) return;
    setEvents((prev) => [{
      id,
      timestamp: new Date().toISOString(),
      name,
      payload,
      dispatches,
      consent: eventConsent,
      consentRequired: config?.require_consent ?? false,
    }, ...prev].slice(0, 100));
  }, [config?.require_consent]);

  // network inspector + consent queue report back here
  useEffect(() => {
    setStatusListener((eventId, platform, patch) =>
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId ? { ...e, dispatches: e.dispatches.map((d) => (d.platform === platform ? { ...d, ...patch } : d)) } : e,
        ),
      ),
    );
  }, []);

  // Boot every allowed vendor once (idempotent). Called from the effect below AND from track(),
  // because child pages' effects run before this provider's effect on the same commit.
  const boot = useCallback(() => {
    if (!config?.configured || pathname === "/") return false;
    const user = kvToObject(config.user_properties);
    // Init-time advanced matching uses the effective match data (last
    // checkout's shipping, else saved Config rows, else demo persona).
    const match = kvToObject(effectiveMatchData(config.customer_match_data));
    const identifyId = crypto.randomUUID();
    const res = initAnalytics(config.platforms, user, {
      match,
      requireConsent: config.require_consent,
      consent: consentRef.current,
      identifyId,
      experimentUserId: visitorId,
      googleTagGatewayUrl: config.google_tag_gateway_enabled ? (config.google_tag_gateway_url ?? DEFAULT_GOOGLE_TAG_GATEWAY_URL) : null,
      scenarioDefaultConsent: scenarioById(consentScenario).defaultConsent,
    });
    if (!res.ok) {
      window.location.reload(); // a changed setup needs a fresh page
      return false;
    }
    const pendingConsent = pendingConsentSync.current ? consentRef.current : null;
    const consentRes = pendingConsent
      ? updateConsent(pendingConsent, {
        consentId: crypto.randomUUID(),
        identifyId: crypto.randomUUID(),
      })
      : { reload: false, identify: [] as Dispatch[] };
    if (consentRes.reload) {
      window.location.reload();
      return false;
    }
    pendingConsentSync.current = false;
    setRecording((prev) => {
      const next = recordingPlatforms();
      return prev.join() === next.join() ? prev : next;
    });
    // log the profile calls once per browser session for this setup
    const identify = [...res.identify, ...consentRes.identify];
    const mark = JSON.stringify([config.updated_at, identify.map((d) => d.platform)]);
    if (identify.length && sessionStorage.getItem(IDENTIFY_MARK) !== mark) {
      // Stash instead of logging now: track() flushes this immediately BEFORE
      // the route's page_view, so user_properties is sent/logged first.
      // (initAnalytics already executed the identify SDK calls above.)
      pendingIdentifyRef.current = { payload: user, dispatches: identify, mark };
    }
    return true;
  }, [config, visitorId, pathname, consentScenario]);

  useEffect(() => {
    boot();
  }, [boot]);

  const setConsent = useCallback(
    (c: Consent, source: ConsentSource = "banner") => {
      localStorage.setItem(CONSENT_KEY, JSON.stringify({ ...c, savedAt: new Date().toISOString() }));
      setConsentState(c);
      setConsentOpen(false);
      if (!config?.configured) return;
      const consentId = crypto.randomUUID();
      const identifyId = crypto.randomUUID();
      const onConfigPage = pathname === "/";
      const res = updateConsent(c, { consentId, identifyId }, { loadAllowedPlatforms: !onConfigPage });
      pendingConsentSync.current = onConfigPage;
      if (res.reload) return window.location.reload();
      setRecording(recordingPlatforms());
      addEvent(consentId, "consent_update", { ...c, source }, res.consentRows, c);
      addEvent(identifyId, "user_properties", kvToObject(config.user_properties), res.identify, c);
    },
    [config, addEvent, pathname],
  );

  useEffect(() => {
    const tcfapi = window.__tcfapi;
    if (!config?.configured || !config.require_consent || !tcfapi) return;
    let listenerId: number | undefined;
    const onTcfUpdate = (data: TcfApiData, success: boolean) => {
      if (typeof data.listenerId === "number") listenerId = data.listenerId;
      if (!success || data.gdprApplies === false || !["tcloaded", "useractioncomplete"].includes(data.eventStatus ?? "")) return;
      const next = consentFromTcfData(data);
      if (!consentEquals(consentRef.current, next)) setConsent(next, "tcf-v2.2-cmp");
    };
    tcfapi("addEventListener", 2, onTcfUpdate);
    return () => {
      if (listenerId !== undefined) tcfapi("removeEventListener", 2, () => undefined, listenerId);
    };
  }, [config?.configured, config?.require_consent, setConsent]);

  const track = useCallback(
    (name: string, params: Record<string, unknown>, eventId?: string, userData?: UserDataObject) => {
      if (!config?.configured) return;
      const onLabPage = pathname === "/" || pathname === "/insights";
      if (onLabPage) pageViewSentRef.current = null;
      if (name === "page_view" && onLabPage) return;
      const routeKey = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const fire = (eventName: string, eventParams: Record<string, unknown>, idArg?: string, ud?: UserDataObject) => {
        if (eventName === "page_view" && pageViewSentRef.current === routeKey) return;
        if (!boot()) return;
        // User properties first: flush the boot identify (stashed by boot())
        // before dispatching page_view, so it is sent and logged ahead of it.
        if (eventName === "page_view" && pendingIdentifyRef.current) {
          const pending = pendingIdentifyRef.current;
          pendingIdentifyRef.current = null;
          if (sessionStorage.getItem(IDENTIFY_MARK) !== pending.mark) {
            sessionStorage.setItem(IDENTIFY_MARK, pending.mark);
            addEvent(crypto.randomUUID(), "user_properties", pending.payload, pending.dispatches);
          }
        }
        if (eventName === "page_view") pageViewSentRef.current = routeKey;
        const id = idArg ?? crypto.randomUUID();
        const payload = {
          ...eventParams,
          ...kvToObject(config.custom_params),
          ...attributionEventParams(attribution),
          ...(eventName === "purchase" && experiments[HERO_EXPERIMENT]
            ? { experiment_key: HERO_EXPERIMENT, experiment_variant: experiments[HERO_EXPERIMENT].variant }
            : {}),
          ...(eventName === "purchase" && experiments.free_express_threshold_v1
            ? { free_express_threshold_v1_variant: experiments.free_express_threshold_v1.variant }
            : {}),
        };
        const dispatches = dispatchAll(id, eventName, payload, ud);
        addEvent(id, eventName, payload, dispatches);
      };
      // Child page effects run before AppShell's page_view effect, so a
      // page-specific event (view_item_list, begin_checkout, …) can arrive
      // first. Guarantee page_view is dispatched and logged before it:
      // and user_properties (flushed inside fire) before page_view.
      // No manual session_start: GA4 sends it automatically per session and
      // the demo must not dispatch/log it as a custom event.
      if (name !== "page_view" && !onLabPage && pageViewSentRef.current !== routeKey) {
        fire("page_view", { page_path: routeKey, page_title: document.title, page_location: window.location.href });
      }
      fire(name, params, eventId, userData);
    },
    [config, addEvent, boot, attribution, experiments, pathname],
  );

  // Simulated mode only (button gated on experimentSimulated): reassign this browser to the
  // opposite hero_cta_v1 variant by storing a visitor ID that hashes there, then reload.
  // The swapped ID also re-buckets the other experiments; the hero capsule is the only swap UI in v1.
  const swapExperimentVariant = useCallback(() => {
    try {
      localStorage.setItem(VISITOR_ID_KEY, swappedVisitorId(visitorId, HERO_EXPERIMENT, experimentAllocation));
    } catch {
      // storage unavailable: reload still re-resolves with the existing ID
    }
    window.location.reload();
  }, [visitorId, experimentAllocation]);

  const value = useMemo<ShopCtx>(
    () => ({
      config,
      configLoading,
      events,
      track,
      visitorId,
      experiments,
      experimentVariant,
      experimentProvider,
      experimentSimulated,
      experimentAllocation,
      experimentAssignedAt,
      swapExperimentVariant,
      experimentReady,
      clearEvents: () => setEvents([]),
      cart,
      setCartLine: (product, quantity) =>
        setCart((prev) => {
          const rest = prev.filter((l) => l.product.id !== product.id);
          return quantity > 0 ? [...rest, { product, quantity }] : rest;
        }),
      clearCart: () => setCart([]),
      dockOpen,
      setDockOpen,
      consent,
      setConsent,
      attribution,
      recordAttribution,
      clearAttribution,
      consentOpen,
      setConsentOpen,
      blocked,
      toggleBlocked,
      recording,
      autoHits,
      clearAutoHits,
      consentScenario,
      setConsentScenario,
      consentExpiryDays,
      setConsentExpiryDays,
      expireConsentNow,
    }),
    [config, configLoading, events, track, visitorId, experiments, experimentVariant, experimentProvider, experimentSimulated, experimentAllocation, experimentAssignedAt, swapExperimentVariant, experimentReady, cart, dockOpen, consent, setConsent, attribution, recordAttribution, clearAttribution, consentOpen, blocked, toggleBlocked, recording, autoHits, clearAutoHits, consentScenario, setConsentScenario, consentExpiryDays, setConsentExpiryDays, expireConsentNow],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useShop() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useShop must be used inside ShopProvider");
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function cartValue(cart: CartLine[]) {
  return Math.round(cart.reduce((s, l) => s + l.product.price * l.quantity, 0));
}

export { CURRENCY };
