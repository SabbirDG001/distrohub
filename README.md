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

Reads from the replica: `GET /products /warehouses /dealers /stock?warehouse_id= /orders /reports/stock-summary`.
Writes to the primary: `POST /orders` with `{"dealerId":1,"warehouseId":1,"items":[{"productId":1,"qty":2}]}`.
Every endpoint except `/health` and `/metrics` needs a Keycloak access token.

## Login (Keycloak)

Compose imports the realm `distrohub` from [deploy/keycloak/realm.json](deploy/keycloak/realm.json). After editing that file, reload it with `docker compose -f deploy/docker-compose.yml up -d --force-recreate keycloak`.

Dev-only test users (the password grant is enabled on `distrohub-frontend` so curl and the tests can log in):

| User | Password | Role | Can do |
|---|---|---|---|
| `superadmin` | `dev-superadmin-pw` | super_admin | everything |
| `manager` | `dev-manager-pw` | warehouse_manager | all reads, including `/dealers` and reports |
| `dealer1` / `dealer2` | `dev-dealer1-pw` / `dev-dealer2-pw` | dealer (dealer 1 / 2) | products, warehouses, stock, own orders |
| `driver` | `dev-driver-pw` | delivery | products, warehouses |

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
