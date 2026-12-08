import { useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Cookie } from "lucide-react";
import { useShop } from "@/context/ShopContext";
import { GOOGLE_TAG_PLATFORMS, PLATFORM_META, PLATFORM_PURPOSES } from "@/lib/analytics";
import { CONSENT_PURPOSES, DEFAULT_CONSENT } from "@/lib/consent";
import PlatformIcon from "@/components/PlatformIcon";
import type { Consent, ConsentPurpose, Platform } from "@/lib/types";

function Toggle({ on, onChange, testid }: { on: boolean; onChange: (v: boolean) => void; testid: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-[#30D158]" : "bg-[#D2D2D7]"}`}
      data-testid={testid}
    >
      <span className={`absolute left-0 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
  );
}

export default function ConsentBanner() {
  const { pathname } = useLocation();
  const { config, consent, setConsent, consentOpen, setConsentOpen } = useShop();
  const [custom, setCustom] = useState(false);
  const [choice, setChoice] = useState<Consent>(() => consent ?? DEFAULT_CONSENT);

  const needsAnswer = !!config?.configured && config.require_consent && !consent && pathname !== "/";
  const visible = needsAnswer || (consentOpen && !!config?.require_consent);
  const showCustom = custom || consentOpen;
  const enabled = config?.platforms.map((p) => p.platform) ?? [];
  const inGroup = (purpose: ConsentPurpose): Platform[] =>
    enabled.filter((platform) => PLATFORM_PURPOSES[platform].includes(purpose));

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-3 left-3 right-3 z-[60] sm:bottom-5 sm:left-5 sm:right-auto sm:w-[440px]"
          role="dialog"
          aria-label="Cookie consent"
          data-testid="consent-banner"
        >
          <div className="rounded-2xl border border-black/[0.06] bg-white/85 p-5 shadow-[0_24px_80px_-12px_rgba(0,0,0,0.35)] backdrop-blur-2xl">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F5F5F7]">
                <Cookie className="size-5 text-[#1D1D1F]" />
              </span>
              <div>
                <h2 className="text-lg font-semibold leading-tight">Your privacy choices</h2>
                <p className="mt-1 text-sm text-[#6E6E73]">
                  Choose which purposes may run. Necessary storage is always on; other integrations follow these choices.
                  Google tags receive Consent Mode v2 signals while other SDKs wait for permission.
                </p>
              </div>
            </div>

            {showCustom && (
              <div className="mt-4 space-y-3" data-testid="consent-customize-panel">
                <div className="flex items-start gap-3 rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-3" data-testid="consent-purpose-necessary">
                  <div className="flex-1">
                    <p className="text-sm font-medium">Necessary · Always on</p>
                    <p className="mt-0.5 text-xs text-[#6E6E73]">Required for core store functions and security; cannot be disabled.</p>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#1E7E34]">Granted</span>
                </div>
                {CONSENT_PURPOSES.map((g) => (
                  <div key={g.key} className="flex items-start gap-3 rounded-xl border border-[#E5E5EA] bg-white p-3">
                    <div className="flex-1">
                      <p className="text-sm font-medium">{g.label}</p>
                      <p className="mt-0.5 text-xs text-[#6E6E73]">{g.description}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {inGroup(g.key).map((p) => (
                          <span key={p} className="flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[11px] text-[#1D1D1F]">
                            <PlatformIcon platform={p} size={10} /> {PLATFORM_META[p].short}{GOOGLE_TAG_PLATFORMS.has(p) ? " · Consent Mode" : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                    <Toggle on={choice[g.key]} onChange={(v) => setChoice((c) => ({ ...c, [g.key]: v }))} testid={`consent-toggle-${g.key}`} />
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConsent({ ...DEFAULT_CONSENT }, "banner")}
                className="rounded-full border border-[#D2D2D7] bg-white px-4 py-2 text-sm font-medium transition-colors duration-150 hover:border-[#1D1D1F]"
                data-testid="consent-reject-button"
              >
                Reject all
              </button>
              {showCustom ? (
                <button
                  type="button"
                  onClick={() => setConsent(choice, "banner")}
                  className="rounded-full border border-[#D2D2D7] bg-white px-4 py-2 text-sm font-medium transition-colors duration-150 hover:border-[#1D1D1F]"
                  data-testid="consent-save-button"
                >
                  Save choices
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setCustom(true)}
                  className="px-2 py-2 text-sm font-medium text-[#0071E3] hover:underline"
                  data-testid="consent-customize-button"
                >
                  Customize
                </button>
              )}
              <button
                type="button"
                onClick={() => setConsent({ ...DEFAULT_CONSENT, analytics: true, advertising: true, personalization: true }, "banner")}
                className="ml-auto rounded-full bg-[#0071E3] px-5 py-2 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#0077ED] active:scale-95"
                data-testid="consent-accept-button"
              >
                Accept all
              </button>
            </div>
            {consentOpen && consent && (
              <button type="button" onClick={() => setConsentOpen(false)} className="mt-3 text-xs text-[#86868B] hover:underline" data-testid="consent-close-button">
                Keep current choice
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
