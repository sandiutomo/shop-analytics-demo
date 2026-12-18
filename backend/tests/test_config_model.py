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

    def test_gateway_rejected_when_only_ga4_and_it_is_in_server_mode(self):
        # GA4 Server mode sends via Measurement Protocol: no browser tag for the gateway to proxy.
        with self.assertRaisesRegex(ValidationError, "requires a Google tag"):
            AnalyticsConfigIn(
                platforms=[{"platform": "ga4", "analytics_id": "G-DEMO123", "server_mode": True}],
                google_tag_gateway_enabled=True,
                google_tag_gateway_url="https://shop.example.com/metrics",
            )
        # A browser-loaded GTM alongside server-mode GA4 still qualifies.
        config = AnalyticsConfigIn(
            platforms=[{"platform": "ga4", "analytics_id": "G-DEMO123", "server_mode": True}, self.gtm],
            google_tag_gateway_enabled=True,
            google_tag_gateway_url="https://shop.example.com/metrics",
        )
        self.assertTrue(config.google_tag_gateway_enabled)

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
            {"platform": "spotify", "analytics_id": "d0d9d414ee7043c990dae70d80c7694f"},
            {"platform": "abtasty", "analytics_id": "tag-id", "extra": "246802"},
            {"platform": "statsig", "analytics_id": "client-demo"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], names)

        with self.assertRaisesRegex(ValidationError, "campaign ID"):
            AnalyticsConfigIn(platforms=[{"platform": "abtasty", "analytics_id": "tag-id"}])
        with self.assertRaisesRegex(ValidationError, "numeric"):
            AnalyticsConfigIn(platforms=[{"platform": "bingads", "analytics_id": "not-numeric"}])

    def test_pinterest_and_reddit_pixels_are_accepted(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "pinterest", "analytics_id": "2612345678901", "user_data_enabled": True},
            {"platform": "reddit", "analytics_id": "t2_abc123def456", "user_data_enabled": True},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], ["pinterest", "reddit"])
        self.assertTrue(all(platform.user_data_enabled for platform in config.platforms))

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

    def test_adobe_launch_fathom_and_piano_are_accepted(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "adobelaunch", "analytics_id": "https://assets.adobedtm.com/demo/launch-EN123.min.js"},
            {"platform": "fathom", "analytics_id": "ABCDEFGH"},
            {"platform": "piano", "analytics_id": "123456789", "extra": "https://demo.pa-cd.com"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], ["adobelaunch", "fathom", "piano"])

        with self.assertRaisesRegex(ValidationError, "absolute HTTPS URL"):
            AnalyticsConfigIn(platforms=[{"platform": "adobelaunch", "analytics_id": "http://assets.adobedtm.com/launch.js"}])
        with self.assertRaisesRegex(ValidationError, "site ID must be numeric"):
            AnalyticsConfigIn(platforms=[{"platform": "piano", "analytics_id": "site-id"}])
        with self.assertRaisesRegex(ValidationError, "collection domain is required"):
            AnalyticsConfigIn(platforms=[{"platform": "piano", "analytics_id": "123456789"}])
        with self.assertRaisesRegex(ValidationError, "collection domain"):
            AnalyticsConfigIn(platforms=[{"platform": "piano", "analytics_id": "123456789", "extra": "http://demo.pa-cd.com"}])
        with self.assertRaisesRegex(ValidationError, "Fathom script URL"):
            AnalyticsConfigIn(platforms=[{"platform": "fathom", "analytics_id": "ABCDEFGH", "extra": "http://cdn.example.com/script.js"}])

    def test_adobe_cja_and_journey_optimizer_are_accepted(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "adobecja", "analytics_id": "11111111-2222-3333-4444-555555555555", "extra": "ABC123@AdobeOrg"},
            {"platform": "adobejourneyoptimizer", "analytics_id": "11111111-2222-3333-4444-555555555555", "extra": "ABC123@AdobeOrg"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], ["adobecja", "adobejourneyoptimizer"])

    def test_countly_pug_launchdarkly_optimizely_adobetarget_xpixel_are_accepted(self):
        names = ["countly", "pug", "launchdarkly", "optimizely", "adobetarget", "xpixel"]
        config = AnalyticsConfigIn(platforms=[
            {"platform": "countly", "analytics_id": "0123456789abcdef0123456789abcdef01234567", "extra": "https://your.server.ly"},
            {"platform": "pug", "analytics_id": "demo-project", "extra": "pub_demo"},
            {"platform": "launchdarkly", "analytics_id": "demo-client-id"},
            {"platform": "optimizely", "analytics_id": "1234567890"},
            {"platform": "adobetarget", "analytics_id": "https://assets.adobedtm.com/demo/at.js"},
            {"platform": "xpixel", "analytics_id": "ow-demo123"},
        ])
        self.assertEqual([platform.platform for platform in config.platforms], names)

        with self.assertRaisesRegex(ValidationError, "pub_"):
            AnalyticsConfigIn(platforms=[{"platform": "pug", "analytics_id": "demo-project"}])
        with self.assertRaisesRegex(ValidationError, "server URL is required"):
            AnalyticsConfigIn(platforms=[{"platform": "countly", "analytics_id": "demo-app-key"}])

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

    def test_debug_mode_is_optional_per_platform(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "ga4", "analytics_id": "G-DEMO123", "debug_mode": True},
            {"platform": "posthog", "analytics_id": "phc_demo", "debug_mode": False},
            {"platform": "mixpanel", "analytics_id": "demo123"},
        ])

        self.assertEqual([platform.debug_mode for platform in config.platforms], [True, False, None])

    def test_user_data_enabled_is_optional_per_platform(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "ga4", "analytics_id": "G-DEMO123", "user_data_enabled": True},
            {"platform": "googleads", "analytics_id": "AW-123456789", "extra": "AbCDefGhIjK", "user_data_enabled": False},
            {"platform": "mixpanel", "analytics_id": "demo123"},
        ])

        self.assertEqual([platform.user_data_enabled for platform in config.platforms], [True, False, None])

    def test_autocapture_options_are_optional_per_platform(self):
        config = AnalyticsConfigIn(platforms=[
            {"platform": "mixpanel", "analytics_id": "demo123", "autocapture_options": {"click": True, "pageview": False}},
            {"platform": "heap", "analytics_id": "demo123", "autocapture_options": {"change": False}},
            {"platform": "amplitude", "analytics_id": "demo123"},
        ])

        self.assertEqual(
            [platform.autocapture_options for platform in config.platforms],
            [{"click": True, "pageview": False}, {"change": False}, None],
        )


class OrderCouponTests(unittest.TestCase):
    def test_shipping_phone_is_optional(self):
        body = OrderCreate(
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
        )
        self.assertEqual(body.shipping.phone, "")

        with_phone = OrderCreate(
            items=[{"item_id": 1, "item_name": "Demo product", "price": 1000, "quantity": 1}],
            shipping={
                "full_name": "Demo Customer",
                "email": "demo@example.com",
                "phone": "+6281234567890",
                "address": "1 Demo Street",
                "city": "Jakarta",
                "postal_code": "12345",
                "country": "Indonesia",
            },
            payment_type="Credit Card",
        )
        self.assertEqual(with_phone.shipping.phone, "+6281234567890")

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


class SimulatedAllocationTests(unittest.TestCase):
    def test_simulated_allocation_accepts_10_to_90_and_defaults_none(self):
        on = AnalyticsConfigIn(platforms=[{"platform": "launchdarkly", "analytics_id": "demo-id", "simulated_mode": True, "simulated_allocation": 70}])
        self.assertEqual(on.platforms[0].simulated_allocation, 70)
        off = AnalyticsConfigIn(platforms=[{"platform": "launchdarkly", "analytics_id": "demo-id"}])
        self.assertIsNone(off.platforms[0].simulated_allocation)

    def test_simulated_allocation_rejects_out_of_range(self):
        for bad in (0, 9, 91, 100, -10):
            with self.assertRaises(ValidationError):
                AnalyticsConfigIn(platforms=[{"platform": "launchdarkly", "analytics_id": "demo-id", "simulated_mode": True, "simulated_allocation": bad}])
