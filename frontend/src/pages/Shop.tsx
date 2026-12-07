import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Lock, MousePointerClick, Star } from "lucide-react";
import { toItem, useShop } from "@/context/ShopContext";
import { idr, useTrackOnce } from "@/hooks/useTrackOnce";
import { FEATURED_ID, fetchProducts } from "@/lib/products";

const LIST = { item_list_id: "home_featured", item_list_name: "Home – Featured Products" };

export default function Shop() {
  const { config, track } = useShop();
  const { data: products, isLoading, isError } = useQuery({ queryKey: ["products"], queryFn: fetchProducts });
  const featured = products?.find((p) => p.id === FEATURED_ID);

  const listParams = useMemo(
    () => (products ? { ...LIST, items: products.map((p, i) => toItem(p, 1, i)) } : null),
    [products],
  );
  useTrackOnce("view_item_list", listParams);

  const onSelect = () => {
    if (featured) track("select_item", { ...LIST, items: [toItem(featured, 1, 0)] });
  };

  return (
    <div>
      {!config?.configured && (
        <div className="border-b border-[#F5C2C0] bg-[#FDECEA] px-4 py-2 text-center text-sm text-[#8A1C14]" data-testid="shop-not-configured-banner">
          No analytics platform is active. <Link to="/" className="font-medium underline">Configure one first</Link>.
        </div>
      )}

      {/* Promo banner */}
      <section className="bg-black text-[#F5F5F7]" data-testid="promo-banner">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:px-8 lg:py-20">
          <div className="animate-fade-up">
            <span className="rounded-full bg-[#2997FF]/15 px-3 py-1 text-xs font-medium text-[#2997FF]">
              Promo Gajian · Diskon 20%
            </span>
            <h1 className="mt-5 text-5xl font-semibold leading-[1.05] sm:text-6xl">
              Lash Princess.
              <br />
              <span className="text-[#A1A1A6]">Volume, reimagined.</span>
            </h1>
            <p className="mt-5 max-w-md text-lg text-[#A1A1A6]">
              Our featured product of the season. Dramatic, long-lasting lashes — and a perfectly
              instrumented purchase funnel.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <Link
                to={`/product/${FEATURED_ID}`}
                onClick={onSelect}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-95"
                data-testid="promo-banner-shop-button"
              >
                Buy now <ArrowRight className="size-4" />
              </Link>
              <span className="text-sm text-[#86868B]">Free shipping on Standard delivery</span>
            </div>
          </div>
          <div className="relative mx-auto aspect-square w-full max-w-md animate-fade-up [animation-delay:120ms]">
            <div className="absolute inset-8 rounded-full bg-[#2997FF]/20 blur-3xl" />
            <img
              src="https://cdn.dummyjson.com/product-images/beauty/essence-mascara-lash-princess/1.webp"
              alt="Essence Mascara Lash Princess"
              className="relative size-full rounded-3xl bg-[#F5F5F7] object-contain p-8"
            />
          </div>
        </div>
      </section>

      {/* Product list */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-semibold">The latest. <span className="text-[#86868B]">Take a look.</span></h2>
            <p className="mt-2 text-sm text-[#6E6E73]">
              Live from dummyjson.com · only the highlighted product is clickable in this demo.
            </p>
          </div>
        </div>

        {isError && (
          <p className="mt-8 rounded-2xl bg-white p-6 text-sm text-[#6E6E73]" data-testid="products-error">
            Couldn’t load products from dummyjson.com right now.
          </p>
        )}

        <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4" data-testid="product-grid">
          {isLoading &&
            Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-white" />
            ))}
          {products?.map((p, i) => {
            const clickable = p.id === FEATURED_ID;
            const body = (
              <>
                <div className="relative aspect-square overflow-hidden rounded-xl bg-[#F5F5F7]">
                  <img
                    src={p.thumbnail}
                    alt={p.title}
                    loading="lazy"
                    className={`size-full object-contain p-4 transition-transform duration-500 ${clickable ? "group-hover:scale-105" : ""}`}
                  />
                  <span
                    className={`absolute left-2 top-2 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                      clickable ? "bg-[#E8F0FE] text-[#1A73E8]" : "bg-white/90 text-[#86868B]"
                    }`}
                  >
                    {clickable ? <MousePointerClick className="size-3" /> : <Lock className="size-3" />}
                    {clickable ? "Clickable demo" : "Showcase only"}
                  </span>
                </div>
                <div className="mt-4 px-1">
                  <p className="text-[11px] uppercase tracking-wide text-[#86868B]">{p.brand ?? p.category}</p>
                  <p className="mt-1 line-clamp-1 font-medium" data-testid={`product-card-title-${p.id}`}>{p.title}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-semibold" data-testid={`product-card-price-${p.id}`}>{idr(p.price)}</span>
                    {p.rating !== undefined && (
                      <span className="flex items-center gap-1 text-xs text-[#6E6E73]">
                        <Star className="size-3 fill-[#1D1D1F] text-[#1D1D1F]" /> {p.rating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </>
            );
            return clickable ? (
              <Link
                key={p.id}
                to={`/product/${p.id}`}
                onClick={onSelect}
                style={{ animationDelay: `${i * 50}ms` }}
                className="group animate-fade-up rounded-2xl border-2 border-[#0071E3] bg-white p-3 shadow-[0_10px_40px_-12px_rgba(0,113,227,0.35)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1"
                data-testid={`product-card-${p.id}`}
              >
                <span data-testid="product-clickable-link-1">{body}</span>
              </Link>
            ) : (
              <div
                key={p.id}
                title="Showcase only — just the highlighted product is clickable in this demo"
                aria-disabled="true"
                style={{ animationDelay: `${i * 50}ms` }}
                className="animate-fade-up cursor-not-allowed rounded-2xl border border-[#E5E5EA] bg-white p-3 opacity-75"
                data-testid={`product-card-${p.id}`}
              >
                {body}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
