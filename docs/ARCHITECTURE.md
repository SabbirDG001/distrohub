# DistroHub architecture

Everything runs in a local kind cluster (3 nodes). App pods live in namespace `distrohub`, monitoring in `monitoring`.

## System

```mermaid
flowchart TB
  user([Browser: super_admin, warehouse_manager, dealer, delivery])

  subgraph entry[Entry]
    lb1[ingress-nginx pod 1]
    lb2[ingress-nginx pod 2]
  end

  subgraph app[namespace distrohub]
    fe[Frontend x2<br/>React + Vite + Tailwind]
    kc[Keycloak<br/>OAuth2 / OIDC]
    gw[Gateway x2<br/>JWT check, rate limit, request ID]
    be[Backend x2-4 HPA<br/>Express REST]
    redis[(Redis<br/>rate limits, stock and dashboard cache)]
    pgrw[(Postgres primary<br/>service pg-rw)]
    pgro[(Postgres replica<br/>service pg-ro)]
    minio[(MinIO S3<br/>images, invoice PDFs, CSVs)]
    subgraph kafka[Kafka via Strimzi, KRaft]
      t1[order.placed]
      t2[stock.updated]
      t3[shipment.dispatched]
      t4[stock.low]
      t5[audit]
    end
    subgraph workers[Workers, separate consumer groups]
      w1[invoice PDF]
      w2[low-stock alert]
      w3[CSV import]
      w4[audit log writer]
    end
  end

  subgraph mon[namespace monitoring]
    prom[Prometheus]
    graf[Grafana]
    loki[Loki]
    alloy[Alloy]
  end

  user --> lb1 & lb2
  lb1 & lb2 -- "/" --> fe
  lb1 & lb2 -- "/auth" --> kc
  lb1 & lb2 -- "/api" --> gw
  gw -. "verify JWT keys" .-> kc
  gw -- "counters" --> redis
  gw --> be
  be -- "writes" --> pgrw
  be -- "reads, reports" --> pgro
  pgrw -. "streaming replication" .-> pgro
  be -- "cache" --> redis
  be -- "presigned URLs" --> minio
  user -- "PUT / GET via presigned URL" --> minio
  be -- "publish" --> kafka
  t1 & t3 --> w1
  t4 --> w2
  w3 -. "import.requested" .- kafka
  t5 --> w4
  w1 --> minio
  w1 & w2 & w3 & w4 --> pgrw

  gw & be & workers -- "/metrics" --> prom
  prom --> graf
  alloy -- "pod logs" --> loki
  loki --> graf
```

Every service exposes `/health` and `/metrics`; `http_requests_total` is labelled by route and `status_code` (200, 404, 5xx...). The dashboards and the `High5xxRate` and `NotFoundSpike` alerts are built on it.

## Order flow (the demo)

```mermaid
sequenceDiagram
  actor D as Dealer
  actor M as Manager
  participant I as Ingress-NGINX
  participant K as Keycloak
  participant G as Gateway
  participant R as Redis
  participant B as Backend
  participant P as Postgres (-rw)
  participant Q as Kafka
  participant W as Workers
  participant S as MinIO

  D->>I: sign in (PKCE)
  I->>K: /auth
  K-->>D: JWT (iss http://localhost/auth/realms/distrohub)
  D->>I: POST /api/orders + Bearer JWT
  I->>G: /orders
  G->>G: verify JWT, add X-Request-Id
  G->>R: INCR rate-limit counter (429 above 100/min)
  G->>B: POST /orders
  B->>P: reserve stock + insert order (one transaction)
  B->>R: clear stock and dashboard cache keys
  B->>Q: order.placed, stock.updated, audit (stock.low if needed)
  B-->>D: 201 order
  Q->>W: order.placed
  W->>S: invoices/order-N.pdf
  Q->>W: audit
  W->>P: audit_log row
  M->>G: POST /orders/N/approve
  G->>B: approve (audit event)
  M->>G: POST /orders/N/dispatch
  G->>B: dispatch (shipment row)
  B->>Q: shipment.dispatched, audit
  Q->>W: shipment.dispatched
  W->>S: challans/order-N.pdf
```

## Notes

- **Write / read split:** the backend has two pools. `POST` endpoints use the CloudNativePG `pg-rw` service (primary); list, dashboard and report `GET`s use `pg-ro` (replica).
- **Cache:** `/stock` and `/reports/stock-summary` are cached in Redis for 30 s; an order that reserves stock deletes those keys. The gateway keeps one counter per user per minute in Redis.
- **Files:** the browser uploads and downloads straight to MinIO with presigned URLs (http://minio.localhost); the database holds only key, size and type.
- **Events:** payloads are defined in `packages/shared`. A message that fails 3 times goes to the `dead-letter` topic.
- **Token issuer:** Keycloak pins its hostname to `http://localhost/auth`, so tokens always carry that issuer, whichever host asked for them (a browser, curl, or k6 in Docker via `host.docker.internal`). Pods fetch the signing keys from the `keycloak` Service (`KEYCLOAK_JWKS_URL`).
- **Scaling:** the backend HPA keeps 2 to 4 pods at 70% CPU (request 100m), using metrics-server.
