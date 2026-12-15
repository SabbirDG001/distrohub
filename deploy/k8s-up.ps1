# Deploys everything into the kind cluster (namespace distrohub). Run cluster-up.ps1 first. Safe to re-run.
#   pwsh deploy/k8s-up.ps1
$ErrorActionPreference = 'Stop'
$helm = 'D:\Dev\tools\bin\helm.exe'
$context = 'kind-distrohub'
$k8s = "$PSScriptRoot\k8s"

# keep kubeconfig, kubectl cache and Helm files off C:
if (-not $env:KUBECONFIG) { $env:KUBECONFIG = 'D:\Dev\kube\config' }
$env:KUBECACHEDIR = 'D:\Dev\cache\kube'
$env:HELM_CACHE_HOME = 'D:\Dev\cache\helm\cache'
$env:HELM_CONFIG_HOME = 'D:\Dev\cache\helm\config'
$env:HELM_DATA_HOME = 'D:\Dev\cache\helm\data'

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }
function Invoke-Kube { kubectl --context $context @args; Assert-Ok "kubectl $args" }
# create-or-update without keeping the object's YAML on disk
function Set-KubeObject { kubectl --context $context create @args -n distrohub --dry-run=client -o yaml | kubectl --context $context apply -f -; Assert-Ok "apply $($args[0..2])" }
function Install-Chart($name, $repo, $version, $namespace, $values) {
    # a run that was cut off leaves the release "pending", and Helm then refuses to upgrade it
    if (& $helm list --pending --short --filter "^$name`$" --namespace $namespace --kube-context $context) {
        & $helm uninstall $name --namespace $namespace --kube-context $context --wait
        Assert-Ok "helm uninstall of the stuck release $name"
    }
    & $helm upgrade --install $name $name --repo $repo --version $version --namespace $namespace `
        --values "$k8s\$values" --kube-context $context --wait --timeout 10m --hide-notes
    Assert-Ok "helm install $name"
}

Write-Step 'Stop the Compose dev stack to free memory (its volumes are kept)'
docker compose -f "$PSScriptRoot\docker-compose.yml" stop
Assert-Ok 'docker compose stop'

Write-Step 'Operators and metrics-server (Helm)'
Invoke-Kube apply -f "$k8s\namespace.yaml"
Install-Chart 'metrics-server' 'https://kubernetes-sigs.github.io/metrics-server/' '3.14.0' 'kube-system' 'metrics-server-values.yaml'
Install-Chart 'cloudnative-pg' 'https://cloudnative-pg.github.io/charts' '0.30.0' 'distrohub' 'cnpg-values.yaml'
Install-Chart 'strimzi-kafka-operator' 'https://strimzi.io/charts/' '1.4.0' 'distrohub' 'strimzi-values.yaml'

Write-Step 'Secrets (dev values only) and the Keycloak realm'
$pgPassword = 'dev-postgres-pw'
Set-KubeObject secret generic pg-app --type=kubernetes.io/basic-auth --from-literal=username=distrohub --from-literal=password=$pgPassword
Set-KubeObject secret generic minio --from-literal=user=distrohub --from-literal=password=dev-minio-pw
Set-KubeObject secret generic keycloak-admin --from-literal=password=dev-keycloak-pw
Set-KubeObject secret generic app-secrets `
    "--from-literal=DATABASE_URL=postgres://distrohub:$pgPassword@pg-rw:5432/distrohub" `
    "--from-literal=DATABASE_READ_URL=postgres://distrohub:$pgPassword@pg-ro:5432/distrohub" `
    --from-literal=MINIO_ACCESS_KEY=distrohub --from-literal=MINIO_SECRET_KEY=dev-minio-pw
Set-KubeObject configmap keycloak-realm "--from-file=$PSScriptRoot\keycloak\realm.json"

Write-Step 'Postgres, Kafka, Redis, MinIO, Keycloak'
foreach ($file in 'postgres', 'kafka', 'redis', 'minio', 'keycloak') { Invoke-Kube apply -f "$k8s\$file.yaml" }
# the first run pulls large images onto the nodes, hence the long timeouts
Invoke-Kube wait -n distrohub --for=condition=Ready cluster/pg --timeout=10m
Invoke-Kube wait -n distrohub --for=condition=Ready kafka/kafka --timeout=10m
foreach ($name in 'redis', 'minio', 'keycloak') { Invoke-Kube rollout status -n distrohub "deployment/$name" --timeout=10m }

Write-Step 'Migrations and seed (only the first time: the seed wipes the tables)'
if (-not (kubectl --context $context get job db-init -n distrohub --ignore-not-found -o name)) {
    Invoke-Kube apply -f "$k8s\db-init-job.yaml"
}
Invoke-Kube wait -n distrohub --for=condition=Complete job/db-init --timeout=5m

Write-Step 'Apps, HPA and Ingress'
foreach ($file in 'apps', 'hpa', 'ingress') { Invoke-Kube apply -f "$k8s\$file.yaml" }
# same :dev tag after a rebuild, so restart to pick up the new image
$apps = 'deployment/frontend', 'deployment/gateway', 'deployment/backend', 'deployment/workers'
Invoke-Kube rollout restart -n distrohub @apps
foreach ($app in $apps) { Invoke-Kube rollout status -n distrohub $app --timeout=5m }

Write-Step 'Done. Open http://localhost'
Invoke-Kube get 'pods,hpa' -n distrohub
