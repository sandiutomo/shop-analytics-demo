import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { dispatchAll, initAnalytics, kvToObject, recordingPlatforms, setStatusListener, updateConsent } from "@/lib/analytics";
import { setBlockedPlatforms } from "@/lib/netmon";
import { CURRENCY } from "@/lib/products";
import { consentEquals, consentFromTcfData, normalizeConsent } from "@/lib/consent";
import { attributionEventParams, EMPTY_ATTRIBUTION, parseUtmParams, recordAttributionTouch } from "@/lib/attribution";
import type { AnalyticsConfig, CartLine, Consent, Dispatch, DummyProduct, LoggedEvent, Platform } from "@/lib/types";
import type { AttributionState, AttributionTouch } from "@/lib/attribution";
import type { ConsentSource, TcfApiData } from "@/lib/consent";

export const CONFIG_KEY = ["config"] as const;
const EVENTS_KEY = "aura.events.v3";
const CART_KEY = "aura.cart.idr";
const CONSENT_KEY = "aura.consent.v1"; // per browser, like a real cookie banner
const ATTRIBUTION_KEY = "aura.attribution.v1";
const IDENTIFY_MARK = "aura.identify.mark";
const BLOCKED_KEY = "aura.adblock.sim";

function load<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

// statuses that were still in flight when the page unloaded can never resolve now
function settleStale(events: LoggedEvent[]): LoggedEvent[] {
  return events.map((e) => ({
    ...e,
    dispatches: e.dispatches.map((d) =>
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

interface ShopCtx {
  config: AnalyticsConfig | undefined;
  configLoading: boolean;
  events: LoggedEvent[];
  track: (name: string, params: Record<string, unknown>) => void;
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
}

const Ctx = createContext<ShopCtx | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const { data: config, isLoading: configLoading } = useQuery({
    queryKey: CONFIG_KEY,
    queryFn: () => apiGet<AnalyticsConfig>("/config"),
  });
  const [events, setEvents] = useState<LoggedEvent[]>(() => settleStale(load(sessionStorage, EVENTS_KEY, [])));
  const [cart, setCart] = useState<CartLine[]>(() => load(sessionStorage, CART_KEY, []));
  const [dockOpen, setDockOpen] = useState(true);
  const [consent, setConsentState] = useState<Consent | null>(() => normalizeConsent(load<unknown>(localStorage, CONSENT_KEY, null)));
  const [attribution, setAttribution] = useState<AttributionState>(loadAttribution);
  const [consentOpen, setConsentOpen] = useState(false);
  const [recording, setRecording] = useState<Platform[]>([]);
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

  useEffect(() => sessionStorage.setItem(EVENTS_KEY, JSON.stringify(events)), [events]);
  useEffect(() => sessionStorage.setItem(CART_KEY, JSON.stringify(cart)), [cart]);
  useEffect(() => sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution)), [attribution]);

  const recordAttribution = useCallback((touch: AttributionTouch) => {
    setAttribution((current) => recordAttributionTouch(current, touch));
  }, []);
  const clearAttribution = useCallback(() => setAttribution(EMPTY_ATTRIBUTION), []);

  const addEvent = useCallback((id: string, name: string, payload: Record<string, unknown>, dispatches: Dispatch[]) => {
    if (!dispatches.length) return;
    setEvents((prev) => [{ id, timestamp: new Date().toISOString(), name, payload, dispatches }, ...prev].slice(0, 100));
  }, []);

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

  const consentRef = useRef(consent);
  consentRef.current = consent;

  // Boot every allowed vendor once (idempotent). Called from the effect below AND from track(),
  // because child pages' effects run before this provider's effect on the same commit.
  const boot = useCallback(() => {
    if (!config?.configured) return false;
    const user = kvToObject(config.user_properties);
    const identifyId = crypto.randomUUID();
    const res = initAnalytics(config.platforms, user, {
      requireConsent: config.require_consent,
      consent: consentRef.current,
      identifyId,
      googleTagGatewayUrl: config.google_tag_gateway_enabled ? config.google_tag_gateway_url : null,
    });
    if (!res.ok) {
      window.location.reload(); // a changed setup needs a fresh page
      return false;
    }
    setRecording((prev) => {
      const next = recordingPlatforms();
      return prev.join() === next.join() ? prev : next;
    });
    // log the profile calls once per browser session for this setup
    const mark = JSON.stringify([config.updated_at, res.identify.map((d) => d.platform)]);
    if (res.identify.length && sessionStorage.getItem(IDENTIFY_MARK) !== mark) {
      sessionStorage.setItem(IDENTIFY_MARK, mark);
      addEvent(identifyId, "user_properties", user, res.identify);
    }
    return true;
  }, [config, addEvent]);

  useEffect(() => {
    boot();
  }, [boot]);

  const setConsent = useCallback(
    (c: Consent, source: ConsentSource = "banner") => {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(c));
      setConsentState(c);
      setConsentOpen(false);
      if (!config?.configured) return;
      const consentId = crypto.randomUUID();
      const identifyId = crypto.randomUUID();
      const res = updateConsent(c, { consentId, identifyId });
      if (res.reload) return window.location.reload();
      setRecording(recordingPlatforms());
      addEvent(consentId, "consent_update", { ...c, source }, res.consentRows);
      addEvent(identifyId, "user_properties", kvToObject(config.user_properties), res.identify);
    },
    [config, addEvent],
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
    (name: string, params: Record<string, unknown>) => {
      if (!config?.configured || !boot()) return;
      const id = crypto.randomUUID();
      const payload = { ...params, ...kvToObject(config.custom_params), ...attributionEventParams(attribution) };
      addEvent(id, name, payload, dispatchAll(id, name, payload));
    },
    [config, addEvent, boot, attribution],
  );

  const value = useMemo<ShopCtx>(
    () => ({
      config,
      configLoading,
      events,
      track,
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
    }),
    [config, configLoading, events, track, cart, dockOpen, consent, setConsent, attribution, recordAttribution, clearAttribution, consentOpen, blocked, toggleBlocked, recording],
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
