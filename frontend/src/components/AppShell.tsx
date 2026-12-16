import { lazy, Suspense, useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { BarChart3, Cookie, ShoppingBag } from "lucide-react";
import { useShop } from "@/context/ShopContext";
import PlatformIcon from "@/components/PlatformIcon";
import { PLATFORM_META } from "@/lib/analytics";
import DemoScriptCoach from "@/components/DemoScriptCoach";
import ConsentBanner from "@/components/ConsentBanner";
import { Toaster } from "@/components/ui/sonner";

// The Event Dock is the largest shell component: lazy-load it so the shop
// funnel's first paint doesn't pay for the dock panels/log. It mounts a
// beat after the shell (Suspense fallback renders nothing meanwhile).
const EventDock = lazy(() => import("@/components/EventDock"));

const STEPS = [
  { key: "config", label: "Config", match: (p: string) => p === "/" },
  { key: "store", label: "Store", match: (p: string) => p.startsWith("/shop") },
  { key: "product", label: "Product", match: (p: string) => p.startsWith("/product") },
  { key: "checkout", label: "Checkout", match: (p: string) => p.startsWith("/cart") },
  { key: "confirm", label: "Thank you", match: (p: string) => p.startsWith("/thank-you") },
];

export default function AppShell() {
  const { pathname, search, hash } = useLocation();
  const { config, cart, consent, consentOpen, setConsentOpen, recording, track } = useShop();
  const lastPageView = useRef<string | null>(null);
  const platforms = config?.configured ? config.platforms : [];
  const activeIdx = STEPS.findIndex((s) => s.match(pathname));
  const cartCount = cart.reduce((s, l) => s + l.quantity, 0);

  useEffect(() => {
    if (!config?.configured) return;
    if (pathname === "/" || pathname === "/insights") {
      lastPageView.current = null;
      return;
    }
    const pagePath = `${pathname}${search}${hash}`;
    if (lastPageView.current === pagePath) return;
    lastPageView.current = pagePath;
    track("page_view", {
      page_path: pagePath,
      page_title: document.title,
      page_location: window.location.href,
    });
  }, [config?.configured, pathname, search, hash, track]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 w-full border-b border-black/[0.06] bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-3 sm:gap-6 sm:px-6 lg:px-8">
          <Link to="/shop" className="flex items-baseline gap-2" data-testid="nav-brand-link">
            <span className="font-heading text-lg font-semibold tracking-tight">SANDBOX</span>
            <span className="hidden text-xs text-[#86868B] sm:inline">Dummy Commerce</span>
          </Link>
          <nav className="hidden flex-1 items-center justify-center gap-1 md:flex" aria-label="Funnel steps">
            {STEPS.map((s, i) => (
              <span
                key={s.key}
                data-testid={`nav-step-${s.key}`}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors duration-200 ${
                  i === activeIdx
                    ? "bg-[#1D1D1F] text-white"
                    : i < activeIdx
                      ? "text-[#1D1D1F]"
                      : "text-[#86868B]"
                }`}
              >
                <span className="font-mono text-[10px] opacity-70">{i + 1}</span>
                {s.label}
              </span>
            ))}
          </nav>
          <Link
            to="/insights"
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-[#6E6E73] transition-colors hover:bg-[#F5F5F7] hover:text-[#1D1D1F] sm:gap-1.5 sm:px-3"
            data-testid="nav-insights-link"
            aria-label="Analytics Insights"
            title="Analytics Insights"
          >
            <BarChart3 className="size-4 sm:size-3.5" /> <span className="hidden sm:inline">Insights</span>
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3 md:ml-0">
            <Link
              to="/"
              className="whitespace-nowrap rounded-full border border-[#E5E5EA] bg-white px-2 py-1 text-[10px] font-medium text-[#1D1D1F] transition-colors duration-150 hover:border-[#0071E3] sm:px-2.5 sm:text-xs"
              data-testid="nav-platform-pill"
            >
              {platforms.length ? (
                <span className="flex items-center gap-2">
                  <span className="flex -space-x-1">
                    {platforms.slice(0, 4).map((p) => (
                      <span key={p.platform} className="flex size-5 items-center justify-center rounded-full bg-white ring-2 ring-white">
                        <PlatformIcon platform={p.platform} size={13} />
                      </span>
                    ))}
                  </span>
                  {platforms.length} active
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <span className="inline-block size-1.5 rounded-full bg-[#D32F2F]" /> Not configured
                </span>
              )}
            </Link>
            {recording.length > 0 && (
              <span
                className="group relative flex items-center gap-1.5 rounded-full bg-[#FF3B30]/10 px-2.5 py-1 text-xs font-semibold text-[#D70015]"
                title={`Session replay recording: ${recording.map((p) => PLATFORM_META[p].short).join(", ")}`}
                data-testid="nav-recording-badge"
              >
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping-soft rounded-full bg-[#FF3B30]" />
                  <span className="relative inline-flex size-2 rounded-full bg-[#FF3B30]" />
                </span>
                REC
                <span className="hidden items-center -space-x-1 sm:flex">
                  {recording.map((p) => (
                    <span key={p} className="flex size-4 items-center justify-center rounded-full bg-white ring-1 ring-white" data-testid={`nav-recording-platform-${p}`}>
                      <PlatformIcon platform={p} size={10} />
                    </span>
                  ))}
                </span>
              </span>
            )}
            {config?.require_consent && (
              <button
                type="button"
                onClick={() => setConsentOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-white px-2.5 py-1 text-xs font-medium transition-colors duration-150 hover:border-[#0071E3]"
                data-testid="nav-consent-button"
              >
                <Cookie className="size-3.5" />
                <span className="hidden sm:inline">
                  {consent ? `A ${consent.analytics ? "✓" : "✕"} · Ad ${consent.advertising ? "✓" : "✕"} · P ${consent.personalization ? "✓" : "✕"}` : "Consent pending"}
                </span>
              </button>
            )}
            <Link to="/cart" className="relative p-1.5 text-[#1D1D1F]" aria-label="Cart" data-testid="nav-cart-link">
              <ShoppingBag className="size-5" />
              {cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex size-4 animate-pop-in items-center justify-center rounded-full bg-[#0071E3] text-[10px] font-semibold text-white" data-testid="nav-cart-count">
                  {cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>
        <nav className="border-t border-black/[0.04] px-3 py-1.5 md:hidden" aria-label="Funnel progress">
          <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto">
            {STEPS.map((step, index) => (
              <span
                key={step.key}
                aria-current={index === activeIdx ? "step" : undefined}
                className={`shrink-0 rounded-full px-2 py-1 text-[10px] ${
                  index === activeIdx ? "bg-[#1D1D1F] text-white" : index < activeIdx ? "text-[#1D1D1F]" : "text-[#86868B]"
                }`}
              >
                {index + 1}. {step.label}
              </span>
            ))}
          </div>
        </nav>
      </header>
      <main className="pb-16">
        <Outlet />
      </main>
      <Suspense fallback={null}>
        <EventDock />
      </Suspense>
      <DemoScriptCoach />
      <ConsentBanner key={consentOpen ? "open" : "closed"} />
      <Toaster richColors />
    </div>
  );
}
