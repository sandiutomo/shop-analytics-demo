import { useState, useMemo, useEffect } from "react";
import { Activity, ArrowLeftRight, ArrowRight, Cookie, Database, FlaskConical, Globe, ShieldCheck, Timer, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useShop } from "@/context/ShopContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PlatformIcon from "@/components/PlatformIcon";
import { PLATFORM_META, PLATFORM_ORDER, PLATFORM_PURPOSES } from "@/lib/analytics";
import { summarizeAllExperimentEvents } from "@/lib/experimentInsights";
import { idr } from "@/lib/products";
import {
  DECODER_EXAMPLES,
  GCS_EXAMPLES,
  GCD_STATE_LETTERS,
  decodeConsentParam,
  decodeGcs,
  decodeGcd,
} from "@/lib/consentEncoding";

type LibraryEntry = {
  type: "Cookie" | "localStorage" | "sessionStorage";
  name: string;
  platform: string;
  usage: string;
};

type RegionalRegime = {
  id: string;
  region: string;
  law: string;
  model: "Opt-in" | "Opt-out" | "No banner regime";
  banner: string;
  teach: string;
  /** Pre-answer defaults simplified into this demo's purpose model (real laws don't map 1:1). */
  purposes: { analytics: boolean; advertising: boolean; personalization: boolean };
  /** Flag-inspired colors (inline styles): CSS gradient for the top bar + primary color for the faint card tint. The mini flag itself is drawn by RegionalFlag. */
  flagBar: string;
  flagTint: string;
};

/** Educational simplification: not legal advice. Aggregated: EU+UK share GDPR-style opt-in; USA = California CCPA/CPRA + other state opt-out laws. EU/US-CA/global purposes mirror lib/consentScenarios defaults. */
const REGIONAL_REGIMES: RegionalRegime[] = [
  {
    id: "eu-uk",
    region: "EU & UK",
    law: "GDPR + UK GDPR",
    model: "Opt-in",
    banner: "Banner first: nothing runs yet",
    teach: "Default before you answer: analytics, ads & personalization all OFF.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#003399 0 38%,#FFCC00 38% 50%,#012169 50% 82%,#C8102E 82%)",
    flagTint: "#003399",
  },
  {
    id: "usa",
    region: "United States",
    law: "CCPA/CPRA + state laws",
    model: "Opt-out",
    banner: "No pop-up: just a footer link",
    teach: "Default before you answer: analytics already ON, ads & personalization OFF.",
    purposes: { analytics: true, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#3C3B6E 55%,#B22234 55%)",
    flagTint: "#3C3B6E",
  },
  {
    id: "br",
    region: "Brazil",
    law: "LGPD (Brazil)",
    model: "Opt-in",
    banner: "Banner first, usually",
    teach: "Default before you answer: optional tracking OFF: consent is the usual basis for it.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#009739 40%,#FEDD00 40% 72%,#012169 72%)",
    flagTint: "#009739",
  },
  {
    id: "id",
    region: "Indonesia",
    law: "UU PDP · Indonesia privacy law",
    model: "Opt-in",
    banner: "Banner first, consent-based law",
    teach: "Default before you answer: everything optional OFF until you say yes.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(180deg,#E70011 50%,#FFFFFF 50%)",
    flagTint: "#E70011",
  },
  {
    id: "in",
    region: "India",
    law: "DPDP Act 2023",
    model: "Opt-in",
    banner: "Clear notice first, in your language",
    teach: "Default before you answer: everything optional OFF until consent: which can be withdrawn.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#FF9933 38%,#FFFFFF 38% 64%,#138808 64%)",
    flagTint: "#138808",
  },
  {
    id: "cn",
    region: "China",
    law: "PIPL (China)",
    model: "Opt-in",
    banner: "A clear yes before anything runs",
    teach: "Default before you answer: everything OFF; sensitive data & overseas transfers need a separate yes.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#DE2910 72%,#FFDE00 72%)",
    flagTint: "#DE2910",
  },
  {
    id: "th",
    region: "Thailand",
    law: "PDPA (Thailand)",
    model: "Opt-in",
    banner: "Banner first: explicit for sensitive data",
    teach: "Default before you answer: everything optional OFF; sensitive data needs an explicit yes.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#A51931 20%,#FFFFFF 20% 40%,#2D2A4A 40% 60%,#FFFFFF 60% 80%,#A51931 80%)",
    flagTint: "#2D2A4A",
  },
  {
    id: "ca",
    region: "Canada",
    law: "PIPEDA + Quebec Law 25",
    model: "Opt-in",
    banner: "Consent explained before collection",
    teach: "Default before you answer: optional use OFF until meaningful consent: Quebec is stricter.",
    purposes: { analytics: false, advertising: false, personalization: false },
    flagBar: "linear-gradient(90deg,#D80621 30%,#FFFFFF 30% 70%,#D80621 70%)",
    flagTint: "#D80621",
  },
  {
    id: "global",
    region: "Rest of world",
    law: "No banner rule",
    model: "No banner regime",
    banner: "No banner at all",
    teach: "Default before you answer: analytics, ads & personalization already ON.",
    purposes: { analytics: true, advertising: true, personalization: true },
    flagBar: "linear-gradient(90deg,#86868B 60%,#C7C7CC 60%)",
    flagTint: "#6E6E73",
  },
];

/** Miniature simplified flags (36x24, decorative: region name sits beside each). */
function RegionalFlag({ id }: { id: string }) {
  const star = (cx: number, cy: number, r: number) => {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const rad = (Math.PI / 5) * i - Math.PI / 2;
      const rr = i % 2 === 0 ? r : r * 0.45;
      return `${(cx + rr * Math.cos(rad)).toFixed(1)},${(cy + rr * Math.sin(rad)).toFixed(1)}`;
    }).join(" ");
    return <polygon points={pts} fill="#FFDE00" />;
  };
  switch (id) {
    case "eu-uk":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="18" height="24" fill="#003399" />
          <rect x="18" width="18" height="24" fill="#012169" />
          <rect x="24.5" width="5" height="24" fill="#FFFFFF" />
          <rect x="18" y="9.5" width="18" height="5" fill="#FFFFFF" />
          <rect x="26" width="3" height="24" fill="#C8102E" />
          <rect x="18" y="10.5" width="18" height="3" fill="#C8102E" />
          {[[9,7.5],[12,9],[13.5,12],[12,15],[9,16.5],[6,15],[4.5,12],[6,9]].map(([cx,cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.1" fill="#FFCC00" />
          ))}
        </svg>
      );
    case "usa":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="24" fill="#B22234" />
          {[1.85,5.54,9.23,12.92,16.62,20.31].map((y) => (
            <rect key={y} y={y} width="36" height="1.85" fill="#FFFFFF" />
          ))}
          <rect width="16" height="12.92" fill="#3C3B6E" />
          {[2.5,6.5,10.5].map((x) => [2.5,6.5,10.5].map((y) => (
            <circle key={`${x}-${y}`} cx={x + 1.5} cy={y} r="1" fill="#FFFFFF" />
          )))}
        </svg>
      );
    case "br":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="24" fill="#009739" />
          <polygon points="18,2.5 33.5,12 18,21.5 2.5,12" fill="#FEDD00" />
          <circle cx="18" cy="12" r="5" fill="#012169" />
          <path d="M13.8 10.2a5 5 0 0 0 8.4 3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.1" />
        </svg>
      );
    case "id":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="12" fill="#E70011" />
          <rect y="12" width="36" height="12" fill="#FFFFFF" />
        </svg>
      );
    case "in":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="8" fill="#FF9933" />
          <rect y="8" width="36" height="8" fill="#FFFFFF" />
          <rect y="16" width="36" height="8" fill="#138808" />
          <circle cx="18" cy="12" r="3" fill="none" stroke="#06038D" strokeWidth="1.1" />
          <circle cx="18" cy="12" r="0.7" fill="#06038D" />
        </svg>
      );
    case "cn":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="24" fill="#DE2910" />
          {star(7, 7, 3.2)}
          <circle cx="13" cy="4" r="0.9" fill="#FFDE00" />
          <circle cx="15" cy="7" r="0.9" fill="#FFDE00" />
          <circle cx="15" cy="11" r="0.9" fill="#FFDE00" />
          <circle cx="13" cy="14" r="0.9" fill="#FFDE00" />
        </svg>
      );
    case "th":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="24" fill="#A51931" />
          <rect y="4" width="36" height="4" fill="#FFFFFF" />
          <rect y="8" width="36" height="8" fill="#2D2A4A" />
          <rect y="16" width="36" height="4" fill="#FFFFFF" />
        </svg>
      );
    case "ca":
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <rect width="36" height="24" fill="#FFFFFF" />
          <rect width="9" height="24" fill="#D80621" />
          <rect x="27" width="9" height="24" fill="#D80621" />
          <polygon points="18,3.5 20,8.5 23.5,6.5 22,11 26.5,11 22.5,14.5 24.5,19 20,16.8 19,21 17,21 16,16.8 11.5,19 13.5,14.5 9.5,11 14,11 12.5,6.5 16,8.5" fill="#D80621" />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 36 24" className="block h-6 w-9">
          <circle cx="18" cy="12" r="10" fill="#6FB1FF" />
          <circle cx="14" cy="9" r="3" fill="#30A46C" />
          <circle cx="22" cy="15" r="2.4" fill="#30A46C" />
          <circle cx="21" cy="7.5" r="1.4" fill="#30A46C" />
          <ellipse cx="18" cy="12" rx="5" ry="10" fill="none" stroke="#2B6CB0" strokeWidth="0.9" />
          <line x1="8.5" y1="12" x2="27.5" y2="12" stroke="#2B6CB0" strokeWidth="0.9" />
        </svg>
      );
  }
}

const REGIME_MODEL_STYLES: Record<RegionalRegime["model"], string> = {
  "Opt-in": "bg-[#EAF4FF] text-[#0058B0] ring-[#BFD9F5]",
  "Opt-out": "bg-[#FFF7E6] text-[#B54708] ring-[#F2D492]",
  "No banner regime": "bg-white text-[#6E6E73] ring-[#E5E5EA]",
};

/** Map raw platform names to display names for the filter dropdown. */
const PLATFORM_DISPLAY_MAP: Record<string, string> = {
  "Google Ads (DoubleClick)": "Google Ads",
  "MoEngage (cross-subdomain tracking)": "MoEngage",
  "Piwik PRO (shared with Matomo)": "Piwik PRO",
  "Piano Analytics (SDK before 6.8.0)": "Piano Analytics",
  "Piano Analytics": "Piano Analytics",
};

/** Normalize a platform name for filtering. */
function normalizePlatform(p: string): string {
  return PLATFORM_DISPLAY_MAP[p] ?? p;
}

/** Short Google-specific marker shown at the top of consent-library tabs 2-5. */
function GoogleSpecificBadge({ testId, className = "" }: { testId?: string; className?: string }) {
  return (
    <span
      data-testid={testId}
      role="note"
      className={`inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] py-1 pr-3 pl-1.5 text-[10px] font-bold tracking-wider text-white uppercase shadow-sm ${className}`}
    >
      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded-full bg-[#0071E3] text-[9px] font-extrabold text-white">
        G
      </span>
      <span>Google-specific · Consent Mode v2</span>
    </span>
  );
}

const STORAGE_LIBRARY: LibraryEntry[] = [
  // Google Analytics 4
  { type: "Cookie", name: "_ga", platform: "Google Analytics 4", usage: "Distinguishes browsers for analytics measurement." },
  { type: "Cookie", name: "_ga_<measurement-id>", platform: "Google Analytics 4", usage: "Maintains property-specific session state for analytics events." },
  { type: "Cookie", name: "_gid", platform: "Google Analytics 4", usage: "Stores a session identifier for 24-hour session grouping (legacy ga.js)." },
  { type: "Cookie", name: "_gat", platform: "Google Analytics 4", usage: "Throttles request rate; expires in 1 minute." },
  { type: "Cookie", name: "_gat_<property-id>", platform: "Google Analytics 4", usage: "Property-specific throttle cookie." },
  { type: "Cookie", name: "AMP_TOKEN", platform: "Google Analytics 4", usage: "Stores a token for retrieving a client ID from AMP Client ID service." },
  { type: "Cookie", name: "__utma", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: tracks visitors, sessions, and campaigns." },
  { type: "Cookie", name: "__utmb", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: determines new sessions/visits." },
  { type: "Cookie", name: "__utmc", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: session status (expires on browser close)." },
  { type: "Cookie", name: "__utmt", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: throttles request rate." },
  { type: "Cookie", name: "__utmz", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: stores traffic source / campaign info." },
  { type: "Cookie", name: "__utmv", platform: "Google Analytics 4", usage: "Legacy ga.js cookie: custom visitor segment data." },

  // Google Ads / Floodlight / DoubleClick
  { type: "Cookie", name: "_gcl_aw", platform: "Google Ads", usage: "Stores ad click information for conversion attribution (GCLID)." },
  { type: "Cookie", name: "_gcl_au", platform: "Google Ads", usage: "Persistent Google Ads browser ID (1.<domain-hash>.<random>.<timestamp>) used for conversion measurement." },
  { type: "Cookie", name: "_gcl_dc", platform: "Google Ads", usage: "Stores DoubleClick Floodlight click info for attribution." },
  { type: "Cookie", name: "_gcl_gb", platform: "Google Ads", usage: "Stores Google Business ad click info for attribution." },
  { type: "Cookie", name: "_gcl_gf", platform: "Google Ads", usage: "Stores Google Search ad click info for attribution." },
  { type: "Cookie", name: "IDE", platform: "Google Ads", usage: "DoubleClick IDE cookie: supports ad delivery, retargeting, and measurement." },
  { type: "Cookie", name: "DSID", platform: "Google Ads", usage: "Identifies a signed-in user across non-Google sites for ad personalization." },
  { type: "Cookie", name: "test_cookie", platform: "Google Ads", usage: "Checks whether the browser supports cookies (set by doubleclick.net)." },
  { type: "Cookie", name: "ar_debug", platform: "Google Ads", usage: "Debug flag for Attribution Reporting API." },

  // Meta Pixel (Facebook)
  { type: "Cookie", name: "_fbp", platform: "Meta Pixel", usage: "Identifies a browser for Meta ad delivery and measurement." },
  { type: "Cookie", name: "_fbc", platform: "Meta Pixel", usage: "Preserves a Meta ad click ID when a visitor arrives with an fbclid parameter." },
  { type: "Cookie", name: "fr", platform: "Meta Pixel", usage: "Core Facebook cookie for ad delivery, measurement, and targeting." },
  { type: "Cookie", name: "xs", platform: "Meta Pixel", usage: "Session cookie containing encrypted session data." },
  { type: "Cookie", name: "c_user", platform: "Meta Pixel", usage: "Stores the user ID when logged into Facebook." },
  { type: "Cookie", name: "datr", platform: "Meta Pixel", usage: "Identifies the browser for security and fraud prevention." },
  { type: "Cookie", name: "sb", platform: "Meta Pixel", usage: "Browser ID for Facebook login and session integrity." },
  { type: "Cookie", name: "wd", platform: "Meta Pixel", usage: "Stores browser window dimensions for responsive rendering." },

  // TikTok Pixel
  { type: "Cookie", name: "_ttp", platform: "TikTok Pixel", usage: "Identifies browsers for TikTok advertising and conversion measurement." },
  { type: "Cookie", name: "_tt_enable_cookie", platform: "TikTok Pixel", usage: "Flag indicating whether cookie-based tracking is enabled." },
  { type: "Cookie", name: "tt_webid", platform: "TikTok Pixel", usage: "TikTok web identifier for cross-session user recognition." },

  // LinkedIn Insight Tag
  { type: "Cookie", name: "li_gc", platform: "LinkedIn Insight Tag", usage: "Stores a visitor's LinkedIn cookie-consent preference." },
  { type: "Cookie", name: "UserMatchHistory", platform: "LinkedIn Insight Tag", usage: "Supports LinkedIn advertising audience matching." },
  { type: "Cookie", name: "bcookie", platform: "LinkedIn Insight Tag", usage: "Browser identifier cookie set on LinkedIn's own domains (the Insight Tag itself persists li_adsId on advertiser sites instead)." },
  { type: "Cookie", name: "bscookie", platform: "LinkedIn Insight Tag", usage: "Secure browser ID cookie for LinkedIn services." },
  { type: "Cookie", name: "lidc", platform: "LinkedIn Insight Tag", usage: "Facilitates data center selection for load balancing." },
  { type: "localStorage", name: "li_adsId", platform: "LinkedIn Insight Tag", usage: "LinkedIn Ads ID (UUID) persisted by the Insight Tag and sent as li_adsId on collect requests." },
  { type: "Cookie", name: "li_adsId", platform: "LinkedIn Insight Tag", usage: "180-day fallback copy of the LinkedIn Ads ID, written only when localStorage is unavailable." },

  // Microsoft Advertising UET
  { type: "Cookie", name: "_uetvid", platform: "Microsoft Advertising UET", usage: "Identifies visitors for Microsoft Ads conversion measurement." },
  { type: "Cookie", name: "_uetsid", platform: "Microsoft Advertising UET", usage: "Identifies a visit session for Microsoft Ads measurement." },
  { type: "Cookie", name: "_uetmsclkid", platform: "Microsoft Advertising UET", usage: "Stores Microsoft Click ID (MSCLKID) for attribution." },
  { type: "Cookie", name: "MUID", platform: "Microsoft Advertising UET", usage: "Microsoft unique user identifier across Microsoft domains." },

  // Microsoft Clarity
  { type: "Cookie", name: "_clck", platform: "Microsoft Clarity", usage: "Persists a Clarity browser identifier for usage analytics." },
  { type: "Cookie", name: "_clsk", platform: "Microsoft Clarity", usage: "Connects page views into a Clarity session." },
  { type: "Cookie", name: "CLID", platform: "Microsoft Clarity", usage: "Clarity ID cookie set on Microsoft domains for cross-site tracking." },

  // Mixpanel: persistence name is mp_<token>_mixpanel (or a custom persistence_name),
  // stored as a cookie or in localStorage depending on config.persistence.
  { type: "Cookie", name: "mp_<project-token>_mixpanel", platform: "Mixpanel", usage: "Persists a Mixpanel distinct ID and analytics state when cookie persistence is used." },
  { type: "localStorage", name: "mp_<project-token>_mixpanel", platform: "Mixpanel", usage: "Same persistence store in localStorage when config.persistence is localStorage." },
  { type: "Cookie", name: "__mp_opt_in_out_<token>", platform: "Mixpanel", usage: "Records the user's opt-in/out consent decision for GDPR (cookie or localStorage, per config)." },
  { type: "localStorage", name: "__mp_opt_in_out_<token>", platform: "Mixpanel", usage: "Records the user's opt-in/out consent decision for GDPR (cookie or localStorage, per config)." },
  { type: "sessionStorage", name: "mp_tab_id_<instance-name><token>", platform: "Mixpanel", usage: "Per-tab identifier used to keep a tab's session consistent." },
  { type: "sessionStorage", name: "mp_gen_new_tab_id_<instance-name><token>", platform: "Mixpanel", usage: "One-shot flag forcing a new tab ID to be generated." },

  // Amplitude: storage key is AMP[_<postKey>]_<first-10-apiKey> (and AMP_MKTG_… for marketing),
  // reused across cookie, localStorage, and sessionStorage depending on identityStorage.
  { type: "Cookie", name: "AMP[_<post-key>]_<first-10-api-key>", platform: "Amplitude", usage: "Stores device ID, user ID, session state, and opt-out state when identityStorage is set to cookie (the SDK default)." },
  { type: "Cookie", name: "amp_<first-6-api-key-chars> (legacy)", platform: "Amplitude", usage: "Legacy cookie name used before the AMP[_<post-key>]_<first-10-api-key> format." },
  { type: "Cookie", name: "AMP_TEST / AMP_TLDTEST", platform: "Amplitude", usage: "Temporary cookies used by the SDK to test cookie support and find a writable cookie domain." },
  { type: "localStorage", name: "AMP[_<post-key>]_<first-10-api-key>", platform: "Amplitude", usage: "Same identity key in localStorage when identityStorage is localStorage." },
  { type: "sessionStorage", name: "AMP[_<post-key>]_<first-10-api-key>", platform: "Amplitude", usage: "Same identity key in sessionStorage when identityStorage is sessionStorage." },
  { type: "localStorage", name: "AMP_unsent…", platform: "Amplitude", usage: "Prefix for the Amplitude unsent event queue held in browser storage." },

  // PostHog: persistence name is ph_<token>_posthog (or a custom persistence_name),
  // mirrored in localStorage + cookie by default.
  { type: "Cookie", name: "ph_<project-token>_posthog", platform: "PostHog", usage: "Persists a PostHog distinct ID and session state (default persistence: localStorage+cookie)." },
  { type: "localStorage", name: "ph_<project-token>_posthog", platform: "PostHog", usage: "LocalStorage store for distinct_id, person properties, and feature flags." },
  { type: "Cookie", name: "__ph_opt_in_out_<project-token>", platform: "PostHog", usage: "Records the user's opt-in/out consent decision for GDPR." },
  { type: "localStorage", name: "__ph_opt_in_out_<project-token>", platform: "PostHog", usage: "Records the user's opt-in/out consent decision for GDPR." },
  { type: "sessionStorage", name: "ph_<project-token>_window_id", platform: "PostHog", usage: "Per-tab window identifier used to group session-recording activity." },
  { type: "sessionStorage", name: "ph_<project-token>_primary_window_exists", platform: "PostHog", usage: "Marks the primary tab window for session recording." },
  { type: "sessionStorage", name: "ph_<project-token>_session_registered_properties", platform: "PostHog", usage: "Session-scoped properties registered for session recording." },
  { type: "Cookie", name: "__ph_cookie_support_<random>", platform: "PostHog", usage: "Short-lived probe cookie used to test writable cookie support." },
  { type: "Cookie", name: "ph_debug", platform: "PostHog", usage: "Debug-mode flag cookie, set when PostHog debug mode is enabled." },
  { type: "localStorage", name: "ph_replay_pending_buffer_<…>", platform: "PostHog", usage: "Buffered session-replay data awaiting upload." },

  // Adobe Analytics / Experience Cloud
  { type: "Cookie", name: "s_ecid", platform: "Adobe Analytics", usage: "Stores the Experience Cloud ID (MID) as a persistent first-party visitor identifier." },
  { type: "Cookie", name: "s_cc", platform: "Adobe Analytics", usage: "Checks whether the browser supports cookies." },
  { type: "Cookie", name: "s_sq", platform: "Adobe Analytics", usage: "Stores previous-link information for Activity Map." },
  { type: "Cookie", name: "s_vi", platform: "Adobe Analytics", usage: "Stores a unique visitor ID and timestamp when this identification method is used." },
  { type: "Cookie", name: "s_fid", platform: "Adobe Analytics", usage: "Fallback unique visitor ID and timestamp when s_vi cannot be set; not used for first-party implementations." },
  { type: "Cookie", name: "s_ac", platform: "Adobe Analytics", usage: "Temporary domain-detection cookie that is deleted immediately." },
  { type: "Cookie", name: "s_vnum", platform: "Adobe Analytics", usage: "Tracks the visitor's visit number (visit count)." },
  { type: "Cookie", name: "s_invisit", platform: "Adobe Analytics", usage: "Flag indicating whether the visitor is currently in a session." },
  { type: "Cookie", name: "s_ppv", platform: "Adobe Analytics", usage: "Stores previous page view data for Activity Map and scroll tracking." },
  { type: "Cookie", name: "s_plt", platform: "Adobe Analytics", usage: "Stores page load time for performance tracking." },
  { type: "Cookie", name: "s_pltp", platform: "Adobe Analytics", usage: "Stores previous page load time for comparison." },
  { type: "Cookie", name: "s_tp", platform: "Adobe Analytics", usage: "Stores time since last page view for engagement metrics." },
  { type: "Cookie", name: "s_ttp", platform: "Adobe Analytics", usage: "Stores total time spent on page." },
  { type: "Cookie", name: "s_lv", platform: "Adobe Analytics", usage: "Stores the last visit timestamp for recency calculations." },
  { type: "Cookie", name: "s_lv_s", platform: "Adobe Analytics", usage: "Stores the last visit timestamp in seconds." },
  { type: "Cookie", name: "s_ppn", platform: "Adobe Analytics", usage: "Stores the previous page name for exit link tracking." },
  { type: "Cookie", name: "s_iem", platform: "Adobe Analytics", usage: "Stores the last EM (eVar merchandising) value." },
  { type: "Cookie", name: "AMCV_<org-id>@AdobeOrg", platform: "Adobe Analytics", usage: "Experience Cloud ID service cookie (ECID/MID) for cross-solution visitor identification." },
  { type: "Cookie", name: "AMCVS_<org-id>@AdobeOrg", platform: "Adobe Analytics", usage: "Session flag for the Experience Cloud ID service." },
  { type: "Cookie", name: "mbox", platform: "Adobe Target", usage: "Legacy Adobe Target mbox cookie storing the visitor/session state used to deliver offers consistently." },
  { type: "Cookie", name: "tt_revision_mboxPC", platform: "Adobe Target", usage: "Adobe Target mbox revision cookie tracking PC (persistent) session state." },
  { type: "Cookie", name: "tt_revision_mboxSession", platform: "Adobe Target", usage: "Adobe Target mbox revision cookie tracking current-session state for offer delivery." },

  // Piano Analytics
  { type: "Cookie", name: "_pcid", platform: "Piano Analytics", usage: "Stores the Piano visitor ID as a URL-encoded JSON object (browserId + timestamp)." },
  { type: "Cookie", name: "_pctx", platform: "Piano Analytics", usage: "Keeps contextual information consistent between Piano SDKs." },
  { type: "Cookie", name: "_pprv", platform: "Piano Analytics", usage: "Persists the Consent Mode choice that controls collection." },
  { type: "Cookie", name: "pa_user", platform: "Piano Analytics", usage: "Stores user information that is attached to Piano events." },
  { type: "Cookie", name: "_pcus", platform: "Piano Analytics", usage: "Stores Piano segment/visitor segmentation data." },
  { type: "Cookie", name: "pa_vid", platform: "Piano Analytics", usage: "Legacy visitor ID cookie (SDK before 6.8.0), replaced by _pcid." },
  { type: "Cookie", name: "pa_privacy", platform: "Piano Analytics", usage: "Legacy privacy-mode cookie (SDK before 6.8.0), replaced by _pprv." },
  { type: "Cookie", name: "atuserid", platform: "Piano Analytics", usage: "Legacy SmartTag visitor ID cookie, migrated to _pcid on deletion." },
  { type: "Cookie", name: "_cookie_test", platform: "Piano Analytics", usage: "Temporary cookie-support probe used by the Piano cookie store." },
  { type: "localStorage", name: "_ls_ttl", platform: "Piano Analytics", usage: "TTL index for Piano keys held in local-storage-backed storage." },

  // MoEngage (consolidated): current SDK keeps identity in localStorage MOE_DATA; moe_* cookies are cross-subdomain sharing.
  { type: "localStorage", name: "MOE_DATA", platform: "MoEngage", usage: "SDK storage: USER_DATA.deviceUuid (device ID) and DEVICE_DATA.deviceUniqueId." },
  { type: "Cookie", name: "moe_uuid", platform: "MoEngage", usage: "Stores the MoEngage device ID; also used for AMP integrations." },
  { type: "Cookie", name: "moe_u_d", platform: "MoEngage", usage: "Stores user details such as device ID and device-added status (cross-subdomain)." },
  { type: "Cookie", name: "moe_s_a_s", platform: "MoEngage", usage: "Stores Web Push soft-ask permission status (cross-subdomain)." },
  { type: "Cookie", name: "moe_s_n", platform: "MoEngage", usage: "Stores session and source details (cross-subdomain)." },
  { type: "Cookie", name: "moe_o_s_t", platform: "MoEngage", usage: "Stores when a notification opt-in prompt is shown (cross-subdomain)." },
  { type: "Cookie", name: "moe_h_a_s", platform: "MoEngage", usage: "Stores Web Push hard-ask permission status (cross-subdomain)." },
  { type: "Cookie", name: "moe_s_d", platform: "MoEngage", usage: "Stores Push Subscription details (cross-subdomain)." },
  { type: "Cookie", name: "moe_d_d", platform: "MoEngage", usage: "Legacy DEVICE_DATA cookie holding deviceUniqueId (cross-subdomain; current SDK does not write it)." },
  { type: "Cookie", name: "moe_p_t", platform: "MoEngage", usage: "Stores push-token / push subscription state (cross-subdomain)." },
  { type: "Cookie", name: "moe_c_s", platform: "MoEngage", usage: "Indicates whether cross-subdomain user sharing is enabled." },
  { type: "Cookie", name: "moe_i_m", platform: "MoEngage", usage: "Stores current and previous user identities (cross-subdomain)." },
  { type: "Cookie", name: "moe_dis", platform: "MoEngage", usage: "Indicates whether the SDK is disabled (cross-subdomain)." },
  { type: "Cookie", name: "moe_dt_d", platform: "MoEngage", usage: "Indicates whether data tracking is disabled (cross-subdomain)." },

  // Heap: _hp5_* keys are cookies by default (localStorage when storageType=localstorage);
  // the legacy _hp2_* family is still read by the SDK.
  { type: "Cookie", name: "_hp5_meta.<env-id>", platform: "Heap", usage: "Stores Heap's visitor identity and session metadata in the current Heap SDK cookie format." },
  { type: "Cookie", name: "_hp5_event_props.<env-id>", platform: "Heap", usage: "Stores Heap event properties for the current visitor." },
  { type: "Cookie", name: "_hp5_let.<env-id>", platform: "Heap", usage: "Heap event-tracking timestamp marker observed with the v5 cookie family." },
  { type: "localStorage", name: "_hp5_meta.<env-id>", platform: "Heap", usage: "Same _hp5 store in localStorage when Heap storageType is localstorage." },
  { type: "localStorage", name: "_hp5_network_buffer.<env-id>", platform: "Heap", usage: "Buffered Heap events awaiting network delivery." },
  { type: "localStorage", name: "_hp5_retry_buffer.<env-id>", platform: "Heap", usage: "Heap events queued for retry after a failed send." },
  { type: "sessionStorage", name: "_hp5_logger.<env-id>", platform: "Heap", usage: "Per-session Heap logger state." },
  { type: "Cookie", name: "_hp2_id.<env-id>", platform: "Heap", usage: "Legacy Heap cookie containing its visitor userId, session, and identity fields." },
  { type: "Cookie", name: "_hp2_wv_id.<env-id>", platform: "Heap", usage: "Legacy Heap web-visitor identifier cookie." },
  { type: "Cookie", name: "_hp2_ses_props.<env-id>", platform: "Heap", usage: "Legacy Heap session-properties cookie." },
  { type: "Cookie", name: "_hp2_hld<random>", platform: "Heap", usage: "Short-lived domain-probe cookie; not a stable visitor identifier." },

  // Matomo
  { type: "Cookie", name: "_pk_id.<site-id>.<domain-hash>", platform: "Matomo", usage: "Stores a pseudonymous visitor ID for analytics." },
  { type: "Cookie", name: "_pk_ses.<site-id>.<domain-hash>", platform: "Matomo", usage: "Stores short-lived session information for analytics." },
  { type: "Cookie", name: "_pk_ref.<site-id>.<domain-hash>", platform: "Matomo", usage: "Stores campaign and referral attribution information." },
  { type: "Cookie", name: "_pk_cvar.<site-id>.<domain-hash>", platform: "Matomo", usage: "Temporarily stores custom visit variables." },
  { type: "Cookie", name: "_pk_hsr.<site-id>.<domain-hash>", platform: "Matomo", usage: "Short-lived heatmap or session-recording state when those features are enabled." },
  { type: "Cookie", name: "mtm_consent", platform: "Matomo", usage: "Stores the visitor's consent decision for tracking." },
  { type: "Cookie", name: "mtm_consent_removed", platform: "Matomo", usage: "Records that the visitor has removed consent." },
  { type: "Cookie", name: "mtm_cookie_consent", platform: "Matomo", usage: "Stores cookie-level consent preferences." },

  // Piwik PRO (consolidated)
  { type: "Cookie", name: "_pk_id.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Stores a pseudonymous visitor ID for analytics." },
  { type: "Cookie", name: "_pk_ses.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Stores short-lived session information for analytics." },
  { type: "Cookie", name: "_pk_ref.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Stores campaign and referral attribution information." },
  { type: "Cookie", name: "_pk_cvar.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Temporarily stores custom visit variables." },
  { type: "Cookie", name: "_pk_hsr.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Short-lived heatmap or session-recording state when those features are enabled." },
  { type: "Cookie", name: "_pk_uid.<app-id>.<domain-hash>", platform: "Piwik PRO", usage: "Optional third-party user-ID cookie when that tracking mode is enabled." },
  { type: "Cookie", name: "piwik_ignore", platform: "Piwik PRO", usage: "Stores an analytics opt-out preference." },
  { type: "Cookie", name: "stg_last_interaction", platform: "Piwik PRO", usage: "Piwik PRO Tag Manager state recording the last interaction time." },
  { type: "Cookie", name: "ppms_privacy_<site-id>", platform: "Piwik PRO", usage: "Stores the visitor's privacy/consent preferences." },
  { type: "Cookie", name: "ppms_<site-id>_<hash>", platform: "Piwik PRO", usage: "Alternative Piwik PRO cookie prefix for visitor/session tracking." },
  { type: "localStorage", name: "ppms_<site-id>_heatmap", platform: "Piwik PRO", usage: "LocalStorage for heatmap and session recording sampling decisions." },
  { type: "sessionStorage", name: "ppms_<site-id>_session", platform: "Piwik PRO", usage: "Session storage for Piwik PRO Tag Manager session state." },

  // Adobe Experience Platform Tags is a tag manager and sets no visitor cookie of its own; any
  // storage comes from the tags/rules configured in the Tags property. Customer Journey
  // Analytics and Journey Optimizer likewise set no cookie of their own: their Alloy
  // ECID/AMCV cookies are the Experience Cloud ID rows listed under Adobe Analytics above.

  // Fathom Analytics (cookieless - opt-out preference only)
  { type: "localStorage", name: "blockFathomTracking", platform: "Fathom Analytics", usage: "User-opt-out flag; when set to 'true', Fathom stops tracking this browser." },

  // Storefront demo
  { type: "localStorage", name: "aura.consent.v1", platform: "Storefront demo", usage: "Remembers the visitor's consent choices between visits." },
  { type: "localStorage", name: "sdc.visitor.id", platform: "Storefront demo", usage: "Keeps the experiment visitor ID stable across visits." },
  { type: "localStorage", name: "aura.adblock.sim", platform: "Storefront demo", usage: "Remembers which analytics platforms are simulated as blocked." },
  { type: "sessionStorage", name: "aura.events.v3", platform: "Storefront demo", usage: "Stores this tab's analytics Event Log." },
  { type: "sessionStorage", name: "aura.cart.idr", platform: "Storefront demo", usage: "Keeps the demo cart for the current tab." },
  { type: "sessionStorage", name: "aura.attribution.v1", platform: "Storefront demo", usage: "Keeps campaign attribution details for the current tab." },
  { type: "sessionStorage", name: "aura.identify.mark", platform: "Storefront demo", usage: "Prevents duplicate user-identification events in the current tab." },
  { type: "sessionStorage", name: "aura.replay.<platform>", platform: "Storefront demo", usage: "Keeps a replay sampling decision consistent for a platform during the session." },

  // Plausible: cookieless by default; the script only writes an opt-out flag.
  { type: "localStorage", name: "plausible_ignore", platform: "Plausible", usage: "Opt-out flag; when set, Plausible ignores this browser (used for testing/internal traffic)." },

  // Simple Analytics: cookieless; its script writes no cookie/localStorage/sessionStorage key.

  // Rybbit: keys are namespaced by the configured namespace (default "rybbit").
  { type: "localStorage", name: "<namespace>-visitor-id", platform: "Rybbit", usage: "Persistent visitor identifier (default key: rybbit-visitor-id)." },
  { type: "localStorage", name: "<namespace>-user-id", platform: "Rybbit", usage: "Identified user ID after identify()." },
  { type: "localStorage", name: "disable-<namespace>", platform: "Rybbit", usage: "Opt-out flag; when set, Rybbit stops tracking this browser." },
  { type: "sessionStorage", name: "rybbit-replay-sampled", platform: "Rybbit", usage: "Marks whether this session was sampled for session replay." },

  // Umami: cookieless; the script only writes an opt-out flag.
  { type: "localStorage", name: "umami.disabled", platform: "Umami", usage: "Opt-out flag; when set, Umami stops tracking this browser." },

  // GoatCounter: cookieless; the script only writes an opt-out toggle.
  { type: "localStorage", name: "skipgc", platform: "GoatCounter", usage: "Opt-out toggle; when set, GoatCounter skips this browser." },

  // OpenPanel: no visitor/session cookie in the script; only a pending-revenue queue.
  { type: "sessionStorage", name: "openpanel-pending-revenues", platform: "OpenPanel", usage: "Revenue events queued in session storage awaiting delivery." },

  // Segment (analytics.js)
  { type: "Cookie", name: "ajs_anonymous_id", platform: "Segment", usage: "Anonymous ID for the current browser (analytics.js)." },
  { type: "Cookie", name: "ajs_user_id", platform: "Segment", usage: "User ID when identified (analytics.js); legacy key: ajs_user." },
  { type: "Cookie", name: "ajs_group_id", platform: "Segment", usage: "Group ID when group() is called (analytics.js)." },
  { type: "localStorage", name: "ajs_user_traits", platform: "Segment", usage: "Stored user traits after identify() when localStorage persistence is used." },
  { type: "localStorage", name: "ajs_group_properties", platform: "Segment", usage: "Stored group properties after group() when localStorage persistence is used." },

  // Braze: Web SDK storage keys live under the ab.storage.* namespace in localStorage.
  { type: "localStorage", name: "ab.storage.deviceId", platform: "Braze", usage: "Braze device identifier for the current browser." },
  { type: "localStorage", name: "ab.storage.userId", platform: "Braze", usage: "Braze user ID once a user is identified." },
  { type: "localStorage", name: "ab.storage.sessionId", platform: "Braze", usage: "Session identifier for Braze session tracking." },
  { type: "localStorage", name: "ab.storage.events", platform: "Braze", usage: "Queued events awaiting delivery to Braze." },
  { type: "localStorage", name: "ab.storage.attributes", platform: "Braze", usage: "Cached user attributes for the current user." },
  { type: "localStorage", name: "ab.storage.device", platform: "Braze", usage: "Cached device information." },
  { type: "localStorage", name: "ab.storage.serverConfig", platform: "Braze", usage: "Cached server-side SDK configuration." },
  { type: "localStorage", name: "ab.storage.sdk_metadata", platform: "Braze", usage: "SDK version and platform metadata." },
  { type: "localStorage", name: "ab.storage.pushToken", platform: "Braze", usage: "Web push subscription token when push is enabled." },

  // OneSignal: page SDK keys verified in OneSignalSDK.page.es6.js; the subscription and
  // identity records themselves live in IndexedDB, not in these Web Storage keys.
  { type: "localStorage", name: "os_feature_flags", platform: "OneSignal", usage: "Cached OneSignal feature flags returned by the server." },
  { type: "localStorage", name: "os_feature_overrides", platform: "OneSignal", usage: "Developer-forced feature-flag overrides." },
  { type: "localStorage", name: "os_jwt_required", platform: "OneSignal", usage: "Whether subscription updates require a JWT." },
  { type: "localStorage", name: "os_jwt_tokens", platform: "OneSignal", usage: "JWTs used for authenticated subscription updates." },
  { type: "localStorage", name: "os_optedOut", platform: "OneSignal", usage: "Records whether the user has opted out of push." },
  { type: "localStorage", name: "os_pageViews", platform: "OneSignal", usage: "Lifetime page-view counter used by the subscription prompt logic." },
  { type: "sessionStorage", name: "onesignal-pageview-count", platform: "OneSignal", usage: "Per-tab page-view counter, combined with os_pageViews." },
  { type: "localStorage", name: "requiresPrivacyConsent", platform: "OneSignal", usage: "Whether the site requires user privacy consent before subscribing." },
  { type: "localStorage", name: "userConsent", platform: "OneSignal", usage: "The user's privacy-consent choice for push subscription." },
  { type: "localStorage", name: "onesignal-notification-prompt", platform: "OneSignal", usage: "Push permission prompt display/dismiss state (with expiry timestamp)." },
  { type: "localStorage", name: "onesignal-non-push-prompt", platform: "OneSignal", usage: "Non-push (bell) prompt display/dismiss state (with expiry timestamp)." },

  // Statsig
  { type: "localStorage", name: "STATSIG_LOCAL_STORAGE_STABLE_ID", platform: "Statsig", usage: "Stable device identifier for Statsig assignments." },
  { type: "localStorage", name: "STATSIG_LOCAL_STORAGE_INTERNAL_STORE_V4", platform: "Statsig", usage: "Cached gate/experiment evaluations and user assignments." },
  { type: "localStorage", name: "STATSIG_LOCAL_STORAGE_STICKY_DEVICE_EXPERIMENTS", platform: "Statsig", usage: "Sticky experiment assignments persisted per device." },
  { type: "localStorage", name: "STATSIG_LOCAL_STORAGE_INTERNAL_STORE_OVERRIDES_V3", platform: "Statsig", usage: "Locally overridden gate/experiment values (debug tooling)." },
  { type: "localStorage", name: "STATSIG_LOCAL_STORAGE_LOGGING_REQUEST", platform: "Statsig", usage: "Exposure/event log requests queued for delivery." },

  // Optimizely (Web Experimentation snippet): localStorage keys for bucketing, end-user ID, and segments.
  { type: "localStorage", name: "optimizelyBuckets", platform: "Optimizely", usage: "Bucketing decisions for this visitor across Optimizely experiments and flags." },
  { type: "localStorage", name: "optimizelyEndUserId", platform: "Optimizely", usage: "End-user (visitor) ID persisted across visits so bucketing stays consistent." },
  { type: "localStorage", name: "optimizelySegments", platform: "Optimizely", usage: "Cached audience segment memberships used for targeting decisions." },

  // AB Tasty (per official "Cookies and browser storage" reference)
  { type: "Cookie", name: "ABTasty", platform: "AB Tasty", usage: "All experiment data: visitor ID, campaign history, timestamps, and account settings (13 months)." },
  { type: "Cookie", name: "ABTastySession", platform: "AB Tasty", usage: "Session landing page URL; also used to determine a new session (30 minutes of inactivity)." },
  { type: "Cookie", name: "ABTastyDomainTest", platform: "AB Tasty", usage: "Checks the tag is operating on the expected domain; lives only a few milliseconds." },
  { type: "Cookie", name: "abTastyDebug", platform: "AB Tasty", usage: "Manually created cookie that enables AB Tasty debug mode." },
  { type: "localStorage", name: "ABTastyData", platform: "AB Tasty", usage: "Viewed pages, events, transactions, and segments for this visitor." },
  { type: "localStorage", name: "ABTastyWidgets", platform: "AB Tasty", usage: "Global recurrence information about displayed widgets." },
  { type: "sessionStorage", name: "ABTastyUA", platform: "AB Tasty", usage: "User agent of the current visitor." },
  { type: "sessionStorage", name: "ABTastyGeoloc", platform: "AB Tasty", usage: "Geolocation (city, weather, IP) of the current visitor." },
  { type: "sessionStorage", name: "ABTastyWidgets", platform: "AB Tasty", usage: "Session recurrence information about displayed widgets." },
  { type: "sessionStorage", name: "ABTastyWidgetsTemporary", platform: "AB Tasty", usage: "Widget recurrence shared across tabs during the session." },
  { type: "sessionStorage", name: "ABTastyEngagementLevel", platform: "AB Tasty", usage: "Engagement-level cluster for the current session." },
  { type: "sessionStorage", name: "ABTIsDatalayerChecked", platform: "AB Tasty", usage: "Marks that the tag/connector has read the site data layer." },

  // Snowplow: default cookieName "_sp_" + "id."/"ses." + domain hash; the same keys are
  // mirrored in localStorage by the default cookieAndLocalStorage strategy.
  { type: "Cookie", name: "_sp_id.<domain-hash>", platform: "Snowplow", usage: "Domain user ID for Snowplow cross-domain identification." },
  { type: "Cookie", name: "_sp_ses.<domain-hash>", platform: "Snowplow", usage: "Snowplow session identifier and visit count." },
  { type: "localStorage", name: "_sp_id.<domain-hash>", platform: "Snowplow", usage: "Domain user ID mirrored in localStorage (default storage strategy)." },
  { type: "localStorage", name: "_sp_ses.<domain-hash>", platform: "Snowplow", usage: "Session ID mirrored in localStorage (default storage strategy)." },
  { type: "localStorage", name: "snowplowOutQueue_<namespace>_<get|post2>", platform: "Snowplow", usage: "Outbound event queue for the tracker namespace (GET or POST2 emitter)." },
  { type: "sessionStorage", name: "_sp_tab_id", platform: "Snowplow", usage: "Per-tab identifier for the current browser tab." },

  // Tealium: utag_main holds v_id/ses_id counters; split-cookie mode uses utag_main_<part>.
  { type: "Cookie", name: "utag_main", platform: "Tealium", usage: "Universal Tag main cookie: visitor ID (v_id), session ID, and visit counters." },
  { type: "Cookie", name: "utag_main_<part>", platform: "Tealium", usage: "Split-cookie variant of utag_main when split_cookie is enabled." },

  // Treasure Data
  { type: "Cookie", name: "_td", platform: "Treasure Data", usage: "Default storage name holding the Treasure Data client UUID." },
  { type: "Cookie", name: "_td_global", platform: "Treasure Data", usage: "Global visitor ID (third-party cookie on tdignore domains when enabled)." },
  { type: "Cookie", name: "_td_ssc_id", platform: "Treasure Data", usage: "Optional server-side cookie identifier." },
  { type: "Cookie", name: "__td_signed", platform: "Treasure Data", usage: "Consent signature marker (cookie, or localStorage when consent is stored locally)." },
  { type: "localStorage", name: "__td_blockEvents", platform: "Treasure Data", usage: "Blocks event collection for this browser." },
  { type: "localStorage", name: "__td_signed", platform: "Treasure Data", usage: "Consent signature marker when consent is stored in localStorage." },
  { type: "localStorage", name: "td_consent_preferences", platform: "Treasure Data", usage: "Stored consent-manager preferences." },
  { type: "Cookie", name: "_td_domain_<domain>", platform: "Treasure Data", usage: "Temporary domain-discovery probe cookie." },

  // Fullstory: fs_uid / fs_cid cookies (and _-prefixed legacy variants), namespaced by org ID.
  { type: "Cookie", name: "fs_uid_<org-id>", platform: "Fullstory", usage: "Fullstory user identifier for this org (legacy variant: _fs_uid)." },
  { type: "Cookie", name: "fs_cid_<org-id>", platform: "Fullstory", usage: "Fullstory session/client identifier for this org (legacy variant: _fs_cid)." },
  { type: "localStorage", name: "fs_uid_<org-id>", platform: "Fullstory", usage: "User identifier mirrored in localStorage (legacy variant: _fs_uid)." },
  { type: "localStorage", name: "fs_cid_<org-id>", platform: "Fullstory", usage: "Session identifier mirrored in localStorage (legacy variant: _fs_cid)." },
  { type: "sessionStorage", name: "_fs_tab_id", platform: "Fullstory", usage: "Per-tab identifier for session replay." },

  // Contentsquare: first-party tag cookies (cookieless projects move them to web storage under the same names).
  { type: "Cookie", name: "_cs_id", platform: "Contentsquare", usage: "Visitor identity: <user UUID>.<created>.<visits>.<last pageview>.<last visit>.<drawn>.<expires>: first segment is the visitor ID." },
  { type: "Cookie", name: "_cs_s", platform: "Contentsquare", usage: "Session state: page count, collection state (5/6/8 = Session Replay collected), replay consent, ETR status, expiry." },
  { type: "Cookie", name: "_cs_c", platform: "Contentsquare", usage: "Replay masking consent: 1 = not expressed (fully masked), 2 = granted, 3 = withdrawn, 0 = masking not required." },
  { type: "Cookie", name: "_cs_i", platform: "Contentsquare", usage: "Encrypted result of the identify() identity string (Product Analytics)." },
  { type: "Cookie", name: "_cs_ep", platform: "Contentsquare", usage: "Visit-level custom properties set via customProperties:visit:add (Product Analytics)." },
  { type: "Cookie", name: "_cs_cvars", platform: "Contentsquare", usage: "Session-scope custom variables (setCustomVariable) for the current session." },
  { type: "Cookie", name: "_cs_ex", platform: "Contentsquare", usage: "Sampling exclusion marker: set when the visitor is drawn out of the project sample rate (Enterprise)." },
  { type: "Cookie", name: "_cs_optout", platform: "Contentsquare", usage: "Set by the optout command when the visitor refuses data collection." },
  { type: "Cookie", name: "_cs_debug", platform: "Contentsquare", usage: "Manually set debug cookie: compressionDisabled sends payloads uncompressed for inspection (not set by the tag itself)." },
  { type: "localStorage", name: "_cs_id", platform: "Contentsquare", usage: "Same visitor identity value as the _cs_id cookie, stored in localStorage on cookieless projects." },
  { type: "localStorage", name: "_cs_cu", platform: "Contentsquare", usage: "Current pageview URL, read back to reconstruct navigation across tabs (Product Analytics)." },
  { type: "localStorage", name: "_hjUserAttributes", platform: "Contentsquare", usage: "User attributes sent through the Identify API (Voice of Customer)." },

  // Snap Pixel
  { type: "Cookie", name: "_scid", platform: "Snap Pixel", usage: "Snap cross-site identifier for the browser." },
  { type: "Cookie", name: "_scida", platform: "Snap Pixel", usage: "Advertiser-scoped Snap identifier cookie." },
  { type: "Cookie", name: "_scsrid", platform: "Snap Pixel", usage: "Snap session/redirect identifier cookie." },
  { type: "localStorage", name: "u_sclid", platform: "Snap Pixel", usage: "Snap Click ID stored when an scclid/click parameter is present." },
  { type: "sessionStorage", name: "u_scsid", platform: "Snap Pixel", usage: "Snap session identifier for the current tab session." },

  // Spotify Ads Pixel
  { type: "Cookie", name: "__spdt", platform: "Spotify Pixel", usage: "Persistent Spotify browser/visitor ID (legacy key: __pdst VersionA)." },
  { type: "sessionStorage", name: "__spdt", platform: "Spotify Pixel", usage: "Spotify session ID, reusing the persistent-ID key for the session." },
  { type: "sessionStorage", name: "click_id", platform: "Spotify Pixel", usage: "Ad click identifier captured for attribution." },
  { type: "localStorage", name: "spdt-<queued-events>", platform: "Spotify Pixel", usage: "Spotify events queued in localStorage before delivery." },
  { type: "localStorage", name: "alias_id", platform: "Spotify Pixel", usage: "Aliased identifier used for cross-device matching." },
  { type: "localStorage", name: "user_hashed_email", platform: "Spotify Pixel", usage: "Hashed email used for advanced matching." },
  { type: "localStorage", name: "user_hashed_phone_number", platform: "Spotify Pixel", usage: "Hashed phone number used for advanced matching." },
  { type: "localStorage", name: "partner_user_id", platform: "Spotify Pixel", usage: "Partner-supplied user identifier." },

  // X (Twitter) Pixel: personalization/guest identifiers are X-domain cookies associated with X advertising.
  { type: "Cookie", name: "personalization_id", platform: "X (Twitter) Pixel", usage: "X personalization identifier cookie associated with X advertising and measurement on X domains." },
  { type: "Cookie", name: "guest_id", platform: "X (Twitter) Pixel", usage: "X guest identifier cookie set on X/Twitter domains for logged-out visitors." },

  // Pinterest Tag
  { type: "Cookie", name: "_pin_unauth", platform: "Pinterest Tag", usage: "Unauthenticated Pinterest user ID for the browser." },
  { type: "Cookie", name: "_epik", platform: "Pinterest Tag", usage: "Pinterest click ID captured from the landing URL for attribution." },

  // Reddit Pixel
  { type: "Cookie", name: "_rdt_uuid", platform: "Reddit Pixel", usage: "Reddit browser UUID identifying this visitor." },
  { type: "Cookie", name: "_rdt_cid", platform: "Reddit Pixel", usage: "Legacy Reddit browser identifier cookie." },
  { type: "Cookie", name: "_rdt_em", platform: "Reddit Pixel", usage: "SHA-256 hashed email stored for advanced matching." },
  { type: "Cookie", name: "_rdt_pn", platform: "Reddit Pixel", usage: "SHA-256 hashed phone number stored for advanced matching." },

  // OpenAI Ads Pixel
  { type: "Cookie", name: "__oaiq_consent", platform: "OpenAI Pixel", usage: "Stored OpenAI pixel consent decision." },
  { type: "Cookie", name: "oppref / __oppref", platform: "OpenAI Pixel", usage: "OpenAI attribution/referrer preference cookie." },
  { type: "Cookie", name: "__obref", platform: "OpenAI Pixel", usage: "OpenAI browser reference ID (obref, v4 UUID) sent with pixel events." },
  { type: "Cookie", name: "__oaiq_domain_probe", platform: "OpenAI Pixel", usage: "Temporary cookie-domain probe." },
  { type: "localStorage", name: "oaiq_consent", platform: "OpenAI Pixel", usage: "Stored OpenAI pixel consent decision in localStorage." },
  { type: "sessionStorage", name: "oaiq_test_session", platform: "OpenAI Pixel", usage: "Test-mode session marker (pixel test tooling only)." },

  // Klaviyo (onsite JS)
  { type: "Cookie", name: "__kla_id", platform: "Klaviyo", usage: "Base64-encoded JSON identity ($exchange_id / id / $anonymous / cid) used for identify and event attribution." },
  { type: "Cookie", name: "__kla_off", platform: "Klaviyo", usage: "Opt-out flag; when set to false, Klaviyo tracking is disabled for this browser." },
  { type: "Cookie", name: "__kla_viewed", platform: "Klaviyo", usage: "Recently viewed items used by Klaviyo recommendations." },
  { type: "Cookie", name: "__kla_viewed_reviewed_items", platform: "Klaviyo", usage: "Recently viewed/reviewed items for review widgets." },
  { type: "localStorage", name: "_kla_test", platform: "Klaviyo", usage: "Temporary localStorage availability probe." },
  { type: "localStorage", name: "extendedIdIdentifiers", platform: "Klaviyo", usage: "Extended identifiers merged into Klaviyo client identity." },
  { type: "sessionStorage", name: "_kla_session_test", platform: "Klaviyo", usage: "Temporary sessionStorage availability probe." },

  // CleverTap: WZRK_* keys prefer localStorage with a cookie fallback; campaign data also uses sessionStorage.
  { type: "localStorage", name: "WZRK_G", platform: "CleverTap", usage: "CleverTap device GUID: the ID returned by clevertap.getCleverTapID() (URL-encoded JSON string)." },
  { type: "localStorage", name: "WZRK_K", platform: "CleverTap", usage: "CleverTap account/device keys." },
  { type: "localStorage", name: "WZRK_PR", platform: "CleverTap", usage: "Cached profile properties." },
  { type: "localStorage", name: "WZRK_EV", platform: "CleverTap", usage: "Queued events awaiting delivery." },
  { type: "localStorage", name: "WZRK_META", platform: "CleverTap", usage: "SDK metadata (version, lifecycle state)." },
  { type: "localStorage", name: "WZRK_ARP", platform: "CleverTap", usage: "App referrer / attribution partner data." },
  { type: "localStorage", name: "WZRK_CHARGED_ID", platform: "CleverTap", usage: "Most recent charged transaction ID." },
  { type: "localStorage", name: "WZRK_S_<account-id>", platform: "CleverTap", usage: "Per-account session/identity state." },
  { type: "localStorage", name: "WZRK_X", platform: "CleverTap", usage: "CleverTap cross-device/identity state." },
  { type: "localStorage", name: "WZRK_PSD", platform: "CleverTap", usage: "Push subscription data." },
  { type: "localStorage", name: "WZRK_FPU", platform: "CleverTap", usage: "First-profile-update marker." },
  { type: "localStorage", name: "WZRK_L", platform: "CleverTap", usage: "CleverTap lifecycle state." },
  { type: "localStorage", name: "WZRK_P", platform: "CleverTap", usage: "CleverTap profile cache." },
  { type: "localStorage", name: "WZRK_WPR", platform: "CleverTap", usage: "Web push registration state." },
  { type: "Cookie", name: "WZRK_G (cookie fallback)", platform: "CleverTap", usage: "Cookie fallback when localStorage is unavailable." },
  { type: "sessionStorage", name: "WZRK_CAMP", platform: "CleverTap", usage: "Campaign state for the current session." },
  { type: "sessionStorage", name: "WZRK_D", platform: "CleverTap", usage: "Session-scoped device/data state." },

  // Microsoft Dynamics 365 Customer Insights web tracking (official cookie/storage reference)
  { type: "Cookie", name: "_msci", platform: "Microsoft D365", usage: "Visitor identifier for Customer Insights web tracking (365-day first-party cookie)." },
  { type: "localStorage", name: "cisession_dd", platform: "Microsoft D365", usage: "Session identifier and timing for web-tracking session grouping." },
  { type: "localStorage", name: "cisession_previous", platform: "Microsoft D365", usage: "Last tracked page URL, used as the previous page in web interactions." },

  // Countly (countly-sdk-web 26.8.1): keys are "<app-key>/cly_<name>" (prefixed with
  // "<namespace>/" when init.namespace is set), in localStorage by default with a 30-day
  // cookie fallback; values are serialized except cly_id, which is the raw device ID.
  { type: "localStorage", name: "<app-key>/cly_id", platform: "Countly", usage: "Countly device ID (raw string); the offline temporary ID [CLY]_temp_id is stored here too." },
  { type: "localStorage", name: "<app-key>/cly_id_type", platform: "Countly", usage: "Device ID type (DeviceIdType) recorded for the previous session so queued events can be flushed under the right ID." },
  { type: "localStorage", name: "<app-key>/cly_session", platform: "Countly", usage: "Session expiry timestamp (seconds since epoch) gating session continuation." },
  { type: "localStorage", name: "<app-key>/cly_ignore", platform: "Countly", usage: "Opt-out flag: when present at init, the visitor is ignored (ignore_visitor)." },
  { type: "localStorage", name: "<app-key>/cly_config", platform: "Countly", usage: "Cached server configuration fetched from the Countly server." },
  { type: "localStorage", name: "<app-key>/cly_remote_configs", platform: "Countly", usage: "Cached remote-config values." },
  { type: "localStorage", name: "<app-key>/cly_token", platform: "Countly", usage: "Web push notification token." },
  { type: "localStorage", name: "<app-key>/cly_cmp_id", platform: "Countly", usage: "Campaign ID captured from the cly_id URL parameter." },
  { type: "localStorage", name: "<app-key>/cly_cmp_uid", platform: "Countly", usage: "Campaign user ID captured from the cly_uid URL parameter." },
  { type: "localStorage", name: "<app-key>/cly_fb_widgets", platform: "Countly", usage: "Feedback-widget state (cleared on SDK halt/reset)." },
  { type: "localStorage", name: "<app-key>/cly_old_token", platform: "Countly", usage: "Legacy push token from an older SDK, cleared on halt/reset." },
  { type: "localStorage", name: "<app-key>/cly_hc_*", platform: "Countly", usage: "Request health-check/backoff diagnostic counters (error/warning counts, last status code/message, backoff counts)." },
  { type: "sessionStorage", name: "<app-key>/cly_queue", platform: "Countly", usage: "Queued request payloads for this tab, awaiting delivery (falls back to localStorage when sessionStorage is unavailable; unsent requests are left in localStorage on page hide)." },
  { type: "sessionStorage", name: "<app-key>/cly_event", platform: "Countly", usage: "Queued custom events for this tab, awaiting delivery (same fallbacks as cly_queue)." },
  { type: "Cookie", name: "<app-key>/cly_*", platform: "Countly", usage: "Cookie fallback copies (30-day expiry) of the cly_* keys, written when localStorage is unavailable." },

  // Pug (pug.min.js): layered storage: localStorage primary, cookie mirror/authoritative when a
  // cross-subdomain cookie domain is configured; values are expiry-prefixed ("<expiresAt-ms>|<value>").
  // Project keys are __pug_<project-id>_<suffix>__.
  { type: "localStorage", name: "pug_device_id", platform: "Pug", usage: "Push device ID; identify() reads it from localStorage to link the device (this web bundle reads but does not write it)." },
  { type: "localStorage", name: "__pug_<project-id>_profile__", platform: "Pug", usage: "Anonymous profile ID persisted across page loads (requires the consent gate)." },
  { type: "localStorage", name: "__pug_<project-id>_external_id__", platform: "Pug", usage: "Identified external/user ID set by identify() (reserved cookieless-/crawler- prefixes are discarded)." },
  { type: "localStorage", name: "__pug_<project-id>_queue__", platform: "Pug", usage: "Queued events awaiting delivery (held in memory instead in cookieless mode)." },
  { type: "localStorage", name: "__pug_<project-id>_session__", platform: "Pug", usage: "Session state (idle/max session timeouts)." },
  { type: "localStorage", name: "__pug_<project-id>_tabs__", platform: "Pug", usage: "Open-tab registry (tab id to last-seen timestamps) for closed-tab detection; only when localStorage is available and cross-subdomain mode is off." },
  { type: "localStorage", name: "__pug_<project-id>_consent__", platform: "Pug", usage: "Persisted tracking-consent choice (only when trackingConsent.persist is true)." },
  { type: "Cookie", name: "__pug_probe_<random>__", platform: "Pug", usage: "Transient cross-subdomain discovery probe cookie (parent-domain writability check, deleted immediately after the check)." },

  // LaunchDarkly (launchdarkly-js-client-sdk v3): localStorage only; events are queued in memory,
  // and only flag/context/diagnostic state persists.
  { type: "localStorage", name: "ld:<client-side-id>:<context>", platform: "LaunchDarkly", usage: "Cached flag evaluations for the current context (suffix is the context key/hash, or the base64-encoded context)." },
  { type: "localStorage", name: "ld:<client-side-id>:$diagnostics", platform: "LaunchDarkly", usage: "Persisted diagnostics accumulator state (stream init/ping stats)." },
  { type: "localStorage", name: "ld:$anonUserId", platform: "LaunchDarkly", usage: "Generated UUID assigned to an anonymous user context that arrives without a key." },
  { type: "localStorage", name: "ld:$contextKey:<kind>", platform: "LaunchDarkly", usage: "Generated key persisted for a context kind whose context arrives without a key." },

  // Google Tag Manager is a tag manager and sets no visitor cookie of its own; any storage comes
  // from the tags deployed in the container (e.g. GA4's _ga). Elevar, Insider, and Salesforce
  // (Data 360 / Marketing Cloud) keep their visitor IDs server-side or inside their SDKs; no
  // stable public cookie/storage names are documented or verifiable, so no invented entries
  // are listed for them.
];

interface ServerEventRecord {
  platform: string;
  status: string;
  http_status?: number | null;
}

/** Live counts of server-side sends recorded by the demo backend (server-mode platforms). */
function ServerEventsSummary() {
  const [records, setRecords] = useState<ServerEventRecord[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/server-events?limit=200")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => { if (active && Array.isArray(data)) setRecords(data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const rows = (["fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe"] as const).map((p) => {
    const mine = records.filter((r) => r.platform === p);
    return {
      platform: p,
      sent: mine.filter((r) => r.status === "sent").length,
      failed: mine.filter((r) => r.status === "failed").length,
      dropped: mine.filter((r) => r.status === "dropped").length,
      skipped: mine.filter((r) => r.status === "skipped").length,
    };
  });
  if (!records.length) {
    return <p className="mt-3 text-xs leading-relaxed text-[#6E6E73]" data-testid="server-events-empty">No server sends yet. Enable Server mode in Config, then place an order.</p>;
  }
  return (
    <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="server-events-counts">
      {rows.map((row) => (
        <li key={row.platform} className="rounded-xl bg-white p-3 ring-1 ring-[#E5E5EA]" data-testid={`server-events-count-${row.platform}`}>
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#424245]"><PlatformIcon platform={row.platform} size={12} /> {PLATFORM_META[row.platform].short}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#6E6E73]">
            <strong className="text-emerald-700">{row.sent} sent</strong> · <strong className="text-red-700">{row.failed} rejected</strong> · {row.dropped} dropped · {row.skipped} skipped
          </p>
        </li>
      ))}
    </ul>
  );
}

export default function Insights() {
  const { events, clearEvents, config } = useShop();
  const experiment = summarizeAllExperimentEvents(events);
  const heroExperiment = experiment.hero_cta_v1;
  const freeExpressExperiment = experiment.free_express_threshold_v1;
  /** A/B test section only appears when an experimentation platform is actually on in the saved config. */
  const experimentPlatformOn = (config?.platforms ?? []).some((s) => s.platform === "statsig" || s.platform === "abtasty" || s.platform === "launchdarkly" || s.platform === "optimizely" || s.platform === "adobetarget");
  /** Sticky section-nav scrollspy: highlight the section currently in view. */
  const [activeInsightSection, setActiveInsightSection] = useState("insights-regional-regimes");
  useEffect(() => {
    const ids = [
      ...(experimentPlatformOn ? ["insights-experiment-results"] : []),
      "insights-regional-regimes",
      "insights-consent-library",
      "insights-cmp-interoperability",
      "insights-cookie-library",
    ];
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) setActiveInsightSection(entry.target.id);
    }, { rootMargin: "-140px 0px -65% 0px" });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) observer.observe(el); });
    return () => observer.disconnect();
  }, [experimentPlatformOn]);
  const scrollToInsightSection = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const [storageSearch, setStorageSearch] = useState("");
  const [consentParamInput, setConsentParamInput] = useState("");
  const decodedConsentParam = useMemo(() => decodeConsentParam(consentParamInput), [consentParamInput]);
  const [consentTab, setConsentTab] = useState("types");
  const [visitedConsentTabs, setVisitedConsentTabs] = useState<string[]>(["types"]);
  const changeConsentTab = (value: string) => {
    setConsentTab(value);
    setVisitedConsentTabs((prev) => (prev.includes(value) ? prev : [...prev, value]));
  };
  const [guideGcdExample, setGuideGcdExample] = useState("13p3p3p3p5l1");
  const storageTypeCounts: Record<string, number> = {
    Cookie: STORAGE_LIBRARY.filter((entry) => entry.type === "Cookie").length,
    localStorage: STORAGE_LIBRARY.filter((entry) => entry.type === "localStorage").length,
    sessionStorage: STORAGE_LIBRARY.filter((entry) => entry.type === "sessionStorage").length,
  };
  const [platformFilter, setPlatformFilter] = useState("");
  const searchTerm = storageSearch.trim().toLowerCase();

  const allPlatforms = useMemo(
    () => [...new Set(STORAGE_LIBRARY.map((entry) => normalizePlatform(entry.platform)))].sort(),
    [],
  );
  const gcsStateWord = (s: string) => (s === "granted" ? "Allowed (1)" : s === "denied" ? "Off (0)" : "Not set yet (-)");
  const plainPairSentence = (pair: { default: string; update: string; effective: string }) => {
    if (pair.update === "granted" && pair.default === "denied") return "off at first, then allowed by the visitor";
    if (pair.update === "granted" && pair.default === "granted") return "allowed from start, confirmed by the visitor";
    if (pair.update === "granted") return "allowed by the visitor";
    if (pair.update === "denied" && pair.default === "granted") return "allowed at first, then turned off";
    if (pair.update === "denied" && pair.default === "denied") return "off from start, confirmed off";
    if (pair.default === "granted") return "allowed from start, never changed";
    if (pair.default === "denied") return "off from start, never changed";
    if (pair.effective === "granted") return "allowed";
    if (pair.effective === "denied") return "off";
    return "not set yet";
  };
  const gcdFriendly = (signal: string) => {
    const names: Record<string, string> = {
      ad_storage: "Ads storage",
      analytics_storage: "Analytics",
      ad_user_data: "Sending data for ads",
      ad_personalization: "Personalised ads",
    };
    return names[signal] ?? signal;
  };
  const gcdStateWord = (state: string) =>
    state === "granted" ? "Allowed" : state === "denied" ? "Off" : "Not set";
  const gcdUpdateWord = (pair: { default: string; update: string }) => {
    if (pair.update === "granted") return pair.default === "granted" ? "Confirmed allowed" : "Allowed";
    if (pair.update === "denied") return pair.default === "granted" ? "Turned off" : "Confirmed off";
    return "No change";
  };
  const gcdResultWord = (pair: { default: string; update: string; effective: string }) => {
    const changed =
      (pair.update === "granted" && pair.default === "denied") ||
      (pair.update === "denied" && pair.default === "granted");
    const base = pair.effective === "granted" ? "Allowed" : pair.effective === "denied" ? "Off" : "Not set yet";
    return changed ? `${base}: changed` : base;
  };
  const guideGcdLetterPair = (char: string) => decodeGcd(`13${char}3${char}3${char}3${char}5l1`)?.types[0];
  const guideGcdScenarios = [
    { id: "default-off", label: "Nothing chosen yet: everything off by default", value: "13p3p3p3p5l1" },
    { id: "allowed-all", label: "Visitor allowed all", value: "13r3r3r3r5l1" },
    { id: "analytics-only", label: "Visitor allowed analytics only", value: "13q3r3q3q5l1" },
    { id: "allowed-from-start", label: "Everything allowed from the start", value: "13t3t3t3t5l1" },
    { id: "ads-off", label: "Visitor turned ads consent off", value: "13u3t3u3u5l1" },
  ];
  const guideGcdDecoded = decodeGcd(guideGcdExample);
  const reset = () => {
    if (window.confirm("Reset Analytics Lab stats and clear the Event Log for this tab?")) {
      clearEvents();
      toast.success("Analytics Lab stats reset");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8" data-testid="insights-page">
      {experimentPlatformOn && (
      <>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-[#0071E3]"><Activity className="size-4" /> Analytics lab</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">See how store events flow.</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6E6E73]">
            Inspect browser-to-platform delivery in the Event Log and preview experiment assignments in this tab.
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
          <li><strong>2.</strong> Configure Statsig with the real <code>hero_cta_v1</code> and <code>free_express_threshold_v1</code> experiments, AB Tasty with real <code>hero_cta_v1</code> only, or turn on Simulated A/B test for any experimentation platform, then visit the store and cart to receive experiment assignments.</li>
          <li><strong>3.</strong> Place a test order to see the purchase event sent from the browser.</li>
        </ol>
        <p className="mt-3 text-xs text-[#6E6E73]">
          Activity below is stored in this tab only. It is a hands-on preview, not aggregated customer data or a statistical significance test.
        </p>
      </section>

      <section id="insights-experiment-results" className="mt-6 scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="experiment-results">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><FlaskConical className="size-5 text-[#0071E3]" /> A/B tests</h2>
        <p className="mt-1 text-sm text-[#6E6E73]">Preview assignments and purchase outcomes recorded in this tab for each demo experiment.</p>
        {heroExperiment.control.exposures + heroExperiment.treatment.exposures + freeExpressExperiment.control.exposures + freeExpressExperiment.treatment.exposures === 0 && (
          <p className="mt-3 rounded-xl bg-[#EAF4FF] p-3 text-sm text-[#424245]" data-testid="experiment-empty-state">
            No assignment recorded in this tab yet. Enable Statsig with real <code>hero_cta_v1</code> and <code>free_express_threshold_v1</code> (<code>control</code>/<code>treatment</code>), AB Tasty with real <code>hero_cta_v1</code> only, or turn on Simulated A/B test in Config for any experimentation platform, then visit the store and cart.
          </p>
        )}
        <div className="mt-5 space-y-6">
          <div data-testid="experiment-hero-cta-card">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="font-semibold">Hero CTA copy</h3>
              <code className="rounded bg-[#F5F5F7] px-1.5 py-0.5 font-mono text-[11px] text-[#424245]">hero_cta_v1</code>
            </div>
            <p className="mt-1 text-sm text-[#6E6E73]">Promo-banner button copy on the store home page.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(["control", "treatment"] as const).map((variant) => {
                const metrics = heroExperiment[variant];
                return (
                  <article key={variant} className="rounded-xl bg-[#F5F5F7] p-4" data-testid={`experiment-variant-${variant}`}>
                    <h4 className="font-medium">{variant === "control" ? "Buy now" : "Discover the product"}</h4>
                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                      <p><strong>{metrics.exposures}</strong> assignment observed</p>
                      <p><strong>{metrics.conversions}</strong> purchase logged</p>
                      <p><strong>{(metrics.conversion_rate * 100).toFixed(1)}%</strong> preview rate</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          <div data-testid="experiment-free-express-card">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="font-semibold">Free Express shipping threshold</h3>
              <code className="rounded bg-[#F5F5F7] px-1.5 py-0.5 font-mono text-[11px] text-[#424245]">free_express_threshold_v1</code>
            </div>
            <p className="mt-1 text-sm text-[#6E6E73]">Treatment waives the Express fee in the cart at a discounted subtotal of {idr(1_000_000)} or more; the server re-checks the threshold on order.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(["control", "treatment"] as const).map((variant) => {
                const metrics = freeExpressExperiment[variant];
                return (
                  <article key={variant} className="rounded-xl bg-[#F5F5F7] p-4" data-testid={`free-express-variant-${variant}`}>
                    <h4 className="font-medium">{variant === "control" ? "Express fee applies" : "Free Express over threshold"}</h4>
                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                      <p><strong>{metrics.exposures}</strong> assignment observed</p>
                      <p><strong>{metrics.purchases}</strong> purchase{metrics.purchases === 1 ? "" : "s"} logged</p>
                      <p><strong>{(metrics.conversion_rate * 100).toFixed(1)}%</strong> preview rate</p>
                      <p><strong>{idr(metrics.avg_order_value)}</strong> avg order value</p>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#86868B]">
              Real AB Tasty resolves <code>hero_cta_v1</code> only in this demo (one campaign ID). Use real Statsig with both experiments, or Simulated A/B test, to preview the cart assignment.
            </p>
          </div>
        </div>
      </section>
      </>
      )}

                        <nav className="sticky top-20 z-30 mb-6 mt-6 sm:mb-8 sm:mt-8" aria-label="Insights sections" data-testid="insights-section-nav">
        <div className="flex items-center gap-1.5 overflow-x-auto rounded-full border border-[#E5E5EA] bg-white/95 p-1.5 shadow-sm backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {experimentPlatformOn && (
            <>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FFF7E6] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.09em] text-[#7A4A00] ring-1 ring-[#F2D492]">Experiment</span>
              <button type="button" onClick={() => scrollToInsightSection("insights-experiment-results")} aria-current={activeInsightSection === "insights-experiment-results" ? "true" : undefined} data-testid="insights-section-nav-experiment-results" className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ${activeInsightSection === "insights-experiment-results" ? "bg-[#1D1D1F] text-white" : "text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"}`}>A/B test</button>
              <span aria-hidden="true" className="mx-1 h-[22px] w-px shrink-0 bg-[#E5E5EA]" />
            </>
          )}
          <span className="shrink-0 whitespace-nowrap rounded-full bg-[#EAF4FF] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.09em] text-[#0058B0] ring-1 ring-[#BFD9F5]">Consent</span>
          {([
            ["insights-regional-regimes", "1", "Regional regimes"],
            ["insights-consent-library", "2", "Consent library"],
            ["insights-cmp-interoperability", "3", "CMP interoperability"],
          ] as const).map(([id, n, label]) => (
            <button key={id} type="button" onClick={() => scrollToInsightSection(id)} aria-current={activeInsightSection === id ? "true" : undefined} data-testid={`insights-section-nav-${id.replace("insights-", "")}`} className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ${activeInsightSection === id ? "bg-[#1D1D1F] text-white" : "text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"}`}><span aria-hidden="true" className="mr-1.5 text-[10px] opacity-60">{n}</span>{label}</button>
          ))}
          <span aria-hidden="true" className="mx-1 h-[22px] w-px shrink-0 bg-[#E5E5EA]" />
          <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E8F6EC] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.09em] text-[#137333] ring-1 ring-[#BFE3CC]">Storage</span>
          <button type="button" onClick={() => scrollToInsightSection("insights-cookie-library")} aria-current={activeInsightSection === "insights-cookie-library" ? "true" : undefined} data-testid="insights-section-nav-cookie-library" className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ${activeInsightSection === "insights-cookie-library" ? "bg-[#1D1D1F] text-white" : "text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"}`}><span aria-hidden="true" className="mr-1.5 text-[10px] opacity-60">4</span>Cookies &amp; storage</button>
        </div>
      </nav>
      <section id="insights-regional-regimes" className="scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:p-6" data-testid="regional-consent-regimes" aria-label="Regional consent regimes">
        <div className="flex items-center gap-2">
          <Globe className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">Regional consent regimes: same visitor, different rules</h2>
        </div>
        <div className="mt-3 space-y-3" data-testid="regional-regimes-intro">
          <p className="text-sm leading-relaxed text-[#6E6E73]">
            Across digital touchpoints, what happens before a visitor answers any consent prompt depends on where
            that visitor is located.{" "}
            <span className="font-semibold text-[#424245]">Three things change by region:</span> whether a banner
            appears at all, whether optional tracking waits for an answer or starts right away, and whether the
            visitor opts out through a footer link instead of responding to a banner.
          </p>
          <ul className="space-y-2.5 text-sm leading-relaxed text-[#6E6E73]">
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-[#0071E3]" />
              <p>
                <span className="font-semibold text-[#1D1D1F]">Berlin:</span> a consent banner is shown first, and
                optional tracking does not run until the visitor responds.
              </p>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-[#0071E3]" />
              <p>
                <span className="font-semibold text-[#1D1D1F]">California:</span> the page loads with analytics
                already running, and the visitor can opt out with a “Do not sell or share my info” link in the footer.
              </p>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-[#0071E3]" />
              <p>
                <span className="font-semibold text-[#1D1D1F]">No banner requirement:</span> no prompt is shown,
                and all purposes run by default.
              </p>
            </li>
          </ul>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs leading-relaxed text-[#86868B]">
            <span>Each card below shows the state before any answer:</span>
            <span aria-hidden="true" className="inline-block h-1.5 w-8 shrink-0 rounded-full bg-[#30D158]" />
            <span>= already on</span>
            <span aria-hidden="true" className="inline-block h-1.5 w-8 shrink-0 rounded-full bg-[#E5E5EA]" />
            <span>= off until the visitor acts</span>
          </p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {REGIONAL_REGIMES.map((r) => (
            <article key={r.id} className="overflow-hidden rounded-xl ring-1 ring-[#E5E5EA]" style={{ background: `linear-gradient(180deg, ${r.flagTint}14 0%, #F5F5F7 58%)` }} data-testid={`regional-regime-${r.id}`}>
              <div aria-hidden="true" className="h-1.5 w-full shadow-[inset_0_-1px_0_rgba(0,0,0,0.08)]" style={{ background: r.flagBar }} />
              <div className="p-4 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="shrink-0 overflow-hidden rounded-[4px] shadow-sm ring-1 ring-black/10"><RegionalFlag id={r.id} /></span>
                    <div>
                      <h3 className="text-sm font-bold leading-tight">{r.region}</h3>
                      <p className="text-[11px] leading-tight text-[#6E6E73]">{r.law}</p>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${REGIME_MODEL_STYLES[r.model]}`}>{r.model}</span>
                </div>
                <div className="mt-3 rounded-lg bg-white p-2.5 ring-1 ring-[#E5E5EA]" aria-label={`Pre-answer defaults in ${r.region}: analytics ${r.purposes.analytics ? "granted" : "denied"}, advertising ${r.purposes.advertising ? "granted" : "denied"}, personalization ${r.purposes.personalization ? "granted" : "denied"}`}>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.entries(r.purposes) as [keyof RegionalRegime["purposes"], boolean][]).map(([purpose, on]) => (
                      <div key={purpose} className="min-w-0">
                        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#E5E5EA]">
                          <div className={`h-full rounded-full ${on ? "bg-[#30D158]" : "bg-transparent"}`} style={{ width: on ? "100%" : "0%" }} />
                        </div>
                        <p className="mt-1 whitespace-nowrap text-[9px] font-semibold uppercase tracking-wide text-[#6E6E73]">
                          {purpose === "advertising" ? "Ads" : purpose === "personalization" ? "Pers." : "Analytics"}
                          <span className={on ? "text-[#248A3D]" : "text-[#86868B]"}> · {on ? "on" : "off"}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="mt-3 min-h-8 text-xs font-bold leading-snug text-[#1D1D1F]">{r.banner}</p>
                <p className="min-h-8 text-xs leading-snug text-[#6E6E73]">{r.teach}</p>
              </div>
            </article>
          ))}
        </div>
        <p className="mt-3 text-xs leading-snug text-[#86868B]">
          Also shaping the map: Japan (APPI) · South Korea (PIPA): each with its own consent and transfer rules.
          Demo simulates EU · California · Global (Event Dock → Consent scenario, top of consent panel).
        </p>
      </section>

                        <section id="insights-consent-library" className="mt-6 scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="consent-library" aria-label="Consent library">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">Consent library: follow consent from the visitor’s choice to the codes on every hit</h2>
        </div>
        <Tabs value={consentTab} onValueChange={changeConsentTab} className="mt-4" data-testid="consent-library-tabs">
          <div className="w-full">
            <TabsList aria-label="Consent library topics" className="flex h-auto w-full flex-col items-stretch gap-1 rounded-[28px] bg-[#1D1D1F] p-1.5 shadow-sm group-data-horizontal/tabs:h-auto sm:flex-row sm:rounded-full">
            <TabsTrigger value="types" data-testid="consent-tab-types" aria-label="1 · Consent types" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-3.5 py-2.5 text-sm leading-snug font-semibold text-white/60 transition hover:text-white data-active:bg-[#0071E3] data-active:text-white sm:w-auto sm:flex-1 sm:justify-center sm:gap-1.5 sm:px-2 sm:py-2 sm:text-[12.5px] sm:leading-tight sm:whitespace-normal lg:gap-1.5 lg:px-2.5 lg:text-[12.5px] lg:whitespace-nowrap">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0058B0] sm:size-[18px]">1</span>
              <span className="min-w-0">Consent types</span>
            </TabsTrigger>
            <TabsTrigger value="scenarios" data-testid="consent-tab-scenarios" aria-label="2 · How hits get codes (Google-specific)" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-3.5 py-2.5 text-sm leading-snug font-semibold text-white/60 transition hover:text-white data-active:bg-[#0071E3] data-active:text-white sm:w-auto sm:flex-1 sm:justify-center sm:gap-1.5 sm:px-2 sm:py-2 sm:text-[12.5px] sm:leading-tight sm:whitespace-normal lg:gap-1.5 lg:px-2.5 lg:text-[12.5px] lg:whitespace-nowrap">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0058B0] sm:size-[18px]">2</span>
              <span className="min-w-0">How hits get codes</span>
            </TabsTrigger>
            <TabsTrigger value="guide" data-testid="consent-tab-guide" aria-label="3 · Read the codes (Google-specific)" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-3.5 py-2.5 text-sm leading-snug font-semibold text-white/60 transition hover:text-white data-active:bg-[#0071E3] data-active:text-white sm:w-auto sm:flex-1 sm:justify-center sm:gap-1.5 sm:px-2 sm:py-2 sm:text-[12.5px] sm:leading-tight sm:whitespace-normal lg:gap-1.5 lg:px-2.5 lg:text-[12.5px] lg:whitespace-nowrap">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0058B0] sm:size-[18px]">3</span>
              <span className="min-w-0">Read the codes</span>
            </TabsTrigger>
            <TabsTrigger value="decode" data-testid="consent-tab-decode" aria-label="4 · Decode (Google-specific)" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-3.5 py-2.5 text-sm leading-snug font-semibold text-white/60 transition hover:text-white data-active:bg-[#0071E3] data-active:text-white sm:w-auto sm:flex-1 sm:justify-center sm:gap-1.5 sm:px-2 sm:py-2 sm:text-[12.5px] sm:leading-tight sm:whitespace-normal lg:gap-1.5 lg:px-2.5 lg:text-[12.5px] lg:whitespace-nowrap">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0058B0] sm:size-[18px]">4</span>
              <span className="min-w-0">Decode</span>
            </TabsTrigger>
            <TabsTrigger value="impact" data-testid="consent-tab-impact" aria-label="5 · Impact (Google-specific)" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-3.5 py-2.5 text-sm leading-snug font-semibold text-white/60 transition hover:text-white data-active:bg-[#0071E3] data-active:text-white sm:w-auto sm:flex-1 sm:justify-center sm:gap-1.5 sm:px-2 sm:py-2 sm:text-[12.5px] sm:leading-tight sm:whitespace-normal lg:gap-1.5 lg:px-2.5 lg:text-[12.5px] lg:whitespace-nowrap">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0058B0] sm:size-[18px]">5</span>
              <span className="min-w-0">Impact</span>
            </TabsTrigger>
            </TabsList>
            <div
              className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#E5E5EA]"
              role="progressbar"
              aria-label="Consent library steps visited"
              aria-valuemin={0}
              aria-valuemax={5}
              aria-valuenow={visitedConsentTabs.length}
              data-testid="consent-library-progress"
            >
              <div
                className="h-full rounded-full bg-[#0071E3] transition-all duration-500"
                style={{ width: `${(visitedConsentTabs.length / 5) * 100}%` }}
              />
            </div>
          </div>

          <TabsContent value="types" className="mt-4">
            <article className="rounded-xl bg-[#F5F5F7] p-4" data-testid="consent-types" aria-label="Consent types">
              <h3 className="text-sm font-bold">Consent types</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">Consent types include:</p>
              <div className="mt-3 overflow-x-auto rounded-xl bg-white ring-1 ring-[#E5E5EA]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" className="sticky left-0 z-20 min-w-44 bg-white">Consent Type</TableHead>
                      <TableHead scope="col" className="min-w-64">Description</TableHead>
                      <TableHead scope="col" className="min-w-80">Impacted platforms</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(() => {
                      const rows = [
                        {
                          signal: "ad_storage",
                          description: "Enables storage, such as cookies (web) or device identifiers (apps), related to advertising.",
                          purpose: "advertising",
                        },
                        {
                          signal: "ad_user_data",
                          description: "Sets consent for sending user data to Google for online advertising purposes.",
                          purpose: "advertising",
                        },
                        {
                          signal: "ad_personalization",
                          description: "Sets consent for personalized advertising.",
                          purpose: "personalization",
                        },
                        {
                          signal: "personalization_storage",
                          description:
                            "Enables storage, such as cookies, related to personalization, for example, product recommendations or personalized content suggestions.",
                          purpose: "personalization",
                        },
                        {
                          signal: "analytics_storage",
                          description:
                            "Enables storage, such as cookies (web) or device identifiers (apps), related to analytics, for example, visit duration.",
                          purpose: "analytics",
                        },
                        {
                          signal: "functionality_storage",
                          description:
                            "Enables storage that supports essential website functionality, for example, language preferences, cart contents, or session state. Always granted; this storage does not require consent.",
                          purpose: "analytics",
                        },
                        {
                          signal: "security_storage",
                          description:
                            "Enables storage related to security, for example, authentication tokens, fraud prevention, or bot detection. Always granted; this storage does not require consent.",
                          purpose: "analytics",
                        },
                      ] as const;
                      // Adjacent rows sharing a purpose share the same impacted-platform icons, so render that cell once with a rowspan over the group.
                      return rows.map((row, i) => {
                        const groupSize = rows.filter((r) => r.purpose === row.purpose).length;
                        const isGroupStart = rows.findIndex((r) => r.purpose === row.purpose) === i;
                        return (
                      <TableRow key={row.signal} data-testid={`consent-type-${row.signal}`}>
                        <TableCell className="sticky left-0 z-10 bg-white align-top font-mono text-xs font-bold whitespace-nowrap">{row.signal}</TableCell>
                        <TableCell className="text-xs whitespace-normal text-[#6E6E73]">{row.description}</TableCell>
                        {isGroupStart && (
                        <TableCell rowSpan={groupSize} className="align-top whitespace-nowrap">
                          <span className="flex flex-wrap items-center gap-1.5" data-testid={`consent-type-platforms-${row.purpose}`}>
                            {PLATFORM_ORDER.filter((p) => PLATFORM_PURPOSES[p].includes(row.purpose)).map((p) => (
                              <span key={p} title={PLATFORM_META[p].label} aria-label={PLATFORM_META[p].label} role="img" className="inline-flex size-5 items-center justify-center">
                                <PlatformIcon platform={p} size={14} />
                              </span>
                            ))}
                          </span>
                        </TableCell>
                        )}
                      </TableRow>
                        );
                      });
                    })()}
                  </TableBody>
                </Table>
              </div>

              <div className="mt-3 rounded-xl bg-white p-3.5 ring-1 ring-[#E5E5EA]" data-testid="consent-types-why">
                <p className="text-xs font-bold text-[#424245]">Why it matters</p>
                <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-[#6E6E73]">
                  <li>
                    <span className="font-bold text-[#424245]">They are what the codes encode.</span> Each digit in{" "}
                    <span className="font-mono">gcs</span> and each pair in <span className="font-mono">gcd</span> is one type&apos;s
                    granted / denied / not-set state. (In <span className="font-mono">gcd</span> pairs the order is ad_storage ·
                    analytics_storage · ad_user_data · ad_personalization.)
                  </li>
                  <li>
                    <span className="font-bold text-[#424245]">Each type gates a different thing, independently</span>: analytics
                    storage, advertising storage, sending user data for ads, personalized advertising, personalization storage,
                    functionality storage, or security storage.
                  </li>
                  <li>
                    <span className="font-bold text-[#424245]">Functionality and security are always granted.</span> These
                    two types support essential site operation (preferences, cart, login, fraud checks) and do not depend on the
                    visitor&apos;s consent choice. <span className="font-mono">personalization_storage</span> follows the
                    personalization choice.
                  </li>
                </ul>
              </div>
            </article>
          </TabsContent>

          <TabsContent value="scenarios" className="mt-4">
            <GoogleSpecificBadge testId="consent-mode-v2-disclaimer" />
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[#6E6E73]" data-testid="consent-google-bridge">
              Every Google hit carries consent codes: <span className="font-mono font-semibold text-[#424245]">gcs</span> is the 30-second
              headline, <span className="font-mono font-semibold text-[#424245]">gcd</span> the full history,{" "}
              <span className="font-mono font-semibold text-[#424245]">gcu</span> a &ldquo;something just changed&rdquo; flag. Five short
              tabs: start with the four consent types, follow how a hit gets its codes, learn to read them, then decode one yourself.
            </p>

<article className="mt-4 rounded-xl bg-[#F5F5F7] p-4" data-testid="consent-workflow" aria-label="How consent codes are produced">
              <h3 className="text-sm font-bold">From banner choice to hit</h3>
              <figure className="mx-auto mt-3 w-full max-w-3xl" data-testid="consent-workflow-illustration">
                <svg
                  viewBox="0 0 860 252"
                  className="h-auto w-full"
                  role="img"
                  aria-labelledby="consent-workflow-illustration-title consent-workflow-illustration-desc"
                >
                  <title id="consent-workflow-illustration-title">Banner click sends a consent update, shown on the next Google hit</title>
                  <desc id="consent-workflow-illustration-desc">
                    A web page shows a privacy banner, starting from the default consent state gcs G100 and gcd 13p3p3p3p5l1:
                    everything off. The visitor clicks Allow all, sending this code:
                    gtag(&apos;consent&apos;, &apos;update&apos;, {"{"} analytics_storage, ad_storage, ad_user_data and ad_personalization all
                    &apos;granted&apos; {"}"}). The next Google hit carries short codes describing the choice, and gcu=1 flags that a choice
                    just changed from off to on.
                  </desc>
                  <g aria-hidden="true">
                    <rect x="16" y="24" width="252" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
                    <circle cx="34" cy="42" r="4" fill="#D6D6DB" />
                    <circle cx="50" cy="42" r="4" fill="#D6D6DB" />
                    <circle cx="66" cy="42" r="4" fill="#D6D6DB" />
                    <rect x="80" y="34" width="130" height="16" rx="8" fill="#F5F5F7" stroke="#E5E5EA" />
                    <rect x="34" y="66" width="140" height="8" rx="4" fill="#E5E5EA" />
                    <rect x="34" y="82" width="180" height="8" rx="4" fill="#E5E5EA" />
                    <text x="34" y="117" fontSize="11" fontWeight="700" fontFamily="monospace" fill="#424245">gcs</text>
                    <rect x="66" y="104" width="68" height="18" rx="9" fill="#F5F5F7" stroke="#E5E5EA" />
                    <text x="100" y="117" textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#424245">G100</text>
                    <text x="34" y="139" fontSize="11" fontWeight="700" fontFamily="monospace" fill="#424245">gcd</text>
                    <rect x="66" y="126" width="150" height="18" rx="9" fill="#F5F5F7" stroke="#E5E5EA" />
                    <text x="141" y="139" textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#424245">13p3p3p3p5l1</text>
                    <rect x="28" y="148" width="228" height="52" rx="8" fill="#EAF4FF" stroke="#BFD9F5" />
                    <text x="38" y="166" fontSize="12" fontWeight="700" fill="#424245">Your privacy choices</text>
                    <rect x="38" y="176" width="80" height="18" rx="9" fill="#0071E3" />
                    <text x="78" y="189" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">Allow all</text>
                    <rect x="126" y="176" width="104" height="18" rx="9" fill="#FFFFFF" stroke="#BFD9F5" />
                    <text x="178" y="189" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0058B0">Analytics only</text>
                    <circle cx="256" cy="148" r="9" fill="#30D158" stroke="#FFFFFF" strokeWidth="2" />
                    <path d="M252 148 l3 3 l5 -6" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <text x="142" y="238" textAnchor="middle" fontSize="11" fill="#86868B">Default: everything off</text>

                    <rect x="304" y="24" width="252" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
                    <text x="320" y="53" fontSize="13" fontWeight="700" fill="#424245">Visitor grants</text>
                    <rect x="375" y="66" width="110" height="22" rx="11" fill="#0071E3" />
                    <text x="430" y="81" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">Allow all</text>
                    <circle cx="471" cy="77" r="10" fill="none" stroke="#0071E3" strokeWidth="1.5" opacity="0.55" />
                    <circle cx="471" cy="77" r="16" fill="none" stroke="#0071E3" strokeWidth="1.5" opacity="0.3" />
                    <path d="M465 66 L465 88 L473 80 L478 90 L483 87 L478 77 L488 77 Z" fill="#424245" stroke="#FFFFFF" strokeWidth="1" strokeLinejoin="round" />
                    <line x1="430" y1="94" x2="430" y2="104" stroke="#86868B" strokeWidth="2" />
                    <polygon points="430,108 424,98 436,98" fill="#86868B" />
                    <rect x="320" y="114" width="220" height="88" rx="8" fill="#1D1D1F" />
                    <text x="330" y="130" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`gtag('consent', 'update', {`}</text>
                    <text x="330" y="143" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  analytics_storage: `}<tspan fill="#7ED492">{`'granted',`}</tspan></text>
                    <text x="330" y="156" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  ad_storage: `}<tspan fill="#7ED492">{`'granted',`}</tspan></text>
                    <text x="330" y="169" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  ad_user_data: `}<tspan fill="#7ED492">{`'granted',`}</tspan></text>
                    <text x="330" y="182" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  ad_personalization: `}<tspan fill="#7ED492">{`'granted'`}</tspan></text>
                    <text x="330" y="195" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`});`}</text>
                    <text x="430" y="238" textAnchor="middle" fontSize="11" fill="#86868B">Click sends this update</text>

                    <rect x="592" y="24" width="252" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
                    <circle cx="616" cy="48" r="5" fill="#0071E3" />
                    <text x="630" y="53" fontSize="13" fontWeight="700" fill="#424245">Next Google hit</text>
                    <text x="616" y="86" fontSize="12" fontWeight="700" fontFamily="monospace" fill="#424245">gcs</text>
                    <rect x="672" y="70" width="64" height="22" rx="11" fill="#F5F5F7" stroke="#E5E5EA" />
                    <text x="704" y="86" textAnchor="middle" fontSize="12" fontFamily="monospace" fill="#424245">G111</text>
                    <text x="616" y="118" fontSize="12" fontWeight="700" fontFamily="monospace" fill="#424245">gcd</text>
                    <rect x="672" y="102" width="156" height="22" rx="11" fill="#F5F5F7" stroke="#E5E5EA" />
                    <text x="750" y="118" textAnchor="middle" fontSize="12" fontFamily="monospace" fill="#424245">13r3r3r3r5l1</text>
                    <text x="616" y="150" fontSize="12" fontWeight="700" fontFamily="monospace" fill="#424245">gcu</text>
                    <rect x="672" y="134" width="36" height="22" rx="11" fill="#F5F5F7" stroke="#E5E5EA" />
                    <text x="690" y="150" textAnchor="middle" fontSize="12" fontFamily="monospace" fill="#424245">1</text>
                    <text x="716" y="150" fontSize="11" fill="#6E6E73">off → on just now</text>
                    <rect x="616" y="170" width="204" height="1" fill="#E5E5EA" />
                    <text x="616" y="190" fontSize="11" fill="#86868B">Read them in tab 3</text>
                    <text x="718" y="238" textAnchor="middle" fontSize="11" fill="#86868B">What the visitor chose, encoded</text>

                    <line x1="274" y1="112" x2="298" y2="112" stroke="#86868B" strokeWidth="2" />
                    <polygon points="298,112 288,106 288,118" fill="#86868B" />
                    <line x1="562" y1="112" x2="586" y2="112" stroke="#86868B" strokeWidth="2" />
                    <polygon points="586,112 576,106 576,118" fill="#86868B" />
                  </g>
                </svg>
                <figcaption className="mt-2 text-xs leading-relaxed text-[#6E6E73]">
                  Consent starts off by default (<span className="font-mono font-semibold">G100</span>: everything off). The visitor
                  grants a choice, a consent update sends it, and the next Google hit carries codes describing it:{" "}
                  <span className="font-mono font-semibold">gcu=1</span> flags a choice that just changed.
                </figcaption>
              </figure>
              <button
                type="button"
                onClick={() => changeConsentTab("guide")}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0058B0] hover:underline"
              >
                Next: read what those codes mean: tab 3 · Read the codes <ArrowRight className="size-3.5" />
              </button>

              </article>
          </TabsContent>

          <TabsContent value="guide" className="mt-4">
            <div className="space-y-4">
              <GoogleSpecificBadge testId="consent-google-badge-guide" />
              <p className="max-w-3xl text-sm leading-relaxed text-[#6E6E73]" data-testid="consent-guide-intro">
                Two codes, two zoom levels. <span className="font-mono font-semibold text-[#424245]">gcs</span> is the quick headline:
                read it from the table. <span className="font-mono font-semibold text-[#424245]">gcd</span> gives the history for all
                four consent types: read the second letter of each pair.
              </p>
              <article className="rounded-xl bg-[#F5F5F7] p-4" data-testid="consent-gcs">
                <h3 className="font-mono text-sm font-bold">gcs: the quick headline</h3>
                <figure className="mx-auto mt-3 w-full max-w-2xl" data-testid="consent-gcs-format-illustration">
                  <svg
                    viewBox="0 0 640 176"
                    className="h-auto w-full"
                    role="img"
                    aria-labelledby="consent-gcs-format-title consent-gcs-format-desc"
                  >
                    <title id="consent-gcs-format-title">How a gcs value is built, using G111 as the example</title>
                    <desc id="consent-gcs-format-desc">
                      G111 is made of four parts: G, then a fixed 1, then the ads storage digit, then the analytics storage digit. For
                      the last two digits, 1 means allowed, 0 means off, and a hyphen means not set yet.
                    </desc>
                    <g aria-hidden="true">
                      <rect x="104" y="28" width="100" height="60" rx="10" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="216" y="28" width="100" height="60" rx="10" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="328" y="28" width="100" height="60" rx="10" fill="#FFFFFF" stroke="#7FB3EC" strokeWidth="1.5" />
                      <rect x="440" y="28" width="100" height="60" rx="10" fill="#FFFFFF" stroke="#7ED492" strokeWidth="1.5" />
                      <text x="154" y="66" textAnchor="middle" fontSize="26" fontWeight="700" fontFamily="monospace" fill="#424245">G</text>
                      <text x="266" y="66" textAnchor="middle" fontSize="26" fontWeight="700" fontFamily="monospace" fill="#424245">1</text>
                      <text x="378" y="66" textAnchor="middle" fontSize="26" fontWeight="700" fontFamily="monospace" fill="#0058B0">1</text>
                      <text x="490" y="66" textAnchor="middle" fontSize="26" fontWeight="700" fontFamily="monospace" fill="#007A33">1</text>
                      <text x="210" y="64" textAnchor="middle" fontSize="16" fill="#86868B">+</text>
                      <text x="322" y="64" textAnchor="middle" fontSize="16" fill="#86868B">+</text>
                      <text x="434" y="64" textAnchor="middle" fontSize="16" fill="#86868B">+</text>
                      <text x="154" y="108" textAnchor="middle" fontSize="11" fill="#6E6E73">Always G</text>
                      <text x="266" y="108" textAnchor="middle" fontSize="11" fill="#6E6E73">Always 1 (fixed)</text>
                      <text x="378" y="108" textAnchor="middle" fontSize="11" fill="#6E6E73">Ads storage</text>
                      <text x="490" y="108" textAnchor="middle" fontSize="11" fill="#6E6E73">Analytics storage</text>
                      <text x="208" y="152" textAnchor="middle" fontSize="12" fill="#6E6E73"><tspan fontWeight="700" fontFamily="monospace" fill="#424245">1</tspan> = allowed</text>
                      <text x="322" y="152" textAnchor="middle" fontSize="12" fill="#6E6E73"><tspan fontWeight="700" fontFamily="monospace" fill="#424245">0</tspan> = off</text>
                      <text x="436" y="152" textAnchor="middle" fontSize="12" fill="#6E6E73"><tspan fontWeight="700" fontFamily="monospace" fill="#424245">-</tspan> = not set yet</text>
                    </g>
                  </svg>
                </figure>
                <div className="mt-3 overflow-x-auto rounded-xl bg-white ring-1 ring-[#E5E5EA]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col" className="min-w-28">gcs value</TableHead>
                        <TableHead scope="col" className="min-w-40">Ads storage</TableHead>
                        <TableHead scope="col" className="min-w-40">Analytics storage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {GCS_EXAMPLES.map((row) => {
                        const d = decodeGcs(row.value);
                        return (
                          <TableRow key={row.value} data-testid={`guide-gcs-row-${row.value}`}>
                            <TableCell className="font-mono text-xs font-bold whitespace-nowrap">{row.value}</TableCell>
                            <TableCell className="text-xs whitespace-nowrap text-[#6E6E73]">{d ? gcsStateWord(d.adStorage.state) : ""}</TableCell>
                            <TableCell className="text-xs whitespace-nowrap text-[#6E6E73]">{d ? gcsStateWord(d.analyticsStorage.state) : ""}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </article>

<article className="rounded-xl bg-[#F5F5F7] p-4" data-testid="consent-gcd">
                <h3 className="font-mono text-sm font-bold">gcd: the full story, type by type</h3>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#6E6E73]">
                  <span className="font-mono font-semibold text-[#424245]">gcd</span> asks the same question four times, once per
                  consent type: <strong>What was the starting state, and did the visitor change it?</strong> The answer is in the{" "}
                  <strong>second letter of each pair</strong>.
                </p>

                <figure className="mx-auto mt-3 w-full max-w-2xl" data-testid="consent-gcd-format-illustration">
                  <svg
                    viewBox="0 0 640 126"
                    className="h-auto w-full"
                    role="img"
                    aria-labelledby="consent-gcd-format-title consent-gcd-format-desc"
                  >
                    <title id="consent-gcd-format-title">How a gcd value is built, using 13r3r3r3r5l1 as the example</title>
                    <desc id="consent-gcd-format-desc">
                      The value 13r3r3r3r5l1 has a first character, then four pairs, then three trailing characters. Each pair belongs
                      to one consent type, in order: ads storage, analytics storage, ad user data, ad personalization. Read the
                      second letter of each pair: r r r r.
                    </desc>
                    <g aria-hidden="true">
                      <rect x="52" y="20" width="50" height="48" rx="9" fill="#F5F5F7" stroke="#D6D6DB" />
                      <rect x="114" y="20" width="84" height="48" rx="9" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="210" y="20" width="84" height="48" rx="9" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="306" y="20" width="84" height="48" rx="9" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="402" y="20" width="84" height="48" rx="9" fill="#FFFFFF" stroke="#D6D6DB" />
                      <rect x="498" y="20" width="92" height="48" rx="9" fill="#F5F5F7" stroke="#D6D6DB" />
                      <text x="77" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">1</text>
                      <text x="139" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">3</text>
                      <text x="165" y="52" textAnchor="middle" fontSize="20" fontWeight="700" fontFamily="monospace" fill="#0058B0">r</text>
                      <text x="235" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">3</text>
                      <text x="261" y="52" textAnchor="middle" fontSize="20" fontWeight="700" fontFamily="monospace" fill="#0058B0">r</text>
                      <text x="331" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">3</text>
                      <text x="357" y="52" textAnchor="middle" fontSize="20" fontWeight="700" fontFamily="monospace" fill="#0058B0">r</text>
                      <text x="427" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">3</text>
                      <text x="453" y="52" textAnchor="middle" fontSize="20" fontWeight="700" fontFamily="monospace" fill="#0058B0">r</text>
                      <text x="544" y="52" textAnchor="middle" fontSize="20" fontFamily="monospace" fill="#86868B">5l1</text>
                      <text x="77" y="86" textAnchor="middle" fontSize="10" fill="#86868B">First character</text>
                      <text x="156" y="86" textAnchor="middle" fontSize="11" fill="#6E6E73">Ads storage</text>
                      <text x="252" y="86" textAnchor="middle" fontSize="11" fill="#6E6E73">Analytics</text>
                      <text x="348" y="86" textAnchor="middle" fontSize="11" fill="#6E6E73">Ad user data</text>
                      <text x="444" y="86" textAnchor="middle" fontSize="11" fill="#6E6E73">Personalised ads</text>
                      <text x="544" y="86" textAnchor="middle" fontSize="10" fill="#86868B">Last 3 characters</text>
                      <text x="320" y="112" textAnchor="middle" fontSize="11" fill="#6E6E73">Pairs are always in this order. Letters shown: <tspan fontWeight="700" fontFamily="monospace" fill="#0058B0">r r r r</tspan></text>
                    </g>
                  </svg>
                  <figcaption className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                    The first character and the last three characters do not describe a single consent type. Each pair belongs to one
                    consent type, always in the same order.{" "}
                    <span className="font-mono font-semibold">13r3r3r3r5l1</span> reads as{" "}
                    <span className="font-mono font-semibold text-[#0058B0]">r</span>{" "}
                    <span className="font-mono font-semibold text-[#0058B0]">r</span>{" "}
                    <span className="font-mono font-semibold text-[#0058B0]">r</span>{" "}
                    <span className="font-mono font-semibold text-[#0058B0]">r</span>: the same history for all four types.
                  </figcaption>
                </figure>

                <p className="mt-4 text-xs font-bold text-[#424245]">Second-letter meanings</p>
                <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                  Each letter combines the starting state and any visitor update into one result.
                </p>
                <div className="mt-2 overflow-x-auto rounded-xl bg-white ring-1 ring-[#E5E5EA]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col" className="min-w-28">Second letter</TableHead>
                        <TableHead scope="col" className="min-w-36">Starting state</TableHead>
                        <TableHead scope="col" className="min-w-40">Visitor update</TableHead>
                        <TableHead scope="col" className="min-w-40">Result now</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {GCD_STATE_LETTERS.map((row) => {
                        const pair = guideGcdLetterPair(row.char);
                        return (
                          <TableRow key={row.char} data-testid={`guide-gcd-letter-${row.char}`}>
                            <TableCell className="font-mono text-sm font-bold whitespace-nowrap text-[#0058B0]">{row.char}</TableCell>
                            <TableCell className="text-xs whitespace-nowrap text-[#6E6E73]">{pair ? gcdStateWord(pair.default) : ""}</TableCell>
                            <TableCell className="text-xs whitespace-nowrap text-[#6E6E73]">{pair ? gcdUpdateWord(pair) : ""}</TableCell>
                            <TableCell className="text-xs font-semibold whitespace-nowrap text-[#424245]">{pair ? gcdResultWord(pair) : ""}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <p className="mt-4 text-xs font-bold text-[#424245]">Read a full code</p>
                <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">Choose a scenario. The four pairs are read using the table above.</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Choose a gcd scenario to read">
                  {guideGcdScenarios.map((scenario) => (
                    <button
                      key={scenario.id}
                      type="button"
                      data-testid={`guide-gcd-scenario-${scenario.id}`}
                      aria-pressed={guideGcdExample === scenario.value}
                      onClick={() => setGuideGcdExample(scenario.value)}
                      className={
                        guideGcdExample === scenario.value
                          ? "rounded-full bg-[#0071E3] px-2.5 py-1 text-[11px] font-bold text-white"
                          : "rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] ring-1 ring-[#E5E5EA] transition hover:ring-[#BFD9F5]"
                      }
                    >
                      {scenario.label}
                    </button>
                  ))}
                </div>

                {guideGcdDecoded && (
                  <>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5" data-testid="guide-gcd-example-code" aria-live="polite">
                      <span className="rounded-lg bg-white px-2 py-1.5 font-mono text-sm text-[#86868B] ring-1 ring-[#E5E5EA]">{guideGcdDecoded.prefixChar}</span>
                      {guideGcdDecoded.types.map((pair) => (
                        <span key={pair.signal} className="rounded-lg bg-white px-2 py-1.5 font-mono text-sm ring-1 ring-[#E5E5EA]">
                          <span className="text-[#86868B]">{pair.pair[0]}</span>
                          <span className="font-bold text-[#0058B0]">{pair.pair[1]}</span>
                        </span>
                      ))}
                      <span className="rounded-lg bg-white px-2 py-1.5 font-mono text-sm text-[#86868B] ring-1 ring-[#E5E5EA]">{guideGcdDecoded.raw.slice(9)}</span>
                      <span className="w-full text-center text-[11px] text-[#86868B]">Second letters highlighted. Pairs in order: Ads storage · Analytics · Ad user data · Personalised ads.</span>
                    </div>
                    <div className="mt-2 overflow-x-auto rounded-xl bg-white ring-1 ring-[#E5E5EA]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead scope="col" className="min-w-44">Consent type</TableHead>
                            <TableHead scope="col" className="min-w-20">Pair</TableHead>
                            <TableHead scope="col" className="min-w-64">What happened</TableHead>
                            <TableHead scope="col" className="min-w-32">Result now</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {guideGcdDecoded.types.map((pair) => (
                            <TableRow key={pair.signal} data-testid={`guide-gcd-row-${pair.signal}`}>
                              <TableCell className="text-xs whitespace-nowrap">
                                <span className="font-semibold text-[#424245]">{gcdFriendly(pair.signal)}</span>{" "}
                                <span className="font-mono text-[10px] text-[#86868B]">{pair.signal}</span>
                              </TableCell>
                              <TableCell className="font-mono text-xs whitespace-nowrap">
                                <span className="text-[#86868B]">{pair.pair[0]}</span>
                                <span className="font-bold text-[#0058B0]">{pair.pair[1]}</span>
                              </TableCell>
                              <TableCell className="text-xs whitespace-normal text-[#6E6E73]">{plainPairSentence(pair)}</TableCell>
                              <TableCell className="whitespace-nowrap">
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap uppercase ${pair.effective === "granted" ? "bg-emerald-100 text-emerald-800" : pair.effective === "denied" ? "bg-red-100 text-red-800" : "bg-gray-200 text-gray-700"}`}>{pair.effective === "granted" ? "Allowed" : pair.effective === "denied" ? "Off" : "Not set yet"}</span>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </article>

              <button
                type="button"
                data-testid="consent-guide-next"
                onClick={() => changeConsentTab("decode")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0058B0] hover:underline"
              >
                Next: try decoding one yourself: tab 4 · Decode <ArrowRight className="size-3.5" />
              </button>
            </div>
          </TabsContent>

<TabsContent value="decode" className="mt-4">
            <article className="rounded-2xl border-2 border-[#0071E3] bg-[#EAF4FF] p-4 sm:p-5" data-testid="consent-decoder">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#004A8F]">Decode any gcs or gcd</h3>
                <span className="rounded-full bg-[#0071E3] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">Interactive</span>
                <GoogleSpecificBadge testId="consent-google-badge-decode" />
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#33506E]">
                You have seen how hits get their codes (tab 2) and how to read them (tab 3): now try it. Paste a{" "}
                <span className="font-mono font-semibold">gcs</span> or <span className="font-mono font-semibold">gcd</span> value,
                or a full collect URL from DevTools → Network (it finds <span className="font-mono font-semibold">gcs=</span>/
                <span className="font-mono font-semibold">gcd=</span> for you): or tap an example:
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {DECODER_EXAMPLES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-testid={`consent-example-${value}`}
                    onClick={() => setConsentParamInput(value)}
                    className="rounded-full bg-white px-2.5 py-1 font-mono text-[11px] font-medium break-all text-[#0058B0] ring-1 ring-[#BFD9F5] transition hover:bg-[#DCEEFF]"
                  >
                    {value}
                  </button>
                ))}
              </div>
              <label htmlFor="consent-decoder-input" className="sr-only">gcs or gcd value to decode</label>
              <Input
                id="consent-decoder-input"
                data-testid="consent-decoder-input"
                value={consentParamInput}
                onChange={(e) => setConsentParamInput(e.target.value)}
                placeholder="Paste G111, 13p3p3p3p5l1, or a full collect URL…"
                className="mt-3 h-11 border-[#BFD9F5] bg-white font-mono text-sm shadow-sm"
                autoComplete="off"
                spellCheck={false}
              />
              <div className="mt-3 rounded-xl bg-white/80 p-3 ring-1 ring-[#BFD9F5]" data-testid="consent-decoder-result" aria-live="polite">
                {consentParamInput.trim() === "" ? (
                  <p className="text-xs text-[#9A6B00]">Pick an example above or paste a value to see its breakdown here.</p>
                ) : decodedConsentParam.kind === "error" ? (
                  <p className="text-xs font-medium text-[#D32F2F]" data-testid="consent-decoder-error">{decodedConsentParam.message}</p>
                ) : decodedConsentParam.kind === "gcs" ? (
                  <div className="space-y-1.5 text-xs leading-relaxed text-[#6E6E73]">
                    <p>
                      <span className="font-mono font-semibold text-[#424245]">{decodedConsentParam.raw}</span>: version char{" "}
                      <span className="font-mono">{decodedConsentParam.versionChar}</span> (gtag.js sends{" "}
                      <span className="font-mono">1</span>), then:
                    </p>
                    {[decodedConsentParam.adStorage, decodedConsentParam.analyticsStorage].map((digit) => (
                      <p key={digit.meaning} data-testid={`consent-decoder-gcs-${digit.state}`}>
                        <span className={`mr-1.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${digit.state === "granted" ? "bg-emerald-100 text-emerald-800" : digit.state === "denied" ? "bg-red-100 text-red-800" : "bg-gray-200 text-gray-700"}`}>{digit.char}</span>
                        {digit.meaning}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-[#6E6E73]">
                      <span className="font-mono font-semibold text-[#424245]">{decodedConsentParam.raw}</span>: prefix{" "}
                      <span className="font-mono">{decodedConsentParam.prefixChar}</span>, four type pairs, trailer{" "}
                      <span className="font-mono">
                        {decodedConsentParam.trailer.flagsChar}
                        {decodedConsentParam.trailer.containerDefaultsChar}
                        {decodedConsentParam.trailer.containerFlagsChar}
                      </span>.
                    </p>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead scope="col">Consent type</TableHead>
                            <TableHead scope="col">Pair</TableHead>
                            <TableHead scope="col">What happened</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {decodedConsentParam.types.map((t) => (
                            <TableRow key={t.signal} data-testid={`consent-decoder-type-${t.signal}`}>
                              <TableCell className="font-mono text-xs font-semibold whitespace-nowrap">{t.signal}</TableCell>
                              <TableCell className="font-mono text-xs whitespace-nowrap">{t.pair}</TableCell>
                              <TableCell className="min-w-56 text-xs whitespace-normal text-[#6E6E73]">
                                <span className="font-semibold text-[#424245]">{t.summary}</span>
                                <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${t.effective === "granted" ? "bg-emerald-100 text-emerald-800" : t.effective === "denied" ? "bg-red-100 text-red-800" : "bg-gray-200 text-gray-700"}`}>{t.effective}</span>
                                <span className="block">
                                  default {t.default} · update {t.update} · declare {t.declare}
                                </span>
                                <span className="block">
                                  char 1 <span className="font-mono">{t.delegatedChar}</span> = {t.delegatedLabel}, implicit {t.implicit}
                                </span>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <p className="text-xs leading-relaxed text-[#6E6E73]">
                      Trailer: GPC {decodedConsentParam.trailer.gpc ? "present" : "absent"} · consent default{" "}
                      {decodedConsentParam.trailer.consentDefaultActive ? "active" : "never set"} · allow_ad_personalization_signals{" "}
                      {decodedConsentParam.trailer.allowAdPersonalizationSignals} · container defaults ad_storage{" "}
                      {decodedConsentParam.trailer.containerDefaults.ad_storage}, analytics_storage{" "}
                      {decodedConsentParam.trailer.containerDefaults.analytics_storage}, ad_user_data{" "}
                      {decodedConsentParam.trailer.containerDefaults.ad_user_data}, ad_personalization{" "}
                      {decodedConsentParam.trailer.containerAdPersonalization}
                      {decodedConsentParam.trailer.usedContainerScopedDefaults ? " (container-scoped defaults in use)" : ""}.
                    </p>
                  </div>
                )}
              </div>
            </article>
          </TabsContent>

          <TabsContent value="impact" className="mt-4">
            <article className="rounded-xl bg-[#F5F5F7] p-4" data-testid="consent-impact" aria-label="What consent changes for measurement and advertising results">
              <GoogleSpecificBadge testId="consent-google-badge-impact" />
              <h3 className="mt-2 text-sm font-bold">What consent changes downstream</h3>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#6E6E73]">
                Consent decides how precisely results can be measured. <strong className="text-[#424245]">Allowed</strong> means the same
                visitor can be recognised across pages and visits, so reports are based on observed activity.{" "}
                <strong className="text-[#424245]">Denied</strong> means no stable visitor record is stored, so Google estimates totals
                from anonymous activity instead. The figures are still reported, but they are approximate rather than exact counts.
              </p>

              <div className="mt-3 grid gap-2 md:grid-cols-3" data-testid="consent-impact-metrics">
                <div className="rounded-xl bg-white p-3 ring-1 ring-[#E5E5EA]">
                  <p className="text-xs font-bold text-[#424245]">Counting visitors</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                    Users, sessions, returning visitors, and steps in a purchase funnel.
                  </p>
                </div>
                <div className="rounded-xl bg-white p-3 ring-1 ring-[#E5E5EA]">
                  <p className="text-xs font-bold text-[#424245]">Crediting advertising</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                    Conversions credited to a campaign, and return on ad spend / cost per sale.
                  </p>
                </div>
                <div className="rounded-xl bg-white p-3 ring-1 ring-[#E5E5EA]">
                  <p className="text-xs font-bold text-[#424245]">Building audiences</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                    Visitors available for personalised ads and remarketing lists.
                  </p>
                </div>
              </div>

              <div className="mt-3 overflow-x-auto rounded-xl bg-white ring-1 ring-[#E5E5EA]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" className="min-w-44">Consent type</TableHead>
                      <TableHead scope="col" className="min-w-56">If allowed</TableHead>
                      <TableHead scope="col" className="min-w-56">If denied</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow data-testid="consent-impact-analytics_storage">
                      <TableCell className="align-top">
                        <span className="text-xs font-bold whitespace-nowrap text-[#424245]">Analytics</span>
                        <span className="mt-0.5 block font-mono text-[11px] text-[#86868B]">analytics_storage · visitor ID</span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-emerald-700">Visitors can be counted.</span> A stable visitor ID joins
                        page views into users and sessions, including return visits. Funnels and repeat-visitor figures are based on
                        observed visits.
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-red-700">Visitor counts become estimates.</span> Without a stable ID, page
                        views cannot be joined into one user or session. User and session totals are undercounted or modelled, and
                        funnel steps appear disconnected.
                      </TableCell>
                    </TableRow>
                    <TableRow data-testid="consent-impact-ad_storage">
                      <TableCell className="align-top">
                        <span className="text-xs font-bold whitespace-nowrap text-[#424245]">Ads storage</span>
                        <span className="mt-0.5 block font-mono text-[11px] text-[#86868B]">ad_storage · ad click ID</span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-emerald-700">Sales can be credited to an ad.</span> The ad click ID is
                        stored, so a later sale can be matched to the click that led to it. Conversion, return on ad spend, and cost
                        per sale figures are based on matched activity.
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-red-700">Sales cannot be matched to the exact click.</span> No click ID
                        is stored and ads are served without personalisation. Google models conversions instead, so campaign results
                        are estimates and budget decisions are less certain.
                      </TableCell>
                    </TableRow>
                    <TableRow data-testid="consent-impact-ad_user_data">
                      <TableCell className="align-top">
                        <span className="text-xs font-bold whitespace-nowrap text-[#424245]">Sending data for ads</span>
                        <span className="mt-0.5 block font-mono text-[11px] text-[#86868B]">ad_user_data · hashed contact details</span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-emerald-700">More sales can be matched to people.</span> Hashed email or
                        phone details can help match a sale to an ad user, including across devices, when cookies are unavailable.
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-red-700">Fewer sales can be matched.</span> Contact details are not sent
                        for advertising. Matching relies on models, so reported conversions can be lower and less complete.
                      </TableCell>
                    </TableRow>
                    <TableRow data-testid="consent-impact-ad_personalization">
                      <TableCell className="align-top">
                        <span className="text-xs font-bold whitespace-nowrap text-[#424245]">Personalised ads</span>
                        <span className="mt-0.5 block font-mono text-[11px] text-[#86868B]">ad_personalization · audiences</span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-emerald-700">Visitors can join audiences.</span> Activity such as viewing
                        a product or abandoning a cart can build remarketing audiences for personalised ads.
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal text-[#6E6E73]">
                        <span className="font-semibold text-red-700">Visitors are left out of audiences.</span> The visit cannot be
                        used for personalised ads or remarketing, so audience lists stay smaller.
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              <ul className="mt-3 space-y-1.5 rounded-xl bg-white p-3.5 text-xs leading-relaxed text-[#6E6E73] ring-1 ring-[#E5E5EA]" data-testid="consent-impact-notes">
                <li>
                  <span className="font-bold text-[#424245]">Denied does not mean invisible.</span> Anonymous activity (page, event,
                  and approximate timing) can still be used for aggregate estimates. Totals continue to move, but they are modelled
                  figures, not exact counts of individual visitors.
                </li>
                <li>
                  <span className="font-bold text-[#424245]">Sending an ID does not override consent.</span> Sending a user ID or
                  hashed email does not by itself store a visitor record. Whether that ID can be kept and linked still depends on
                  Analytics consent for measurement, or Sending-data-for-ads consent for advertising.
                </li>
                <li>
                  <span className="font-bold text-[#424245]">A change applies from that moment on.</span> Anonymous activity recorded
                  before a visitor allows consent does not become a known visitor afterwards. Only later activity is linked. Turning
                  consent off stops future use; cookies already set must be deleted separately by the site or consent banner.
                </li>
              </ul>
            </article>
          </TabsContent>
        </Tabs>
      </section>

      <section id="insights-server-side" className="mt-6 scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="server-side-measurement" aria-label="Server-side measurement">
        <div className="flex items-center gap-2">
          <Database className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">Server-side measurement</h2>
        </div>
        <div className="mt-1 max-w-3xl space-y-2 text-sm leading-relaxed text-[#6E6E73]">
          <p>
            Browser mode loads a vendor tag via SDK; the tag sends events itself. In{" "}
            <strong className="text-[#424245]">Server mode</strong> no tag loads: the browser relays each event to the shop server, which
            sends it to the vendor API (Meta Conversions API, TikTok Events API, GA4 Measurement Protocol, Mixpanel Track API). One delivery per platform.
          </p>
          <p>
            <strong className="text-[#424245]">Why teams switch.</strong> Server sends can&apos;t be blocked by ad blockers, aren&apos;t lost
            if the tab closes mid-purchase, and survive browser storage limits. The server knows the order&apos;s real total and hashes contact
            details before sending. The call is real: a dummy token is rejected (HTTP 400/401), like a fake pixel ID. Nothing is faked as sent.
          </p>
          <p>
            <strong className="text-[#424245]">What is lost.</strong> SDK cookies (_fbp, _ga, _ttp), autocapture, session replay. Matching
            falls back to click IDs and hashed contact data, so it is weaker. Consent is checked in the browser, then again on the server.
            Production setups often run both channels and dedupe by event ID; this demo keeps them separate.
          </p>
          <p>
            <strong className="text-[#424245]">An ack is not ingestion.</strong> GA4&apos;s Measurement Protocol always answers
            204 — even a wrong or revoked api_secret records as &ldquo;sent&rdquo; and drops silently — and Mixpanel Track answers
            200/&ldquo;1&rdquo; to any token while discarding dummy-token events server-side. Read &ldquo;Via server&rdquo; as
            &ldquo;the vendor accepted the call&rdquo;; proof a hit landed lives in GA4 DebugView/Realtime, Meta/TikTok Test
            Events, or the platform&apos;s live stream.
          </p>
        </div>
        <ServerEventsSummary />
      </section>

      <section id="insights-cmp-interoperability" className="mt-6 scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="cmp-interoperability" aria-label="CMP interoperability">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">CMP interoperability: how a consent banner talks to your tags</h2>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-[#6E6E73]">
          Most websites use a Consent Management Platform (CMP) to collect and store consent choices, instead of
          building their own banner. Common CMPs include OneTrust, Cookiebot, and Usercentrics. Once a CMP is
          installed, every tag on the page must follow the choice recorded by the CMP. IAB TCF v2.2 defines how
          that choice is published: the CMP makes the visitor’s purpose choices available on the page, and Google
          tags read them and convert them into Consent Mode signals. The illustration below shows this flow in
          four steps, followed by the six TCF purposes this demo uses.
        </p>
        <figure className="mx-auto mt-4 w-full max-w-4xl" data-testid="cmp-flow-illustration">
          <svg
            viewBox="0 0 860 264"
            className="h-auto w-full"
            role="img"
            aria-labelledby="cmp-flow-title cmp-flow-desc"
          >
            <title id="cmp-flow-title">How a CMP choice flows: visitor answers, CMP captures and broadcasts it, Google Consent Mode translates it</title>
            <desc id="cmp-flow-desc">
              Four steps. One: the visitor answers purpose toggles in a CMP banner. Two: the CMP captures the signal,
              stamping it useractioncomplete and encoding purposes into a TC string. Three: the CMP broadcasts the
              value on the page via window.__tcfapi and the TC string. Four: Google Consent Mode translates the
              mapped purposes into a gtag consent update, so Google hits carry the choice.
            </desc>
            <g aria-hidden="true">
              <rect x="8" y="24" width="168" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
              <text x="24" y="50" fontSize="12.5" fontWeight="700" fill="#424245">1 · Visitor answers</text>
              <rect x="24" y="62" width="136" height="56" rx="8" fill="#EAF4FF" stroke="#BFD9F5" />
              <text x="34" y="80" fontSize="10" fontWeight="700" fill="#424245">Your privacy choices</text>
              <rect x="34" y="88" width="56" height="18" rx="9" fill="#0071E3" />
              <text x="62" y="101" textAnchor="middle" fontSize="9" fontWeight="700" fill="#FFFFFF">Allow all</text>
              <rect x="96" y="88" width="52" height="18" rx="9" fill="#FFFFFF" stroke="#BFD9F5" />
              <text x="122" y="101" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0058B0">Reject</text>
              <text x="34" y="142" fontSize="10.5" fill="#424245">Measurement</text>
              <text x="160" y="142" fontSize="11" fontWeight="700" fill="#248A3D">✓</text>
              <text x="34" y="162" fontSize="10.5" fill="#424245">Ads</text>
              <text x="160" y="162" fontSize="11" fontWeight="700" fill="#248A3D">✓</text>
              <text x="34" y="182" fontSize="10.5" fill="#424245">Personalization</text>
              <text x="160" y="182" fontSize="11" fontWeight="700" fill="#D64541">✕</text>
              <text x="92" y="240" textAnchor="middle" fontSize="11" fill="#86868B">…in the CMP banner</text>

              <rect x="200" y="24" width="168" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
              <text x="216" y="50" fontSize="12.5" fontWeight="700" fill="#424245">2 · CMP captures</text>
              <rect x="216" y="62" width="136" height="104" rx="8" fill="#1D1D1F" />
              <text x="226" y="84" fontSize="9" fontFamily="monospace" fill="#F5F5F7">{`eventStatus:`}</text>
              <text x="226" y="98" fontSize="9" fontFamily="monospace" fill="#7ED492">{`'useractioncomplete'`}</text>
              <text x="226" y="118" fontSize="9" fontFamily="monospace" fill="#F5F5F7">{`purpose.consents:`}</text>
              <text x="226" y="132" fontSize="9" fontFamily="monospace" fill="#F5F5F7">{` 1:`}<tspan fill="#7ED492">{`true`}</tspan><tspan fill="#F5F5F7">{` 2:`}</tspan><tspan fill="#7ED492">{`true`}</tspan></text>
              <text x="226" y="146" fontSize="9" fontFamily="monospace" fill="#F5F5F7">{` 3:`}<tspan fill="#FF8A80">{`false`}</tspan><tspan fill="#F5F5F7">{` 4:`}</tspan><tspan fill="#FF8A80">{`false`}</tspan></text>
              <text x="226" y="160" fontSize="9" fontFamily="monospace" fill="#F5F5F7">{` 7:`}<tspan fill="#7ED492">{`true`}</tspan><tspan fill="#F5F5F7">{` 9:`}</tspan><tspan fill="#7ED492">{`true`}</tspan></text>
              <rect x="216" y="176" width="136" height="20" rx="10" fill="#FFF7E6" stroke="#F2D492" />
              <text x="284" y="190" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#7A4A00">stamped + kept as proof</text>
              <text x="284" y="240" textAnchor="middle" fontSize="11" fill="#86868B">the choice, on record</text>

              <rect x="392" y="24" width="168" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
              <text x="408" y="50" fontSize="12.5" fontWeight="700" fill="#424245">3 · CMP broadcasts</text>
              <circle cx="476" cy="88" r="4" fill="#0071E3" />
              <circle cx="476" cy="88" r="11" fill="none" stroke="#0071E3" strokeWidth="1.5" opacity="0.55" />
              <circle cx="476" cy="88" r="18" fill="none" stroke="#0071E3" strokeWidth="1.5" opacity="0.3" />
              <text x="498" y="92" fontSize="9.5" fill="#6E6E73">any tag can ask</text>
              <rect x="408" y="116" width="136" height="22" rx="11" fill="#1D1D1F" />
              <text x="476" y="131" textAnchor="middle" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{"__tcfapi('getTCData')"}</text>
              <rect x="408" y="146" width="136" height="22" rx="11" fill="#F5F5F7" stroke="#E5E5EA" />
              <text x="476" y="161" textAnchor="middle" fontSize="9.5" fontFamily="monospace" fill="#424245">TC string: CQLx…YAAA</text>
              <text x="476" y="192" textAnchor="middle" fontSize="10" fill="#6E6E73">one source of truth</text>
              <text x="476" y="240" textAnchor="middle" fontSize="11" fill="#86868B">published on the page</text>

              <rect x="584" y="24" width="268" height="192" rx="12" fill="#FFFFFF" stroke="#D6D6DB" />
              <text x="600" y="50" fontSize="12.5" fontWeight="700" fill="#424245">4 · Google translates</text>
              <rect x="600" y="62" width="236" height="104" rx="8" fill="#1D1D1F" />
              <text x="612" y="84" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`gtag('consent', 'update', {`}</text>
              <text x="612" y="104" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  analytics_storage: `}<tspan fill="#7ED492">{`'granted'`}</tspan><tspan fill="#F5F5F7">{`,`}</tspan></text>
              <text x="612" y="124" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  ad_storage: `}<tspan fill="#7ED492">{`'granted'`}</tspan><tspan fill="#F5F5F7">{`,`}</tspan></text>
              <text x="612" y="144" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`  ad_personalization: `}<tspan fill="#FF8A80">{`'denied'`}</tspan></text>
              <text x="612" y="164" fontSize="9.5" fontFamily="monospace" fill="#F5F5F7">{`});`}</text>
              <text x="718" y="240" textAnchor="middle" fontSize="11" fill="#86868B">9 → analytics · 1+2+7 → ads · 3+4 ✕ → off</text>

              <line x1="180" y1="120" x2="194" y2="120" stroke="#86868B" strokeWidth="2" />
              <polygon points="198,120 188,114 188,126" fill="#86868B" />
              <line x1="372" y1="120" x2="386" y2="120" stroke="#86868B" strokeWidth="2" />
              <polygon points="390,120 380,114 380,126" fill="#86868B" />
              <line x1="564" y1="120" x2="578" y2="120" stroke="#86868B" strokeWidth="2" />
              <polygon points="582,120 572,114 572,126" fill="#86868B" />
            </g>
          </svg>
          <figcaption className="mt-2 text-xs leading-relaxed text-[#6E6E73]">
            One answer, four stops: the visitor decides in the CMP banner, the CMP captures and stamps that signal,
            broadcasts it on the page for any tag to read, and Google Consent Mode translates the mapped purposes:
            so the codes on later Google hits tell the same story.
          </figcaption>
        </figure>
        <article className="mt-4 rounded-xl bg-[#F5F5F7] p-4 ring-1 ring-[#E5E5EA]" data-testid="cmp-consents-table">
          <h3 className="text-sm font-bold">Reading the <span className="font-mono">consents</span> object</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
            The CMP publishes one true/false per TCF purpose: <span className="font-mono font-semibold text-[#424245]">true</span> means
            the visitor allowed that purpose, <span className="font-mono font-semibold text-[#424245]">false</span> (or missing) means they
            did not. These are the six purposes this demo uses:
          </p>
          <div className="mt-3 overflow-x-auto rounded-lg bg-white ring-1 ring-[#E5E5EA]">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E5EA] text-[#6E6E73]">
                  <th className="px-3 py-2 font-semibold">Purpose</th>
                  <th className="px-3 py-2 font-semibold">What it covers</th>
                  <th className="px-3 py-2 font-semibold">Counts toward (this demo)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["1", "Store or access information on a device", "Saving or reading cookies and local storage on the visitor’s device.", "Advertising*"],
                  ["2", "Select basic ads", "Choosing which ad to show from the page context: not from a profile of the person.", "Advertising*"],
                  ["3", "Create profiles for personalized ads", "Building a profile of the visitor’s interests from browsing behaviour.", "Personalization†"],
                  ["4", "Select personalized ads", "Choosing ads matched to that profile.", "Personalization†"],
                  ["7", "Measure advertising performance", "Counting ad views and clicks so advertisers can tell whether ads worked.", "Advertising*"],
                  ["9", "Understand audiences through statistics", "Aggregated audience measurement: how many people came and what content performed.", "Analytics"],
                ].map(([num, label, covers, toward]) => (
                  <tr key={num} className="border-b border-[#E5E5EA] last:border-b-0 align-top">
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="font-mono font-bold text-[#1D1D1F]">{num}</span>{" "}
                      <span className="font-semibold text-[#424245]">{label}</span>
                    </td>
                    <td className="px-3 py-2 leading-relaxed text-[#424245]">{covers}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-[#424245]">{toward}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#86868B]">
            * Advertising counts as granted only when 1, 2 and 7 are <strong>all</strong> true. † Personalization only when 3 and 4 are
            <strong> both</strong> true. Purpose 9 alone decides Analytics.
          </p>
        </article>
        <article className="mt-4 rounded-xl bg-[#F5F5F7] p-4 ring-1 ring-[#E5E5EA]" data-testid="cmp-try-in-demo">
          <h3 className="text-sm font-bold">Try it in this demo: publish a CMP answer yourself</h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#6E6E73]">
            No real CMP is installed in this demo. The Event Dock includes a simplified mock CMP instead. Use it to
            set purpose choices, publish them as a signal, and see how the page translates that signal into consent
            settings. No banner interaction is needed.
          </p>
          <ol className="mt-3 grid gap-3 sm:grid-cols-3">
            <li className="rounded-lg bg-white p-3 ring-1 ring-[#E5E5EA]">
              <h4 className="text-xs font-bold">1 · Open the mock CMP panel</h4>
              <p className="mt-1 text-xs leading-relaxed text-[#424245]">
                In the Event Dock consent panel, open <strong>CMP interoperability · TCF v2.2</strong>. That panel
                is the mock CMP.
              </p>
            </li>
            <li className="rounded-lg bg-white p-3 ring-1 ring-[#E5E5EA]">
              <h4 className="text-xs font-bold">2 · Set the six purposes, watch the signal update</h4>
              <p className="mt-1 text-xs leading-relaxed text-[#424245]">
                Change purposes 1, 2, 3, 4, 7 and 9 from the table above. The published signal updates immediately.
                It uses a simplified demo format, not a real CMP signal.
              </p>
            </li>
            <li className="rounded-lg bg-white p-3 ring-1 ring-[#E5E5EA]">
              <h4 className="text-xs font-bold">3 · Apply, then check consent</h4>
              <p className="mt-1 text-xs leading-relaxed text-[#424245]">
                Select <strong>Apply CMP signal</strong>. The purposes you set become the page consent settings,
                just as if the visitor had answered the banner. Purpose toggles, Consent Mode signals, and tag
                loading all update from that choice.
              </p>
            </li>
          </ol>
          <p className="mt-2 text-[11px] leading-relaxed text-[#86868B]">
            How this maps to a real installation: a CMP script on the page records the visitor’s choice and publishes
            the allowed purposes through <span className="font-mono">window.__tcfapi</span>, where any tag can read
            them. The demo uses the same contract: when a real CMP is present, it reads the published purposes and
            applies the mapped consent settings automatically.
          </p>
        </article>
      </section>

      <section id="insights-cookie-library" className="mt-6 scroll-mt-36 rounded-2xl border border-[#E5E5EA] bg-white p-4 sm:mt-8 sm:p-6" data-testid="cookie-library">
        <div className="flex items-center gap-2">
          <Cookie className="size-5 text-[#0071E3]" />
          <h2 className="text-lg font-semibold">Cookies &amp; browser storage</h2>
        </div>
        <p className="mt-1 text-sm text-[#6E6E73]">
          Common analytics cookies and this demo's browser-storage keys. Cookie names and availability vary by SDK version, configuration, and enabled features; these are reference entries, not values detected in this tab. Fathom Analytics is cookieless: its only browser-storage entry is the local opt-out flag.
        </p>
        <label htmlFor="browser-storage-search" className="sr-only">Search cookie or storage key name</label>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:max-w-2xl">
          <Input
            id="browser-storage-search"
            value={storageSearch}
            onChange={(event) => setStorageSearch(event.target.value)}
            placeholder="Search cookie or storage key name"
            className="max-w-md"
            data-testid="browser-storage-search"
          />
          <Select value={platformFilter} onValueChange={setPlatformFilter} data-testid="browser-storage-platform-filter">
            <SelectTrigger className="w-full sm:w-56" aria-label="Filter by platform">
              <SelectValue placeholder="All platforms" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All platforms</SelectItem>
              {allPlatforms.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Tabs defaultValue="Cookie" className="mt-4" data-testid="storage-tabs">
          <TabsList aria-label="Browser storage type" className="flex h-auto w-full flex-col items-stretch gap-1 rounded-[28px] border border-[#E5E5EA] bg-[#F5F5F7] p-1.5 group-data-horizontal/tabs:h-auto sm:flex-row sm:rounded-full">
            <TabsTrigger value="Cookie" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-[#6E6E73] transition hover:text-[#1D1D1F] data-active:bg-white data-active:text-[#0058B0] data-active:ring-1 data-active:ring-[#BFD9F5] sm:flex-1 sm:justify-center sm:py-2">
              <Cookie className="size-4" aria-hidden="true" />
              <span>Cookies</span>
              <span aria-hidden="true" className="shrink-0 rounded-full bg-[#EAF4FF] px-1.5 py-0.5 text-[11px] leading-none font-bold text-[#0058B0]">{storageTypeCounts.Cookie}</span>
            </TabsTrigger>
            <TabsTrigger value="localStorage" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-[#6E6E73] transition hover:text-[#1D1D1F] data-active:bg-white data-active:text-[#0058B0] data-active:ring-1 data-active:ring-[#BFD9F5] sm:flex-1 sm:justify-center sm:py-2">
              <Database className="size-4" aria-hidden="true" />
              <span>Local storage</span>
              <span aria-hidden="true" className="shrink-0 rounded-full bg-[#EAF4FF] px-1.5 py-0.5 text-[11px] leading-none font-bold text-[#0058B0]">{storageTypeCounts.localStorage}</span>
            </TabsTrigger>
            <TabsTrigger value="sessionStorage" className="h-auto w-full min-w-0 flex-none justify-start gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-[#6E6E73] transition hover:text-[#1D1D1F] data-active:bg-white data-active:text-[#0058B0] data-active:ring-1 data-active:ring-[#BFD9F5] sm:flex-1 sm:justify-center sm:py-2">
              <Timer className="size-4" aria-hidden="true" />
              <span>Session storage</span>
              <span aria-hidden="true" className="shrink-0 rounded-full bg-[#EAF4FF] px-1.5 py-0.5 text-[11px] leading-none font-bold text-[#0058B0]">{storageTypeCounts.sessionStorage}</span>
            </TabsTrigger>
          </TabsList>
          {(["Cookie", "localStorage", "sessionStorage"] as const).map((type) => {
            const entries = STORAGE_LIBRARY.filter(
                (entry) =>
                  entry.type === type &&
                  entry.name.toLowerCase().includes(searchTerm) &&
                  (!platformFilter || normalizePlatform(entry.platform) === platformFilter),
            );
            return (
                <TabsContent key={type} value={type} className="mt-3">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">{type === "Cookie" ? "Cookie name" : "Storage key"}</TableHead>
                        <TableHead scope="col">Platform / source</TableHead>
                        <TableHead scope="col">Usage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {entries.map((entry) => (
                        <TableRow key={`${entry.type}-${entry.platform}-${entry.name}`}>
                          <TableCell className="font-mono text-xs">{entry.name}</TableCell>
                          <TableCell className="font-medium">{normalizePlatform(entry.platform)}</TableCell>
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
