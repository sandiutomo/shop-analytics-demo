import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import { ShopProvider } from "@/context/ShopContext";
import AppShell from "@/components/AppShell";
import Shop from "@/pages/Shop";
import ProductDetail from "@/pages/ProductDetail";
import Cart from "@/pages/Cart";
import ThankYou from "@/pages/ThankYou";

// Config + Insights are the heavy pages — lazy-load them so the shop funnel
// (/shop → checkout) doesn't pay for their chunks on first paint.
const Config = lazy(() => import("@/pages/Config"));
const Insights = lazy(() => import("@/pages/Insights"));

const PageFallback = () => (
  <div className="mx-auto max-w-7xl px-4 py-16 text-sm text-[#6E6E73] sm:px-6">Loading…</div>
);

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ShopProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Suspense fallback={<PageFallback />}><Config /></Suspense>} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/product/:id" element={<ProductDetail />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/thank-you/:orderId" element={<ThankYou />} />
          <Route path="/insights" element={<Suspense fallback={<PageFallback />}><Insights /></Suspense>} />
          <Route path="*" element={<Shop />} />
        </Route>
      </Routes>
    </ShopProvider>
  );
}
