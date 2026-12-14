# Progress

## Phase 1: repo skeleton and local dev stack
- Works: npm workspaces; compose stack with Postgres primary + streaming replica, Redis, MinIO, Kafka (KRaft) and Keycloak, all healthy.
- Check: see "Local dev stack" in README.md (`up -d --wait`, `ps`, `pg_stat_replication` shows `streaming`).
- Gaps: Keycloak uses its built-in dev DB, lost when its container is removed (Phase 3 imports the realm from a file); MinIO is Chainguard's image (MinIO stopped publishing its own); no replication slot.

## Phase 2: backend and database (write/read split)
- Works: `apps/backend` REST API with migrations + seed; `POST /orders` reserves stock on the primary (row locks), list/report endpoints read from the replica; `/health` and `/metrics`; 4 tests pass.
- Check: README "Backend" section, then `npm test -w @distrohub/backend` and `curl localhost:3000/products`.
- Gaps: no auth; no approve/dispatch/shipment endpoints; serial numbers are not assigned to orders; no pagination (`/orders` returns the latest 100).
