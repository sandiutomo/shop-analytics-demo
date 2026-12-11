import random
import string
from datetime import timezone

from fastapi import APIRouter, HTTPException

from lib.db import db
from lib.dates import today_iso
from models.order import Order, OrderCreate

router = APIRouter()

SHIPPING_COST = {"Standard": 0.0, "Express": 150000.0}  # IDR
TAX_RATE = 0.11  # PPN
COUPON_DISCOUNT_RATE = 0.10
FREE_EXPRESS_THRESHOLD_IDR = 1_000_000  # discounted subtotal (after coupon, before tax/shipping)


@router.post("/orders", response_model=Order)
async def create_order(body: OrderCreate):
    subtotal = float(round(sum(i.price * i.quantity for i in body.items)))
    discount = float(round(subtotal * COUPON_DISCOUNT_RATE)) if body.coupon else 0.0
    discounted_subtotal = subtotal - discount
    free_express_applied = False
    if body.free_express_applied:
        if body.shipping.shipping_tier != "Express":
            raise HTTPException(status_code=422, detail="Free Express shipping applies only to Express delivery")
        if discounted_subtotal < FREE_EXPRESS_THRESHOLD_IDR:
            raise HTTPException(
                status_code=422,
                detail=f"Free Express shipping requires a discounted subtotal of at least Rp{FREE_EXPRESS_THRESHOLD_IDR:,}",
            )
        free_express_applied = True
    shipping_cost = 0.0 if free_express_applied else SHIPPING_COST[body.shipping.shipping_tier]
    tax = float(round(discounted_subtotal * TAX_RATE))
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    order = Order(
        transaction_id=f"ORD-{today_iso().replace('-', '')}-{suffix}",
        items=body.items,
        shipping=body.shipping,
        payment_type=body.payment_type,
        subtotal=subtotal,
        coupon=body.coupon,
        discount=discount,
        free_express_applied=free_express_applied,
        shipping_cost=shipping_cost,
        tax=tax,
        total=discounted_subtotal + shipping_cost + tax,
    )
    await db.orders.insert_one(order.model_dump())
    return order


@router.get("/orders/{id}", response_model=Order)
async def get_order(id: str):
    doc = await db.orders.find_one({"id": id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Order not found")
    doc["created_at"] = doc["created_at"].replace(tzinfo=timezone.utc)
    return Order(**doc)
