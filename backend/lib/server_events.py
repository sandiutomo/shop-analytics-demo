"""Server-side measurement senders (Meta CAPI, TikTok Events API, GA4 MP, Mixpanel Track,
Amplitude HTTP API, PostHog Capture, Braze REST, Umami Send, Adobe Edge interact).

Builders are pure functions: canonical demo event + params in, vendor HTTP request out.
A token is never placed in a recorded payload: Meta/GA4 tokens ride the request URL and
the redacted endpoint replaces them with ***. Dummy tokens are sent as-is: the vendor
rejects them, exactly like a fake pixel ID in the browser. Amplitude/PostHog/Umami/Adobe
use the analytics_id itself as their credential (it is already public in the browser tag),
so recording it in the payload leaks nothing beyond what the page already exposes.
"""

import base64
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlsplit

import httpx

SERVER_PLATFORMS = {"fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe", "heap", "rybbit", "spotify_conversions", "spotify"}

FB_STANDARD = {
    "page_view": "PageView",
    "view_item": "ViewContent",
    "add_to_cart": "AddToCart",
    "begin_checkout": "InitiateCheckout",
    "add_payment_info": "AddPaymentInfo",
    "purchase": "Purchase",
}
TIKTOK_STANDARD = {
    "page_view": "PageVisit",
    "view_item": "ViewContent",
    "add_to_cart": "AddToCart",
    "begin_checkout": "InitiateCheckout",
    "add_payment_info": "AddPaymentInfo",
    "purchase": "Purchase",
}
META_ENDPOINT = "https://graph.facebook.com/v21.0/{pixel_id}/events"
TIKTOK_ENDPOINT = "https://business-api.tiktok.com/openapi/v1.3/event/track/"
GA4_ENDPOINT = "https://www.google-analytics.com/mp/collect"
MIXPANEL_ENDPOINT = "https://api.mixpanel.com/track"
AMPLITUDE_ENDPOINT = "https://api2.amplitude.com/2/httpapi"
BRAZE_DEFAULT_HOST = "https://rest.iad-01.braze.com"
UMAMI_DEFAULT_HOST = "https://cloud.umami.is"
POSTHOG_DEFAULT_HOST = "https://us.i.posthog.com"
ADOBE_ENDPOINT = "https://edge.adobedc.net/v2/interact"
HEAP_ENDPOINT = "https://heapanalytics.com/api/track"
HEAP_EU_ENDPOINT = "https://c.eu.heap-api.com/api/track"
RYBBIT_DEFAULT_HOST = "https://app.rybbit.io"
SPOTIFY_CONVERSIONS_ENDPOINT = "https://capi.spotify.com/capi-direct/events/"
# Spotify CAPI event_name is a fixed enum, not the demo's canonical event names.
SPOTIFY_EVENTS = {
    "page_view": "VIEW",
    "view_item": "PRODUCT",
    "add_to_cart": "ADD_TO_CART",
    "begin_checkout": "CHECK_OUT",
    "add_payment_info": "CHECK_OUT",
    "purchase": "PURCHASE",
    "lead": "LEAD",
    "sign_up": "SIGN_UP",
}
SPOTIFY_ALLOWED_EVENTS = set(SPOTIFY_EVENTS.values()) | {
    "CUSTOM_EVENT_1", "CUSTOM_EVENT_2", "CUSTOM_EVENT_3", "CUSTOM_EVENT_4", "CUSTOM_EVENT_5",
}
# Mirrors the frontend Adobe dispatch mapping (commerce.* eventTypes).
ADOBE_XDM = {
    "view_item": "productViews",
    "add_to_cart": "productListAdds",
    "begin_checkout": "checkouts",
    "purchase": "purchases",
    "view_item_list": "productListViews",
}


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def normalize_email(value) -> Optional[str]:
    if not isinstance(value, str):
        return None
    out = value.strip().lower()
    return out or None


def normalize_phone(value) -> Optional[str]:
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return None
    # E.164-like: already includes country code (e.g. 62..., +62...).
    if raw.startswith("+") or raw.startswith("00") or (not raw.startswith("0") and len(digits) >= 10):
        digits = digits.lstrip("0") if raw.startswith("00") else digits
        return digits if 8 <= len(digits) <= 15 else None
    # Local Indonesian format (0xxx...) common in this demo; convert to 62.
    if raw.startswith("0"):
        digits = "62" + digits.lstrip("0")
        return digits if 8 <= len(digits) <= 15 else None
    return digits if 8 <= len(digits) <= 15 else None


_NAME_PUNCT = re.compile(r"[\s!\"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~]")


def normalize_name(value) -> Optional[str]:
    if not isinstance(value, str):
        return None
    out = _NAME_PUNCT.sub("", value.lower())
    return out or None


def _pick(match: dict, *keys):
    for key in keys:
        if match.get(key) not in (None, ""):
            return match[key]
    return None


def match_dict(match_data) -> dict:
    """Saved Customer match data (key/value rows) as a lookup dict with lowercase keys."""
    out = {}
    for row in match_data or []:
        if isinstance(row, dict) and row.get("key") is not None:
            out[str(row["key"]).strip().lower()] = row.get("value", "")
    return out


def hashed_match(match_data) -> dict:
    """SHA-256 hashed match identifiers under canonical short keys (em/ph/fn/...).

    Normalization mirrors frontend/src/lib/advancedMatching.ts exactly.
    Plain values never leave this module for Meta/TikTok/GA4 payloads.
    """
    m = match_dict(match_data)
    out = {}
    email = normalize_email(_pick(m, "em", "email"))
    if email:
        out["em"] = _sha256(email)
    phone = normalize_phone(_pick(m, "ph", "phone", "phone_number", "pn"))
    if phone:
        out["ph"] = _sha256(phone)
    first = normalize_name(_pick(m, "fn", "first_name"))
    if first:
        out["fn"] = _sha256(first)
    last = normalize_name(_pick(m, "ln", "last_name"))
    if last:
        out["ln"] = _sha256(last)
    for short, keys in (("ct", ("ct", "city")), ("st", ("st", "state", "region"))):
        plain = _pick(m, *keys)
        if isinstance(plain, str) and plain.strip():
            out[short] = _sha256(plain.strip().lower())
    postal = _pick(m, "zp", "postal_code", "zip")
    if isinstance(postal, str) and postal.strip():
        out["zp"] = _sha256(postal.strip())
    country = _pick(m, "country")
    if isinstance(country, str) and country.strip():
        out["country"] = _sha256(country.strip().lower())
    external = _pick(m, "external_id", "user_id")
    if isinstance(external, str) and external.strip():
        out["external_id"] = _sha256(external.strip())
    return out


def hashed_ec_user_data(ud) -> dict:
    """Hash relayed Google user_data (plain checkout object from the browser) for GA4 MP.

    Mirrors browser Enhanced Conversions sourcing: the frontend only relays
    user_data from checkout entry onward (attachableUserData gate), so server
    EC starts at checkout exactly like the tag. Values are normalized then
    SHA-256 hashed here; plain values never enter the vendor payload.
    """
    if not isinstance(ud, dict):
        return {}
    out = {}
    email = normalize_email(ud.get("email"))
    if email:
        out["sha256_email_address"] = _sha256(email)
    raw_phone = ud.get("phone_number") or ud.get("phone")
    if isinstance(raw_phone, str) and raw_phone.strip():
        digits = normalize_phone(raw_phone)
        if digits:
            # Google hashes the E.164 form (with +) for user-provided phone data.
            out["sha256_phone_number"] = _sha256(f"+{digits}")
    # MP top-level user_data accepts only hashed email/phone (name/address
    # hashed fields exist in gtag's em param but fail MP payload parsing).
    return out


def hashed_meta_checkout_user_data(ud) -> dict:
    """Hash relayed checkout contact data for Meta CAPI user_data.

    Meta contact identifiers do not exist before checkout (the form collects
    them), so they are sourced ONLY from the relayed checkout user_data the
    browser attaches from checkout entry onward (mirrors GA4 EC sourcing):
    Config match rows carry no Meta contact data on pre-checkout events.
    external_id is separate: known at load, sent on every event from the
    match rows via hashed_match.
    """
    if not isinstance(ud, dict):
        return {}
    out = {}
    email = normalize_email(ud.get("email"))
    if email:
        out["em"] = _sha256(email)
    raw_phone = ud.get("phone_number") or ud.get("phone")
    if isinstance(raw_phone, str) and raw_phone.strip():
        digits = normalize_phone(raw_phone)
        if digits:
            out["ph"] = _sha256(digits)
    address = ud.get("address") if isinstance(ud.get("address"), dict) else {}
    first = normalize_name(address.get("first_name"))
    if first:
        out["fn"] = _sha256(first)
    last = normalize_name(address.get("last_name"))
    if last:
        out["ln"] = _sha256(last)
    city = address.get("city")
    if isinstance(city, str) and city.strip():
        out["ct"] = _sha256(city.strip().lower())
    postal = address.get("postal_code")
    if isinstance(postal, str) and postal.strip():
        out["zp"] = _sha256(postal.strip())
    country = address.get("country")
    if isinstance(country, str) and country.strip():
        out["country"] = _sha256(country.strip().lower())
    return out


def pascal(name: str) -> str:
    return "".join(part[:1].upper() + part[1:] for part in name.split("_") if part)


def split_items(params: dict):
    items = params.get("items") if isinstance(params.get("items"), list) else []
    rest = {k: v for k, v in params.items() if k not in ("items", "user_data")}
    return items, rest


def _contents(items):
    return [
        {"id": str(i.get("item_id", "")), "quantity": i.get("quantity", 1), "item_price": i.get("price", 0)}
        for i in items
        if isinstance(i, dict)
    ]


def _flat_props(rest, items):
    """Scalar event properties for APIs that reject nested values (Amplitude/PostHog/Umami/Braze events).

    Null values are dropped: strict vendors (Amplitude, Umami) reject null property
    values outright, and an absent optional field carries the same meaning.
    """
    props = {k: v for k, v in rest.items() if v is not None}
    if items:
        props["item_ids"] = ",".join(str(i.get("item_id", "")) for i in items if isinstance(i, dict))
        props["item_count"] = sum(int(i.get("quantity", 0) or 0) for i in items if isinstance(i, dict))
    return props


def _iso(event_time: int) -> str:
    return datetime.fromtimestamp(event_time, timezone.utc).isoformat()


def _posthog_host(extra) -> str:
    # Extra mirrors the browser config: endpoint URL and/or group spec joined by "|".
    for part in (extra or "").split("|"):
        part = part.strip()
        if part.startswith("http://") or part.startswith("https://"):
            return part.rstrip("/")
    return POSTHOG_DEFAULT_HOST


def _script_origin(extra, default: str) -> str:
    raw = (extra or "").strip()
    if not raw:
        return default
    parsed = urlsplit(raw if "://" in raw else f"https://{raw}")
    return f"{parsed.scheme}://{parsed.netloc}" if parsed.netloc else default


def _braze_rest_host(extra) -> str:
    # The browser extra is the Web SDK endpoint (sdk.<instance>.braze.com); the REST
    # API lives on the matching rest.<instance> host.
    raw = (extra or "").strip()
    if not raw:
        return BRAZE_DEFAULT_HOST
    parsed = urlsplit(raw if "://" in raw else f"https://{raw}")
    host = parsed.netloc or parsed.path.split("/")[0]
    if host.startswith("sdk."):
        host = "rest." + host[len("sdk."):]
    return f"https://{host}" if host else BRAZE_DEFAULT_HOST


def build_send(
    platform: str,
    analytics_id: str,
    token: Optional[str],
    name: str,
    params: dict,
    *,
    event_id: str,
    page_url: Optional[str],
    ip: Optional[str],
    user_agent: Optional[str],
    identity: dict,
    match_data,
    user_data_enabled: bool,
    event_time: Optional[int] = None,
    debug: bool = False,
    consent: Optional[dict] = None,
    test_event_code: Optional[str] = None,
    extra: Optional[str] = None,
):
    """Build one vendor request. Returns dict(url, query, headers, body, vendor_event_name,
    endpoint) where endpoint is token-redacted. Raises ValueError when a required
    identifier is missing (GA4 client_id)."""
    if platform not in SERVER_PLATFORMS:
        raise ValueError(f"Server mode is not available for {platform}")
    event_time = event_time or int(time.time())
    items, rest = split_items(params or {})
    hashed = hashed_match(match_data) if user_data_enabled else {}
    identity = identity or {}

    if platform == "fbpixel":
        vendor = FB_STANDARD.get(name, pascal(name))
        user_data = {}
        # Contact identifiers (em/ph/name/address) exist only from checkout on:
        # sourced from the relayed checkout user_data, never from Config match
        # rows on pre-checkout events. external_id (known at load) still rides
        # every event below via hashed_match.
        checkout_hashed = hashed_meta_checkout_user_data(params.get("user_data")) if user_data_enabled else {}
        if checkout_hashed.get("em"):
            user_data["em"] = [checkout_hashed["em"]]
        if checkout_hashed.get("ph"):
            user_data["ph"] = [checkout_hashed["ph"]]
        for key in ("fn", "ln", "ct", "zp", "country"):
            if checkout_hashed.get(key):
                user_data[key] = [checkout_hashed[key]]
        if hashed.get("external_id"):
            user_data["external_id"] = [hashed["external_id"]]
        fbp = identity.get("fbp")
        if fbp:
            user_data["fbp"] = fbp
        fbc = identity.get("fbc")
        if not fbc and identity.get("fbclid"):
            fbc = f"fb.1.{event_time}.{identity['fbclid']}"
        if fbc:
            user_data["fbc"] = fbc
        if ip:
            user_data["client_ip_address"] = ip
        if user_agent:
            user_data["client_user_agent"] = user_agent
        # The relayed checkout user_data is hashed into user_data above; never
        # forward it plain inside custom_data.
        rest = {k: v for k, v in rest.items() if k != "user_data"}
        custom_data = {
            **rest,
            "s2s_event": True,
            "content_type": "product",
            "content_ids": [str(i.get("item_id", "")) for i in items if isinstance(i, dict)],
            "contents": _contents(items),
            "num_items": sum(int(i.get("quantity", 0) or 0) for i in items if isinstance(i, dict)),
        }
        url = META_ENDPOINT.format(pixel_id=analytics_id)
        body = {
            "data": [
                {
                    "event_name": vendor,
                    "event_time": event_time,
                    "event_id": event_id,
                    "action_source": "website",
                    "event_source_url": page_url or "",
                    "user_data": user_data,
                    "custom_data": custom_data,
                }
            ]
        }
        # Test Events routing is a top-level CAPI field (not per-event): with a
        # code, Meta shows the events in Events Manager > Test Events.
        code = (test_event_code or "").strip()
        if code:
            body["test_event_code"] = code
        endpoint = f"{url}?access_token=***" if token else url
        return {"url": url, "query": {"access_token": token} if token else {}, "headers": {}, "body": body, "vendor_event_name": vendor, "endpoint": endpoint}

    if platform == "tiktok":
        vendor = TIKTOK_STANDARD.get(name, pascal(name))
        user = {}
        if hashed.get("em"):
            user["email"] = hashed["em"]
        if hashed.get("ph"):
            user["phone_number"] = hashed["ph"]
        if hashed.get("external_id"):
            user["external_id"] = hashed["external_id"]
        if identity.get("ttp"):
            user["ttp"] = identity["ttp"]
        if identity.get("ttclid"):
            user["ttclid"] = identity["ttclid"]
        if ip:
            user["ip"] = ip
        if user_agent:
            user["user_agent"] = user_agent
        properties = {
            **rest,
            "s2s_event": True,
            "content_type": "product",
            "contents": [
                {
                    "content_id": str(i.get("item_id", "")),
                    "content_name": i.get("item_name", ""),
                    "quantity": i.get("quantity", 1),
                    "price": i.get("price", 0),
                }
                for i in items
                if isinstance(i, dict)
            ],
        }
        body = {
            "event_source": "web",
            "event_source_id": analytics_id,
            "data": [
                {
                    "event": vendor,
                    "event_id": event_id,
                    "event_time": event_time,
                    "user": user,
                    "properties": properties,
                    "page": {"url": page_url or ""},
                }
            ],
        }
        # Test Events routing is a top-level Events API field beside data (like
        # Meta CAPI), not per-event/per-property: with a code, TikTok shows the
        # events in Events Manager > Test Events.
        code = (test_event_code or "").strip()
        if code:
            body["test_event_code"] = code
        return {"url": TIKTOK_ENDPOINT, "query": {}, "headers": {"Access-Token": token or ""}, "body": body, "vendor_event_name": vendor, "endpoint": TIKTOK_ENDPOINT}

    if platform == "ga4":
        client_id = identity.get("ga_client_id") or identity.get("client_id")
        if not client_id:
            raise ValueError("GA4 Measurement Protocol needs a client_id; none was supplied by the browser relay")
        mp_items = []
        for i in items:
            if not isinstance(i, dict):
                continue
            # Null item fields fail MP validation; omit brand/category when absent.
            item = {
                "item_id": str(i.get("item_id", "")),
                "item_name": i.get("item_name", ""),
                "price": i.get("price", 0),
                "quantity": i.get("quantity", 1),
            }
            if i.get("item_brand") is not None:
                item["item_brand"] = i["item_brand"]
            if i.get("item_category") is not None:
                item["item_category"] = i["item_category"]
            mp_items.append(item)
        mp_params = {k: v for k, v in rest.items()}
        # Server-delivery flag so server hits can be filtered/flagged apart from
        # browser-tag hits (e.g. ep.s2s_event=true in DebugView/Realtime).
        mp_params["s2s_event"] = True
        if debug:
            # DebugView visibility comes from event params on the regular
            # /mp/collect endpoint (debug_mode + a positive engagement_time_msec),
            # per Google's verify-implementation guide. The /debug/mp/collect
            # endpoint is only the validation server: it discards the hit and
            # does not validate api_secret/measurement_id, so posting there
            # earns a 200 yet nothing ever appears in DebugView or reports.
            mp_params["debug_mode"] = True
            engagement = mp_params.get("engagement_time_msec")
            if not isinstance(engagement, (int, float)) or engagement <= 0:
                mp_params["engagement_time_msec"] = 100
        if mp_items:
            mp_params["items"] = mp_items
        body = {"client_id": client_id, "events": [{"name": name, "params": mp_params}]}
        if identity.get("user_id"):
            body["user_id"] = identity["user_id"]
        # MP user_data is a top-level body field. Nesting the object inside
        # event params fails validation (unsupported struct value param).
        # EC sourcing mirrors the browser tag: only the relayed checkout
        # user_data (present from checkout entry onward, toggle + consent
        # gated in the browser) is hashed and sent. Config match rows do
        # not feed GA4 EC, and pre-checkout events carry no user_data.
        ec_ud = params.get("user_data") if isinstance(params.get("user_data"), dict) else None
        ec_hashed = hashed_ec_user_data(ec_ud) if user_data_enabled else {}
        if ec_hashed:
            body["user_data"] = ec_hashed
        # MP consent object accepts only ad_user_data/ad_personalization
        # (analytics_storage/ad_storage are invalid fields here and break parsing).
        if consent is not None:
            ad_state = "GRANTED" if consent.get("advertising") else "DENIED"
            body["consent"] = {"ad_user_data": ad_state, "ad_personalization": ad_state}
        endpoint = f"{GA4_ENDPOINT}?measurement_id={analytics_id}&api_secret=***" if token else f"{GA4_ENDPOINT}?measurement_id={analytics_id}"
        return {
            "url": GA4_ENDPOINT,
            "query": {"measurement_id": analytics_id, "api_secret": token or ""},
            "headers": {},
            "body": body,
            "vendor_event_name": name,
            "endpoint": endpoint,
        }

    if platform == "amplitude":
        # HTTP API v2: project API key rides the body (it is the public browser key,
        # i.e. the analytics_id). user_id mirrors the demo user profile identity.
        user_id = identity.get("user_id") or identity.get("distinct_id") or event_id
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        if page_url:
            props["$current_url"] = page_url
        body = {
            "api_key": analytics_id,
            "events": [
                {
                    "event_type": name,
                    "user_id": str(user_id),
                    "time": event_time * 1000,
                    "insert_id": event_id,
                    "event_properties": props,
                }
            ],
        }
        return {"url": AMPLITUDE_ENDPOINT, "query": {}, "headers": {}, "body": body, "vendor_event_name": name, "endpoint": AMPLITUDE_ENDPOINT}

    if platform == "posthog":
        # Capture API: the project token is the analytics_id (public browser key).
        # Host comes from the same extra the browser init uses (US/EU ingestion host).
        host = _posthog_host(extra)
        distinct_id = identity.get("distinct_id") or identity.get("user_id") or event_id
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        props["$lib"] = "shop-analytics-demo (server)"
        if page_url:
            props["$current_url"] = page_url
        body = {
            "api_key": analytics_id,
            "event": name,
            "distinct_id": str(distinct_id),
            "timestamp": _iso(event_time),
            "properties": props,
        }
        endpoint = f"{host}/capture/"
        return {"url": endpoint, "query": {}, "headers": {}, "body": body, "vendor_event_name": name, "endpoint": endpoint}

    if platform == "umami":
        # Send API: no credential beyond the public website ID. Script is always
        # cloud.umami.is in this demo, but keep host derivation for compatibility.
        host = _script_origin(extra, UMAMI_DEFAULT_HOST)
        parsed = urlsplit(page_url or "")
        path = (parsed.path or "/") + (f"?{parsed.query}" if parsed.query else "")
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        # Umami Revenue insight expects `revenue` + `currency` in event data.
        if "revenue" not in props and props.get("value") not in (None, ""):
            try:
                props["revenue"] = float(props["value"])
            except (TypeError, ValueError):
                pass
        currency = props.get("currency")
        if isinstance(currency, str) and currency:
            props["currency"] = currency.upper()
        payload = {"website": analytics_id, "name": name, "url": path, "data": props}
        if parsed.hostname:
            payload["hostname"] = parsed.hostname
        body = {"type": "event", "payload": payload}
        endpoint = f"{host}/api/send"
        # Umami rejects server-side requests without a valid User-Agent.
        headers = {"User-Agent": (user_agent or "shop-analytics-demo/1.0")[:512]}
        return {"url": endpoint, "query": {}, "headers": headers, "body": body, "vendor_event_name": name, "endpoint": endpoint}

    if platform == "braze":
        # REST /users/track: server API key (the saved token) rides the Authorization
        # header. Purchase mirrors the browser logPurchase-per-item calls; every
        # other event is a custom event. The user alias uses the demo user_id when
        # identified, else the minted anonymous distinct_id the relay always sends.
        host = _braze_rest_host(extra)
        external_id = identity.get("user_id") or identity.get("distinct_id") or event_id
        user_alias = {"alias_name": "user_id", "external_id": str(external_id)}
        endpoint = f"{host}/users/track"
        headers = {"Authorization": f"Bearer {token or ''}"}
        if name == "purchase" and items:
            props = _flat_props(rest, [])
            props["s2s_event"] = True
            # Braze identifies the profile per object: user_alias rides each
            # purchase/event object, never top-level (OpenAPI: one primary
            # identifier per request object).
            body = {
                "purchases": [
                    {
                        "product_id": str(i.get("item_id", "")),
                        "time": _iso(event_time),
                        "price": i.get("price", 0),
                        "currency": rest.get("currency", "IDR"),
                        "quantity": i.get("quantity", 1),
                        "user_alias": user_alias,
                        "properties": props,
                    }
                    for i in items
                    if isinstance(i, dict)
                ],
            }
            return {"url": endpoint, "query": {}, "headers": headers, "body": body, "vendor_event_name": name, "endpoint": endpoint}
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        body = {
            "events": [
                {
                    "name": name,
                    "time": _iso(event_time),
                    "user_alias": user_alias,
                    "properties": props,
                }
            ]
        }
        return {"url": endpoint, "query": {}, "headers": headers, "body": body, "vendor_event_name": name, "endpoint": endpoint}

    if platform == "adobe":
        # Web SDK (Alloy) server-side path: POST the same XDM event the browser
        # alloy("sendEvent") call builds to the Edge interact endpoint. The
        # datastream config ID (the analytics_id, public in the browser tag) rides
        # the x-adobe-edge-configuration-id header; anonymous collection needs no
        # IMS token, so no separate credential is saved for Adobe.
        key = ADOBE_XDM.get(name)
        # Same eventType mapping as the browser Alloy dispatch (commerce.* for
        # mapped ecommerce events, aura.<name> otherwise): server mirrors browser.
        event_type = f"commerce.{key}" if key else f"aura.{name}"
        xdm = {
            "eventType": event_type,
            "web": {
                "webPageDetails": {"name": name, **({"URL": page_url} if page_url else {})},
                "webInteraction": {"name": name, "type": "other"},
            },
            "productListItems": [
                {
                    "SKU": str(i.get("item_id", "")),
                    "name": i.get("item_name", ""),
                    "quantity": i.get("quantity", 1),
                    "priceTotal": (i.get("price", 0) or 0) * (i.get("quantity", 1) or 1),
                    "currencyCode": rest.get("currency"),
                }
                for i in items
                if isinstance(i, dict)
            ],
        }
        if key:
            # commerce.order is a sibling of commerce.purchases (same placement
            # as the browser dispatch), not nested inside the purchases object.
            xdm["commerce"] = {key: {"value": 1}}
            if name == "purchase":
                xdm["commerce"]["order"] = {
                    "purchaseID": rest.get("transaction_id"),
                    "priceTotal": rest.get("value"),
                    "currencyCode": rest.get("currency"),
                }
        body = {
            "events": [
                {
                    "xdm": xdm,
                    "data": {**rest, "eventName": name, "s2s_event": True},
                    "eventType": event_type,
                    "originalSystem": "HTTP",
                }
            ]
        }
        headers = {"x-adobe-edge-configuration-id": analytics_id}
        return {"url": ADOBE_ENDPOINT, "query": {}, "headers": headers, "body": body, "vendor_event_name": event_type, "endpoint": ADOBE_ENDPOINT}

    if platform == "heap":
        # Heap Track API (server-side). Requires app_id + event + identity OR user_id (not both).
        # Demo prefers user_id when identified, else a stable anonymous distinct_id.
        # EU endpoint selected by extra=="eu" or custom https://.../api/track base.
        extra_raw = (extra or "").strip()
        if extra_raw.startswith("http://") or extra_raw.startswith("https://"):
            endpoint = extra_raw.rstrip("/")
        elif extra_raw.lower() in {"eu", "c.eu", "eu.heap-api.com"}:
            endpoint = HEAP_EU_ENDPOINT
        else:
            endpoint = HEAP_ENDPOINT
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        if page_url:
            props["page_url"] = page_url
        body = {
            "app_id": analytics_id,
            "event": name,
            "properties": props,
            "timestamp": _iso(event_time),
            "idempotency_key": event_id,
        }
        user_id = identity.get("user_id")
        if user_id:
            body["identity"] = str(user_id)
        else:
            body["identity"] = str(identity.get("distinct_id") or event_id)
        return {"url": endpoint, "query": {}, "headers": {}, "body": body, "vendor_event_name": name, "endpoint": endpoint}

    if platform == "rybbit":
        # Rybbit server-side tracking: POST /api/track JSON.
        # With a qualifying Bearer API key, ip_address/user_agent are used for
        # visitor attribution and geolocation; without it they are ignored.
        host = _script_origin(extra, RYBBIT_DEFAULT_HOST)
        endpoint = f"{host}/api/track"
        props = _flat_props(rest, items)
        props["s2s_event"] = True
        body = {
            "site_id": str(analytics_id),
            "type": "custom_event",
            "pathname": (urlsplit(page_url or "").path or "/"),
            "event_name": name,
            "properties": json.dumps(props, separators=(",", ":")),
        }
        query = (urlsplit(page_url or "").query or "").strip()
        if query:
            body["querystring"] = f"?{query}"
        hostname = urlsplit(page_url or "").hostname
        if hostname:
            body["hostname"] = hostname
        if page_url:
            body["page_title"] = name
        user_id = identity.get("user_id")
        if user_id:
            body["user_id"] = str(user_id)
        distinct = identity.get("distinct_id")
        if distinct:
            body["anonymous_id"] = str(distinct)
        if token and ip:
            body["ip_address"] = ip
        if token and user_agent:
            body["user_agent"] = user_agent[:512]
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return {"url": endpoint, "query": {}, "headers": headers, "body": body, "vendor_event_name": name, "endpoint": endpoint, "require_success_true": True}

    if platform in ("spotify_conversions", "spotify"):
        # Spotify Conversions API (docs: capi.spotify.com/capi-direct/events/).
        # analytics_id is the CAPI Connection ID; token is the long-lived CAPI token.
        # Advanced matching = SHA-256 email/phone + device ID + client IP; at least
        # one identifier is required by Spotify. No test event code exists in CAPI.
        endpoint = SPOTIFY_CONVERSIONS_ENDPOINT
        # Browser pixel ID stays in analytics_id; CAPI uses the separate
        # Connection ID from the Config extra field when present.
        connection_id = (extra or "").strip() or analytics_id
        event_name = SPOTIFY_EVENTS.get(name, name.upper())
        if event_name not in SPOTIFY_ALLOWED_EVENTS:
            event_name = "CUSTOM_EVENT_1"

        user_data = {}
        if user_data_enabled:
            # Checkout contact data is the advanced-matching source. Config match
            # rows also carry em/ph, known at load, as a fallback.
            checkout = hashed_meta_checkout_user_data(params.get("user_data"))
            emails = []
            for value in (checkout.get("em"), hashed.get("em")):
                if value and value not in emails:
                    emails.append(value)
            if emails:
                user_data["hashed_emails"] = emails
            phone = checkout.get("ph") or hashed.get("ph")
            if phone:
                user_data["hashed_phone_number"] = phone
            device_id = identity.get("distinct_id") or identity.get("user_id")
            if device_id:
                user_data["device_id"] = _sha256(str(device_id))
        if ip:
            user_data["ip_address"] = ip

        event_details = {}
        currency = params.get("currency")
        amount = params.get("value", params.get("revenue"))
        content_name = params.get("item_name") or (items[0].get("item_name") if items else None)
        if isinstance(currency, str) and currency.strip():
            event_details["currency"] = currency.strip()
        # Revenue attribution needs amount and currency together.
        if event_details.get("currency") and isinstance(amount, (int, float)) and not isinstance(amount, bool):
            event_details["amount"] = float(amount)
        if isinstance(content_name, str) and content_name.strip():
            event_details["content_name"] = content_name.strip()
        if items and items[0].get("item_category"):
            event_details["content_category"] = str(items[0]["item_category"])

        event = {
            "event_name": event_name,
            "event_id": event_id,
            "event_time": _iso(event_time),
            "user_data": user_data,
            "action_source": "WEB",
        }
        if event_details:
            event["event_details"] = event_details
        if page_url and page_url.startswith(("http://", "https://")):
            event["event_source_url"] = page_url
        body = {"conversion_events": {"capi_connection_id": connection_id, "events": [event]}}
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return {"url": endpoint, "query": {}, "headers": headers, "body": body, "vendor_event_name": event_name, "endpoint": endpoint}

    # mixpanel: Track API, the single-event server endpoint the SDKs use. It takes
    # form field data=<base64 JSON event>. /ingest is the bulk multipart upload API
    # and rejects single JSON events. Project token is the analytics_id itself.
    distinct_id = identity.get("distinct_id") or identity.get("user_id") or event_id
    properties = {
        "token": analytics_id,
        "distinct_id": distinct_id,
        "$insert_id": event_id,
        "mp_lib": "shop-analytics-demo (server)",
        **rest,
        "s2s_event": True,
    }
    if items:
        properties["items"] = items
    if page_url:
        properties["$current_url"] = page_url
    body = {"event": name, "properties": properties}
    form = {"data": base64.b64encode(json.dumps(body).encode()).decode()}
    return {"url": MIXPANEL_ENDPOINT, "query": {}, "headers": {}, "form": form, "body": body, "ok_text": "1", "vendor_event_name": name, "endpoint": MIXPANEL_ENDPOINT}


async def send_built(built: dict, transport=None):
    """POST a built request. Returns (http_status_or_None, error_or_None, response_snippet).

    A dummy/invalid token simply earns the vendor's real 4xx: that response is the
    demo's truth, recorded by the caller. The snippet is the vendor response body,
    whitespace-collapsed and truncated, with this request's credentials scrubbed
    out (Braze echoes a rejected API key in its error body).
    Network failure returns (None, message, None).
    Note GA4 /mp/collect always answers 204, so acceptance there is not proof the
    hit was ingested (a wrong api_secret is silently dropped by Google).
    """
    try:
        async with httpx.AsyncClient(timeout=5.0, transport=transport) as client:
            if built.get("form"):
                res = await client.post(built["url"], params=built.get("query") or None, headers=built.get("headers") or None, data=built["form"])
            else:
                res = await client.post(built["url"], params=built.get("query") or None, headers=built.get("headers") or None, json=built["body"])
        snippet = " ".join((res.text or "").split())[:300] or None
        # Some vendors echo the rejected credential in the error body (Braze names
        # the bad API key): scrub every secret carried by this request so the
        # recorded snippet stays token-free.
        if snippet:
            secrets = set()
            for value in (built.get("query") or {}).values():
                if value:
                    secrets.add(str(value))
            for value in (built.get("headers") or {}).values():
                if value:
                    secrets.add(str(value))
                    secrets.add(str(value).removeprefix("Bearer ").strip())
            for secret in sorted(secrets, key=len, reverse=True):
                if secret:
                    snippet = snippet.replace(secret, "***")
        # Mixpanel Track answers HTTP 200 with body "0" on rejection ("1" on accept):
        # normalize a mismatch to 400 so the recorder marks it failed, not sent.
        if built.get("ok_text") is not None and res.text.strip() != built["ok_text"]:
            return 400, None, snippet
        # Rybbit returns JSON success flag (and can 200 on excluded/bot events).
        if built.get("require_success_true") and 200 <= res.status_code < 300:
            try:
                payload = res.json()
            except Exception:
                payload = None
            if isinstance(payload, dict) and payload.get("success") is False:
                return 400, None, snippet
            if isinstance(payload, dict) and payload.get("success") is True and payload.get("message"):
                # Accepted but intentionally not tracked (excluded/limit) — surface as failure for demo clarity.
                return 202, None, snippet
        return res.status_code, None, snippet
    except Exception as exc:  # vendor unreachable/timeout/DNS: the shop flow must not break
        return None, f"{type(exc).__name__}: {exc}"[:300], None
