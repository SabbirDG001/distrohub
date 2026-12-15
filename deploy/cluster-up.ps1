# Creates the local kind cluster, installs Ingress-NGINX and loads the app images. Safe to re-run.
#   pwsh deploy/cluster-up.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$kind = 'D:\Dev\tools\bin\kind.exe'
$helm = 'D:\Dev\tools\bin\helm.exe'
$cluster = 'distrohub'
$context = "kind-$cluster"
$apps = 'frontend', 'gateway', 'backend', 'workers'
$chartVersion = '4.15.1'

# keep kubeconfig, kubectl cache and Helm files off C:
if (-not $env:KUBECONFIG) { $env:KUBECONFIG = 'D:\Dev\kube\config' }
$env:KUBECACHEDIR = 'D:\Dev\cache\kube'
$env:HELM_CACHE_HOME = 'D:\Dev\cache\helm\cache'
$env:HELM_CONFIG_HOME = 'D:\Dev\cache\helm\config'
$env:HELM_DATA_HOME = 'D:\Dev\cache\helm\data'

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }

Write-Step 'Check that Docker is running (kind runs each Kubernetes node as a container)'
docker info --format 'Docker {{.ServerVersion}}'
Assert-Ok 'docker info (is Docker Desktop started?)'

Write-Step "Cluster '$cluster': 1 control-plane + 2 workers, localhost:80/443 mapped"
if ((& $kind get clusters) -contains $cluster) {
    Write-Host 'already exists, skipping'
} else {
    & $kind create cluster --config "$PSScriptRoot\kind-config.yaml" --wait 120s
    Assert-Ok 'kind create cluster'
}
& $kind export kubeconfig --name $cluster
Assert-Ok 'kind export kubeconfig'

Write-Step "Ingress-NGINX $chartVersion with 2 replicas (the entry point and the two load balancers)"
# a run that was cut off leaves the release "pending", and Helm then refuses to upgrade it
if (& $helm list --pending --short --namespace ingress-nginx --kube-context $context) {
    & $helm uninstall ingress-nginx --namespace ingress-nginx --kube-context $context --wait
    Assert-Ok 'helm uninstall of the stuck release'
}
& $helm upgrade --install ingress-nginx ingress-nginx --repo https://kubernetes.github.io/ingress-nginx `
    --version $chartVersion --namespace ingress-nginx --create-namespace `
    --values "$PSScriptRoot\k8s\ingress-nginx-values.yaml" --kube-context $context --wait --timeout 5m --hide-notes
Assert-Ok 'helm install ingress-nginx'

Write-Step 'Build the app images (multi-stage, non-root; cached layers make re-runs fast)'
foreach ($app in $apps) {
    docker build --quiet --provenance=false --file "$root\apps\$app\Dockerfile" --tag "distrohub/${app}:dev" $root
    Assert-Ok "docker build $app"
}

Write-Step 'Copy the images onto the kind nodes (the cluster cannot see the images in Docker Desktop)'
& $kind load docker-image @($apps | ForEach-Object { "distrohub/${_}:dev" }) --name $cluster
Assert-Ok 'kind load docker-image'

Write-Step 'Done. Ingress controller pods:'
kubectl --context $context get pods -n ingress-nginx -o wide
Assert-Ok 'kubectl get pods'
Write-Host 'Next: pwsh deploy/k8s-up.ps1 deploys everything (until then http://localhost/ answers 404).'
