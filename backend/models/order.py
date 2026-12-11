import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

ShippingTier = Literal["Standard", "Express"]


class OrderItem(BaseModel):
    item_id: int
    item_name: str
    price: float = Field(ge=0)
    quantity: int = Field(ge=1, le=99)
    item_brand: Optional[str] = None
    item_category: Optional[str] = None
    thumbnail: Optional[str] = None


class ShippingInfo(BaseModel):
    full_name: str = Field(min_length=1)
    email: str = Field(min_length=3)
    phone: str = ""  # optional; E.164 normalization happens client-side for Google user_data
    address: str = Field(min_length=1)
    city: str = Field(min_length=1)
    postal_code: str = Field(min_length=1)
    country: str = Field(min_length=1)
    shipping_tier: ShippingTier = "Standard"


class OrderCreate(BaseModel):
    items: List[OrderItem] = Field(min_length=1)
    shipping: ShippingInfo
    payment_type: str = Field(min_length=1)
    coupon: Optional[str] = None
    # Set only by the free_express_threshold_v1 treatment when Express shipping
    # is waived. The router re-validates the threshold server-side.
    free_express_applied: bool = False

    @field_validator("coupon")
    @classmethod
    def validate_coupon(cls, value: Optional[str]) -> Optional[str]:
        if value is None or not value.strip():
            return None
        coupon = value.strip().upper()
        if coupon != "SANDBOX10":
            raise ValueError("Invalid coupon code")
        return coupon


class Order(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    transaction_id: str
    items: List[OrderItem]
    shipping: ShippingInfo
    payment_type: str
    currency: str = "IDR"
    subtotal: float
    coupon: Optional[str] = None
    discount: float = 0
    free_express_applied: bool = False
    shipping_cost: float
    tax: float
    total: float
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
