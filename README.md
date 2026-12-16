# Sandbox Dummy Commerce

Technical demo storefront built with **FastAPI + MongoDB** and **Vite + React 19
+ TypeScript**. It demonstrates browser analytics instrumentation, backend event
collection, experimentation, consent signals, and ecommerce lifecycle flows.

## Layout

```
shop-analytics-demo/
  backend/   FastAPI + motor (async MongoDB) + Pydantic v2: python, /root/.venv
  frontend/  Vite + React 19 + Tailwind v4 + shadcn/ui (TypeScript strict)
  tests/     Playwright e2e workspace (pre-scaffolded)
```

## Running locally (including Codespaces)

The backend stores configuration and orders in MongoDB. Start the local database
first; `backend/.env` defaults to `mongodb://127.0.0.1:27017`:

```bash
docker compose up -d mongodb
```

Then run the backend and frontend in separate terminals:

```bash
cd backend && uvicorn server:app --host 0.0.0.0 --port 8001 --reload   # http://localhost:8001
cd frontend && yarn dev                                                # http://localhost:3000
```

## Vercel production deployment

The root `vercel.json` defines two services: `backend` (FastAPI, rooted at
`backend/`) and `frontend` (Vite, rooted at `frontend/`). Requests under
`/api/*` are routed to the backend; all other paths are routed to the frontend.
The frontend service rewrites client-side routes such as `/shop` to its app
entry point, so refreshing or directly opening a store page serves the SPA.
The frontend's relative `/api` requests therefore work without a service
binding, since browser requests use the public rewrite.

Production deploys run through
`.github/workflows/vercel-production.yml`. The workflow downloads the exact
commit as a GitHub API archive, builds it with `vercel build`, then uploads the
prebuilt output. This avoids Vercel having to clone the repository. The
`vercel.json` Git setting disables Vercel's automatic production deployment
from `main`; other branches can still create Vercel preview deployments.

Add these repository Actions secrets before enabling the workflow:

- `VERCEL_TOKEN`: a Vercel access token.
- `VERCEL_ORG_ID`: the Vercel team or account ID.
- `VERCEL_PROJECT_ID`: this Vercel project's ID.

The IDs are available in `.vercel/project.json` or in `.vercel/repo.json`
(`orgId` and the matching project's `id`), and in Vercel project settings.
Keep the token in GitHub Actions secrets; do not add it to the repository.
Configure `MONGO_URL` and `DB_NAME` in the Vercel project environment for
production. `MONGO_URL` must refer to a MongoDB instance reachable by the
deployed backend; the local `mongodb://127.0.0.1:27017` development value is
not suitable for Vercel.

## Alternative backend hosting (TikTok egress, temporary)

Temporary workaround (may be removed once a reliable TikTok server path is
confirmed; see the roadmap in `memory/SPEC.md`).

TikTok's Events API sits behind Akamai, which denies some egress IP ranges
with an HTML `403 Forbidden` page before the request ever reaches TikTok's
auth. Both Vercel's shared egress and some residential ISPs are denied this
way (every token, client, and path returns the identical HTML page), so
TikTok Server mode shows `failed` from those hosts while Meta/GA4/Mixpanel
server sends work fine. The backend image in `backend/Dockerfile` exists so
the backend can run on a host whose egress TikTok accepts:

```bash
# On the target host (VPS, Fly.io machine, home server):
git clone <repo> && cd <repo>
# backend/.env needs MONGO_URL, DB_NAME, CORS_ORIGINS (same values as Vercel prod)
docker compose -f compose.backend.yaml up -d --build
curl https://<backend-host>/api/config   # sanity check
```

Before moving the frontend, prove the new egress works: configure TikTok
Server mode against the new backend URL directly and send one event. A JSON
response (`code: 0`) means TikTok accepted the call; an HTML `403` means that
host's IP is denied too, try another host. A zero-cost local proof: run this
backend on a phone-hotspot connection and send a TikTok Server event.

Gotchas:

- Atlas MongoDB network access must allow the new host's egress IP, or omit
  the allowlist (0.0.0.0/0) as Vercel deployments typically do.
- `CORS_ORIGINS` on the new host should list the production frontend origin
  (the code defaults to `*` when unset).

Once the new backend is proven, point the Vercel frontend at it: remove the
`backend` service from `vercel.json` and change the `/api/(.*)` rewrite
destination from the service binding to the absolute backend URL
(`https://<backend-host>/api/$1` style destination). Keep the frontend on
Vercel or move it too; only `/api` routing changes.

## The `/api` proxy convention

Every backend route lives under `/api` (the backend mounts one
`APIRouter(prefix="/api")`), and the frontend dev server
(`frontend/vite.config.ts`) proxies `/api/*` to `http://localhost:8001`. So
frontend code always calls a **relative** path: `apiGet("/status")` →
`/api/status`: and never an absolute backend URL. The same code works in dev
(via the Vite proxy) and in production (once both are served behind a single
origin).

## Backend

FastAPI, async throughout. `python` is the app venv interpreter
(`/root/.venv/bin/python`); backend deps are pip-installed from
`backend/requirements.txt`.

- **Entry point**: `backend/server.py`: creates `app = FastAPI()`, creates
  `api_router = APIRouter(prefix="/api")`, registers routes **on the router**,
  and calls `app.include_router(api_router)` at the bottom. CORS middleware is
  added from `CORS_ORIGINS`. Never hang a route directly off `app`: it would
  land outside `/api` and the Vite proxy would not reach it.
- **The route pattern** (copy `status` in `server.py`):
  1. a Pydantic model per request body and per response
     (`StatusCheckCreate` / `StatusCheck`);
  2. an `async def` handler decorated with
     `@api_router.post("/status", response_model=StatusCheck)`;
  3. `await` the motor call inside it.
  FastAPI validates the request against the Pydantic model before your handler
  runs: a malformed body never reaches your code, it gets an automatic `422`
  with a `{"detail": [...]}` body.
- **Growing the backend**: as `server.py` gets crowded, move models to
  `backend/models/` and routers to `backend/routers/` (one module per resource,
  each exporting its own `APIRouter`, mounted from `server.py` via
  `api_router.include_router(...)` or `app.include_router(...)` with the `/api`
  prefix preserved).
- **MongoDB**: import the shared handle: `from lib.db import client, db`
  (`backend/lib/db.py` self-loads `.env` before reading env). Use it from
  `server.py`, every router, and standalone scripts like `seed.py`; never
  construct another `AsyncIOMotorClient`. Collections are attributes:
  `await db.status_checks.insert_one(...)`, `await db.status_checks.find().to_list(1000)`.
  Motor connects lazily, so importing `server` never blocks on Mongo. `pymongo`
  is installed too if you need a sync client in a script.
- **Ids**: documents use a string `id` (`uuid4`) field, not Mongo's `ObjectId`
 : `ObjectId` is not JSON-serializable and leaks into response bodies. Keep the
  `uuid4` default-factory pattern from `StatusCheck`.
- **Config**: `backend/.env`: `MONGO_URL` (connection string), `DB_NAME`
  (database name), `CORS_ORIGINS`. `server.py` loads it with `python-dotenv`
  above its local imports, and `lib/db.py` self-loads it so standalone scripts
  inherit it too. The pod runs `mongod` locally, so `MONGO_URL` points at
  `localhost`. Add new secrets/config here; read them with `os.environ`.
- **Dates**: `backend/lib/dates.py`: `today_iso(tz=None)`. The pod clock is
  UTC; anchor "today" server-side with this, never with client-side date math.
- **Interactive check**: `cd /app/backend && python -c 'import server'` catches
  syntax/import errors without waiting for the supervisor log.

## Frontend

- Vite + React 19 + TypeScript strict, dev server on port `3000`.
- Tailwind CSS v4 (via the `@tailwindcss/vite` plugin: no separate
  `tailwind.config.js` needed) + shadcn/ui, initialized with the `base-nova`
  style and `neutral` base color, `@` path alias (`@/*` → `src/*`) wired in both
  `tsconfig.app.json`/`tsconfig.json` and `vite.config.ts`.
- `react-router-dom` and `motion` are preinstalled: don't re-add them. `src/App.tsx`
  is the `<Routes>` table and nothing else; screens live in `src/pages/*.tsx` and are
  imported as `@/pages/<Name>`. `src/pages/Home.tsx` ships as the worked example. Add
  a `<Route>` for every page you write, in the same edit that creates the page: a
  page with no route is unreachable, and any URL without a matching `<Route>` renders a
  **blank page**: `<Routes>` matches nothing and mounts nothing.
- Components installed under `src/components/ui/`: button, card, input, label,
  select, dialog, sheet, tabs, badge, calendar, sonner, textarea, table, popover,
  dropdown-menu, checkbox. Add more with `npx shadcn@latest add <component>`.
- `src/lib/api.ts`: the typed fetch layer: `apiGet<T>`, `apiPost<T>`,
  `apiPut<T>`, `apiPatch<T>`, `apiDelete<T>`, all relative to base `/api`,
  throwing `ApiError` (with `status` and the parsed body) on any non-2xx.
  **Nothing infers across the Python boundary**: you declare the response type
  yourself as a TS interface mirroring the endpoint's Pydantic model, and keeping
  the two in sync is a manual discipline. When you change a Pydantic model,
  change its TS interface in the same edit.
- The Google Tag Gateway configuration is always visible, but can only be
  enabled when GA4, GTM, or Google Ads is selected. It affects Google tags only,
  not other analytics vendors. When enabled, provide the HTTPS first-party tag
  URL configured with your CDN or hosting provider; the browser loader and
  generated install snippet use it. It does not configure the gateway itself.
- The analytics setup includes Insider One, Klaviyo, and CleverTap browser SDKs.
- Adobe Experience Platform Launch loads a Launch embed script and maps each
  event to `_satellite.track(name)` Direct Call rules. Fathom Analytics runs
  cookieless with automatic pageviews disabled, so route changes call
  `fathom.trackPageview()` and funnel events call `fathom.trackEvent()`. Piano
  Analytics loads `piano-analytics.js` and sends its standard ecommerce events
  (`page.display`, `product.*`, `cart.*`, `transaction.confirmation`).
- Other supported browser integrations include GoatCounter, OpenPanel, OneSignal,
  Microsoft Dynamics 365 Customer Insights - Journeys, Salesforce Data Cloud Web
  SDK, and Marketing Cloud Engagement Web Collect. Data Cloud event names and
  properties must match the configured event schema; Marketing Cloud Web Collect
  is configured for page activity only in this demo.
- The ad pixel integrations include Microsoft Advertising UET, Snap Pixel, and
  Spotify Ads Pixel, alongside Google Ads and the existing pixels.
- Two store experiments can be assigned when analytics consent is granted (when
  required) and the provider returns an explicitly supported `control` or
  `treatment` assignment: `hero_cta_v1` (promo-banner CTA copy on /shop) and
  `free_express_threshold_v1` (free Express shipping in the cart at a discounted
  subtotal of Rp1.000.000 or more). Real Statsig resolves both experiments.
  Real AB Tasty resolves `hero_cta_v1` only in this demo (one numeric campaign
  ID; campaign name `hero_cta_v1`, variations exactly `control`/`treatment`).
  Simulated A/B test mode assigns both experiments locally for any
  experimentation platform.
- Experiment assignment is sticky per visitor ID, and each experiment buckets
  independently. Reset stats clears analytics records, not that ID; Statsig
  allocation or the provider's persistent assignment can therefore keep the
  same browser in Control. Check the experiment's group allocation; clear
  localStorage key `sdc.visitor.id` to test with a new visitor.
- Demo presets use separate stacks for commerce measurement, Amplitude and
  Mixpanel product analytics with 25% session-replay sampling, lifecycle
  retention, and ad pixel tracking. Avoid enabling overlapping analytics or
  lifecycle providers together unless you intentionally need vendor comparison
  or duplicate collection.
  Clicking an active demo preset again clears its selections and restores the
  form defaults.
- Heap replay can be enabled and sampled separately from Heap analytics events.
  Google Ads tracks completed purchases only and requires an `AW-` conversion
  ID plus the purchase conversion label from Google Ads.
- Each platform card shows a **Debug mode** switch only where the vendor exposes
  a documented client-side debug flag: GA4, Google Ads, Mixpanel, Amplitude,
  PostHog, Adobe Web SDK, Adobe Launch, Braze, MoEngage, Segment, TikTok, and
  OneSignal.
  The choice is saved per platform as `debug_mode`; a blank value falls back to
  the platform default (on for the SDKs that were previously hardcoded to debug,
  off for the rest). The install snippet reflects the current switch state.
- The frontend uses Noto Sans for headings, body copy, and code.
- The `/insights` Analytics Lab previews experiment activity (hero CTA and
  free-Express threshold, including average order value per variant) recorded
  in the current browser tab and includes a reference library of common analytics
  cookies for supported integrations plus the demo's localStorage and
  sessionStorage keys. Fathom is cookieless and contributes no storage entries.
  Route tracking suppresses `page_view` on the Config and Insights pages.
  Reset stats clears this tab's Event Log; analytics
  events are dispatched from the browser and are not stored by the backend.
- The featured-store CTA runs a provider-assigned visitor-level `control` /
  `treatment` copy test when a supported provider is configured. Exposure and
  conversion metrics are illustrative and do not test statistical significance.
  Visitor IDs are random, pseudonymous browser IDs.
- Analytics events are withheld when analytics consent is required but absent.
- `src/pages/Home.tsx` is a minimal example of the wiring: TanStack Query's `useQuery`
  with `apiGet<StatusCheck[]>("/status")` as the `queryFn`. It is a **non-blocking
  connectivity probe**, not a proof of the round trip: the result is deliberately
  discarded so the splash renders identically with no backend. `apiGet<T>` does no
  runtime validation either; `T` is your assertion, not a check. See the
  static-preview rule in `TEMPLATE.md` §4 for why no page may be gated on a fetch.

## TypeScript

`frontend/tsconfig.app.json` / `tsconfig.node.json` have `strict: true`. In the
pod:

```bash
cd frontend && yarn typecheck
```

Note: plain `tsc --noEmit` run from `frontend/` checks ZERO files (root tsconfig uses
project references with `"files": []`) and exits 0 even with type errors. Always
use `-b` for the frontend. Lint with `cd frontend && yarn lint` (oxlint).

## Data fetching

TanStack Query is wired: `QueryClientProvider` in `src/main.tsx`, `useQuery` demo
in `src/pages/Home.tsx` (see above). Use `useQuery`/`useMutation`, not
fetch-in-`useEffect`.

## Completion gate (tier 1)

When the build is complete, run tier 1 once, all in the same turn: a curl smoke
over the key `/api` endpoints (assert status AND a response field, plus one
negative case), `cd frontend && yarn typecheck`, and ONE happy-path browser pass
through the core user journey. Clean on all three → finish; any failure is a real
bug: fix it, re-run the failed check, and escalate to the testing subagent.
No routine typecheck/lint/smoke passes during the build: tier 1 runs exactly once.


## Testing

Two lanes.

**Backend (pytest)**: specs in `backend/tests/` as `test_*.py`, run with:

```bash
cd /app/backend && pytest
```

`backend/pytest.ini` is canonical: `addopts = -n 2 --dist loadscope` (pytest-xdist,
already parallel: do not pass your own `-n`) and `asyncio_mode = auto` (so
`async def test_...` needs no marker). Serial is `-n 0`, **never**
`-p no:xdist` (that errors, because `addopts` still passes `-n`/`--dist`).
`backend/tests/conftest.py` is pre-scaffolded: a sync `client` fixture
(`httpx.Client` rooted at `/api`), an async `aclient`, and an `api_url()` helper,
all pointed at `BACKEND_URL` (default `http://localhost:8001`). Tests hit the
live uvicorn process, so the app under test is the one the browser sees. Add
app-specific fixtures below the marker; do not re-create the file.

**Frontend (Playwright)**: `/app/tests/` is pre-scaffolded:
`playwright.config.ts` (canonical: edit the marked lines only; runs desktop
on one worker, `PW_MOBILE=1` switches to mobile),
`fixtures/helpers.ts`, and a `package.json` that resolves
`@playwright/test@1.62.0` (node_modules baked into the image). Write specs into
`tests/e2e/`. Do NOT re-create the config/helpers or install/upgrade playwright:
matching Chromium browsers live at `/pw-browsers`.

The backend lane is pytest: this template's backend is Python, so `vitest` does
not apply to it.

## Pod conventions

This template runs under supervisord in the Emergent agent pod: supersedes any
local-run instructions above.

- Backend, frontend, and `mongod` are each a supervisor program. After code or
  config changes, restart and wait for readiness:

  ```bash
  sudo supervisorctl restart frontend backend
  until curl -sf -o /dev/null http://localhost:3000; do sleep 2; done
  ```

- Status, only after a restart you triggered:
  `sudo supervisorctl status frontend backend`. Logs:
  `/var/log/supervisor/backend.err.log`, `backend.out.log`,
  `frontend.err.log`.
- App in a browser: the pod's preview URL (frontend, port `3000`). Backend API
  directly at port `8001`.
- `mongod` runs locally in the pod (`--bind_ip_all`); `MONGO_URL` in
  `backend/.env` points at `localhost`, no separate Mongo container.
- Both dev servers hot-reload on file edits (uvicorn `--reload` for the backend,
  Vite HMR for the frontend); no rebuild step needed for normal iteration. A
  restart is still needed after changing `.env`, `requirements.txt`, or
  `vite.config.ts`.
