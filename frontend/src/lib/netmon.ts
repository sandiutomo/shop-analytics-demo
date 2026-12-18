// Network Hit Inspector: observes requests leaving the browser (fetch, XHR, sendBeacon and
// image/other resources) and resolves "did platform X really send event Y?" expectations.
import type { AutoHit, HitInfo, Platform } from "@/lib/types";

interface RawHit {
  url: string;
  text: string;
  time: number;
  status: number | null;
  ok: boolean;
  transport: string;
}

interface Expectation {
  platform: Platform;
  tests: RegExp[];
  since: number;
  done: (r: { ok: boolean; hit?: HitInfo }) => void;
  timer: ReturnType<typeof setTimeout>;
  /** direct (non-gateway) Google hit held briefly while waiting for a gateway hit to land */
  heldHit?: RawHit;
  heldTimer?: ReturnType<typeof setTimeout>;
}

/** Gateway-served gtag uses relative collect URLs (`/metrics/ga/g/c?…`): absolutize before matching. */
export const absUrl = (u: string): string => {
  try {
    return typeof location !== "undefined" ? new URL(u, location.href).href : u;
  } catch {
    return u;
  }
};

const GA_COLLECT = /(google-analytics\.com|analytics\.google\.com)\/(g\/)?collect/;
const PATTERNS: Record<Platform, RegExp> = {
  ga4: GA_COLLECT,
  gtm: GA_COLLECT,
  mixpanel: /mixpanel\.com\/(track|engage|import|groups)/,
  amplitude: /amplitude\.com\/(2\/httpapi|batch)/,
  posthog: /posthog\.com\/(e|i\/v0\/e|batch|capture)(\/|\?|$)/,
  spotify_conversions: /capi\.spotify\.com\/capi-direct\/events\//,
  umami: /\/api\/send(\?|$)/,
  fbpixel: /facebook\.com\/tr/,
  tiktok: /analytics\.tiktok\.com\/api\/v2\/pixel/,
  linkedin: /px\.ads\.linkedin\.com|linkedin\.com\/(collect|px)/,
  matomo: /\/(matomo|piwik)\.php/,
  matomo_tag_manager: /\/js\/container_.*\.js|\/matomo\.php|\/piwik\.php/,
  simpleanalytics: /queue\.simpleanalyticscdn\.com|simpleanalytics\.com\/(simple\.gif|append)/,
  plausible: /\/api\/event(\?|$)/,
  rybbit: /\/api\/(track|identify)(\?|$)/,
  adobe: /adobedc\.net\/ee\/|demdex\.net\/ee\//,
  adobecja: /adobedc\.net\/ee\/|demdex\.net\/ee\//,
  adobejourneyoptimizer: /adobedc\.net\/ee\/|demdex\.net\/ee\//,
  adobelaunch: /assets\.adobedtm\.com\//i,
  fathom: /cdn\.usefathom\.com\/|usefathom\.com\/(?:collect|api\/)/i,
  piano: /\.pa-cd\.com\/|log\.xiti\.com\/hit|atinternet\.com\/.*(?:hit|event)/i,
  braze: /braze\.(com|eu)\/api\/v3\/data/,
  moengage: /sdk-\d+\.moengage\.com\//,
  segment: /api\.segment\.io\/v1\//,
  clarity: /\.clarity\.ms\/collect/,
  contentsquare: /contentsquare\.net\//i,
  fullstory: /rs\.fullstory\.com\/rec\//,
  openai: /bzr\.openai\.com\//,
  snowplow: /\/com\.snowplowanalytics\.snowplow\/tp2|\/i\?e=/,
  tealium: /collect\.tealiumiq\.com|tealiumiq\.com\/event/,
  treasuredata: /records\.in\.treasuredata\.com|in\.treasuredata\.com\/(js|postback)/,
  piwikpro: /\/ppms\.php/,
  heap: /heap-api\.com\/api\/|heapanalytics\.com\/(h|api)/,
  elevar: /getelevar\.com\/.*(event|collect)/,
  insider: /\.api\.useinsider\.com\//,
  klaviyo: /klaviyo\.com\/(client\/(events|profiles)|onsite\/js)/,
  clevertap: /clevertap|cloudfront\.net\/js\/a\.js|\/1\/upload/,
  goatcounter: /\/count(?:\?|$)/,
  openpanel: /openpanel\.dev\/|api\.openpanel\.dev/i,
  onesignal: /onesignal\.com\/(apps|notifications|users|events)/i,
  d365: /dynamics\.com\/.*(tracking|event)/i,
  salesforcedatacloud: /c360a\.salesforce\.com\/(?:beacon|web\/events)\//i,
  salesforcemc: /(marketingcloud|exacttarget)\.com\//i,
  abtasty: /abtasty\.com\//i,
  statsig: /statsigapi\.net\//i,
  bingads: /bat\.bing\.com\//i,
  snappixel: /sc-static\.net|tr\.snapchat\.com/i,
  spotify: /pixels\.spotify\.com\/v1\/ingest|pixel\.byspotify\.com/i,
  googleads: /googleadservices\.com\/pagead\/conversion|google\.com\/pagead\/(1p-)?conversion/i,
  countly: /\/i\?(?:[^&]*&)?app_key=|\/i\?app_key=|\/o\?app_key=/i,
  pug: /api\.pugs\.dev\//i,
  xpixel: /analytics\.twitter\.com\/|adsct|ads-twitter\.com\//i,
  optimizely: /cdn\.optimizely\.com\//i,
  adobetarget: /tt\.omtrdc\.net\//i,
  launchdarkly: /(events|clientstream|stream)\.launchdarkly\.com\//i,
  pinterest: /ct\.pinterest\.com\/(v3|user)\//i,
  reddit: /alb\.reddit\.com\/rp/i,
};
let googleGatewayPattern: RegExp | null = null;

function isLocalGatewayHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "::1" || hostname === "[::1]";
}

export function setGoogleTagGatewayUrl(baseUrl: string | null) {
  if (!baseUrl) {
    googleGatewayPattern = null;
    return;
  }
  const url = new URL(baseUrl);
  const schemeOk = url.protocol === "https:" || (url.protocol === "http:" && isLocalGatewayHost(url.hostname));
  if (!schemeOk || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error("Google Tag Gateway URL must be an HTTPS base URL without query parameters (http://localhost allowed for local dev)");
  }
  const prefix = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // fps.goog collect paths are encoded single-letter segments (…/ga/g/c, …/ag/g/c);
  // the root-base pattern must catch those plus loader/conversion paths.
  googleGatewayPattern = prefix === url.origin
    ? new RegExp(`^${escapedPrefix}/(?:g/collect|collect|gtm\\.js|gtag/js|pagead/|(?:[a-z]{1,4}/){1,4}g/c(?:\\?|/|$))`, "i")
    : new RegExp(`^${escapedPrefix}/`, "i");
}

/** True when `url` left via the configured first-party gateway path (any Google platform). */
export const isGatewayUrl = (url: string): boolean => googleGatewayPattern?.test(absUrl(url)) ?? false;

// ---------- Ad Blocker Simulator ----------
let blocked = new Set<Platform>();
export const setBlockedPlatforms = (list: Platform[]) => {
  blocked = new Set(list);
};
const matchesPlatform = (platform: Platform, url: string) =>
  PATTERNS[platform].test(url) ||
  (["ga4", "gtm", "googleads"].includes(platform) && googleGatewayPattern?.test(url) === true);
const isBlocked = (url: string) => [...blocked].some((p) => matchesPlatform(p, url));
const BLOCK_NOTE = "net::ERR_BLOCKED_BY_CLIENT (simulated ad blocker)";

const TIMEOUT_MS = 10000;
const recent: RawHit[] = [];
let pending: Expectation[] = [];
let installed = false;

const matchesAny = (url: string) => Object.keys(PATTERNS).some((p) => matchesPlatform(p as Platform, url));

function decode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

async function bodyToText(body: unknown): Promise<string> {
  try {
    if (body == null) return "";
    if (typeof body === "string") return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof Blob) return await body.text();
    if (body instanceof FormData) return [...body.entries()].map(([k, v]) => `${k}=${String(v)}`).join("&");
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return new TextDecoder().decode(body as ArrayBuffer);
  } catch {
    /* unreadable body: URL still counts */
  }
  return "";
}

/** GA4 automatic events: sent by gtag.js itself, never dispatched by the demo. */
export const AUTOMATIC_EVENT_NAMES = ["session_start", "first_visit", "user_engagement", "screen_view"] as const;

const autoListeners = new Set<(h: AutoHit) => void>();
export function onAutoHit(cb: (h: AutoHit) => void): () => void {
  autoListeners.add(cb);
  return () => { autoListeners.delete(cb); };
}

export function parseAutoHitNames(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/(?:^|[?&;\s])en=([^&\s]+)/g)) {
    const name = decode(m[1]);
    if ((AUTOMATIC_EVENT_NAMES as readonly string[]).includes(name)) names.add(name);
  }
  return [...names];
}

const paramValue = (text: string, key: string) => {
  const m = text.match(new RegExp(`(?:^|[?&;\\s])${key}=([^&\\s]*)`));
  return m ? decode(m[1]) : null;
};

function notifyAutoHits(hit: RawHit) {
  if (!autoListeners.size) return;
  const names = parseAutoHitNames(hit.text);
  if (!names.length) return;
  const platform = (Object.keys(PATTERNS) as Platform[]).find((p) => matchesPlatform(p, hit.url));
  if (!platform) return;
  for (const name of names) {
    const auto: AutoHit = { name, platform, at: new Date(hit.time).toISOString(), status: hit.status, ok: hit.ok, transport: hit.transport, gcs: paramValue(hit.text, "gcs"), gcd: paramValue(hit.text, "gcd"), viaGateway: isGatewayUrl(hit.url) };
    autoListeners.forEach((cb) => cb(auto));
  }
}

function resolveExpectation(e: Expectation, hit: RawHit) {
  clearTimeout(e.timer);
  if (e.heldTimer) clearTimeout(e.heldTimer);
  // Google enhanced conversions reports field problems in the hit's `em` parameter (URL or beacon body).
  const emMatch = hit.text.match(/(?:^|[?&;\s])em=([^&\s]*)/);
  // Meta advanced matching lands as ud[em] / ud[external_id] on the /tr hit
  // (user-data params; cd[] is custom data, cud[]/ncud[] are censored copies).
  const amParam = (key: string) => {
    const m = hit.text.match(new RegExp(`(?:^|[?&;\\s])(?:ud\\[${key}\\]|cd\\[${key}\\]|ud%5B${key}%5D|cd%5B${key}%5D)=([^&\\s]*)`, "i"));
    return m ? decode(m[1]) : null;
  };
  e.done({
    ok: hit.ok,
    hit: { url: hit.url, status: hit.status, transport: hit.transport, at: new Date(hit.time).toISOString(), em: emMatch ? decode(emMatch[1]) : null, amEm: amParam("em"), amExternalId: amParam("external_id"), viaGateway: isGatewayUrl(hit.url) },
  });
}

const GOOGLE_PLATFORMS: Platform[] = ["ga4", "gtm", "googleads"];
const GATEWAY_HOLD_MS = 1200;

function emit(hit: RawHit) {
  recent.push(hit);
  if (recent.length > 300) recent.shift();
  notifyAutoHits(hit);
  pending = pending.filter((e) => {
    if (!matchesPlatform(e.platform, hit.url) || hit.time < e.since - 50) return true;
    if (!e.tests.every((t) => t.test(hit.text))) return true;
    // GTG: Google tags often fire both a direct hit and a gateway hit for one event.
    // Prefer the gateway hit: hold a direct match briefly for its gateway twin.
    if (googleGatewayPattern && GOOGLE_PLATFORMS.includes(e.platform) && !isGatewayUrl(hit.url)) {
      if (!e.heldHit) {
        e.heldHit = hit;
        e.heldTimer = setTimeout(() => {
          pending = pending.filter((x) => x !== e);
          if (e.heldHit) resolveExpectation(e, e.heldHit);
        }, GATEWAY_HOLD_MS);
      }
      return true;
    }
    resolveExpectation(e, hit);
    return false;
  });
}

function record(url: string, body: unknown, time: number, status: number | null, ok: boolean, transport: string) {
  void bodyToText(body).then((b) => emit({ url, text: `${decode(url)}\n${decode(b)}`, time, status, ok, transport }));
}

/** Patch the browser transports once, before any vendor SDK loads. */
export function installNetMon() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  // Vendor SDKs (e.g. Adobe alloy) leave rejected promises when a request is blocked or an ID is
  // invalid. Those are expected in this demo: keep them in the console, not as app crashes.
  window.addEventListener("error", (e) => {
    if (/Identity cookie not found|\[alloy\]/i.test(e.message ?? "")) {
      e.preventDefault();
      console.warn("[vendor SDK]", e.message);
    }
  });
  window.addEventListener("unhandledrejection", (e) => {
    const msg = String((e.reason as Error | undefined)?.message ?? e.reason ?? "");
    if (/simulated ad blocker|\[alloy\]|Identity cookie not found/i.test(msg)) {
      e.preventDefault();
      console.warn("[vendor SDK]", msg.split("\n")[0]);
    }
  });

  const origFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = absUrl(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (isBlocked(url)) {
      record(url, init?.body, Date.now(), null, false, "fetch");
      return Promise.reject(new TypeError(`Failed to fetch: ${BLOCK_NOTE}`));
    }
    const p = origFetch(input, init);
    if (matchesAny(url)) {
      const time = Date.now();
      p.then(
        (res) => record(url, init?.body, time, res.status, true, "fetch"),
        () => record(url, init?.body, time, null, false, "fetch"),
      );
    }
    return p;
  }) as typeof window.fetch;

  type TrackedXHR = XMLHttpRequest & { __auraUrl?: string };
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (this: TrackedXHR, ...args: unknown[]) {
    this.__auraUrl = absUrl(String(args[1]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (origOpen as any).apply(this, args);
  } as typeof XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.send = function (this: TrackedXHR, body?: Document | XMLHttpRequestBodyInit | null) {
    const url = this.__auraUrl;
    if (url && isBlocked(url)) {
      record(url, body, Date.now(), null, false, "xhr");
      setTimeout(() => {
        this.dispatchEvent(new ProgressEvent("error"));
        this.dispatchEvent(new ProgressEvent("loadend"));
      });
      return;
    }
    if (url && matchesAny(url)) {
      const time = Date.now();
      this.addEventListener("loadend", () => record(url, body, time, this.status || null, this.status > 0, "xhr"));
    }
    return origSend.call(this, body);
  };

  if (navigator.sendBeacon) {
    const origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      const u = absUrl(String(url));
      if (isBlocked(u)) {
        record(u, data, Date.now(), null, false, "beacon");
        return false;
      }
      const queued = origBeacon(url, data);
      if (matchesAny(u)) record(u, data, Date.now(), null, queued, "beacon");
      return queued;
    };
  }

  // Form-post pixels: Meta's fbevents can send via a DETACHED iframe + form
  // (form.submit() cross-origin): no fetch/XHR/beacon call and no DOM
  // insertion, so transport patches and MutationObserver never see it —
  // checkout events then look "not seen" while pre-checkout image GETs
  // match. Hook form submission in the main realm and in every iframe
  // realm reachable at creation time (detached about:blank is same-origin).
  const recordForm = (form: HTMLFormElement): boolean => {
    const url = absUrl(form.action || "");
    if (!url || !matchesAny(url)) return false;
    const body = [...form.elements]
      .filter((el) => (el as HTMLInputElement).name)
      .map((el) => `${(el as HTMLInputElement).name}=${String((el as HTMLInputElement).value ?? "")}`)
      .join("&");
    if (isBlocked(url)) {
      record(url, body, Date.now(), null, false, "iframe-form");
      return true;
    }
    record(url, body, Date.now(), null, true, "iframe-form");
    return false;
  };
  const hookedRealms = new WeakSet<object>();
  const hookFormRealm = (win: Window | null) => {
    if (!win || hookedRealms.has(win)) return;
    hookedRealms.add(win);
    try {
      const proto = (win as unknown as { HTMLFormElement?: typeof HTMLFormElement }).HTMLFormElement?.prototype as HTMLFormElement | undefined;
      if (!proto) return;
      const origSubmit = proto.submit;
      proto.submit = function (this: HTMLFormElement) {
        if (recordForm(this)) return; // ad-blocker simulator: swallow the send
        return origSubmit.call(this);
      };
      win.document.addEventListener(
        "submit",
        (e) => {
          if (recordForm(e.target as HTMLFormElement)) e.preventDefault();
        },
        true,
      );
    } catch {
      /* cross-origin realm: cannot hook */
    }
  };
  hookFormRealm(window);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const origCreateElement: any = document.createElement.bind(document);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  document.createElement = ((tag: string, options?: any) => {
    const el = origCreateElement(tag, options);
    if (String(tag).toLowerCase() === "iframe") {
      hookFormRealm((el as HTMLIFrameElement).contentWindow);
      (el as HTMLIFrameElement).addEventListener("load", () => hookFormRealm((el as HTMLIFrameElement).contentWindow));
    }
    return el;
  }) as typeof document.createElement;
  // Parser-created or appended iframes (detached creation covered above).
  new MutationObserver((muts) => {
    for (const m of muts)
      for (const n of m.addedNodes)
        if (n.nodeName === "IFRAME") hookFormRealm((n as HTMLIFrameElement).contentWindow);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // image pixels: intercept src so blocked platforms' GET pixels never fire
  const srcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (srcDesc?.set && srcDesc.get) {
    const { get, set } = srcDesc;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      get() {
        return get.call(this);
      },
      set(v: string) {
        if (isBlocked(absUrl(String(v)))) {
          record(absUrl(String(v)), null, Date.now(), null, false, "img");
          setTimeout(() => this.dispatchEvent(new Event("error")));
          return;
        }
        set.call(this, v);
      },
    });
  }

  // image pixels & anything else not covered above
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        if (["fetch", "xmlhttprequest", "beacon"].includes(entry.initiatorType) || !matchesAny(entry.name)) continue;
        const status = (entry as PerformanceResourceTiming & { responseStatus?: number }).responseStatus || null;
        record(entry.name, null, Math.round(performance.timeOrigin + entry.startTime), status, true, entry.initiatorType);
      }
    }).observe({ type: "resource", buffered: false });
  } catch {
    /* PerformanceObserver unsupported */
  }
}

/** Wait for a request from `platform` whose URL+body matches every test. */
// batching SDKs flush on their own schedule
const SLOW: Partial<Record<Platform, number>> = { moengage: 35000, braze: 20000, mixpanel: 15000, clarity: 30000, fullstory: 30000, launchdarkly: 20000, countly: 20000 };

export function expectHit(platform: Platform, tests: RegExp[], done: Expectation["done"]) {
  const since = Date.now();
  const exp: Expectation = {
    platform,
    tests,
    since,
    done,
    timer: setTimeout(() => {
      pending = pending.filter((e) => e !== exp);
      if (exp.heldHit) resolveExpectation(exp, exp.heldHit);
      else done({ ok: false });
    }, SLOW[platform] ?? TIMEOUT_MS),
  };
  pending.push(exp);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** whole-token match so `view_item` never matches `view_item_list` */
export const word = (s: string) => new RegExp(`(^|[^A-Za-z0-9_$])${esc(s)}([^A-Za-z0-9_]|$)`, "m");
export const param = (k: string, v: string) => new RegExp(`(^|[?&\\s])${esc(k)}=${esc(v)}(&|\\s|$)`, "m");
export const isPlatformBlocked = (p: Platform) => blocked.has(p);
