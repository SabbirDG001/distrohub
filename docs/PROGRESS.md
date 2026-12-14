# Progress

## Phase 1: repo skeleton and local dev stack
- Works: npm workspaces; compose stack with Postgres primary + streaming replica, Redis, MinIO, Kafka (KRaft) and Keycloak, all healthy.
- Check: see "Local dev stack" in README.md (`up -d --wait`, `ps`, `pg_stat_replication` shows `streaming`).
- Gaps: Keycloak uses its built-in dev DB, lost when its container is removed (Phase 3 imports the realm from a file); MinIO is Chainguard's image (MinIO stopped publishing its own); no replication slot; docs/sketch.jpg is still missing.
