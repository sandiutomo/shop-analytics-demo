# Last session — saved 2026-12-10 (~01:20, before Mac restart)

## State
- Work complete + verified. All edits on disk. Safe to restart; processes will die, restart commands below.

## Done this session
1. Restored dead MongoDB (brew `launchctl bootstrap` failed w/ I/O error). Manual start works:
   `nohup /opt/homebrew/opt/mongodb-community/bin/mongod --config /opt/homebrew/etc/mongod.conf >/opt/homebrew/var/log/mongodb/output.log 2>&1 &`
   Backend (uvicorn :8001) reconnects lazily — no backend restart needed after Mongo up.
2. Tier-1 gate all green:
   - Curl smoke: GET /api/config, POST+GET order (math verified), negatives 404/400/422.
   - Frontend: `tsc -b` clean, oxlint warnings only (pre-existing), vitest 115/115, `vite build` clean (dist hashes unchanged).
   - Backend: pytest 15/15 (live-server lane, config restored after).
   - Browser: NEW `tests/e2e/happy-path.spec.ts` passes (2.3s) — shop→product→cart→SANDBOX10 coupon→checkout→receipt ORD-20261209-OS5G6O. Fixes baked in: wait for consent banner render race; collapse EventDock (`event-dock-collapse-button`) so it can't intercept clicks.
3. Audited 01:01 batch (GuidedDemoScripts/Config/Insights/EventDock): coach→dock panel pulse (identity/consent/adblock; replay no-pulse), scroll targets (`nav-consent-button`, `config-conflict-warnings`, `config-confirm-button`) all resolve. Consistent with SPEC.
4. SPEC drift fix: coupon `SANDBOX10` (10% off, PPN on discounted subtotal, invalid→422) documented in flow/currency/POST-orders lines of `memory/SPEC.md`.
5. Installed `tests/node_modules` (`@playwright/test@1.62.0` via npm; chromium-headless-shell-1234 downloaded to `~/Library/Caches/ms-playwright`). Removed stray `tests/package-lock.json` (yarn.lock is canonical there). Both ignored by .gitignore paths already present.

## Environment quirks (important after restart)
- No `yarn`, no `docker` on this Mac. Use `frontend/node_modules/.bin/{tsc,oxlint,vitest,vite}` directly, or `npx` from frontend/.
- Backend runs from `backend/.venv/bin/uvicorn server:app --host 127.0.0.1 --port 8001` (was PID 55640, started Dec 9 23:19 — includes 23:15 model edits).
- Frontend Vite :3000 was PID 29869 from Dec 9 — HMR picks up all src changes; no restart needed for code edits.
- Saved demo stack in Mongo: ga4 + fbpixel + tiktok, require_consent=true. Preserved through all tests.

## Restart sequence after reboot
```bash
cd "/Users/sandiutomo/Desktop/02 web-development/shop-analytics-demo-main"
nohup /opt/homebrew/opt/mongodb-community/bin/mongod --config /opt/homebrew/etc/mongod.conf >>/opt/homebrew/var/log/mongodb/output.log 2>&1 &
cd backend && .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8001 &
cd ../frontend && ./node_modules/.bin/vite &
# verify: curl localhost:3000/shop (200), curl localhost:8001/api/status (200 [])
```

## Repo migrated SHA-256 → SHA-1 (2026-12-10)
- Root cause of Vercel clone failures: GitHub repo was SHA-256 object format; Vercel's clone (and older `actions/checkout`) can't read it. Workarounds existed (tarball download in Actions); native Vercel Git deploys/previews always failed at clone.
- Converted via `git fast-export --all | git fast-import` into new repo; tree/modes/authors/dates/content verified identical (23 commits). Created `shop-analytics-demo-sha1`, set fresh Vercel token secret (new token `github-actions-shop-analytics-demo` created via dashboard — CLI/API token creation is blocked: API `/v2/tokens` 404, CLI "Cannot create tokens for this app"; CLI OAuth token expires ~10h, unusable as secret) + org/project IDs. Deploy from temp repo proven (1m39s), then deleted old repo, renamed temp → `shop-analytics-demo`, rebuilt local `.git` as SHA-1.
- New commit hashes (SHA-1): HEAD `e40a2e8` = old `f070c2c`. Old token `tokenshopanalyticsdemo` on Vercel is orphaned (secret died with old repo) — revoke in dashboard when convenient.
- If Vercel native deploys wanted: reconnect Git integration in Vercel dashboard for the new repo (OAuth click, dashboard-only). Actions deploy path unaffected either way.

## Open threads / next actions
- None pending. Optional: single-bundle chunk-size warning (1.1MB JS) — code-splitting deferred, demo app.
- Run e2e anytime: `cd tests && ./node_modules/.bin/playwright test` (needs stack up + dummyjson.com reachable).
- Not a git repo (`git status` fails) — if versioning wanted, `git init` first.
