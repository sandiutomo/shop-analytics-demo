"""Server-side measurement: builders, hashing, config redaction, relay behavior.

Builder/sender tests are pure (httpx MockTransport). Router tests hit the live
server (see conftest) and restore the saved config afterwards: with a dummy
token the real vendor API rejects the call, so the relay records `failed`.
"""

import asyncio
import base64
import hashlib
import json
import unittest

import httpx
import pytest
from pydantic import ValidationError

from lib.server_events import build_send, hashed_match, send_built
from models.config import AnalyticsConfigIn

MATCH = [
    {"key": "em", "value": "Budi@Example.com"},
    {"key": "ph", "value": "+62 812-3456-7890"},
    {"key": "fn", "value": "Budi"},
    {"key": "external_id", "value": "cust_demo_1042"},
]
PURCHASE = {
    "transaction_id": "ORD-TEST-1",
    "value": 1118880,
    "currency": "IDR",
    "items": [{"item_id": "1", "item_name": "Aura Product", "price": 159840, "quantity": 7}],
}


def _build(platform, **kw):
    defaults = dict(
        event_id="evt-test-1",
        page_url="https://shop.example/thank-you/ORD-TEST-1",
        ip="203.0.113.7",
        user_agent="DemoAgent/1.0",
        identity={},
        match_data=MATCH,
        user_data_enabled=True,
    )
    defaults.update(kw)
    return build_send(platform, defaults.pop("analytics_id", "123456789012345"), defaults.pop("token", "dummy-token"), defaults.pop("name", "purchase"), defaults.pop("params", PURCHASE), **defaults)


class HashingTests(unittest.TestCase):
    def test_hashing_mirrors_frontend_normalization(self):
        hashed = hashed_match(MATCH)
        self.assertEqual(hashed["em"], hashlib.sha256(b"budi@example.com").hexdigest())
        self.assertEqual(hashed["ph"], hashlib.sha256(b"6281234567890").hexdigest())
        self.assertEqual(hashed["fn"], hashlib.sha256(b"budi").hexdigest())
        self.assertEqual(hashed["external_id"], hashlib.sha256(b"cust_demo_1042").hexdigest())

    def test_invalid_phone_is_dropped(self):
        self.assertNotIn("ph", hashed_match([{"key": "ph", "value": "123"}]))


class BuilderTests(unittest.TestCase):
    def test_meta_capi_payload_is_hashed_and_token_redacted(self):
        built = _build("fbpixel", identity={"fbclid": "abc123"})
        self.assertIn("access_token=***", built["endpoint"])
        self.assertEqual(built["query"], {"access_token": "dummy-token"})
        self.assertNotIn("dummy-token", repr(built["body"]))
        event = built["body"]["data"][0]
        self.assertEqual(event["event_name"], "Purchase")
        self.assertEqual(event["event_id"], "evt-test-1")
        self.assertEqual(event["user_data"]["em"], [hashlib.sha256(b"budi@example.com").hexdigest()])
        self.assertEqual(event["user_data"]["fbc"], f"fb.1.{event['event_time']}.abc123")
        self.assertEqual(event["custom_data"]["contents"][0]["item_price"], 159840)
        self.assertNotIn("Budi@Example.com", repr(built["body"]))

    def test_meta_without_toggle_sends_no_match_data(self):
        built = _build("fbpixel", user_data_enabled=False)
        self.assertNotIn("em", built["body"]["data"][0]["user_data"])

    def test_meta_test_event_code_rides_top_level_only_when_set(self):
        # Test Events routing is the top-level CAPI field, not a per-event field.
        built = _build("fbpixel", test_event_code="TEST12345")
        self.assertEqual(built["body"]["test_event_code"], "TEST12345")
        self.assertNotIn("test_event_code", built["body"]["data"][0])
        plain = _build("fbpixel")
        self.assertNotIn("test_event_code", plain["body"])

    def test_tiktok_events_api_shape(self):
        built = _build("tiktok", analytics_id="C4DEMO1234567890", identity={"ttclid": "tt-1"})
        self.assertEqual(built["headers"], {"Access-Token": "dummy-token"})
        self.assertNotIn("dummy-token", repr(built["body"]))
        event = built["body"]["data"][0]
        self.assertEqual(event["event"], "Purchase")
        self.assertEqual(event["user"]["ttclid"], "tt-1")
        self.assertEqual(len(event["user"]["email"]), 64)

    def test_tiktok_test_event_code_rides_top_level_only_when_set(self):
        # Like Meta CAPI: top-level beside data, never per-event or in properties.
        built = _build("tiktok", analytics_id="C4DEMO1234567890", test_event_code="TEST12345")
        self.assertEqual(built["body"]["test_event_code"], "TEST12345")
        self.assertNotIn("test_event_code", built["body"]["data"][0])
        self.assertNotIn("test_event_code", built["body"]["data"][0]["properties"])
        plain = _build("tiktok", analytics_id="C4DEMO1234567890")
        self.assertNotIn("test_event_code", plain["body"])

    def test_ga4_requires_client_id_and_hashes_user_data(self):
        with self.assertRaises(ValueError):
            _build("ga4", analytics_id="G-DEMO123456")
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456", "user_id": "cust_demo_1042"})
        self.assertIn("api_secret=***", built["endpoint"])
        self.assertNotIn("dummy-token", repr(built["body"]))
        params = built["body"]["events"][0]["params"]
        self.assertEqual(built["body"]["user_id"], "cust_demo_1042")
        # EC mirrors the browser tag: no relayed checkout user_data (pre-checkout
        # events), no user_data sent, even with Config match rows saved.
        self.assertNotIn("user_data", built["body"])
        self.assertEqual(params["items"][0]["quantity"], 7)
        self.assertNotIn("item_category", params["items"][0])  # absent fields are omitted, never null

        # With relayed checkout user_data: hashed top-level (MP accepts only
        # sha256_email_address/sha256_phone_number), plain values never forwarded.
        checkout = {"email": "Budi@Example.com", "phone_number": "+6281234567890", "address": {"first_name": "Budi", "country": "ID"}}
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"}, params={**PURCHASE, "user_data": checkout})
        self.assertEqual(built["body"]["user_data"]["sha256_email_address"], hashlib.sha256(b"budi@example.com").hexdigest())
        self.assertEqual(built["body"]["user_data"]["sha256_phone_number"], hashlib.sha256(b"+6281234567890").hexdigest())
        self.assertNotIn("user_data", built["body"]["events"][0]["params"])
        self.assertNotIn("Budi@Example.com", repr(built["body"]))
        self.assertNotIn("+6281234567890", repr(built["body"]))

        # Toggle off: relayed user_data is not sent either.
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"}, params={**PURCHASE, "user_data": checkout}, user_data_enabled=False)
        self.assertNotIn("user_data", built["body"])

    def test_ga4_consent_object_uses_ad_keys_only(self):
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"}, consent={"advertising": False})
        self.assertEqual(built["body"]["consent"], {"ad_user_data": "DENIED", "ad_personalization": "DENIED"})

    def test_every_server_payload_flags_s2s_event(self):
        meta = _build("fbpixel")
        self.assertIs(meta["body"]["data"][0]["custom_data"]["s2s_event"], True)
        tiktok = _build("tiktok", analytics_id="C4DEMO1234567890")
        self.assertIs(tiktok["body"]["data"][0]["properties"]["s2s_event"], True)
        ga4 = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"})
        self.assertIs(ga4["body"]["events"][0]["params"]["s2s_event"], True)
        mixpanel = _build("mixpanel", analytics_id="demo-project-token")
        self.assertIs(mixpanel["body"]["properties"]["s2s_event"], True)

    def test_ga4_debug_sets_debug_mode_param_on_regular_endpoint(self):
        # /debug/mp/collect is the validation server only (discards hits, never
        # checks the secret/ID). DebugView visibility instead needs debug_mode
        # plus a positive engagement_time_msec in the params sent to /mp/collect.
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"}, debug=True)
        self.assertEqual(built["url"], "https://www.google-analytics.com/mp/collect")
        self.assertIn("/mp/collect?measurement_id=G-DEMO123456&api_secret=***", built["endpoint"])
        self.assertNotIn("/debug/mp/collect", built["endpoint"])
        self.assertEqual(built["query"], {"measurement_id": "G-DEMO123456", "api_secret": "dummy-token"})
        params = built["body"]["events"][0]["params"]
        self.assertIs(params["debug_mode"], True)
        self.assertGreater(params["engagement_time_msec"], 0)

    def test_ga4_without_debug_has_no_debug_mode_param(self):
        built = _build("ga4", analytics_id="G-DEMO123456", identity={"ga_client_id": "123.456"})
        params = built["body"]["events"][0]["params"]
        self.assertNotIn("debug_mode", params)

    def test_mixpanel_track_shape(self):
        # /track takes form data=<base64 JSON event>; /ingest is the bulk multipart
        # upload API and rejects single JSON events with a 400.
        built = _build("mixpanel", analytics_id="demo-project-token", identity={"distinct_id": "cust_demo_1042"})
        self.assertEqual(built["url"], "https://api.mixpanel.com/track")
        props = built["body"]["properties"]
        self.assertEqual(props["token"], "demo-project-token")
        self.assertEqual(props["distinct_id"], "cust_demo_1042")
        self.assertEqual(props["$insert_id"], "evt-test-1")
        decoded = json.loads(base64.b64decode(built["form"]["data"]))
        self.assertEqual(decoded, built["body"])
        self.assertEqual(built["ok_text"], "1")


class SenderTests(unittest.TestCase):
    def test_vendor_rejection_is_returned_not_raised(self):
        built = _build("fbpixel")

        def handler(request):
            return httpx.Response(400, json={"error": {"message": "Invalid OAuth access token"}})

        status, error, snippet = asyncio.run(send_built(built, transport=httpx.MockTransport(handler)))
        self.assertEqual((status, error), (400, None))
        # The vendor error body rides along for the recorder/EventDock (token-free).
        self.assertIn("Invalid OAuth access token", snippet)

    def test_mixpanel_track_zero_body_is_rejection(self):
        # Track answers HTTP 200 with body "0" on rejection, "1" on accept.
        built = _build("mixpanel", analytics_id="demo-project-token")
        status, error, snippet = asyncio.run(send_built(built, transport=httpx.MockTransport(lambda r: httpx.Response(200, text="0"))))
        self.assertEqual((status, error), (400, None))
        self.assertEqual(snippet, "0")
        status, error, snippet = asyncio.run(send_built(built, transport=httpx.MockTransport(lambda r: httpx.Response(200, text="1"))))
        self.assertEqual((status, error), (200, None))
        self.assertEqual(snippet, "1")

    def test_network_failure_is_returned_not_raised(self):
        built = _build("fbpixel")

        def handler(request):
            raise httpx.ConnectError("nope", request=request)

        status, error, snippet = asyncio.run(send_built(built, transport=httpx.MockTransport(handler)))
        self.assertIsNone(status)
        self.assertIn("ConnectError", error)
        self.assertIsNone(snippet)


class ConfigModelTests(unittest.TestCase):
    def test_server_mode_only_for_supported_platforms(self):
        ok = AnalyticsConfigIn(platforms=[{"platform": "fbpixel", "analytics_id": "123", "server_mode": True, "server_token": "dummy"}])
        self.assertTrue(ok.platforms[0].server_mode)
        with self.assertRaisesRegex(ValidationError, "Server mode is only available"):
            AnalyticsConfigIn(platforms=[{"platform": "pinterest", "analytics_id": "2612345678901", "server_mode": True}])


def _restore(client, original):
    if original.get("platforms"):
        client.put(
            "/config",
            json={
                "platforms": original["platforms"],
                "custom_params": original["custom_params"],
                "user_properties": original["user_properties"],
                "customer_match_data": original.get("customer_match_data", []),
                "require_consent": original["require_consent"],
                "google_tag_gateway_enabled": original["google_tag_gateway_enabled"],
                "google_tag_gateway_url": original["google_tag_gateway_url"],
            },
        )
    else:
        client.delete("/config")


def _payload(platforms, require_consent=False):
    return {
        "platforms": platforms,
        "custom_params": [],
        "user_properties": [{"key": "user_id", "value": "cust_demo_1042"}],
        "customer_match_data": MATCH,
        "require_consent": require_consent,
        "google_tag_gateway_enabled": False,
        "google_tag_gateway_url": None,
    }


def test_config_redacts_token_and_blank_preserves_it(client):
    original = client.get("/config").json()
    try:
        saved = client.put("/config", json=_payload([{"platform": "fbpixel", "analytics_id": "123456789012345", "server_mode": True, "server_token": "dummy-secret-123", "user_data_enabled": True}]))
        assert saved.status_code == 200
        setting = saved.json()["platforms"][0]
        assert setting["server_token"] is None
        assert setting["has_server_token"] is True
        assert setting["server_mode"] is True

        got = client.get("/config").json()["platforms"][0]
        assert got["server_token"] is None and got["has_server_token"] is True

        # Blank token on re-save keeps the stored one (write-only field semantics).
        again = client.put("/config", json=_payload([{"platform": "fbpixel", "analytics_id": "123456789012345", "server_mode": True, "server_token": None, "user_data_enabled": True}]))
        assert again.json()["platforms"][0]["has_server_token"] is True
    finally:
        _restore(client, original)


def test_collect_with_dummy_token_is_really_attempted_and_failed(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "fbpixel", "analytics_id": "123456789012345", "server_mode": True, "server_token": "dummy-secret-123", "user_data_enabled": True}]))
        res = client.post(
            "/collect",
            json={
                "platform": "fbpixel",
                "event_id": "evt-dummy-1",
                "name": "purchase",
                "params": PURCHASE,
                "page_url": "https://shop.example/thank-you/ORD-TEST-1",
                "require_consent": False,
                "identity": {"user_id": "cust_demo_1042"},
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "failed"  # vendor rejected the dummy token (or was unreachable)
        assert "dummy-secret-123" not in repr(body)
        assert "***" in body["endpoint"]
        assert body["payload"]["data"][0]["user_data"]["em"] == [hashlib.sha256(b"budi@example.com").hexdigest()]
    finally:
        _restore(client, original)


def test_collect_meta_sends_test_event_code_when_saved(client):
    original = client.get("/config").json()
    try:
        saved = client.put("/config", json=_payload([{"platform": "fbpixel", "analytics_id": "123456789012345", "server_mode": True, "server_token": "dummy-secret-123", "test_event_code": "TEST12345"}]))
        assert saved.json()["platforms"][0]["test_event_code"] == "TEST12345"
        res = client.post(
            "/collect",
            json={
                "platform": "fbpixel",
                "event_id": "evt-testcode-1",
                "name": "purchase",
                "params": PURCHASE,
                "require_consent": False,
                "identity": {"user_id": "cust_demo_1042"},
            },
        )
        body = res.json()
        assert body["payload"]["test_event_code"] == "TEST12345"
        assert body["status"] == "failed"  # dummy token: Meta rejects before Test Events routing
    finally:
        _restore(client, original)


def test_collect_tiktok_sends_test_event_code_when_saved(client):
    original = client.get("/config").json()
    try:
        saved = client.put("/config", json=_payload([{"platform": "tiktok", "analytics_id": "C4DEMO1234567890", "server_mode": True, "server_token": "dummy-secret-123", "test_event_code": "TEST12345"}]))
        assert saved.json()["platforms"][0]["test_event_code"] == "TEST12345"
        res = client.post(
            "/collect",
            json={
                "platform": "tiktok",
                "event_id": "evt-tt-testcode-1",
                "name": "purchase",
                "params": PURCHASE,
                "require_consent": False,
                "identity": {"user_id": "cust_demo_1042"},
            },
        )
        body = res.json()
        assert body["payload"]["test_event_code"] == "TEST12345"
        assert "test_event_code" not in body["payload"]["data"][0]
        assert "test_event_code" not in body["payload"]["data"][0]["properties"]
        assert body["status"] in ("sent", "failed")  # real call: dummy token / egress decides
        if body["status"] == "failed":
            # The vendor's own error body is recorded verbatim (here the TikTok
            # edge 403 page): diagnosis must not be guessed in copy.
            assert body["vendor_response"]
            assert "Vendor rejected the call (HTTP" in body["note"]
    finally:
        _restore(client, original)


def test_test_event_code_rejected_for_other_platforms():
    with pytest.raises(ValidationError):
        AnalyticsConfigIn(platforms=[{"platform": "mixpanel", "analytics_id": "proj-token", "server_mode": True, "test_event_code": "TEST1"}])
    # Meta and TikTok both accept it (either mode).
    AnalyticsConfigIn(platforms=[{"platform": "tiktok", "analytics_id": "C4DEMO", "test_event_code": "TEST1"}])
    AnalyticsConfigIn(platforms=[{"platform": "fbpixel", "analytics_id": "123456789012345", "test_event_code": "TEST1"}])


def test_collect_consent_denied_is_dropped_without_send(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "tiktok", "analytics_id": "C4DEMO1234567890", "server_mode": True, "server_token": "dummy"}], require_consent=True))
        res = client.post(
            "/collect",
            json={
                "platform": "tiktok",
                "event_id": "evt-dummy-2",
                "name": "purchase",
                "params": PURCHASE,
                "require_consent": True,
                "consent": {"analytics": True, "advertising": False, "personalization": False},
                "identity": {},
            },
        )
        assert res.json()["status"] == "dropped"
    finally:
        _restore(client, original)


def test_collect_ga4_debug_sets_debug_mode_param(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "ga4", "analytics_id": "G-DEMO123456", "server_mode": True, "server_token": "dummy-secret-456", "debug_mode": True}]))
        res = client.post(
            "/collect",
            json={
                "platform": "ga4",
                "event_id": "evt-dbg-1",
                "name": "page_view",
                "params": {},
                "require_consent": False,
                "identity": {"ga_client_id": "123.456"},
            },
        )
        body = res.json()
        # Regular collection endpoint (never the validation-only /debug/ one),
        # with debug_mode carried in the event params so DebugView can show it.
        assert "/mp/collect" in body["endpoint"]
        assert "/debug/mp/collect" not in body["endpoint"]
        params = body["payload"]["events"][0]["params"]
        assert params["debug_mode"] is True
        assert params["engagement_time_msec"] > 0
        assert params["s2s_event"] is True
        assert "user_data" not in params
        assert "user_data" not in body["payload"]  # pre-checkout: EC not attached yet
        assert body["payload"]["consent"]["ad_user_data"] == "GRANTED"
        assert "dummy-secret-456" not in repr(body)
        # /mp/collect answers 204 even for a dummy secret (silently dropped by
        # Google); a network failure records failed instead. Either proves the call.
        assert body["status"] in ("sent", "failed")
    finally:
        _restore(client, original)


def test_collect_ga4_ec_hashes_relayed_checkout_user_data(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "ga4", "analytics_id": "G-DEMO123456", "server_mode": True, "server_token": "dummy-secret-456", "user_data_enabled": True}]))
        res = client.post(
            "/collect",
            json={
                "platform": "ga4",
                "event_id": "evt-ec-1",
                "name": "purchase",
                "params": {"value": 1118880, "currency": "IDR", "user_data": {"email": "Budi@Example.com", "phone_number": "+6281234567890"}},
                "require_consent": False,
                "identity": {"ga_client_id": "123.456"},
            },
        )
        body = res.json()
        assert body["payload"]["user_data"]["sha256_email_address"] == hashlib.sha256(b"budi@example.com").hexdigest()
        assert body["payload"]["user_data"]["sha256_phone_number"] == hashlib.sha256(b"+6281234567890").hexdigest()
        assert "user_data" not in body["payload"]["events"][0]["params"]
        assert "Budi@Example.com" not in repr(body)
        assert "+6281234567890" not in repr(body)
        assert body["status"] in ("sent", "failed")
    finally:
        _restore(client, original)


def test_collect_mixpanel_relays_to_track_api(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "mixpanel", "analytics_id": "demo-project-token", "server_mode": True}]))
        res = client.post(
            "/collect",
            json={
                "platform": "mixpanel",
                "event_id": "evt-mp-1",
                "name": "purchase",
                "params": {"transaction_id": "ORD-MP-1", "value": 1118880, "currency": "IDR"},
                "require_consent": False,
                "identity": {"distinct_id": "cust_demo_1042"},
            },
        )
        body = res.json()
        assert body["endpoint"] == "https://api.mixpanel.com/track"
        assert body["payload"]["event"] == "purchase"
        props = body["payload"]["properties"]
        assert props["token"] == "demo-project-token"
        assert props["distinct_id"] == "cust_demo_1042"
        assert props["$insert_id"] == "evt-mp-1"
        assert props["s2s_event"] is True
        # Track accepts any non-empty token syntactically (200/"1") and drops it
        # server-side; a network failure records failed instead. Either proves the call.
        assert body["status"] in ("sent", "failed")
    finally:
        _restore(client, original)


def test_collect_in_browser_mode_is_skipped(client):
    original = client.get("/config").json()
    try:
        client.put("/config", json=_payload([{"platform": "ga4", "analytics_id": "G-DEMO123456", "server_mode": False}]))
        res = client.post("/collect", json={"platform": "ga4", "event_id": "evt-dummy-3", "name": "page_view", "params": {}, "require_consent": False, "identity": {"ga_client_id": "1.2"}})
        assert res.json()["status"] == "skipped"
    finally:
        _restore(client, original)
