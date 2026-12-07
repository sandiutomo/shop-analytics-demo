import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Minus, Plus, ShieldCheck, Star, Truck } from "lucide-react";
import { toast } from "sonner";
import { toItem, useShop } from "@/context/ShopContext";
import { idr, useTrackOnce } from "@/hooks/useTrackOnce";
import { CURRENCY, FEATURED_ID, fetchProduct } from "@/lib/products";
import { Button } from "@/components/ui/button";

export default function ProductDetail() {
  const { id = String(FEATURED_ID) } = useParams();
  const navigate = useNavigate();
  const { track, setCartLine } = useShop();
  const showcaseOnly = Number(id) !== FEATURED_ID;
  const { data: product, isLoading, isError } = useQuery({
    queryKey: ["product", id],
    queryFn: () => fetchProduct(id),
    enabled: !showcaseOnly,
  });
  const [qty, setQty] = useState(1);
  const [imgIdx, setImgIdx] = useState(0);

  const viewParams = useMemo(
    () => (product ? { currency: CURRENCY, value: product.price, items: [toItem(product)] } : null),
    [product],
  );
  useTrackOnce("view_item", viewParams);

  if (showcaseOnly) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center" data-testid="product-showcase-only">
        <h1 className="text-3xl font-semibold">This product is showcase only.</h1>
        <p className="mt-3 text-[#6E6E73]">Only the featured product is part of the demo funnel.</p>
        <Link to={`/product/${FEATURED_ID}`} className="mt-6 inline-block text-[#0071E3] hover:underline">
          View the featured product
        </Link>
      </div>
    );
  }

  const addToCart = () => {
    if (!product) return;
    setCartLine(product, qty);
    track("add_to_cart", {
      currency: CURRENCY,
      value: product.price * qty,
      items: [toItem(product, qty)],
    });
    toast.success(`Added ${qty} × ${product.title} to your bag`);
    navigate("/cart");
  };

  const images = product?.images?.length ? product.images : product ? [product.thumbnail] : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <Link to="/shop" className="inline-flex items-center gap-1 text-sm text-[#0071E3] hover:underline" data-testid="product-back-link">
        <ChevronLeft className="size-4" /> Store
      </Link>

      {isError && <p className="mt-8 text-[#6E6E73]" data-testid="product-error">Couldn’t load this product.</p>}
      {isLoading && <div className="mt-8 h-[480px] animate-pulse rounded-3xl bg-white" />}

      {product && (
        <div className="mt-6 grid gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div className="lg:sticky lg:top-20 lg:self-start">
            <div className="aspect-square animate-fade-up overflow-hidden rounded-3xl bg-white">
              <img src={images[imgIdx]} alt={product.title} className="size-full object-contain p-10" data-testid="product-main-image" />
            </div>
            {images.length > 1 && (
              <div className="mt-4 flex gap-3">
                {images.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setImgIdx(i)}
                    className={`size-20 overflow-hidden rounded-xl border-2 bg-white transition-colors duration-150 ${i === imgIdx ? "border-[#0071E3]" : "border-transparent hover:border-[#E5E5EA]"}`}
                    data-testid={`product-thumb-${i}`}
                  >
                    <img src={src} alt="" className="size-full object-contain p-2" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="animate-fade-up [animation-delay:80ms]">
            <p className="text-sm font-medium text-[#B64400]">New</p>
            <h1 className="mt-1 text-4xl font-semibold sm:text-5xl" data-testid="product-title">{product.title}</h1>
            <div className="mt-3 flex items-center gap-3 text-sm text-[#6E6E73]">
              <span>{product.brand}</span>
              <span>·</span>
              <span className="flex items-center gap-1" data-testid="product-rating">
                <Star className="size-3.5 fill-[#1D1D1F] text-[#1D1D1F]" /> {product.rating?.toFixed(2)}
              </span>
              <span>·</span>
              <span className="capitalize">{product.category}</span>
            </div>
            <p className="mt-6 text-lg leading-relaxed text-[#1D1D1F]/80" data-testid="product-description">{product.description}</p>

            <div className="mt-8 rounded-2xl border border-[#E5E5EA] bg-white p-6">
              <div className="flex items-baseline justify-between">
                <span className="text-3xl font-semibold" data-testid="product-price">{idr(product.price)}</span>
                <span className="text-sm text-[#1E7E34]" data-testid="product-stock">
                  {product.availabilityStatus} · {product.stock} left
                </span>
              </div>
              <div className="mt-6 flex items-center gap-4">
                <div className="flex items-center rounded-full border border-[#D2D2D7]">
                  <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="p-3 transition-colors duration-150 hover:text-[#0071E3]" aria-label="Decrease" data-testid="product-qty-decrease">
                    <Minus className="size-4" />
                  </button>
                  <span className="w-8 text-center font-medium" data-testid="product-qty-value">{qty}</span>
                  <button type="button" onClick={() => setQty((q) => Math.min(10, q + 1))} className="p-3 transition-colors duration-150 hover:text-[#0071E3]" aria-label="Increase" data-testid="product-qty-increase">
                    <Plus className="size-4" />
                  </button>
                </div>
                <Button
                  onClick={addToCart}
                  className="h-12 flex-1 rounded-full bg-[#0071E3] text-base text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-[0.98]"
                  data-testid="product-add-to-cart-button"
                >
                  Add to Bag · {idr(product.price * qty)}
                </Button>
              </div>
            </div>

            <dl className="mt-8 divide-y divide-[#E5E5EA] text-sm">
              {[
                [Truck, "Shipping", product.shippingInformation],
                [ShieldCheck, "Warranty", product.warrantyInformation],
                [ShieldCheck, "Returns", product.returnPolicy],
              ].map(([Icon, k, v]) => {
                const I = Icon as typeof Truck;
                return (
                  <div key={k as string} className="flex items-center gap-3 py-3">
                    <I className="size-4 text-[#86868B]" />
                    <dt className="w-24 text-[#6E6E73]">{k as string}</dt>
                    <dd>{(v as string) ?? "—"}</dd>
                  </div>
                );
              })}
              <div className="flex items-center gap-3 py-3">
                <span className="size-4" />
                <dt className="w-24 text-[#6E6E73]">SKU</dt>
                <dd className="font-mono text-xs">{product.sku}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
