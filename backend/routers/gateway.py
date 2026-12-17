"""Google Tag Gateway proxy: /metrics/* -> https://<tag-id>.fps.goog/metrics/*.

Official self-service GTG ("gateway for advertisers") pattern: the public
measurement path is preserved verbatim on Google's fps.goog origin, which
identifies the tag from the subdomain (g-<id>.fps.goog / gtm-<id>.fps.goog /
aw-<id>.fps.goog: never ALSO send X-Gtg-Tag-Id, fps rejects both). Visitor
geo must be supplied via X-Forwarded-Country/Region/Geolocation headers;
on Vercel those come from the x-vercel-ip-* request headers. Incoming
client-supplied geo headers are stripped (spoof-proof), then ours are set.

Routed in prod by vercel.json (/metrics/(.*) -> backend service, ahead of
the frontend catch-all). Locally: uvicorn serves it directly.
"""

import os
import re
import time
from typing import AsyncGenerator, Mapping, Optional
from urllib.parse import unquote

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

router = APIRouter()

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
TAG_RE = re.compile(r"^(GTM|AW|G|DC)-[A-Za-z0-9]+$")
CACHE_TTL_S = 60.0

# Request headers never forwarded as-is: hop-by-hop, plus anything we set
# ourselves (geo spoofing guard) or that fps rejects in subdomain mode.
_DROP_REQUEST = {
    "host", "connection", "content-length", "transfer-encoding",
    "x-gtg-tag-id", "x-forwarded-country", "x-forwarded-region",
    "x-forwarded-countryregion", "x-forwarded-geolocation",
}
_DROP_RESPONSE = {"content-length", "transfer-encoding", "connection"}


def fps_host_for(tag_id: str) -> str:
    """G-D2CGQ5FX1Y -> g-d2cgq5fx1y.fps.goog; GTM-ABC -> gtm-abc.fps.goog."""
    return f"{tag_id.lower()}.fps.goog"


def valid_tag_id(value: Optional[str]) -> Optional[str]:
    if value and TAG_RE.match(value.strip()):
        return value.strip()
    return None


def pick_tag_id(query: Mapping[str, str], configured: Optional[str]) -> Optional[str]:
    """Loader hits carry ?id=, collect hits carry ?tid=; config is the fallback."""
    return valid_tag_id(query.get("id")) or valid_tag_id(query.get("tid")) or valid_tag_id(configured)


def geo_headers_from(headers: Mapping[str, str]) -> dict:
    """Vercel edge geo headers -> GTG geo headers. Empty outside Vercel."""
    out = {}
    country = headers.get("x-vercel-ip-country")
    region = headers.get("x-vercel-ip-country-region")  # ISO 3166-2 subdivision
    if country:
        out["X-Forwarded-Country"] = country
    if region:
        out["X-Forwarded-Region"] = region
    parts = []
    lat, lon = headers.get("x-vercel-ip-latitude"), headers.get("x-vercel-ip-longitude")
    if lat and lon:
        parts.append(f"latlong={lat},{lon}")
    city = headers.get("x-vercel-ip-city")  # URL-encoded on Vercel
    if city:
        parts.append(f"city={unquote(city)}")
    if parts:
        out["X-Forwarded-Geolocation"] = ";".join(parts)
    # Local/dev fallback: let GTG geo validation pass without Vercel edge headers.
    # Real production geo still comes from Vercel's x-vercel-ip-* headers.
    if not out:
        country = os.environ.get("GTG_FALLBACK_COUNTRY", "ID")
        region = os.environ.get("GTG_FALLBACK_REGION", "ID-JK")
        out["X-Forwarded-Country"] = country
        out["X-Forwarded-Region"] = region
        out["X-Forwarded-Geolocation"] = f"latlong=-6.2088,106.8456;city={os.environ.get('GTG_FALLBACK_CITY', 'Jakarta')}"
    return out


def forward_headers(request: Request) -> dict:
    headers = {k: v for k, v in request.headers.items() if k.lower() not in _DROP_REQUEST}
    headers.update(geo_headers_from(request.headers))
    prior = request.headers.get("x-forwarded-for")
    client_ip = request.client.host if request.client else None
    if prior and client_ip:
        headers["x-forwarded-for"] = f"{prior}, {client_ip}"
    elif client_ip:
        headers["x-forwarded-for"] = client_ip
    return headers


_cache: dict = {"tag_id": None, "expires_at": 0.0}


async def configured_tag_id() -> Optional[str]:
    """Saved GA4 (else GTM, else Ads) id from Config, cached 60s (also caches misses)."""
    now = time.monotonic()
    if now < _cache["expires_at"]:
        return _cache["tag_id"]
    from lib.db import db  # lazy: pure-helper unit tests import this module DB-free

    tag_id = None
    doc = await db.analytics_config.find_one({"key": "active"}, {"platforms": 1})
    for wanted in ("ga4", "gtm", "googleads"):
        for p in (doc or {}).get("platforms") or []:
            if p.get("platform") == wanted:
                tag_id = valid_tag_id(p.get("analytics_id"))
                if tag_id:
                    break
        if tag_id:
            break
    _cache.update(tag_id=tag_id, expires_at=now + CACHE_TTL_S)
    return tag_id


@router.api_route("/metrics", methods=METHODS, include_in_schema=False)
@router.api_route("/metrics/{path:path}", methods=METHODS, include_in_schema=False)
async def gateway_proxy(request: Request):
    tag_id = pick_tag_id(request.query_params, await configured_tag_id())
    if not tag_id:
        return JSONResponse({"error": "Google Tag Gateway: no Google tag configured"}, status_code=404)

    url = f"https://{fps_host_for(tag_id)}{request.url.path}"
    if request.url.query:
        url = f"{url}?{request.url.query}"
    body = await request.body() or None

    client = httpx.AsyncClient(timeout=httpx.Timeout(20.0), follow_redirects=False)
    try:
        upstream_req = client.build_request(request.method, url, headers=forward_headers(request), content=body)
        upstream = await client.send(upstream_req, stream=True)
    except httpx.HTTPError:
        await client.aclose()
        return JSONResponse({"error": "Google Tag Gateway: upstream unreachable"}, status_code=502)

    resp_headers = {k: v for k, v in upstream.headers.items() if k.lower() not in _DROP_RESPONSE}

    async def stream() -> AsyncGenerator[bytes, None]:
        try:
            async for chunk in upstream.aiter_bytes():
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(stream(), status_code=upstream.status_code, headers=resp_headers)
