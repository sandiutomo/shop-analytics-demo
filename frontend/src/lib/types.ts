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
  | "simpleanalytics"
  | "plausible"
  | "rybbit"
  | "adobe"
  | "braze"
  | "moengage"
  | "segment"
  | "clarity"
  | "fullstory"
  | "openai"
  | "snowplow"
  | "tealium"
  | "treasuredata"
  | "triplewhale"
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
  | "spotify"
  | "googleads";

// backend/models/config.py → PlatformSetting
export interface PlatformSetting {
  platform: Platform;
  analytics_id: string;
  extra?: string | null;
  session_replay?: boolean | null;
  replay_sample?: number | null;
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
}

export interface Dispatch {
  platform: Platform;
  code: string;
  status: NetState;
  note?: string | null;
  hit?: HitInfo | null;
  released?: boolean; // was held, then sent after consent
  cookieless?: boolean; // Google consent-mode ping without storage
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
