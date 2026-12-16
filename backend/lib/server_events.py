"""Server-side measurement senders (Meta CAPI, TikTok Events API, GA4 MP, Mixpanel Track).

Builders are pure functions: canonical demo event + params in, vendor HTTP request out.
A token is never placed in a recorded payload: Meta/GA4 tokens ride the request URL and
the redacted endpoint replaces them with ***. Dummy tokens are sent as-is: the vendor
rejects them, exactly like a fake pixel ID in the browser.
"""

import base64
import hashlib
import json
import re
import time
from typing import Optional

import httpx

SERVER_PLATFORMS = {"fbpixel", "tiktok", "ga4", "mixpanel"}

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
    digits = re.sub(r"\D", "", value).lstrip("0")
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
        if hashed.get("em"):
            user_data["em"] = [hashed["em"]]
        if hashed.get("ph"):
            user_data["ph"] = [hashed["ph"]]
        for key in ("fn", "ln", "ct", "st", "zp", "country"):
            if hashed.get(key):
                user_data[key] = [hashed[key]]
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
    whitespace-collapsed and truncated (never contains the token: tokens ride the
    URL query or headers, not the body; error bodies carry vendor codes/messages).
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
        # Mixpanel Track answers HTTP 200 with body "0" on rejection ("1" on accept):
        # normalize a mismatch to 400 so the recorder marks it failed, not sent.
        if built.get("ok_text") is not None and res.text.strip() != built["ok_text"]:
            return 400, None, snippet
        return res.status_code, None, snippet
    except Exception as exc:  # vendor unreachable/timeout/DNS: the shop flow must not break
        return None, f"{type(exc).__name__}: {exc}"[:300], None
