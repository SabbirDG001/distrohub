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
