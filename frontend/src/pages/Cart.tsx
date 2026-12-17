import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Check, CreditCard, Landmark, Minus, Plus, Smartphone, Truck } from "lucide-react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { effectiveMatchData, loadLastShipping, saveLastShipping, shippingDefaultsFromMatchData } from "@/lib/presets";
import { stashEcUserDataForGtm } from "@/lib/analytics";
import { CURRENCY } from "@/lib/products";
import { cartValue, toItem, useShop } from "@/context/ShopContext";
import { idr, useTrackOnce } from "@/hooks/useTrackOnce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Order, OrderCreate, ShippingInfo, ShippingTier } from "@/lib/types";

const TIERS: { id: ShippingTier; label: string; eta: string; cost: number }[] = [
  { id: "Standard", label: "Standard", eta: "3–5 business days", cost: 0 },
  { id: "Express", label: "Express", eta: "Next business day", cost: 150000 },
];
const PAYMENTS = [
  { id: "credit_card", label: "Credit Card", icon: CreditCard },
  { id: "apple_pay", label: "Apple Pay", icon: Smartphone },
  { id: "bank_transfer", label: "Bank Transfer", icon: Landmark },
] as const;
type PaymentId = (typeof PAYMENTS)[number]["id"];

/** free_express_threshold_v1 treatment: Express is free at/over this discounted subtotal (IDR). */
export const FREE_EXPRESS_THRESHOLD_IDR = 1_000_000;

function Section({ n, title, done, active, children }: { n: number; title: string; done: boolean; active: boolean; children: ReactNode }) {
  return (
    <section className={`rounded-2xl border bg-white p-6 transition-[border-color,opacity] duration-200 ${active ? "border-[#0071E3]/40" : "border-[#E5E5EA]"} ${!active && !done ? "opacity-60" : ""}`}>
      <h2 className="flex items-center gap-3 text-xl font-semibold">
        <span className={`flex size-7 items-center justify-center rounded-full text-sm ${done ? "bg-[#1E7E34] text-white" : "bg-[#1D1D1F] text-white"}`}>
          {done ? <Check className="size-4" /> : n}
        </span>
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Field({ id, label, value, onChange, testid, type = "text", placeholder, readOnly = false }: { id: string; label: string; value: string; onChange: (v: string) => void; testid: string; type?: string; placeholder?: string; readOnly?: boolean }) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs text-[#6E6E73]">{label}</Label>
      <Input id={id} type={type} value={value} placeholder={placeholder} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} className={`mt-1.5 h-11 ${readOnly ? "cursor-default bg-[#F5F5F7] text-[#424245]" : "bg-white"}`} data-testid={testid} />
    </div>
  );
}

export default function Cart() {
  const { cart, setCartLine, clearCart, track, config, experiments, experimentReady } = useShop();
  const navigate = useNavigate();
  const subtotal = cartValue(cart);
  const items = cart.map((l) => toItem(l.product, l.quantity));

  // Shipping identity fields are READ-ONLY and reflect the effective Customer
  // match data: last order's shipping (itself populated from Config), else
  // saved Config match data (editing first_name in Config changes the
  // checkout name), else the demo persona. Editing happens in Config only,
  // so checkout user_data always matches the advanced-matching config.
  const [shipping, setShipping] = useState<ShippingInfo>(() => {
    const last = loadLastShipping();
    return last
      ? { ...last, shipping_tier: "Standard" }
      : shippingDefaultsFromMatchData(effectiveMatchData(config?.customer_match_data));
  });
  // Config may arrive after mount (direct /cart load): re-derive defaults
  // once it lands, unless the user already changed the shipping tier.
  const shippingTouched = useRef(false);
  useEffect(() => {
    if (!config || shippingTouched.current || loadLastShipping()) return;
    const derived = shippingDefaultsFromMatchData(effectiveMatchData(config.customer_match_data));
    setShipping(derived);
    // Config landed after mount: refresh the persistent GTM EC variable
    // with the match-derived identity before begin_checkout.
    stashEcUserDataForGtm(derived);
  }, [config]);
  const [payment, setPayment] = useState<PaymentId>("credit_card");
  const [card, setCard] = useState({ number: "4242 4242 4242 4242", expiry: "12/29", cvc: "123" });
  const [shippingDone, setShippingDone] = useState(false);
  const [paymentDone, setPaymentDone] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);

  const discount = appliedCoupon === "SANDBOX10" ? Math.round(subtotal * 0.1) : 0;
  const discountedSubtotal = subtotal - discount;
  const freeExpressAssignment = experiments.free_express_threshold_v1 ?? null;
  const freeExpressTreatment = freeExpressAssignment?.variant === "treatment";
  const freeExpressEligible = freeExpressTreatment && discountedSubtotal >= FREE_EXPRESS_THRESHOLD_IDR;
  const expressWaived = freeExpressEligible && shipping.shipping_tier === "Express";
  const baseShipCost = TIERS.find((t) => t.id === shipping.shipping_tier)!.cost;
  const shipCost = expressWaived ? 0 : baseShipCost;
  const freeExpressProgress = Math.min(100, (discountedSubtotal / FREE_EXPRESS_THRESHOLD_IDR) * 100);
  const freeExpressRemaining = Math.max(0, FREE_EXPRESS_THRESHOLD_IDR - discountedSubtotal);
  const tax = Math.round(discountedSubtotal * 0.11);
  const total = discountedSubtotal + shipCost + tax;

  const checkoutParams = useMemo(
    () => (cart.length ? { currency: CURRENCY, value: discountedSubtotal, coupon: appliedCoupon ?? "", discount, items } : null),
    // fire once on mount with the cart as it was
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cart, subtotal, discountedSubtotal, appliedCoupon, discount],
  );
  // GTM enhanced conversions: publish the persistent {user_data} variable at
  // checkout entry, BEFORE begin_checkout fires (this effect is declared
  // first, so it runs first), so container tags triggered from begin_checkout
  // onward can read {{user_data}}. Values are the prefilled identity;
  // refreshed below on shipping submit and again with the final order.
  useEffect(() => {
    stashEcUserDataForGtm(shipping);
    // once on mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useTrackOnce("begin_checkout", checkoutParams);

  const freeExpressExposure = useMemo(
    () =>
      cart.length && freeExpressAssignment
        ? {
            experiment_key: "free_express_threshold_v1" as const,
            experiment_variant: freeExpressAssignment.variant,
            experiment_name: "Free Express shipping threshold",
          }
        : null,
    [cart.length, freeExpressAssignment],
  );
  useTrackOnce("experiment_exposure", experimentReady ? freeExpressExposure : null);

  const setS = (k: keyof ShippingInfo) => (v: string) => {
    shippingTouched.current = true;
    setShipping((s) => ({ ...s, [k]: v }));
    setShippingDone(false);
  };

  const submitShipping = () => {
    const missing = (Object.keys(shipping) as (keyof ShippingInfo)[]).filter((k) => k !== "phone" && !String(shipping[k]).trim());
    if (missing.length) return toast.error("Please complete all shipping fields");
    if (!/^\S+@\S+\.\S+$/.test(shipping.email)) return toast.error("Please enter a valid email");
    // Refresh the persistent GTM EC variable with the confirmed shipping.
    stashEcUserDataForGtm(shipping);
    track("add_shipping_info", {
      currency: CURRENCY,
      value: subtotal,
      shipping_tier: shipping.shipping_tier,
      shipping_cost: shipCost,
      free_express_applied: expressWaived,
      ...(freeExpressTreatment ? { free_express_threshold_v1_variant: "treatment" } : {}),
      items,
    });
    setShippingDone(true);
  };

  const submitPayment = () => {
    if (payment === "credit_card" && (card.number.replace(/\s/g, "").length < 12 || !card.expiry || card.cvc.length < 3))
      return toast.error("Please complete your card details");
    const label = PAYMENTS.find((p) => p.id === payment)!.label;
    track("add_payment_info", { currency: CURRENCY, value: subtotal, payment_type: label, items });
    setPaymentDone(true);
  };

  const applyCoupon = () => {
    const code = couponCode.trim().toUpperCase();
    if (code !== "SANDBOX10") return toast.error("That demo coupon code isn’t valid");
    if (appliedCoupon === code) return toast.info("Coupon already applied");
    setAppliedCoupon(code);
    track("coupon_applied", { coupon: code, discount: Math.round(subtotal * 0.1), currency: CURRENCY, items });
    toast.success("SANDBOX10 applied · 10% off");
  };

  const abandonCheckout = () => {
    track("checkout_abandoned", {
      currency: CURRENCY,
      value: discountedSubtotal,
      coupon: appliedCoupon ?? "",
      checkout_step: paymentDone ? "payment" : shippingDone ? "shipping" : "cart",
      items,
    });
    navigate("/shop");
  };

  const placeOrder = useMutation({
    mutationFn: ({ order }: { order: OrderCreate }) => apiPost<Order>("/orders", order),
    onSuccess: (order) => {
      // Remember this customer: Config "Customer match data" and next-load
      // init-time advanced matching reflect the shipping details typed here.
      saveLastShipping(order.shipping);
      // GTM enhanced conversions: refresh the persistent variable with the
      // final order shipping (already published since checkout entry).
      stashEcUserDataForGtm(order.shipping);
      // No purchase track here: ThankYou fires it on mount, after its own
      // page_view: so page_view always precedes purchase in the log.
      clearCart();
      navigate(`/thank-you/${order.id}`);
    },
    onError: () => toast.error("Could not place the order. Please try again."),
  });

  if (!cart.length) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center animate-fade-up" data-testid="cart-empty">
        <h1 className="text-4xl font-semibold">Your bag is empty.</h1>
        <p className="mt-3 text-[#6E6E73]">Add the featured product to start the checkout funnel.</p>
        <Link to="/shop" className="mt-8 inline-flex rounded-full bg-[#0071E3] px-6 py-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#0077ED]" data-testid="cart-empty-shop-link">
          Continue shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold animate-fade-up sm:text-5xl" data-testid="cart-title">
            Review your bag.
          </h1>
          <p className="mt-2 text-[#6E6E73]">Free returns · secure (fake) checkout.</p>
        </div>
        <button type="button" onClick={abandonCheckout} className="text-sm text-[#6E6E73] underline decoration-dotted underline-offset-4 hover:text-[#1D1D1F]" data-testid="checkout-abandon-button">
          Simulate checkout abandonment
        </button>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_minmax(0,380px)]">
        <div className="space-y-6">
          {/* Bag */}
          <section className="rounded-2xl border border-[#E5E5EA] bg-white p-6" data-testid="cart-items">
            {cart.map((l) => (
              <div key={l.product.id} className="flex items-center gap-5" data-testid={`cart-line-${l.product.id}`}>
                <img src={l.product.thumbnail} alt={l.product.title} className="size-24 rounded-xl bg-[#F5F5F7] object-contain p-2" />
                <div className="flex-1">
                  <p className="font-medium">{l.product.title}</p>
                  <p className="text-sm text-[#6E6E73]">{idr(l.product.price)} each</p>
                  <div className="mt-2 inline-flex items-center rounded-full border border-[#D2D2D7]">
                    <button type="button" className="p-2 transition-colors duration-150 hover:text-[#0071E3]" onClick={() => setCartLine(l.product, Math.max(1, l.quantity - 1))} aria-label="Decrease" data-testid="cart-qty-decrease">
                      <Minus className="size-3.5" />
                    </button>
                    <span className="w-6 text-center text-sm" data-testid="cart-qty-value">{l.quantity}</span>
                    <button type="button" className="p-2 transition-colors duration-150 hover:text-[#0071E3]" onClick={() => setCartLine(l.product, Math.min(10, l.quantity + 1))} aria-label="Increase" data-testid="cart-qty-increase">
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{idr(l.product.price * l.quantity)}</p>
                  <button type="button" onClick={() => setCartLine(l.product, 0)} className="mt-1 text-xs text-[#0071E3] hover:underline" data-testid="cart-remove-button">
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </section>

          <Section n={1} title="Shipping" done={shippingDone} active={!shippingDone}>
            <p className="mb-4 text-xs leading-relaxed text-[#86868B]" data-testid="checkout-shipping-locked-note">Prefilled from Customer match data on the Config page and locked: edit it there to change these details.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="name" label="Full name" value={shipping.full_name} onChange={setS("full_name")} testid="checkout-shipping-name-input" readOnly />
              <Field id="email" label="Email" type="email" value={shipping.email} onChange={setS("email")} testid="checkout-shipping-email-input" readOnly />
              <Field id="phone" label="Phone (optional)" type="tel" placeholder="+6281234567890" value={shipping.phone ?? ""} onChange={setS("phone")} testid="checkout-shipping-phone-input" readOnly />
              <div className="sm:col-span-2">
                <Field id="address" label="Street address" value={shipping.address} onChange={setS("address")} testid="checkout-shipping-address-input" readOnly />
              </div>
              <Field id="city" label="City" value={shipping.city} onChange={setS("city")} testid="checkout-shipping-city-input" readOnly />
              <Field id="postal" label="Postal code" value={shipping.postal_code} onChange={setS("postal_code")} testid="checkout-shipping-postal-input" readOnly />
              <div className="sm:col-span-2">
                <Field id="country" label="Country" value={shipping.country} onChange={setS("country")} testid="checkout-shipping-country-input" readOnly />
              </div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {TIERS.map((t) => (
                <label key={t.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors duration-150 ${shipping.shipping_tier === t.id ? "border-[#0071E3] bg-[#E8F0FE]/40" : "border-[#E5E5EA]"}`} data-testid={`checkout-shipping-tier-${t.id.toLowerCase()}`}>
                  <input type="radio" name="tier" className="accent-[#0071E3]" checked={shipping.shipping_tier === t.id} onChange={() => setS("shipping_tier")(t.id)} />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{t.label}</span>
                    <span className="block text-xs text-[#6E6E73]">{t.eta}</span>
                  </span>
                  <span className="text-right text-sm">
                    {t.id === "Express" && freeExpressEligible ? (
                      <>
                        <span className="mr-2 text-[#86868B] line-through">{idr(t.cost)}</span>
                        <span className="font-semibold text-[#1E7E34]" data-testid="checkout-express-free-badge">Free</span>
                      </>
                    ) : t.cost ? idr(t.cost) : "Free"}
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={submitShipping} className="h-11 rounded-full bg-[#1D1D1F] px-6 text-white transition-[background-color,transform] duration-150 hover:bg-black active:scale-[0.98]" data-testid="checkout-shipping-continue-button">
                {shippingDone ? "Shipping saved ✓" : "Continue to payment"}
              </Button>
            </div>
          </Section>

          <Section n={2} title="Payment" done={paymentDone} active={shippingDone && !paymentDone}>
            <div className="grid gap-3 sm:grid-cols-3">
              {PAYMENTS.map((p) => (
                <label key={p.id} className={`flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-4 transition-colors duration-150 ${payment === p.id ? "border-[#0071E3] bg-[#E8F0FE]/40" : "border-[#E5E5EA]"}`} data-testid={`checkout-payment-method-${p.id}`}>
                  <span className="flex w-full items-center justify-between">
                    <p.icon className="size-5" />
                    <input type="radio" name="payment" className="accent-[#0071E3]" checked={payment === p.id} disabled={!shippingDone} onChange={() => { setPayment(p.id); setPaymentDone(false); }} data-testid={`checkout-payment-radio-${p.id}`} />
                  </span>
                  <span className="text-sm font-medium">{p.label}</span>
                </label>
              ))}
            </div>
            {payment === "credit_card" && (
              <div className="mt-5 grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
                <Field id="cc" label="Card number" value={card.number} onChange={(v) => { setCard((c) => ({ ...c, number: v })); setPaymentDone(false); }} testid="checkout-card-number-input" />
                <Field id="exp" label="Expiry" value={card.expiry} placeholder="MM/YY" onChange={(v) => setCard((c) => ({ ...c, expiry: v }))} testid="checkout-card-expiry-input" />
                <Field id="cvc" label="CVC" value={card.cvc} onChange={(v) => setCard((c) => ({ ...c, cvc: v }))} testid="checkout-card-cvc-input" />
              </div>
            )}
            <div className="mt-5 flex justify-end">
              <Button onClick={submitPayment} disabled={!shippingDone} className="h-11 rounded-full bg-[#1D1D1F] px-6 text-white transition-[background-color,transform] duration-150 hover:bg-black active:scale-[0.98]" data-testid="checkout-payment-continue-button">
                {paymentDone ? "Payment saved ✓" : "Continue to review"}
              </Button>
            </div>
          </Section>
        </div>

        {/* Summary */}
        <aside className="h-fit rounded-2xl border border-[#E5E5EA] bg-white p-6 lg:sticky lg:top-20" data-testid="checkout-summary">
          <h2 className="text-xl font-semibold">Order summary</h2>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-[#6E6E73]">Subtotal</dt><dd data-testid="checkout-subtotal">{idr(subtotal)}</dd></div>
            <div className="flex gap-2">
              <Input value={couponCode} onChange={(event) => setCouponCode(event.target.value)} placeholder="Coupon code" aria-label="Coupon code" className="h-9 bg-white uppercase" data-testid="checkout-coupon-input" />
              <Button type="button" variant="outline" onClick={applyCoupon} disabled={Boolean(appliedCoupon)} className="h-9 shrink-0 rounded-full px-4" data-testid="checkout-coupon-apply">
                Apply
              </Button>
            </div>
            <p className="-mt-2 text-[11px] text-[#86868B]">Try SANDBOX10 for 10% off.</p>
            {appliedCoupon && (
              <>
                <div className="flex justify-between text-[#1E7E34]"><dt>Coupon · {appliedCoupon}</dt><dd data-testid="checkout-discount">−{idr(discount)}</dd></div>
                <div className="flex justify-between"><dt className="text-[#6E6E73]">Discounted subtotal</dt><dd>{idr(discountedSubtotal)}</dd></div>
              </>
            )}
            {freeExpressTreatment && (
              <div className="rounded-xl bg-[#EAF4FF] p-3" data-testid="free-express-progress">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-[#1D1D1F]">
                    <Truck className="size-4 shrink-0 text-[#0071E3]" />
                    {freeExpressEligible ? (
                      <span data-testid="free-express-unlocked">FREE Express unlocked</span>
                    ) : (
                      <span>
                        Add <span className="font-semibold" data-testid="free-express-remaining">{idr(freeExpressRemaining)}</span> for FREE Express shipping
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[#6E6E73]">
                    {idr(discountedSubtotal)} / {idr(FREE_EXPRESS_THRESHOLD_IDR)}
                  </span>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-white"
                  role="progressbar"
                  aria-label="Progress toward free Express shipping"
                  aria-valuemin={0}
                  aria-valuemax={FREE_EXPRESS_THRESHOLD_IDR}
                  aria-valuenow={Math.min(discountedSubtotal, FREE_EXPRESS_THRESHOLD_IDR)}
                  data-testid="free-express-progress-bar"
                >
                  <div className="h-full rounded-full bg-[#0071E3] transition-[width] duration-300" style={{ width: `${freeExpressProgress}%` }} />
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#6E6E73]" data-testid="free-express-threshold-note">
                  {freeExpressEligible
                    ? shipping.shipping_tier === "Express"
                      ? "Express is Rp0 on this order. The server checks the discounted-subtotal threshold before waiving the fee."
                      : "Threshold reached: choose Express and the Rp150.000 fee is waived."
                    : `Free Express applies at ${idr(FREE_EXPRESS_THRESHOLD_IDR)} discounted subtotal (after coupon, before tax).`}
                </p>
              </div>
            )}
            <div className="flex justify-between"><dt className="text-[#6E6E73]">Shipping ({shipping.shipping_tier})</dt><dd data-testid="checkout-shipping-cost">{shipCost ? idr(shipCost) : "Free"}</dd></div>
            <div className="flex justify-between"><dt className="text-[#6E6E73]">PPN (11%)</dt><dd data-testid="checkout-tax">{idr(tax)}</dd></div>
            <div className="flex justify-between border-t border-[#E5E5EA] pt-3 text-base font-semibold"><dt>Total</dt><dd data-testid="checkout-total">{idr(total)}</dd></div>
          </dl>
          <Button
            disabled={!shippingDone || !paymentDone || placeOrder.isPending}
            onClick={() =>
              placeOrder.mutate({
                order: {
                  items: cart.map((l) => ({
                    item_id: l.product.id,
                    item_name: l.product.title,
                    price: l.product.price,
                    quantity: l.quantity,
                    item_brand: l.product.brand ?? null,
                    item_category: l.product.category,
                    thumbnail: l.product.thumbnail,
                  })),
                  shipping,
                  payment_type: PAYMENTS.find((p) => p.id === payment)!.label,
                  coupon: appliedCoupon,
                  free_express_applied: expressWaived,
                },
              })
            }
            className="mt-6 h-12 w-full rounded-full bg-[#0071E3] text-base text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-[0.98]"
            data-testid="checkout-place-order-button"
          >
            {placeOrder.isPending ? "Placing order…" : "Place order"}
          </Button>
          {(!shippingDone || !paymentDone) && (
            <p className="mt-3 text-center text-xs text-[#86868B]" data-testid="checkout-place-order-hint">
              Complete shipping and payment to place your order.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
