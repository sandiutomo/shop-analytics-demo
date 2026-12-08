import unittest
from pydantic import ValidationError

from models.config import AnalyticsConfigIn
from models.order import OrderCreate


class GoogleTagGatewayConfigTests(unittest.TestCase):
    gtm = {"platform": "gtm", "analytics_id": "GTM-DEMO123"}

    def test_gateway_accepts_a_google_tag_and_requires_https_base_url(self):
        config = AnalyticsConfigIn(
            platforms=[self.gtm],
            google_tag_gateway_enabled=True,
            google_tag_gateway_url="https://shop.example.com/metrics",
        )
        self.assertTrue(config.google_tag_gateway_enabled)

        direct_ga4 = AnalyticsConfigIn(
            platforms=[{"platform": "ga4", "analytics_id": "G-DEMO123"}],
            google_tag_gateway_enabled=True,
            google_tag_gateway_url="https://shop.example.com/metrics",
        )
        self.assertTrue(direct_ga4.google_tag_gateway_enabled)

        with self.assertRaisesRegex(ValidationError, "URL is required"):
            AnalyticsConfigIn(platforms=[self.gtm], google_tag_gateway_enabled=True)

        with self.assertRaisesRegex(ValidationError, "HTTPS base URL"):
            AnalyticsConfigIn(
                platforms=[self.gtm],
                google_tag_gateway_enabled=True,
                google_tag_gateway_url="http://shop.example.com/metrics/gtm.js",
            )

        with self.assertRaisesRegex(ValidationError, "requires a Google tag"):
            AnalyticsConfigIn(
                platforms=[{"platform": "mixpanel", "analytics_id": "demo123"}],
                google_tag_gateway_enabled=True,
                google_tag_gateway_url="https://shop.example.com/metrics",
            )

        with self.assertRaisesRegex(ValidationError, "without query parameters"):
            AnalyticsConfigIn(
                platforms=[self.gtm],
                google_tag_gateway_enabled=True,
                google_tag_gateway_url="https://shop.example.com/metrics?key=value",
            )

    def test_gateway_can_be_disabled_without_a_url(self):
        config = AnalyticsConfigIn(
            platforms=[self.gtm],
            google_tag_gateway_enabled=False,
        )
        self.assertIsNone(config.google_tag_gateway_url)

    def test_new_engagement_platforms_are_accepted(self):
        names = ["insider", "klaviyo", "clevertap", "goatcounter", "openpanel", "onesignal"]
        config = AnalyticsConfigIn(
            platforms=[{"platform": name, "analytics_id": "demo123"} for name in names],
        )
        self.assertEqual([platform.platform for platform in config.platforms], names)

    def test_new_ad_pixels_and_experiment_platforms_are_accepted(self):
        names = ["bingads", "snappixel", "spotify", "abtasty", "statsig"]
        config = AnalyticsConfigIn(platforms=[
            {"platform": "bingads", "analytics_id": "12345678"},
            {"platform": "snappixel", "analytics_id": "snap-pixel-id"},
            {"platform": "spotify", "analytics_id": "spotify-pixel-id"},
            {"platform": "abtasty", "analytics_id": "tag-id", "extra": "246802"},
            {"platform": "statsig", "analytics_id": "client-demo"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], names)

        with self.assertRaisesRegex(ValidationError, "campaign ID"):
            AnalyticsConfigIn(platforms=[{"platform": "abtasty", "analytics_id": "tag-id"}])
        with self.assertRaisesRegex(ValidationError, "numeric"):
            AnalyticsConfigIn(platforms=[{"platform": "bingads", "analytics_id": "not-numeric"}])

    def test_dynamics_365_requires_an_https_tracking_script(self):
        with self.assertRaisesRegex(ValidationError, "absolute HTTPS URL"):
            AnalyticsConfigIn(platforms=[{"platform": "d365", "analytics_id": "demo123"}])

        with self.assertRaisesRegex(ValidationError, "absolute HTTPS URL"):
            AnalyticsConfigIn(
                platforms=[{"platform": "d365", "analytics_id": "http://example.com/tracking.js"}],
            )

        config = AnalyticsConfigIn(
            platforms=[{"platform": "d365", "analytics_id": "https://example.com/tracking.js"}],
        )
        self.assertEqual(config.platforms[0].platform, "d365")

    def test_salesforce_web_tracking_scripts_require_https(self):
        names = ["salesforcedatacloud", "salesforcemc"]
        with self.assertRaisesRegex(ValidationError, "absolute HTTPS URL"):
            AnalyticsConfigIn(platforms=[{"platform": names[0], "analytics_id": "http://example.com/sdk.js"}])

        config = AnalyticsConfigIn(platforms=[
            {"platform": names[0], "analytics_id": "https://cdn.c360a.salesforce.com/beacon/c360a/demo/scripts/c360a.min.js"},
            {"platform": names[1], "analytics_id": "https://example.com/web-collect.js"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], names)

    def test_airship_is_no_longer_a_supported_platform(self):
        with self.assertRaises(ValidationError):
            AnalyticsConfigIn(platforms=[{"platform": "airship", "analytics_id": "demo123"}])

    def test_google_ads_requires_conversion_id_and_purchase_label(self):
        config = AnalyticsConfigIn(
            platforms=[{"platform": "googleads", "analytics_id": "AW-123456789", "extra": "AbCDefGhIjK"}],
        )
        self.assertEqual(config.platforms[0].platform, "googleads")

        with self.assertRaisesRegex(ValidationError, "AW-########"):
            AnalyticsConfigIn(platforms=[{"platform": "googleads", "analytics_id": "123456789", "extra": "label"}])

        with self.assertRaisesRegex(ValidationError, "purchase conversion label"):
            AnalyticsConfigIn(platforms=[{"platform": "googleads", "analytics_id": "AW-123456789"}])


class OrderCouponTests(unittest.TestCase):
    def test_sandbox_coupon_is_normalized_and_unknown_codes_are_rejected(self):
        body = OrderCreate(
            items=[{"item_id": 1, "item_name": "Demo product", "price": 1000, "quantity": 1}],
            shipping={
                "full_name": "Demo Customer",
                "email": "demo@example.com",
                "address": "1 Demo Street",
                "city": "Jakarta",
                "postal_code": "12345",
                "country": "Indonesia",
                "shipping_tier": "Standard",
            },
            payment_type="Credit Card",
            coupon="sandbox10",
        )
        self.assertEqual(body.coupon, "SANDBOX10")

        with self.assertRaisesRegex(ValidationError, "Invalid coupon code"):
            OrderCreate(
                items=[{"item_id": 1, "item_name": "Demo product", "price": 1000, "quantity": 1}],
                shipping={
                    "full_name": "Demo Customer",
                    "email": "demo@example.com",
                    "address": "1 Demo Street",
                    "city": "Jakarta",
                    "postal_code": "12345",
                    "country": "Indonesia",
                },
                payment_type="Credit Card",
                coupon="NOTREAL",
            )
