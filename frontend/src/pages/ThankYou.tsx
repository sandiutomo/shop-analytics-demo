import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, Circle, Download, RotateCcw } from "lucide-react";
import { apiGet } from "@/lib/api";
import { useShop } from "@/context/ShopContext";
import { idr } from "@/hooks/useTrackOnce";
import type { Order } from "@/lib/types";

const FUNNEL = [
  "view_item_list",
  "select_item",
  "view_item",
  "add_to_cart",
  "begin_checkout",
  "add_shipping_info",
  "add_payment_info",
  "purchase",
];

export default function ThankYou() {
  const { orderId = "" } = useParams();
  const navigate = useNavigate();
  const { events, clearEvents, track } = useShop();
  const { data: order, isError } = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => apiGet<Order>(`/orders/${orderId}`),
  });
  const fired = new Set(events.map((e) => e.name));
  const repeatTransactionId = order ? `${order.transaction_id}-R1` : null;
  const reactivationTransactionId = order ? `${order.transaction_id}-REACTIVATION` : null;
  const refundSimulated = order && events.some((event) => event.name === "refund" && event.payload.transaction_id === order.transaction_id);
  const repeatSimulated = repeatTransactionId && events.some((event) => event.name === "purchase" && event.payload.transaction_id === repeatTransactionId);
  const reactivationSimulated = reactivationTransactionId && events.some((event) => event.name === "purchase" && event.payload.transaction_id === reactivationTransactionId);
  const eventItems = order?.items.map((item) => ({
    item_id: String(item.item_id),
    item_name: item.item_name,
    item_brand: item.item_brand ?? "Generic",
    item_category: item.item_category ?? "",
    price: item.price,
    quantity: item.quantity,
  })) ?? [];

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
      coupon: order.coupon ?? "",
      discount: order.discount,
      purchase_type: "repeat",
      items: eventItems,
    });
  };

  const simulateReactivation = () => {
    if (!order || !reactivationTransactionId || reactivationSimulated) return;
    track("purchase", {
      transaction_id: reactivationTransactionId,
      currency: order.currency,
      value: order.total,
      tax: order.tax,
      shipping: order.shipping_cost,
      coupon: order.coupon ?? "",
      discount: order.discount,
      purchase_type: "reactivation",
      inactivity_days: 120,
      items: eventItems,
    });
  };

  const exportLog = () => {
    const blob = new Blob([JSON.stringify([...events].reverse(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `analytics-session-${order?.transaction_id ?? "log"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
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

      <div className="mt-12 grid gap-6 md:grid-cols-[1.2fr_1fr]">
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
                <button type="button" onClick={simulateRefund} disabled={Boolean(refundSimulated)} className="rounded-full border border-[#D2D2D7] px-4 py-2 text-xs font-medium transition-colors hover:border-[#1D1D1F] disabled:cursor-not-allowed disabled:opacity-50" data-testid="thank-you-refund-button">
                  {refundSimulated ? "Refund event simulated" : "Simulate full refund"}
                </button>
                <button type="button" onClick={simulateRepeatPurchase} disabled={Boolean(repeatSimulated)} className="rounded-full bg-[#0071E3] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-50" data-testid="thank-you-repeat-purchase-button">
                  {repeatSimulated ? "Repeat purchase simulated" : "Simulate repeat purchase"}
                </button>
                <button type="button" onClick={simulateReactivation} disabled={Boolean(reactivationSimulated)} className="rounded-full border border-[#D2D2D7] px-4 py-2 text-xs font-medium transition-colors hover:border-[#1D1D1F] disabled:cursor-not-allowed disabled:opacity-50" data-testid="thank-you-reactivation-button">
                  {reactivationSimulated ? "Reactivation simulated" : "Simulate 120-day reactivation"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#86868B]">These controls emit demo analytics events only; they do not issue refunds or charge a payment method. The reactivation control simulates a 120-day lapse.</p>
            </>
          ) : (
            <div className="mt-5 h-40 animate-pulse rounded-xl bg-[#F5F5F7]" />
          )}
        </section>

        <section className="rounded-2xl bg-[#121214] p-6 text-[#F5F5F7]" data-testid="thank-you-funnel">
          <h2 className="text-xl font-semibold">Funnel coverage</h2>
          <p className="mt-1 text-sm text-[#98989D]">Events captured this session</p>
          <ol className="mt-5 space-y-2.5">
            {FUNNEL.map((name, i) => {
              const ok = fired.has(name);
              return (
                <li key={name} style={{ animationDelay: `${i * 70}ms` }} className="flex animate-fade-up items-center gap-3 font-mono text-sm" data-testid={`thank-you-funnel-${name}`}>
                  {ok ? <Check className="size-4 text-[#7EE787]" /> : <Circle className="size-4 text-[#98989D]" />}
                  <span className={ok ? "text-[#F5F5F7]" : "text-[#98989D]"}>{name}</span>
                </li>
              );
            })}
          </ol>
          <button type="button" onClick={exportLog} className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm transition-colors duration-150 hover:bg-white/20" data-testid="thank-you-export-button">
            <Download className="size-4" /> Export event log (JSON)
          </button>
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
