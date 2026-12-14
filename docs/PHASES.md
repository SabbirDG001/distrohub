# Build phases

Phases 1–6 use Docker Compose; phases 7–9 move everything to Kubernetes (kind). One session per phase: plan, approve, build, test, commit.

## Phase 1 — Repo skeleton and local dev stack
Read CLAUDE.md and docs/sketch.jpg. Create the monorepo layout from CLAUDE.md with npm workspaces. Add deploy/docker-compose.yml with PostgreSQL (one primary + one streaming replica), Redis, MinIO, Kafka (KRaft, single node) and Keycloak. Add a README section explaining how to start it. Start it and show me every container is healthy.

## Phase 2 — Backend and database (write/read split)
Build apps/backend. Data model: products (model, category, price, image_key), serial_numbers, warehouses, stock (per warehouse), dealers, orders + order_items, shipments, audit_log. Use migrations and a seed script with realistic sample data (fridges, TVs, ACs, phones; 3 warehouses; 10 dealers). Use two DB connections: writes to the primary, reads for list and report endpoints to the replica. Add /health and /metrics (request count and latency labelled by route and status code). Write tests for placing an order and reserving stock, and run them.

## Phase 3 — Login with Keycloak (OAuth)
Configure Keycloak with a realm "distrohub", a frontend client and the four roles in CLAUDE.md. Export the realm to deploy/keycloak/realm.json so it loads automatically. Create one test user per role. The backend must verify JWTs and enforce roles per endpoint (dealers see only their own orders). Show me curl checks proving a dealer gets 403 on an admin endpoint.

## Phase 4 — API gateway, Redis cache and rate limiting
Build apps/gateway as the API entry for the backend. It validates the JWT, applies a Redis-based rate limit per user (e.g. 100 requests per minute, returns 429), adds a request ID, and proxies to the backend. In the backend, cache dashboard stats and stock counts in Redis with short TTLs, and clear the right keys when stock changes. Expose /metrics on the gateway too. Demonstrate a cache hit vs miss and a 429.

## Phase 5 — Frontend admin panel
Build apps/frontend: React + Vite + TypeScript + Tailwind. Log in through Keycloak. Screens: dashboard (today's orders, stock by warehouse, low-stock list, sales chart), products with images, stock per warehouse, orders (dealer places, manager approves and dispatches), shipments, dealers, audit log. Show only the menus each role is allowed. Clean, modern design. Run it and tell me how to log in as each test user.

## Phase 6 — MinIO files, Kafka events and workers
Add file storage: product image upload and CSV upload go to MinIO through presigned URLs; the DB stores only the key, size and type. Add Kafka: the backend publishes order.placed, stock.updated, shipment.dispatched, stock.low and audit events (schemas in packages/shared). Build apps/workers with four consumers: invoice/challan PDF to MinIO, low-stock alert (log + notification row), bulk CSV import of products and serial numbers, and audit log writer. Use consumer groups and retry with a dead-letter topic. Demonstrate the full order flow end to end.

## Phase 7 — Docker images and the Kubernetes cluster
Write multi-stage Dockerfiles for frontend, gateway, backend and workers. Create deploy/kind-config.yaml (1 control-plane + 2 workers, ports 80/443 mapped). Write a script deploy/cluster-up.ps1 that creates the cluster, installs Ingress-NGINX with 2 replicas, builds the images and loads them into kind. Explain each step as you go.

## Phase 8 — Deploy everything to Kubernetes
Deploy to the kind cluster, all in namespace distrohub: CloudNativePG operator + a cluster with 1 primary and 1 replica; Strimzi operator + a KRaft Kafka cluster and topics; Redis; MinIO; Keycloak with the realm import. Then Deployments + Services for frontend, gateway, backend (2 replicas each) and workers, with readiness/liveness probes on /health, resource requests and limits, ConfigMaps and Secrets. Add an Ingress: / to frontend, /api to gateway, /auth to Keycloak. Add an HPA for the backend. Use Helm values files or plain manifests in deploy/k8s, and keep total memory under 10 GB. Show me kubectl get pods with everything Running.

## Phase 9 — Monitoring, logs and alerts
Install kube-prometheus-stack and Loki + Grafana Alloy into namespace monitoring. Add ServiceMonitors so Prometheus scrapes /metrics from gateway, backend and workers. Create a Grafana dashboard (saved as JSON in deploy/k8s/monitoring) showing requests per second split into 2xx, 4xx (404 separately) and 5xx, latency, Kafka consumer lag, Redis hit rate, DB connections and pod restarts, plus a logs panel from Loki filtered by request ID. Add alert rules for a 5xx rate above 5% and a spike in 404s. Show me how to open Grafana.

## Phase 10 — Load test and demo polish
Add a k6 load test in tests/load that logs in as a dealer and places orders. Run it against the cluster and show me the effect in Grafana and the HPA scaling. Then write docs/ARCHITECTURE.md with a diagram of the system, and a README with screenshots and a 5-minute demo script.

## Demo checklist
- [ ] User + OAuth: log in as each role through Keycloak; each sees different menus
- [ ] Entry + two LBs: 2 ingress-nginx controller pods; delete one and the app keeps working
- [ ] API gateway: no token → 401; a burst → 429
- [ ] Redis cache: dashboard faster on second visit; Grafana shows hit rate
- [ ] FE + BE: dealer places an order; manager approves and dispatches it
- [ ] Images / metadata: uploaded image opens from MinIO; DB row holds only the key
- [ ] DB write / read: Postgres primary and replica pods; reports work when backend scales
- [ ] Kafka + workers: after an order, invoice PDF in MinIO and audit log updated
- [ ] Logs (Loki): search a request ID, see gateway, backend and worker logs together
- [ ] Monitor + Grafana: 2xx, 404 and 5xx counts live
- [ ] 5xx alert: scale backend to 0 for a minute; alert fires
- [ ] Load test: k6 run; HPA adds backend pods
