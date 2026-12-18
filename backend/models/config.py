import re
from datetime import datetime, timezone
from typing import Dict, List, Literal, Optional
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, model_validator

SPOTIFY_CONNECTION_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)

Platform = Literal[
    "ga4", "gtm", "mixpanel", "amplitude", "posthog", "umami", "fbpixel", "linkedin", "tiktok",
    "matomo", "matomo_tag_manager", "simpleanalytics", "plausible", "rybbit", "adobe", "adobelaunch", "adobetarget", "adobecja", "adobejourneyoptimizer", "fathom", "piano",
    "braze", "moengage",
    "segment", "clarity", "fullstory", "contentsquare",
    "openai", "snowplow", "tealium", "treasuredata", "elevar", "piwikpro", "heap",
    "insider", "klaviyo", "clevertap", "goatcounter", "openpanel", "onesignal", "d365",
    "salesforcedatacloud", "salesforcemc", "abtasty", "statsig", "bingads", "snappixel", "xpixel",
    "spotify", "spotify_conversions", "googleads", "countly", "pug", "launchdarkly", "optimizely",
    "pinterest", "reddit",
]


class PlatformSetting(BaseModel):
    platform: Platform
    analytics_id: str = Field(min_length=1, max_length=200)  # Matomo/Rybbit site IDs can be "1"
    extra: Optional[str] = Field(default=None, max_length=300)  # Conversion label / API host / script URL
    session_replay: Optional[bool] = None  # only for platforms with session replay; None = platform default
    replay_sample: Optional[int] = Field(default=None, ge=0, le=100)  # % of sessions recorded; None = 100
    debug_mode: Optional[bool] = None  # only for platforms with a documented client-side debug flag; None = platform default
    user_data_enabled: Optional[bool] = None  # per-platform customer match data toggle (Google UPD/enhanced conversions on GA4 + Google Ads; advanced matching on Meta/TikTok/OpenAI/Snap/X/Pinterest/Reddit); None = off
    autocapture_options: Optional[Dict[str, bool]] = None  # per-autocapture-type toggles (mixpanel/amplitude/posthog/heap); None = platform defaults
    simulated_mode: Optional[bool] = None  # experimentation platforms only: fake preset ID + locally simulated hero_cta_v1 assignment (no vendor script); None = off (real config)
    simulated_allocation: Optional[int] = Field(default=None, ge=10, le=90)  # simulated mode only: % of visitors assigned to treatment (rest control); None = 50
    server_mode: Optional[bool] = None  # server-measurement platforms only (see validator): True = no browser tag; the demo server sends events to the vendor API instead. None/False = Browser mode
    server_token: Optional[str] = Field(default=None, max_length=500)  # server-mode credential (Meta/TikTok access token, GA4 api_secret, Braze REST API key; Mixpanel/Amplitude/PostHog/Umami/Adobe use analytics_id). Write-only: GET redacts it to has_server_token
    test_event_code: Optional[str] = Field(default=None, max_length=100)  # Meta/TikTok only, either mode: Events Manager Test Events code (browser: track/page property; server: top-level vendor API field)
    has_server_token: bool = False  # response-only flag computed by the config router; never trust a client-sent value


class KeyValue(BaseModel):
    key: str = Field(min_length=1, max_length=80)
    value: str = Field(max_length=300)


class AnalyticsConfigIn(BaseModel):
    platforms: List[PlatformSetting] = Field(min_length=1)
    custom_params: List[KeyValue] = []
    user_properties: List[KeyValue] = []
    customer_match_data: List[KeyValue] = []  # advanced-matching identifiers (email/phone/name/address/external_id) for ad pixels
    require_consent: bool = True
    google_tag_gateway_enabled: bool = False
    google_tag_gateway_url: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_google_tag_gateway(self):
        if self.google_tag_gateway_enabled:
            google_platforms = {"gtm", "ga4", "googleads"}
            # GA4 in Server mode sends via Measurement Protocol from the server and
            # loads no browser tag, so the gateway (a browser-tag proxy) cannot serve it.
            browser_google = [
                p for p in self.platforms
                if p.platform in google_platforms and not (p.platform == "ga4" and p.server_mode)
            ]
            if not browser_google:
                raise ValueError("Google Tag Gateway requires a Google tag loaded in the browser (GTM, GA4 in Browser mode, or Google Ads); GA4 in Server mode sends via Measurement Protocol and cannot use it")
            if not self.google_tag_gateway_url:
                raise ValueError("Google Tag Gateway URL is required when enabled")
            url = urlsplit(self.google_tag_gateway_url)
            local = url.hostname in {"localhost", "127.0.0.1", "0.0.0.0", "::1"}
            scheme_ok = url.scheme == "https" or (url.scheme == "http" and local)
            if not scheme_ok or not url.hostname or url.username or url.password or url.query or url.fragment:
                raise ValueError("Google Tag Gateway URL must be an absolute HTTPS base URL without query parameters (http://localhost allowed for local dev)")
        return self

    @model_validator(mode="after")
    def validate_server_mode_platforms(self):
        server_platforms = {"fbpixel", "tiktok", "ga4", "mixpanel", "amplitude", "posthog", "braze", "umami", "adobe", "heap", "rybbit", "spotify_conversions", "spotify"}
        for platform in self.platforms:
            if platform.server_mode and platform.platform not in server_platforms:
                raise ValueError("Server mode is only available for Meta, TikTok, GA4, Mixpanel, Amplitude, PostHog, Braze, Umami, Adobe Analytics, Heap, Rybbit, Spotify Conversions, and Spotify")
            if (platform.test_event_code or "").strip() and platform.platform not in {"fbpixel", "tiktok"}:
                raise ValueError("Test event code is only supported for Meta and TikTok")
        return self

    @model_validator(mode="after")
    def validate_spotify_server_token(self):
        # CAPI auth expects the token string itself. A URL (or "Bearer <token>")
        # has extra dots and is rejected by Spotify's token parser as >3 parts.
        for platform in self.platforms:
            if platform.platform in {"spotify", "spotify_conversions"} and platform.server_mode:
                token = (platform.server_token or "").strip()
                if token and ("://" in token or any(ch.isspace() for ch in token)):
                    raise ValueError("Spotify CAPI token must be the token string only, not a URL or Bearer prefix")
        return self

    @model_validator(mode="after")
    def validate_spotify_connection_id(self):
        # The browser pixel ID is 32-hex; CAPI needs the UUID Connection ID tied
        # to the token. Both can coexist: ID field = pixel, extra = Connection ID.
        for platform in self.platforms:
            if platform.platform in {"spotify", "spotify_conversions"} and platform.server_mode:
                connection_id = (platform.extra or "").strip() or platform.analytics_id.strip()
                if not SPOTIFY_CONNECTION_ID_RE.fullmatch(connection_id):
                    raise ValueError("Spotify Server mode needs a UUID CAPI Connection ID in the CAPI Connection ID field")
        return self

    @model_validator(mode="after")
    def validate_google_ads_conversion(self):
        for platform in self.platforms:
            if platform.platform == "googleads":
                if not re.fullmatch(r"AW-[0-9]+", platform.analytics_id):
                    raise ValueError("Google Ads conversion ID must use the AW-######## format")
                if not platform.extra or not platform.extra.strip():
                    raise ValueError("Google Ads purchase conversion label is required")
        return self

    @model_validator(mode="after")
    def validate_d365_tracking_url(self):
        for platform in self.platforms:
            if platform.platform == "d365":
                try:
                    url = urlsplit(platform.analytics_id)
                except ValueError as exc:
                    raise ValueError("Dynamics 365 tracking script URL must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Dynamics 365 tracking script URL must be an absolute HTTPS URL")
        return self

    @model_validator(mode="after")
    def validate_adobelaunch_url(self):
        for platform in self.platforms:
            if platform.platform == "adobelaunch":
                try:
                    url = urlsplit(platform.analytics_id)
                except ValueError as exc:
                    raise ValueError("Adobe Experience Platform Tags embed script URL must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Adobe Experience Platform Tags embed script URL must be an absolute HTTPS URL")
        return self

    @model_validator(mode="after")
    def validate_fathom_script_url(self):
        for platform in self.platforms:
            if platform.platform == "fathom" and platform.extra:
                try:
                    url = urlsplit(platform.extra)
                except ValueError as exc:
                    raise ValueError("Fathom script URL must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Fathom script URL must be an absolute HTTPS URL")
        return self

    @model_validator(mode="after")
    def validate_piano_site(self):
        for platform in self.platforms:
            if platform.platform == "piano":
                if not re.fullmatch(r"[0-9]+", platform.analytics_id):
                    raise ValueError("Piano Analytics site ID must be numeric")
                if not platform.extra:
                    raise ValueError("Piano Analytics collection domain is required")
                try:
                    url = urlsplit(platform.extra)
                except ValueError as exc:
                    raise ValueError("Piano Analytics collection domain must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Piano Analytics collection domain must be an absolute HTTPS URL")
        return self

    @model_validator(mode="after")
    def validate_salesforce_tracking_urls(self):
        for platform in self.platforms:
            if platform.platform in {"salesforcedatacloud", "salesforcemc"}:
                try:
                    url = urlsplit(platform.analytics_id)
                except ValueError as exc:
                    raise ValueError("Salesforce tracking script URL must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Salesforce tracking script URL must be an absolute HTTPS URL")
        return self

    @model_validator(mode="after")
    def validate_statsig_client_key(self):
        for platform in self.platforms:
            if platform.platform == "statsig" and not platform.analytics_id.startswith("client-"):
                raise ValueError("Statsig requires a client SDK key starting with 'client-'")
        return self

    @model_validator(mode="after")
    def validate_abtasty_campaign(self):
        for platform in self.platforms:
            if platform.platform == "abtasty":
                if not platform.extra or not re.fullmatch(r"[0-9]+", platform.extra):
                    raise ValueError("AB Tasty requires the numeric campaign ID for the CTA experiment")
        return self

    @model_validator(mode="after")
    def validate_bing_uet_id(self):
        for platform in self.platforms:
            if platform.platform == "bingads" and not re.fullmatch(r"[0-9]+", platform.analytics_id):
                raise ValueError("Microsoft UET tag ID must be numeric")
        return self

    @model_validator(mode="after")
    def validate_spotify_ids(self):
        # Browser pixel IDs are 32-char hex; CAPI uses a UUID Connection ID.
        # Accept both so the same field works for either delivery mode.
        spotify_id = r"(?:[a-f0-9]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"
        for platform in self.platforms:
            if platform.platform in {"spotify", "spotify_conversions"} and not re.fullmatch(spotify_id, platform.analytics_id.strip().lower()):
                raise ValueError("Spotify ID must be a 32-character hexadecimal pixel ID or a UUID CAPI Connection ID")
        return self

    @model_validator(mode="after")
    def validate_pug_public_key(self):
        for platform in self.platforms:
            if platform.platform == "pug":
                if not platform.extra or not platform.extra.strip().startswith("pub_"):
                    raise ValueError("Pug requires a public API key starting with 'pub_'")
        return self

    @model_validator(mode="after")
    def validate_countly_server_url(self):
        for platform in self.platforms:
            if platform.platform == "countly":
                if not platform.extra or not platform.extra.strip():
                    raise ValueError("Countly server URL is required")
                try:
                    url = urlsplit(platform.extra)
                except ValueError as exc:
                    raise ValueError("Countly server URL must be an absolute HTTPS URL") from exc
                if url.scheme != "https" or not url.hostname or url.username or url.password:
                    raise ValueError("Countly server URL must be an absolute HTTPS URL")
        return self


class AnalyticsConfig(BaseModel):
    platforms: List[PlatformSetting] = []
    custom_params: List[KeyValue] = []
    user_properties: List[KeyValue] = []
    customer_match_data: List[KeyValue] = []
    require_consent: bool = True
    google_tag_gateway_enabled: bool = False
    google_tag_gateway_url: Optional[str] = None
    configured: bool = False
    updated_at: Optional[datetime] = None


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
