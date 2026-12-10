"""DELETE /config — full demo reset clears the saved stack.

Hits the live server (see conftest). Saves the current config first and
restores it afterwards so the demo stack survives the test run.
"""

PAYLOAD = {
    "platforms": [{"platform": "ga4", "analytics_id": "G-DEMO123456"}],
    "custom_params": [{"key": "store_id", "value": "sandbox_demo_store"}],
    "user_properties": [{"key": "user_id", "value": "cust_demo_1042"}],
    "customer_match_data": [{"key": "email", "value": "budi@example.com"}],
    "require_consent": True,
    "google_tag_gateway_enabled": False,
    "google_tag_gateway_url": None,
}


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


def test_delete_config_clears_saved_stack(client):
    original = client.get("/config").json()
    try:
        saved = client.put("/config", json=PAYLOAD)
        assert saved.status_code == 200
        assert [p["platform"] for p in saved.json()["platforms"]] == ["ga4"]
        assert saved.json()["customer_match_data"] == [{"key": "email", "value": "budi@example.com"}]

        deleted = client.delete("/config")
        assert deleted.status_code == 204

        after = client.get("/config").json()
        assert after["platforms"] == []
        assert after["configured"] is False

        # Idempotent: deleting again is still a clean 204.
        assert client.delete("/config").status_code == 204
    finally:
        _restore(client, original)
