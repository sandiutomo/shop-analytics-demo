import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowRight, ChevronDown, Search, Star } from "lucide-react";
import { toItem, useShop } from "@/context/ShopContext";
import { experimentBucket } from "@/lib/analytics";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { idr, useTrackOnce } from "@/hooks/useTrackOnce";
import { FEATURED_ID, fetchProducts } from "@/lib/products";

const LIST = { item_list_id: "home_featured", item_list_name: "Home – Featured Products" };
const matchesSearch = (product: { title: string; brand?: string; category: string }, term: string) =>
  `${product.title} ${product.brand ?? ""} ${product.category}`.toLowerCase().includes(term.toLowerCase());

export default function Shop() {
  const { config, track, visitorId, experimentVariant, experimentProvider, experimentSimulated, experimentAllocation, experimentAssignedAt, swapExperimentVariant, experimentReady } = useShop();
  const { data: products, isLoading, isError } = useQuery({ queryKey: ["products"], queryFn: fetchProducts });
  const featured = products?.find((p) => p.id === FEATURED_ID);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const bucket = experimentVariant ? experimentBucket(visitorId) : null;
  const shortVisitorId = visitorId.length > 14 ? `${visitorId.slice(0, 8)}…${visitorId.slice(-4)}` : visitorId;
  const assignedAtLabel = experimentAssignedAt ? new Date(experimentAssignedAt).toLocaleString() : null;
  const provenanceRows: [string, string][] = experimentVariant ? [
    ["Experiment", "hero_cta_v1"],
    ["Variant", experimentVariant],
    ["Provider", experimentProvider ?? "None"],
    ["Mode", experimentSimulated ? "Simulated locally" : `Real ${experimentProvider ?? ""} experiment`],
    ["Visitor ID", shortVisitorId],
    ...(experimentSimulated && bucket !== null ? [
      ["Bucket", `${bucket} / 100 → ${bucket < experimentAllocation ? "treatment" : "control"}`] as [string, string],
      ["Allocation", `${100 - experimentAllocation}% control · ${experimentAllocation}% treatment`] as [string, string],
    ] : []),
    ["Assigned", assignedAtLabel ?? "Not visible locally"],
  ] : [];
  const experimentExposure = useMemo(() => experimentVariant ? ({
    experiment_key: "hero_cta_v1",
    experiment_variant: experimentVariant,
    experiment_name: "Hero call-to-action copy",
  }) : null, [experimentVariant]);
  const filteredProducts = useMemo(
    () => products?.filter((product) => matchesSearch(product, query)),
    [products, query],
  );

  const listParams = useMemo(
    () => (products ? { ...LIST, items: products.map((p, i) => toItem(p, 1, i)) } : null),
    [products],
  );
  useTrackOnce("view_item_list", listParams);
  useTrackOnce("experiment_exposure", experimentReady ? experimentExposure : null);

  const onSelect = (product: NonNullable<typeof products>[number], index: number) => {
    track("select_item", { ...LIST, items: [toItem(product, 1, index)] });
  };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = search.trim();
    setQuery(term);
    if (term) {
      const resultCount = products?.filter((product) => matchesSearch(product, term)).length;
      track("search", { search_term: term, ...(resultCount === undefined ? {} : { result_count: resultCount }) });
    }
  };

  return (
    <div>
      {!config?.configured && (
        <div className="border-b border-[#F5C2C0] bg-[#FDECEA] px-4 py-2 text-center text-sm text-[#8A1C14]" data-testid="shop-not-configured-banner">
          No analytics platform is active. <Link to="/" className="font-medium underline">Configure one first</Link>.
        </div>
      )}

      {/* Promo banner */}
      <section className="relative bg-black text-[#F5F5F7]" data-testid="promo-banner">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-10 sm:gap-10 sm:px-6 sm:py-14 md:grid-cols-2 lg:px-8 lg:py-20">
          <div className="animate-fade-up">
            <span className="rounded-full bg-[#2997FF]/15 px-3 py-1 text-xs font-medium text-[#2997FF]">
              Promo Gajian · Diskon 20%
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.05] sm:text-6xl">
              Lash Princess.
              <br />
              <span className="text-[#A1A1A6]">Volume, reimagined.</span>
            </h1>
            <p className="mt-5 max-w-md text-base text-[#A1A1A6] sm:text-lg">
              Our featured product of the season. Dramatic, long-lasting lashes: and a perfectly
              instrumented purchase funnel.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <Link
                to={`/product/${FEATURED_ID}`}
                onClick={(event) => {
                  if (!experimentReady) {
                    event.preventDefault();
                    return;
                  }
                  if (featured) onSelect(featured, products?.indexOf(featured) ?? 0);
                }}
                aria-disabled={!experimentReady}
                className={`inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-6 py-3 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-95 ${experimentReady ? "" : "cursor-wait opacity-70"}`}
                data-testid="promo-banner-shop-button"
              >
                {!experimentReady ? "Loading A/B test…" : experimentVariant === "control" ? "Buy now" : experimentVariant === "treatment" ? "Discover the product" : "Shop now"} <ArrowRight className="size-4" />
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
        {experimentVariant && (
          <div className="absolute inset-x-0 bottom-0 z-10 flex translate-y-1/2 justify-center px-4" data-testid="experiment-banner-border">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-[28px] bg-[#1D1D1F] px-3 py-1.5 shadow-lg ring-1 ring-white/10">
              <Popover>
                <PopoverTrigger
                  type="button"
                  aria-label="Assignment details for hero_cta_v1"
                  className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-[11px] text-[#A1A1A6] transition hover:border-white/40 hover:text-white"
                  data-testid="experiment-variant-badge"
                >
                  {`A/B test · ${experimentProvider} · ${experimentVariant}`} <ChevronDown className="size-3.5 opacity-70" />
                </PopoverTrigger>
                <PopoverContent side="bottom" align="center" sideOffset={10} className="w-80" data-testid="experiment-provenance-popover">
                  <p className="font-medium">Assignment provenance</p>
                  <div className="space-y-1.5">
                    {provenanceRows.map(([label, value]) => (
                      <div key={label} className="flex items-baseline justify-between gap-4">
                        <span className="text-xs text-[#6E6E73]">{label}</span>
                        <span className="text-right font-mono text-xs text-[#1D1D1F]" title={label === "Visitor ID" ? visitorId : undefined}>{value}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#86868B]">
                    {experimentSimulated
                      ? "Simulated locally: an FNV-1a hash of hero_cta_v1 + visitor ID picks the 0–99 bucket. Buckets below the treatment allocation get treatment; the same visitor always lands in the same bucket."
                      : `Assigned by ${experimentProvider}: this demo reads the result; the bucketing itself happens in ${experimentProvider}.`}
                  </p>
                </PopoverContent>
              </Popover>
              {experimentSimulated && (
                <button
                  type="button"
                  onClick={swapExperimentVariant}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[11px] font-medium text-[#A1A1A6] transition hover:border-white/40 hover:text-white active:scale-95"
                  data-testid="experiment-swap-variant-button"
                >
                  <ArrowLeftRight className="size-3.5" /> Swap variant
                </button>
              )}
              <span className="hidden text-[11px] text-[#A1A1A6] md:inline">Assignment is sticky per visitor{experimentSimulated ? "; Swap variant reassigns this browser" : "; Reset stats does not change it"}.</span>
              <span className="text-[11px] text-[#A1A1A6] md:hidden">Sticky per visitor.</span>
            </div>
          </div>
        )}
      </section>

      {/* Product list */}
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold sm:text-3xl">The latest. <span className="text-[#86868B]">Take a look.</span></h2>
            <p className="mt-2 text-sm text-[#6E6E73]">
              Search products and open any item to explore the instrumented journey.
            </p>
          </div>
          <form onSubmit={submitSearch} className="flex w-full gap-2 sm:max-w-sm" role="search">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="h-10 min-w-0 flex-1 rounded-full border border-[#D2D2D7] bg-white px-4 text-sm outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/20"
              data-testid="product-search-input"
            />
            <button type="submit" className="inline-flex items-center gap-2 rounded-full bg-[#1D1D1F] px-4 text-sm font-medium text-white hover:bg-black" data-testid="product-search-submit">
              <Search className="size-4" /> Search
            </button>
          </form>
        </div>
        {query && <p className="mt-4 text-sm text-[#6E6E73]" data-testid="product-search-count">{filteredProducts?.length ?? 0} results for “{query}”</p>}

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
          {filteredProducts?.map((p, i) => {
            const listIndex = products?.indexOf(p) ?? i;
            const body = (
              <>
                <div className="relative aspect-square overflow-hidden rounded-xl bg-[#F5F5F7]">
                  <img
                    src={p.thumbnail}
                    alt={p.title}
                    loading="lazy"
                    className="size-full object-contain p-4 transition-transform duration-500 group-hover:scale-105"
                  />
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
            return (
              <Link
                key={p.id}
                to={`/product/${p.id}`}
                onClick={() => onSelect(p, listIndex)}
                style={{ animationDelay: `${i * 50}ms` }}
                className="group animate-fade-up rounded-2xl border border-[#E5E5EA] bg-white p-3 transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[0_10px_40px_-12px_rgba(0,113,227,0.3)]"
                data-testid={`product-card-${p.id}`}
              >
                {body}
              </Link>
            );
          })}
          {filteredProducts?.length === 0 && <p className="col-span-full rounded-2xl bg-white p-8 text-center text-sm text-[#6E6E73]">No products match that search.</p>}
        </div>
      </section>
    </div>
  );
}
