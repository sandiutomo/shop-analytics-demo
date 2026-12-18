// TS mirrors of backend Pydantic models (backend/models/*.py) + dummyjson product shapes.

export type Platform =
  | "ga4"
  | "gtm"
  | "mixpanel"
  | "amplitude"
  | "posthog"
  | "umami"
  | "fbpixel"
  | "linkedin"
  | "tiktok"
  | "matomo"
  | "matomo_tag_manager"
  | "simpleanalytics"
  | "plausible"
  | "rybbit"
  | "adobe"
  | "adobelaunch"
  | "adobetarget"
  | "adobecja"
  | "adobejourneyoptimizer"
  | "fathom"
  | "piano"
  | "braze"
  | "moengage"
  | "segment"
  | "clarity"
  | "fullstory"
  | "contentsquare"
  | "openai"
  | "snowplow"
  | "tealium"
  | "treasuredata"
  | "elevar"
  | "piwikpro"
  | "heap"
  | "insider"
  | "klaviyo"
  | "clevertap"
  | "goatcounter"
  | "openpanel"
  | "onesignal"
  | "d365"
  | "salesforcedatacloud"
  | "salesforcemc"
  | "abtasty"
  | "statsig"
  | "bingads"
  | "snappixel"
  | "xpixel"
  | "spotify"
  | "spotify_conversions"
  | "googleads"
  | "countly"
  | "pug"
  | "launchdarkly"
  | "optimizely"
  | "pinterest"
  | "reddit";

// backend/models/config.py → PlatformSetting
export interface PlatformSetting {
  platform: Platform;
  analytics_id: string;
  extra?: string | null;
  session_replay?: boolean | null;
  replay_sample?: number | null;
  debug_mode?: boolean | null;
  user_data_enabled?: boolean | null;
  autocapture_options?: Record<string, boolean> | null;
  simulated_mode?: boolean | null;
  simulated_allocation?: number | null;
  server_mode?: boolean | null; // server-measurement platforms only: true = no browser tag, demo server sends via vendor API
  server_token?: string | null; // write-only: API responses always carry null here
  test_event_code?: string | null; // Meta/TikTok only, either mode: Events Manager Test Events code
  has_server_token?: boolean | null; // response-only: a token is saved in Config
}

// backend/models/config.py → KeyValue
export interface KeyValue {
  key: string;
  value: string;
}

// backend/models/config.py → AnalyticsConfig
export interface AnalyticsConfig {
  platforms: PlatformSetting[];
  custom_params: KeyValue[];
  user_properties: KeyValue[];
  customer_match_data: KeyValue[];
  require_consent: boolean;
  google_tag_gateway_enabled: boolean;
  google_tag_gateway_url: string | null;
  configured: boolean;
  updated_at: string | null;
}

// backend/models/config.py → AnalyticsConfigIn
export interface AnalyticsConfigIn {
  platforms: PlatformSetting[];
  custom_params: KeyValue[];
  user_properties: KeyValue[];
  customer_match_data: KeyValue[];
  require_consent: boolean;
  google_tag_gateway_enabled: boolean;
  google_tag_gateway_url: string | null;
}

export type ConsentPurpose = "analytics" | "advertising" | "personalization";

export interface Consent {
  necessary: true;
  analytics: boolean;
  advertising: boolean;
  personalization: boolean;
}

export type ShippingTier = "Standard" | "Express";

// backend/models/order.py → OrderItem
export interface OrderItem {
  item_id: number;
  item_name: string;
  price: number;
  quantity: number;
  item_brand?: string | null;
  item_category?: string | null;
  thumbnail?: string | null;
}

// backend/models/order.py → ShippingInfo
export interface ShippingInfo {
  full_name: string;
  email: string;
  phone?: string;
  address: string;
  city: string;
  postal_code: string;
  country: string;
  shipping_tier: ShippingTier;
}

// backend/models/order.py → OrderCreate
export interface OrderCreate {
  items: OrderItem[];
  shipping: ShippingInfo;
  payment_type: string;
  coupon?: string | null;
  /** free_express_threshold_v1 treatment only: Express fee waived at/over the threshold (server re-validates). */
  free_express_applied?: boolean;
}

// backend/models/order.py → Order
export interface Order {
  id: string;
  transaction_id: string;
  items: OrderItem[];
  shipping: ShippingInfo;
  payment_type: string;
  currency: string;
  subtotal: number;
  coupon: string | null;
  discount: number;
  free_express_applied?: boolean;
  shipping_cost: number;
  tax: number;
  total: number;
  created_at: string;
}

// dummyjson.com product (subset we use); price is converted to IDR on fetch
export interface DummyProduct {
  id: number;
  title: string;
  description?: string;
  price: number;
  discountPercentage?: number;
  rating?: number;
  stock?: number;
  brand?: string;
  category: string;
  thumbnail: string;
  images?: string[];
  sku?: string;
  warrantyInformation?: string;
  shippingInformation?: string;
  availabilityStatus?: string;
  returnPolicy?: string;
}

export interface CartLine {
  product: DummyProduct;
  quantity: number;
}

/** held = waiting for consent · pending = waiting for a network hit · sent = request left the browser
 *  blocked = request errored · not_seen = no request observed · dropped = consent declined · na = no request expected */
export type NetState = "held" | "pending" | "sent" | "blocked" | "not_seen" | "dropped" | "na";

export interface HitInfo {
  url: string;
  status: number | null;
  transport: string;
  at: string;
  /** raw `em` parameter from the hit (Google enhanced-conversions status), when present */
  em?: string | null;
  /** raw Meta advanced-matching `ud[em]` / `ud[external_id]` values from the hit, when present */
  amEm?: string | null;
  amExternalId?: string | null;
  /** true when the hit left via the configured first-party Google Tag Gateway path */
  viaGateway?: boolean;
}

/** A vendor-automatic hit observed on the wire (e.g. GA4 session_start): never dispatched/logged by the demo. */
export interface AutoHit {
  name: string;
  platform: Platform;
  at: string;
  status: number | null;
  ok: boolean;
  transport: string;
  gcs?: string | null;
  gcd?: string | null;
  /** true when the hit left via the configured first-party Google Tag Gateway path */
  viaGateway?: boolean;
}

/** Encoded Consent Mode values (`gcs`/`gcd`) a consent update puts on the next Google hit. */
export interface ConsentCodes {
  gcs: string;
  gcd: string;
}

/** Enhanced-conversions outcome for a dispatch whose code carried `user_data`. errors = decoded `em` codes;
 *  emPresent = the observed hit actually carried an `em` parameter (false until a hit is seen: e.g. a GTM
 *  container that never maps the pushed `user_data` into its tags). */
export interface EcInfo {
  attached: boolean;
  emPresent?: boolean;
  errors: { code: string; label: string }[];
}

/** Meta advanced-matching outcome for a dispatch. attached = identifiers were
 *  sent with it (external_id plus checkout user_data from checkout on in the
 *  browser; external_id on every server event);
 *  emPresent/externalIdPresent = the observed hit (browser `ud[...]` params)
 *  or the recorded server payload actually carried them. */
export interface AmInfo {
  attached: boolean;
  emPresent?: boolean;
  externalIdPresent?: boolean;
}

/** Outcome of one server-side send, as recorded by POST /api/collect.
 *  failed = the vendor API really was called and rejected it (e.g. dummy token);
 *  skipped = no token saved (or platform not in Server mode), nothing was called. */
export interface ServerInfo {
  status: "pending" | "sent" | "failed" | "dropped" | "skipped";
  eventId: string;
  endpoint?: string | null;
  vendorEventName?: string | null;
  httpStatus?: number | null;
  payload?: unknown;
  note?: string | null;
  vendorResponse?: string | null; // vendor error body snippet on rejection (token-free)
}

export interface Dispatch {
  platform: Platform;
  code: string;
  status: NetState;
  note?: string | null;
  hit?: HitInfo | null;
  ec?: EcInfo | null; // enhanced-conversions user_data attached to this dispatch
  am?: AmInfo | null; // Meta advanced-matching identifiers attached to this dispatch
  consentCodes?: ConsentCodes | null; // gcs/gcd diagnostic (google consent_update dispatches only)
  released?: boolean; // was held, then sent after consent
  cookieless?: boolean; // Google consent-mode ping without storage
  channel?: "browser" | "server"; // how this dispatch was delivered (default browser)
  server?: ServerInfo | null; // server-side send detail (Server mode only)
}

export interface LoggedEvent {
  id: string;
  timestamp: string;
  name: string;
  payload: Record<string, unknown>;
  dispatches: Dispatch[];
  consent?: Consent | null;
  consentRequired?: boolean;
}
