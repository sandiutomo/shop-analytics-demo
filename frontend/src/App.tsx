import { Routes, Route } from "react-router-dom";
import { ShopProvider } from "@/context/ShopContext";
import AppShell from "@/components/AppShell";
import Config from "@/pages/Config";
import Shop from "@/pages/Shop";
import ProductDetail from "@/pages/ProductDetail";
import Cart from "@/pages/Cart";
import ThankYou from "@/pages/ThankYou";
import Insights from "@/pages/Insights";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ShopProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Config />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/product/:id" element={<ProductDetail />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/thank-you/:orderId" element={<ThankYou />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="*" element={<Shop />} />
        </Route>
      </Routes>
    </ShopProvider>
  );
}
