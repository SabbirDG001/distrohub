# Runs the k6 order load test against the kind cluster. k6 runs from the grafana/k6 image.
# The gateway's 100 req/min per-user limit is raised for the run only, then put back.
param([int]$Vus = 10, [switch]$Smoke, [switch]$Quick)
$ErrorActionPreference = 'Stop'
$dir = $PSScriptRoot
kubectl set env deploy/gateway -n distrohub RATE_LIMIT=10000 | Out-Null
kubectl rollout status deploy/gateway -n distrohub --timeout=120s
try {
  $env1 = @('-e', "VUS=$Vus"); if ($Smoke) { $env1 += @('-e', 'SMOKE=1') }; if ($Quick) { $env1 += @('-e', 'QUICK=1') }
  # http://host.docker.internal reaches the kind ingress on host port 80; the token issuer stays http://localhost/auth/...
  docker run --rm -i -v "${dir}:/scripts" @env1 grafana/k6 run /scripts/orders.js
} finally {
  kubectl set env deploy/gateway -n distrohub RATE_LIMIT- | Out-Null
  kubectl rollout status deploy/gateway -n distrohub --timeout=120s
}
