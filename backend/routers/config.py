from datetime import timezone

from fastapi import APIRouter, HTTPException

from lib.db import db
from models.config import AnalyticsConfig, AnalyticsConfigIn, now_utc

router = APIRouter()
CONFIG_KEY = "active"


def _redact_platforms(platforms):
    """Copy settings for API responses: never leak a server-mode token, only whether one is saved."""
    out = []
    for p in platforms:
        token = (p.server_token or "").strip()
        out.append(p.model_copy(update={"server_token": None, "has_server_token": bool(token)}))
    return out


@router.get("/config", response_model=AnalyticsConfig)
async def get_config():
    doc = await db.analytics_config.find_one({"key": CONFIG_KEY}, {"_id": 0})
    if not doc or "platforms" not in doc:  # none saved yet (or legacy single-platform doc)
        return AnalyticsConfig()
    if doc.get("updated_at"):
        doc["updated_at"] = doc["updated_at"].replace(tzinfo=timezone.utc)
    cfg = AnalyticsConfig(**doc)
    cfg.platforms = _redact_platforms(cfg.platforms)
    return cfg


@router.put("/config", response_model=AnalyticsConfig)
async def save_config(body: AnalyticsConfigIn):
    names = [p.platform for p in body.platforms]
    if len(names) != len(set(names)):
        raise HTTPException(status_code=400, detail="Each platform can only be listed once")
    # An empty incoming server_token means "keep the saved one" (the UI field is
    # write-only: GET never returns it, so a blank field must not wipe it).
    existing = await db.analytics_config.find_one({"key": CONFIG_KEY}, {"_id": 0, "platforms": 1})
    saved_tokens = {}
    if existing and "platforms" in existing:
        for saved in existing["platforms"]:
            token = (saved.get("server_token") or "").strip()
            if token:
                saved_tokens[saved.get("platform")] = token
    platforms = []
    for p in body.platforms:
        token = (p.server_token or "").strip() or saved_tokens.get(p.platform)
        platforms.append(
            p.model_copy(
                update={
                    "analytics_id": p.analytics_id.strip(),
                    "extra": (p.extra or "").strip() or None,
                    "test_event_code": (p.test_event_code or "").strip() or None,
                    "server_token": token or None,
                    "has_server_token": bool(token),
                }
            )
        )
    clean = lambda kvs: [kv.model_copy(update={"key": kv.key.strip()}) for kv in kvs if kv.key.strip()]  # noqa: E731
    cfg = AnalyticsConfig(
        platforms=platforms,
        custom_params=clean(body.custom_params),
        user_properties=clean(body.user_properties),
        customer_match_data=clean(body.customer_match_data),
        require_consent=body.require_consent,
        google_tag_gateway_enabled=body.google_tag_gateway_enabled,
        google_tag_gateway_url=body.google_tag_gateway_url if body.google_tag_gateway_enabled else None,
        configured=True,
        updated_at=now_utc(),
    )
    await db.analytics_config.replace_one(
        {"key": CONFIG_KEY}, {"key": CONFIG_KEY, **cfg.model_dump()}, upsert=True
    )
    return cfg.model_copy(update={"platforms": _redact_platforms(cfg.platforms)})


@router.delete("/config", status_code=204)
async def delete_config():
    # Full demo reset: drop the saved stack entirely (PUT requires >= 1 platform,
    # so an empty-config reset has to go through DELETE). GET then returns the
    # never-configured default and Config re-seeds its demo params/user defaults.
    await db.analytics_config.delete_one({"key": CONFIG_KEY})
