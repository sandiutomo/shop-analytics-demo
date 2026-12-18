import { useState } from "react";
import {
  SiGoogleanalytics,
  SiGoogleads,
  SiGoogletagmanager,
  SiMatomo,
  SiMeta,
  SiPlausibleanalytics,
  SiSimpleanalytics,
  SiMixpanel,
  SiPosthog,
  SiTiktok,
  SiUmami,
  SiFathom,
  SiPinterest,
  SiReddit,
  type IconType,
} from "@icons-pack/react-simple-icons";
import { SiSpotify } from "@icons-pack/react-simple-icons";
import type { Platform } from "@/lib/types";

const OFFICIAL_LOGOS = import.meta.glob<string>("/src/assets/platform-logos/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export const PLATFORM_COLOR: Record<Platform, string> = {
  ga4: "#E37400",
  gtm: "#246FDB",
  mixpanel: "#7856FF",
  amplitude: "#1E61F0",
  posthog: "#F54E00",
  umami: "#000000",
  fbpixel: "#0866FF",
  tiktok: "#000000",
  linkedin: "#0A66C2",
  matomo: "#3152A0",
  matomo_tag_manager: "#3152A0",
  simpleanalytics: "#FF4F64",
  plausible: "#5850EC",
  rybbit: "#10B981",
  adobe: "#FA0F00",
  adobelaunch: "#FA0F00",
  fathom: "#9187FF",
  piano: "#2060DF",
  braze: "#000000",
  moengage: "#1F3BB3",
  segment: "#52BD95",
  clarity: "#0078D4",
  fullstory: "#7A3CF2",
  contentsquare: "#6C2BD9",
  openai: "#000000",
  snowplow: "#6638B8",
  tealium: "#2C7DD9",
  treasuredata: "#2E5BEC",
  elevar: "#FF6B3D",
  piwikpro: "#0E55B8",
  heap: "#5F2EEA",
  insider: "#E91E63",
  klaviyo: "#222222",
  clevertap: "#2355D8",
  goatcounter: "#F04F88",
  openpanel: "#635BFF",
  onesignal: "#E54B4D",
  d365: "#0F6CBD",
  salesforcedatacloud: "#00A1E0",
  salesforcemc: "#00A1E0",
  abtasty: "#F15A24",
  statsig: "#5B56E8",
  bingads: "#008373",
  snappixel: "#FFFC00",
  spotify: "#1DB954",
  spotify_conversions: "#1DB954",
  googleads: "#4285F4",
  countly: "#F26022",
  pug: "#A7122D",
  launchdarkly: "#405BFF",
  adobetarget: "#FA0F00",
  adobecja: "#FA0F00",
  adobejourneyoptimizer: "#FA0F00",
  xpixel: "#000000",
  optimizely: "#003399",
  pinterest: "#E60023",
  reddit: "#FF4500",
};

const BRAND_ICONS: Partial<Record<Platform, IconType>> = {
  ga4: SiGoogleanalytics,
  gtm: SiGoogletagmanager,
  mixpanel: SiMixpanel,
  posthog: SiPosthog,
  umami: SiUmami,
  fbpixel: SiMeta,
  tiktok: SiTiktok,
  matomo: SiMatomo,
  matomo_tag_manager: SiMatomo,
  simpleanalytics: SiSimpleanalytics,
  plausible: SiPlausibleanalytics,
  googleads: SiGoogleads,
  fathom: SiFathom,
  pinterest: SiPinterest,
  reddit: SiReddit,
  spotify_conversions: SiSpotify,
};

const PLATFORM_MONOGRAM: Record<Platform, string> = {
  ga4: "GA",
  gtm: "TM",
  mixpanel: "MP",
  amplitude: "AM",
  posthog: "PH",
  umami: "UM",
  fbpixel: "M",
  linkedin: "in",
  tiktok: "TT",
  matomo: "MA",
  matomo_tag_manager: "MTM",
  simpleanalytics: "SA",
  plausible: "PL",
  rybbit: "RY",
  adobe: "A",
  adobelaunch: "AT",
  fathom: "F",
  piano: "PA",
  braze: "BR",
  moengage: "MO",
  segment: "S",
  clarity: "C",
  fullstory: "FS",
  contentsquare: "CS",
  openai: "AI",
  snowplow: "SP",
  tealium: "T",
  treasuredata: "TD",
  elevar: "E",
  piwikpro: "PP",
  heap: "H",
  insider: "IN",
  klaviyo: "K",
  clevertap: "CT",
  goatcounter: "GC",
  openpanel: "OP",
  onesignal: "1S",
  d365: "D365",
  salesforcedatacloud: "SF",
  salesforcemc: "MC",
  abtasty: "ABT",
  statsig: "SG",
  bingads: "MS",
  snappixel: "S",
  spotify: "SP",
  spotify_conversions: "SP",
  googleads: "Ads",
  countly: "CL",
  pug: "Pug",
  launchdarkly: "LD",
  adobetarget: "AT",
  adobecja: "CJ",
  adobejourneyoptimizer: "JO",
  xpixel: "X",
  optimizely: "Opt",
  pinterest: "P",
  reddit: "R",
};

export default function PlatformIcon({ platform, size = 20, light = false }: { platform: Platform; size?: number; light?: boolean }) {
  const logoPath = `/src/assets/platform-logos/${platform}.webp`;
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const logo = OFFICIAL_LOGOS[logoPath];
  if (logo && failedLogo !== logo) {
    return (
      <img
        src={logo}
        alt=""
        width={size}
        height={size}
        className="shrink-0 object-contain"
        onError={() => setFailedLogo(logo)}
      />
    );
  }

  const Icon = BRAND_ICONS[platform];
  if (Icon) {
    const color = light && PLATFORM_COLOR[platform] === "#000000" ? "#FFFFFF" : PLATFORM_COLOR[platform];
    return <Icon size={size} color={color} aria-hidden="true" />;
  }

  const monogram = PLATFORM_MONOGRAM[platform];
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-[4px] font-bold leading-none"
      style={{
        width: size,
        height: size,
        backgroundColor: light ? "#FFFFFF" : PLATFORM_COLOR[platform],
        color: light || platform === "snappixel" ? "#1D1D1F" : "#FFFFFF",
        fontSize: Math.max(7, size * (monogram.length > 2 ? 0.38 : 0.48)),
      }}
    >
      {monogram}
    </span>
  );
}
