# DistroHub

Distribution center management system for a fictional electronics brand.
Learning/portfolio project. Runs on Docker + a local Kubernetes cluster (kind).
The architecture follows my sketch in docs/sketch.jpg (add it if missing). Every component below is required.
The 10 build phases and the demo checklist are in docs/PHASES.md.

## Architecture (all required)
- Entry: Ingress-NGINX, 2 replicas (the two load balancers)
- Auth: Keycloak (OAuth2/OIDC). Roles: super_admin, warehouse_manager, dealer, delivery
- API gateway service: validates JWT, rate-limits with Redis, routes to backend
- Frontend: React + Vite + TypeScript + Tailwind admin panel
- Backend: Node.js + TypeScript (Express), REST API
- Database: PostgreSQL via CloudNativePG. Writes go to the -rw service, reads (reports, dashboards) to the -ro replica service
- Cache: Redis (dashboard stats, stock counts, rate limits, sessions)
- Files: MinIO (S3 API) for product images, invoice PDFs, CSV uploads. DB stores only file metadata
- Events: Kafka via Strimzi (KRaft mode). Topics: order.placed, stock.updated, shipment.dispatched, stock.low, audit
- Workers: separate Node.js services consuming Kafka (invoice PDF, low-stock alert, CSV import, audit log)
- Monitoring: kube-prometheus-stack (Prometheus + Grafana), Loki + Grafana Alloy for logs
- Every service exposes /health and /metrics, with HTTP request counts labelled by status code (200, 404, 5xx)

## Repo layout
- apps/frontend, apps/gateway, apps/backend, apps/workers
- packages/shared (types, Kafka event schemas)
- deploy/docker-compose.yml (local dev)
- deploy/k8s (manifests + Helm values), deploy/kind-config.yaml
- docs/ (sketch, phases, architecture notes)

## Rules
- Build in phases; finish and test one phase before starting the next
- Every service gets its own Dockerfile (multi-stage, small image, non-root user)
- Config through environment variables; secrets in Kubernetes Secrets, never committed
- Write a short test or a curl check for each feature and run it before saying it's done
- Keep resource requests small: this runs on a 16 GB Windows laptop
- Commit after each working step with a clear message

## Environment (Windows)
- Tools: Node LTS in D:\Dev\tools\nodejs; helm, kind in D:\Dev\tools\bin; npm cache D:\Dev\cache\npm
- Docker Desktop must be running before compose/kind commands
- Keep C: free: nothing new on C:. Python, if ever needed, only in a venv under D:\Dev\venvs

## Working style (keep tokens low)
- One phase per session. Plan first (plan mode, Opus), build after approval (Sonnet) — set by `opusplan` in .claude/settings.json
- Use the ponytail skill for coding: the smallest change that fully solves the phase; no extras beyond the phase prompt
- Read only the files you need; don't re-read files you just wrote
- Trim noisy output: `docker compose logs --tail 50`, `kubectl logs --tail 50`, `npm install --silent`
- At the end of a phase: commit, and add a 3–5 line summary to docs/PROGRESS.md (what works, how to check it, known gaps)
