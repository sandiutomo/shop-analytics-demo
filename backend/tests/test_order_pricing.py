"""Free Express threshold pricing (free_express_threshold_v1 treatment).

The router is exercised directly with the Mongo insert mocked out, so these
tests run without the live server. The server must never trust the client's
`free_express_applied` flag: the waiver only applies to Express orders whose
discounted subtotal (after coupon, before tax) reaches Rp1.000.000.
"""

import asyncio
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from models.order import OrderCreate
from routers.orders import FREE_EXPRESS_THRESHOLD_IDR, create_order


def make_body(price=1_000_000, quantity=1, tier="Express", coupon=None, free_express=False):
    return OrderCreate(
        items=[{"item_id": 1, "item_name": "Demo product", "price": price, "quantity": quantity}],
        shipping={
            "full_name": "Demo Customer",
            "email": "demo@example.com",
            "address": "1 Demo Street",
            "city": "Jakarta",
            "postal_code": "12345",
            "country": "Indonesia",
            "shipping_tier": tier,
        },
        payment_type="Credit Card",
        coupon=coupon,
        free_express_applied=free_express,
    )


class FreeExpressThresholdTests(unittest.TestCase):
    def create(self, body):
        with patch("routers.orders.db") as mock_db:
            mock_db.orders.insert_one = AsyncMock(return_value=None)
            return asyncio.run(create_order(body))

    def test_threshold_is_one_million_idr(self):
        self.assertEqual(FREE_EXPRESS_THRESHOLD_IDR, 1_000_000)

    def test_waives_express_fee_at_threshold(self):
        order = self.create(make_body(price=1_000_000, free_express=True))
        self.assertEqual(order.shipping_cost, 0)
        self.assertTrue(order.free_express_applied)
        self.assertEqual(order.total, 1_000_000 + round(1_000_000 * 0.11))

    def test_waives_express_fee_above_threshold_via_quantity(self):
        # Featured-product demo path: Rp159.840 × 7 = Rp1.118.880.
        order = self.create(make_body(price=159_840, quantity=7, free_express=True))
        self.assertEqual(order.shipping_cost, 0)
        self.assertTrue(order.free_express_applied)

    def test_rejects_waiver_below_threshold(self):
        with self.assertRaises(HTTPException) as ctx:
            self.create(make_body(price=999_999, free_express=True))
        self.assertEqual(ctx.exception.status_code, 422)

    def test_threshold_uses_discounted_subtotal_after_coupon(self):
        # Rp1.000.000 gross - 10% SANDBOX10 = Rp900.000 discounted → no waiver.
        with self.assertRaises(HTTPException) as ctx:
            self.create(make_body(price=1_000_000, coupon="SANDBOX10", free_express=True))
        self.assertEqual(ctx.exception.status_code, 422)

    def test_charges_normal_fee_without_flag_below_threshold(self):
        order = self.create(make_body(price=159_840, quantity=6, free_express=False))
        self.assertEqual(order.shipping_cost, 150_000)
        self.assertFalse(order.free_express_applied)

    def test_rejects_waiver_for_standard_delivery(self):
        with self.assertRaises(HTTPException) as ctx:
            self.create(make_body(price=1_500_000, tier="Standard", free_express=True))
        self.assertEqual(ctx.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
