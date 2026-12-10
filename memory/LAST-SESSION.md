# Last session — saved 2026-12-10 (~18:20)

## State
- Work complete + verified + committed. Tree clean. Stack running (Mongo, uvicorn :8001, Vite :3000).

## Done this session
1. Closed out the uncommitted batch found on disk (match-data card, GTM EC, conflict-warning restyle/rules, A/B disclaimer boxes, TripleWhale cookies, Countly/Pug/LaunchDarkly logos — full description in commit `4243346` body and `memory/SPEC.md`).
2. Tier-1 gate all green:
   - Frontend: `tsc -b` clean, oxlint warnings only (pre-existing), vitest 169 passed / 1 skipped, `vite build` clean (1.19MB chunk warning only).
   - Backend: pytest 21/21.
   - Browser: e2e `tests/e2e/happy-path.spec.ts` passes (purchase journey, 17s).
3. `design-mockups/` (scratch PNGs/HTML mockups) added to `.gitignore` — files stay on disk, never commit.
4. Committed `4243346` on `main` (24 files). Previous HEAD `9122074`.

## Environment (unchanged from earlier note)
- No `yarn`, no `docker`. Use `frontend/node_modules/.bin/{tsc,oxlint,vitest,vite}` directly.
- Mongo manual start: `nohup /opt/homebrew/opt/mongodb-community/bin/mongod --config /opt/homebrew/etc/mongod.conf >>/opt/homebrew/var/log/mongodb/output.log 2>&1 &`
- Backend: `backend/.venv/bin/uvicorn server:app --host 127.0.0.1 --port 8001`. Frontend: `frontend/node_modules/.bin/vite` (:3000).
- Verify: `curl localhost:3000/shop` 200, `curl localhost:8001/api/status` 200 `[]`.

## Open threads / next actions
- None pending. Optional: single-bundle chunk-size warning (1.19MB JS) — code-splitting deferred, demo app.
- Optional: reconnect Vercel Git integration for native deploys (dashboard-only OAuth click; Actions deploy path unaffected). Old Vercel token `tokenshopanalyticsdemo` orphaned — revoke in dashboard when convenient.
- Run e2e anytime: `cd tests && ./node_modules/.bin/playwright test` (needs stack up + dummyjson.com reachable).
