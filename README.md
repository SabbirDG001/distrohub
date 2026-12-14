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
Also `/health` and `/metrics`. There is no login yet (Phase 3).
