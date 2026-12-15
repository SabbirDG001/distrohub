# DistroHub

Distribution center management system for a fictional electronics brand (learning/portfolio project). Build plan: [docs/PHASES.md](docs/PHASES.md).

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
