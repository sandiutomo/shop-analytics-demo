"""Google Tag Gateway proxy helpers (routers/gateway.py).

Pure-function tests: header building, tag resolution, fps host derivation.
The live /metrics/healthy + validate_geo checks run against a deployed
backend (Vercel supplies the x-vercel-ip-* geo headers used in prod).
"""

from routers.gateway import fps_host_for, geo_headers_from, pick_tag_id, valid_tag_id


def test_fps_host_for():
    assert fps_host_for("G-D2CGQ5FX1Y") == "g-d2cgq5fx1y.fps.goog"
    assert fps_host_for("GTM-ABC123") == "gtm-abc123.fps.goog"
    assert fps_host_for("AW-123456789") == "aw-123456789.fps.goog"


def test_valid_tag_id():
    assert valid_tag_id("G-D2CGQ5FX1Y") == "G-D2CGQ5FX1Y"
    assert valid_tag_id(" G-ABC ") == "G-ABC"
    assert valid_tag_id("not-a-tag") is None
    assert valid_tag_id("") is None
    assert valid_tag_id(None) is None


def test_pick_tag_id_precedence():
    # Loader hits carry ?id=, collect hits carry ?tid=, saved config is fallback.
    assert pick_tag_id({"id": "GTM-ABC", "tid": "G-XYZ"}, "G-CONFIG") == "GTM-ABC"
    assert pick_tag_id({"tid": "G-XYZ"}, "G-CONFIG") == "G-XYZ"
    assert pick_tag_id({"tid": "bogus"}, "G-CONFIG") == "G-CONFIG"
    assert pick_tag_id({}, None) is None


def test_geo_headers_from_vercel():
    headers = {
        "x-vercel-ip-country": "ID",
        "x-vercel-ip-country-region": "JK",
        "x-vercel-ip-city": "Jakarta%20Selatan",
        "x-vercel-ip-latitude": "-6.2088",
        "x-vercel-ip-longitude": "106.8456",
    }
    assert geo_headers_from(headers) == {
        "X-Forwarded-Country": "ID",
        "X-Forwarded-Region": "JK",
        "X-Forwarded-Geolocation": "latlong=-6.2088,106.8456;city=Jakarta Selatan",
    }


def test_geo_headers_dev_fallback_outside_vercel():
    # Local/dev preview injects geo so GTG validation passes without Vercel headers.
    assert geo_headers_from({}) == {
        "X-Forwarded-Country": "ID",
        "X-Forwarded-Region": "ID-JK",
        "X-Forwarded-Geolocation": "latlong=-6.2088,106.8456;city=Jakarta",
    }
    assert geo_headers_from({"x-vercel-ip-city": "Bandung"}) == {"X-Forwarded-Geolocation": "city=Bandung"}
    # Client-supplied geo headers must never be trusted through.
    assert geo_headers_from({"x-forwarded-country": "US"}) == geo_headers_from({})
