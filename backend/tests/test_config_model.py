import unittest
from pydantic import ValidationError

from models.config import AnalyticsConfigIn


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
        names = ["insider", "klaviyo", "clevertap"]
        config = AnalyticsConfigIn(
            platforms=[{"platform": name, "analytics_id": "demo123"} for name in names],
        )
        self.assertEqual([platform.platform for platform in config.platforms], names)

    def test_google_ads_requires_conversion_id_and_purchase_label(self):
        config = AnalyticsConfigIn(
            platforms=[{"platform": "googleads", "analytics_id": "AW-123456789", "extra": "AbCDefGhIjK"}],
        )
        self.assertEqual(config.platforms[0].platform, "googleads")

        with self.assertRaisesRegex(ValidationError, "AW-########"):
            AnalyticsConfigIn(platforms=[{"platform": "googleads", "analytics_id": "123456789", "extra": "label"}])

        with self.assertRaisesRegex(ValidationError, "purchase conversion label"):
            AnalyticsConfigIn(platforms=[{"platform": "googleads", "analytics_id": "AW-123456789"}])
