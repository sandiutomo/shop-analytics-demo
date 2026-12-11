import { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, RotateCcw } from "lucide-react";
import { apiGet } from "@/lib/api";
import { useShop } from "@/context/ShopContext";
import { buildUserData } from "@/lib/userData";
import { idr } from "@/hooks/useTrackOnce";
import type { Order } from "@/lib/types";

export default function ThankYou() {
  const { orderId = "" } = useParams();
  const navigate = useNavigate();
  const { config, events, clearEvents, track } = useShop();
  const { data: order, isError } = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => apiGet<Order>(`/orders/${orderId}`),
  });
  const repeatTransactionId = order ? `${order.transaction_id}-R1` : null;
  const refundSimulated = order && events.some((event) => event.name === "refund" && event.payload.transaction_id === order.transaction_id);
  const repeatSimulated = repeatTransactionId && events.some((event) => event.name === "purchase" && event.payload.transaction_id === repeatTransactionId);
  const eventItems = useMemo(() => order?.items.map((item) => ({
    item_id: String(item.item_id),
    item_name: item.item_name,
    item_brand: item.item_brand ?? "Generic",
    item_category: item.item_category ?? "",
    price: item.price,
    quantity: item.quantity,
  })) ?? [], [order]);

  // Purchase fires here, not on Cart: track() synthesizes this route's
  // page_view ahead of it, so page_view always precedes purchase.
  const purchaseFiredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!order || !config?.configured || purchaseFiredRef.current === order.transaction_id) return;
    if (events.some((event) => event.name === "purchase" && event.payload.transaction_id === order.transaction_id)) {
      purchaseFiredRef.current = order.transaction_id;
      return;
    }
    purchaseFiredRef.current = order.transaction_id;
    track("purchase", {
      transaction_id: order.transaction_id,
      currency: order.currency,
      value: order.total,
      tax: order.tax,
      shipping: order.shipping_cost,
      shipping_tier: order.shipping.shipping_tier,
      free_express_applied: order.free_express_applied ?? false,
      coupon: order.coupon ?? "",
      discount: order.discount,
      items: eventItems,
    }, undefined, buildUserData(order.shipping));
  }, [order, config, events, track, eventItems]);

  const simulateRefund = () => {
    if (!order || refundSimulated) return;
    track("refund", {
      transaction_id: order.transaction_id,
      currency: order.currency,
      value: order.total,
      coupon: order.coupon ?? "",
      items: eventItems,
      simulation: true,
    });
  };

  const simulateRepeatPurchase = () => {
    if (!order || !repeatTransactionId || repeatSimulated) return;
    track("purchase", {
      transaction_id: repeatTransactionId,
      currency: order.currency,
      value: order.total,
      tax: order.tax,
      shipping: order.shipping_cost,
      shipping_tier: order.shipping.shipping_tier,
      free_express_applied: order.free_express_applied ?? false,
      coupon: order.coupon ?? "",
      discount: order.discount,
      purchase_type: "repeat",
      items: eventItems,
    }, undefined, buildUserData(order.shipping));
  };

  const restart = () => {
    clearEvents();
    navigate("/");
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
      <div className="flex size-16 animate-pop-in items-center justify-center rounded-full bg-[#1E7E34] text-white">
        <Check className="size-8" strokeWidth={2.5} />
      </div>
      <h1 className="mt-6 animate-fade-up text-5xl font-semibold sm:text-6xl" data-testid="thank-you-title">
        Thank you.
        <br />
        <span className="text-[#86868B]">Your order is placed.</span>
      </h1>
      {order && (
        <p className="mt-4 text-lg text-[#6E6E73]">
          Order <span className="font-mono text-[#1D1D1F]" data-testid="thank-you-order-id">{order.transaction_id}</span> ·
          confirmation sent to {order.shipping.email}
        </p>
      )}
      {isError && <p className="mt-4 text-[#6E6E73]" data-testid="thank-you-order-error">We couldn’t load the order details.</p>}

      <div className="mt-12 grid gap-6">
        <section className="rounded-2xl border border-[#E5E5EA] bg-white p-6" data-testid="thank-you-receipt">
          <h2 className="text-xl font-semibold">Receipt</h2>
          {order ? (
            <>
              {order.items.map((i) => (
                <div key={i.item_id} className="mt-5 flex items-center gap-4">
                  {i.thumbnail && <img src={i.thumbnail} alt="" className="size-16 rounded-xl bg-[#F5F5F7] object-contain p-1" />}
                  <div className="flex-1">
                    <p className="font-medium">{i.item_name}</p>
                    <p className="text-sm text-[#6E6E73]">Qty {i.quantity}</p>
                  </div>
                  <p>{idr(i.price * i.quantity)}</p>
                </div>
              ))}
              <dl className="mt-6 space-y-2 border-t border-[#E5E5EA] pt-4 text-sm">
                <div className="flex justify-between"><dt className="text-[#6E6E73]">Subtotal</dt><dd>{idr(order.subtotal)}</dd></div>
                {order.discount > 0 && <div className="flex justify-between text-[#1E7E34]"><dt>Coupon · {order.coupon}</dt><dd>−{idr(order.discount)}</dd></div>}
                <div className="flex justify-between"><dt className="text-[#6E6E73]">Shipping ({order.shipping.shipping_tier})</dt><dd>{order.shipping_cost ? idr(order.shipping_cost) : "Free"}</dd></div>
                <div className="flex justify-between"><dt className="text-[#6E6E73]">PPN (11%)</dt><dd>{idr(order.tax)}</dd></div>
                <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd data-testid="thank-you-total">{idr(order.total)}</dd></div>
              </dl>
              <p className="mt-5 text-sm text-[#6E6E73]">
                Paid with {order.payment_type} · Ships to {order.shipping.full_name}, {order.shipping.city}, {order.shipping.country}
              </p>
              <div className="mt-5 flex flex-wrap gap-2 border-t border-[#E5E5EA] pt-4">
                <button type="button" onClick={simulateRefund} disabled={Boolean(refundSimulated)} className="rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-2 text-xs font-medium text-[#D70015] transition-colors hover:bg-[#FF3B30]/20 disabled:cursor-not-allowed disabled:opacity-50" data-testid="thank-you-refund-button">
                  {refundSimulated ? "Refund event simulated" : "Simulate full refund"}
                </button>
                <button type="button" onClick={simulateRepeatPurchase} disabled={Boolean(repeatSimulated)} className="rounded-full bg-[#0071E3] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-50" data-testid="thank-you-repeat-purchase-button">
                  {repeatSimulated ? "Repeat purchase simulated" : "Simulate repeat purchase"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#86868B]">These controls emit demo analytics events only; they do not issue refunds or charge a payment method.</p>
            </>
          ) : (
            <div className="mt-5 h-40 animate-pulse rounded-xl bg-[#F5F5F7]" />
          )}
        </section>

      </div>

      <div className="mt-10 flex flex-wrap gap-4">
        <button type="button" onClick={restart} className="inline-flex items-center gap-2 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-95" data-testid="thank-you-restart-simulation-button">
          <RotateCcw className="size-4" /> Start a new simulation
        </button>
        <Link to="/shop" className="inline-flex items-center rounded-full px-6 py-3 text-sm font-medium text-[#0071E3] hover:underline" data-testid="thank-you-continue-shopping-link">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
