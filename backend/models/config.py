from datetime import datetime, timezone
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

Platform = Literal[
    "ga4", "gtm", "mixpanel", "amplitude", "posthog", "umami", "fbpixel", "linkedin", "tiktok",
    "matomo", "simpleanalytics", "plausible", "rybbit", "adobe", "braze", "moengage",
    "segment", "clarity", "fullstory",
    "openai", "snowplow", "tealium", "treasuredata", "triplewhale", "elevar", "piwikpro", "heap",
]


class PlatformSetting(BaseModel):
    platform: Platform
    analytics_id: str = Field(min_length=1, max_length=200)  # Matomo/Rybbit site IDs can be "1"
    extra: Optional[str] = Field(default=None, max_length=300)  # LinkedIn conversion id / PostHog host / Umami script URL
    session_replay: Optional[bool] = None  # only for platforms with session replay; None = platform default
    replay_sample: Optional[int] = Field(default=None, ge=0, le=100)  # % of sessions recorded; None = 100


class KeyValue(BaseModel):
    key: str = Field(min_length=1, max_length=80)
    value: str = Field(max_length=300)


class AnalyticsConfigIn(BaseModel):
    platforms: List[PlatformSetting] = Field(min_length=1)
    custom_params: List[KeyValue] = []
    user_properties: List[KeyValue] = []
    require_consent: bool = True


class AnalyticsConfig(BaseModel):
    platforms: List[PlatformSetting] = []
    custom_params: List[KeyValue] = []
    user_properties: List[KeyValue] = []
    require_consent: bool = True
    configured: bool = False
    updated_at: Optional[datetime] = None


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
