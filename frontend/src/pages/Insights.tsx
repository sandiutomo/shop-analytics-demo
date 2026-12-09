import { useState } from "react";
import { Activity, Cookie, FlaskConical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { summarizeExperimentEvents } from "@/lib/experimentInsights";

type LibraryEntry = {
  type: "Cookie" | "localStorage" | "sessionStorage";
  name: string;
  platform: string;
  usage: string;
};

const STORAGE_LIBRARY: LibraryEntry[] = [
  { type: "Cookie", name: "_ga", platform: "Google Analytics 4", usage: "Distinguishes browsers for analytics measurement." },
  { type: "Cookie", name: "_ga_<measurement-id>", platform: "Google Analytics 4", usage: "Maintains property-specific session state for analytics events." },
  { type: "Cookie", name: "_gcl_aw", platform: "Google Ads", usage: "Stores ad click information for conversion attribution." },
  { type: "Cookie", name: "_gcl_au", platform: "Google Ads", usage: "Supports conversion measurement for Google advertising." },
  { type: "Cookie", name: "IDE", platform: "Google Ads (DoubleClick)", usage: "Supports ad delivery and measurement; browser settings may block it." },
  { type: "Cookie", name: "_fbp", platform: "Meta Pixel", usage: "Identifies a browser for Meta ad delivery and measurement." },
  { type: "Cookie", name: "_fbc", platform: "Meta Pixel", usage: "Preserves a Meta ad click ID when a visitor arrives with an fbclid parameter." },
  { type: "Cookie", name: "_ttp", platform: "TikTok Pixel", usage: "Identifies browsers for TikTok advertising and conversion measurement." },
  { type: "Cookie", name: "li_gc", platform: "LinkedIn Insight Tag", usage: "Stores a visitor's LinkedIn cookie-consent preference." },
  { type: "Cookie", name: "UserMatchHistory", platform: "LinkedIn Insight Tag", usage: "Supports LinkedIn advertising audience matching." },
  { type: "Cookie", name: "_uetvid", platform: "Microsoft Advertising UET", usage: "Identifies visitors for Microsoft Ads conversion measurement." },
  { type: "Cookie", name: "_uetsid", platform: "Microsoft Advertising UET", usage: "Identifies a visit session for Microsoft Ads measurement." },
  { type: "Cookie", name: "_clck", platform: "Microsoft Clarity", usage: "Persists a Clarity browser identifier for usage analytics." },
  { type: "Cookie", name: "_clsk", platform: "Microsoft Clarity", usage: "Connects page views into a Clarity session." },
  { type: "Cookie", name: "mp_<project-token>_mixpanel", platform: "Mixpanel", usage: "Persists a Mixpanel distinct ID and analytics state when cookie persistence is used." },
  { type: "Cookie", name: "AMP_<first-10-api-key-characters>", platform: "Amplitude", usage: "Stores device ID, user ID, session state, and opt-out state when identityStorage is set to cookie (the SDK default)." },
  { type: "Cookie", name: "AMP_MKTG_<first-10-api-key-characters>", platform: "Amplitude", usage: "Stores campaign attribution when identityStorage is set to cookie." },
  { type: "Cookie", name: "AMP_TEST / AMP_TLDTEST", platform: "Amplitude", usage: "Temporary cookies used by the SDK to test cookie support and find a writable cookie domain." },
  { type: "Cookie", name: "ph_<project-api-key>_posthog", platform: "PostHog", usage: "Persists a PostHog distinct ID and session state when cookie persistence is configured." },
  { type: "Cookie", name: "s_ecid", platform: "Adobe Analytics", usage: "Stores the Experience Cloud ID (MID) as a persistent first-party visitor identifier." },
  { type: "Cookie", name: "s_cc", platform: "Adobe Analytics", usage: "Checks whether the browser supports cookies." },
  { type: "Cookie", name: "s_sq", platform: "Adobe Analytics", usage: "Stores previous-link information for Activity Map." },
  { type: "Cookie", name: "s_vi", platform: "Adobe Analytics", usage: "Stores a unique visitor ID and timestamp when this identification method is used." },
  { type: "Cookie", name: "s_fid", platform: "Adobe Analytics", usage: "Fallback unique visitor ID and timestamp when s_vi cannot be set; not used for first-party implementations." },
  { type: "Cookie", name: "s_ac", platform: "Adobe Analytics", usage: "Temporary domain-detection cookie that is deleted immediately." },
  { type: "Cookie", name: "moe_uuid", platform: "MoEngage", usage: "Stores the MoEngage device ID; also used for AMP integrations." },
  { type: "Cookie", name: "moe_u_d", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores user details such as device ID and device-added status." },
  { type: "Cookie", name: "moe_s_a_s", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores Web Push soft-ask permission status." },
  { type: "Cookie", name: "moe_s_n", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores session and source details." },
  { type: "Cookie", name: "moe_o_s_t", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores when a notification opt-in prompt is shown." },
  { type: "Cookie", name: "moe_h_a_s", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores Web Push hard-ask permission status." },
  { type: "Cookie", name: "moe_s_d", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores Push Subscription details." },
  { type: "Cookie", name: "moe_d_d", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores the unique device ID." },
  { type: "Cookie", name: "moe_c_s", platform: "MoEngage (cross-subdomain tracking)", usage: "Indicates whether cross-subdomain user sharing is enabled." },
  { type: "Cookie", name: "moe_i_m", platform: "MoEngage (cross-subdomain tracking)", usage: "Stores current and previous user identities." },
  { type: "Cookie", name: "moe_dis", platform: "MoEngage (cross-subdomain tracking)", usage: "Indicates whether the SDK is disabled." },
  { type: "Cookie", name: "moe_dt_d", platform: "MoEngage (cross-subdomain tracking)", usage: "Indicates whether data tracking is disabled." },
  { type: "Cookie", name: "_hp5_meta.<app-id>", platform: "Heap", usage: "Stores Heap's visitor userId and session metadata in the current Heap SDK cookie format." },
  { type: "Cookie", name: "_hp5_event_props.<app-id>", platform: "Heap", usage: "Stores Heap event properties for the current visitor." },
  { type: "Cookie", name: "_hp5_let.<app-id>", platform: "Heap", usage: "Heap event-tracking timestamp marker observed with the v5 cookie family." },
  { type: "Cookie", name: "_hp2_id.<app-id>", platform: "Heap", usage: "Legacy Heap cookie containing its visitor userId, session, and identity fields." },
  { type: "Cookie", name: "_hp2_ses_props.<app-id>", platform: "Heap", usage: "Legacy Heap session properties such as the current page and timestamp." },
  { type: "Cookie", name: "_hp2_hld<id>", platform: "Heap", usage: "Short-lived internal Heap SDK state; not a stable visitor identifier." },
  { type: "Cookie", name: "_pk_id.<site-id>.<domain-hash>", platform: "Matomo", usage: "Stores a pseudonymous visitor ID for analytics." },
  { type: "Cookie", name: "_pk_ses.<site-id>.<domain-hash>", platform: "Matomo", usage: "Stores short-lived session information for analytics." },
  { type: "Cookie", name: "_pk_id.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Stores a pseudonymous visitor ID for analytics." },
  { type: "Cookie", name: "_pk_ses.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Stores short-lived session information for analytics." },
  { type: "Cookie", name: "_pk_ref.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Stores campaign and referral attribution information." },
  { type: "Cookie", name: "_pk_cvar.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Temporarily stores custom visit variables." },
  { type: "Cookie", name: "_pk_hsr.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Short-lived heatmap or session-recording state when those features are enabled." },
  { type: "Cookie", name: "_pk_uid.<app-id>.<domain-hash>", platform: "Piwik PRO (shared with Matomo)", usage: "Optional third-party user-ID cookie when that tracking mode is enabled." },
  { type: "Cookie", name: "piwik_ignore", platform: "Piwik PRO (shared with Matomo)", usage: "Stores an analytics opt-out preference." },
  { type: "Cookie", name: "stg_last_interaction", platform: "Piwik PRO", usage: "Piwik PRO Tag Manager state recording the last interaction time." },
  { type: "localStorage", name: "aura.consent.v1", platform: "Storefront demo", usage: "Remembers the visitor's consent choices between visits." },
  { type: "localStorage", name: "sdc.visitor.id", platform: "Storefront demo", usage: "Keeps the experiment visitor ID stable across visits." },
  { type: "localStorage", name: "aura.adblock.sim", platform: "Storefront demo", usage: "Remembers which analytics platforms are simulated as blocked." },
  { type: "sessionStorage", name: "aura.events.v3", platform: "Storefront demo", usage: "Stores this tab's analytics Event Log." },
  { type: "sessionStorage", name: "aura.cart.idr", platform: "Storefront demo", usage: "Keeps the demo cart for the current tab." },
  { type: "sessionStorage", name: "aura.attribution.v1", platform: "Storefront demo", usage: "Keeps campaign attribution details for the current tab." },
  { type: "sessionStorage", name: "aura.identify.mark", platform: "Storefront demo", usage: "Prevents duplicate user-identification events in the current tab." },
  { type: "sessionStorage", name: "aura.replay.<platform>", platform: "Storefront demo", usage: "Keeps a replay sampling decision consistent for a platform during the session." },
];

export default function Insights() {
  const { events, clearEvents } = useShop();
  const experiment = summarizeExperimentEvents(events);
  const [storageSearch, setStorageSearch] = useState("");
  const searchTerm = storageSearch.trim().toLowerCase();
  const reset = () => {
    if (window.confirm("Reset Analytics Lab stats and clear the Event Log for this tab?")) {
      clearEvents();
      toast.success("Analytics Lab stats reset");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8" data-testid="insights-page">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-[#0071E3]"><Activity className="size-4" /> Analytics lab</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">See how store events flow.</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6E6E73]">
            Inspect browser-to-platform delivery in the Event Log and preview the CTA experiment assignment in this tab.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={reset}
          className="self-start rounded-full sm:self-auto"
          data-testid="reset-stats-button"
        >
          <Trash2 className="size-4" /> Reset stats
        </Button>
      </header>

      <section className="mt-6 rounded-2xl border border-[#D7E9FF] bg-[#EAF4FF] p-4 sm:p-5" aria-label="How to use the analytics lab">
        <h2 className="font-semibold">How to try it</h2>
        <ol className="mt-2 grid gap-3 text-sm text-[#424245] sm:grid-cols-3">
          <li><strong>1.</strong> Browse the store and expand Event Log to inspect each platform’s delivery status.</li>
          <li><strong>2.</strong> Configure Statsig or AB Tasty and visit the store to receive an experiment assignment.</li>
          <li><strong>3.</strong> Place a test order to see the purchase event sent from the browser.</li>
        </ol>
        <p className="mt-3 text-xs text-[#6E6E73]">
          Activity below is stored in this tab only. It is a hands-on preview, not aggregated customer data or a statistical significance test.
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="experiment-results">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><FlaskConical className="size-5 text-[#0071E3]" /> CTA A/B test</h2>
        <p className="mt-1 text-sm text-[#6E6E73]">Check which button copy was assigned and whether this tab logged a purchase with that variant.</p>
        {experiment.control.exposures + experiment.treatment.exposures === 0 && (
          <p className="mt-3 rounded-xl bg-[#EAF4FF] p-3 text-sm text-[#424245]" data-testid="experiment-empty-state">
            No assignment recorded in this tab yet. Enable Statsig or AB Tasty, configure <code>hero_cta_v1</code> with <code>control</code> and <code>treatment</code>, then visit the store.
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(["control", "treatment"] as const).map((variant) => {
            const metrics = experiment[variant];
            return (
              <article key={variant} className="rounded-xl bg-[#F5F5F7] p-4" data-testid={`experiment-variant-${variant}`}>
                <h3 className="font-medium">{variant === "control" ? "Buy now" : "Discover the product"}</h3>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                  <p><strong>{metrics.exposures}</strong> assignment observed</p>
                  <p><strong>{metrics.conversions}</strong> purchase logged</p>
                  <p><strong>{(metrics.conversion_rate * 100).toFixed(1)}%</strong> preview rate</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="cookie-library">
        <div className="flex items-center gap-2">
          <Cookie className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">Cookies &amp; browser storage</h2>
        </div>
        <p className="mt-1 text-sm text-[#6E6E73]">
          Common analytics cookies and this demo's browser-storage keys. Cookie names and availability vary by SDK version, configuration, and enabled features; these are reference entries, not values detected in this tab.
        </p>
        <label htmlFor="browser-storage-search" className="sr-only">Search cookie or storage key name</label>
        <Input
          id="browser-storage-search"
          value={storageSearch}
          onChange={(event) => setStorageSearch(event.target.value)}
          placeholder="Search cookie or storage key name"
          className="mt-4 max-w-md"
          data-testid="browser-storage-search"
        />
        <Tabs defaultValue="Cookie" className="mt-4" data-testid="storage-tabs">
          <TabsList aria-label="Browser storage type" className="w-full sm:w-fit">
            <TabsTrigger value="Cookie">Cookies</TabsTrigger>
            <TabsTrigger value="localStorage">Local storage</TabsTrigger>
            <TabsTrigger value="sessionStorage">Session storage</TabsTrigger>
          </TabsList>
          {(["Cookie", "localStorage", "sessionStorage"] as const).map((type) => {
            const entries = STORAGE_LIBRARY.filter(
                (entry) => entry.type === type && entry.name.toLowerCase().includes(searchTerm),
            );
            return (
                <TabsContent key={type} value={type} className="mt-3">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{type === "Cookie" ? "Cookie name" : "Storage key"}</TableHead>
                        <TableHead>Platform / source</TableHead>
                        <TableHead>Usage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {entries.map((entry) => (
                        <TableRow key={entry.name}>
                          <TableCell className="font-mono text-xs">{entry.name}</TableCell>
                          <TableCell className="font-medium">{entry.platform}</TableCell>
                          <TableCell className="whitespace-normal text-[#6E6E73]">{entry.usage}</TableCell>
                        </TableRow>
                      ))}
                      {entries.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center text-[#6E6E73]">
                            No matching cookie or storage key.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TabsContent>
            );
          })}
        </Tabs>
        <p className="mt-3 text-xs text-[#6E6E73]">
          Google cookies may be created by GA4 or Google Ads tags loaded directly or through GTM; GTM itself does not define the cookie purpose. MoEngage cross-subdomain cookies only apply when that feature is enabled. Storage availability and retention can vary by browser.
        </p>
      </section>
    </div>
  );
}
