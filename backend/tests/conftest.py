"""Pre-scaffolded pytest fixtures for the FastAPI backend.

Tests hit the live uvicorn process managed by supervisor (not an in-process ASGI app), so
the app under test is the same one the frontend and Playwright see. Do NOT re-create this
file: add app-specific fixtures below the marker at the bottom.
"""

import fcntl
import os
import tempfile
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from pymongo import MongoClient

from lib.db import db, mongo_url

BACKEND_URL = os.environ.get("BACKEND_URL", "http://localhost:8001")
API_URL = f"{BACKEND_URL}/api"


def api_url(path: str = "") -> str:
    """Absolute URL for an /api route: api_url("/status") -> http://localhost:8001/api/status."""
    return f"{API_URL}{path}"


@pytest.fixture(scope="session")
def backend_url() -> str:
    return BACKEND_URL


@pytest.fixture
def client():
    """Sync httpx client rooted at /api: the default for endpoint tests.

    Example:
        def test_status(client):
            assert client.get("/status").status_code == 200
    """
    with httpx.Client(base_url=API_URL, timeout=30.0) as c:
        yield c


@pytest_asyncio.fixture
async def aclient():
    """Async variant, for tests that also await motor/backend helpers directly."""
    async with httpx.AsyncClient(base_url=API_URL, timeout=30.0) as c:
        yield c


# --- app-specific fixtures below this line ---


@pytest.fixture(autouse=True)
def isolate_shared_config():
    """Serialize live-API tests and restore the raw saved config after each.

    xdist workers share one preview backend; GET redacts write-only tokens, so
    restoring from GET would silently drop saved credentials. Snapshot from Mongo
    and hold an interprocess lock to keep parallel modules from clobbering it.
    """
    lock_path = Path(tempfile.gettempdir()) / "shop-analytics-config-test.lock"
    with lock_path.open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        col = MongoClient(mongo_url)[db.name].analytics_config
        original = col.find_one({"key": "active"}, {"_id": 0})
        try:
            yield
        finally:
            if original is None:
                col.delete_one({"key": "active"})
            else:
                col.replace_one({"key": "active"}, original, upsert=True)
            fcntl.flock(lock, fcntl.LOCK_UN)

