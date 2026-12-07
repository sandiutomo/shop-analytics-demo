import type { ReactNode, SVGProps } from "react";
import {
  SiGoogleanalytics,
  SiGoogletagmanager,
  SiMatomo,
  SiMeta,
  SiPlausibleanalytics,
  SiSimpleanalytics,
  SiMixpanel,
  SiPosthog,
  SiTiktok,
  SiUmami,
} from "@icons-pack/react-simple-icons";
import type { Platform } from "@/lib/types";

function AmplitudeLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" {...props}>
      <circle cx="12" cy="12" r="12" fill="#1E61F0" />
      <path
        d="M4.6 15.4h2.2c1.2 0 1.8-.9 2.6-3.3.9-2.8 1.5-5 2.5-5s1.6 2.2 2.4 5.1c.7 2.5 1.3 3.2 2.4 3.2h2.7"
        stroke="#fff"
        strokeWidth="1.7"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LinkedInLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="#0A66C2" {...props}>
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.125 2.062 2.062 0 0 1 0 4.125zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
}

function Mono({ size, bg, children }: { size: number; bg: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size}>
      <rect width="24" height="24" rx="6" fill={bg} />
      {children}
    </svg>
  );
}

function AdobeLogo({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="#FA0F00">
      <path d="M13.966 22.624l-1.69-4.281H8.122l3.892-9.144 5.662 13.425zM8.884 1.376H0v21.248zm6.232 0H24v21.248z" />
    </svg>
  );
}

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
  simpleanalytics: "#FF4F64",
  plausible: "#5850EC",
  rybbit: "#10B981",
  adobe: "#FA0F00",
  braze: "#000000",
  moengage: "#1F3BB3",
  segment: "#52BD95",
  clarity: "#0078D4",
  fullstory: "#7A3CF2",
  openai: "#000000",
  snowplow: "#6638B8",
  tealium: "#2C7DD9",
  treasuredata: "#2E5BEC",
  triplewhale: "#0F1B2D",
  elevar: "#FF6B3D",
  piwikpro: "#0E55B8",
  heap: "#5F2EEA",
  insider: "#E91E63",
  klaviyo: "#222222",
  clevertap: "#2355D8",
  googleads: "#4285F4",
};

export default function PlatformIcon({ platform, size = 20, light = false }: { platform: Platform; size?: number; light?: boolean }) {
  // `light` renders monochrome brand marks in white for dark surfaces
  const mono = (c: string) => (light && c === "#000000" ? "#FFFFFF" : c);
  switch (platform) {
    case "ga4":
      return <SiGoogleanalytics size={size} color={PLATFORM_COLOR.ga4} />;
    case "gtm":
      return <SiGoogletagmanager size={size} color={PLATFORM_COLOR.gtm} />;
    case "mixpanel":
      return <SiMixpanel size={size} color={light ? "#A08CFF" : PLATFORM_COLOR.mixpanel} />;
    case "amplitude":
      return <AmplitudeLogo width={size} height={size} />;
    case "posthog":
      return <SiPosthog size={size} color={PLATFORM_COLOR.posthog} />;
    case "umami":
      return <SiUmami size={size} color={mono(PLATFORM_COLOR.umami)} />;
    case "fbpixel":
      return <SiMeta size={size} color={PLATFORM_COLOR.fbpixel} />;
    case "tiktok":
      return <SiTiktok size={size} color={mono(PLATFORM_COLOR.tiktok)} />;
    case "linkedin":
      return <LinkedInLogo width={size} height={size} />;
    case "piwikpro":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.piwikpro}>
          <path d="M8 18V6h4.5a3.5 3.5 0 0 1 0 7H8" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Mono>
      );
    case "heap":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.heap}>
          <path d="M8 6v12M16 6v12M8 12h8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        </Mono>
      );
    case "insider":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.insider}>
          <path d="M7 7h10v10H7zM10 10h4v4h-4z" fill="#fff" />
        </Mono>
      );
    case "klaviyo":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.klaviyo}>
          <path d="M8 6v12l9-6z" fill="#fff" />
        </Mono>
      );
    case "clevertap":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.clevertap}>
          <path d="M16.5 8a5.5 5.5 0 1 0 0 8" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </Mono>
      );
    case "googleads":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.googleads}>
          <path d="M8 17.5 13.8 6.5h3.1L11 17.5zM10.8 17.5l1.5-2.8h5.1l1.5 2.8z" fill="#fff" />
        </Mono>
      );
    case "matomo":
      return <SiMatomo size={size} color={light ? "#6B8BE0" : PLATFORM_COLOR.matomo} />;
    case "simpleanalytics":
      return <SiSimpleanalytics size={size} color={PLATFORM_COLOR.simpleanalytics} />;
    case "plausible":
      return <SiPlausibleanalytics size={size} color={light ? "#8F8AF5" : PLATFORM_COLOR.plausible} />;
    case "adobe":
      return <AdobeLogo size={size} />;
    case "rybbit":
      // rabbit-ear mark
      return (
        <Mono size={size} bg={PLATFORM_COLOR.rybbit}>
          <path d="M9 4c1.2 0 1.8 2.6 1.8 5.4M15 4c-1.2 0-1.8 2.6-1.8 5.4" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <circle cx="12" cy="15" r="4.6" fill="#fff" />
        </Mono>
      );
    case "braze":
      return (
        <Mono size={size} bg={light ? "#FFFFFF" : "#000000"}>
          <path d="M8 5v14m0-6.5a4 4 0 1 1 0 .1" stroke={light ? "#000" : "#fff"} strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </Mono>
      );
    case "segment":
      // Segment mark: two offset bars with end dots
      return (
        <svg viewBox="0 0 24 24" width={size} height={size}>
          <rect x="3" y="7" width="13" height="2.6" rx="1.3" fill={PLATFORM_COLOR.segment} />
          <circle cx="19.5" cy="8.3" r="1.6" fill={PLATFORM_COLOR.segment} />
          <rect x="8" y="14.4" width="13" height="2.6" rx="1.3" fill={PLATFORM_COLOR.segment} />
          <circle cx="4.5" cy="15.7" r="1.6" fill={PLATFORM_COLOR.segment} />
        </svg>
      );
    case "clarity":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.clarity}>
          <path d="M15.5 7.6a5.4 5.4 0 1 0 0 8.8" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <circle cx="17.2" cy="12" r="1.5" fill="#fff" />
        </Mono>
      );
    case "fullstory":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.fullstory}>
          <path d="M7 6.5h9M7 6.5v11M7 12h6.5" stroke="#fff" strokeWidth="2.3" fill="none" strokeLinecap="round" />
        </Mono>
      );
    case "openai":
      // OpenAI blossom-style knot
      return (
        <Mono size={size} bg={light ? "#FFFFFF" : "#000000"}>
          {[0, 60, 120].map((r) => (
            <ellipse key={r} cx="12" cy="12" rx="6.4" ry="3" transform={`rotate(${r} 12 12)`} stroke={light ? "#000" : "#fff"} strokeWidth="1.6" fill="none" />
          ))}
        </Mono>
      );
    case "snowplow":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.snowplow}>
          <path d="M12 5v14M6 8.5l12 7M18 8.5l-12 7" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        </Mono>
      );
    case "tealium":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.tealium}>
          {[[8, 8], [16, 8], [8, 16], [16, 16]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.4" fill="#fff" />)}
        </Mono>
      );
    case "treasuredata":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.treasuredata}>
          <path d="M6 7h12M12 7v11M8.5 12h7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </Mono>
      );
    case "triplewhale":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.triplewhale}>
          <path d="M5 13c2.5 3.5 9 3.5 12-1 .6-.9 1.6-1.4 2.5-1.2M17 12c0-2.2-1-4-3-4.6" stroke="#5AD1FF" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </Mono>
      );
    case "elevar":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.elevar}>
          <path d="M7 17l5-10 5 10M9.5 13h5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Mono>
      );
    case "moengage":
      return (
        <Mono size={size} bg={PLATFORM_COLOR.moengage}>
          <path d="M5.5 17V8.5l6.5 6 6.5-6V17" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Mono>
      );
  }
}
