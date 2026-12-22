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

## Phase 5: frontend admin panel
- Works: `apps/frontend` (React + Vite + Tailwind) signs in with Keycloak (PKCE) and calls only the gateway (now with CORS); role-based menus for all 7 screens; dealers place orders, staff approve and dispatch them; 10 backend + 3 gateway tests and the frontend build pass; all five users checked in a browser.
- Check: README "Frontend" section (run backend, gateway and `npm run dev -w @distrohub/frontend`, open :5173).
- Gaps: placeholder product images until Phase 6; no cancel/deliver actions or pagination; seed has no past orders, so the sales chart starts empty; report days are UTC; light theme only; no frontend tests or Dockerfile (Phase 7).

## Phase 6: MinIO files, Kafka events and workers
- Works: product image and CSV upload via presigned MinIO URLs (DB keeps key, size, type); backend publishes Kafka events (`packages/shared`); `apps/workers` makes invoice/challan PDFs, low-stock notifications, CSV imports and the audit log, with retry and a `dead-letter` topic; 14 backend + 3 gateway + 8 workers tests pass.
- Check: README "Files, events and workers" section; run the workers with `npm start -w @distrohub/workers` (health and metrics on :3100).
- Gaps: no outbox (an event is lost if Kafka is down right after commit); upload size is checked only after the PUT; CSV import does not change stock; no notifications screen; `auth.test.ts` fails on the first run after a fresh seed (no orders yet), passes on the next.

## Phase 7: Docker images and the kind cluster
- Works: non-root multi-stage images (frontend 92 MB, gateway 283 MB, backend 305 MB, workers 295 MB), each healthy when run alone; `deploy/cluster-up.ps1` creates the 3-node kind cluster with 2 Ingress-NGINX replicas and loads the images; re-runnable; `auth.test.ts` no longer needs existing orders (14 backend tests pass after a fresh seed).
- Check: `pwsh deploy/cluster-up.ps1`, then `kubectl get pods -n ingress-nginx` (2 Running), `docker exec distrohub-worker crictl images` (4 distrohub images) and `curl localhost` (404).
- Gaps for Phase 8: the frontend calls `/api` and `/auth`, so the Ingress must strip `/api` and Keycloak needs `KC_HTTP_RELATIVE_PATH=/auth` plus `http://localhost/*` redirect URIs; raise Docker Desktop to 10–12 GB first; Ingress-NGINX is retired upstream (kept: fixed architecture).

## Phase 8: everything on Kubernetes
- Works: `deploy/k8s-up.ps1` (re-runnable) deploys CloudNativePG (primary + replica), Strimzi Kafka, Redis, MinIO, Keycloak and the apps to namespace `distrohub` behind http://localhost (`/`, `/api`, `/auth`; files on http://minio.localhost), with backend HPA; order → approve → dispatch → PDFs checked in a browser; the app survived deleting an ingress pod; nodes use about 6 GB.
- Check: `pwsh deploy/cluster-up.ps1`, `pwsh deploy/k8s-up.ps1`, then `kubectl get pods,hpa -n distrohub` and `kubectl top nodes`.
- Gaps: dev secrets are inline in the script; Keycloak uses its dev DB and Redis has no volume; one Kafka node; the first run can time out on slow image pulls (re-run it); Compose and the cluster keep separate data.

## Phase 9: monitoring, logs and alerts
- Works: `pwsh deploy/monitoring-up.ps1` (re-runnable) installs kube-prometheus-stack, Loki (single binary) and Alloy into `monitoring` (about 1 GB; nodes total ~7 GB); Prometheus scrapes gateway, backend, workers and Postgres; dashboard `DistroHub` (JSON in `deploy/k8s/monitoring`) shows 2xx/4xx/404/5xx, latency, Kafka lag, Redis hit rate, DB connections, pod restarts and a Loki logs panel; the backend now passes `X-Request-Id` to Kafka, so one request ID finds gateway, backend and worker lines; alerts `High5xxRate` (fired with the backend at 0) and `NotFoundSpike`.
- Check: `kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80`, open http://localhost:3000/d/distrohub, login `admin` / `dev-grafana-pw`; type a request ID into "Request ID". Prometheus: port-forward `svc/kube-prometheus-stack-prometheus 9090:9090`, then /targets and /alerts.
- Gaps: Prometheus/Loki data is lost on pod restarts of Prometheus (emptyDir, 2 d); Alertmanager has no receiver; Grafana 13 spun at several CPU cores with SQLITE_BUSY errors until its alerting and live features were turned off and it got a 512Mi/0.5 CPU limit (now ~20m CPU); both alerts fired in tests (`NotFoundSpike` after a ~3 min burst of 404s); metrics-server memory limit raised to 128Mi (it restarted at 64Mi); Alloy reads logs through the Kubernetes API and only covers namespace `distrohub`.

## Phase 10: load test and demo polish
- Works: `tests/load/orders.js` + `run.ps1` (k6 from the `grafana/k6` image via `host.docker.internal`; raises the gateway limit to 10000/min for the run only; `-Quick` is a 100 s run for the demo: 10,073 requests, 0% failed, p95 45 ms, backend 2 -> 4 pods in ~20 s). Reference run, 10 VUs, 3.5 min: 18,971 requests, p95 71 ms, 4.4% failed (all 429), backend HPA 2 -> 4 pods and back to 2 afterwards; Grafana shows the spike (`docs/screenshots/grafana-load.png`).
- Docs: `docs/ARCHITECTURE.md` (Mermaid system + order-flow diagrams); README has screenshots, a load-test section and a 5-minute demo script covering the checklist (items checked this session are ticked in `docs/PHASES.md`).
- Check: `pwsh tests/load/run.ps1`, with `kubectl get hpa backend -n distrohub -w` and the Grafana dashboard open.
- Gaps: a run uses up the small seed stock (later orders get 409) and leaves ~1,600 orders, so reseed after it (README); after the load the old backend pods kept using ~55m CPU while idle (unexplained, a rollout restart cleared it), which blocked scale-down until then; driver login, the image/PDF files in MinIO and the 5xx alert were not re-checked this phase (done in Phases 6, 8, 9).

## Explainer site (docs/site)
- Works: `docs/site/index.html` (clickable left-to-right architecture diagram, info box per component with demo commands, 7-step "Follow one order") and `docs/site/api.html` (Swagger UI over `docs/openapi.yaml`, OpenAPI 3.1, 17 operations, passes `redocly lint` with 0 errors). Both open from file:// or any static web server; `spec.js` is generated from the YAML by `node docs/site/build-spec.mjs`. "Try it out" checked with a call from a file:// page after `kubectl set env deploy/gateway -n distrohub CORS_ORIGIN=null` (restored with `CORS_ORIGIN-`).
- Check: open both files; `node docs/site/build-spec.mjs` after any spec change.
- Gaps: Swagger UI and js-yaml are vendored in `docs/site/vendor` (about 1.6 MB); the gateway's CORS allows only `http://localhost`, so Try it out needs that one `kubectl` command; 21 style warnings from redocly (no operationIds, no license).
