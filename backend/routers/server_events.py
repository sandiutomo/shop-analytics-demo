"""Server-side measurement relay: POST /api/collect.

The browser (Server mode for Meta/TikTok/GA4/Mixpanel/Amplitude/PostHog/Braze/Umami/Adobe) relays each canonical demo
event here instead of loading the vendor SDK. This router re-checks consent,
enriches purchases from the real order record, builds the vendor payload, and
really calls the vendor API with the saved token. A dummy token earns the
vendor's real rejection (4xx): recorded as failed, never faked as sent.
Every attempt is recorded (redacted) in the server_events collection.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from lib.db import db
from lib.server_events import SERVER_PLATFORMS, build_send, send_built
from models.config import SPOTIFY_CONNECTION_ID_RE, PlatformSetting

router = APIRouter()
logger = logging.getLogger(__name__)

PURPOSE_BY_PLATFORM = {
    "fbpixel": "advertising",
    "tiktok": "advertising",
    "ga4": "analytics",
    "mixpanel": "analytics",
    "amplitude": "analytics",
    "posthog": "analytics",
    "braze": "personalization",
    "umami": "analytics",
    "adobe": "analytics",
    "heap": "analytics",
    "rybbit": "analytics",
    "spotify": "advertising",
    "spotify_conversions": "advertising",
}
# Platforms whose credential is the public analytics_id itself (already in the browser
# tag): no separate server token exists, so sends are always attempted like Mixpanel.
ID_IS_CREDENTIAL = {"mixpanel", "amplitude", "posthog", "umami", "adobe", "heap"}


class ConsentSnapshot(BaseModel):
    analytics: bool = False
    advertising: bool = False
    personalization: bool = False


class IdentityHints(BaseModel):
    fbp: Optional[str] = None
    fbc: Optional[str] = None
    ttp: Optional[str] = None
    ttclid: Optional[str] = None
    fbclid: Optional[str] = None
    ga_client_id: Optional[str] = None
    distinct_id: Optional[str] = None
    user_id: Optional[str] = None


class CollectIn(BaseModel):
    platform: Literal["fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe", "heap", "rybbit", "spotify", "spotify_conversions"]
    event_id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=120)
    params: Dict[str, Any] = {}
    page_url: Optional[str] = Field(default=None, max_length=1000)
    require_consent: bool = True
    consent: Optional[ConsentSnapshot] = None
    identity: IdentityHints = IdentityHints()


class ServerEventResult(BaseModel):
    platform: str
    event_id: str
    status: Literal["sent", "failed", "dropped", "skipped"]
    http_status: Optional[int] = None
    endpoint: Optional[str] = None
    vendor_event_name: Optional[str] = None
    payload: Optional[Any] = None
    note: Optional[str] = None
    vendor_response: Optional[str] = None  # vendor error body snippet on rejection (token-free)


async def _record(doc: dict) -> None:
    try:
        await db.server_events.insert_one(doc)
    except Exception as exc:  # recording must never break the shop flow
        logger.warning("server_events record failed: %s", exc)


async def _saved_setting(platform: str):
    doc = await db.analytics_config.find_one({"key": "active"}, {"_id": 0})
    if not doc:
        return None, doc
    for raw in doc.get("platforms", []):
        try:
            setting = PlatformSetting(**raw)
        except Exception:
            continue
        if setting.platform == platform:
            return setting, doc
    return None, doc


async def _enrich_purchase(params: dict) -> dict:
    """Purchases are rebuilt from the stored order: browser-supplied money values lose."""
    transaction_id = params.get("transaction_id")
    if not transaction_id:
        return params
    try:
        order = await db.orders.find_one({"transaction_id": transaction_id}, {"_id": 0})
    except Exception:
        order = None
    if not order:
        return params
    enriched = dict(params)
    enriched["currency"] = order.get("currency", "IDR")
    enriched["value"] = order.get("total")
    enriched["tax"] = order.get("tax")
    enriched["shipping"] = order.get("shipping_cost")
    if order.get("coupon"):
        enriched["coupon"] = order["coupon"]
    items = []
    for item in order.get("items", []):
        items.append(
            {
                "item_id": str(item.get("item_id", "")),
                "item_name": item.get("item_name", ""),
                "item_brand": item.get("item_brand"),
                "item_category": item.get("item_category"),
                "price": item.get("price", 0),
                "quantity": item.get("quantity", 1),
            }
        )
    if items:
        enriched["items"] = items
    return enriched


@router.post("/collect", response_model=ServerEventResult)
async def collect(body: CollectIn, request: Request):
    now = datetime.now(timezone.utc)
    setting, config_doc = await _saved_setting(body.platform)
    base_note = None
    if setting is None or not setting.server_mode:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="skipped",
            note="Platform is not in Server mode, so the server sent nothing.",
        )
        await _record({**result.model_dump(), "event_name": body.name, "at": now})
        return result

    purpose = PURPOSE_BY_PLATFORM[body.platform]
    granted = True
    if body.require_consent:
        granted = bool(body.consent and getattr(body.consent, purpose))
    if not granted:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="dropped",
            endpoint=None,
            payload={"event_id": body.event_id, "event_name": body.name, "note": "Consent denied on the server: nothing was sent."},
            note="Consent denied on the server: nothing sent.",
        )
        await _record({**result.model_dump(), "event_name": body.name, "transaction_id": body.params.get("transaction_id"), "at": now})
        return result

    token = (setting.server_token or "").strip() or None
    if body.platform in ID_IS_CREDENTIAL:
        token = setting.analytics_id  # the public ID already is the credential
    elif not token:
        if body.platform == "rybbit":
            token = None  # optional: send without key (attribution weaker; bot classification may apply)
        else:
            base_note = "No token saved in Config: payload built, nothing sent. Save any token (a dummy works) to attempt the call."

    if body.platform in ("spotify", "spotify_conversions") and token and ("://" in token or any(ch.isspace() for ch in token)):
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="skipped",
            note="Saved Spotify token is a URL or has a prefix; paste only the CAPI token string in Config.",
        )
        await _record({**result.model_dump(), "event_name": body.name, "transaction_id": body.params.get("transaction_id"), "at": now})
        return result

    if body.platform in ("spotify", "spotify_conversions"):
        connection_id = (setting.extra or "").strip() or setting.analytics_id.strip()
        if not SPOTIFY_CONNECTION_ID_RE.fullmatch(connection_id):
            result = ServerEventResult(
                platform=body.platform,
                event_id=body.event_id,
                status="skipped",
                note="Saved Spotify CAPI Connection ID is a pixel ID; put the UUID Connection ID in Config's CAPI Connection ID field.",
            )
            await _record({**result.model_dump(), "event_name": body.name, "transaction_id": body.params.get("transaction_id"), "at": now})
            return result

    params = await _enrich_purchase(dict(body.params))
    identity = body.identity.model_dump()
    built = None
    try:
        built = build_send(
            body.platform,
            setting.analytics_id,
            token,
            body.name,
            params,
            event_id=body.event_id,
            page_url=body.page_url,
            ip=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            identity=identity,
            match_data=(config_doc or {}).get("customer_match_data", []),
            user_data_enabled=bool(setting.user_data_enabled),
            debug=bool(setting.debug_mode),
            test_event_code=(setting.test_event_code if body.platform in ("fbpixel", "tiktok") else None),
            extra=setting.extra,
            consent=(
                {"advertising": bool(body.consent.advertising)}
                if (body.require_consent and body.consent)
                else {"advertising": True}
            ),
        )
    except ValueError as exc:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="skipped",
            note=str(exc),
        )
        await _record({**result.model_dump(), "event_name": body.name, "transaction_id": params.get("transaction_id"), "at": now})
        return result

    if base_note:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="skipped",
            endpoint=built["endpoint"],
            vendor_event_name=built["vendor_event_name"],
            payload=built["body"],
            note=base_note,
        )
        await _record({**result.model_dump(), "event_name": body.name, "transaction_id": params.get("transaction_id"), "at": now})
        return result

    http_status, error, snippet = await send_built(built)
    if error:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="failed",
            endpoint=built["endpoint"],
            vendor_event_name=built["vendor_event_name"],
            payload=built["body"],
            note=f"Could not reach the vendor API ({error}).",
        )
    elif 200 <= http_status < 300:
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="sent",
            http_status=http_status,
            endpoint=built["endpoint"],
            vendor_event_name=built["vendor_event_name"],
            payload=built["body"],
            note=(
                "Vendor API accepted it. Sent with test_event_code: check Events Manager Test Events."
                if body.platform in ("fbpixel", "tiktok") and built["body"].get("test_event_code")
                else "Vendor API accepted it."
            ),
        )
    else:
        # The vendor's own error body is the diagnosis (OAuth code, TikTok code +
        # message, or an edge HTML page): record and show it verbatim instead of
        # guessing dummy-token vs real-token causes in copy.
        result = ServerEventResult(
            platform=body.platform,
            event_id=body.event_id,
            status="failed",
            http_status=http_status,
            endpoint=built["endpoint"],
            vendor_event_name=built["vendor_event_name"],
            payload=built["body"],
            vendor_response=snippet,
            note=f"Vendor rejected the call (HTTP {http_status})." + ("" if snippet else " Expected with a dummy token: no real account to store it in."),
        )
    await _record({**result.model_dump(), "event_name": body.name, "transaction_id": params.get("transaction_id"), "at": now})
    return result


@router.get("/server-events")
async def list_server_events(limit: int = 100):
    """Recent server-side sends (already token-redacted at record time), newest first."""
    try:
        docs = await db.server_events.find({}, {"_id": 0}).sort("at", -1).limit(max(1, min(limit, 500))).to_list(limit)
    except Exception as exc:
        logger.warning("server_events list failed: %s", exc)
        return []
    out: List[dict] = []
    for doc in docs:
        doc = dict(doc)
        at = doc.get("at")
        if isinstance(at, datetime):
            doc["at"] = at.isoformat()
        out.append(doc)
    return out
