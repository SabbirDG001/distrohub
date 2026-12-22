# DistroHub

Distribution center management system for a fictional electronics brand (learning/portfolio project). Build plan: [docs/PHASES.md](docs/PHASES.md). System diagram and order flow: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

React admin panel, API gateway (JWT + Redis rate limit), Express backend on PostgreSQL (write primary, read replica), Redis cache, MinIO files, Kafka events with workers, Keycloak login. It runs on a local kind cluster behind two Ingress-NGINX pods and is watched with Prometheus, Grafana and Loki.

**Explainer site:** an [interactive architecture diagram](docs/site/index.html) with click-for-details boxes and a "Follow one order" walkthrough, and the [API reference](docs/site/api.html) (Swagger UI over [docs/openapi.yaml](docs/openapi.yaml)). It is plain static files with no build step and no internet needed (Swagger UI is in `docs/site/vendor`). Open `docs/site/index.html` directly, or serve the `docs` folder from any web server (for example `npx serve docs`, then open `/site/`). After editing the YAML run `node docs/site/build-spec.mjs`. "Try it out" needs the cluster running and one `kubectl set env` command, shown on the page.

| Dealer: place orders | Manager: approve and dispatch |
|---|---|
| ![Dealer orders](docs/screenshots/dealer-orders.png) | ![Manager approves](docs/screenshots/manager-order-approve.png) |

| Manager menus | Super admin menus (adds Audit log) |
|---|---|
| ![Manager dashboard](docs/screenshots/manager-dashboard.png) | ![Super admin dashboard](docs/screenshots/superadmin-dashboard.png) |

## Local dev stack

Needs Docker Desktop running.

```powershell
Copy-Item deploy/.env.example deploy/.env
```

```powershell
docker compose -f deploy/docker-compose.yml up -d --wait
```

```powershell
docker compose -f deploy/docker-compose.yml ps
```

All six services should show `(healthy)`. Ports are bound to localhost only; logins come from `deploy/.env`.

| Service | Address | Login |
|---|---|---|
| PostgreSQL primary (writes) | `localhost:5432`, database `distrohub` | `distrohub` / `POSTGRES_PASSWORD` |
| PostgreSQL replica (read-only) | `localhost:5433` | same as primary |
| Redis | `localhost:6379` | none |
| MinIO API / console | `localhost:9000` / http://localhost:9001 | `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` |
| Kafka | `localhost:9094` (from containers: `kafka:9092`) | none |
| Keycloak | http://localhost:8080 | `admin` / `KEYCLOAK_ADMIN_PASSWORD` |

Check replication (should print `streaming`):

```powershell
docker compose -f deploy/docker-compose.yml exec postgres-primary psql -U distrohub -tAc "select state from pg_stat_replication"
```

Stop (data is kept):

```powershell
docker compose -f deploy/docker-compose.yml down
```

Reset (**deletes all local data**; needed after changing database passwords):

```powershell
docker compose -f deploy/docker-compose.yml down -v
```

## Backend (apps/backend)

With the compose stack up (Node 24+ runs the TypeScript directly):

```powershell
npm install
Copy-Item apps/backend/.env.example apps/backend/.env
npm run migrate -w @distrohub/backend
npm run seed -w @distrohub/backend   # wipes and reloads sample data
npm start -w @distrohub/backend      # http://localhost:3000
npm test -w @distrohub/backend       # places real test orders in the dev DB
```

Reads from the replica: `GET /products /warehouses /dealers /stock?warehouse_id= /orders /shipments /audit /reports/stock-summary /reports/sales`.
Writes to the primary: `POST /orders` with `{"dealerId":1,"warehouseId":1,"items":[{"productId":1,"qty":2}]}`, then `POST /orders/:id/approve` and `POST /orders/:id/dispatch` (staff).
Every endpoint except `/health` and `/metrics` needs a Keycloak access token.

## Login (Keycloak)

Compose imports the realm `distrohub` from [deploy/keycloak/realm.json](deploy/keycloak/realm.json). After editing that file, reload it with `docker compose -f deploy/docker-compose.yml up -d --force-recreate keycloak`.

Dev-only test users (the password grant is enabled on `distrohub-frontend` so curl and the tests can log in):

| User | Password | Role | Can do |
|---|---|---|---|
| `superadmin` | `dev-superadmin-pw` | super_admin | everything |
| `manager` | `dev-manager-pw` | warehouse_manager | all reads, including `/dealers` and reports |
| `dealer1` / `dealer2` | `dev-dealer1-pw` / `dev-dealer2-pw` | dealer (dealer 1 / 2) | products, warehouses, stock, own orders |
| `driver` | `dev-driver-pw` | delivery | products, warehouses, shipments |

Check the roles with the backend running:

```powershell
$t = (curl.exe -s -d grant_type=password -d client_id=distrohub-frontend -d username=dealer1 -d password=dev-dealer1-pw http://localhost:8080/realms/distrohub/protocol/openid-connect/token | ConvertFrom-Json).access_token
```

```powershell
curl.exe -i http://localhost:3000/orders   # 401: no token
```

```powershell
curl.exe -i -H "Authorization: Bearer $t" http://localhost:3000/reports/stock-summary   # 403: dealer on a staff endpoint
```

```powershell
curl.exe -i -H "Authorization: Bearer $t" http://localhost:3000/orders   # 200: only dealer 1's orders
```

## Gateway (apps/gateway)

The API entry on `http://localhost:4000`: checks the token, limits each user to `RATE_LIMIT` requests per minute (429), sets `X-Request-Id` and proxies to the backend. Start the backend first (its `.env` needs `REDIS_URL`, see `.env.example`).

```powershell
Copy-Item apps/gateway/.env.example apps/gateway/.env
npm start -w @distrohub/gateway      # another terminal: npm start -w @distrohub/backend
npm test -w @distrohub/gateway
```

```powershell
$t = (curl.exe -s -d grant_type=password -d client_id=distrohub-frontend -d username=superadmin -d password=dev-superadmin-pw http://localhost:8080/realms/distrohub/protocol/openid-connect/token | ConvertFrom-Json).access_token
```

```powershell
curl.exe -i http://localhost:4000/orders   # 401: no token
```

Run twice within 30 seconds: `X-Cache: MISS`, then `HIT`.

```powershell
curl.exe -s -D - -o NUL -H "Authorization: Bearer $t" http://localhost:4000/reports/stock-summary
```

The same ID appears in the gateway's and the backend's log.

```powershell
curl.exe -i -H "Authorization: Bearer $t" -H "X-Request-Id: demo-123" http://localhost:4000/orders
```

A burst: 100 × 200, then 429.

```powershell
1..105 | ForEach-Object { curl.exe -s -o NUL -w "%{http_code}`n" -H "Authorization: Bearer $t" http://localhost:4000/products } | Group-Object | Select-Object Name, Count
```

## Frontend (apps/frontend)

The admin panel on `http://localhost:5173`. It talks only to the gateway and signs in through Keycloak (Authorization Code + PKCE). With the compose stack up, each command in its own terminal:

```powershell
npm start -w @distrohub/backend
```

```powershell
npm start -w @distrohub/gateway
```

```powershell
npm run dev -w @distrohub/frontend
```

Open http://localhost:5173 and sign in with a user from the [Login](#login-keycloak) table; "Sign out" switches users. Menus per role:

| Role | Menus |
|---|---|
| super_admin | Dashboard, Products, Stock, Orders, Shipments, Dealers, Audit log |
| warehouse_manager | Dashboard, Products, Stock, Orders, Shipments, Dealers |
| dealer | Products, Stock, Orders (own; can place) |
| delivery | Products, Shipments |

Try the flow: `dealer1` places an order, `manager` approves then dispatches it on Orders, `driver` sees the shipment.

## Files, events and workers (apps/workers)

Uploads never pass through the API: `POST /uploads` (staff) returns a presigned MinIO URL, the browser `PUT`s the file there, then `POST /products/:id/image` or `POST /imports` records its key, size and type. The backend publishes `order.placed`, `stock.updated`, `shipment.dispatched`, `stock.low` and `audit` to Kafka (payloads in `packages/shared`); the workers consume them.

| Consumer group | Topic | Does |
|---|---|---|
| distrohub.invoice | order.placed, shipment.dispatched | invoice / delivery challan PDF in MinIO (`invoices/`, `challans/`) |
| distrohub.low-stock | stock.low | log line and a `notifications` row |
| distrohub.csv-import | import.requested | products and serial numbers from the CSV |
| distrohub.audit | audit | the `audit_log` rows |

A failing message is tried 3 times, then copied to `dead-letter` with the reason in its headers.

After `npm install`, update an existing setup (`apps/backend/.env` needs the new `KAFKA_BROKERS` and `MINIO_*` lines from `.env.example`):

```powershell
docker compose -f deploy/docker-compose.yml up -d --wait
```

```powershell
npm run migrate -w @distrohub/backend
```

```powershell
Copy-Item apps/workers/.env.example apps/workers/.env
```

```powershell
npm start -w @distrohub/workers
```

The workers serve `/health` and `/metrics` on http://localhost:3100. `WORKERS=audit,invoice` in the env runs only some consumers.
`npm test -w @distrohub/workers` needs the compose stack and a seeded database.

CSV format (first line exactly as shown; `serial` and `warehouse_id` may be empty; no quoted fields):

```text
model,category,price,serial,warehouse_id
FrostLine 420L,fridge,61000,FL420-0001,1
```

Read the dead-letter topic:

```powershell
docker compose -f deploy/docker-compose.yml exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic dead-letter --from-beginning --timeout-ms 10000 --property print.headers=true
```

## Kubernetes (kind)

Needs Docker Desktop with about 8 GB. `pwsh deploy/cluster-up.ps1` (cluster, Ingress-NGINX x2, images), then `pwsh deploy/k8s-up.ps1` (stops the Compose stack and deploys everything into namespace `distrohub`). Both are safe to re-run.

Open http://localhost and log in with the users above; files are served from http://minio.localhost. Compose and the cluster keep separate data.

## Load test (k6)

`tests/load/orders.js` logs in as `dealer1` and `dealer2` (the dev password grant) and loops: place a 1-unit order, list orders, read stock. k6 runs from the `grafana/k6` Docker image, so nothing is installed on Windows. In the container, `http://host.docker.internal` reaches the kind ingress on host port 80. Keycloak pins its issuer to `http://localhost/auth`, so tokens fetched through that host still pass the gateway and backend checks.

```powershell
pwsh tests/load/run.ps1            # 10 VUs, 3.5 minutes
pwsh tests/load/run.ps1 -Quick     # 100 seconds, for the demo
pwsh tests/load/run.ps1 -Vus 5     # lighter
pwsh tests/load/run.ps1 -Smoke     # 1 VU, 20 seconds
```

`run.ps1` raises the gateway's per-user limit from 100 to 10000 requests/minute for the run (`kubectl set env`) and always puts it back. At 100/min a dealer could send only about 1.7 requests a second, far too little to load the backend. The reference run below used 3000, where five VUs per dealer sometimes passed the limit and about 4% of requests got **429**; at 10000 (now in `run.ps1`) a 100-second `-Quick` run had 0% failed. To see 429s in Grafana, run the burst from the demo (0:45).

Seeing it:

- **Grafana** (`kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80`, http://localhost:3000/d/distrohub, `admin` / `dev-grafana-pw`): "Requests per second" shows the 2xx rise; 429s count in the yellow "4xx (not 404)" series, and 409 (out of stock) too. The latency, Redis hit rate and DB connection panels move at the same time.
- **HPA**: `kubectl get hpa backend -n distrohub -w`. At 80% then 350% of the 70% target the backend went 2 -> 3 -> 4 pods within a minute. After the run the HPA waits out its 5-minute stabilization window, then returns to 2 (about 11 minutes after the end of the run in the reference run).

![Grafana during the load test](docs/screenshots/grafana-load.png)

![HPA scaling up and back down](docs/screenshots/hpa.png)

Result of the reference run (10 VUs, 3.5 minutes):

| | |
|---|---|
| requests | 18,971 (about 90/s) |
| p95 latency | 71 ms (threshold 1000 ms) |
| failed requests (HTTP 429) | 4.4% (threshold 5%) |
| orders placed (201) / out of stock (409) | about 1,650 / 4,700 |
| backend pods | 2 -> 4 |

**The test uses up the seed stock** (the seed is small, so later orders get 409) and leaves about 1,600 orders in the database. Reset before a demo (this wipes all cluster data and re-creates the seed):

```powershell
kubectl delete job db-init -n distrohub; kubectl apply -f deploy/k8s/db-init-job.yaml; kubectl wait -n distrohub --for=condition=Complete job/db-init --timeout=3m; kubectl exec -n distrohub deploy/redis -- redis-cli flushdb
```

## 5-minute demo

Start: `pwsh deploy/cluster-up.ps1`, `pwsh deploy/k8s-up.ps1`, `pwsh deploy/monitoring-up.ps1`, then in a separate window `kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80`. Open http://localhost and Grafana http://localhost:3000/d/distrohub (log in `admin` / `dev-grafana-pw`) in two tabs, and close the Grafana tab when done. The demo needs stock, so start from fresh data (the reset command in "Load test") if you ran k6 before. Set up a token helper (PowerShell):

```powershell
function Get-Token($u) { (Invoke-RestMethod http://localhost/auth/realms/distrohub/protocol/openid-connect/token -Method Post -Body @{grant_type='password';client_id='distrohub-frontend';username=$u;password="dev-$u-pw"}).access_token }
```

**0:00 Login and roles (OAuth).** Sign out and in at http://localhost as `dealer1` (menus: Products, Stock, Orders), `manager` (adds Dashboard, Shipments, Dealers) and `superadmin` (adds Audit log). Password is `dev-<user>-pw`.

**0:45 Two load balancers and the gateway.** Delete one ingress pod; the page keeps loading. Then no token gives 401 and a burst gives 429:

```powershell
kubectl get pods -n ingress-nginx
```

```powershell
kubectl delete pod -n ingress-nginx (kubectl get pods -n ingress-nginx -o name | Select-Object -First 1); 1..5 | ForEach-Object { (Invoke-WebRequest http://localhost/ ).StatusCode }
```

```powershell
(Invoke-WebRequest http://localhost/api/products -SkipHttpErrorCheck).StatusCode
```

```powershell
$h = @{Authorization="Bearer $(Get-Token dealer2)"}; 1..120 | ForEach-Object { (Invoke-WebRequest http://localhost/api/products -Headers $h -SkipHttpErrorCheck).StatusCode } | Group-Object | Select-Object Count, Name
```

**1:30 Order flow, Kafka and workers.** As `dealer1` place an order in the UI (Orders, choose product, Place order); as `manager` approve it, then dispatch it. Then show the workers' invoice and challan messages and the audit log (as `superadmin`, Audit log screen, or the second command):

```powershell
kubectl logs -n distrohub deploy/workers --tail 30 | Select-String "invoice"
```

```powershell
Invoke-RestMethod http://localhost/api/audit -Headers @{Authorization="Bearer $(Get-Token superadmin)"} | Select-Object -First 5 | Format-Table actor, action, entity_id
```

The PDFs are `invoices/order-<id>.pdf` and `challans/...` in the MinIO bucket `distrohub` (files are served from http://minio.localhost with presigned URLs); the database keeps only key, size and type.

**2:30 Database and cache.** Primary and replica, and the cache:

```powershell
kubectl get pods -n distrohub -l cnpg.io/cluster
```

```powershell
kubectl get svc -n distrohub | Select-String "pg-r"
```

As `manager`, open the Dashboard twice (the second visit is faster). In Grafana the "Redis cache hit rate" panel rises. Writes go to `pg-rw`, dashboards and reports read `pg-ro`.

**3:15 Monitoring and logs.** In Grafana, look at the 2xx, 404 and 5xx request panel. Place an order from the command line and print its request ID; paste it into the "Request ID" box (set the time range to the last 15 minutes) and the logs panel shows the gateway, backend and worker lines for that one order (the order also shows in the audit log and as an invoice in MinIO):

```powershell
(Invoke-WebRequest http://localhost/api/orders -Method Post -ContentType application/json -Body '{"dealerId":1,"warehouseId":1,"items":[{"productId":1,"qty":1}]}' -Headers @{Authorization="Bearer $(Get-Token dealer1)"}).Headers["X-Request-Id"]
```

**3:45 Load test (100 seconds).** Run the quick k6 test in this window and watch the HPA in a second one; the backend goes from 2 to 4 pods within about 20 seconds, and the Grafana request panel shows the spike:

```powershell
pwsh tests/load/run.ps1 -Quick
```

```powershell
kubectl get hpa backend -n distrohub -w
```

The k6 summary prints requests, failed rate and p95. The backend stays at 4 pods for about 5 more minutes before the HPA scales it back down. Reset the data afterwards (see "Load test").

**Extra: 5xx alert (optional, needs about 2 minutes of waiting).** Stop the backend, send a few requests, and watch `High5xxRate` fire in Prometheus (`kubectl port-forward -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090`, http://localhost:9090/alerts). Restore it after:

```powershell
kubectl scale deploy/backend -n distrohub --replicas=0
```

```powershell
1..30 | ForEach-Object { (Invoke-WebRequest http://localhost/api/products -Headers @{Authorization="Bearer $(Get-Token dealer1)"} -SkipHttpErrorCheck).StatusCode } | Group-Object
```

```powershell
kubectl scale deploy/backend -n distrohub --replicas=2
```

Stop the port-forwards (Ctrl+C) and close the Grafana tab when finished.
