# AURA Analytics Lab — SPEC

Demo ecommerce site that showcases analytics implementation. No auth.

## Flow (5 pages)
1. `/` Config — MULTI-select (checkbox cards with real brand icons) of 19 platforms grouped by category (PLATFORM_GROUPS in lib/analytics.ts: Web analytics, Tag management & CDP, Product analytics, Session replay & heatmaps, Customer engagement, Ad pixels): GA4 (gtag.js), GA via GTM (dataLayer), Mixpanel, Amplitude, PostHog (optional api host), Umami (optional script URL), Meta Pixel, TikTok Pixel, LinkedIn Insight (optional purchase conversion ID). Each enabled platform needs an ID (min 3 chars). Editable key/value Custom parameters (merged into every event) and User properties (set on init via each platform's identify/user-properties API; `user_id` key becomes user id). Defaults: custom site_name/environment, user user_id/membership_level/city. "Activate" → PUT /api/config → /shop.
2. `/shop` — promo banner + product grid from dummyjson.com (12 products). Only product id 1 (Essence Mascara Lash Princess) is clickable; others "Showcase only". Fires `view_item_list`; clicking product 1 fires `select_item`.
3. `/product/1` — detail from dummyjson; fires `view_item`; qty + "Add to Bag" fires `add_to_cart` → /cart. Other ids show "showcase only".
4. `/cart` — fires `begin_checkout` on mount (if cart non-empty). Shipping form (prefilled) → "Continue to payment" fires `add_shipping_info`. Payment radio (Credit Card / Apple Pay / Bank Transfer) → "Continue to review" fires `add_payment_info`. "Place order" → POST /api/orders → fires `purchase` → /thank-you/:orderId.
5. `/thank-you/:orderId` — receipt from GET /api/orders/{id}, restart.

Currency IDR: dummyjson USD prices × 16,000 rounded. Shipping Standard free / Express Rp150.000, PPN 11%.
Event mapping: Meta Pixel standard events (ViewContent, AddToCart, InitiateCheckout, AddPaymentInfo, Purchase; others trackCustom PascalCase); TikTok (… Purchase for purchase — SDK maps legacy CompletePayment to Purchase); LinkedIn only fires lintrk conversion on purchase if conversion ID set.
Live event log = floating draggable widget overlaying the page (does not affect layout); each event shows per-platform code tabs. Its identity inspector lists every active platform with a `visitor_id` using the native SDK or cookie field when readable (for example, Heap `userId` from `_hp5_meta`/`_hp2_id`, GA4 `client_id`, Adobe ECID/Analytics cookies, MoEngage `moe_uuid`, Mixpanel/PostHog `distinct_id` and `device_id`, Amplitude `device_id`, and Piwik PRO/Matomo `visitor_id` from `_pk_id`), plus the configured `user_id`. GoatCounter does not expose a browser visitor ID: its UUID is generated server-side for an ephemeral 8-hour session. Events & cart in sessionStorage.
The Config page (`/`) does not initialize analytics SDKs or emit `page_view`; GA4 auto page views are disabled so route page views come from the app's route tracking on non-config pages.
GTM: `dataLayer.push({ecommerce:null})` then `dataLayer.push({event, ecommerce:{...}})`.

## Backend
- GET/PUT `/api/config` — singleton doc in `analytics_config` (key="active"): platforms[{platform, analytics_id, extra}], custom_params[{key,value}], user_properties[{key,value}], configured, updated_at. Duplicate platforms → 400.
- POST `/api/orders` — computes subtotal, currency IDR, shipping (Standard 0 / Express 150000), tax 11%, total, transaction_id `ORD-YYYYMMDD-XXXXXX`.
- GET `/api/orders/{id}` — 404 if missing.

## Consent mode (require_consent, default true)
- Banner (bottom-left) on store pages until visitor chooses Accept all / Reject all / Customize (Analytics, Marketing toggles). Choice in localStorage `aura.consent.v1` (per browser); header cookie pill reopens it.
- Google (GA4/GTM): always loaded with `gtag('consent','default', all denied)` → cookieless pings; `gtag('consent','update', …)` on choice.
- Analytics category: Mixpanel, Amplitude, PostHog, Umami. Marketing: Meta Pixel, TikTok, LinkedIn. Not loaded until granted; events before the choice are HELD and released on accept / dropped on reject. Revoking an already-loaded SDK reloads the page.
- Log rows `consent_update` and `user_properties` (each platform's profile method: gtag set user_properties, dataLayer user_properties, mixpanel.identify+people.set, amplitude Identify, posthog.identify/setPersonProperties, umami.identify, Meta advanced matching in fbq init (mapped keys only), ttq.identify (mapped keys only), LinkedIn none).

## Network Hit Inspector (lib/netmon.ts)
Patches fetch/XHR/sendBeacon + PerformanceObserver(resource) and matches vendor endpoints + event name in URL/body. Per platform per event light: green sent, amber pending, grey held, red not_seen(10s)/blocked/dropped, dark-grey n/a (no request expected). Fake IDs: PostHog never sends (remote config fails) → red, which is truthful.

## Added platforms (16 total)
Matomo (_paq, site ID ≥1 char, Matomo URL extra; ecommerce API: setEcommerceView / trackEcommerceCartUpdate / trackEcommerceOrder, else trackEvent; profile = setUserId), Simple Analytics (sa_event, hostname id, no profiles), Plausible (plausible(name,{props,revenue}), domain id, no profiles), Rybbit (rybbit.event / identify, site id ≥1), Adobe Analytics Web SDK (alloy sendEvent XDM commerce.* events, datastream id + org id extra, identityMap profile), Braze (logCustomEvent / logPurchase, changeUser + setCustomUserAttribute/setHomeCity, endpoint extra), MoEngage (track_event, add_unique_user_id + add_user_attribute, DC extra). Categories: Braze/MoEngage = marketing, others analytics.
Icons: simple-icons for Matomo/Simple Analytics/Plausible; custom SVG marks for Adobe, Braze, MoEngage, Rybbit.

## Ad Blocker Simulator
Dock header shield button → panel of active platforms; toggled ones (localStorage `aura.adblock.sim`) have fetch/XHR/sendBeacon/img requests rejected (ERR_BLOCKED_BY_CLIENT) → lights red 'blocked'. Also "Reset consent" button (clears consent + log, reloads).

## Consent Event Replay
Dock header history button → dialog table: rows = events chronologically, columns = platforms, consent_update rows are blue dividers. Cells: Received, Released (held then sent after consent), Cookieless ping (Google before consent), Held, Dropped, Blocked, Not seen, n/a. Summary row: received before (+released) → after, ✕ lost.

## Segment, Clarity, Fullstory + Session replay toggles
- Segment (write key; analytics.js; Ecommerce Spec names: Product List Viewed, Product Clicked, Product Viewed, Product Added, Checkout Started, Checkout Step Completed, Payment Info Entered, Order Completed; identify(uid, traits)).
- Microsoft Clarity (project ID; clarity('event', name) + scalar params as clarity('set') tags; identify + set for user props).
- Fullstory (org ID; FS v2; FS('trackEvent'), FS('setIdentity', {uid, properties})).
- PlatformSetting.session_replay (Optional bool; null = default). Replay-capable: clarity (default on; off → clarity('stop')), fullstory (default on; off → _fs_capture_on_startup=false), mixpanel (record_sessions_percent 100/0), amplitude (Session Replay plugin), posthog (disable_session_recording), matomo (HeatmapSessionRecording::disable). Toggle on each enabled card on Config.

## OpenAI Ads Pixel, Snowplow, Tealium, Treasure Data, Triple Whale, Elevar (25 platforms)
- OpenAI (oaiq init/measure; product_viewed, add_to_cart, checkout_started, order_created, type 'contents', amount ×100 minor units; other events not sent), Snowplow (sp.js v3, collector = ID, appId extra; trackStructEvent; setUserId), Tealium (ID "account/profile/env"; utag.link UDO with product_* arrays; utag_data seeded with user props), Treasure Data (td-js-sdk; trackEvent('ecommerce_events'); td.set('$global', user)), Triple Whale (TriplePixel AddToCart/Purchase/custom; needs loader URL extra else queued locally → n/a), Elevar (ElevarDataLayer dl_* events + dl_user_data; script URL extra).
- Categories: tealium/segment/treasuredata/snowplow/elevar under "Tag management, CDP & data pipelines"; openai/triplewhale under ads.
## Replay sample rate + REC badge
- PlatformSetting.replay_sample (0–100, default 100). Mixpanel/Amplitude use native sampling; PostHog/Clarity/Fullstory/Matomo roll once per browser session (sessionStorage `aura.replay.<platform>` = "rate:0|1").
- Header shows pulsing "REC" badge + icons for platforms loaded AND recording this session (respects consent).

## Piwik PRO, Heap (27 platforms), replay links, presets
- Piwik PRO: _paq + ppms.js/ppms.php (extra = account URL); ecommerceProductDetailView / ecommerceAddToCart / ecommerceOrder, else trackEvent; setUserId. Mutually exclusive with Matomo (shared _paq) — Config auto-disables the other.
- Heap v5 snippet: heap.track(flat props), identify + addUserProperties. Product analytics group.
- Insights cookie reference includes Adobe Analytics `s_*`, MoEngage `moe_*`, Heap `_hp5_meta`/`_hp5_event_props`/`_hp5_let` and legacy `_hp2_*`, and Piwik PRO `_pk_*` names shared with Matomo plus Piwik PRO Tag Manager state.
- Event dock "Session replays" panel (polls every 4s while open): PostHog get_session_replay_url, Mixpanel get_session_replay_url / $mp_replay_id, Amplitude replay id, Clarity metadata → clarity.microsoft.com/player URL, Fullstory getSessionAsync url, Matomo visitor id. Expanded event shows "Recorded in replay" + link for that platform.
- Demo presets (lib/presets.ts): Shopify DTC, Product-led growth, Enterprise retail, Privacy-first EU, Southeast Asia growth — fill draft (platforms, placeholder IDs, replay+sample, params, user props, consent); user still clicks Activate.

## Google Tag Gateway
- Optional for GA4, Google Ads, and GTM. The configured HTTPS base URL is used for first-party `gtag/js` and `gtm.js` loaders. CDN/load-balancer proxying must be configured separately; this app does not set it up, and some measurement requests can still go directly to Google.
