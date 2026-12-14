# Progress

## Phase 1: repo skeleton and local dev stack
- Works: npm workspaces; compose stack with Postgres primary + streaming replica, Redis, MinIO, Kafka (KRaft) and Keycloak, all healthy.
- Check: see "Local dev stack" in README.md (`up -d --wait`, `ps`, `pg_stat_replication` shows `streaming`).
- Gaps: Keycloak uses its built-in dev DB, lost when its container is removed (Phase 3 imports the realm from a file); MinIO is Chainguard's image (MinIO stopped publishing its own); no replication slot.

## Phase 2: backend and database (write/read split)
- Works: `apps/backend` REST API with migrations + seed; `POST /orders` reserves stock on the primary (row locks), list/report endpoints read from the replica; `/health` and `/metrics`; 4 tests pass.
- Check: README "Backend" section, then `npm test -w @distrohub/backend` and `curl localhost:3000/products`.
- Gaps: no auth; no approve/dispatch/shipment endpoints; serial numbers are not assigned to orders; no pagination (`/orders` returns the latest 100).

## Phase 3: login with Keycloak (OAuth)
- Works: compose imports realm `distrohub` (`deploy/keycloak/realm.json`) with four roles and test users; the backend verifies JWTs and enforces roles per endpoint; dealers see and place only their own orders; 7 tests pass.
- Check: README "Login (Keycloak)" section (401 without token, 403 dealer on a report, 200 own orders), then `npm test -w @distrohub/backend`.
- Gaps: password grant is on for curl/tests (dev only); `delivery` can only read products and warehouses (no shipment endpoints yet); dealers see all warehouse stock; the gateway does not check tokens until Phase 4.

## Phase 4: API gateway, Redis cache and rate limiting
- Works: `apps/gateway` (:4000) checks the JWT, limits each user to 100 requests/min (429), adds `X-Request-Id` and proxies to the backend, with `/health` and `/metrics`; the backend caches `/stock` and `/reports/stock-summary` for 30 s and clears them when an order reserves stock; 9 backend + 2 gateway tests pass.
- Check: README "Gateway" section (401, MISS then HIT, request ID in both logs, 429), then `npm test -w @distrohub/backend` and `-w @distrohub/gateway`.
- Gaps: a read right after an order can re-cache lagging replica data for up to 30 s; fixed-window limit allows 2x bursts at the window edge; no CORS (Phase 5) or Dockerfile (Phase 7).
